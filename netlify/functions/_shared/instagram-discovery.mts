import { getStore } from "@netlify/blobs";
import { fetchAllowed } from "./allowed-fetch.mts";
import { graphGet } from "./meta-ads-graph.mts";
import { readMetaAdsToken } from "./meta-ads.mts";
import { safeKeyPrefix } from "./upload-media.mts";

/**
 * 인스타 아이디로 공개 프로필을 받는다 — 메타 공식 API(Business Discovery).
 *
 * 브랜드가 인스타 링크로 추가한 인플루언서는 가입하지 않아 연동 토큰이 없다. 그래서 우리
 * 쪽 인스타 비즈니스 계정(기본 inplace — 메타 광고 연동이 되어 있어야 한다)으로 상대 계정의
 * 공개 정보를 조회한다: 팔로워 · 팔로잉 · 게시물 수 · 프로필 사진 · 이름.
 *
 *   권한: instagram_basic · instagram_manage_insights · pages_read_engagement (페이스북 로그인)
 *   대상: 비즈니스 · 크리에이터 계정만. 개인 계정 · 없는 계정은 not_professional.
 *
 * 프로필 사진 주소는 서명 · 만료 시각이 박힌 임시 주소라 우리 저장소에 복사해 둔다.
 * 토큰 · 원본 응답은 로그에 남기지 않는다.
 */

const DISCOVERY_ACCOUNT = () =>
  String(process.env.IG_DISCOVERY_ACCOUNT || "inplace").trim().toLowerCase();

export type DiscoveredProfile =
  | {
      ok: true;
      username: string;
      name: string;
      followers: number | null;
      follows: number | null;
      mediaCount: number | null;
      profilePictureUrl: string;
      recentMedia: DiscoveredMedia[];
    }
  | { ok: false; reason: "not_professional" | "unavailable"; detail?: "no_link" | "no_ig_account" | "graph_error" };

export type DiscoveredMedia = {
  id: string;
  permalink: string;
  type: string;
  /** 사진이면 사진, 영상이면 표지(받을 수 있을 때). 저장 전에는 메타 임시 주소. */
  imageUrl: string;
  likes: number | null;
  comments: number | null;
  views: number | null;
  timestamp: string;
};

const PROFILE_FIELDS = "username,name,profile_picture_url,followers_count,follows_count,media_count";
const MEDIA_FIELDS = "id,media_type,media_url,thumbnail_url,permalink,timestamp";
/**
 * 게시물 반응(썸네일 아래 조회수 · 좋아요 · 댓글). 공개 프로필 조회가 필드를 거절하면(100) 하나씩 덜어 낸다:
 * 조회수 포함 → 좋아요 · 댓글만 → 썸네일만 → 프로필만.
 */
const MEDIA_FIELD_SETS = [`${MEDIA_FIELDS},like_count,comments_count,view_count`, `${MEDIA_FIELDS},like_count,comments_count`, MEDIA_FIELDS];

const cachedIgUserId = new Map<string, { id: string; at: number }>();

/** 조회 주체(우리 인스타 비즈니스 계정)의 IG 사용자 ID. 페이지에 연결된 첫 인스타 계정. */
async function discoveryIgUserId(account: string, token: string, proof: string): Promise<string> {
  const hit = cachedIgUserId.get(account);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.id;
  const res = await graphGet("me/accounts", token, { fields: "instagram_business_account{id}", limit: 50 }, proof);
  if (!res.ok) return "";
  const row = (Array.isArray(res.data?.data) ? res.data.data : []).find((p: any) => p?.instagram_business_account?.id);
  const id = row ? String(row.instagram_business_account.id) : "";
  if (id) cachedIgUserId.set(account, { id, at: Date.now() });
  return id;
}

/**
 * 조회에 쓸 연동을 고른다. 캠페인 브랜드가 메타 광고 연동을 해 두었으면 그 연동을 먼저 쓰고,
 * 없거나 그 연동에 인스타 비즈니스 계정이 없으면 픽스폴리오 계정(IG_DISCOVERY_ACCOUNT)으로 대신한다.
 */
export async function discoverInstagramProfile(handle: string, preferAccount = ""): Promise<DiscoveredProfile> {
  const clean = String(handle || "").replace(/^@/, "").trim().toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(clean)) return { ok: false, reason: "not_professional" };
  const accounts = [...new Set([preferAccount, DISCOVERY_ACCOUNT()].map((a) => String(a || "").replace(/^biz\//, "").trim().toLowerCase()).filter(Boolean))];
  let last: DiscoveredProfile = { ok: false, reason: "unavailable", detail: "no_link" };
  for (const account of accounts) {
    last = await discoverWith(account, clean);
    // 상대 계정 자체의 결과(받음 · 개인 계정)는 다른 연동으로 다시 물어도 같다.
    if (last.ok || last.reason === "not_professional") return last;
  }
  return last;
}

async function discoverWith(account: string, clean: string): Promise<DiscoveredProfile> {
  const stored = await readMetaAdsToken(account);
  if (!stored.ok) {
    console.warn("[ig-discovery] 조회용 메타 연동 없음:", stored.reason);
    return { ok: false, reason: "unavailable", detail: "no_link" };
  }
  const igUserId = await discoveryIgUserId(account, stored.token, stored.proof);
  if (!igUserId) {
    console.warn("[ig-discovery] 조회용 인스타 비즈니스 계정을 찾지 못함");
    return { ok: false, reason: "unavailable", detail: "no_ig_account" };
  }
  // 최근 게시물 3개도 함께 받는다. 게시물 칸 때문에 거절되면(필드 미지원 등) 프로필만 다시 받는다.
  let res: Awaited<ReturnType<typeof graphGet>> | null = null;
  for (const fields of MEDIA_FIELD_SETS) {
    res = await graphGet(
      igUserId,
      stored.token,
      { fields: `business_discovery.username(${clean}){${PROFILE_FIELDS},media.limit(3){${fields}}}` },
      stored.proof,
    );
    if (res.ok || res.errorCode !== 100) break;
  }
  if (res && !res.ok && res.errorCode === 100) {
    res = await graphGet(
      igUserId,
      stored.token,
      { fields: `business_discovery.username(${clean}){${PROFILE_FIELDS}}` },
      stored.proof,
    );
  }
  if (!res || !res.ok) {
    // 110/2207013: 계정이 없거나 비즈니스 · 크리에이터 계정이 아님.
    if (res.errorCode === 110 || res.errorSubcode === 2207013) return { ok: false, reason: "not_professional" };
    console.warn("[ig-discovery] 조회 실패:", res.errorCode || res.status, res.errorSubcode || "");
    return { ok: false, reason: "unavailable", detail: "graph_error" };
  }
  const bd = res.data?.business_discovery;
  if (!bd) return { ok: false, reason: "not_professional" };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    ok: true,
    username: String(bd.username || clean),
    name: String(bd.name || ""),
    followers: num(bd.followers_count),
    follows: num(bd.follows_count),
    mediaCount: num(bd.media_count),
    profilePictureUrl: String(bd.profile_picture_url || ""),
    recentMedia: (Array.isArray(bd.media?.data) ? bd.media.data : []).slice(0, 3).map((m: any) => {
      const type = String(m?.media_type || "");
      return {
        id: String(m?.id || ""),
        permalink: String(m?.permalink || ""),
        type,
        imageUrl: String(type === "VIDEO" ? m?.thumbnail_url || "" : m?.media_url || m?.thumbnail_url || ""),
        likes: num(m?.like_count),
        comments: num(m?.comments_count),
        views: num(m?.view_count),
        timestamp: String(m?.timestamp || ""),
      };
    }),
  };
}

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** 프로필 사진을 우리 저장소에 복사한다. 실패하면 빈 문자열. */
async function mirrorAvatar(handle: string, source: string, folder = "collab-avatar"): Promise<string> {
  if (!source) return "";
  try {
    const res = await fetchAllowed(
      source,
      { signal: AbortSignal.timeout(6000) },
      (u) => u.protocol === "https:" && ["cdninstagram.com", "fbcdn.net"].some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`)),
    );
    if (!res.ok) return "";
    const type = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ext = IMAGE_TYPES[type];
    if (!ext) return "";
    const buffer = await res.arrayBuffer();
    if (!buffer.byteLength || buffer.byteLength > 3 * 1024 * 1024) return "";
    const key = `${folder}/${safeKeyPrefix(handle)}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
    await getStore("images").set(key, buffer, { metadata: { contentType: type } });
    return `/api/images/${key}`;
  } catch (e) {
    console.warn("[ig-discovery] 프로필 사진 저장 실패:", (e as Error)?.message);
    return "";
  }
}

/** 협업 한 줄의 인스타 공개 프로필을 받아 저장한다. 실패해도 예전 값은 남긴다. */
export async function refreshCollabProfile(db: any, collabId: string, handle: string, businessUsername = ""): Promise<void> {
  try {
    const p = await discoverInstagramProfile(handle, businessUsername);
    if (!p.ok) {
      await db.sql`
        UPDATE campaign_collabs
        SET ig_lookup_status = ${p.detail ? `${p.reason}:${p.detail}` : p.reason}, ig_checked_at = NOW()
        WHERE id = ${collabId}
      `;
      return;
    }
    const image = await mirrorAvatar(handle, p.profilePictureUrl);
    // 게시물 표지도 우리 저장소로(메타 주소는 며칠 뒤 만료된다). 못 받은 장은 빈 칸으로 둔다.
    const media = [];
    for (const m of p.recentMedia) {
      media.push({ ...m, imageUrl: m.imageUrl ? await mirrorAvatar(handle, m.imageUrl, "collab-media") : "" });
    }
    await db.sql`
      UPDATE campaign_collabs
      SET ig_followers = ${p.followers}, ig_follows = ${p.follows}, ig_media_count = ${p.mediaCount},
          ig_profile_name = ${p.name.slice(0, 100)},
          ig_profile_image = CASE WHEN ${image} = '' THEN ig_profile_image ELSE ${image} END,
          ig_recent_media = ${JSON.stringify(media)}::jsonb,
          ig_lookup_status = 'ok', ig_checked_at = NOW()
      WHERE id = ${collabId}
    `;
  } catch (e) {
    console.warn("[ig-discovery] 저장 실패:", (e as Error)?.message);
  }
}

/**
 * 프로필은 인플루언서를 등록할 때 한 번만 받는다(그 시점 기준). 다시 갱신하지 않는다.
 *
 * 예외는 등록 때 받지 못한 경우뿐이다 — 조회용 연동이 아직 없었거나 메타가 잠깐 거절한 경우
 * (unavailable). 그런 줄만 목록을 열 때 5분 간격으로 다시 시도한다. 받은 줄(ok)과 개인 계정
 * (not_professional)은 다시 묻지 않는다.
 */
export async function refreshStaleCollabProfiles(db: any, campaignId: string, limit = 6): Promise<void> {
  // 연동을 다시 하고 바로 확인할 수 있게 5분 간격으로 다시 시도한다.
  const cutoff = new Date(Date.now() - 5 * 60_000).toISOString();
  const rows = (await db.sql`
    SELECT id, instagram_handle, business_username FROM campaign_collabs
    WHERE campaign_id = ${campaignId} AND self_managed = TRUE AND status <> 'cancelled'
      AND instagram_handle <> ''
      AND (
        COALESCE(ig_lookup_status, '') = '' OR ig_lookup_status LIKE 'unavailable%'
        -- 게시물 반응(좋아요 · 댓글 · 조회수)을 받기 전(2026-12-03)에 받은 줄도 한 번만 다시 받는다.
        OR (ig_lookup_status = 'ok' AND ig_checked_at < '2026-12-03T11:00:00Z')
      )
      AND (ig_checked_at IS NULL OR ig_checked_at < ${cutoff})
    ORDER BY ig_checked_at ASC NULLS FIRST
    LIMIT ${limit}
  `) as any[];
  for (const r of rows) await refreshCollabProfile(db, String(r.id), String(r.instagram_handle), String(r.business_username || ""));
}

/**
 * 게시물 한 장의 표지를 받아 우리 저장소에 복사한다 — 캠페인 이력 카드의 게시물 사진.
 *
 * 파트너십 코드 조회는 숫자만 주고 사진은 주지 않는다. 그래서 공개 프로필 조회(Business Discovery)로
 * 그 계정의 최근 게시물 목록을 받아 게시물 주소의 짧은 코드로 맞춘다. 영상이면 표지(thumbnail_url).
 * 메타 사진 주소는 며칠 뒤 만료되므로 복사해 둔 주소를 돌려준다. 못 찾으면 빈 문자열.
 */
export async function discoverPostThumbnail(handle: string, permalink: string, preferAccount = ""): Promise<string> {
  return (await discoverPostThumbnailWithReason(handle, permalink, preferAccount)).url;
}

/** 표지와 함께 못 받은 이유를 돌려준다(기록용 — 토큰 · 원본 응답은 싣지 않는다). */
export async function discoverPostThumbnailWithReason(handle: string, permalink: string, preferAccount = ""): Promise<{ url: string; reason: string }> {
  const clean = String(handle || "").replace(/^@/, "").replace(/^ig:/, "").trim().toLowerCase();
  const code = (String(permalink || "").match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i) || [])[1] || "";
  if (!/^[a-z0-9._]{1,30}$/.test(clean) || !code) return { url: "", reason: "계정 또는 게시물 주소 없음" };
  let reason = "조회용 메타 연동 없음";
  const accounts = [...new Set([preferAccount, DISCOVERY_ACCOUNT()].map((a) => String(a || "").replace(/^biz\//, "").trim().toLowerCase()).filter(Boolean))];
  for (const account of accounts) {
    const stored = await readMetaAdsToken(account);
    if (!stored.ok) continue;
    const igUserId = await discoveryIgUserId(account, stored.token, stored.proof);
    if (!igUserId) { reason = "조회용 인스타 비즈니스 계정 없음"; continue; }
    const res = await graphGet(
      igUserId,
      stored.token,
      { fields: `business_discovery.username(${clean}){media.limit(50){permalink,media_type,media_url,thumbnail_url}}` },
      stored.proof,
    );
    if (!res.ok) { reason = `조회 실패 ${res.errorCode || res.status || ""} ${String(res.error || "").slice(0, 80)}`; continue; }
    const list = Array.isArray(res.data?.business_discovery?.media?.data) ? res.data.business_discovery.media.data : [];
    const hit = list.find((m: any) => String(m?.permalink || "").includes(`/${code}`));
    if (!hit) return { url: "", reason: `최근 게시물 ${list.length}개 중 없음` };
    const type = String(hit.media_type || "");
    const source = String(type === "VIDEO" ? hit.thumbnail_url || "" : hit.media_url || hit.thumbnail_url || "");
    if (!source) return { url: "", reason: `사진 주소 없음(${type})` };
    const url = await mirrorAvatar(clean, source, "collab-post");
    return { url, reason: url ? "" : "사진 복사 실패" };
  }
  return { url: "", reason };
}

/** 인스타 사진 주소를 우리 저장소에 복사한다(밖에서 쓰는 이름). */
export const mirrorInstagramImage = (handle: string, source: string, folder = "collab-post") =>
  mirrorAvatar(String(handle || "post").replace(/^@/, "").replace(/^ig:/, "") || "post", source, folder);
