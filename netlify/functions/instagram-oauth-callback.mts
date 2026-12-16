import type { Config, Context } from "@netlify/functions";
import { subscribeInstagramWebhooks, WEBHOOK_FIELDS } from "./_shared/instagram-webhook-subscribe.mts";
import { indexDmAccount } from "./_shared/dm-webhook-index.mts";
import { consumeSignedState, sanitizeReturnPath } from "./_shared/oauth-state.mts";
import { REQUIRED_SCOPES, parseInstagramTokenResponse } from "./_shared/instagram-scopes.mts";
import { syncChannelFromMeta } from "./_shared/instagram-metrics.mts";
import { warmFeedCache } from "./_shared/instagram-feed.mts";
import { mutateBlobJSON } from "./_shared/blob-write.mts";
import { dmBaseOf, dmSlotNames, dmSlotOf } from "./_shared/dm-slots.mts";
import { getStore } from "@netlify/blobs";

/**
 * 인스타그램 계정 연동 콜백.
 * - authorize 후 돌아온 code 를 단기 토큰 → 장기 토큰(60일)으로 교환한다.
 * - 연동을 마치면 끊어 뒀던 기능 표시(featuresOff)를 통째로 지운다. 어느 화면에서
 *   시작한 연동이든 자동 디엠 · 인사이트 · 브랜드 매칭받기가 함께 살아난다.
 * - 연동한 계정의 user_id / username 을 조회해 사용자별 보관함에 저장한다.
 *   자동 디엠 · 인사이트 · 브랜드 매칭받기가 연동 하나를 함께 쓰므로, 어느 화면에서
 *   시작해도 공용 보관함(dm-automation 블롭)에 들어간다. 기존 automations/rules 는
 *   보존한다. state 의 `p='collab'` 로 옛 캠페인 전용 보관함(collab-instagram)에
 *   쓰는 길이 남아 있지만, 지금 화면들은 그 값을 보내지 않는다 — 배포 직후 캐시된
 *   옛 화면을 위한 호환 경로다.
 * - 이어서 팔로워·팔로잉과 최근 릴스 평균 조회수를 받아 creator_channels 에 채운다.
 *   연동의 목적이 "픽스폴리오가 그 숫자를 갖고 있는 것"이므로, 동의한 순간 한 번은
 *   받아 둔다. 나중에 누가 갱신 버튼을 눌러 줄 때까지 명단이 비어 있으면 브랜드
 *   화면에서는 연동하지 않은 사람과 구별되지 않는다.
 * - 완료 후 state 에 서명해 둔 복귀 경로(없으면 /admin)로 리다이렉트하며 결과를
 *   쿼리스트링으로 전달한다.
 *
 * 참고: "Instagram API with Instagram Login" 방식이라 토큰은 graph.instagram.com
 * 엔드포인트에서 사용한다(페이스북 그래프 아님).
 */

interface DmSettings {
  enabled?: boolean;
  connected?: boolean;
  igUserId?: string;
  igAccountId?: string;
  igUsername?: string;
  accessToken?: string;
  tokenSource?: string;
  tokenExpiresAt?: string;
  automations?: unknown[];
  rules?: unknown[];
  updatedAt?: string;
  /** 계정별 웹훅(`subscribed_apps`) 구독을 마친 시각. */
  webhookSubscribedAt?: string;
  /** 마지막으로 구독을 건 필드 목록. 목록이 바뀌면 한 번 더 구독한다. */
  webhookFields?: string;
}

/** 연동을 허용하는 인스타그램 계정 종류(비즈니스 · 크리에이터). */
const PROFESSIONAL_ACCOUNT_TYPES = new Set(["BUSINESS", "MEDIA_CREATOR"]);

/**
 * 토큰 주인의 계정 종류(`account_type`)를 읽는다. 대문자로 돌려주고, 응답에 값이
 * 없으면 빈 문자열, 조회 자체가 실패하면 null 이다. 둘 다 판단 보류로 보고 권한
 * 목록으로 가린다 — 값이 비었다는 이유만으로 프로페셔널 계정을 막지 않기 위해서다.
 */
async function fetchAccountType(token: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://graph.instagram.com/me?fields=user_id,account_type&access_token=${encodeURIComponent(token)}`,
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as any;
    if (!data || typeof data !== "object") return null;
    return String(data.account_type || "").trim().toUpperCase();
  } catch {
    return null;
  }
}

/**
 * 이 인스타그램 계정이 같은 사용자의 다른 자동 디엠 자리에 이미 붙어 있는지.
 * 직접 끊어 둔 자리(`featuresOff` 에 dm)는 비어 있는 것으로 본다.
 */
async function igAccountInOtherDmSlot(name: string, igUserId: string): Promise<boolean> {
  const base = dmBaseOf(name);
  const others = dmSlotNames(base).filter((slotName) => slotName !== name.toLowerCase());
  if (others.length === 0) return false;
  const store = getStore({ name: "dm-automation", consistency: "strong" });
  for (const other of others) {
    const doc = (await store.get(`dm_${other}`, { type: "json" }).catch(() => null)) as DmSettings | null;
    if (!doc?.accessToken) continue;
    if (Array.isArray((doc as any).featuresOff) && (doc as any).featuresOff.includes("dm")) continue;
    if ([doc.igUserId, doc.igAccountId].map((v) => String(v || "")).includes(igUserId)) return true;
  }
  return false;
}

export default async (req: Request, _context: Context) => {
  const url = new URL(req.url);
  const origin = url.origin;
  const code = url.searchParams.get("code");
  const errorParam = url.searchParams.get("error");
  const stateRaw = url.searchParams.get("state") || "";

  // 연동 결과는 기본적으로 관리자 페이지의 DM 자동화 탭으로 복귀시킨다.
  // (/admin 경로 → admin 뷰, ?ig_connected/?ig_error → dm-automation 서브뷰 선택)
  // 브랜드 매칭 등록처럼 다른 화면에서 시작한 연동은 state 에 실려 온 경로로 돌아간다.
  // state 검증 전에 실패하는 경우에는 알 수 있는 게 없으니 기본값을 쓴다.
  let returnPath = "/admin";

  /** 복귀 경로에 결과 파라미터를 붙인다. 경로에 이미 쿼리가 있을 수 있다. */
  const redirectBack = (params: Record<string, string>) => {
    const target = new URL(returnPath, origin);
    for (const [key, value] of Object.entries(params)) {
      target.searchParams.set(key, value);
    }
    // sanitizeReturnPath 로 내부 경로만 통과시켰지만, 최종 목적지가 우리 도메인인지
    // 한 번 더 확인한다. 리다이렉트는 틀리면 조용히 외부로 나가는 종류의 실수다.
    if (target.origin !== origin) return Response.redirect(`${origin}/admin`, 302);
    return Response.redirect(target.toString(), 302);
  };

  const fail = (reason: string) => redirectBack({ ig_error: reason });

  // 사용자가 동의를 취소한 경우
  if (errorParam) return fail(errorParam);
  if (!code) return fail("missing_code");

  let username = "";
  // state 는 인증된 발급 경로(instagram-oauth-start, POST)에서만 만들어진 HMAC 서명값이다.
  // 서명·만료·1회용 nonce 를 모두 통과해야 어떤 계정에 저장할지 신뢰할 수 있다. 서명 없는
  // state 를 받아주면 임의의 사용자명으로 연동을 강제하는 CSRF 가 다시 열린다.
  const verified = await consumeSignedState(stateRaw, req.headers.get("cookie"));
  if (!verified.ok) return fail(verified.error);
  username = verified.payload.u;
  if (!username) return fail("bad_state");
  // 복귀 경로는 발급 때 검증했지만, 서명된 값이라고 그대로 믿지 않고 다시 통과시킨다.
  returnPath = sanitizeReturnPath(verified.payload.r) || returnPath;
  // 캠페인 등록 화면에서 시작한 연동인지. 아래 저장 위치가 이 값으로 갈린다.
  const isCollab = verified.payload.p === "collab";
  // 자동 디엠 몇 번째 계정 자리인지(`<사용자명>~2` 면 2번). 1번은 지금까지와 똑같다.
  const dmSlot = dmSlotOf(username);
  if (!dmSlot || (dmSlot >= 2 && isCollab)) return fail("bad_state");
  const extraSlot = dmSlot >= 2;
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  if (!appId || !appSecret) return fail("missing_app_config");

  const redirectUri = `${origin}/api/instagram/oauth/callback`;

  try {
    // 1) code → 단기 액세스 토큰
    const shortRes = await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        code,
      }),
    });
    const shortData = (await shortRes.json().catch(() => ({}))) as any;
    const { token: shortToken, permissions: granted } = parseInstagramTokenResponse(shortData);
    if (!shortRes.ok || !shortToken) {
      console.error("[ig-oauth] short token error:", shortData?.error?.message || shortRes.status);
      return fail("token_exchange_failed");
    }

    // 개인 계정(비공개 계정 포함 — 인스타그램은 프로페셔널 계정을 비공개로 둘 수 없다)은
    // 연동하지 않는다. 개인 계정도 인스타그램 로그인은 통과하지만 기본 권한만 붙고
    // 메시지·댓글·인사이트가 빠져, 예전에는 "일부 권한을 껐다"는 안내만 보고 같은
    // 동의 화면을 몇 번이고 다시 지났다(kyelim__ 문의). 계정 종류를 먼저 확인해
    // 프로페셔널 계정으로 전환하라고 정확히 안내한다.
    const accountType = await fetchAccountType(shortToken);
    if (accountType && !PROFESSIONAL_ACCOUNT_TYPES.has(accountType)) {
      console.warn("[ig-oauth] non-professional account:", accountType);
      return fail("not_professional_account");
    }

    // 동의 화면에서 사용자가 일부 권한을 끄고 진행할 수 있다. 그래도 토큰은 발급되고
    // 기본 정보·댓글 읽기는 되기 때문에 "연동됨"으로 보이지만, DM·댓글 답글·인사이트가
    // 전부 권한 없음(code 10)으로 막히고 댓글 웹훅도 오지 않는다. 실제로 그렇게 연동된
    // 계정에서 "자동 DM 이 안 된다"는 문의가 들어왔다. 응답에 허용된 권한 목록이 있으면
    // 확인해서, 빠진 것이 있으면 연동하지 않고 다시 모두 허용하도록 안내한다.
    // 문서에는 `data` 배열로 감싼 예시와 평평한 응답이 함께 나오고, 목록도 배열 또는
    // 쉼표 문자열로 온다. 어느 쪽이든 읽는다. 목록이 없으면 권한 확인 실패로 안내한다.
    if (granted === null) return fail("permissions_unverified");
    const missing = REQUIRED_SCOPES.filter((scope) => !granted.includes(scope));
    // 계정 종류를 알 수 없어도, 기본 권한만 있고 나머지 셋이 모두 빠졌다면 거의
    // 언제나 개인 계정이다(그 셋은 프로페셔널 계정에서만 허용된다).
    if (
      !accountType &&
      granted.includes("instagram_business_basic") &&
      missing.length === REQUIRED_SCOPES.length - 1
    ) {
      console.warn("[ig-oauth] only basic permission granted; treating as non-professional account");
      return fail("not_professional_account");
    }
    if (missing.length > 0) {
      console.warn("[ig-oauth] permissions declined:", missing.join(","));
      return fail("missing_permissions");
    }

    // 2) 단기 → 장기 토큰(60일)
    //
    // 장기 토큰을 받지 못하면 연동을 실패로 돌려 다시 시도하게 한다. 예전에는 1시간짜리
    // 단기 토큰을 예전 만료일과 함께 저장해서, 화면은 "연동됨"인데 한 시간 뒤부터 발송이
    // 전부 실패했고, 만료일이 멀어 보여 자동 갱신도 건너뛰었다(단기 토큰은 갱신도 안 된다).
    let longToken = "";
    let expiresIn = 0;
    try {
      const longRes = await fetch(
        `https://graph.instagram.com/access_token?grant_type=ig_exchange_token` +
          `&client_secret=${encodeURIComponent(appSecret)}` +
          `&access_token=${encodeURIComponent(shortToken)}`,
      );
      const longData = (await longRes.json().catch(() => ({}))) as any;
      if (longRes.ok && longData?.access_token) {
        longToken = longData.access_token;
        expiresIn = Number(longData.expires_in || 0);
      } else {
        console.error("[ig-oauth] long token exchange failed:", longData?.error?.message || longRes.status);
      }
    } catch (e) {
      console.error("[ig-oauth] long token exchange failed:", (e as Error)?.message);
    }
    if (!longToken) return fail("token_exchange_failed");

    // 3) 프로필 조회 (username · 웹훅이 쓰는 계정 ID)
    //
    // 계정 ID 는 반드시 이 조회의 user_id 여야 한다. 토큰 교환 응답의 user_id 는 앱 범위
    // ID 라 웹훅의 계정 ID 와 달라서, 그 값으로 저장하면 댓글·메시지 이벤트가 이 계정을
    // 찾지 못해 조용히 버려진다. 조회하지 못하면 연동을 실패로 돌려 다시 시도하게 한다.
    let igUsername = "";
    let igUserId = "";
    try {
      const meRes = await fetch(
        `https://graph.instagram.com/me?fields=user_id,username&access_token=${encodeURIComponent(longToken)}`,
      );
      const meData = (await meRes.json().catch(() => ({}))) as any;
      if (meRes.ok) {
        igUsername = String(meData?.username || "");
        igUserId = String(meData?.user_id || "");
      } else {
        console.error("[ig-oauth] profile fetch failed:", meData?.error?.message || meRes.status);
      }
    } catch (e) {
      console.error("[ig-oauth] profile fetch failed:", (e as Error)?.message);
    }
    if (!igUserId) return fail("profile_fetch_failed");

    // 같은 인스타그램 계정을 자동 디엠 두 자리에 함께 붙이지 않는다. 붙이면 댓글 하나에
    // 두 자리의 자동화가 함께 걸려 어느 쪽 문구가 나갈지 사람이 알 수 없게 된다.
    if (!isCollab && (await igAccountInOtherDmSlot(username, igUserId))) {
      return fail("dm_account_in_other_slot");
    }

    // 4) 보관함에 저장
    //
    // 캠페인 연동은 방금 로그인한 계정 하나만 담는다. 지난 연동 정보를 물려받으면
    // 전에 붙여 뒀던 계정의 흔적(아이디·만료 표시)이 새 연동에 섞여, 화면이 지금
    // 로그인한 계정이 아닌 값을 보여 주게 된다. 디엠 자동화는 반대로 병합해야 한다 —
    // 그쪽 블롭에는 사람이 만들어 둔 자동 응답 규칙이 함께 들어 있다.
    const storeName = isCollab ? "collab-instagram" : "dm-automation";
    const key = isCollab ? `ig_${username}` : `dm_${username}`;
    let next: DmSettings = {};
    await mutateBlobJSON<DmSettings>(storeName, key, (current) => {
      const existing = isCollab ? {} : current || {};
      next = {
        ...existing,
        connected: true,
        igUserId,
        igAccountId: igUserId,
        igUsername: igUsername || existing.igUsername || "",
        accessToken: longToken,
        tokenSource: "instagram_login",
        tokenExpiresAt: expiresIn
          ? new Date(Date.now() + expiresIn * 1000).toISOString()
          : existing.tokenExpiresAt,
        updatedAt: new Date().toISOString(),
      };
      delete (next as any).needsReauth;
      delete (next as any).tokenInvalidAt;
      delete (next as any).featuresOff;
      return next;
    });
    if (!isCollab) {
      await mutateBlobJSON<{ refreshVersion?: number }>("dm-comment-sweep", "scheduler", (current) =>
        current ? { ...current, refreshVersion: (current.refreshVersion || 0) + 1 } : null)
        .catch(() => null);
    }
    // 끊어 뒀던 기능을 전부 되살린다. 어느 화면에서 시작한 연동인지는 보지 않는다.
    //
    // 연동 화면에서 사람이 하는 일은 "이 계정을 붙인다" 하나다. 그런데 예전에는
    // 시작한 화면의 기능만 되살려서, 자동 디엠을 끊어 둔 사람이 브랜드 매칭받기에서
    // 연동을 마치고 자동 디엠으로 가면 거기는 여전히 "계정을 먼저 연동해주세요"였다 —
    // 방금 연동한 사람에게 같은 동의 화면을 한 번 더 지나라는 말이 된다.
    //
    // 자동 DM 이 저절로 나가기 시작하는 것은 아니다. 해제할 때 자동화 스위치를
    // 내려 뒀고(`enabled:false`) 그 값은 여기서 건드리지 않으므로, 발송은 본인이
    // 다시 켜는 순간부터다. 되살아나는 것은 "연동됨" 상태까지다.
    // 웹훅 구독과 역추적 인덱스는 디엠 자동화(댓글·메시지 이벤트)를 위한 것이다.
    // 캠페인 연동은 지표를 읽기만 하므로 계정에 아무 것도 걸지 않는다.
    if (!isCollab) {
      // 웹훅에서 IG 계정 → 우리 사용자명을 역추적하기 위한 인덱스. 저장된 ID 를 모두
      // 넣어 둔다 — 웹훅 payload 의 entry.id 가 어느 필드와 같을지 연동 방식에 따라
      // 다르고, 하나만 넣어 두면 이벤트가 도착해도 주인을 못 찾아 버려진다.
      try {
        await indexDmAccount(username, [igUserId, next.igAccountId]);
      } catch (e) {
        console.warn("[ig-oauth] index write failed:", e);
      }

      // 이 계정을 앱 웹훅에 구독시킨다. Meta 앱 대시보드에 콜백 URL 을 등록하는 것만으로는
      // 개별 계정의 이벤트가 오지 않고, 계정별로 `subscribed_apps` 를 호출해야 comments /
      // messages 이벤트가 실제로 전달된다. 이 호출이 빠지면 댓글 자동 DM·자동 답글이
      // 트리거 자체를 받지 못한다. 연동 자체를 막지는 않도록 실패는 경고로만 남긴다.
      const sub = await subscribeInstagramWebhooks({
        accessToken: longToken,
        tokenSource: "instagram_login",
        igId: igUserId,
      });
      if (sub.ok) {
        try {
          await mutateBlobJSON<DmSettings>(storeName, key, (current) => {
            if (!current || current.accessToken !== longToken) return null;
            return {
              ...current,
              webhookSubscribedAt: new Date().toISOString(),
              // 요청한 목록이 아니라 실제로 걸린 목록을 남긴다. 버튼 클릭(postback) 같은
              // 필드가 거절됐는데 전체 목록으로 적어 두면, 설정 화면의 자기 수리가 이 계정을
              // 다시 손보지 않아 버튼을 눌러도 아무 일도 일어나지 않는 상태로 남는다.
              webhookFields: sub.fields || WEBHOOK_FIELDS,
            };
          });
        } catch (e) {
          console.warn("[ig-oauth] subscribe flag write failed:", e);
        }
      } else {
        console.warn("[ig-oauth] webhook subscribe failed:", sub.error);
      }
    }

    // 자동 디엠 화면이 곧바로 보여줄 피드 게시물을 미리 받아 둔다.
    //
    // 그 화면은 "어느 게시물에 자동화를 걸까"를 고르는 자리라 게시물 격자가 뜨기
    // 전에는 할 수 있는 일이 없다. 그런데 연동을 마치고 돌아온 사람에게는 보관된
    // 목록이 하나도 없어서, 화면이 직접 그래프 API 를 왕복하는 몇 초 동안 빈 칸을
    // 본다(회선이 느리면 그 왕복이 실패해 "게시물 없음"으로 보이기까지 했다).
    // 여기서 한 번 받아 두면 돌아온 화면은 보관함만 읽고 바로 그린다.
    // 실패해도 연동은 성공이다 — 화면이 직접 받아오는 길이 그대로 남아 있다.
    if (!isCollab) {
      await warmFeedCache(username, next);
    }

    // 두 번째 계정은 자동 디엠 전용이다. 인사이트 · 브랜드 매칭받기가 보는 채널 지표는
    // 1번 계정 것이라, 여기서 덮어쓰면 프로필의 팔로워 수가 다른 계정 숫자로 바뀐다.
    if (extraSlot) {
      return redirectBack({ ig_connected: "1" });
    }

    // 동의한 순간 팔로워·팔로잉과 최근 릴스 평균 조회수를 한 번 받아 둔다.
    // 이게 연동의 목적이므로 여기서 실패하면 알려는 주되(ig_metrics=0), 연동 자체를
    // 되돌리지는 않는다. 토큰은 이미 저장됐으니 갱신 버튼으로 다시 시도할 수 있다.
    //
    // 데이터베이스 모듈은 여기서만 필요하고 optional dependency 라, 파일 맨 위에서
    // 정적으로 가져오면 그 모듈이 없는 환경에서 계정 연동 전체가 실패한다. 지표는
    // 부가 기능이고 연동은 그렇지 않으므로 필요한 순간에만 불러온다.
    let metricsSynced = false;
    /**
     * 방금 받아 온 숫자를 복귀 주소에 함께 실어 보낸다.
     *
     * 여기서 이미 팔로워·조회수를 받아 저장했는데, 돌아간 화면은 그것을 모른 채
     * 다시 물어본다. 그 왕복 동안 연동을 마치고 온 사람은 "연동 상태 확인 중..."
     * 만 본다. 답을 알고 있으면서 기다리게 할 이유가 없다. 화면은 이 값으로 카드를
     * 먼저 그리고, 곧 도착하는 서버 응답으로 덮는다(정확한 값은 언제나 서버가 정한다).
     */
    let syncedSummary: Record<string, string> = {};
    try {
      const { getDatabase } = await import("@picks/netlify-database");
      const synced = await syncChannelFromMeta(
        getDatabase(),
        username,
        next,
        isCollab ? "collab" : "dm",
      );
      if (synced.ok) {
        metricsSynced = true;
        // 예전에는 캠페인 연동에만 실어 보냈다. 이제 세 화면이 연동 하나를 함께
        // 쓰므로 브랜드 매칭 화면으로 돌아오는 연동에도 purpose 가 붙지 않는다 —
        // 조건을 그대로 두면 그 화면은 다시 "연동 상태 확인 중..." 부터 본다.
        // 읽지 않는 화면은 이 값을 그냥 지운다.
        const row = (synced.row || {}) as any;
        syncedSummary = {
          ig_handle: String(row.instagram_handle || next.igUsername || ""),
          ig_followers: String(Math.max(0, Number(row.followers || 0))),
          ig_following: String(Math.max(0, Number(row.following || 0))),
          ig_views: String(Math.max(0, Number(row.avg_views || 0))),
        };
      } else {
        console.warn("[ig-oauth] metrics sync failed:", synced.error);
      }
    } catch (e) {
      console.warn("[ig-oauth] metrics sync error:", (e as Error)?.message);
    }

    return redirectBack({
      ig_connected: "1",
      ig_metrics: metricsSynced ? "1" : "0",
      ...syncedSummary,
    });
  } catch (e: any) {
    console.error("[ig-oauth] callback error:", e);
    return fail("unexpected_error");
  }
};

export const config: Config = {
  path: "/api/instagram/oauth/callback",
};
