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
export const REEL_ACTOR = "apify~instagram-reel-scraper";
/** 범용 인스타 수집기: 계정이 태그된 게시물(태그됨 탭) 수집에 쓴다. */
export const IG_SCRAPER = "apify~instagram-scraper";
/** 틱톡: 해시태그 · 검색어 영상, 프로필(최근 영상) 모두 같은 업체 수집기를 쓴다. */
export const TIKTOK_ACTOR = "clockworks~tiktok-scraper";
/** 틱톡 계정은 인스타 아이디와 겹치지 않게 앞에 붙인다. */
export const TIKTOK_PREFIX = "tt:";
/** 시장(국가 · 언어권). kr 외에는 AI 가 캡션 · 소개글로 다시 확인한다. */
export const MARKETS = ["kr", "jp", "en", "vn", "th", "id"] as const;
export type Market = (typeof MARKETS)[number];
/** 평소 릴스 반응을 볼 최근 릴스 수. */
export const RECENT_REELS = 5;

/** 한 번의 수집에서 프로필을 받을 최대 인원(비용 상한). */
export const MAX_PROFILES_PER_RUN = 400;
/** 이 기간 안에 이미 받은 프로필은 다시 받지 않는다. */
export const PROFILE_FRESH_DAYS = 3;

export const TIERS = [
  { key: "nano", label: "나노", min: 1_000, max: 10_000 },
  { key: "micro", label: "마이크로", min: 10_000, max: 100_000 },
  { key: "macro", label: "매크로", min: 100_000, max: 500_000 },
  // 메가는 50만 이상 전부(100만 넘는 크리에이터도 포함).
  { key: "mega", label: "메가", min: 500_000, max: 1_000_000_000 },
] as const;
export type TierKey = (typeof TIERS)[number]["key"];

export function tierOf(followers: number): TierKey | "" {
  for (const t of TIERS) if (followers >= t.min && followers < t.max) return t.key;
  return "";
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
    if (res.status === 402 || /limit|quota|disabled|payment/i.test(reason)) {
      throw new Error("Apify 월 사용 한도에 도달했어요. Apify 요금제를 올리거나 다음 달 1일까지 기다려 주세요.");
    }
    throw new Error(`Apify 요청 실패 (${reason})`);
  }
  return body as any;
}

export type ApifyRun = { id: string; status: string; datasetId: string };

const shapeRun = (d: any): ApifyRun => ({ id: String(d?.id || ""), status: String(d?.status || ""), datasetId: String(d?.defaultDatasetId || "") });

export async function startActor(actor: string, input: Record<string, unknown>, opts: { timeoutSecs?: number } = {}): Promise<ApifyRun> {
  const q = opts.timeoutSecs ? `?timeout=${Math.round(opts.timeoutSecs)}` : "";
  const body = await apify(`/acts/${actor}/runs${q}`, { method: "POST", body: JSON.stringify(input) });
  return shapeRun(body?.data);
}

/** 돌고 있는 수집을 멈춘다(이미 끝났으면 무시). */
export async function abortRun(runId: string) {
  if (!runId) return;
  await apify(`/actor-runs/${encodeURIComponent(runId)}/abort`, { method: "POST" }).catch(() => null);
}

export async function getRun(runId: string): Promise<ApifyRun> {
  const body = await apify(`/actor-runs/${encodeURIComponent(runId)}`);
  return shapeRun(body?.data);
}

export async function datasetItems(datasetId: string, limit = 5000, fields: string[] = []): Promise<any[]> {
  // fields 를 주면 필요한 칸만 1,000개씩 나눠 받는다(릴스 결과는 항목마다 커서 한꺼번에 받으면 메모리가 넘친다).
  if (fields.length) {
    const out: any[] = [];
    for (let offset = 0; offset < limit; offset += 1000) {
      const body = await apify(`/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&offset=${offset}&limit=${Math.min(1000, limit - offset)}&fields=${encodeURIComponent(fields.join(","))}`);
      const page = Array.isArray(body) ? body : [];
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  }
  const body = await apify(`/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&limit=${limit}`);
  return Array.isArray(body) ? body : [];
}

/** 최근 릴스 단계에서 쓰는 칸. */
export const REEL_FIELDS = ["ownerUsername", "owner", "username", "shortCode", "id", "url", "timestamp", "videoPlayCount", "videoViewCount", "playCount", "viewCount", "likesCount", "commentsCount", "displayUrl", "videoUrl", "caption", "isSponsored", "paidPartnership"];

/** 진행 중이 아닌 상태(성공 · 실패 · 중단 · 시간 초과). */
export const RUN_FINISHED = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const viewsOf = (p: any) => Math.max(num(p?.videoPlayCount), num(p?.videoViewCount), num(p?.playCount), num(p?.viewCount));
const cleanUsername = (v: unknown) => String(v || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9._]/g, "").slice(0, 60);

/**
 * 릴스 결과 → 작성자별 (등장 횟수, 가장 반응 좋은 릴스, 반응 점수).
 * 반응 점수는 조회수 · 좋아요 · 댓글을 합친 값이다(팔로워를 아직 모르는 단계라 절대값으로 본다).
 * 좋아요 1개는 조회 20회, 댓글 1개는 조회 100회만큼 친다 — 댓글이 가장 적극적인 반응이기 때문이다.
 * 같은 릴스가 해시태그 · 키워드 양쪽에서 나오면 한 번만 센다.
 */
export function ownersFromHashtagItems(items: any[]) {
  const owners = new Map<string, { hits: number; reaction: number; reelViews: number[]; best: { url: string; views: number; likes: number; comments: number } }>();
  const seen = new Set<string>();
  for (const it of items) {
    const u = cleanUsername(it?.ownerUsername);
    if (!u) continue;
    const key = String(it?.shortCode || it?.id || it?.url || "");
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const views = viewsOf(it);
    const likes = num(it?.likesCount);
    const comments = num(it?.commentsCount);
    const reaction = views + likes * 20 + comments * 100;
    const cur = owners.get(u) || { hits: 0, reaction: 0, reelViews: [], best: { url: "", views: 0, likes: 0, comments: 0 } };
    cur.hits += 1;
    if (views > 0 && cur.reelViews.length < 20) cur.reelViews.push(views);
    if (reaction > cur.reaction) {
      cur.reaction = reaction;
      cur.best = { url: safeText(it?.url, 300), views, likes, comments };
    }
    owners.set(u, cur);
  }
  return owners;
}

/**
 * 회사 · 브랜드 · 매장 계정으로 보이는지(1차 규칙). 반응이 좋은 브랜드 공식 계정이 순위에 섞이는 것을 막는다.
 * 규칙에 안 걸린 계정도 이어서 AI 가 다시 본다. 개인 크리에이터가 흔히 쓰는 "협업 문의"는 신호로 보지 않는다.
 */
const BRAND_CATEGORIES = /^(brand|product\/service|shopping & retail|retail company|cosmetics store|clothing \(brand\)|clothing store|company|business center|local business|e-commerce website|furniture store|interior design studio|skin care service|hair salon|beauty salon|commercial & industrial|consulting agency|advertising\/marketing|media\/news company|magazine|news & media website)$/i;
const BRAND_BIO = /(공식\s*(계정|인스타|스토어)|official\b|고객\s*센터|사업자\s*(등록)?\s*번호|통신판매업|자사몰|공식몰|온라인\s*몰|스마트\s*스토어|입점\s*문의|도매|대량\s*구매|본사|영업\s*시간)/i;

/**
 * AI 로 만든 가상 인물(버추얼 인플루언서) 계정인지(1차 규칙). 실제 사람이 아니라 협업 대상이 아니다.
 * 인스타의 'AI로 생성한 프로필' 표시, 소개 · 캡션의 가상인간 · AI 모델 표현을 본다. AI 분류가 한 번 더 본다.
 */
const VIRTUAL_TEXT = /(AI\s*로\s*생성|AI\s*생성|AI\s*(인플루언서|모델|캐릭터|휴먼|아티스트|그림|이미지)|가상\s*(인간|인물|인플루언서)|버추얼\s*(인플루언서|휴먼)|virtual\s*(influencer|human|model)|ai[\s-]*generated|made\s*(with|by)\s*ai|#ai(art|model|girl|influencer|generated|beauty)?\b)/i;

const AI_FLAG_KEY = /"(is_?ai\w*|ai_?(generated|agent\w*|info|label|creator)\w*)"\s*:\s*(true|"[^"]{1,40}")/i;

export function looksVirtual(p: any): boolean {
  // 고정 게시물은 예전에 크게 터진 것이 많아 평소 반응을 부풀린다. 고정이 아닌 최근 게시물로 본다(전부 고정이면 그대로).
  const allPosts: any[] = Array.isArray(p?.latestPosts) ? p.latestPosts.slice(0, 12) : [];
  const unpinned = allPosts.filter((x) => !x?.isPinned);
  const posts: any[] = unpinned.length >= 3 ? unpinned : allPosts;
  const text = `${p?.fullName || ""} ${p?.biography || ""} ${posts.map((x) => x?.caption || "").join(" ")}`;
  if (p?.isAiGenerated || p?.is_ai_generated || p?.aiGenerated) return true;
  // 인스타의 'AI로 생성한 프로필' 표시가 어떤 이름의 칸으로 오는지 업체마다 달라서, 원본 전체에서 AI 표시 칸을 찾는다.
  try {
    const raw = JSON.stringify(p).slice(0, 200_000);
    if (AI_FLAG_KEY.test(raw)) return true;
    if (/AI\s*로\s*생성한\s*프로필|AI[-\s]*generated\s*profile|made\s*with\s*AI/i.test(raw)) return true;
  } catch {
    // 원본을 못 읽으면 글만 본다.
  }
  return VIRTUAL_TEXT.test(text);
}

export function looksLikeBrand(p: any): boolean {
  const cat = String(p?.businessCategoryName || "").trim();
  if (cat && BRAND_CATEGORIES.test(cat)) return true;
  return BRAND_BIO.test(`${p?.fullName || ""} ${p?.biography || ""}`);
}

/**
 * 저장용 글자 정리. 이모지가 많은 캡션을 글자 수로 자르면 이모지 한가운데가 잘려 깨진 문자가 남고,
 * DB(JSON)가 그 문자를 거부한다. 글자 단위로 자르고, 깨진 문자와 제어 문자를 지운다.
 */
export function safeText(v: unknown, max: number): string {
  const cleaned = String(v ?? "")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  return Array.from(cleaned).slice(0, max).join("");
}

/** 소개글 · 캡션에 적힌 연락처(이메일 · 전화번호)는 저장하지 않는다. */
export function stripContacts(v: unknown): string {
  return String(v ?? "")
    .replace(/[A-Za-z0-9._%+-]+\s*@\s*[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g, "")
    .replace(/(\+?82[-\s.]?)?0?1[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, "")
    .replace(/0\d{1,2}[-\s.]\d{3,4}[-\s.]\d{4}/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** 광고 · 협찬 게시물인지(캡션 표기 또는 인스타 유료 파트너십 표시). */
const AD_TEXT = /(#\s*(광고|협찬|유료광고|제품제공)(?!아님)|#\s*(ad|sponsored|pr)\b|유료\s*광고|광고\s*포함|제품\s*(을|를)?\s*제공\s*받|협찬\s*(을|를)?\s*받|paid\s*partnership|sponsored)/i;
export function isAdPost(x: any): boolean {
  if (x?.isSponsored || x?.paidPartnership || x?.isPaidPartnership) return true;
  return AD_TEXT.test(String(x?.caption || ""));
}

/** 댓글 이벤트 · 추첨 · 공구 신청 게시물인지(캡션). 이런 게시물은 댓글이 평소보다 크게 몰린다. */
const EVENT_TEXT = /(이벤트|추첨|경품|당첨|증정|기프티콘|giveaway|댓글\s*(을|를)?\s*(남겨|달아|적어|주시면|주세요|로)|댓글\s*이벤트|공구|공동구매|링크\s*(를|을)?\s*(dm|디엠)|dm\s*(으로|로)\s*(보내|드려)|선착순|comment\s+to\s+win|to\s+enter|winner|give\s*away|プレゼント企画|プレゼントキャンペーン|懸賞|フォロー&いいね|แจก|ของรางวัล|ร่วมสนุก|quà\s*tặng|mini\s*game|bagi[-\s]?bagi|giveaway\s*time)/i;
/**
 * 댓글 자동 DM(“댓글에 '가방' 남기면 링크 보내드려요”) 게시물. 댓글이 키워드 입력이라 평소 소통으로 보지 않는다.
 */
export const COMMENT_TRIGGER = /(댓글\s*(에|로|창에)?\s*[‘’'"“”「」\[(]?[^\s/]{0,12}[‘’'"“”」\])]?\s*(이라고|라고)?\s*(남겨|달아|적어|써)|(자동|10초|바로)\S{0,4}\s*\S{0,6}\s*(dm|디엠|메시지)|(dm|디엠)\s*(으로|로)?\s*(링크|보내|발송|드려|드릴)|comment\s+[“"']?[a-z0-9가-힣]{2,15}[”"']?\s+(and|&|to|for|below)\b|コメントで\S{0,10}(dm|DM|送り))/i;
export function isEventPost(x: any): boolean {
  const t = String(x?.caption || "");
  return EVENT_TEXT.test(t) || COMMENT_TRIGGER.test(t);
}

const HANGUL = /[가-힣]/;
const LANG: Record<string, RegExp> = {
  kr: HANGUL,
  jp: /[\u3040-\u30ff]/,
  th: /[\u0e00-\u0e7f]/,
  vn: /[a-zA-Zăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/,
  en: /[a-zA-Z]/,
  id: /[a-zA-Z]/,
};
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
  content_ok: boolean;
  score: number;
  recent_captions: string;
  /** 최근 게시물 중 광고 · 협찬 수와, 광고 반응 ÷ 일반 반응(둘 다 있을 때만). */
  ad_count: number;
  ad_retention: number | null;
  /** 이벤트 게시물 댓글을 보정한 평균 댓글(점수용)과 이벤트 게시물 수. */
  avg_comments_adj: number;
  med_likes: number;
  med_comments: number;
  event_count: number;
  /** 최근 게시물 썸네일 주소(최대 4개). AI 가 본인이 직접 나오는 계정인지 볼 때 쓴다. */
  recent_images: string[];
  /** 회사 · 브랜드 규칙에 걸렸는지(집계용, 저장하지 않는다). */
  brand_rule: boolean;
  /** AI 가상 인물 규칙에 걸렸는지(집계용, 저장하지 않는다). */
  virtual_rule: boolean;
};

/**
 * 프로필 수집 결과 한 건 → 저장할 행.
 *
 * 점수(0~100)는 같은 등급 안에서 비교하려고 만든 것이다. 반응은 조회수 · 좋아요 · 댓글을 모두 본다.
 *   조회 반응 30 — 최근 릴스 조회수(중앙값) ÷ 팔로워. 3배 이상이면 만점.
 *   좋아요 반응 20 — 최근 게시물 평균 좋아요 ÷ 팔로워. 5% 이상이면 만점.
 *   댓글 반응 20 — 최근 게시물 평균 댓글 ÷ 팔로워. 0.5% 이상이면 만점.
 *   꾸준함 15    — 최근 30일 게시물 수. 8개 이상이면 만점.
 *   최근성 15    — 마지막 게시물이 3일 안이면 만점, 7일 0.7, 30일 0.4.
 * 릴스 조회수가 없으면 조회 반응 몫을 좋아요 · 댓글에 반씩 나눈다. 참여율이 25%를 넘으면 비정상으로 보고 절반만 준다.
 */
export function profileToRow(p: any, now = Date.now(), reelViews: number[] = [], market: string = "kr"): ProfileRow | null {
  const base = cleanUsername(p?.username);
  const username = base && p?.platform === "tiktok" ? `${TIKTOK_PREFIX}${base}` : base;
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
  // 프로필 수집 결과에는 조회수가 빠져 있는 경우가 많다. 그때는 검색 · 해시태그로 받은 이 사람의 릴스 조회수를 쓴다.
  const postViews = posts.map(viewsOf).filter((v) => v > 0);
  const views = postViews.length ? postViews : reelViews.filter((v) => v > 0);
  const medViews = median(views);

  const er = followers ? ((avgLikes + avgComments) / followers) * 100 : 0;
  const vr = followers ? medViews / followers : 0;

  const text = `${p?.fullName || ""} ${p?.biography || ""} ${posts.map((x) => x?.caption || "").join(" ")}`;
  // 한국은 한글이 있어야 한다. 다른 시장은 그 나라 글자가 보이는지만 1차로 보고, 국가는 AI 가 다시 판단한다.
  const korean = (LANG[market] || HANGUL).test(text);
  const tier = tierOf(followers);
  const isPrivate = Boolean(p?.private);
  // 광고 반응 유지율: 광고 게시물 반응(좋아요 + 댓글) 중앙값 ÷ 일반 게시물 반응 중앙값.
  const reactionOf = (x: any) => num(x?.likesCount) + num(x?.commentsCount);
  const adPosts = posts.filter(isAdPost);
  const plainPosts = posts.filter((x) => !isAdPost(x));
  const adMed = median(adPosts.map(reactionOf));
  const plainMed = median(plainPosts.map(reactionOf));
  const adRetention = adPosts.length && plainPosts.length && plainMed > 0 ? Math.round((adMed / plainMed) * 1000) / 1000 : null;

  // 이벤트 게시물 댓글 보정: 그 사람의 일반 게시물 댓글 중앙값의 2배까지만 센다(일반 게시물이 없으면 30%만).
  const eventPosts = posts.filter(isEventPost);
  const normalComments = posts.filter((x) => !isEventPost(x)).map((x) => num(x?.commentsCount));
  const normalMed = median(normalComments);
  const adjComments = posts.map((x) => {
    const c = num(x?.commentsCount);
    if (!isEventPost(x)) return c;
    const capped = normalComments.length ? Math.min(c, Math.max(normalMed * 2, 1)) : c * 0.3;
    // 좋아요가 보이면 좋아요의 30%까지만(일반 게시물은 댓글이 좋아요의 10~20% 수준).
    const l = num(x?.likesCount);
    return l > 0 ? Math.min(capped, l * 0.3) : capped;
  });
  const avgCommentsAdj = posts.length ? adjComments.reduce((a, b) => a + b, 0) / posts.length : 0;
  // 점수용 평소 반응: 중앙값(게시물 하나만 터진 계정이 위로 오지 않게).
  const medLikes = median(likes);
  const medComments = median(adjComments);

  const brand = looksLikeBrand(p);
  const virtual = looksVirtual(p);
  const eligible = !brand && !virtual && Boolean(tier) && !isPrivate && korean && num(p?.postsCount) >= 9 && last > 0 && now - last <= 30 * DAY && er >= 0.3;

  const v = Math.min(vr / 3, 1);
  const l = followers ? Math.min((avgLikes / followers) * 100 / 5, 1) : 0;
  const c = followers ? Math.min((avgComments / followers) * 100 / 0.5, 1) : 0;
  const a = Math.min(posts30d / 8, 1);
  const age = last ? (now - last) / DAY : Infinity;
  const r = age <= 3 ? 1 : age <= 7 ? 0.7 : age <= 30 ? 0.4 : 0;
  let score = views.length
    ? 30 * v + 20 * l + 20 * c + 15 * a + 15 * r
    : 35 * l + 35 * c + 15 * a + 15 * r;
  if (er > 25) score *= 0.5;

  const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  return {
    username,
    full_name: safeText(stripContacts(p?.fullName), 120),
    biography: safeText(stripContacts(p?.biography), 600),
    profile_pic_url: safeText(p?.profilePicUrlHD || p?.profilePicUrl, 600),
    business_category: safeText(p?.businessCategoryName, 80),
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
    // 콘텐츠 랭킹 후보: 순위 조건(게시 수 · 참여율 · 최근 게시)과 상관없이 브랜드 · 가상 · 비공개 · 해외만 아니면.
    content_ok: !brand && !virtual && Boolean(tier) && !isPrivate && korean,
    score: round(score, 1),
    recent_images: posts
      .map((x) => safeText(x?.displayUrl || x?.thumbnailUrl || "", 800))
      .filter((u) => /^https:\/\//.test(u))
      .slice(0, 4),
    ad_count: adPosts.length,
    avg_comments_adj: Math.round(avgCommentsAdj),
    med_likes: Math.round(medLikes * 10) / 10,
    med_comments: Math.round(medComments * 10) / 10,
    event_count: eventPosts.length,
    ad_retention: adRetention,
    brand_rule: brand,
    virtual_rule: virtual,
    recent_captions: safeText(posts.slice(0, 6).map((x) => safeText(stripContacts(String(x?.caption || "").replace(/\s+/g, " ")), 160)).filter(Boolean).join(" / "), 1000),
  };
}

/** 최근 릴스 결과 → 사람별 최근 릴스 조회수(최신순, 최대 RECENT_REELS 개). */
/** 최근 릴스 결과 → 사람별 가장 반응 좋은 릴스(대표 릴스). */
export function bestRecentReel(items: any[]): Map<string, { url: string; views: number; likes: number; comments: number }> {
  const out = new Map<string, { url: string; views: number; likes: number; comments: number }>();
  for (const it of items) {
    const u = cleanUsername(it?.ownerUsername || it?.owner?.username || it?.username);
    if (!u) continue;
    // 대표 릴스도 최근 게시물에서만: 고정 게시물과 60일이 지난 게시물은 뺀다(예전에 터진 고정 릴스가 대표가 되지 않게).
    if (it?.isPinned) continue;
    const t = Date.parse(String(it?.timestamp || ""));
    if (Number.isFinite(t) && Date.now() - t > 60 * 86_400_000) continue;
    const views = viewsOf(it);
    const cur = out.get(u);
    if (!cur || views > cur.views) {
      out.set(u, { url: safeText(it?.url || (it?.shortCode ? `https://www.instagram.com/reel/${it.shortCode}/` : ""), 300), views, likes: num(it?.likesCount), comments: num(it?.commentsCount) });
    }
  }
  return out;
}

export function recentReelViews(items: any[]): Map<string, number[]> {
  const by = new Map<string, { t: number; v: number }[]>();
  const seen = new Set<string>();
  for (const it of items) {
    const u = cleanUsername(it?.ownerUsername || it?.owner?.username || it?.username);
    if (!u) continue;
    const key = String(it?.shortCode || it?.id || it?.url || "");
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const v = viewsOf(it);
    const t = Date.parse(String(it?.timestamp || "")) || 0;
    (by.get(u) || by.set(u, []).get(u)!).push({ t, v });
  }
  const out = new Map<string, number[]>();
  for (const [u, list] of by) {
    out.set(u, list.sort((a, b) => b.t - a.t).slice(0, RECENT_REELS).map((x) => x.v));
  }
  return out;
}

export const medianOf = (xs: number[]) => median(xs);
/** 콘텐츠 랭킹용: 최근 릴스 결과 → 릴스 한 편씩(인스타). 썸네일 주소는 몇 시간 뒤 막히므로 받은 자리에서 보관한다. */
export type ContentRow = { code: string; username: string; url: string; caption: string; thumb_url: string; video_url: string; posted_at: string | null; views: number; likes: number; comments: number; is_ad: boolean };
export function contentsFromReelItems(items: any[]): ContentRow[] {
  const out = new Map<string, ContentRow>();
  for (const it of items) {
    const u = cleanUsername(it?.ownerUsername || it?.owner?.username || it?.username);
    const code = String(it?.shortCode || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    if (!u || !code) continue;
    const t = Date.parse(String(it?.timestamp || ""));
    const caption = String(it?.caption || "");
    out.set(code, {
      code,
      username: u,
      url: `https://www.instagram.com/reel/${code}/`,
      caption: safeText(stripContacts(caption.replace(/\s+/g, " ")), 300),
      thumb_url: safeText(it?.displayUrl || "", 800),
      video_url: safeText(it?.videoUrl || "", 3000),
      posted_at: Number.isFinite(t) ? new Date(t).toISOString() : null,
      views: Math.round(viewsOf(it)),
      likes: Math.max(0, Math.round(num(it?.likesCount))),
      comments: Math.max(0, Math.round(num(it?.commentsCount))),
      is_ad: Boolean(it?.isSponsored || it?.paidPartnership) || isAdPost(it),
    });
  }
  return [...out.values()];
}



/* ───────────────────────── 틱톡 ───────────────────────── */

const ttName = (it: any) => cleanUsername(it?.authorMeta?.name || it?.author?.uniqueId || it?.authorMeta?.uniqueId);
const ttViews = (it: any) => num(it?.playCount ?? it?.stats?.playCount);
const ttLikes = (it: any) => num(it?.diggCount ?? it?.stats?.diggCount);
const ttComments = (it: any) => num(it?.commentCount ?? it?.stats?.commentCount);
const ttUrl = (it: any, name: string) => safeText(it?.webVideoUrl || (it?.id ? `https://www.tiktok.com/@${name}/video/${it.id}` : ""), 300);

/** 틱톡 해시태그 · 검색 영상 → 작성자별(인스타 ownersFromHashtagItems 와 같은 모양). 키는 'tt:아이디'. */
export function ownersFromTikTokItems(items: any[]) {
  const owners = new Map<string, { hits: number; reaction: number; reelViews: number[]; best: { url: string; views: number; likes: number; comments: number } }>();
  const seen = new Set<string>();
  for (const it of items) {
    const name = ttName(it);
    if (!name) continue;
    const key = String(it?.id || it?.webVideoUrl || "");
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const views = ttViews(it);
    const likes = ttLikes(it);
    const comments = ttComments(it);
    const reaction = views + likes * 20 + comments * 100;
    const u = `${TIKTOK_PREFIX}${name}`;
    const cur = owners.get(u) || { hits: 0, reaction: 0, reelViews: [], best: { url: "", views: 0, likes: 0, comments: 0 } };
    cur.hits += 1;
    if (views > 0 && cur.reelViews.length < 20) cur.reelViews.push(views);
    if (reaction > cur.reaction) {
      cur.reaction = reaction;
      cur.best = { url: ttUrl(it, name), views, likes, comments };
    }
    owners.set(u, cur);
  }
  return owners;
}

/**
 * 틱톡 프로필 수집 결과(최근 영상 목록, 영상마다 작성자 정보가 붙어 있다) → 작성자별로 인스타 프로필과 같은 모양.
 * 그대로 profileToRow 에 넣는다. 최근 영상 조회수가 있으니 따로 릴스를 받을 필요가 없다.
 */
export function tiktokProfiles(items: any[]): any[] {
  const by = new Map<string, any[]>();
  for (const it of items) {
    const name = ttName(it);
    if (!name) continue;
    (by.get(name) || by.set(name, []).get(name)!).push(it);
  }
  const out: any[] = [];
  for (const [name, list] of by) {
    const a = list[0]?.authorMeta || {};
    const videos = list
      .map((v) => ({ v, t: Date.parse(String(v?.createTimeISO || "")) || num(v?.createTime) * 1000 || 0 }))
      .sort((x, y) => y.t - x.t)
      .slice(0, 12);
    out.push({
      platform: "tiktok",
      username: name,
      fullName: a.nickName || a.nickname || "",
      biography: a.signature || "",
      profilePicUrl: a.avatar || a.originalAvatarUrl || "",
      followersCount: num(a.fans),
      followsCount: num(a.following),
      postsCount: num(a.video),
      private: Boolean(a.privateAccount),
      verified: Boolean(a.verified),
      isBusinessAccount: Boolean(a.commerceUserInfo?.commerceUser || a.ttSeller),
      businessCategoryName: a.commerceUserInfo?.category || "",
      latestPosts: videos.map(({ v, t }) => ({
        timestamp: t ? new Date(t).toISOString() : "",
        likesCount: ttLikes(v),
        commentsCount: ttComments(v),
        videoPlayCount: ttViews(v),
        caption: String(v?.text || ""),
        displayUrl: v?.videoMeta?.coverUrl || v?.videoMeta?.originalCoverUrl || "",
        url: ttUrl(v, name),
        isSponsored: Boolean(v?.isAd || v?.isSponsored),
      })),
    });
  }
  return out;
}

/** 틱톡 영상 수집기에 넘길 칸(필요한 것만 받아 메모리를 아낀다). */
export const TIKTOK_FIELDS = ["id", "text", "createTime", "createTimeISO", "playCount", "diggCount", "commentCount", "webVideoUrl", "videoMeta", "isAd", "isSponsored", "authorMeta", "author", "stats"];
