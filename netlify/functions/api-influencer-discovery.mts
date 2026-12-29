import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { requireOperator } from "./_shared/manager-auth.mts";
import { mosaicToken } from "./_shared/discovery-mosaic.mts";
import { CREDIT_COSTS, MONTHLY_CREDITS, ensureCredits, listupReserve, refundCredits, spendCredits } from "./_shared/brand-credits.mts";
import { requireSignedInUser } from "./_shared/user-auth.mts";
import { MAX_ROUNDS, cleanPostUrl, collectDemands, demandSummary, etaSeconds } from "./_shared/discovery-listup.mts";
import { CONTENT_CATEGORIES, CONTENT_TIERS, contentRanking, listupPosts, markWanted, prepareListupPosts, startContentsRun } from "./_shared/discovery-contents.mts";
import { brandUnlock } from "./_shared/brand-unlock.mts";
import { megaStatus, startMegaDiscovery, startMegaFollowing, stopMega } from "./_shared/discovery-mega.mts";
import { BRAND_CATEGORIES, brandPipelineStatus, brandRanking, brandTopPosts, addBrands, expandBrandSources, retryBrandDiscovery, startBrandDiscovery, startBrandSnowball, stopBrandPipeline, reingestBrands, resumeBrandPipeline, startBrandPipeline, type BrandSort } from "./_shared/discovery-brands.mts";
import { PROFILE_ACTOR, TIERS, apifyConfigured, datasetItems, getRun, startActor } from "./_shared/influencer-discovery.mts";
import { ALL_TIER, ALL_TIER_KEYS, TIER_LIMIT } from "./_shared/discovery-score.mts";
import { publishWeekly, rankTier, rankTierBy, saveWeeklySettings, startFill, startWeekly, weeklySettings } from "./_shared/discovery-weekly.mts";
import { DISCOVERY_AI_MODEL, aiConfigured, pingAi } from "./_shared/influencer-discovery-ai.mts";
import { categoryMeta, moodCandidates, repairReelViews, startMoodRuns, retryDiscoveryRun, startDiscoveryRun, startClassifyRun, startExpandRun, startFillRun } from "./_shared/influencer-discovery-runs.mts";
import { hikerUsedToday } from "./_shared/hiker-collect.mts";
import { hikerGet } from "./_shared/hikerapi.mts";
import { wakeDiscoveryWorker } from "./_shared/discovery-worker.mts";

/**
 * 인플루언서 발굴(운영자 전용).
 *
 *   GET                                      카테고리 · 등급별 인원 · 최근 수집 실행
 *   GET  ?category=beauty&tier=micro&q=약사  그 카테고리 · 등급의 TOP 100 (q: 직업 · 특징 · 소개 검색)
 *   POST { action: "retry", id }               실패한 수집을 받은 결과로 다시 처리(새로 수집하지 않음)
 *   POST { action: "advance" }               진행 중인 수집을 맡은 백그라운드 작업을 깨운다(화면이 열려 있는 동안 주기적으로)
 *   POST { action: "saveCategory", key, label, hashtags, keywords }
 *   POST { action: "deleteCategory", key }
 *   POST { action: "run", category, resultsLimit }
 *   POST { action: "run", category, resultsLimit, keywords?, hashtags?, maxProfiles?, brands?, brandReels? }  brands: 브랜드가 태그한 크리에이터를 후보로  keywords · hashtags는 이번 수집에만 쓴다
 *   POST { action: "exclude", username, excluded }
 *
 * 브랜드 계정(브랜드 대시보드)은 순위 보기(GET, 확정 순위만)와
 *   POST { action: "aiListup", category, tiers, brief, postUrl?, count }   AI 인플루언서 리스트업 시작(백그라운드)
 *   GET  ?listup=<id>                                                    진행 상황 · 결과
 *   GET  ?listups=1                                                      최근 리스트업 10건
 * 만 쓸 수 있다. 수집 설정 · 실행 기록 · 점수는 보이지 않는다.
 */

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
// 랭킹에는 메가를 노출하지 않는다(나노 · 마이크로 · 매크로까지).
// 순위 등급: 메가(50만 이상)는 따로 두지 않고 매크로에 넣는다(매크로 = 10만 이상).
const RANK_TIERS = TIERS.filter((t) => t.key !== "mega").map((t) => (t.key === "macro" ? { ...t, max: 1_000_000_000, range: "10만~50만 이상" } : t));
const TIER_KEYS = [...RANK_TIERS.map((t) => t.key), "all"] as string[];
const LIMITS = [20, 30, 50, 100];

const cleanHashtags = (raw: unknown) =>
  [...new Set(
    (Array.isArray(raw) ? raw : String(raw || "").split(/[,\n\s]+/))
      .map((h) => String(h || "").trim().replace(/^#/, "").replace(/[^\p{L}\p{M}\p{N}_]/gu, "").slice(0, 40))
      .filter(Boolean),
  )].slice(0, 30);

/** 인스타 검색어: 띄어쓰기를 살린다. */
const cleanKeywords = (raw: unknown) =>
  [...new Set(
    (Array.isArray(raw) ? raw : String(raw || "").split(/[,\n]+/))
      .map((k) => String(k || "").replace(/[#\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40))
      .filter(Boolean),
  )].slice(0, 30);
const arr = (v: any) => (typeof v === "string" ? JSON.parse(v || "[]") : v || []);

const shapeRun = (r: any) => {
  const stats = typeof r.stats === "string" ? JSON.parse(r.stats || "{}") : r.stats || {};
  const { best: _best, usernames: _usernames, ...rest } = stats;
  return {
    id: Number(r.id),
    category: String(r.category_key),
    stage: String(r.stage),
    hashtags: arr(r.hashtags),
    keywords: arr(r.keywords),
    resultsLimit: Number(r.results_limit || 0),
    stats: rest,
    error: String(r.error || ""),
    createdBy: String(r.created_by || ""),
    createdAt: r.created_at,
    finishedAt: r.finished_at,
  };
};

const shapeProfile = (r: any, rank: number) => ({
  rank,
  username: String(r.username),
  fullName: String(r.full_name || ""),
  biography: String(r.biography || ""),
  businessCategory: String(r.business_category || ""),
  isVerified: Boolean(r.is_verified),
  followers: Number(r.followers || 0),
  avgLikes: Number(r.avg_likes || 0),
  avgComments: Number(r.avg_comments || 0),
  avgViews: Number(r.avg_views || 0),
  engagementRate: Number(r.engagement_rate || 0),
  viewRate: Number(r.view_rate || 0),
  posts30d: Number(r.posts_30d || 0),
  reelViews: typeof r.reel_views === "string" ? JSON.parse(r.reel_views || "[]") : r.reel_views || [],
  reelsCollected: Boolean(r.reels_collected_at),
  hitRate: r.hit_rate === null || r.hit_rate === undefined ? null : Number(r.hit_rate),
  adCount: Number(r.ad_count || 0),
  adRetention: r.ad_retention === null || r.ad_retention === undefined ? null : Number(r.ad_retention),
  lastPostAt: r.last_post_at,
  score: Number(r.score || 0),
  tier: String(r.tier || ""),
  categories: typeof r.categories === "string" ? JSON.parse(r.categories) : r.categories || [],
  topPost: typeof r.top_post === "string" ? JSON.parse(r.top_post || "{}") : r.top_post || {},
  ai: r.ai_classified_at
    ? {
        accountType: String(r.ai_account_type || ""),
        contentStyle: String(r.ai_style || ""),
        categories: typeof r.ai_categories === "string" ? JSON.parse(r.ai_categories) : r.ai_categories || [],
        jobs: typeof r.ai_jobs === "string" ? JSON.parse(r.ai_jobs) : r.ai_jobs || [],
        tags: typeof r.ai_tags === "string" ? JSON.parse(r.ai_tags) : r.ai_tags || [],
        summary: String(r.ai_summary || ""),
      }
    : null,
  collectedAt: r.collected_at,
});

const listupHead = (r: any) => {
  const eta = r.eta_at ? Math.max(0, Math.round((Date.parse(String(r.eta_at)) - Date.now()) / 1000)) : 0;
  const result = typeof r.result === "string" ? JSON.parse(r.result || "{}") : r.result || {};
  return {
    id: Number(r.id),
    status: String(r.status),
    category: String(r.category_key),
    tiers: typeof r.tiers === "string" ? JSON.parse(r.tiers || "[]") : r.tiers || [],
    brief: String(r.brief || ""),
    postUrl: String(r.post_url || ""),
    want: Number(r.want || 0),
    found: Array.isArray(result.picks) ? result.picks.length : 0,
    // 모자라게 끝났고 아직 새로 수집할 수 있으면 '더 찾아보기' 버튼.
    canMore: String(r.status) === "done" && Array.isArray(result.picks) && result.picks.length < Number(r.want || 0) && Number(r.rounds || 0) < MAX_ROUNDS,
    note: String(r.note || ""),
    etaSeconds: ["done", "failed"].includes(String(r.status)) ? 0 : eta,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
  };
};

async function shapeListup(db: any, r: any, brand: boolean, locked = false) {
  const head = listupHead(r);
  const result = typeof r.result === "string" ? JSON.parse(r.result || "{}") : r.result || {};
  const picks: { username: string; fit: number; reason: string }[] = Array.isArray(result.picks) ? result.picks : [];
  const names = picks.map((p) => p.username);
  const rows = names.length ? ((await db.sql`SELECT * FROM discovery_profiles WHERE username = ANY(${names})`) as any[]) : [];
  const byName = new Map(rows.map((x) => [String(x.username), x]));
  // 추천마다 게시물 3편. 썸네일이 없으면 보관을 걸고, 다 끝난 리스트업은 한 번 새로 받는다(멤버십 없는 브랜드는 새로 받지 않음).
  let refreshing = false;
  if (names.length) {
    try {
      refreshing = await prepareListupPosts(db, Number(r.id), names, String(r.status) === "done" && !locked);
      if (refreshing) await wakeDiscoveryWorker();
    } catch (e) {
      console.warn("[api-influencer-discovery] listup posts prepare failed:", String((e as Error)?.message || "").slice(0, 120));
    }
  }
  const posts = names.length ? await listupPosts(db, names).catch(() => new Map()) : new Map();
  const requestedAt = r.media_requested_at ? Date.parse(String(r.media_requested_at)) : 0;
  const recentRefresh = refreshing || (requestedAt > Date.now() - 15 * 60_000);
  const profiles = picks
    .filter((p) => byName.has(p.username))
    .map((p, i) => {
      const list = posts.get(p.username) || [];
      const shaped = { ...shapeProfile(byName.get(p.username), i + 1), reason: p.reason, fit: p.fit, posts: list };
      if (!brand) return shaped;
      return locked ? maskProfile(forBrand(shaped)) : forBrand(shaped);
    });
  // 게시물이 아직 준비 중이면(보관 중이거나 새로 받는 중) 화면이 잠시 뒤 다시 불러온다.
  const postsPending = profiles.some((p: any) =>
    !String(p.username).startsWith("tt:") && (
      (p.posts || []).some((x: any) => x.pending) ||
      (recentRefresh && ((p.posts || []).length < 3 || (p.posts || []).some((x: any) => !x.thumb)))
    ));
  return { ...head, jobs: result.jobs || [], otherTiers: result.otherTiers || {}, ai: result.ai !== false, profiles, postsPending, locked };
}

/**
 * 운영자, 아니면 브랜드 계정(회사 · 직원). 그 밖에는 막는다.
 * locked: 브랜드가 아직 열리지 않았으면(멤버십도 없고 판매 중 어필리에이트 상품 2개 미만) 순위 · 콘텐츠 · 리스트업에서 누구인지(아이디 · 이름 · 사진 · 게시물)를 가린다. 수치는 보인다.
 * 직원은 회사 멤버십을 따른다(username 이 회사 아이디). 조회가 실패하면 가린다.
 */
async function authorize(req: Request): Promise<{ ok: true; username: string; brand: boolean; locked: boolean } | { ok: false; response: Response }> {
  const operator = await requireOperator(req);
  if (operator.ok) return { ok: true, username: operator.username, brand: false, locked: false };
  const user = await requireSignedInUser(req);
  if (user.ok && user.teamRole && user.username) {
    // 2026-12-10: 멤버십을 없앴다 — 입점(가입) 승인을 받으면 전체 데이터가 열린다(brand-unlock, 2026-12-11 상품 조건 삭제).
    // 예전 멤버십 · 운영자 부여 멤버십이 있어도 열지 않는다.
    const unlock = await brandUnlock(getDatabase(), user.username);
    return { ok: true, username: user.username, brand: true, locked: !unlock.unlocked };
  }
  return { ok: false, response: operator.response };
}

/**
 * 멤버십 없는 브랜드에게(맛보기): 누구인지 알 수 있는 것(아이디 · 이름 · 소개 · 게시물 주소 · 캡션)은 빼고,
 * 사진 · 썸네일은 모자이크 토큰으로, 수치는 앞자리만 남겨 대략으로(예: 342,000 → 300,000, 화면은 "30만+").
 * 정확한 수치로 계정을 찾아내지 못하게 하면서 "궁금해서 보고 싶게" 만든다.
 */
const TEASER_ROWS = 10;
const TEASER_CONTENTS = 12;
const rough = (v: unknown) => {
  const n = Math.floor(Number(v) || 0);
  if (n < 10) return n;
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  return Math.floor(n / p) * p;
};
const roughRate = (v: unknown) => (typeof v === "number" ? Math.floor(v * 10) / 10 : v);
const stripHandles = (v: unknown) => String(v || "").replace(/@[A-Za-z0-9._]+/g, "").trim();
const maskProfile = (p: any) => ({
  rank: p.rank,
  prevRank: p.prevRank,
  masked: true,
  rough: true,
  username: `${String(p.username || "").startsWith("tt:") ? "tt:" : ""}locked-${p.rank}`,
  avatarMosaic: mosaicToken("u", String(p.username || "")),
  fullName: "",
  biography: "",
  businessCategory: "",
  isVerified: false,
  followers: rough(p.followers),
  avgLikes: rough(p.avgLikes),
  avgComments: rough(p.avgComments),
  avgViews: rough(p.avgViews),
  engagementRate: roughRate(p.engagementRate),
  viewRate: roughRate(p.viewRate),
  posts30d: p.posts30d,
  reelViews: rough(p.reelViews),
  reelsCollected: p.reelsCollected,
  hitRate: p.hitRate,
  adCount: p.adCount,
  adRetention: p.adRetention,
  lastPostAt: null,
  tier: p.tier,
  categories: p.categories,
  topPost: p.topPost?.views ? { views: rough(p.topPost.views) } : {},
  ai: p.ai ? { accountType: p.ai.accountType, contentStyle: "", categories: p.ai.categories, jobs: p.ai.jobs, tags: [], summary: "" } : null,
  reason: p.reason ? stripHandles(p.reason) : p.reason,
  fit: p.fit,
  posts: Array.isArray(p.posts)
    ? p.posts.map((x: any, i: number) => ({ code: `locked-${p.rank}-${i}`, mosaic: x.code ? mosaicToken("c", String(x.code)) : "", url: "", postedAt: null, views: rough(x.views), likes: x.likesHidden ? x.likes : rough(x.likes), likesHidden: x.likesHidden, comments: rough(x.comments), thumb: false, video: false, pending: false }))
    : undefined,
});
const maskContent = (c: any) => ({
  rank: c.rank,
  masked: true,
  rough: true,
  code: `locked-${c.rank}`,
  mosaic: mosaicToken("c", String(c.code || "")),
  avatarMosaic: mosaicToken("u", String(c.username || "")),
  url: "",
  caption: "",
  postedAt: null,
  views: rough(c.views),
  likes: c.likesHidden ? c.likes : rough(c.likes),
  likesHidden: c.likesHidden,
  comments: rough(c.comments),
  isAd: c.isAd,
  thumb: false,
  video: false,
  username: "",
  fullName: "",
  followers: rough(c.followers),
  isVerified: false,
});

const rankingCatalog = (categories: any[], locked: boolean, countMap: Record<string, Record<string, number>> = {}) => ({
  configured: true,
  locked,
  ai: "",
  tiers: RANK_TIERS.map((t) => ({ ...t, limit: TIER_LIMIT[t.key] || 100 })),
  limits: [],
  runs: [],
  categories: categories.map((c) => {
    const counts = countMap[String(c.key)] || {};
    const tiktok = String(c.platform || "instagram") === "tiktok" || String(c.market || "kr") !== "kr";
    return {
      key: String(c.key),
      label: String(c.label),
      hashtags: [],
      keywords: [],
      market: String(c.market || "kr"),
      platform: String(c.platform || "instagram"),
      tiers: tiktok ? [{ ...ALL_TIER, limit: TIER_LIMIT.all }] : undefined,
      counts: tiktok ? { ...counts, all: ALL_TIER_KEYS.reduce((a, k) => a + Number(counts[k] || 0), 0) } : counts,
    };
  }),
});

/** 브랜드 화면은 패션만 보여 준다(뷰티 · 리빙 · 일상은 운영자 화면에만). 키는 'fashion' 또는 'tt_en_fashion' 처럼 끝이 fashion. */
const isFashionKey = (k: unknown) => /(^|_)fashion$/.test(String(k || ""));
const fashionOnly = <T extends { key: unknown; base?: unknown }>(rows: readonly T[]): T[] =>
  rows.filter((c) => String(c.base || "") === "fashion" || isFashionKey(c.key));

/** 브랜드에게는 점수 · 점수 내역을 보내지 않는다. */
const forBrand = (p: any) => {
  const { score: _s, breakdown: _b, growthWeekly: _g, ...rest } = p;
  return rest;
};

export default async (req: Request) => {
  const operator = await authorize(req);
  if (!operator.ok) return operator.response;
  const brand = operator.brand;
  const locked = operator.locked;
  const db = getDatabase();
  const url = new URL(req.url);

  try {
    // AI 리스트업: 브랜드와 운영자(확인용) 모두. 브랜드는 이것 말고는 POST 를 못 한다.
    const owner = brand ? operator.username : `operator:${operator.username}`;
    const postBody = req.method === "POST" ? ((await req.clone().json().catch(() => ({}))) as any) : null;
    // 더 찾아보기: 모자라게 끝난 리스트업을 새로 수집해서 다시 고른다(브랜드가 누를 때만).
    if (postBody && String(postBody.action || "") === "listupMore") {
      const id = Number(postBody.id);
      const rows = (await db.sql`SELECT * FROM discovery_listups WHERE id = ${id} AND owner = ${owner}`) as any[];
      const l = rows[0];
      if (!l) return json({ error: "리스트업을 찾을 수 없어요." }, 404);
      if (!listupHead(l).canMore) return json({ error: "더 찾아볼 수 없는 리스트업이에요." }, 400);
      if (brand) {
        // 수집 기본 차감 + 모자란 인원만큼 먼저 잡아 두고, 끝나면 수집 1회분 + 실제로 더 찾은 인원만큼만 차감(남는 만큼 돌려준다).
        const res0 = typeof l.result === "string" ? JSON.parse(l.result || "{}") : l.result || {};
        const found0 = Array.isArray(res0?.picks) ? res0.picks.length : 0;
        const hold = Math.max(0, Number(l.want || 0) - found0) * CREDIT_COSTS.perInfluencer + CREDIT_COSTS.moreRound;
        const c = await ensureCredits(db, owner, !locked);
        if (!(await spendCredits(db, owner, hold, "listup_more", `listup:${id}`))) {
          return json({ error: `크레딧이 모자라요. 더 찾아보기는 최대 ${hold} 크레딧(수집 ${CREDIT_COSTS.moreRound} + 모자란 인원 × ${CREDIT_COSTS.perInfluencer})이 필요하고 남은 크레딧은 ${c.balance}이에요.`, code: "CREDITS", balance: c.balance }, 402);
        }
        await db.sql`UPDATE discovery_listups SET credits_charged = credits_charged + ${hold}, more_rounds_paid = more_rounds_paid + 1 WHERE id = ${id}`;
      }
      const updated = (await db.sql`
        UPDATE discovery_listups SET status = 'searching', collect_requested = true, note = '',
          eta_at = NOW() + INTERVAL '20 minutes', finished_at = NULL, updated_at = NOW()
        WHERE id = ${id} RETURNING *
      `) as any[];
      await wakeDiscoveryWorker();
      return json({ listup: await shapeListup(db, updated[0], brand, locked) });
    }
    if (postBody && (brand || String(postBody.action || "") === "aiListup")) {
      const body = postBody;
      if (String(body.action || "") !== "aiListup") return json({ error: "지원하지 않는 요청이에요." }, 403);
      const category = clip(body.category, 40);
      const cats = (await db.sql`SELECT key, base FROM discovery_categories WHERE visible AND key = ${category}`) as any[];
      if (!cats.length) return json({ error: "카테고리를 골라 주세요." }, 400);
      if (brand && !fashionOnly(cats).length) return json({ error: "지금은 패션 분야만 찾을 수 있어요." }, 400);
      const brief = clip(body.brief, 600);
      const postUrl = cleanPostUrl(body.postUrl);
      if (body.postUrl && !postUrl) return json({ error: "인스타그램 게시물 · 릴스나 틱톡 영상 링크를 넣어 주세요." }, 400);
      if (brief.length < 2 && !postUrl) return json({ error: "원하는 인플루언서를 적거나 참고 게시물 링크를 넣어 주세요." }, 400);
      const tiers = (Array.isArray(body.tiers) ? body.tiers : []).map(String).filter((t: string) => TIERS.some((x) => x.key === t));
      // "약사 10명"처럼 글에 인원을 적으면 그 수를 따른다(최대 50명).
      const named = brief.match(/(\d{1,2})\s*명/);
      const want = Math.min(50, Math.max(1, named ? Number(named[1]) : [10, 20, 30].includes(Number(body.count)) ? Number(body.count) : 20));
      const running = (await db.sql`
        SELECT COUNT(*)::int AS n FROM discovery_listups WHERE owner = ${owner} AND status NOT IN ('done', 'failed')
      `) as any[];
      if (Number(running[0]?.n || 0) >= 3) return json({ error: "진행 중인 리스트업이 3건이에요. 끝난 뒤 다시 요청해 주세요." }, 429);
      // 크레딧: 요청 인원만큼 먼저 잡아 두고, 끝나면 실제 찾은 인원으로 정산(남는 만큼 돌려준다).
      const reserve = brand ? listupReserve(want, Boolean(postUrl)) : 0;
      if (brand) {
        const c = await ensureCredits(db, owner, !locked);
        if (!(await spendCredits(db, owner, reserve, "listup", "reserve"))) {
          return json({ error: `크레딧이 모자라요. ${want}명 찾기는 최대 ${reserve} 크레딧이 필요하고 남은 크레딧은 ${c.balance}이에요.`, code: "CREDITS", balance: c.balance }, 402);
        }
      }
      let rows: any[];
      try {
        rows = (await db.sql`
          INSERT INTO discovery_listups (owner, category_key, tiers, brief, post_url, want, status, eta_at, credits_charged)
          VALUES (${owner}, ${category}, ${JSON.stringify(tiers)}::jsonb, ${brief}, ${postUrl}, ${want}, 'queued', NOW() + ${`${etaSeconds("queued", Boolean(postUrl))} seconds`}::interval, ${reserve})
          RETURNING *
        `) as any[];
      } catch (e) {
        if (brand) await refundCredits(db, owner, reserve, "insert-failed");
        throw e;
      }
      await wakeDiscoveryWorker();
      return json({ listup: await shapeListup(db, rows[0], brand, locked) }, 201);
    }
    if (brand && req.method !== "GET") return json({ error: "지원하지 않는 요청이에요." }, 405);

    // 크레딧 잔액 · 단가: ?credits=1
    if (req.method === "GET" && url.searchParams.get("credits")) {
      if (!brand) return json({ balance: null, operator: true, costs: CREDIT_COSTS, monthly: MONTHLY_CREDITS });
      const c = await ensureCredits(db, owner, !locked);
      return json({ ...c, costs: CREDIT_COSTS });
    }
    if (req.method === "GET" && url.searchParams.get("listup")) {
      const id = Number(url.searchParams.get("listup"));
      const rows = (await db.sql`SELECT * FROM discovery_listups WHERE id = ${id} AND owner = ${owner}`) as any[];
      if (!rows[0]) return json({ error: "리스트업을 찾을 수 없어요." }, 404);
      // 화면이 열려 있는 동안 진행이 멈추지 않게 깨운다.
      if (!["done", "failed"].includes(String(rows[0].status))) await wakeDiscoveryWorker();
      return json({ listup: await shapeListup(db, rows[0], brand, locked) });
    }
    // 콘텐츠 랭킹(한국 인스타 릴스): ?contents=1&category=beauty|fashion|living|daily&tier=nano|micro|macro
    if (req.method === "GET" && url.searchParams.get("contents")) {
      const category = clip(url.searchParams.get("category"), 20);
      const tier = clip(url.searchParams.get("tier"), 10);
      const contentCats = brand ? fashionOnly(CONTENT_CATEGORIES) : CONTENT_CATEGORIES;
      if (!contentCats.some((c) => c.key === category) || !(CONTENT_TIERS as readonly string[]).includes(tier)) {
        return json({ categories: contentCats, tiers: CONTENT_TIERS }, category || tier ? 400 : 200);
      }
      const sortParam = clip(url.searchParams.get("sort"), 10);
      const ranking = await contentRanking(db, category, tier, { sort: sortParam === "views" || sortParam === "comments" ? sortParam : "score" });
      // 멤버십 없으면 앞쪽 일부만 모자이크 · 대략 수치로(맛보기).
      if (locked) {
        const all = ranking.contents || [];
        return json({ ...ranking, locked: true, hiddenCount: Math.max(0, all.length - TEASER_CONTENTS), contents: all.slice(0, TEASER_CONTENTS).map(maskContent) });
      }
      return json(ranking);
    }
    // 브랜드 현황(인플루언서 광고 브랜드 랭킹): ?brands=1&category=beauty|fashion|living&sort=score|views|comments|likes
    if (req.method === "GET" && url.searchParams.get("brands")) {
      const category = clip(url.searchParams.get("category"), 20);
      const brandCats = brand ? fashionOnly(BRAND_CATEGORIES) : BRAND_CATEGORIES;
      if (!brandCats.some((c) => c.key === category)) return json({ categories: brandCats }, category ? 400 : 200);
      const sortRaw = String(url.searchParams.get("sort") || "score");
      const sort = (["score", "views", "comments", "likes"].includes(sortRaw) ? sortRaw : "score") as BrandSort;
      const list = await brandRanking(db, category, sort);
      const brands = list.map((b) => {
        const { score: _s, ...rest } = b;
        const shaped = brand ? rest : b;
        return locked
          ? { ...shaped, username: `locked-${b.rank}`, name: "", followers: 0, masked: true, rough: true, avatarMosaic: mosaicToken("u", String(b.username)),
              views: rough(b.views), likes: rough(b.likes), comments: rough(b.comments), posts: rough(b.posts), creators: rough((b as any).creators) }
          : shaped;
      });
      if (locked) return json({ categories: brandCats, category, sort, brands: brands.slice(0, TEASER_ROWS), hiddenCount: Math.max(0, brands.length - TEASER_ROWS), locked });
      return json({ categories: brandCats, category, sort, brands, locked });
    }
    // 인플루언서 랭킹에서 한 사람을 펼쳤을 때: 최근 60일 릴스 중 반응 좋은 6편. ?reels=<username>
    if (req.method === "GET" && url.searchParams.get("reels")) {
      if (locked) return json({ posts: [], locked: true });
      const username = clip(url.searchParams.get("reels"), 60).toLowerCase();
      const rows = (await db.sql`
        SELECT code, url, posted_at, views, likes, comments, is_ad, thumb_cached, video_cached
        FROM discovery_contents
        WHERE username = ${username} AND platform = 'instagram' AND posted_at > NOW() - INTERVAL '60 days'
        ORDER BY thumb_cached DESC, views DESC
        LIMIT 6
      `) as any[];
      const missing = rows.filter((r) => !r.thumb_cached || !r.video_cached).map((r) => String(r.code));
      // 썸네일 · 영상 사본이 없으면 보관 대상으로 표시(백그라운드에서 받아 둔다).
      if (missing.length) {
        try {
          await db.sql`UPDATE discovery_contents SET listup_wanted = true WHERE code = ANY(${missing}) AND NOT listup_wanted`;
          await wakeDiscoveryWorker();
        } catch {
          // 표시만 못 한 경우: 이번에는 있는 것만 보여 준다.
        }
      }
      return json({
        posts: rows.map((r) => {
          const likes = Number(r.likes || 0);
          return {
            code: String(r.code),
            url: String(r.url || `https://www.instagram.com/reel/${r.code}/`),
            postedAt: r.posted_at ? new Date(r.posted_at).toISOString() : null,
            views: Number(r.views || 0),
            likes: likes > 0 ? likes : null,
            likesHidden: likes <= 0,
            comments: Number(r.comments || 0),
            isAd: Boolean(r.is_ad),
            thumb: Boolean(r.thumb_cached),
            video: Boolean(r.video_cached),
          };
        }),
        pending: missing.length > 0,
      });
    }
    // 브랜드 하나의 반응 좋은 협업 콘텐츠 5편: ?brand=<username>
    if (req.method === "GET" && url.searchParams.get("brand")) {
      if (locked) return json({ posts: [], locked: true });
      const username = clip(url.searchParams.get("brand"), 60).toLowerCase();
      const cat = clip(url.searchParams.get("category"), 20);
      return json({ posts: await brandTopPosts(db, username, BRAND_CATEGORIES.some((c) => c.key === cat) ? cat : "") });
    }
    if (req.method === "GET" && url.searchParams.get("listups")) {
      const rows = (await db.sql`SELECT * FROM discovery_listups WHERE owner = ${owner} ORDER BY created_at DESC LIMIT 10`) as any[];
      return json({ listups: rows.map((r) => listupHead(r)) });
    }

    if (req.method === "GET" && url.searchParams.get("categories") === "1") {
      const categories = (await db.sql`SELECT key, base, market, platform FROM discovery_categories WHERE visible ORDER BY sort, created_at`) as { key: string; base: string }[];
      const shown = (brand ? fashionOnly(categories) : categories).map(({ base: _b, ...c }) => c);
      return json({ categories: shown });
    }

    if (req.method === "GET") {
      const starting = url.searchParams.get("rankStart") === "1";
      const catalogRows = starting
        ? (await db.sql`SELECT key, base, label, market, platform FROM discovery_categories WHERE visible ORDER BY sort, created_at`) as { key: string; base: string }[]
        : [];
      const catalog = starting ? rankingCatalog(brand ? fashionOnly(catalogRows) : catalogRows, locked) : null;
      const first = catalog?.categories[0];
      const category = starting ? clip(first?.key, 40) : clip(url.searchParams.get("category"), 40);
      const tier = starting ? first?.tiers?.[0]?.key || "micro" : clip(url.searchParams.get("tier"), 10);
      const rankResponse = (result: unknown) => json(catalog ? { catalog, category, tier, ranking: result } : result);
      if (starting && !category) return rankResponse(null);

      if (category && tier) {
        if (!TIER_KEYS.includes(tier)) return json({ error: "등급이 올바르지 않아요." }, 400);
        if (brand) {
          const c = (await db.sql`SELECT key, base FROM discovery_categories WHERE key = ${category}`) as { key: string; base: string }[];
          if (!fashionOnly(c).length) return json({ error: "패션 분야만 볼 수 있어요." }, 400);
        }
        const q = clip(url.searchParams.get("q"), 30).replace(/[%_\\]/g, "");
        // 멤버십 없는 브랜드: 아이디 · 이름 검색으로 누구인지 알아내지 못하게, 직업 · 특징으로만 찾는다.
        const onlyTraits = locked && Boolean(q);
        const limit = TIER_LIMIT[tier] || 100;
        // 멤버십 없는 브랜드: 위쪽 일부만(맛보기). 나머지는 몇 명인지만 알려 준다.
        const preview = url.searchParams.get("preview") === "1";
        const visibleCount = (n: number) => brand && locked ? Math.min(n, TEASER_ROWS) : n;
        const teaser = <T,>(arr: T[]) => arr.slice(0, preview ? Math.min(5, visibleCount(arr.length)) : visibleCount(arr.length));
        const hiddenCount = (n: number) => (brand && locked ? Math.max(0, n - TEASER_ROWS) : 0);
        const view = !brand && url.searchParams.get("view") === "live" ? "live" : "week";

        // 조회수 순 · 댓글 순: 종합 순위와 같은 대상을 그 지표 하나로 줄 세운다(지금 데이터 기준).
        const sort = url.searchParams.get("sort");
        if (sort === "views" || sort === "comments") {
          const { pool, ranked: all } = await rankTierBy(db, category, tier, sort, onlyTraits ? "" : q);
          const ql = q.toLowerCase();
          const ranked = onlyTraits
            ? all.filter((x: any) => [JSON.stringify(x.row.ai_jobs), JSON.stringify(x.row.ai_tags)].some((v) => String(v || "").toLowerCase().includes(ql)))
            : all;
          return rankResponse({
            view: "live",
            sort,
            pool,
            limit,
            ...(preview ? { total: visibleCount(ranked.length) } : {}),
            hiddenCount: hiddenCount(ranked.length),
            profiles: teaser(ranked).map((x: any, i: number) => {
              const base = shapeProfile(x.row, i + 1);
              // 댓글 순이면 줄 세운 값(평소 댓글, 이벤트 댓글 보정)을 그대로 보여 준다.
              const p = sort === "comments" ? { ...base, avgComments: Math.round(x.value) } : base;
              return brand ? (locked ? maskProfile(forBrand(p)) : forBrand(p)) : p;
            }),
            locked,
          });
        }

        // 이번 주 확정 순위(월 09:00). 없거나 실시간 보기면 지금 데이터로 계산한다.
        if (view === "week") {
          const weeklyRows = await db.sql`
            WITH weeks AS (
              SELECT DISTINCT week_start FROM discovery_rank_snapshots
              WHERE category_key = ${category} AND tier = ${tier} ORDER BY week_start DESC LIMIT 2
            ),
            bounds AS (
              SELECT (array_agg(week_start ORDER BY week_start DESC))[1] AS current_week,
                     (array_agg(week_start ORDER BY week_start DESC))[2] AS previous_week
              FROM weeks
            )
            SELECT bounds.current_week, bounds.previous_week, ranked.*
            FROM bounds
            LEFT JOIN LATERAL (
              SELECT p.*, s.rank, s.score AS snap_score, s.breakdown, s.pool, ps.rank AS prev_rank
              FROM discovery_rank_snapshots s
              JOIN discovery_profiles p ON p.username = s.username
              LEFT JOIN discovery_rank_snapshots ps
                ON ps.week_start = bounds.previous_week AND ps.category_key = s.category_key
                AND ps.tier = s.tier AND ps.username = s.username
              WHERE s.week_start = bounds.current_week AND s.category_key = ${category}
                AND s.tier = ${tier} AND NOT p.excluded
            ) ranked ON TRUE
            WHERE bounds.current_week IS NOT NULL
            ORDER BY ranked.rank
          ` as any[];
          if (weeklyRows.length) {
            const { current_week: cur, previous_week: prev } = weeklyRows[0];
            const snap = weeklyRows.filter(r => r.rank != null);
            const ql = q.toLowerCase();
            const hit = (r: any) =>
              !ql || (onlyTraits ? [JSON.stringify(r.ai_jobs), JSON.stringify(r.ai_tags)] : [r.username, r.full_name, r.biography, r.ai_summary, JSON.stringify(r.ai_jobs), JSON.stringify(r.ai_tags)]).some((v) => String(v || "").toLowerCase().includes(ql));
            const list = snap.filter(hit);
            return rankResponse({
              view: "week",
              weekStart: cur,
              hasPrev: Boolean(prev),
              pool: Number(snap[0]?.pool || 0),
              limit,
              ...(preview ? { total: visibleCount(list.length) } : {}),
              hiddenCount: hiddenCount(list.length),
              profiles: teaser(list).map((r) => {
                const p = {
                  ...shapeProfile(r, Number(r.rank)),
                  score: Number(r.snap_score),
                  breakdown: typeof r.breakdown === "string" ? JSON.parse(r.breakdown) : r.breakdown,
                  prevRank: prev ? (r.prev_rank === null || r.prev_rank === undefined ? null : Number(r.prev_rank)) : undefined,
                };
                return brand ? (locked ? maskProfile(forBrand(p)) : forBrand(p)) : p;
              }),
              locked,
            });
          }
        }

        const { pool, ranked: all } = await rankTier(db, category, tier, onlyTraits ? "" : q);
        const ranked = onlyTraits
          ? all.filter((x: any) => [JSON.stringify(x.row.ai_jobs), JSON.stringify(x.row.ai_tags)].some((v) => String(v || "").toLowerCase().includes(q.toLowerCase())))
          : all;
        return rankResponse({
          view: "live",
          pool,
          limit,
          ...(preview ? { total: visibleCount(ranked.length) } : {}),
          hiddenCount: hiddenCount(ranked.length),
          profiles: teaser(ranked).map((x, i) => {
            const p = { ...shapeProfile(x.row, i + 1), score: x.score, breakdown: x.breakdown, growthWeekly: x.growthWeekly };
            return brand ? (locked ? maskProfile(forBrand(p)) : forBrand(p)) : p;
          }),
          locked,
        });
      }

      const [categories, counts, runs] = await Promise.all([
        db.sql`SELECT * FROM discovery_categories WHERE visible ORDER BY sort, created_at`,
        db.sql`
          SELECT c.key AS category, p.tier, COUNT(*)::int AS n
          FROM discovery_profiles p
          JOIN discovery_categories c
            ON (CASE WHEN p.ai_classified_at IS NOT NULL THEN p.ai_categories @> jsonb_build_array(CASE WHEN c.base = '' THEN c.key ELSE c.base END)
                     ELSE p.categories @> jsonb_build_array(c.key) END)
           AND p.platform = c.platform AND (COALESCE(NULLIF(p.ai_market, ''), p.market) = c.market OR (c.market = 'sea' AND COALESCE(NULLIF(p.ai_market, ''), p.market) IN ('vn', 'th')))
          WHERE p.eligible AND NOT p.excluded AND (${aiConfigured()} = false OR p.ai_classified_at IS NOT NULL)
          GROUP BY c.key, p.tier
        `,
        brand ? Promise.resolve([]) : db.sql`SELECT * FROM discovery_runs ORDER BY created_at DESC LIMIT 20`,
      ]);
      const countMap: Record<string, Record<string, number>> = {};
      // 순위 등급 수: 메가는 매크로에 더한다.
      for (const r of counts as any[]) { const t = r.tier === "mega" ? "macro" : r.tier; const m = (countMap[r.category] ||= {}); m[t] = (m[t] || 0) + Number(r.n); }
      if (brand) {
        // 브랜드: 순위 화면에 필요한 것만(검색어 · 해시태그 · 수집 기록 · 설정은 빼고).
        return json(rankingCatalog(fashionOnly(categories as any[]), locked, countMap));
      }
      return json({
        configured: apifyConfigured(),
        weekly: await weeklySettings(db),
        ai: aiConfigured() ? DISCOVERY_AI_MODEL : "",
        tiers: RANK_TIERS.map((t) => ({ ...t, limit: TIER_LIMIT[t.key] || 100 })),
        limits: LIMITS,
        categories: (categories as any[]).map((c) => {
          const counts = countMap[String(c.key)] || {};
          const tiktok = String(c.platform || "instagram") === "tiktok" || String(c.market || "kr") !== "kr";
          return {
            key: String(c.key),
            label: String(c.label),
            hashtags: arr(c.hashtags),
            keywords: arr(c.keywords),
            market: String(c.market || "kr"),
            platform: String(c.platform || "instagram"),
            // 틱톡은 등급을 나누지 않는다(나노~매크로 합쳐 100명).
            tiers: tiktok ? [{ ...ALL_TIER, limit: TIER_LIMIT.all }] : undefined,
            counts: tiktok ? { ...counts, all: ALL_TIER_KEYS.reduce((a, k) => a + Number(counts[k] || 0), 0) } : counts,
          };
        }),
        runs: (runs as any[]).map(shapeRun),
      });
    }

    if (req.method !== "POST") return json({ error: "지원하지 않는 요청이에요." }, 405);
    const body = (await req.json().catch(() => ({}))) as any;
    const action = String(body.action || "");

    if (action === "contentsCheckNow") {
      // 확인용: 릴스 분야 확인을 지금 한 번 돌려 결과 · 오류를 본다.
      const { checkContentCategories, pendingContentChecks } = await import("./_shared/discovery-contents.mts");
      const mod = await import("./_shared/discovery-contents.mts");
      if (body.reset) await db.sql`UPDATE discovery_contents SET content_check_tries = 0 WHERE content_checked_at IS NULL AND content_check_tries > 0`;
      const done = await checkContentCategories(db, 15_000);
      const counts = (await db.sql`
        SELECT COUNT(*) FILTER (WHERE media_wanted)::int AS wanted,
               COUNT(*) FILTER (WHERE media_wanted AND thumb_cached)::int AS thumbs,
               COUNT(*) FILTER (WHERE media_wanted AND video_cached)::int AS videos,
               COUNT(*) FILTER (WHERE media_wanted AND content_checked_at IS NOT NULL)::int AS checked,
               COUNT(*) FILTER (WHERE media_wanted AND content_check_tries >= 3 AND content_checked_at IS NULL)::int AS gaveup
        FROM discovery_contents
      `) as any[];
      return json({ done, error: mod.lastCheckError, pending: await pendingContentChecks(db), ...counts[0] });
    }

    if (action === "demandCollect") {
      // 브랜드들이 찾았지만 모자랐던 조건을 분야별로 모아 수집(정기 수집 때).
      const started = await collectDemands(db, operator.username, Math.min(Math.max(Number(body.maxRuns) || 3, 1), 10));
      if (started.length) await wakeDiscoveryWorker();
      return json({ started });
    }
    if (action === "demandSummary") return json({ demands: await demandSummary(db) });
    // 브랜드 현황 수집: 분야마다 perCategory 곳(후보 → 프로필 → AI 판별 → 태그 게시물). 진행은 백그라운드.
    if (action === "brandsRun") {
      const perCategory = Math.min(100, Math.max(5, Number(body.perCategory) || 30));
      const seeds: Record<string, string[]> = {};
      for (const c of BRAND_CATEGORIES) seeds[c.key] = (Array.isArray(body.seeds?.[c.key]) ? body.seeds[c.key] : []).map((u: unknown) => clip(u, 40)).slice(0, 80);
      const started = await startBrandPipeline(db, perCategory, seeds);
      await wakeDiscoveryWorker();
      return json({ ...started, status: await brandPipelineStatus(db) });
    }
    if (action === "brandsStatus") return json({ status: await brandPipelineStatus(db) });
    // 수집 경로 더하기: 브랜디드 콘텐츠 라이브러리(유료 파트너십) · 브랜드 해시태그 · 게시물 상세 · 캡션 멘션.
    // 1단계(넓게 훑기: 광고 해시태그 · 인플루언서 유료 파트너십) → 브랜드 다시 고르기 → 2단계(선정 브랜드 깊게).
    if (action === "brandsDiscover") {
      const perCategory = Math.min(100, Math.max(5, Number(body.perCategory) || 30));
      const res = await startBrandDiscovery(db, perCategory);
      await wakeDiscoveryWorker();
      return json({ ...res, status: await brandPipelineStatus(db) });
    }
    // 이어서 찾기(눈덩이): 광고한 인플루언서 → 그 인플루언서의 다른 협업 브랜드(중소형 포함) → 태그 게시물. 인플루언서 DB 도 함께 채운다.
    if (action === "brandsSnowball") {
      const res = await startBrandSnowball(db, Number(body.waves) || 1, { creators: Number(body.creators) || undefined, maxPicked: Number(body.maxPicked) || undefined, newInfluencers: body.newInfluencers == null ? undefined : Number(body.newInfluencers) });
      await wakeDiscoveryWorker();
      return json({ ...res, status: await brandPipelineStatus(db) });
    }
    if (action === "brandsDiscoverRetry") {
      const ok = await retryBrandDiscovery(db);
      await wakeDiscoveryWorker();
      return json({ ok, status: await brandPipelineStatus(db) });
    }
    // 메가 인플루언서 찾기.
    if (action === "megaRun") {
      const res = await startMegaDiscovery(db);
      await wakeDiscoveryWorker();
      return json(res);
    }
    // 메가 · 매크로 계정의 팔로잉을 타고 메가 인플루언서 찾기.
    if (action === "megaFollowing") {
      const res = await startMegaFollowing(db, { seeds: Number(body.seeds) || undefined, perSeed: Number(body.perSeed) || undefined, rounds: Number(body.rounds) || undefined });
      await wakeDiscoveryWorker();
      return json({ ...res, status: await megaStatus(db) });
    }
    // 수집 실행 상태 확인(운영자 점검용): 이어서 찾기 협업 수집 실행의 상태 · 결과 수.
    if (action === "brandsRunCheck") {
      const { readBrandSetting } = await import("./_shared/discovery-brands.mts");
      const { getRun } = await import("./_shared/influencer-discovery.mts");
      const s: any = await readBrandSetting(db);
      const runs = [];
      for (const r of s?.snowball?.runs || []) {
        const x = await getRun(String(r.id)).catch((e) => ({ status: `error: ${String((e as Error)?.message || "").slice(0, 80)}` }) as any);
        runs.push({ status: x.status, n: r.n });
      }
      return json({ runs });
    }
    if (action === "megaStop") return json({ ...(await stopMega(db)), status: await megaStatus(db) });
    if (action === "brandsStop") return json({ ...(await stopBrandPipeline(db)), status: await brandPipelineStatus(db) });
    if (action === "megaStatus") return json({ status: await megaStatus(db) });
    if (action === "brandsExpand") {
      await expandBrandSources(db);
      await wakeDiscoveryWorker();
      return json({ status: await brandPipelineStatus(db) });
    }
    if (action === "brandsAdd") {
      const res = await addBrands(db, clip(body.category, 20), Array.isArray(body.usernames) ? body.usernames.map((u: unknown) => clip(u, 40)) : []);
      await wakeDiscoveryWorker();
      return json({ ...res, status: await brandPipelineStatus(db) });
    }
    if (action === "brandsReingest") {
      const since = clip(body.since, 40) || new Date().toISOString();
      const res = await reingestBrands(db, since);
      await wakeDiscoveryWorker();
      return json({ ...res, since });
    }
    if (action === "brandsResume") {
      await resumeBrandPipeline(db, { more: body.more !== false });
      await wakeDiscoveryWorker();
      return json({ status: await brandPipelineStatus(db) });
    }

    if (action === "contentsRefresh") {
      // 콘텐츠 랭킹 보관 대상 다시 고르기(썸네일 · 영상 · 분야 확인은 백그라운드 작업이 이어서).
      const wanted = await markWanted(db);
      await wakeDiscoveryWorker();
      return json({ wanted });
    }

    if (action === "contentsRun") {
      // 콘텐츠 랭킹용: 한국 순위 대상 계정의 최근 릴스를 받는다(최근 6일 안에 받은 사람 제외).
      const limit = Math.min(Math.max(Number(body.limit) || 3000, 1), 5000);
      const perUser = Math.min(Math.max(Number(body.perUser) || 8, 3), 12);
      const res = await startContentsRun(db, operator.username, limit, perUser, { category: clip(body.category, 20), force: Boolean(body.force), wide: Boolean(body.wide) });
      if (res) await wakeDiscoveryWorker();
      return json({ started: Boolean(res), targets: res?.targets || 0, run: res ? shapeRun(res.run) : null });
    }

    if (action === "advance") {
      return json({ ok: true, woke: await wakeDiscoveryWorker() });
    }

    if (action === "weeklySettings") {
      return json({ weekly: await saveWeeklySettings(db, { enabled: body.enabled, resultsLimit: body.resultsLimit }) });
    }

    if (action === "repairViews") {
      return json(await repairReelViews(db));
    }

    if (action === "fill") {
      // 특정 계정만 다시 받기(사진이 빠진 계정 등). 카테고리 하나로 묶어 실행한다.
      if (Array.isArray(body.usernames) && body.usernames.length) {
        const list = [...new Set((body.usernames as unknown[]).map((u) => String(u || "").trim().replace(/^@/, "").toLowerCase()).filter((u) => /^[a-z0-9._]{2,30}$/.test(u)))].slice(0, 500);
        const key = clip(body.category, 40) || "beauty";
        const run = list.length ? await startFillRun(db, key, list, operator.username) : null;
        if (run) await wakeDiscoveryWorker();
        return json({ started: run ? 1 : 0, total: list.length });
      }
      const res = await startFill(db, operator.username, Math.min(Math.max(Number(body.rankedOnly) || 0, 0), 300));
      if (res.started) await wakeDiscoveryWorker();
      return json(res);
    }

    if (action === "publishNow") {
      return json(await publishWeekly(db));
    }

    if (action === "newStats") {
      // 운영자 확인용: 기준 시각 이후 새로 찾은 계정 중 확정 순위 · 콘텐츠 랭킹에 든 수(읽기 전용).
      const since = new Date(String(body.since || ""));
      if (Number.isNaN(since.getTime())) return json({ error: "since 가 필요해요." }, 400);
      const sinceIso = since.toISOString();
      const weekRow = (await db.sql`SELECT MAX(week_start) AS w FROM discovery_rank_snapshots`) as any[];
      const week = weekRow[0]?.w;
      const ranking = (await db.sql`
        SELECT s.category_key, s.tier, COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE p.created_at >= ${sinceIso}::timestamptz)::int AS fresh
        FROM discovery_rank_snapshots s JOIN discovery_profiles p ON p.username = s.username
        WHERE s.week_start = ${week}
        GROUP BY s.category_key, s.tier ORDER BY s.category_key, s.tier
      `) as any[];
      const freshUsers = new Set(((await db.sql`SELECT username FROM discovery_profiles WHERE created_at >= ${sinceIso}::timestamptz`) as any[]).map((r) => String(r.username)));
      const nonEligible = new Set(((await db.sql`SELECT username FROM discovery_profiles WHERE content_ok AND NOT eligible`) as any[]).map((r) => String(r.username)));
      const contents: any[] = [];
      for (const c of CONTENT_CATEGORIES) {
        for (const t of CONTENT_TIERS) {
          const r = await contentRanking(db, c.key, t);
          contents.push({
            category: c.key, tier: t, total: r.contents.length,
            freshAccount: r.contents.filter((x: any) => freshUsers.has(x.username)).length,
            outsideRanking: r.contents.filter((x: any) => nonEligible.has(x.username)).length,
          });
        }
      }
      return json({ week, since: sinceIso, freshProfiles: freshUsers.size, ranking, contents });
    }

    if (action === "moodRun") {
      // 국내 뷰티 · 패션 · 리빙 순위 후보의 무드 점수(아직 없는 계정만, force 면 전부).
      const force = body.force === true;
      const usernames = await moodCandidates(db, force);
      if (!usernames.length) return json({ runs: [], candidates: 0 });
      const runs = await startMoodRuns(db, usernames, Number(body.parts) || 3, operator.username);
      await wakeDiscoveryWorker();
      return json({ candidates: usernames.length, runs: runs.map(shapeRun) }, 201);
    }

    if (action === "bioEmails") {
      // 운영자 영업용 브랜드 연락처. 저장된 소개글은 연락처가 지워져 있어 프로필을 새로 받아 본다(결과는 저장하지 않고 돌려주기만).
      //   step 'start'  : 분야(category) 국내 브랜드 · 쇼핑몰 계정 프로필 수집 시작
      //   step 'result' : 수집이 끝났으면 소개글 이메일 · 홈페이지 주소
      //   step 'sites'  : 홈페이지(최대 40곳) 첫 화면에서 이메일 찾기
      const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
      const BAD = /\.(png|jpe?g|gif|webp|svg)$|^(example|test|your|name|email)@|sentry|wixpress|@2x/i;
      const pick = (s: string) => [...new Set((String(s || "").match(EMAIL_RE) || []).map((e) => e.toLowerCase()).filter((e) => !BAD.test(e)))];
      const step = String(body.step || "start");
      if (step === "start") {
        const category = String(body.category || "fashion");
        const rows = (await db.sql`
          SELECT username FROM discovery_brands
            WHERE is_brand AND is_korean IS NOT FALSE AND (category_key = ${category} OR mention_category = ${category})
          UNION
          SELECT username FROM discovery_profiles
            WHERE platform = 'instagram' AND ai_account_type IN ('brand', 'shop')
              AND COALESCE(NULLIF(ai_market, ''), market) = 'kr'
              AND (ai_categories @> ${JSON.stringify([category])}::jsonb OR categories @> ${JSON.stringify([category])}::jsonb)
        `) as any[];
        const skip = new Set(arr(body.skip).map((u) => String(u).toLowerCase()));
        const usernames = rows.map((r) => String(r.username)).filter((u) => u && !u.startsWith("tt:") && !skip.has(u.toLowerCase()));
        if (!usernames.length) return json({ count: 0 });
        const run = await startActor(PROFILE_ACTOR, { usernames });
        return json({ count: usernames.length, runId: run.id });
      }
      if (step === "result") {
        const run = await getRun(String(body.runId || ""));
        if (run.status !== "SUCCEEDED") return json({ status: run.status });
        const items = await datasetItems(run.datasetId, 20000, ["username", "fullName", "biography", "externalUrl", "followersCount", "businessCategoryName"]);
        return json({
          status: run.status,
          rows: items.map((it) => ({
            username: String(it.username || ""), name: String(it.fullName || ""), followers: Number(it.followersCount || 0),
            category: String(it.businessCategoryName || ""), url: String(it.externalUrl || ""), emails: pick(it.biography),
          })),
        });
      }
      if (step === "candidates") {
        // 광고 반응(댓글 · 조회수 · 좋아요)이 좋은 국내 브랜드 순. 대형 브랜드는 팔로워 상한으로 뺀다.
        const category = String(body.category || "fashion");
        const maxF = Number(body.maxFollowers) || 100000;
        const rows = (await db.sql`
          SELECT b.username, COALESCE(NULLIF(b.brand_name, ''), b.full_name) AS name, b.followers,
            COALESCE(SUM(p.comments), 0)::bigint AS comments, COALESCE(SUM(p.views), 0)::bigint AS views,
            COALESCE(SUM(p.likes), 0)::bigint AS likes, COUNT(p.code)::int AS posts
          FROM discovery_brands b
          LEFT JOIN discovery_brand_posts p ON p.brand_username = b.username AND p.posted_at > NOW() - INTERVAL '180 days'
          WHERE b.is_brand IS NOT FALSE AND b.is_korean IS NOT FALSE
            AND (b.category_key = ${category} OR (b.category_key = '' AND b.mention_category = ${category}))
            AND b.followers <= ${maxF}
          GROUP BY b.username, b.brand_name, b.full_name, b.followers
          ORDER BY (LN(1 + COALESCE(SUM(p.comments), 0)) * 0.55 + LN(1 + COALESCE(SUM(p.views), 0)) * 0.3 + LN(1 + COALESCE(SUM(p.likes), 0)) * 0.15) DESC, b.mentions DESC
          LIMIT 3000
        `) as any[];
        // 국내 인플루언서 콘텐츠(이 분야) 캡션에 @로 언급된 계정 — 언급한 인플루언서 2명 이상, 댓글 반응순.
        const mentioned = (await db.sql`
          WITH m AS (
            SELECT lower(x[1]) AS handle, c.username AS creator, c.comments, c.views
            FROM discovery_contents c
            JOIN discovery_profiles p ON p.username = c.username
            CROSS JOIN LATERAL regexp_matches(c.caption, '@([A-Za-z0-9._]{3,30})', 'g') AS x
            WHERE COALESCE(NULLIF(p.ai_market, ''), p.market) = 'kr'
              AND (p.ai_categories @> ${JSON.stringify([category])}::jsonb OR p.categories @> ${JSON.stringify([category])}::jsonb)
              AND c.posted_at > NOW() - INTERVAL '180 days'
          )
          SELECT m.handle, COUNT(DISTINCT m.creator)::int AS creators, SUM(m.comments)::bigint AS comments, SUM(m.views)::bigint AS views
          FROM m
          WHERE m.handle NOT IN (SELECT username FROM discovery_profiles WHERE ai_account_type IN ('creator', 'celebrity', 'virtual', 'media'))
            AND m.handle NOT IN (SELECT username FROM discovery_brands WHERE is_brand = false OR is_korean = false OR followers > ${maxF})
            AND m.handle NOT IN (SELECT username FROM discovery_profiles WHERE followers > ${maxF})
          GROUP BY m.handle
          HAVING COUNT(DISTINCT m.creator) >= 2
          ORDER BY (LN(1 + SUM(m.comments)) * 0.6 + LN(1 + SUM(m.views)) * 0.4) DESC
          LIMIT 3000
        `) as any[];
        return json({
          rows: rows.map((r) => ({ username: String(r.username), name: String(r.name || ""), followers: Number(r.followers || 0), posts: Number(r.posts || 0), comments: Number(r.comments || 0), views: Number(r.views || 0) })),
          mentioned: mentioned.map((r) => ({ username: String(r.handle).replace(/\.+$/, ""), creators: Number(r.creators || 0), comments: Number(r.comments || 0) })),
        });
      }
      if (step === "hiker") {
        // 계정 하나당 HikerAPI 1회 과금. 한 번에 최대 25개.
        const names = arr(body.usernames).map(String).filter((u) => /^[A-Za-z0-9._]{1,30}$/.test(u)).slice(0, 25);
        const find = (o: any, keys: string[], depth = 0): any => {
          if (!o || typeof o !== "object" || depth > 4) return undefined;
          for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
          for (const v of Object.values(o)) { const x = find(v, keys, depth + 1); if (x !== undefined) return x; }
          return undefined;
        };
        const out: any[] = [];
        let i = 0;
        await Promise.all(Array.from({ length: 5 }, async () => {
          while (i < names.length) {
            const u = names[i++];
            try {
              const raw = await hikerGet("/v2/user/by/username", { username: u });
              const links = (find(raw, ["bio_links"]) || []) as any[];
              const urls = [find(raw, ["external_url"]), ...(Array.isArray(links) ? links.map((l) => l?.url) : [])].filter((x) => typeof x === "string" && x);
              out.push({
                username: u, name: String(find(raw, ["full_name"]) || ""), followers: Number(find(raw, ["follower_count"]) || 0),
                category: String(find(raw, ["category", "category_name"]) || ""),
                emails: [...new Set([...pick(String(find(raw, ["public_email", "business_email"]) || "")), ...pick(String(find(raw, ["biography"]) || ""))])],
                urls: [...new Set(urls)].slice(0, 3),
              });
            } catch (e) {
              out.push({ username: u, error: (e as any)?.status || 0 });
              if ((e as any)?.status === 402) break;
            }
          }
        }));
        return json({ rows: out });
      }
      if (step === "sites") {
        const urls = arr(body.urls).map(String).filter((u) => /^https?:\/\//i.test(u)).slice(0, 40);
        const out: Record<string, string[]> = {};
        await Promise.all(urls.map(async (u) => {
          try {
            const res = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(7000), headers: { "User-Agent": "Mozilla/5.0" } });
            const html = (await res.text()).slice(0, 600_000);
            out[u] = pick(html.replace(/&#64;|\[at\]|\(at\)/gi, "@"));
          } catch {
            out[u] = [];
          }
        }));
        return json({ sites: out });
      }
      return json({ error: "unknown step" }, 400);
    }

    if (action === "classifyPending") {
      const run = await startClassifyRun(db, clip(body.category, 40) || "beauty", Math.min(Math.max(Number(body.hours) || 24, 1), 720), operator.username);
      if (run) await wakeDiscoveryWorker();
      return json({ run: run ? shapeRun(run) : null });
    }

    if (action === "hikerSettings") {
      // HikerAPI 하루 호출 상한(운영자). 0 이면 HikerAPI 를 쓰지 않는다.
      const n = Math.min(Math.max(Math.trunc(Number(body.dailyCalls)), 0), 1_000_000);
      if (!Number.isFinite(n)) return json({ error: "숫자를 넣어 주세요." }, 400);
      await db.sql`
        INSERT INTO discovery_settings (key, value) VALUES ('hiker', ${JSON.stringify({ dailyCalls: n })}::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `;
      return json({ dailyCalls: n, usedToday: await hikerUsedToday(db) });
    }

    if (action === "expandRun") {
      // 비슷한 계정으로 넓히기: 카테고리 순위 상위(등급별 seedsPerTier 명)를 기준으로.
      const key = clip(body.category, 40);
      const meta = await categoryMeta(db, key);
      if (meta.platform !== "instagram") return json({ error: "인스타 카테고리만 넓힐 수 있어요." }, 400);
      const perTier = Math.min(Math.max(Number(body.seedsPerTier) || 10, 1), 50);
      const tiers = Array.isArray(body.tiers) && body.tiers.length ? (body.tiers as unknown[]).map(String) : TIERS.map((t) => t.key);
      const seeds: string[] = [];
      // 직접 고른 기준 계정(예: 운영자가 좋다고 본 계정).
      if (Array.isArray(body.seeds)) {
        seeds.push(...(body.seeds as unknown[]).map((u) => String(u || "").trim().replace(/^@/, "").toLowerCase()).filter((u) => /^[a-z0-9._]{2,30}$/.test(u)).slice(0, 200));
      }
      if (body.seedMode === "mood") {
        // 무드 점수가 높은 계정(브랜드가 좋아할 결)을 기준으로 넓힌다 — 점수 상위가 아니라 무드 상위.
        const minMood = Math.min(Math.max(Number(body.minMood) || 5, 3), 5);
        for (const t of tiers) {
          const rows = (await db.sql`
            SELECT p.username FROM discovery_profiles p
            WHERE p.eligible AND NOT p.excluded AND NOT p.ai_senior AND NOT p.ai_male AND p.platform = 'instagram'
              AND p.tier = ${t} AND p.ai_mood >= ${minMood}
              AND p.ai_categories @> ${JSON.stringify([key])}::jsonb
            ORDER BY p.score DESC LIMIT ${perTier * 2}
          `) as any[];
          seeds.push(...rows.map((r) => String(r.username)));
        }
      } else if (!Array.isArray(body.seeds)) {
        for (const t of tiers) {
          const { ranked } = await rankTier(db, key, t);
          seeds.push(...ranked.slice(0, perTier).map((x: any) => String(x.row.username)));
        }
      }
      if (!seeds.length) return json({ error: "기준 계정이 없어요." }, 400);
      const maxNew = Math.min(Math.max(Number(body.maxNew) || 200, 1), 2000);
      const run = await startExpandRun(db, key, [...new Set(seeds)], maxNew, operator.username);
      await wakeDiscoveryWorker();
      return json({ run: shapeRun(run) }, 201);
    }

    if (action === "stopRuns") {
      // 진행 중인 수집을 멈춘다(ids 를 주면 그것만). 받아 둔 프로필은 그대로 남는다.
      const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).map(Number).filter(Boolean) : [];
      const rows = (await db.sql`
        UPDATE discovery_runs SET stage = 'failed', error = '운영자가 멈췄어요.', finished_at = NOW(), updated_at = NOW(), locked_until = NULL
        WHERE stage IN ('hashtags', 'profiles', 'classify', 'reels', 'mood') AND (${ids.length === 0} OR id = ANY(${ids}))
        RETURNING id
      `) as any[];
      return json({ stopped: rows.map((r) => Number(r.id)) });
    }

    if (action === "weeklyNow") {
      const res = await startWeekly(db, operator.username, true);
      if (res.started) await wakeDiscoveryWorker();
      return json(res);
    }

    if (action === "aiPing") {
      return json({ ai: await pingAi() });
    }

    if (action === "retry") {
      const ok = await retryDiscoveryRun(db, Number(body.id) || 0);
      if (!ok) return json({ error: "다시 처리할 수 없는 수집이에요." }, 400);
      return json({ ok: true, woke: await wakeDiscoveryWorker() });
    }

    if (action === "saveCategory") {
      const label = clip(body.label, 30);
      const hashtags = cleanHashtags(body.hashtags);
      const keywords = cleanKeywords(body.keywords);
      let key = clip(body.key, 40).toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!label) return json({ error: "카테고리 이름을 적어 주세요." }, 400);
      if (!hashtags.length && !keywords.length) return json({ error: "검색어나 해시태그를 하나 이상 적어 주세요." }, 400);
      if (!key) key = `c${Date.now().toString(36)}`;
      await db.sql`
        INSERT INTO discovery_categories (key, label, hashtags, keywords, sort)
        VALUES (${key}, ${label}, ${JSON.stringify(hashtags)}::jsonb, ${JSON.stringify(keywords)}::jsonb, (SELECT COALESCE(MAX(sort), 0) + 1 FROM discovery_categories))
        ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, hashtags = EXCLUDED.hashtags, keywords = EXCLUDED.keywords, updated_at = NOW()
      `;
      return json({ ok: true, key });
    }

    if (action === "deleteCategory") {
      const key = clip(body.key, 40);
      await db.sql`DELETE FROM discovery_categories WHERE key = ${key}`;
      return json({ ok: true });
    }

    if (action === "run") {
      if (!apifyConfigured()) return json({ error: "수집 업체 연결(APIFY_TOKEN)이 아직 설정되지 않았어요." }, 400);
      const key = clip(body.category, 40);
      const rows = (await db.sql`SELECT * FROM discovery_categories WHERE key = ${key}`) as any[];
      if (!rows[0]) return json({ error: "카테고리를 찾지 못했어요." }, 404);
      // 이번 수집에만 쓰는 검색어 · 해시태그(저장된 카테고리 목록은 그대로 둔다).
      const hashtags = Array.isArray(body.hashtags) ? cleanHashtags(body.hashtags) : cleanHashtags(arr(rows[0].hashtags));
      const keywords = Array.isArray(body.keywords) ? cleanKeywords(body.keywords) : cleanKeywords(arr(rows[0].keywords));
      const brands = Array.isArray(body.brands)
        ? [...new Set((body.brands as unknown[]).map((b) => String(b || "").trim().replace(/^@/, "").toLowerCase()).filter((b) => /^[a-z0-9._]{2,30}$/.test(b)))].slice(0, 100)
        : [];
      const mentionsOf = Array.isArray(body.mentionsOf)
        ? [...new Set((body.mentionsOf as unknown[]).map((b) => String(b || "").trim().replace(/^@/, "").toLowerCase()).filter((b) => /^[a-z0-9._]{2,30}$/.test(b)))].slice(0, 150)
        : [];
      if (!mentionsOf.length && !brands.length && !hashtags.length && !keywords.length) return json({ error: "이 카테고리에 검색어나 해시태그가 없어요." }, 400);
      const active = (await db.sql`
        SELECT id FROM discovery_runs WHERE category_key = ${key} AND stage IN ('hashtags', 'profiles', 'classify', 'reels') LIMIT 1
      `) as any[];
      // 브랜드 태그 수집은 다른 수집과 겹치지 않으므로 함께 돌려도 된다.
      if (active[0] && !Array.isArray(body.brands) && !mentionsOf.length) return json({ error: "이 카테고리는 이미 수집 중이에요. 끝난 뒤 다시 실행해 주세요." }, 409);
      const limit = LIMITS.includes(Number(body.resultsLimit)) ? Number(body.resultsLimit) : 30;
      const maxProfiles = Math.min(Math.max(Number(body.maxProfiles) || 0, 0), 3000);
      const run = await startDiscoveryRun(db, { categoryKey: key, hashtags, keywords, resultsLimit: limit, createdBy: operator.username, maxProfiles, brands, brandReels: Number(body.brandReels) || 30, mentionsOf });
      await wakeDiscoveryWorker();
      return json({ run: shapeRun(run) }, 201);
    }

    if (action === "setCategories") {
      // 운영자가 분야를 바로잡는다(AI 가 잘못 붙인 경우). 다음 AI 재분류 전까지 유지된다.
      const username = clip(body.username, 60).toLowerCase();
      const allowed = ["beauty", "fashion", "living"];
      const cats = (Array.isArray(body.categories) ? body.categories : []).map(String).filter((c: string) => allowed.includes(c));
      await db.sql`UPDATE discovery_profiles SET ai_categories = ${JSON.stringify(cats)}::jsonb, categories = ${JSON.stringify(cats)}::jsonb WHERE username = ${username}`;
      return json({ ok: true, categories: cats });
    }

    if (action === "exclude") {
      const username = clip(body.username, 60).toLowerCase();
      const excluded = body.excluded !== false;
      await db.sql`UPDATE discovery_profiles SET excluded = ${excluded} WHERE username = ${username}`;
      return json({ ok: true });
    }

    return json({ error: "지원하지 않는 요청이에요." }, 400);
  } catch (err) {
    return json({ error: (err as Error)?.message?.startsWith("Apify") ? (err as Error).message : "처리 중 오류가 났어요." }, 500);
  }
};

export const config: Config = {
  path: "/api/influencer-discovery",
};
