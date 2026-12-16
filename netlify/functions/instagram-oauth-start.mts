import type { Config, Context } from "@netlify/functions";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { issueSignedState, sanitizeReturnPath } from "./_shared/oauth-state.mts";
import { REQUIRED_SCOPES } from "./_shared/instagram-scopes.mts";
import { MAX_DM_ACCOUNTS, dmSlotName } from "./_shared/dm-slots.mts";

/**
 * 인스타그램 계정 연동 시작 (OAuth authorize URL 발급).
 *
 * "Instagram API with Instagram Login" 방식(페이스북 페이지 불필요)을 사용한다.
 * - INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET 환경변수가 필요하다.
 * - state 에 사용자명(username)을 실어 콜백에서 어떤 계정에 저장할지 식별한다.
 * - redirect_uri 는 현재 배포 도메인 기준으로 동적 생성한다
 *   (Meta 앱 대시보드의 "유효한 OAuth 리디렉션 URI"에 아래 경로가 등록돼 있어야 한다).
 *
 * 연동을 시작하는 화면이 두 곳이라 `returnTo` 로 복귀 경로를 함께 서명한다.
 * 디엠 자동화(관리자)와 브랜드 매칭 등록(크리에이터 대시보드)이 같은 authorize 흐름을
 * 쓰는데, 복귀 지점이 고정돼 있으면 매칭 등록 도중에 연동한 사람이 관리자 화면으로
 * 튕겨 나가 작성 중이던 등록서를 잃는다. 값은 내부 경로만 허용한다.
 *
 * 세 화면(자동 디엠 · 인사이트 · 브랜드 매칭받기)은 이제 연동 하나를 함께 쓴다.
 * 어디서 시작해도 공용 보관함(dm-automation)에 저장되고, 콜백이 끊어 뒀던 기능
 * 표시까지 지우므로 한 번 연동하면 세 곳이 모두 연동된 상태가 된다. 어느 화면에서
 * 시작한 연동인지는 그래서 여기서 묻지 않는다 — 시작한 화면만 되살리던 예전 방식은
 * 방금 연동을 마친 사람에게 다른 메뉴에서 같은 동의 화면을 한 번 더 요구했다. `purpose:'collab'` 은 옛 캠페인 전용 보관함으로 보내는
 * 값이라 화면에서는 더 쓰지 않는다 — 옛 클라이언트가 보내올 때를 위해서만 남겨 둔다.
 *
 * `forceReauth` 는 보관함과 무관하게 인스타그램 로그인 화면을 매번 새로 띄우는
 * 값이다. 브랜드 매칭 등록처럼 "지금 이 계정으로 등록한다"를 그 자리에서 확인해야
 * 하는 화면이 쓴다. 예전에는 이 동작이 purpose 에 묶여 있어서, 보관함을 공용으로
 * 바꾸는 순간 계정 확인 기회까지 함께 사라졌다.
 *
 * 보안: 예전에는 GET 으로 `?username=` 만 받아 서명 없는 state 를 만들어 곧장
 * 리다이렉트했다. 그러면 누구나 임의의 사용자명이 박힌 authorize 링크를 만들어
 * 계정 연동 CSRF 가 성립한다. 지금은 **인증된 POST** 로만 state 를 발급하고
 * (본인 계정 확인 + HMAC 서명 + 30분 TTL + 1회용 nonce), 클라이언트가 응답받은
 * URL 로 스스로 이동한다. GET 은 더 이상 지원하지 않는다.
 */

/**
 * 요청 권한. 네 개 모두 2026-08-30 메타 앱 심사를 통과했다(insights·comments 신규
 * 승인, basic·messages 갱신). 하나라도 빼면 그 기능이 조용히 멈추므로 목록을 줄이지
 * 않는다.
 *
 *   instagram_business_basic            계정 기본 정보와 미디어 목록.
 *   instagram_business_manage_messages  디엠 자동화(발송·수신 웹훅).
 *   instagram_business_manage_comments  댓글 자동 답글과 댓글 이벤트 웹훅.
 *   instagram_business_manage_insights  조회수·도달·저장수. 이 셋은 미디어 일반
 *     필드가 아니라 인사이트 지표라서, 권한 없이는 팔로워·릴스 목록만 오고 숫자가
 *     0 또는 빈 값으로 남는다(브랜드 매칭 명단의 평균 조회수, 인사이트 화면의
 *     도달·저장수가 여기에 걸린다).
 *
 * 주의: 승인 전에 발급된 토큰에는 새로 승인된 범위가 붙어 있지 않고, 장기 토큰
 * 갱신으로도 범위는 늘어나지 않는다. 그 계정들은 사람이 이 동의 화면을 한 번 더
 * 지나야 한다(인사이트 화면이 그 경우를 감지해 재연동을 권한다).
 */
const SCOPES = REQUIRED_SCOPES.join(",");

export default async (req: Request, _context: Context) => {
  const url = new URL(req.url);

  if (req.method !== "POST") {
    return Response.json(
      { error: "이 경로는 POST 로만 사용할 수 있습니다." },
      { status: 405 },
    );
  }

  const body = await req.json().catch(() => ({} as any));
  const username = String(body?.username || "").toLowerCase().trim();
  if (!username) {
    return Response.json({ error: "username은 필수입니다." }, { status: 400 });
  }

  const auth = await requireAccountOwner(req, username);
  if (!auth.ok) return auth.response;

  // 옛 캠페인 전용 보관함으로 보내는 값. 지금 화면들은 넘기지 않는다(공용 보관함을
  // 쓴다). 배포 직후 캐시된 옛 화면이 보내올 수 있어 받아 주기만 한다.
  const isCollab = String(body?.purpose || "") === "collab";

  // 자동 디엠 두 번째 계정을 붙이는 연동인지. 1번이면 지금까지와 똑같다.
  // 서명된 state 에 자리 이름(`<사용자명>~2`)을 싣고, 콜백은 그 자리에만 저장한다.
  const requestedSlot = body?.dmSlot == null ? 1 : Number(body.dmSlot);
  if (!Number.isInteger(requestedSlot) || requestedSlot < 1 || requestedSlot > MAX_DM_ACCOUNTS) {
    return Response.json({ error: `자동 디엠 계정은 ${MAX_DM_ACCOUNTS}개까지 연동할 수 있어요.` }, { status: 400 });
  }
  if (requestedSlot >= 2 && isCollab) {
    return Response.json({ error: "두 번째 계정은 자동 디엠에서만 연동할 수 있어요." }, { status: 400 });
  }
  const stateName = dmSlotName(username, requestedSlot);

  // 인스타그램 로그인 화면을 매번 새로 띄울지. 보관함 선택과는 별개다.
  // 두 번째 계정은 늘 새로 로그인한다 — 브라우저에 남은 세션(대개 1번 계정)으로 조용히
  // 통과하면 같은 계정이 두 자리에 붙으려다 콜백에서 막힌다.
  const forceReauth = body?.forceReauth === true || isCollab || requestedSlot >= 2;

  const appId = process.env.INSTAGRAM_APP_ID;
  if (!appId) {
    return Response.json(
      { error: "인스타그램 앱 설정이 준비되지 않았습니다." },
      { status: 503 },
    );
  }

  const issued = await issueSignedState(
    stateName,
    auth.userId,
    sanitizeReturnPath(body?.returnTo),
    isCollab ? "collab" : undefined,
  );
  if (!issued.ok) {
    return Response.json(
      { error: "연동 요청을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.", code: issued.error },
      { status: 503 },
    );
  }

  const redirectUri = `${url.origin}/api/instagram/oauth/callback`;
  // 경로 끝의 `/` 를 지우지 말 것. iOS 는 인스타그램 앱이 설치돼 있으면 instagram.com
  // 링크를 앱으로 넘기는데, 인스타그램의 apple-app-site-association 은 `/oauth/authorize/*`
  // 만 앱 열기에서 제외하고 나머지(`/*`)는 전부 앱으로 연다. 슬래시가 없으면 제외 규칙에
  // 걸리지 않아 앱이 열리고, 앱은 "oauth" 를 사용자 이름으로 읽어 프로필을 불러오다
  // "문제가 발생했습니다"로 끝난다. 슬래시가 있으면 Safari 에 남아 동의 화면이 뜬다.
  // 두 경로 모두 인스타그램 서버에서 같은 동의 화면(/oauth/authorize/third_party/)으로 간다.
  const authorizeUrl =
    `https://www.instagram.com/oauth/authorize/` +
    `?client_id=${encodeURIComponent(appId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&response_type=code` +
    `&scope=${encodeURIComponent(SCOPES)}` +
    // 캠페인 등록은 "지금 이 계정으로 등록한다"를 매번 다시 고르는 자리다. 브라우저에
    // 남아 있는 인스타그램 세션으로 조용히 통과시키면, 등록하는 사람은 어떤 계정이
    // 붙었는지 확인할 기회 없이 남의(혹은 예전) 계정으로 등록서를 내게 된다.
    (forceReauth ? `&force_reauth=true` : ``) +
    `&state=${encodeURIComponent(issued.state)}` +
    // `#weblink` 는 인스타그램 apple-app-site-association 이 모든 경로에서 앱 열기를
    // 제외하는 조각이다. 슬래시 규칙은 첫 주소에만 걸리지만, 조각은 리다이렉트를 따라
    // 이어지므로 로그인·동의 사이의 중간 주소도 앱으로 넘어가지 않고 웹에 남는다.
    // 서버로는 전송되지 않고, 마지막 복귀 주소는 인스타그램이 자기 조각(#_)을 붙여
    // 덮으므로 픽스폴리오 주소에도 남지 않는다.
    `#weblink`;

  // 이 브라우저에만 결속 쿠키를 심는다(oauth-state 의 브라우저 결속).
  return Response.json({ url: authorizeUrl }, { headers: { "Set-Cookie": issued.cookie } });
};

export const config: Config = {
  path: "/api/instagram/oauth/start",
};
