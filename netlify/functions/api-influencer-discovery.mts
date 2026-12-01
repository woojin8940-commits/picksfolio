import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { requireOperator } from "./_shared/manager-auth.mts";
import { TIERS, apifyConfigured } from "./_shared/influencer-discovery.mts";
import { TIER_LIMIT, scoreRows } from "./_shared/discovery-score.mts";
import { DISCOVERY_AI_MODEL, aiConfigured, pingAi } from "./_shared/influencer-discovery-ai.mts";
import { retryDiscoveryRun, startDiscoveryRun } from "./_shared/influencer-discovery-runs.mts";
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
 *   POST { action: "exclude", username, excluded }
 */

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const TIER_KEYS = TIERS.map((t) => t.key) as string[];
const LIMITS = [20, 30, 50, 100];

const cleanHashtags = (raw: unknown) =>
  [...new Set(
    (Array.isArray(raw) ? raw : String(raw || "").split(/[,\n\s]+/))
      .map((h) => String(h || "").trim().replace(/^#/, "").replace(/[^\p{L}\p{N}_]/gu, "").slice(0, 40))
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

export default async (req: Request) => {
  const operator = await requireOperator(req);
  if (!operator.ok) return operator.response;
  const db = getDatabase();
  const url = new URL(req.url);

  try {
    if (req.method === "GET") {
      const category = clip(url.searchParams.get("category"), 40);
      const tier = clip(url.searchParams.get("tier"), 10);

      if (category && tier) {
        if (!TIER_KEYS.includes(tier)) return json({ error: "등급이 올바르지 않아요." }, 400);
        const aiOn = aiConfigured();
        const q = clip(url.searchParams.get("q"), 30).replace(/[%_\\]/g, "");
        const like = `%${q}%`;
        // AI 가 분류한 계정은 AI 카테고리로, 아직 안 된 계정은 수집한 해시태그 카테고리로 묶는다.
        // 같은 카테고리 · 등급 전체를 읽어 상대 점수를 매긴 뒤 상위만 돌려준다(메가는 30명).
        const rows = (await db.sql`
          SELECT p.*,
            (SELECT s.followers FROM discovery_profile_snapshots s
              WHERE s.username = p.username AND s.collected_at < NOW() - INTERVAL '6 days'
              ORDER BY s.collected_at DESC LIMIT 1) AS past_followers,
            (SELECT EXTRACT(EPOCH FROM (NOW() - s.collected_at)) / 86400 FROM discovery_profile_snapshots s
              WHERE s.username = p.username AND s.collected_at < NOW() - INTERVAL '6 days'
              ORDER BY s.collected_at DESC LIMIT 1) AS past_days
          FROM discovery_profiles p
          WHERE eligible AND NOT excluded AND tier = ${tier}
            -- AI 를 쓸 수 있으면, 본인이 직접 나오는 계정인지 AI 가 확인한 계정만 순위에 올린다.
            AND (${aiOn} = false OR ai_classified_at IS NOT NULL)
            AND (CASE WHEN ai_classified_at IS NOT NULL THEN ai_categories ELSE categories END) @> ${JSON.stringify([category])}::jsonb
            AND (${q} = '' OR ai_jobs::text ILIKE ${like} OR ai_tags::text ILIKE ${like} OR ai_summary ILIKE ${like}
                 OR biography ILIKE ${like} OR full_name ILIKE ${like} OR username ILIKE ${like})
        `) as any[];
        const ranked = scoreRows(rows).sort((a, b) => b.score - a.score).slice(0, TIER_LIMIT[tier] || 100);
        return json({
          limit: TIER_LIMIT[tier] || 100,
          profiles: ranked.map((x, i) => ({
            ...shapeProfile(x.row, i + 1),
            score: x.score,
            breakdown: x.breakdown,
            growthWeekly: x.growthWeekly,
          })),
        });
      }

      const [categories, counts, runs] = await Promise.all([
        db.sql`SELECT * FROM discovery_categories ORDER BY sort, created_at`,
        db.sql`
          SELECT c.key AS category, p.tier, COUNT(*)::int AS n
          FROM discovery_profiles p
          JOIN discovery_categories c
            ON (CASE WHEN p.ai_classified_at IS NOT NULL THEN p.ai_categories ELSE p.categories END) @> jsonb_build_array(c.key)
          WHERE p.eligible AND NOT p.excluded AND (${aiConfigured()} = false OR p.ai_classified_at IS NOT NULL)
          GROUP BY c.key, p.tier
        `,
        db.sql`SELECT * FROM discovery_runs ORDER BY created_at DESC LIMIT 20`,
      ]);
      const countMap: Record<string, Record<string, number>> = {};
      for (const r of counts as any[]) (countMap[r.category] ||= {})[r.tier] = Number(r.n);
      return json({
        configured: apifyConfigured(),
        ai: aiConfigured() ? DISCOVERY_AI_MODEL : "",
        tiers: TIERS.map((t) => ({ ...t, limit: TIER_LIMIT[t.key] || 100 })),
        limits: LIMITS,
        categories: (categories as any[]).map((c) => ({
          key: String(c.key),
          label: String(c.label),
          hashtags: arr(c.hashtags),
          keywords: arr(c.keywords),
          counts: countMap[String(c.key)] || {},
        })),
        runs: (runs as any[]).map(shapeRun),
      });
    }

    if (req.method !== "POST") return json({ error: "지원하지 않는 요청이에요." }, 405);
    const body = (await req.json().catch(() => ({}))) as any;
    const action = String(body.action || "");

    if (action === "advance") {
      return json({ ok: true, woke: await wakeDiscoveryWorker() });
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
      const hashtags = cleanHashtags(arr(rows[0].hashtags));
      const keywords = cleanKeywords(arr(rows[0].keywords));
      if (!hashtags.length && !keywords.length) return json({ error: "이 카테고리에 검색어나 해시태그가 없어요." }, 400);
      const active = (await db.sql`
        SELECT id FROM discovery_runs WHERE category_key = ${key} AND stage IN ('hashtags', 'profiles', 'classify', 'reels') LIMIT 1
      `) as any[];
      if (active[0]) return json({ error: "이 카테고리는 이미 수집 중이에요. 끝난 뒤 다시 실행해 주세요." }, 409);
      const limit = LIMITS.includes(Number(body.resultsLimit)) ? Number(body.resultsLimit) : 30;
      const run = await startDiscoveryRun(db, { categoryKey: key, hashtags, keywords, resultsLimit: limit, createdBy: operator.username });
      await wakeDiscoveryWorker();
      return json({ run: shapeRun(run) }, 201);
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
