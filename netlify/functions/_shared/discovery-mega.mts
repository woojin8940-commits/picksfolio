import { startFillRun } from "./influencer-discovery-runs.mts";
import { PROFILE_ACTOR, RUN_FINISHED, abortRun, datasetItems, getRun, startActor } from "./influencer-discovery.mts";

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
  // 팔로잉 타고 찾기(진행 중이면 먼저).
  if (s.follow && !s.follow.done) {
    const busy = await advanceFollow(db, s).catch((e) => {
      s.error = String((e as Error)?.message || "").slice(0, 160);
      s.follow.done = true;
      return false;
    });
    await writeSetting(db, s);
    if (busy && !(Array.isArray(s.queue) && s.queue.length)) return true;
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
  if (s.follow && !s.follow.done) return true;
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
  const f = s?.follow;
  const follow = f ? { round: f.round, maxRounds: f.maxRounds, seedsLeft: (f.seeds || []).length, live: (f.live || []).length, crawled: (f.crawled || []).length, found: (f.found || []).length, queued: f.queued || 0, done: Boolean(f.done), history: f.history || [] } : null;
  return { ...s, follow, queue: Array.isArray(s?.queue) ? s.queue.length : 0, runs: stages, megaKr: Number(mega[0]?.n || 0) };
}

export async function megaActive(db: any) {
  const s = await readSetting(db).catch(() => ({}));
  return s?.startedAt && !s?.finishedAt ? 1 : 0;
}


/* ───────────── 팔로잉 타고 찾기 ───────────── */

/**
 * 메가 · 매크로 계정이 팔로우하는 계정을 받아(큰 계정끼리 서로 팔로우한다) 처음 보는 공개 계정을 후보로,
 * 인증 배지 계정을 먼저 기존 수집 단계(프로필 → AI 판별 → 최근 릴스)에 넣는다. 거기서 새로 나온 메가 계정으로 한 번 더(타고 타고).
 * 팔로잉 목록은 공개 프로필 기준 수집(로그인 없음)이라 계정마다 앞쪽 perSeed 명까지.
 */
export const FOLLOWING_ACTOR = "datamagnet~instagram-following";
const FOLLOW_LIVE = 6;
const FOLLOW_CANDIDATES = 4000;

async function followSeeds(db: any, crawled: Set<string>, minFollowers: number, limit: number) {
  const rows = (await db.sql`
    SELECT username FROM discovery_profiles
    WHERE platform = 'instagram' AND followers >= ${minFollowers} AND NOT excluded
      AND COALESCE(NULLIF(ai_market, ''), market) = 'kr'
    ORDER BY followers DESC LIMIT ${limit * 3}
  `) as any[];
  return rows.map((r) => String(r.username)).filter((u) => !crawled.has(u)).slice(0, limit);
}

export async function startMegaFollowing(db: any, opts: { seeds?: number; perSeed?: number; rounds?: number } = {}) {
  const s: any = await readSetting(db).catch(() => ({}));
  const seedsN = Math.min(400, Math.max(10, Number(opts.seeds) || 150));
  const perSeed = Math.min(1000, Math.max(50, Number(opts.perSeed) || 300));
  const seeds = await followSeeds(db, new Set(), 300000, seedsN);
  await writeSetting(db, {
    ...s,
    startedAt: new Date().toISOString(),
    finishedAt: "",
    error: "",
    seedRun: null,
    follow: { round: 1, maxRounds: Math.min(3, Math.max(1, Number(opts.rounds) || 2)), seedsN, perSeed, seeds, live: [], crawled: [], found: [], queued: 0, done: false, history: [] },
  });
  return { seeds: seeds.length, perSeed };
}

/** 할 일이 남았으면 true. */
async function advanceFollow(db: any, s: any): Promise<boolean> {
  const f = s.follow;
  // 끝난 수집 받기.
  const still: any[] = [];
  const found = new Set<string>(f.found || []);
  const verified = new Set<string>(f.verified || []);
  for (const run of f.live || []) {
    const r = await getRun(run.id);
    if (!RUN_FINISHED.has(r.status)) {
      still.push(run);
      continue;
    }
    const items = await datasetItems(r.datasetId || run.datasetId, f.perSeed + 50, ["username", "is_private", "is_verified", "isPrivate", "isVerified"]);
    for (const it of items) {
      const u = clean(it?.username);
      if (!u || it?.is_private || it?.isPrivate) continue;
      found.add(u);
      if (it?.is_verified || it?.isVerified) verified.add(u);
    }
  }
  f.live = still;
  f.found = [...found];
  f.verified = [...verified];
  // 새 수집 시작(동시에 FOLLOW_LIVE 개).
  while (f.live.length < FOLLOW_LIVE && f.seeds.length) {
    const u = f.seeds.shift();
    try {
      const run = await startActor(FOLLOWING_ACTOR, { username_or_id_or_url: u, amount: f.perSeed });
      f.live.push({ id: run.id, datasetId: run.datasetId, u });
      f.crawled = [...(f.crawled || []), u];
    } catch (e) {
      s.error = `following: ${String((e as Error)?.message || "").slice(0, 120)}`;
      f.seeds = [];
      break;
    }
  }
  if (f.live.length || f.seeds.length) return true;
  // 이번 회차 끝: 처음 보는 계정을 후보로(인증 배지 먼저).
  if (!f.roundQueued) {
    const all = [...found];
    const known = new Set<string>();
    for (let i = 0; i < all.length; i += 5000) {
      const part = all.slice(i, i + 5000);
      for (const r of (await db.sql`SELECT username FROM discovery_profiles WHERE username = ANY(${part})`) as any[]) known.add(String(r.username));
      for (const r of (await db.sql`SELECT username FROM discovery_brands WHERE is_brand AND username = ANY(${part})`) as any[]) known.add(String(r.username));
    }
    const fresh = all.filter((u) => !known.has(u) && !(f.queuedSet || []).includes(u));
    fresh.sort((a, b) => Number(verified.has(b)) - Number(verified.has(a)));
    const take = fresh.slice(0, FOLLOW_CANDIDATES);
    s.queue = [...(Array.isArray(s.queue) ? s.queue : []), ...take];
    f.queued = Number(f.queued || 0) + take.length;
    f.queuedSet = [...(f.queuedSet || []), ...take];
    f.roundQueued = true;
    f.roundRuns = [];
    f.history = [...(f.history || []), { round: f.round, seeds: (f.crawled || []).length, found: found.size, verified: verified.size, queued: take.length, at: new Date().toISOString() }];
    return true;
  }
  // 넣은 후보 수집(프로필 → AI → 릴스)이 끝나면 새로 나온 메가 계정으로 다음 회차.
  if (Array.isArray(s.queue) && s.queue.length) return true;
  const runIds: number[] = Array.isArray(s.runs) ? s.runs : [];
  if (runIds.length) {
    const open = (await db.sql`SELECT COUNT(*)::int AS n FROM discovery_runs WHERE id = ANY(${runIds}) AND stage NOT IN ('done', 'failed')`) as any[];
    if (Number(open[0]?.n || 0)) return true;
  }
  if (f.round >= f.maxRounds) {
    f.done = true;
    return false;
  }
  const next = await followSeeds(db, new Set(f.crawled || []), 500000, f.seedsN);
  if (!next.length) {
    f.done = true;
    return false;
  }
  f.round += 1;
  f.seeds = next;
  f.roundQueued = false;
  return true;
}


/** 메가 찾기 중단: 돌고 있는 팔로잉 수집을 멈추고 남은 후보 · 회차를 비운다(이미 넣은 후보 수집은 그대로 끝난다). */
export async function stopMega(db: any) {
  const s: any = await readSetting(db).catch(() => ({}));
  const live = s?.follow?.live || [];
  for (const r of live) await abortRun(String(r.id));
  if (s.seedRun?.id) await abortRun(String(s.seedRun.id));
  if (s.follow) s.follow = { ...s.follow, seeds: [], live: [], done: true };
  s.seedRun = null;
  s.queue = [];
  s.finishedAt = new Date().toISOString();
  s.stoppedAt = s.finishedAt;
  await writeSetting(db, s);
  return { aborted: live.length };
}
