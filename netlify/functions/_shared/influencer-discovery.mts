/**
 * 인플루언서 발굴 — Apify 연동과 점수 계산.
 *
 * 흐름: ① 카테고리 해시태그의 릴스(apify/instagram-hashtag-scraper) → 작성자 아이디 모으기
 *      ② 작성자 프로필(apify/instagram-profile-scraper) → 팔로워 · 최근 게시물 반응 · 릴스 조회수
 *      ③ 등급 · 점수 계산 → 등급별 TOP 100
 *
 * 토큰(APIFY_TOKEN)은 서버 환경변수에만 있고 요청 헤더로만 보낸다(주소에 싣지 않는다). 응답 원문은
 * 로그에 남기지 않는다.
 */

const APIFY_BASE = "https://api.apify.com/v2";
export const HASHTAG_ACTOR = "apify~instagram-hashtag-scraper";
export const PROFILE_ACTOR = "apify~instagram-profile-scraper";

/** 한 번의 수집에서 프로필을 받을 최대 인원(비용 상한). */
export const MAX_PROFILES_PER_RUN = 400;
/** 이 기간 안에 이미 받은 프로필은 다시 받지 않는다. */
export const PROFILE_FRESH_DAYS = 3;

export const TIERS = [
  { key: "nano", label: "나노", min: 1_000, max: 10_000 },
  { key: "micro", label: "마이크로", min: 10_000, max: 100_000 },
  { key: "macro", label: "매크로", min: 100_000, max: 500_000 },
  { key: "mega", label: "메가", min: 500_000, max: 1_000_000 },
] as const;
export type TierKey = (typeof TIERS)[number]["key"];

export function tierOf(followers: number): TierKey | "" {
  for (const t of TIERS) if (followers >= t.min && followers < t.max) return t.key;
  return followers === 1_000_000 ? "mega" : "";
}

export function apifyConfigured() {
  return Boolean(process.env.APIFY_TOKEN);
}

async function apify(path: string, init: RequestInit = {}) {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN 이 설정되지 않았어요.");
  const res = await fetch(`${APIFY_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    // 원문은 남기지 않고 업체가 준 짧은 사유만 쓴다.
    const reason = String((body as any)?.error?.type || res.status);
    throw new Error(`Apify 요청 실패 (${reason})`);
  }
  return body as any;
}

export type ApifyRun = { id: string; status: string; datasetId: string };

const shapeRun = (d: any): ApifyRun => ({ id: String(d?.id || ""), status: String(d?.status || ""), datasetId: String(d?.defaultDatasetId || "") });

export async function startActor(actor: string, input: Record<string, unknown>): Promise<ApifyRun> {
  const body = await apify(`/acts/${actor}/runs`, { method: "POST", body: JSON.stringify(input) });
  return shapeRun(body?.data);
}

export async function getRun(runId: string): Promise<ApifyRun> {
  const body = await apify(`/actor-runs/${encodeURIComponent(runId)}`);
  return shapeRun(body?.data);
}

export async function datasetItems(datasetId: string, limit = 5000): Promise<any[]> {
  const body = await apify(`/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&limit=${limit}`);
  return Array.isArray(body) ? body : [];
}

/** 진행 중이 아닌 상태(성공 · 실패 · 중단 · 시간 초과). */
export const RUN_FINISHED = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const viewsOf = (p: any) => Math.max(num(p?.videoPlayCount), num(p?.videoViewCount), num(p?.playCount), num(p?.viewCount));
const cleanUsername = (v: unknown) => String(v || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9._]/g, "").slice(0, 60);

/** 해시태그 결과 → 작성자별 (등장 횟수, 가장 반응 좋은 게시물). */
export function ownersFromHashtagItems(items: any[]) {
  const owners = new Map<string, { hits: number; best: { url: string; views: number; likes: number } }>();
  for (const it of items) {
    const u = cleanUsername(it?.ownerUsername);
    if (!u) continue;
    const views = viewsOf(it);
    const likes = num(it?.likesCount);
    const cur = owners.get(u) || { hits: 0, best: { url: "", views: 0, likes: 0 } };
    cur.hits += 1;
    if (views > cur.best.views || (views === cur.best.views && likes > cur.best.likes)) {
      cur.best = { url: String(it?.url || "").slice(0, 300), views, likes };
    }
    owners.set(u, cur);
  }
  return owners;
}

const HANGUL = /[가-힣]/;
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const DAY = 86_400_000;

export type ProfileRow = {
  username: string;
  full_name: string;
  biography: string;
  profile_pic_url: string;
  business_category: string;
  is_business: boolean;
  is_private: boolean;
  is_verified: boolean;
  is_korean: boolean;
  followers: number;
  follows: number;
  posts_count: number;
  avg_likes: number;
  avg_comments: number;
  avg_views: number;
  engagement_rate: number;
  view_rate: number;
  posts_30d: number;
  last_post_at: string | null;
  tier: string;
  eligible: boolean;
  score: number;
  recent_captions: string;
};

/**
 * 프로필 수집 결과 한 건 → 저장할 행.
 *
 * 점수(0~100)는 같은 등급 안에서 비교하려고 만든 것이다.
 *   릴스 반응 45 — 최근 릴스 조회수(중앙값) ÷ 팔로워. 3배 이상이면 만점.
 *   참여율 30    — (평균 좋아요 + 평균 댓글) ÷ 팔로워. 6% 이상이면 만점.
 *   꾸준함 15    — 최근 30일 게시물 수. 8개 이상이면 만점.
 *   최근성 10    — 마지막 게시물이 3일 안이면 만점, 7일 0.7, 30일 0.4.
 * 릴스가 없으면 릴스 반응 몫을 참여율로 옮긴다. 참여율이 25%를 넘으면 비정상으로 보고 절반만 준다.
 */
export function profileToRow(p: any, now = Date.now()): ProfileRow | null {
  const username = cleanUsername(p?.username);
  if (!username) return null;
  const followers = Math.round(num(p?.followersCount));
  const posts: any[] = Array.isArray(p?.latestPosts) ? p.latestPosts.slice(0, 12) : [];
  const times = posts.map((x) => Date.parse(String(x?.timestamp || ""))).filter((t) => Number.isFinite(t));
  const last = times.length ? Math.max(...times) : 0;
  const posts30d = times.filter((t) => now - t <= 30 * DAY).length;

  const likes = posts.map((x) => num(x?.likesCount));
  const comments = posts.map((x) => num(x?.commentsCount));
  const avgLikes = posts.length ? likes.reduce((a, b) => a + b, 0) / posts.length : 0;
  const avgComments = posts.length ? comments.reduce((a, b) => a + b, 0) / posts.length : 0;
  const views = posts.map(viewsOf).filter((v) => v > 0);
  const medViews = median(views);

  const er = followers ? ((avgLikes + avgComments) / followers) * 100 : 0;
  const vr = followers ? medViews / followers : 0;

  const text = `${p?.fullName || ""} ${p?.biography || ""} ${posts.map((x) => x?.caption || "").join(" ")}`;
  const korean = HANGUL.test(text);
  const tier = tierOf(followers);
  const isPrivate = Boolean(p?.private);
  const eligible = Boolean(tier) && !isPrivate && korean && num(p?.postsCount) >= 9 && last > 0 && now - last <= 30 * DAY && er >= 0.3;

  const v = Math.min(vr / 3, 1);
  const e = Math.min(er / 6, 1);
  const a = Math.min(posts30d / 8, 1);
  const age = last ? (now - last) / DAY : Infinity;
  const r = age <= 3 ? 1 : age <= 7 ? 0.7 : age <= 30 ? 0.4 : 0;
  let score = views.length ? 45 * v + 30 * e + 15 * a + 10 * r : 75 * e + 15 * a + 10 * r;
  if (er > 25) score *= 0.5;

  const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  return {
    username,
    full_name: String(p?.fullName || "").slice(0, 120),
    biography: String(p?.biography || "").slice(0, 600),
    profile_pic_url: String(p?.profilePicUrlHD || p?.profilePicUrl || "").slice(0, 600),
    business_category: String(p?.businessCategoryName || "").slice(0, 80),
    is_business: Boolean(p?.isBusinessAccount),
    is_private: isPrivate,
    is_verified: Boolean(p?.verified),
    is_korean: korean,
    followers,
    follows: Math.round(num(p?.followsCount)),
    posts_count: Math.round(num(p?.postsCount)),
    avg_likes: Math.round(avgLikes),
    avg_comments: Math.round(avgComments),
    avg_views: Math.round(medViews),
    engagement_rate: round(er),
    view_rate: round(vr, 3),
    posts_30d: posts30d,
    last_post_at: last ? new Date(last).toISOString() : null,
    tier,
    eligible,
    score: round(score, 1),
    recent_captions: posts.slice(0, 6).map((x) => String(x?.caption || "").replace(/\s+/g, " ").trim().slice(0, 160)).filter(Boolean).join(" / ").slice(0, 1000),
  };
}
