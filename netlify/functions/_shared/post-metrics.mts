import {
  MEDIA_FIELDS,
  MEDIA_FIELDS_WITH_VIEWS,
  fetchMediaViews,
  graphHostFor,
  intOf,
  isTokenInvalidError,
  linkIsUsable,
  resolveSharedLink,
  markSharedLinkNeedsReauth,
  viewsOnMedia,
  type MetaLink,
} from "./instagram-metrics.mts";
import { todayInSeoul } from "./campaign-recruit.mts";
import { graphGet } from "./meta-ads-graph.mts";
import { readMetaAdsToken } from "./meta-ads.mts";
import { discoverPostThumbnailWithReason, mirrorInstagramImage } from "./instagram-discovery.mts";
import { mapConcurrent } from "./concurrency.mts";

/**
 * 캠페인 성과 수집 — 업로드된 게시물의 조회수 · 좋아요 · 댓글.
 *
 * 지금까지 캠페인은 업로드 단계에서 게시물 주소를 받아 두고 끝났다. 그 게시물이
 * 얼마나 보였는지는 브랜드가 인플루언서에게 캡처를 받아 확인했고, 담당자는 그
 * 캡처를 옮겨 적었다. 숫자를 받아올 자리는 이미 있는데도 그랬다 — 인플루언서가
 * 캠페인용으로 연동해 둔 인스타그램 계정(스코프 'collab')의 토큰이면 자기 게시물의
 * 좋아요 · 댓글과 인사이트 조회수를 조회할 수 있다.
 *
 * ── 남의 게시물은 조회할 수 없다 ──
 * 인사이트는 게시물 주인의 토큰으로만 열린다. 그래서 협업 한 건의 지표는 반드시
 * 그 협업의 인플루언서 연동으로 받아야 한다. 브랜드나 담당자의 토큰으로는 같은
 * 게시물을 열 수 없다(그래서 화면은 "인플루언서 채널 연동 필요"를 말할 수 있어야 한다).
 *
 * ── 주소를 미디어로 바꾸는 일 ──
 * 인플루언서가 업로드 단계에 적는 것은 게시물 주소(permalink)뿐이다. 메타 API 는
 * 주소로 미디어를 찾아 주지 않으므로, 그 계정의 미디어 목록을 훑어 짧은 코드
 * (`/reel/<코드>/`)가 일치하는 항목을 찾는다. 한 번 찾은 media_id 는 표에 굳혀서
 * 다음 갱신부터는 목록을 다시 훑지 않는다 — 목록 조회는 이 수집에서 가장 비싼 호출이다.
 *
 * ── 실패도 기록한다 ──
 * 연동이 없거나 게시물을 못 찾은 것도 한 줄로 남긴다. 남기지 않으면 화면을 열
 * 때마다 죽은 연동에 다시 물어보게 되고, 사람은 "왜 비어 있는지"를 알 수 없다.
 */

/** 목록을 몇 페이지까지 훑을지. 캠페인 게시물은 대개 최근에 있어 3페이지면 충분하다. */
const LIST_PAGES = 3;
const LIST_LIMIT = 50;

/** 같은 게시물을 다시 물어보기 전에 기다리는 시간. 메타 호출 한도를 아낀다. */
export const FRESH_HOURS = 6;
/** 한 번의 수집에서 다룰 게시물 수 상한. 함수 실행 시간을 다 태우지 않게 막는다. */
const MAX_PER_RUN = 12;

/**
 * 숫자의 출처.
 *   meta_api      — 인플루언서의 캠페인 연동으로 게시물을 직접 조회했다(가장 정확).
 *   channel_cache — 연동이 없어, 인플루언서 채널에 저장해 둔 최근 게시물에서 맞췄다.
 *   unlinked      — 연동이 없고 채널 자료에도 그 게시물이 없다.
 *   not_found     — 연동은 살아 있는데 그 계정 게시물에서 주소를 찾지 못했다.
 *   error         — 메타가 오류로 답했다.
 */
export type MetricSource = "meta_api" | "partnership" | "channel_cache" | "unlinked" | "not_found" | "error";

export interface CollabPostRow {
  collabId: string;
  campaignId: string;
  creatorUsername: string;
  permalink: string;
  mediaId: string;
  mediaType: string;
  thumbnailUrl: string;
  postedAt: string | null;
  /** null 은 "받지 못했다"는 뜻이다. 0(아무도 보지 않았다)과 섞지 않는다. */
  views: number | null;
  likes: number | null;
  comments: number | null;
  source: MetricSource;
  note: string;
  collectedAt: string | null;
}

/** 게시물 주소에서 짧은 코드를 뽑는다. `/p/`, `/reel/`, `/reels/`, `/tv/` 를 모두 본다. */
export const shortcodeOf = (permalink: unknown): string => {
  const m = String(permalink || "").match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : "";
};

const norm = (raw: unknown) =>
  String(raw || "").trim().toLowerCase().replace(/^biz\//, "");

export const thumbOf = (media: any) =>
  String(media?.media_type || "").toUpperCase() === "VIDEO"
    ? String(media?.thumbnail_url || media?.media_url || "")
    : String(media?.media_url || media?.thumbnail_url || "");

/**
 * 연동 계정의 미디어 목록에서 그 주소의 게시물을 찾는다.
 *
 * 조회수까지 한 번에 받는 필드 조합을 먼저 쓴다. 권한이 없으면 그 요청이 통째로
 * 실패하므로, 실패하면 조회수 없는 조합으로 한 번 더 부른다 — 목록을 놓치면
 * 좋아요 · 댓글까지 함께 잃는다.
 */
export async function findMediaByPermalink(
  link: MetaLink,
  permalink: string,
): Promise<{ media: any | null; error: string; tokenDead: boolean }> {
  const token = String(link.accessToken || "");
  const code = shortcodeOf(permalink);
  if (!token || !code) return { media: null, error: code ? "" : "게시물 주소를 알아볼 수 없습니다.", tokenDead: false };

  const host = graphHostFor(link.tokenSource);
  let next =
    `https://${host}/me/media?fields=${encodeURIComponent(MEDIA_FIELDS_WITH_VIEWS)}` +
    `&limit=${LIST_LIMIT}&access_token=${encodeURIComponent(token)}`;
  let triedPlainFields = false;
  let lastError = "";

  for (let page = 0; page < LIST_PAGES && next; page += 1) {
    let data: any = {};
    let ok = false;
    try {
      const res = await fetch(next);
      data = (await res.json().catch(() => ({}))) as any;
      ok = res.ok;
      if (!ok) lastError = String(data?.error?.message || `HTTP ${res.status}`);
    } catch (e) {
      lastError = (e as Error)?.message || "요청 실패";
    }

    if (!ok) {
      if (isTokenInvalidError(data)) return { media: null, error: lastError, tokenDead: true };
      // 조회수 확장이 막힌 경우일 수 있다. 필드를 줄여 첫 페이지부터 한 번만 다시 본다.
      if (!triedPlainFields) {
        triedPlainFields = true;
        next =
          `https://${host}/me/media?fields=${encodeURIComponent(MEDIA_FIELDS)}` +
          `&limit=${LIST_LIMIT}&access_token=${encodeURIComponent(token)}`;
        page -= 1;
        continue;
      }
      return { media: null, error: lastError, tokenDead: false };
    }

    const items: any[] = Array.isArray(data?.data) ? data.data : [];
    const hit = items.find((m) => shortcodeOf(m?.permalink) === code);
    if (hit) return { media: hit, error: "", tokenDead: false };
    next = String(data?.paging?.next || "");
  }

  return { media: null, error: lastError, tokenDead: false };
}

/** 이미 찾아 둔 media_id 로 바로 조회한다. 목록을 훑지 않는 빠른 길. */
export async function fetchMediaById(
  link: MetaLink,
  mediaId: string,
): Promise<{ media: any | null; error: string; tokenDead: boolean }> {
  const token = String(link.accessToken || "");
  if (!token || !mediaId) return { media: null, error: "", tokenDead: false };
  const host = graphHostFor(link.tokenSource);
  try {
    const res = await fetch(
      `https://${host}/${encodeURIComponent(mediaId)}?fields=${encodeURIComponent(MEDIA_FIELDS)}` +
        `&access_token=${encodeURIComponent(token)}`,
    );
    const data = (await res.json().catch(() => ({}))) as any;
    if (res.ok) return { media: data, error: "", tokenDead: false };
    const message = String(data?.error?.message || `HTTP ${res.status}`);
    return { media: null, error: message, tokenDead: isTokenInvalidError(data) };
  } catch (e) {
    return { media: null, error: (e as Error)?.message || "요청 실패", tokenDead: false };
  }
}

/**
 * 연동 없이 맞춰 보는 길 — 인플루언서 채널에 저장해 둔 최근 게시물.
 *
 * 채널 지표(creator_channels.recent_reels / recent_feed)는 인플루언서가 자기 채널을
 * 동기화할 때 이미 받아 둔 것이다. 캠페인 연동이 없거나 만료된 사람도 채널 자료는
 * 있는 경우가 많아서, 그 안에 같은 게시물이 있으면 숫자를 그대로 쓴다. 우리가 새로
 * 부르는 호출이 아니므로 토큰 경계를 넘지 않는다.
 *
 * 한계는 그대로 남는다. 메타는 최근 게시물만 돌려주므로 오래된 캠페인 게시물은 이
 * 목록에서 밀려나 맞춰지지 않고, 마지막 동기화 시점의 숫자다. 그래서 출처를
 * 'channel_cache' 로 구분해 둔다 — 화면이 "연동하면 더 정확해진다"를 말할 근거다.
 */
async function findInChannelCache(
  db: any,
  creator: string,
  permalink: string,
): Promise<{ views: number | null; likes: number | null; comments: number | null; thumbnailUrl: string; postedAt: string | null } | null> {
  const code = shortcodeOf(permalink);
  if (!code || !creator) return null;
  const rows = (await db.sql`
    SELECT recent_reels, recent_feed FROM creator_channels
    WHERE LOWER(username) = ${creator}
    LIMIT 1
  `) as any[];
  const row = rows?.[0];
  if (!row) return null;

  const reels = Array.isArray(row.recent_reels) ? row.recent_reels : [];
  const feed = Array.isArray(row.recent_feed) ? row.recent_feed : [];
  // 릴스 쪽을 먼저 본다 — 피드 항목에는 조회수가 없다.
  const hit =
    reels.find((r: any) => shortcodeOf(r?.permalink) === code) ||
    feed.find((f: any) => shortcodeOf(f?.permalink) === code);
  if (!hit) return null;

  const num = (raw: unknown) => (typeof raw === "undefined" || raw === null ? null : intOf(raw));
  return {
    views: num(hit.views),
    likes: num(hit.likes),
    comments: num(hit.comments),
    thumbnailUrl: String(hit.thumbnailUrl || ""),
    postedAt: hit.timestamp ? String(hit.timestamp) : null,
  };
}

/* ── 파트너십 코드로 받기 ─────────────────────────────────────────────────────────────
 *
 * 메타 Partnership Ads Advertisable Content API:
 *   GET /{business_id}/partnership-ads-advertisable-content
 *       ?ig_user_id=<브랜드 인스타 계정>&ad_codes=[<코드>]
 *       &fields=content_id,permalink,organic_insights{reach,views,likes,comments,shares,saves}
 *   권한: business_management + instagram_branded_content_ads_brand + instagram_basic (메타 광고 연동에 이미 포함)
 *
 * 조회 주체는 캠페인 브랜드의 메타 광고 연동이 먼저이고, 없으면 픽스폴리오 계정(기본 inplace)이다.
 * 코드 자체가 크리에이터의 허가라서 비즈니스가 달라도 조회된다. 비즈니스 · 인스타 계정이 여러 개면
 * 조합을 차례로 시도한다. 토큰 · 원본 응답은 로그에 남기지 않는다.
 */
const PARTNERSHIP_FALLBACK_ACCOUNT = () =>
  String(process.env.IG_DISCOVERY_ACCOUNT || "inplace").trim().toLowerCase();

const partnershipCtxCache = new Map<string, { at: number; businesses: string[]; igUsers: string[] }>();

async function partnershipContext(account: string, token: string, proof: string) {
  const hit = partnershipCtxCache.get(account);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit;
  const [biz, pages] = await Promise.all([
    graphGet("me/businesses", token, { fields: "id", limit: 25 }, proof),
    graphGet("me/accounts", token, { fields: "instagram_business_account{id}", limit: 50 }, proof),
  ]);
  const businesses = (Array.isArray(biz.data?.data) ? biz.data.data : []).map((b: any) => String(b?.id || "")).filter(Boolean);
  const igUsers = [
    ...new Set(
      (Array.isArray(pages.data?.data) ? pages.data.data : [])
        .map((p: any) => String(p?.instagram_business_account?.id || ""))
        .filter(Boolean),
    ),
  ] as string[];
  const ctx = { at: Date.now(), businesses, igUsers };
  if (businesses.length && igUsers.length) partnershipCtxCache.set(account, ctx);
  return ctx;
}

type PartnershipHit =
  | {
      ok: true;
      contentId: string;
      views: number | null;
      likes: number | null;
      comments: number | null;
      reach: number | null;
      shares: number | null;
      saves: number | null;
      /** 미디어 직접 조회로 받은 사진(메타 임시 주소)과 게시자 아이디. 못 받으면 빈 값. */
      imageUrl: string;
      ownerUsername: string;
      imageNote: string;
    }
  | { ok: false; error: string };

const PARTNERSHIP_FIELDS = "content_id,permalink,organic_insights{reach,views,likes,comments,shares,saves}";

export async function lookupByPartnershipCode(code: string, accounts: string[]): Promise<PartnershipHit> {
  const clean = String(code || "").trim();
  if (!clean) return { ok: false, error: "파트너십 코드가 없습니다." };
  const list = [...new Set(accounts.map((a) => String(a || "").replace(/^biz\//, "").trim().toLowerCase()).filter(Boolean))];
  let lastError = "메타 광고 연동이 없어 파트너십 코드를 조회하지 못했습니다.";
  for (const account of list) {
    const stored = await readMetaAdsToken(account);
    if (!stored.ok) continue;
    const ctx = await partnershipContext(account, stored.token, stored.proof);
    if (!ctx.businesses.length || !ctx.igUsers.length) {
      lastError = "메타 연동에 비즈니스 또는 인스타그램 비즈니스 계정이 없습니다.";
      continue;
    }
    for (const business of ctx.businesses.slice(0, 5)) {
      for (const igUser of ctx.igUsers.slice(0, 3)) {
        const res = await graphGet(
          `${business}/partnership-ads-advertisable-content`,
          stored.token,
          { ig_user_id: igUser, ad_codes: [clean], fields: PARTNERSHIP_FIELDS },
          stored.proof,
        );
        if (!res.ok) {
          lastError = res.error || "메타가 파트너십 코드 조회를 거절했습니다.";
          continue;
        }
        const row = Array.isArray(res.data?.data) ? res.data.data[0] : null;
        if (!row) {
          lastError = "코드에 맞는 게시물을 찾지 못했습니다. 코드가 만료됐거나 다른 게시물의 코드일 수 있습니다.";
          continue;
        }
        let ins: any = row.organic_insights;
        if (Array.isArray(ins)) ins = ins[0];
        else if (ins && Array.isArray(ins.data)) ins = ins.data[0];
        const num = (v: unknown) => (v === null || typeof v === "undefined" ? null : intOf(v));
        // 사진은 이 조회가 주지 않는다. 받은 미디어 ID 로 한 번 더 물어본다(파트너 권한으로 열리는 경우).
        let imageUrl = "";
        let ownerUsername = "";
        let imageNote = "";
        const contentId = String(row.content_id || "");
        if (contentId) {
          const media = await graphGet(contentId, stored.token, { fields: "media_type,media_url,thumbnail_url,username" }, stored.proof);
          if (media.ok) {
            const type = String(media.data?.media_type || "");
            imageUrl = String(type === "VIDEO" ? media.data?.thumbnail_url || "" : media.data?.media_url || media.data?.thumbnail_url || "");
            ownerUsername = String(media.data?.username || "");
            if (!imageUrl) imageNote = `미디어 사진 없음(${type})`;
          } else {
            imageNote = `미디어 조회 ${media.errorCode || media.status || ""} ${String(media.error || "").slice(0, 60)}`;
          }
        }
        return {
          ok: true,
          imageUrl,
          ownerUsername,
          imageNote,
          contentId,
          views: num(ins?.views),
          likes: num(ins?.likes),
          comments: num(ins?.comments),
          reach: num(ins?.reach),
          shares: num(ins?.shares),
          saves: num(ins?.saves),
        };
      }
    }
  }
  return { ok: false, error: lastError.slice(0, 200) };
}

/** 표 한 줄과 그날의 스냅샷을 함께 남긴다. 성공·실패 모두 기록한다. */
async function persistRow(
  db: any,
  input: {
    collabId: string;
    campaignId: string;
    creatorUsername: string;
    permalink: string;
    mediaId: string;
    mediaType: string;
    thumbnailUrl: string;
    postedAt: string | null;
    views: number | null;
    likes: number | null;
    comments: number | null;
    reach?: number | null;
    shares?: number | null;
    saves?: number | null;
    source: MetricSource;
    note: string;
  },
) {
  await db.sql`
    INSERT INTO collab_post_metrics (
      collab_id, campaign_id, creator_username, permalink, media_id, media_type,
      thumbnail_url, posted_at, views, likes, comments, reach, shares, saves, source, note, collected_at, updated_at
    ) VALUES (
      ${input.collabId}, ${input.campaignId}, ${input.creatorUsername}, ${input.permalink},
      ${input.mediaId}, ${input.mediaType}, ${input.thumbnailUrl}, ${input.postedAt},
      ${input.views}, ${input.likes}, ${input.comments},
      ${input.reach ?? null}, ${input.shares ?? null}, ${input.saves ?? null},
      ${input.source}, ${input.note.slice(0, 300)},
      NOW(), NOW()
    )
    ON CONFLICT (collab_id) DO UPDATE SET
      campaign_id = EXCLUDED.campaign_id,
      creator_username = EXCLUDED.creator_username,
      permalink = EXCLUDED.permalink,
      -- 못 받은 값으로 이미 관측해 둔 값을 덮지 않는다. 한 번 본 숫자는 정산 근거다.
      media_id = COALESCE(NULLIF(EXCLUDED.media_id, ''), collab_post_metrics.media_id),
      media_type = COALESCE(NULLIF(EXCLUDED.media_type, ''), collab_post_metrics.media_type),
      thumbnail_url = COALESCE(NULLIF(EXCLUDED.thumbnail_url, ''), collab_post_metrics.thumbnail_url),
      posted_at = COALESCE(EXCLUDED.posted_at, collab_post_metrics.posted_at),
      views = COALESCE(EXCLUDED.views, collab_post_metrics.views),
      likes = COALESCE(EXCLUDED.likes, collab_post_metrics.likes),
      comments = COALESCE(EXCLUDED.comments, collab_post_metrics.comments),
      reach = COALESCE(EXCLUDED.reach, collab_post_metrics.reach),
      shares = COALESCE(EXCLUDED.shares, collab_post_metrics.shares),
      saves = COALESCE(EXCLUDED.saves, collab_post_metrics.saves),
      source = EXCLUDED.source,
      note = EXCLUDED.note,
      collected_at = NOW(),
      updated_at = NOW()
  `;

  // 실패한 조회로는 스냅샷을 남기지 않는다. 빈 점을 찍으면 그날 성과가 0 으로 읽힌다.
  if (input.views === null && input.likes === null && input.comments === null) return;
  const today = todayInSeoul();
  await db.sql`
    INSERT INTO collab_post_metric_snapshots (
      collab_id, captured_on, campaign_id, views, likes, comments
    ) VALUES (
      ${input.collabId}, ${today}::date, ${input.campaignId},
      ${input.views}, ${input.likes}, ${input.comments}
    )
    ON CONFLICT (collab_id, captured_on) DO UPDATE SET
      views = COALESCE(EXCLUDED.views, collab_post_metric_snapshots.views),
      likes = COALESCE(EXCLUDED.likes, collab_post_metric_snapshots.likes),
      comments = COALESCE(EXCLUDED.comments, collab_post_metric_snapshots.comments)
  `;
}

/**
 * 협업 한 건의 게시물 지표를 지금 받아 온다.
 *
 * `link` 를 넘기면 그 연동을 쓴다(캠페인 전체를 돌 때 같은 인플루언서의 연동을
 * 사람마다 한 번씩만 읽게 하기 위한 것이다).
 */
export async function collectCollabMetrics(
  db: any,
  collab: {
    id: string;
    campaign_id: string;
    creator_username: string;
    upload_url: string;
    media_id?: string;
    ad_code?: string;
    business_username?: string;
    instagram_handle?: string;
    thumbnail_url?: string;
  },
  opts: { link?: MetaLink | null } = {},
): Promise<{ ok: boolean; source: MetricSource }> {
  const creator = norm(collab.creator_username);
  const permalink = String(collab.upload_url || "").trim();
  const base = {
    collabId: collab.id,
    campaignId: collab.campaign_id,
    creatorUsername: creator,
    permalink,
    mediaId: String(collab.media_id || ""),
    mediaType: "",
    thumbnailUrl: "",
    postedAt: null as string | null,
    views: null as number | null,
    likes: null as number | null,
    comments: null as number | null,
  };

  /*
   * 파트너십 코드가 있으면 먼저 그것으로 받는다 — 브랜드 쪽 메타 연동으로 게시물의 오가닉
   * 인사이트를 그대로 받으므로, 인플루언서가 연동하지 않았어도 조회 · 도달까지 나온다.
   * 못 받으면(권한 · 코드 문제) 아래의 기존 길로 넘어가고, 그 사유를 기록에 남긴다.
   */
  let partnershipNote = "";
  const adCode = String(collab.ad_code || "").trim();
  if (adCode) {
    const hit = await lookupByPartnershipCode(adCode, [collab.business_username || "", PARTNERSHIP_FALLBACK_ACCOUNT()]);
    if (hit.ok) {
      // 게시물 사진은 한 번만 받아 둔다(이미 있으면 다시 부르지 않는다).
      const handle = String(collab.instagram_handle || "") || (creator.startsWith("ig:") ? creator.slice(3) : "");
      let thumbRes = { url: "", reason: "" };
      if (!collab.thumbnail_url) {
        // 1) 미디어 직접 조회로 받은 사진 2) 게시자 계정의 공개 프로필 최근 게시물에서 맞추기
        if (hit.imageUrl) {
          const url = await mirrorInstagramImage(hit.ownerUsername || handle, hit.imageUrl).catch(() => "");
          thumbRes = { url, reason: url ? "" : "사진 복사 실패" };
        }
        if (!thumbRes.url) {
          const viaProfile = await discoverPostThumbnailWithReason(hit.ownerUsername || handle, permalink, collab.business_username || "")
            .catch((e) => ({ url: "", reason: String((e as Error)?.message || "오류") }));
          thumbRes = viaProfile.url ? viaProfile : { url: "", reason: [hit.imageNote, viaProfile.reason].filter(Boolean).join(" / ") };
        }
      }
      const thumb = thumbRes.url;
      await persistRow(db, {
        ...base,
        thumbnailUrl: thumb,
        mediaId: hit.contentId || base.mediaId,
        // 사진을 못 받았으면 이유를 남긴다(숫자는 정상이라 화면에는 '사진 준비 중'만 보인다).
        views: hit.views,
        likes: hit.likes,
        comments: hit.comments,
        reach: hit.reach,
        shares: hit.shares,
        saves: hit.saves,
        source: "partnership",
        note: thumbRes.reason ? `사진: ${thumbRes.reason}` : "",
      });
      return { ok: true, source: "partnership" };
    }
    partnershipNote = hit.error;
  }

  /** 연동으로 못 받았을 때 채널 자료로 한 번 더 맞춰 본다. */
  const fallback = async (reason: string): Promise<{ ok: boolean; source: MetricSource }> => {
    const cached = await findInChannelCache(db, creator, permalink);
    if (cached) {
      await persistRow(db, {
        ...base,
        thumbnailUrl: cached.thumbnailUrl,
        postedAt: cached.postedAt,
        views: cached.views,
        likes: cached.likes,
        comments: cached.comments,
        source: "channel_cache",
        note: "인플루언서 채널에 저장된 최근 게시물에서 맞춘 값입니다.",
      });
      return { ok: true, source: "channel_cache" };
    }
    await persistRow(db, { ...base, source: "unlinked", note: partnershipNote ? `파트너십 코드 조회 실패: ${partnershipNote}` : reason });
    return { ok: false, source: "unlinked" };
  };

  // 연동은 세 화면이 함께 쓰는 하나다. 캠페인 보관함만 보면, 자동 디엠이나
  // 인사이트에서 계정을 붙인 인플루언서의 조회수가 영원히 빈칸으로 남는다.
  // 기능은 "collab" 으로 밝힌다 — 브랜드 매칭받기를 끊은 인플루언서의 게시물
  // 지표를 계속 받아 오면, 끊은 뒤에도 브랜드가 보는 숫자가 갱신된다.
  const link =
    opts.link !== undefined ? opts.link : (await resolveSharedLink(creator, "collab")).link;
  if (!linkIsUsable(link)) {
    return fallback(
      link
        ? "인플루언서의 인스타그램 연동이 만료되었습니다. 재연동하면 조회수까지 채워집니다."
        : "인플루언서가 인스타그램 계정을 연동하지 않았습니다.",
    );
  }

  // 이미 찾아 둔 미디어가 있으면 그 id 로 바로 간다. 실패하면(삭제·재업로드) 목록을 다시 훑는다.
  let found: { media: any | null; error: string; tokenDead: boolean } = base.mediaId
    ? await fetchMediaById(link!, base.mediaId)
    : { media: null, error: "", tokenDead: false };
  // 인플루언서가 게시물 링크를 바꿔 다시 냈으면 저장해 둔 id 는 예전 게시물이다. 그대로
  // 쓰면 새 링크 아래에 예전 게시물의 조회수 · 좋아요가 계속 찍힌다.
  if (
    found.media &&
    shortcodeOf(permalink) &&
    shortcodeOf(found.media.permalink) &&
    shortcodeOf(found.media.permalink) !== shortcodeOf(permalink)
  ) {
    found = { media: null, error: "", tokenDead: false };
  }
  if (!found.media && !found.tokenDead) {
    found = await findMediaByPermalink(link!, permalink);
  }

  if (found.tokenDead) {
    // 이 연동이 어느 보관함에 있었는지는 여기서 알 수 없다(불러온 쪽에서 넘겨받은
    // 값일 수 있다). 토큰이 같은 보관함을 찾아 표시한다.
    await markSharedLinkNeedsReauth(creator, link);
    return fallback("인플루언서의 인스타그램 연동이 만료되었습니다. 재연동하면 조회수까지 채워집니다.");
  }

  if (!found.media) {
    const cached = await findInChannelCache(db, creator, permalink);
    if (cached) {
      await persistRow(db, {
        ...base,
        thumbnailUrl: cached.thumbnailUrl,
        postedAt: cached.postedAt,
        views: cached.views,
        likes: cached.likes,
        comments: cached.comments,
        source: "channel_cache",
        note: "인플루언서 채널에 저장된 최근 게시물에서 맞춘 값입니다.",
      });
      return { ok: true, source: "channel_cache" };
    }
    const source: MetricSource = found.error ? "error" : "not_found";
    await persistRow(db, {
      ...base,
      source,
      note:
        found.error ||
        "연동된 계정의 최근 게시물에서 이 주소를 찾지 못했습니다. 다른 계정으로 올렸거나 게시물이 삭제되었을 수 있습니다.",
    });
    if (found.error) console.warn(`[post-metrics] ${collab.id} 조회 실패: ${found.error}`);
    return { ok: false, source };
  }

  const media = found.media;
  const mediaId = String(media?.id || base.mediaId || "");
  // 목록 요청에 조회수가 실려 왔으면 그대로 쓰고, 없으면 인사이트로 따로 묻는다.
  const views = viewsOnMedia(media) ?? (mediaId ? await fetchMediaViews(link!, mediaId) : null);

  await persistRow(db, {
    ...base,
    mediaId,
    mediaType: String(media?.media_product_type || media?.media_type || ""),
    thumbnailUrl: thumbOf(media),
    postedAt: media?.timestamp ? String(media.timestamp) : null,
    views,
    likes: typeof media?.like_count === "undefined" ? null : intOf(media.like_count),
    comments: typeof media?.comments_count === "undefined" ? null : intOf(media.comments_count),
    source: "meta_api",
    note: "",
  });
  return { ok: true, source: "meta_api" };
}

/**
 * 캠페인 하나의 게시물 지표를 훑어 갱신한다.
 *
 * 대상은 업로드 주소가 적힌 협업뿐이다. 아직 안 올린 협업에 대고 메타를 부를 이유가
 * 없다. `force` 가 아니면 최근에 받아 둔 줄은 건너뛴다.
 */
export async function collectCampaignMetrics(
  db: any,
  campaignId: string,
  opts: { force?: boolean; creatorUsername?: string } = {},
): Promise<{ attempted: number; collected: number; skipped: number }> {
  const rows = (await db.sql`
    SELECT c.id, c.campaign_id, c.creator_username, c.upload_url, c.ad_code, c.business_username, c.instagram_handle,
           m.media_id, m.collected_at, m.thumbnail_url
    FROM campaign_collabs c
    LEFT JOIN collab_post_metrics m ON m.collab_id = c.id
    WHERE c.campaign_id = ${campaignId}
      AND COALESCE(c.upload_url, '') <> ''
      AND c.cancelled_at IS NULL
      AND c.status <> 'cancelled'
      AND (${opts.creatorUsername || ""} = '' OR LOWER(c.creator_username) = ${opts.creatorUsername || ""})
    ORDER BY c.updated_at DESC
    LIMIT ${MAX_PER_RUN}
  `) as any[];

  const freshBefore = Date.now() - FRESH_HOURS * 3600_000;
  const targets = rows.filter((r) => {
    if (opts.force) return true;
    const at = r.collected_at ? new Date(r.collected_at).getTime() : 0;
    return !at || at < freshBefore;
  });

  if (targets.length === 0) {
    return { attempted: 0, collected: 0, skipped: rows.length };
  }

  // 같은 인플루언서의 연동은 한 번만 읽는다. 협업이 여러 건이어도 블롭 조회는 사람 수만큼이다.
  const linkCache = new Map<string, Promise<MetaLink | null>>();
  let collected = 0;
  await mapConcurrent(targets, 4, async row => {
    const creator = norm(row.creator_username);
    if (!linkCache.has(creator)) {
      linkCache.set(
        creator,
        resolveSharedLink(creator, "collab").then((r) => r.link),
      );
    }
    try {
      const res = await collectCollabMetrics(db, row, { link: await linkCache.get(creator) });
      if (res.ok) collected += 1;
    } catch (e) {
      console.warn(`[post-metrics] ${row.id} 수집 중 오류:`, (e as Error)?.message);
    }
  });

  return { attempted: targets.length, collected, skipped: rows.length - targets.length };
}

const numOrNull = (raw: unknown) => (raw === null || typeof raw === "undefined" ? null : intOf(raw));

const shapeRow = (row: any): CollabPostRow => ({
  collabId: row.collab_id,
  campaignId: row.campaign_id,
  creatorUsername: norm(row.creator_username),
  permalink: row.permalink || "",
  mediaId: row.media_id || "",
  mediaType: row.media_type || "",
  thumbnailUrl: row.thumbnail_url || "",
  postedAt: row.posted_at || null,
  views: numOrNull(row.views),
  likes: numOrNull(row.likes),
  comments: numOrNull(row.comments),
  source: (row.source || "meta_api") as MetricSource,
  note: row.note || "",
  collectedAt: row.collected_at || null,
});

const sumOrNull = (values: (number | null)[]) => {
  const valid = values.filter((v): v is number => v !== null);
  return valid.length === 0 ? null : valid.reduce((a, b) => a + b, 0);
};

/**
 * 일자별 추이.
 *
 * 조회수는 누적값이라, 어느 날 한 게시물의 스냅샷이 빠지면 그날 합계가 주저앉는다.
 * 그래서 게시물별 마지막 관측값을 날짜 순서대로 이어 붙인다(carry forward). 아직
 * 관측 전인 게시물은 0 으로 채우지 않는다 — 없는 값은 없는 값이다.
 */
function buildSeries(snapshots: any[]) {
  const dates = [...new Set(snapshots.map((s) => String(s.captured_on).slice(0, 10)))].sort();
  const last = new Map<string, { views: number | null; likes: number | null; comments: number | null }>();
  const byDate = new Map<string, any[]>();
  snapshots.forEach((s) => {
    const day = String(s.captured_on).slice(0, 10);
    const rows = byDate.get(day) || [];
    rows.push(s);
    byDate.set(day, rows);
  });

  return dates.map((date) => {
    (byDate.get(date) || []).forEach((s) => {
      last.set(s.collab_id, {
        views: numOrNull(s.views),
        likes: numOrNull(s.likes),
        comments: numOrNull(s.comments),
      });
    });
    const rows = [...last.values()];
    return {
      date,
      views: sumOrNull(rows.map((r) => r.views)) ?? 0,
      likes: sumOrNull(rows.map((r) => r.likes)) ?? 0,
      comments: sumOrNull(rows.map((r) => r.comments)) ?? 0,
    };
  });
}

/**
 * 캠페인 성과를 읽어 화면이 그릴 모양으로 만든다.
 *
 * `creatorUsername` 을 넘기면 그 사람의 게시물만 본다 — 인플루언서는 자기 성과만
 * 보고, 같은 캠페인의 다른 사람 숫자는 남의 자료다.
 */
export async function loadCampaignMetrics(
  db: any,
  campaignId: string,
  opts: { creatorUsername?: string; days?: number } = {},
) {
  const creator = norm(opts.creatorUsername);
  const days = opts.days || 30;

  const [metricRows, collabRows, snapshots] = await Promise.all([
    db.sql`
      SELECT * FROM collab_post_metrics
      WHERE campaign_id = ${campaignId}
        AND (${creator} = '' OR LOWER(creator_username) = ${creator})
      ORDER BY COALESCE(views, 0) DESC, posted_at DESC NULLS LAST
    `,
    db.sql`
      SELECT cc.id, cc.creator_username, cc.upload_url, cc.upload_confirmed_at,
             cc.status, cc.cancelled_at, COALESCE(ct.fee, 0) AS fee,
             -- 브랜드가 보는 금액은 보수가 아니라 광고비다(_shared/brand-billing.mts 와 같은 규칙):
             -- 명단 제시가가 있으면 그 값, 명단을 거쳤는데 비어 있으면 0, 아니면 보수.
             CASE
               WHEN COALESCE(cl.quoted_fee, 0) + COALESCE(cl.quoted_second_use_fee, 0) > 0
                 THEN COALESCE(cl.quoted_fee, 0) + COALESCE(cl.quoted_second_use_fee, 0)
               WHEN cl.id IS NOT NULL THEN 0
               ELSE COALESCE(ct.fee, 0)
             END AS brand_fee
      FROM campaign_collabs cc
      LEFT JOIN collab_terms ct ON ct.collab_id = cc.id
      -- 명단 행은 협업 아이디로 먼저, 아직 연결되지 않은 행(지원 수락으로 협업이 생긴 뒤
      -- 담당자가 따로 명단에 올린 경우)은 캠페인 + 인플루언서 아이디로 찾는다. 정산 탭
      -- (api-campaign-brand-settlement)과 같은 규칙이어야 두 화면의 금액이 같다.
      LEFT JOIN LATERAL (
        SELECT l.id, l.quoted_fee, l.quoted_second_use_fee
        FROM campaign_listups l
        WHERE l.campaign_id = cc.campaign_id
          AND (l.collab_id = cc.id OR LOWER(l.influencer_username) = LOWER(cc.creator_username))
        ORDER BY (l.collab_id = cc.id) DESC NULLS LAST
        LIMIT 1
      ) cl ON TRUE
      WHERE cc.campaign_id = ${campaignId}
        AND (${creator} = '' OR LOWER(cc.creator_username) = ${creator})
    `,
    db.sql`
      SELECT s.collab_id, s.captured_on, s.views, s.likes, s.comments
      FROM collab_post_metric_snapshots s
      WHERE s.campaign_id = ${campaignId}
        AND s.captured_on >= (CURRENT_DATE - ${days}::int)
        AND (${creator} = '' OR EXISTS (
              SELECT 1 FROM campaign_collabs c
              WHERE c.id = s.collab_id AND LOWER(c.creator_username) = ${creator}
            ))
      ORDER BY s.captured_on ASC
    `,
  ]);

  const posts = (metricRows as any[]).map(shapeRow);
  // 취소된 협업은 성과에서 뺀다. 목록에는 남지만 그 사람의 게시물은 이 캠페인의
  // 결과가 아니고, 지급액도 나가지 않았다.
  const collabs = (collabRows as any[]).filter(
    (c) => !c.cancelled_at && c.status !== "cancelled",
  );
  const liveIds = new Set(collabs.map((c) => String(c.id)));
  const feeOf = new Map(collabs.map((c) => [String(c.id), intOf(c.fee)]));
  const brandFeeOf = new Map(collabs.map((c) => [String(c.id), intOf(c.brand_fee)]));
  const withUpload = collabs.filter((c) => String(c.upload_url || "").trim());

  // 숫자가 실제로 들어온 줄만 합산한다. 실패로 남은 줄은 0 이 아니라 없는 값이다.
  const live = posts.filter((p) => liveIds.has(p.collabId));
  const measured = live.filter((p) => p.source === "meta_api" || p.source === "channel_cache");
  const views = sumOrNull(measured.map((p) => p.views));
  const likes = sumOrNull(measured.map((p) => p.likes));
  const comments = sumOrNull(measured.map((p) => p.comments));
  const engagements = likes === null && comments === null ? null : (likes || 0) + (comments || 0);

  return {
    posts: live,
    series: buildSeries((snapshots as any[]).filter((s: any) => liveIds.has(String(s.collab_id)))),
    totals: {
      /** 협업 수 · 업로드된 게시물 수 · 실제로 숫자를 받은 게시물 수. */
      collabCount: collabs.length,
      uploadedCount: withUpload.length,
      measuredCount: measured.length,
      views,
      likes,
      comments,
      engagements,
      /** 조회수를 한 건이라도 받았는가. 화면이 CPV 를 계산할 근거다. */
      viewsAvailable: measured.some((p) => p.views !== null && p.views > 0),
      /** 연동이 없어 못 받은 게시물 수. 화면이 "무엇을 하면 채워지는지"를 말할 근거다. */
      unlinkedCount: live.filter((p) => p.source === "unlinked").length,
      /** 채널 자료로 맞춘 게시물 수. 연동으로 받은 값보다 오래된 숫자일 수 있다. */
      cachedCount: live.filter((p) => p.source === "channel_cache").length,
      notFoundCount: live.filter((p) => p.source === "not_found").length,
      /**
       * 집계된 게시물에 실제로 나간 지급액의 합.
       *
       * CPV 를 캠페인 예산으로 계산하면 절반만 집계된 캠페인의 단가가 실제보다 두 배
       * 나쁘게 보인다. 그래서 "집계된 게시물의 지급액 ÷ 그 게시물의 조회수"로 센다 —
       * 분자와 분모가 같은 게시물에서 나온 값이어야 단가가 뜻을 갖는다.
       */
      measuredSpend: measured.reduce((sum, p) => sum + (feeOf.get(p.collabId) || 0), 0),
      totalSpend: collabs.reduce((sum, c) => sum + intOf(c.fee), 0),
      /** 위 두 값의 브랜드용(광고비 기준). 브랜드 응답에는 이 값이 지급액 자리에 들어간다. */
      brandMeasuredSpend: measured.reduce((sum, p) => sum + (brandFeeOf.get(p.collabId) || 0), 0),
      brandTotalSpend: collabs.reduce((sum, c) => sum + intOf(c.brand_fee), 0),
      collectedAt:
        live.map((p) => p.collectedAt).filter(Boolean).sort().slice(-1)[0] || null,
    },
  };
}
