import { aiConfigured } from "./influencer-discovery-ai.mts";
import { TIERS } from "./influencer-discovery.mts";
import { categoryMeta, startDiscoveryRun, startFillRun } from "./influencer-discovery-runs.mts";
import { ALL_TIER, TIER_LIMIT, scoreRows, sortRowsBy } from "./discovery-score.mts";

/**
 * 인플루언서 발굴 — 매주 월요일 갱신.
 *
 *   월 03:00(KST)  카테고리마다 자동 수집 시작: 검색어 · 해시태그(검색어당 최근 릴스 N개)
 *                 + 지금 순위에 든 사람 다시 받기(성장세 · 최신 반응) + 그들이 태그한 처음 보는 계정
 *   월 09:00(KST)  등급별 순위 확정 · 기록(지난주 대비 순위 변화를 보여 주기 위해)
 */

export type WeeklySettings = { enabled: boolean; resultsLimit: number; maxProfiles: number; mentionLimit: number };
const DEFAULTS: WeeklySettings = { enabled: true, resultsLimit: 50, maxProfiles: 1500, mentionLimit: 300 };

export async function weeklySettings(db: any): Promise<WeeklySettings> {
  const rows = (await db.sql`SELECT value FROM discovery_settings WHERE key = 'weekly'`) as any[];
  const v = typeof rows[0]?.value === "string" ? JSON.parse(rows[0].value) : rows[0]?.value || {};
  return { ...DEFAULTS, ...v };
}

export async function saveWeeklySettings(db: any, patch: Partial<WeeklySettings>) {
  const cur = await weeklySettings(db);
  const next: WeeklySettings = {
    enabled: patch.enabled === undefined ? cur.enabled : Boolean(patch.enabled),
    resultsLimit: [20, 30, 50, 100].includes(Number(patch.resultsLimit)) ? Number(patch.resultsLimit) : cur.resultsLimit,
    maxProfiles: cur.maxProfiles,
    mentionLimit: cur.mentionLimit,
  };
  await db.sql`
    INSERT INTO discovery_settings (key, value) VALUES ('weekly', ${JSON.stringify(next)}::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `;
  return next;
}

/** 카테고리 · 등급의 순위 후보 전체(점수 계산 전). q 는 직업 · 특징 · 소개 검색. */
export async function loadTierRows(db: any, category: string, tier: string, q = "") {
  const aiOn = aiConfigured();
  // 해외 · 틱톡 카테고리: 기본 분야(base)로 AI 분야를 보고, 시장 · 플랫폼이 같은 계정만.
  const meta = await categoryMeta(db, category);
  const like = `%${q}%`;
  return (await db.sql`
    SELECT p.*,
      (SELECT s.followers FROM discovery_profile_snapshots s
        WHERE s.username = p.username AND s.collected_at < NOW() - INTERVAL '6 days'
        ORDER BY s.collected_at DESC LIMIT 1) AS past_followers,
      (SELECT EXTRACT(EPOCH FROM (NOW() - s.collected_at)) / 86400 FROM discovery_profile_snapshots s
        WHERE s.username = p.username AND s.collected_at < NOW() - INTERVAL '6 days'
        ORDER BY s.collected_at DESC LIMIT 1) AS past_days
    FROM discovery_profiles p
    WHERE eligible AND NOT excluded
      -- 'all' 은 틱톡용: 나노 · 마이크로 · 매크로를 한 목록으로.
      AND (tier = ${tier} OR (${tier} = 'all' AND tier IN ('nano', 'micro', 'macro')))
      AND (${aiOn} = false OR ai_classified_at IS NOT NULL)
      -- 릴스 조회수를 하나도 못 받은 계정(릴스가 없는 계정)은 순위에서 뺀다.
      AND avg_views > 0
      -- 오래된 데이터는 빼기: 지금 기준 마지막 게시가 30일을 넘었거나, 마지막 수집이 45일을 넘은 계정.
      AND last_post_at > NOW() - INTERVAL '30 days'
      -- 최근 30일에 2개 이상 게시한 계정만(게시 횟수는 점수가 아니라 조건).
      AND posts_30d >= 2
      -- 한국 순위: AI 가 국가를 아직 안 본 계정은 캡션의 한글 비중이 30% 이상일 때만(해외 계정이 섞이지 않게).
      -- 한국 순위: AI 가 한국으로 본 계정만(국가를 아직 안 본 계정은 허용), 그리고 캡션 · 소개글의 한글 비중이 20% 이상.
      AND (${meta.market} <> 'kr' OR (COALESCE(ai_market, 'kr') IN ('kr', '')
           AND length(regexp_replace(COALESCE(recent_captions, '') || ' ' || COALESCE(biography, ''), '[^가-힣]', '', 'g'))::float
               / NULLIF(length(regexp_replace(COALESCE(recent_captions, '') || ' ' || COALESCE(biography, ''), '[^가-힣a-zA-Z]', '', 'g')), 0) >= 0.2))
      AND collected_at > NOW() - INTERVAL '45 days'
      AND (CASE WHEN ai_classified_at IS NOT NULL THEN ai_categories @> ${JSON.stringify([meta.base])}::jsonb ELSE categories @> ${JSON.stringify([category])}::jsonb END)
      AND platform = ${meta.platform}
      AND (COALESCE(NULLIF(ai_market, ''), market) = ${meta.market}
           OR (${meta.market} = 'sea' AND COALESCE(NULLIF(ai_market, ''), market) IN ('vn', 'th')))
      AND (${q} = '' OR ai_jobs::text ILIKE ${like} OR ai_tags::text ILIKE ${like} OR ai_summary ILIKE ${like}
           OR biography ILIKE ${like} OR full_name ILIKE ${like} OR username ILIKE ${like})
  `) as any[];
}

export async function rankTier(db: any, category: string, tier: string, q = "") {
  const rows = await loadTierRows(db, category, tier, q);
  const ranked = scoreRows(rows).sort((a, b) => b.score - a.score);
  return { pool: rows.length, ranked: ranked.slice(0, TIER_LIMIT[tier] || 100) };
}

/** 조회수 순 · 댓글 순 목록(지금 데이터 기준, 종합 순위와 같은 대상). */
export async function rankTierBy(db: any, category: string, tier: string, metric: "views" | "comments", q = "") {
  const rows = await loadTierRows(db, category, tier, q);
  const sorted = sortRowsBy(rows, metric);
  return { pool: rows.length, ranked: sorted.slice(0, TIER_LIMIT[tier] || 100) };
}

/** 서울 날짜(YYYY-MM-DD). */
export function seoulDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

const MENTION = /@([a-z0-9._]{2,30})/gi;

/** 월요일 새벽: 카테고리마다 자동 수집을 시작한다. 이미 수집 중인 카테고리는 건너뛴다. */
export async function startWeekly(db: any, createdBy = "weekly", force = false) {
  const settings = await weeklySettings(db);
  // 자동 갱신을 꺼 두면 월요일 예약 수집은 건너뛴다. 운영자가 직접 누른 대규모 수집(force)은 돈다.
  if (!settings.enabled && !force) return { started: 0, skipped: "disabled" };
  const cats = (await db.sql`SELECT * FROM discovery_categories ORDER BY sort`) as any[];
  let started = 0;
  for (const c of cats) {
    const key = String(c.key);
    const active = (await db.sql`
      SELECT id FROM discovery_runs WHERE category_key = ${key} AND stage IN ('hashtags', 'profiles', 'classify', 'reels') LIMIT 1
    `) as any[];
    if (active[0]) continue;
    const arr = (v: any) => (typeof v === "string" ? JSON.parse(v || "[]") : v || []);
    const hashtags = arr(c.hashtags);
    const keywords = arr(c.keywords);
    if (!hashtags.length && !keywords.length) continue;

    // 지금 순위에 든 사람(등급별 상위)과, 그들이 캡션에서 태그한 계정.
    const refresh: string[] = [];
    const captions: string[] = [];
    for (const t of TIERS) {
      const { ranked } = await rankTier(db, key, t.key);
      for (const x of ranked) {
        refresh.push(String(x.row.username));
        captions.push(String(x.row.recent_captions || ""));
      }
    }
    // 순위 대상인데 릴스 조회수가 비어 있는 계정도 다시 받는다(최근 릴스를 채우기 위해).
    const empty = (await db.sql`
      SELECT username FROM discovery_profiles
      WHERE eligible AND NOT excluded AND avg_views = 0 AND ai_classified_at IS NOT NULL
        AND ai_categories @> ${JSON.stringify([(await categoryMeta(db, key)).base])}::jsonb
      LIMIT 500
    `) as any[];
    for (const r of empty) refresh.push(String(r.username));
    const self = new Set(refresh);
    const mentions = [
      ...new Set(
        captions.flatMap((text) => [...text.matchAll(MENTION)].map((m) => m[1].toLowerCase().replace(/\.+$/, ""))).filter((u) => u && !self.has(u)),
      ),
    ].slice(0, settings.mentionLimit);

    await startDiscoveryRun(db, {
      categoryKey: key,
      hashtags,
      keywords,
      resultsLimit: settings.resultsLimit,
      createdBy,
      kind: "weekly",
      refresh,
      mentions,
      maxProfiles: settings.maxProfiles,
    });
    started += 1;
  }
  return { started };
}

/** 월요일 09:00: 카테고리 · 등급마다 순위를 확정해 기록한다. 같은 주에 다시 확정하면 덮어쓴다. */
export async function publishWeekly(db: any) {
  const week = seoulDate();
  const cats = (await db.sql`SELECT key FROM discovery_categories WHERE visible ORDER BY sort`) as any[];
  let rows = 0;
  for (const c of cats) {
    const key = String(c.key);
    const m = await categoryMeta(db, key);
    // 틱톡과 해외 카테고리는 등급을 나누지 않고 나노~매크로 100명 한 목록.
    const tiers = m.platform === "tiktok" || m.market !== "kr" ? [ALL_TIER] : TIERS;
    for (const t of tiers) {
      const { pool, ranked } = await rankTier(db, key, t.key);
      await db.sql`DELETE FROM discovery_rank_snapshots WHERE week_start = ${week} AND category_key = ${key} AND tier = ${t.key}`;
      if (!ranked.length) continue;
      const payload = ranked.map((x, i) => ({ rank: i + 1, username: String(x.row.username), score: x.score, breakdown: x.breakdown }));
      await db.sql`
        INSERT INTO discovery_rank_snapshots (week_start, category_key, tier, rank, username, score, breakdown, pool)
        SELECT ${week}, ${key}, ${t.key}, x.rank, x.username, x.score, x.breakdown, ${pool}
        FROM jsonb_to_recordset(${JSON.stringify(payload)}::jsonb) AS x(rank INT, username TEXT, score NUMERIC, breakdown JSONB)
      `;
      rows += payload.length;
    }
  }
  return { week, rows };
}

/** 순위 대상 전체를 다시 받는다(카테고리마다 한 번, 여러 카테고리에 겹친 사람은 한 번만). */
export async function startFill(db: any, createdBy: string, rankedOnly = 0) {
  const cats = (await db.sql`SELECT key FROM discovery_categories ORDER BY sort`) as any[];
  const seen = new Set<string>();
  let started = 0;
  let total = 0;
  for (const c of cats) {
    const key = String(c.key);
    const active = (await db.sql`
      SELECT id FROM discovery_runs WHERE category_key = ${key} AND stage IN ('hashtags', 'profiles', 'classify', 'reels') LIMIT 1
    `) as any[];
    if (active[0]) continue;
    // rankedOnly: 등급마다 순위 위쪽 N명만 다시 받는다(사진 · 숫자 갱신, 최신 사진으로 AI 재분류). 비용을 줄일 때 쓴다.
    const rows = rankedOnly > 0
      ? (await Promise.all(TIERS.map(async (t) => {
          const all = scoreRows(await loadTierRows(db, key, t.key)).sort((a, b) => b.score - a.score);
          return all.slice(0, rankedOnly).map((x) => ({ username: x.row.username }));
        }))).flat()
      : ((await db.sql`
          SELECT p.username FROM discovery_profiles p, discovery_categories c
          WHERE c.key = ${key} AND p.eligible AND NOT p.excluded AND p.ai_classified_at IS NOT NULL
            AND p.ai_categories @> jsonb_build_array(CASE WHEN c.base = '' THEN c.key ELSE c.base END)
            AND p.platform = c.platform AND (COALESCE(NULLIF(p.ai_market, ''), p.market) = c.market OR (c.market = 'sea' AND COALESCE(NULLIF(p.ai_market, ''), p.market) IN ('vn', 'th')))
        `) as any[]);
    const list = rows.map((r: any) => String(r.username)).filter((u: string) => !seen.has(u));
    list.forEach((u) => seen.add(u));
    if (!list.length) continue;
    await startFillRun(db, key, list, createdBy);
    started += 1;
    total += list.length;
  }
  return { started, total };
}
