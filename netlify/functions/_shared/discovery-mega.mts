import { startFillRun } from "./influencer-discovery-runs.mts";
import { PROFILE_ACTOR, RUN_FINISHED, datasetItems, getRun, startActor } from "./influencer-discovery.mts";

/**
 * 메가 인플루언서 찾기(팔로워 50만 이상, 한국).
 *
 * 해시태그로 찾으면 작은 계정이 대부분이라 큰 계정이 잘 안 걸린다. 큰 계정이 모이는 경로로 후보를 모은다:
 *   1. 브랜드 광고 데이터에서 조회수가 큰 게시물(20만 이상)을 올린 계정
 *   2. 지금 있는 매크로 · 메가 계정의 '비슷한 계정'(프로필 수집 결과의 relatedProfiles) — 큰 계정끼리 이어져 있다
 * 후보는 기존 수집과 같은 단계(프로필 → AI 판별 → 최근 릴스)를 거쳐 등급 · 순위에 들어간다(연예인 · 브랜드 · 매체 · AI 계정은 기존 규칙대로 제외).
 */

const SETTING = "mega_pipeline";
const SEED_LIMIT = 600;
const MAX_CANDIDATES = 3000;
const CHUNK = 1000;

async function readSetting(db: any): Promise<any> {
  const rows = (await db.sql`SELECT value FROM discovery_settings WHERE key = ${SETTING}`) as any[];
  const v = rows[0]?.value;
  return typeof v === "string" ? JSON.parse(v || "{}") : v || {};
}
async function writeSetting(db: any, value: any) {
  await db.sql`
    INSERT INTO discovery_settings (key, value) VALUES (${SETTING}, ${JSON.stringify(value)}::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `;
}
const clean = (v: unknown) => String(v || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9._]/g, "").slice(0, 60);

export async function startMegaDiscovery(db: any) {
  const seeds = ((await db.sql`
    SELECT username FROM discovery_profiles
    WHERE platform = 'instagram' AND followers >= 100000 AND NOT excluded
      AND COALESCE(NULLIF(ai_market, ''), market) = 'kr'
    ORDER BY followers DESC LIMIT ${SEED_LIMIT}
  `) as any[]).map((r) => String(r.username));
  const run = seeds.length ? await startActor(PROFILE_ACTOR, { usernames: seeds }) : null;
  await writeSetting(db, { startedAt: new Date().toISOString(), seedRun: run ? { id: run.id, datasetId: run.datasetId } : null, seeds: seeds.length, runs: [], error: "" });
  return { seeds: seeds.length };
}

/** 진행할 일이 남았으면 true. */
export async function advanceMega(db: any): Promise<boolean> {
  let s: any;
  try {
    s = await readSetting(db);
  } catch {
    return false;
  }
  if (!s?.startedAt || s.finishedAt) return false;
  if (s.seedRun?.id) {
    const r = await getRun(s.seedRun.id);
    if (!RUN_FINISHED.has(r.status)) return true;
    const items = await datasetItems(r.datasetId || s.seedRun.datasetId, SEED_LIMIT + 50, ["username", "relatedProfiles"]);
    const related = new Set<string>();
    for (const it of items) for (const p of Array.isArray(it?.relatedProfiles) ? it.relatedProfiles : []) {
      const u = clean(p?.username);
      if (u && !p?.is_private) related.add(u);
    }
    // 브랜드 광고에서 조회수가 큰 게시물을 올린 계정.
    let owners: string[] = [];
    try {
      owners = ((await db.sql`
        SELECT owner_username AS u, MAX(views) AS v FROM discovery_brand_posts
        WHERE views >= 200000 GROUP BY owner_username ORDER BY v DESC LIMIT 1500
      `) as any[]).map((r) => clean(r.u));
    } catch {
      owners = [];
    }
    const all = [...new Set([...owners, ...related])].filter(Boolean);
    const known = new Set(((await db.sql`SELECT username FROM discovery_profiles WHERE username = ANY(${all})`) as any[]).map((r) => String(r.username)));
    const candidates = all.filter((u) => !known.has(u)).slice(0, MAX_CANDIDATES);
    s.seedRun = null;
    s.related = related.size;
    s.owners = owners.length;
    s.candidates = candidates.length;
    s.queue = candidates;
    await writeSetting(db, s);
    return true;
  }
  // 후보를 1,000명씩 기존 수집 단계(프로필 → AI → 릴스)로.
  if (Array.isArray(s.queue) && s.queue.length) {
    const part = s.queue.slice(0, CHUNK);
    try {
      const run = await startFillRun(db, "beauty", part, "mega");
      s.runs = [...(s.runs || []), Number(run?.id || 0)];
      s.queue = s.queue.slice(CHUNK);
    } catch (e) {
      s.error = String((e as Error)?.message || "").slice(0, 160);
      await writeSetting(db, s);
      return false;
    }
    await writeSetting(db, s);
    return true;
  }
  s.finishedAt = new Date().toISOString();
  await writeSetting(db, s);
  return false;
}

export async function megaStatus(db: any) {
  const s = await readSetting(db).catch(() => ({}));
  const runs: number[] = Array.isArray(s?.runs) ? s.runs : [];
  const stages = runs.length ? ((await db.sql`SELECT id, stage FROM discovery_runs WHERE id = ANY(${runs})`) as any[]).map((r) => `${r.id}:${r.stage}`) : [];
  const mega = (await db.sql`
    SELECT COUNT(*)::int AS n FROM discovery_profiles
    WHERE tier = 'mega' AND eligible AND NOT excluded AND COALESCE(NULLIF(ai_market, ''), market) = 'kr'
  `) as any[];
  return { ...s, queue: Array.isArray(s?.queue) ? s.queue.length : 0, runs: stages, megaKr: Number(mega[0]?.n || 0) };
}

export async function megaActive(db: any) {
  const s = await readSetting(db).catch(() => ({}));
  return s?.startedAt && !s?.finishedAt ? 1 : 0;
}
