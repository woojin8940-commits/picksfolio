import {
  HASHTAG_ACTOR,
  MAX_PROFILES_PER_RUN,
  PROFILE_ACTOR,
  PROFILE_FRESH_DAYS,
  RUN_FINISHED,
  REEL_ACTOR,
  REEL_FIELDS,
  IG_SCRAPER,
  TIKTOK_ACTOR,
  TIKTOK_FIELDS,
  TIKTOK_PREFIX,
  ownersFromTikTokItems,
  tiktokProfiles,
  RECENT_REELS,
  apifyConfigured,
  medianOf,
  recentReelViews,
  bestRecentReel,
  datasetItems,
  getRun,
  ownersFromHashtagItems,
  profileToRow,
  startActor,
  contentsFromReelItems,
} from "./influencer-discovery.mts";
import { THUMB_STORE, cacheWantedMedia, markListupWanted, markWanted, saveContents } from "./discovery-contents.mts";
import { cacheAvatars, fetchAvatar } from "./discovery-avatars.mts";
import { AI_VERSION, DISCOVERY_AI_MODEL, aiConfigured, classifyProfiles, describeFetchError } from "./influencer-discovery-ai.mts";
import { scoreMood, shrinkImage } from "./discovery-mood.mts";
import { getStore } from "@netlify/blobs";
import { hikerAvailable, hikerProfiles, hikerReels, hikerSearchItems, hikerSimilar, newTally } from "./hiker-collect.mts";

/** HikerAPI 로 돌리는 단계 표시(업체 실행 번호 자리에 넣는다). */
const HIKER = "hiker";
/** HikerAPI 한 차례(잠금 6분 안)에 처리하는 양과 시간. */
const HIKER_BATCH = 50;
const HIKER_TICK_MS = 120_000;
const arrOf = (v: any): string[] => (Array.isArray(v) ? v : typeof v === "string" ? (() => { try { return JSON.parse(v || "[]"); } catch { return []; } })() : []).map(String);

/**
 * 발굴 수집 실행을 한 단계씩 진행한다.
 *
 * 수집은 몇 분씩 걸리므로 요청 하나에서 끝까지 기다리지 않는다. 운영자 화면이 열려 있으면 화면이,
 * 닫혀 있으면 5분마다 도는 예약 함수가 이 함수를 불러 다음 단계로 넘긴다. 둘이 동시에 같은 실행을
 * 건드리지 않도록, 마지막으로 손댄 지 20초가 안 된 실행은 건너뛴다.
 */

/** 카테고리의 시장 · 플랫폼 · 기본 분야. 기존 한국 카테고리는 kr · instagram · (자기 key). */
export async function categoryMeta(db: any, key: string): Promise<{ market: string; platform: string; base: string }> {
  const rows = (await db.sql`SELECT market, platform, base FROM discovery_categories WHERE key = ${key}`) as any[];
  const r = rows[0] || {};
  return { market: String(r.market || "kr"), platform: String(r.platform || "instagram"), base: String(r.base || "") || key };
}

const TT_BASE = { shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSlideshowImages: false, shouldDownloadAvatars: false, shouldDownloadMusicCovers: false };
/** 틱톡 프로필(최근 영상) 수집 시작. 아이디 앞의 'tt:' 는 떼고 넘긴다. */
export function startTikTokProfiles(usernames: string[]) {
  return startActor(TIKTOK_ACTOR, {
    ...TT_BASE,
    profiles: usernames.map((u) => u.replace(TIKTOK_PREFIX, "")),
    resultsPerPage: RECENT_REELS + 1,
    profileSorting: "latest",
    excludePinnedPosts: true,
  });
}

export async function startDiscoveryRun(
  db: any,
  opts: {
    categoryKey: string;
    hashtags: string[];
    keywords: string[];
    resultsLimit: number;
    createdBy: string;
    kind?: "manual" | "weekly" | "queue";
    /** 꼭 다시 받을 사람(순위에 든 사람). */
    refresh?: string[];
    /** 순위에 든 사람이 태그한 계정(처음 보는 사람만 받는다). */
    mentions?: string[];
    maxProfiles?: number;
    /** 브랜드 계정: 이 계정들의 최근 릴스에 태그 · 언급된 크리에이터를 후보로 삼는다. */
    brands?: string[];
    brandReels?: number;
    /** 이 계정들이 '태그된' 게시물(브랜드 · 메가 인플루언서를 태그한 크리에이터)의 작성자를 후보로. */
    mentionsOf?: string[];
  },
) {
  const brands = (opts.brands || []).filter(Boolean);
  const meta = await categoryMeta(db, opts.categoryKey);
  const tiktok = meta.platform === "tiktok";
  // 해시태그 수집과 인스타 키워드 검색 수집을 함께 돌린다. 둘 다 최근 릴스만 받는다.
  // 브랜드 모드: 해시태그 자리에 브랜드 릴스 수집을 넣는다(진행 단계는 같다).
  // 틱톡: 해시태그와 검색어를 한 번에 넘긴다(최근 3개월 영상). 키워드 칸은 쓰지 않는다.
  const mentionsOf = (opts.mentionsOf || []).filter(Boolean);
  // 인스타 해시태그 · 키워드 수집은 HikerAPI 로(키가 있고 오늘 상한 안일 때). 브랜드 · 태그 · 틱톡 수집은 Apify 그대로.
  const useHiker = !tiktok && !brands.length && !mentionsOf.length && (opts.hashtags.length > 0 || opts.keywords.length > 0) && (await hikerAvailable(db, 40));
  const tagRun = useHiker
    ? (opts.hashtags.length ? { id: HIKER, datasetId: "" } : null)
    : mentionsOf.length
    ? await startActor(IG_SCRAPER, {
        directUrls: mentionsOf.map((u) => `https://www.instagram.com/${u}/`),
        resultsType: "mentions",
        resultsLimit: opts.resultsLimit,
        onlyPostsNewerThan: "6 months",
      })
    : tiktok
    ? await startActor(TIKTOK_ACTOR, {
        ...TT_BASE,
        hashtags: opts.hashtags,
        searchQueries: opts.keywords,
        resultsPerPage: opts.resultsLimit,
        searchSection: "/video",
        videoSearchDateFilter: "LAST_3_MONTHS",
        // 나라를 지정하지 않으면 틱톡이 영어권 · 대만 등 다른 나라 영상을 섞어 준다. 그 나라에서 보는 결과로 받는다.
        proxyCountryCode: ({ vn: "VN", th: "TH", id: "ID", en: "US", jp: "JP" } as Record<string, string>)[meta.market] || "None",
      })
    : brands.length
    ? await startActor(REEL_ACTOR, { username: brands, resultsLimit: Math.min(Math.max(opts.brandReels || 30, 5), 100), skipPinnedPosts: false })
    : opts.hashtags.length
    ? await startActor(HASHTAG_ACTOR, { hashtags: opts.hashtags, resultsType: "reels", resultsLimit: opts.resultsLimit, keywordSearch: false })
    : null;
  const keyRun = useHiker
    ? (opts.keywords.length ? { id: HIKER, datasetId: "" } : null)
    : !mentionsOf.length && !tiktok && !brands.length && opts.keywords.length
    ? await startActor(HASHTAG_ACTOR, { hashtags: opts.keywords, resultsType: "reels", resultsLimit: opts.resultsLimit, keywordSearch: true })
    : null;
  const rows = (await db.sql`
    INSERT INTO discovery_runs (
      category_key, stage, hashtags, keywords, results_limit,
      hashtag_run_id, hashtag_dataset_id, keyword_run_id, keyword_dataset_id, created_by, kind, stats
    )
    VALUES (
      ${opts.categoryKey}, 'hashtags', ${JSON.stringify(opts.hashtags)}::jsonb, ${JSON.stringify(opts.keywords)}::jsonb, ${opts.resultsLimit},
      ${tagRun?.id || ""}, ${tagRun?.datasetId || ""}, ${keyRun?.id || ""}, ${keyRun?.datasetId || ""}, ${opts.createdBy},
      ${opts.kind || "manual"},
      ${JSON.stringify({ refresh: opts.refresh || [], mentions: opts.mentions || [], maxProfiles: opts.maxProfiles || 0, ...(useHiker ? { provider: HIKER, hikerCalls: 0 } : {}), ...(brands.length ? { brands } : {}), ...(mentionsOf.length ? { mentionsOf: mentionsOf.length } : {}) })}::jsonb
    )
    RETURNING *
  `) as any[];
  return rows[0];
}

/** 브랜드 릴스에서 태그 · 공동작성자 · 캡션 @언급을 모아 자주 나온 순으로. */
export function taggedFromItems(items: any[]): string[] {
  const count = new Map<string, number>();
  const ok = (u: unknown) => /^[a-z0-9._]{2,30}$/.test(String(u || "").toLowerCase());
  const add = (u: unknown) => {
    const name = String(u || "").replace(/^@/, "").toLowerCase().replace(/\.+$/, "");
    if (ok(name)) count.set(name, (count.get(name) || 0) + 1);
  };
  for (const it of items || []) {
    for (const m of Array.isArray(it?.mentions) ? it.mentions : []) add(m);
    for (const t of Array.isArray(it?.taggedUsers) ? it.taggedUsers : []) add(t?.username ?? t);
    for (const c of Array.isArray(it?.coauthorProducers) ? it.coauthorProducers : []) add(c?.username ?? c);
    for (const m of String(it?.caption || "").matchAll(/@([A-Za-z0-9._]{2,30})/g)) add(m[1]);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u);
}

async function fail(db: any, id: number, message: string) {
  await db.sql`UPDATE discovery_runs SET stage = 'failed', error = ${message.slice(0, 300)}, finished_at = NOW(), updated_at = NOW() WHERE id = ${id}`;
}

const parse = (v: any) => (typeof v === "string" ? JSON.parse(v || "{}") : v || {});

async function advanceOne(db: any, run: any) {
  const id = Number(run.id);
  const stats = parse(run.stats);
  const category = String(run.category_key);

  if (run.stage === "mood") return advanceMood(db, id, stats);

  if (run.stage === "hashtags") {
    // 해시태그 수집과 키워드 수집이 둘 다 끝나야 넘어간다. 한쪽만 실패하면 다른 쪽 결과로 진행한다.
    const sources = [
      { runId: String(run.hashtag_run_id || ""), datasetId: String(run.hashtag_dataset_id || ""), name: Array.isArray(stats.brands) ? "브랜드" : stats.mentionsOf ? "태그된 게시물" : "해시태그" },
      { runId: String(run.keyword_run_id || ""), datasetId: String(run.keyword_dataset_id || ""), name: "키워드" },
    ].filter((x) => x.runId);
    const meta = await categoryMeta(db, category);
    const tiktok = meta.platform === "tiktok";
    let items: any[];
    let failedSources: string[];
    let counts: Record<string, number>;
    if (sources.some((x) => x.runId === HIKER)) {
      // HikerAPI: 이 차례에 바로 받아 온다(약 1~2분).
      const t = newTally();
      const hashtags = String(run.hashtag_run_id) === HIKER ? arrOf(run.hashtags) : [];
      const keywords = String(run.keyword_run_id) === HIKER ? arrOf(run.keywords) : [];
      const got = await hikerSearchItems(t, hashtags, keywords, Math.max(10, Number(run.results_limit) || 30), HIKER_TICK_MS);
      stats.hikerCalls = Number(stats.hikerCalls || 0) + t.calls;
      items = [...got.tagItems, ...got.keyItems];
      if (!items.length) {
        // 못 받으면(잔액 부족 등) Apify 로 다시 수집한다.
        stats.hikerError = t.lastError || "HikerAPI 결과가 없어요.";
        if (!apifyConfigured()) return fail(db, id, `수집하지 못했어요 (${stats.hikerError})`);
        if (stats.apifyLimit) {
          // Apify 도 한도라 되돌아갈 곳이 없다. 1시간 쉬었다가 HikerAPI 로 다시 본다.
          await db.sql`
            UPDATE discovery_runs SET stats = ${JSON.stringify(stats)}::jsonb, locked_until = NOW() + INTERVAL '1 hour',
              error = ${`HikerAPI 로 받지 못해 쉬는 중 (${String(stats.hikerError).slice(0, 120)})`}
            WHERE id = ${id}
          `;
          return;
        }
        const tagRun = hashtags.length ? await startActor(HASHTAG_ACTOR, { hashtags, resultsType: "reels", resultsLimit: Number(run.results_limit) || 30, keywordSearch: false }) : null;
        const keyRun = keywords.length ? await startActor(HASHTAG_ACTOR, { hashtags: keywords, resultsType: "reels", resultsLimit: Number(run.results_limit) || 30, keywordSearch: true }) : null;
        const { provider: _p, ...rest } = stats;
        await db.sql`
          UPDATE discovery_runs SET hashtag_run_id = ${tagRun?.id || ""}, hashtag_dataset_id = ${tagRun?.datasetId || ""},
            keyword_run_id = ${keyRun?.id || ""}, keyword_dataset_id = ${keyRun?.datasetId || ""},
            stats = ${JSON.stringify({ ...rest, hikerFallback: true })}::jsonb, updated_at = NOW()
          WHERE id = ${id}
        `;
        return;
      }
      counts = { ...(hashtags.length ? { 해시태그: got.tagItems.length } : {}), ...(keywords.length ? { 키워드: got.keyItems.length } : {}) };
      failedSources = t.failed ? [`HikerAPI 실패 ${t.failed}회`] : [];
    } else {
      const states = await Promise.all(sources.map((x) => getRun(x.runId)));
      if (states.some((r) => !RUN_FINISHED.has(r.status))) return;
      // 중간에 멈춘 수집(사용 한도 초과 등)도 그때까지 받은 결과는 쓴다.
      const lists = await Promise.all(sources.map((x, i) => (tiktok ? datasetItems(states[i].datasetId || x.datasetId, 20000, TIKTOK_FIELDS) : datasetItems(states[i].datasetId || x.datasetId))));
      items = lists.flat();
      if (!items.length) return fail(db, id, `릴스 수집이 끝나지 못했어요 (${states.map((r) => r.status).join(", ")})`);
      failedSources = sources.filter((_, i) => states[i].status !== "SUCCEEDED").map((x) => x.name);
      counts = Object.fromEntries(sources.map((x, i) => [x.name, lists[i].length]));
    }
    const brandMode = Array.isArray(stats.brands) && stats.brands.length > 0;
    // 브랜드 모드에서는 릴스 주인(브랜드)이 아니라 브랜드가 태그 · 언급한 크리에이터가 후보다.
    if (brandMode && !run.profile_run_id) {
      const brandSet = new Set((stats.brands as string[]).map((b) => String(b).toLowerCase()));
      stats.mentions = taggedFromItems(items).filter((u) => !brandSet.has(u));
      stats.brandTagged = stats.mentions.length;
    }
    const owners = tiktok ? ownersFromTikTokItems(items) : brandMode ? new Map() as ReturnType<typeof ownersFromHashtagItems> : ownersFromHashtagItems(items);
    // 검색에 걸린 릴스도 콘텐츠 랭킹 후보로 남긴다(올린 사람이 순위 대상이 아니어도, 프로필을 받으면 후보가 된다).
    if (!tiktok && !brandMode) {
      try {
        const reels = items.filter((x: any) => (x?.productType === "clips" || x?.videoUrl) && Number(x?.videoPlayCount || x?.videoViewCount || 0) > 0);
        if (reels.length) stats.searchContents = Number(stats.searchContents || 0) + Number((await saveContents(db, contentsFromReelItems(reels))) || 0);
      } catch {
        /* 콘텐츠 저장은 참고용 */
      }
    }
    const all = [...owners.keys()];
    const allJson = JSON.stringify(all);

    const known = (await db.sql`
      SELECT username, excluded, collected_at > NOW() - make_interval(days => ${PROFILE_FRESH_DAYS}) AS fresh
      FROM discovery_profiles
      WHERE username IN (SELECT jsonb_array_elements_text(${allJson}::jsonb))
    `) as any[];
    const skip = new Set(known.filter((k) => k.excluded || k.fresh).map((k) => String(k.username)));
    const fresh = known.filter((k) => !k.excluded && k.fresh).map((k) => String(k.username));

    // 최근에 이미 받은 사람은 다시 받지 않고 이 카테고리 표시만 붙인다.
    if (fresh.length) {
      await db.sql`
        UPDATE discovery_profiles
        SET categories = categories || ${JSON.stringify([category])}::jsonb
        WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(fresh)}::jsonb))
          AND NOT categories @> ${JSON.stringify([category])}::jsonb
      `;
    }

    // 다시 계산하는 실행(이미 프로필을 받아 둔 경우)은 새로 수집하지 않고 받아 둔 결과를 다시 읽는다.
    const reuse = Boolean(run.profile_run_id);
    const candidates = all
      .filter((u) => reuse || !skip.has(u))
      // 반응 좋은 릴스를 올린 사람부터. 조회수가 없으면 좋아요 · 댓글로, 같으면 여러 번 나온 사람을 먼저.
      .sort((a, b) => owners.get(b)!.reaction - owners.get(a)!.reaction || owners.get(b)!.hits - owners.get(a)!.hits)
      .slice(0, Number(stats.maxProfiles) || MAX_PROFILES_PER_RUN);
    // 매주 갱신: 순위에 든 사람은 꼭 다시 받고(제외한 사람 빼고), 그들이 태그한 처음 보는 계정도 후보에 넣는다.
    if (!reuse) {
      const cap = Number(stats.maxProfiles) || MAX_PROFILES_PER_RUN;
      const refresh: string[] = Array.isArray(stats.refresh) ? stats.refresh : [];
      const mentions: string[] = Array.isArray(stats.mentions) ? stats.mentions : [];
      const excluded = new Set(known.filter((k) => k.excluded).map((k) => String(k.username)));
      const mentionKnown = mentions.length
        ? ((await db.sql`
            SELECT username, excluded, collected_at > NOW() - make_interval(days => ${PROFILE_FRESH_DAYS}) AS fresh
            FROM discovery_profiles
            WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(mentions)}::jsonb))
          `) as any[])
        : [];
      const mentionSkip = new Set(mentionKnown.filter((k) => k.excluded || k.fresh).map((k) => String(k.username)));
      const picked = new Set<string>();
      const merged: string[] = [];
      const add = (u: string) => {
        if (!u || picked.has(u) || merged.length >= cap) return;
        picked.add(u);
        merged.push(u);
      };
      for (const u of refresh) if (!excluded.has(u)) add(u);
      for (const u of candidates) add(u);
      for (const u of mentions) if (!mentionSkip.has(u) && !skip.has(u)) add(u);
      stats.fromRefresh = refresh.filter((u) => picked.has(u)).length;
      stats.fromMentions = mentions.filter((u) => picked.has(u) && !candidates.includes(u)).length;
      candidates.splice(0, candidates.length, ...merged);
    }
    const { refresh: _r, mentions: _m, brands: _b, ...statsBase } = stats;
    const best = Object.fromEntries(candidates.filter((u) => owners.has(u)).map((u) => [u, { ...owners.get(u)!.best, reelViews: owners.get(u)!.reelViews }]));
    // found: 이번 수집의 게시물에서 나온 계정 전부(이미 받아 둔 계정 포함). AI 리스트업은 이 계정들 안에서만 고른다.
    const nextStats = { ...statsBase, posts: items.length, sources: counts, failedSources, owners: owners.size, reused: fresh.length, candidates: candidates.length, best, found: [...owners.keys()].slice(0, 3000) };

    if (!candidates.length) {
      await db.sql`
        UPDATE discovery_runs SET stage = 'done', stats = ${JSON.stringify(nextStats)}::jsonb, finished_at = NOW(), updated_at = NOW()
        WHERE id = ${id}
      `;
      return;
    }

    if (reuse) {
      await db.sql`
        UPDATE discovery_runs SET stage = 'profiles', stats = ${JSON.stringify(nextStats)}::jsonb, updated_at = NOW() - INTERVAL '1 minute'
        WHERE id = ${id}
      `;
      return;
    }

    // HikerAPI 수집이면 프로필도 HikerAPI 로(차례마다 나눠서). 오늘 상한을 넘으면 Apify 로.
    if (!tiktok && stats.provider === HIKER && (await hikerAvailable(db, Math.min(candidates.length, HIKER_BATCH) * 2))) {
      await db.sql`
        UPDATE discovery_runs SET stage = 'profiles', profile_run_id = ${HIKER}, profile_dataset_id = '',
          stats = ${JSON.stringify({ ...nextStats, pending: candidates })}::jsonb, updated_at = NOW()
        WHERE id = ${id}
      `;
      return;
    }
    const p = tiktok ? await startTikTokProfiles(candidates) : await startActor(PROFILE_ACTOR, { usernames: candidates });
    await db.sql`
      UPDATE discovery_runs
      SET stage = 'profiles', profile_run_id = ${p.id}, profile_dataset_id = ${p.datasetId},
          stats = ${JSON.stringify(nextStats)}::jsonb, updated_at = NOW()
      WHERE id = ${id}
    `;
    return;
  }

  if (run.stage === "profiles" && String(run.profile_run_id) === HIKER) {
    const meta = await categoryMeta(db, category);
    // 비슷한 계정으로 넓히기: 첫 차례에 기준 계정마다 추천을 받아 DB에 없는 사람을 받을 목록으로.
    const seedList = arrOf(stats.seedList);
    if (seedList.length) {
      if (!(await hikerAvailable(db, seedList.length * 2))) {
        const { seedList: _s, ...rest } = stats;
        await db.sql`UPDATE discovery_runs SET stage = 'failed', error = 'HikerAPI 하루 상한에 걸려 시작하지 못했어요.', stats = ${JSON.stringify(rest)}::jsonb, finished_at = NOW(), updated_at = NOW() WHERE id = ${id}`;
        return;
      }
      const t = newTally();
      const suggested = await hikerSimilar(t, seedList, HIKER_TICK_MS);
      const known = suggested.length
        ? ((await db.sql`SELECT username FROM discovery_profiles WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(suggested)}::jsonb))`) as any[]).map((r) => String(r.username))
        : [];
      const skip = new Set(known);
      const fresh = suggested.filter((u) => !skip.has(u)).slice(0, Math.max(0, Number(stats.maxNew) || 200));
      const { seedList: _s, ...rest } = stats;
      const next = { ...rest, hikerCalls: Number(stats.hikerCalls || 0) + t.calls, suggested: suggested.length, known: known.length, candidates: fresh.length, pending: fresh, ...(t.lastError ? { hikerError: t.lastError } : {}) };
      await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify(next)}::jsonb, updated_at = NOW() - INTERVAL '30 seconds' WHERE id = ${id}`;
      return;
    }
    const pending = arrOf(stats.pending);
    // 오늘 HikerAPI 상한을 넘으면 남은 사람은 Apify 로.
    if (pending.length && !(await hikerAvailable(db, Math.min(pending.length, HIKER_BATCH) * 2))) {
      let p: any = null;
      try {
        if (apifyConfigured()) p = await startActor(PROFILE_ACTOR, { usernames: pending });
      } catch (e) {
        stats.apifyError = String((e as Error)?.message || "").slice(0, 160);
      }
      if (!p) {
        // 오늘 상한에 걸리고 Apify 도 못 쓰면, 받은 데까지로 마무리한다(남은 사람은 다음 수집 때).
        stats.skippedPending = pending.length;
        stats.pending = [];
        await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify(stats)}::jsonb, updated_at = NOW() - INTERVAL '30 seconds' WHERE id = ${id}`;
        return;
      }
      const { pending: _p, ...rest } = stats;
      await db.sql`
        UPDATE discovery_runs SET profile_run_id = ${p.id}, profile_dataset_id = ${p.datasetId},
          stats = ${JSON.stringify({ ...rest, hikerFallback: "daily-limit" })}::jsonb, updated_at = NOW()
        WHERE id = ${id}
      `;
      return;
    }
    if (pending.length) {
      const t = newTally();
      const got = await hikerProfiles(t, pending.slice(0, HIKER_BATCH), HIKER_TICK_MS);
      stats.hikerCalls = Number(stats.hikerCalls || 0) + t.calls;
      const rows = got.items.length ? await saveProfileItems(db, got.items, stats, meta, false, category) : [];
      const doneSet = new Set(got.done);
      stats.pending = pending.filter((u) => !doneSet.has(u));
      stats.hikerPk = { ...(stats.hikerPk || {}), ...got.pks };
      stats.profilesSaved = Number(stats.profilesSaved || 0) + rows.length;
      stats.brandRule = Number(stats.brandRule || 0) + rows.filter((x) => x.brand_rule).length;
      stats.virtualRule = Number(stats.virtualRule || 0) + rows.filter((x) => x.virtual_rule).length;
      stats.eligibleSoFar = [...arrOf(stats.eligibleSoFar), ...rows.filter((x) => x.eligible).map((x) => x.username)];
      if (t.lastError) stats.hikerError = t.lastError;
      // 잔액 부족 등으로 멈추면 남은 사람은 Apify 로 받는다(받은 사람은 그대로 둔다).
      // Apify 도 못 쓰면 받은 데까지로 정리한다(같은 사람을 다시 받아 과금되지 않게, 진행 상황은 먼저 저장).
      if (t.noFunds && stats.pending.length) {
        let p: any = null;
        try {
          if (apifyConfigured()) p = await startActor(PROFILE_ACTOR, { usernames: stats.pending });
        } catch (e) {
          stats.apifyError = String((e as Error)?.message || "").slice(0, 160);
        }
        if (p) {
          const { pending: _p, ...rest } = stats;
          await db.sql`
            UPDATE discovery_runs SET profile_run_id = ${p.id}, profile_dataset_id = ${p.datasetId},
              stats = ${JSON.stringify({ ...rest, hikerFallback: true })}::jsonb, updated_at = NOW()
            WHERE id = ${id}
          `;
          return;
        }
        stats.skippedPending = stats.pending.length;
        stats.pending = [];
      }
      if (stats.pending.length && !t.noFunds) {
        await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify(stats)}::jsonb, updated_at = NOW() - INTERVAL '30 seconds' WHERE id = ${id}`;
        return;
      }
    }
    const { best: _drop, pending: _pd, eligibleSoFar: _e, profilesSaved: _ps, ...rest } = stats;
    const nextStats = { ...rest, profiles: Number(stats.profilesSaved || 0), usernames: arrOf(stats.eligibleSoFar) };
    if (aiConfigured() && nextStats.usernames.length) {
      await db.sql`UPDATE discovery_runs SET stage = 'classify', stats = ${JSON.stringify(nextStats)}::jsonb, updated_at = NOW() WHERE id = ${id}`;
      return;
    }
    return afterClassify(db, id, nextStats);
  }

  if (run.stage === "profiles") {
    const r = await getRun(run.profile_run_id);
    if (!RUN_FINISHED.has(r.status)) return;
    const meta = await categoryMeta(db, category);
    const tiktok = meta.platform === "tiktok";
    // 틱톡은 최근 영상 목록이 오므로 작성자별 프로필 모양으로 묶는다.
    const items = tiktok
      ? tiktokProfiles(await datasetItems(r.datasetId || run.profile_dataset_id, 20000, TIKTOK_FIELDS))
      : await datasetItems(r.datasetId || run.profile_dataset_id);
    // 중간에 멈췄어도(사용 한도 초과 등) 받은 프로필은 저장한다. 하나도 없을 때만 실패로 끝낸다.
    if (!items.length) return fail(db, id, `프로필 수집이 끝나지 못했어요 (${r.status})`);
    if (r.status !== "SUCCEEDED") stats.partialProfiles = r.status;
    const rows = await saveProfileItems(db, items, stats, meta, tiktok, category);

    // HikerAPI 로 일부 받다가 Apify 로 넘어온 경우, 먼저 받은 사람도 합친다.
    const { best: _drop, eligibleSoFar: _e, profilesSaved: _ps, ...rest } = stats;
    const nextStats = {
      ...rest,
      profiles: rows.length + Number(stats.profilesSaved || 0),
      brandRule: rows.filter((x) => x.brand_rule).length + Number(stats.brandRule || 0),
      virtualRule: rows.filter((x) => x.virtual_rule).length + Number(stats.virtualRule || 0),
      usernames: [...new Set([...arrOf(stats.eligibleSoFar), ...rows.filter((x) => x.eligible).map((x) => x.username)])],
    };
    // 순위 대상 후보는 Claude 가 계정 종류 · 카테고리 · 직업을 붙인다. AI 를 쓸 수 없으면 바로 끝낸다.
    if (aiConfigured() && nextStats.usernames.length) {
      await db.sql`UPDATE discovery_runs SET stage = 'classify', stats = ${JSON.stringify(nextStats)}::jsonb, updated_at = NOW() WHERE id = ${id}`;
      return;
    }
    return afterClassify(db, id, nextStats);
  }

  if (run.stage === "classify") {
    const usernames: string[] = Array.isArray(stats.usernames) ? stats.usernames : [];
    const pending = (await db.sql`
      SELECT username, full_name, biography, business_category, recent_captions, recent_images, followers
      FROM discovery_profiles
      WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(usernames)}::jsonb))
        AND (ai_classified_at IS NULL OR ai_version < ${AI_VERSION} OR ai_classified_at < ${run.created_at})
      ORDER BY score DESC
      -- 같은 묶음이 계속 답을 못 받으면(글 · 이모지 때문에 AI 답이 깨지는 경우) 그 묶음을 건너뛰고 다음 사람부터.
      LIMIT ${CLASSIFY_PER_TICK} OFFSET ${Number(stats.classifyOffset || 0)}
    `) as any[];
    if (!pending.length) return afterClassify(db, id, stats);

    // 분야 목록은 기본 분야(뷰티 · 패션 · 리빙)만 넘긴다. 나라는 market 으로 따로 받는다.
    const cats = ((await db.sql`SELECT key, label FROM discovery_categories WHERE base = '' ORDER BY sort`) as any[]).map((c) => ({ key: String(c.key), label: String(c.label) }));
    const batches: any[][] = [];
    for (let i = 0; i < pending.length; i += CLASSIFY_BATCH) batches.push(pending.slice(i, i + CLASSIFY_BATCH));
    // 한 번에 하나씩 보낸다. 동시에 여러 개를 보내면 게이트웨이 연결이 끊기는 경우가 있었다.
    const settled: PromiseSettledResult<Awaited<ReturnType<typeof classifyProfiles>>>[] = [];
    for (const b of batches) {
      try {
        settled.push({ status: "fulfilled", value: await classifyProfiles(b.map((p) => ({ ...p, followers: Number(p.followers || 0), recent_images: typeof p.recent_images === "string" ? JSON.parse(p.recent_images || "[]") : p.recent_images || [] })), cats) });
      } catch (reason) {
        settled.push({ status: "rejected", reason });
      }
    }
    const results = settled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
    const failed = settled.filter((s) => s.status === "rejected").length;
    const rejected = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    const aiError = (rejected ? describeFetchError(rejected.reason) : "") || (results.length ? "" : "AI 답에서 분류 결과를 읽지 못했어요.");
    if (aiError) stats.aiError = String(aiError).slice(0, 200);
    else delete stats.aiError;

    if (results.length) {
      await db.sql`
        UPDATE discovery_profiles p SET
          ai_account_type = x.account_type,
          ai_style = x.style,
          ai_version = ${AI_VERSION},
          ai_categories = x.categories,
          ai_market = x.market,
          ai_jobs = x.jobs,
          ai_tags = x.tags,
          ai_summary = x.summary,
          ai_model = ${DISCOVERY_AI_MODEL},
          ai_classified_at = NOW(),
          eligible = p.eligible AND x.account_type = 'creator' AND x.style <> 'product',
          content_ok = p.content_ok AND x.account_type = 'creator' AND x.style <> 'product'
        FROM jsonb_to_recordset(${JSON.stringify(results.map((r) => ({
          username: r.username, account_type: r.accountType, style: r.contentStyle, categories: r.categories, market: r.market, jobs: r.jobs, tags: r.tags, summary: r.summary,
        })))}::jsonb) AS x(username TEXT, account_type TEXT, style TEXT, categories JSONB, market TEXT, jobs JSONB, tags JSONB, summary TEXT)
        WHERE p.username = x.username
      `;
    }
    // 같은 계정이 계속 답을 못 받으면 분류 없이 넘어간다(해시태그 기준 카테고리로 순위에 남는다).
    // 조금이라도 분류되면 다시 센다. 아무것도 못 한 차례가 6번 이어질 때만 분류 없이 끝낸다.
    const misses = results.length ? 0 : Number(stats.classifyMisses || 0) + 1;
    void failed;
    if (misses >= 6) return afterClassify(db, id, { ...stats, classifyMisses: misses });
    // 답을 못 받은 묶음은 건너뛴다(classifyOffset). 남은 사람은 '분류 남은 사람 다시'(classifyPending)로.
    if (!results.length) stats.classifyOffset = Number(stats.classifyOffset || 0) + pending.length;
    await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify({ ...stats, classifyMisses: misses })}::jsonb, updated_at = NOW() WHERE id = ${id}`;
  }

  if (run.stage === "reels" && String(run.reel_run_id) === HIKER) {
    const pending = arrOf(stats.reelPending);
    if (pending.length && !(await hikerAvailable(db, Math.min(pending.length, HIKER_BATCH)))) {
      let run2: any = null;
      try {
        if (apifyConfigured()) run2 = await startActor(REEL_ACTOR, { username: pending, resultsLimit: Math.max(RECENT_REELS, Number(stats.perUser) || 0), skipPinnedPosts: true });
      } catch (e) {
        stats.apifyError = String((e as Error)?.message || "").slice(0, 160);
      }
      if (!run2) {
        const { reelPending: _rp, hikerPk: _pk, ...rest } = stats;
        return finish(db, id, { ...rest, skippedReels: pending.length });
      }
      const { reelPending: _rp, ...rest } = stats;
      await db.sql`
        UPDATE discovery_runs SET reel_run_id = ${run2.id}, reel_dataset_id = ${run2.datasetId},
          stats = ${JSON.stringify({ ...rest, hikerFallback: "daily-limit" })}::jsonb, updated_at = NOW()
        WHERE id = ${id}
      `;
      return;
    }
    if (pending.length) {
      const t = newTally();
      const pks = stats.hikerPk || {};
      const got = await hikerReels(t, pending.slice(0, HIKER_BATCH).map((u) => ({ username: u, pk: pks[u] ? String(pks[u]) : undefined })), HIKER_TICK_MS);
      stats.hikerCalls = Number(stats.hikerCalls || 0) + t.calls;
      if (t.lastError) stats.hikerError = t.lastError;
      // 최근 릴스 5편만(인스타 순서 = 최신순, 고정 릴스 제외).
      const per = new Map<string, any[]>();
      for (const it of got.items.filter((x) => !x.isPinned)) (per.get(it.ownerUsername) || per.set(it.ownerUsername, []).get(it.ownerUsername)!).push(it);
      const keep = Math.max(RECENT_REELS, Number(stats.perUser) || 0);
      const items = [...per.values()].flatMap((xs) => xs.sort((a, b) => Date.parse(b.timestamp || "") - Date.parse(a.timestamp || "")).slice(0, keep));
      if (items.length) await processReelItems(db, items, stats, 30_000);
      const doneSet = new Set(got.done);
      stats.reelPending = t.noFunds ? [] : pending.filter((u) => !doneSet.has(u));
      if (stats.reelPending.length) {
        await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify(stats)}::jsonb, updated_at = NOW() - INTERVAL '30 seconds' WHERE id = ${id}`;
        return;
      }
    }
    const { reelPending: _rp, hikerPk: _pk, ...rest } = stats;
    return finish(db, id, rest);
  }

  if (run.stage === "reels") {
    const r = await getRun(run.reel_run_id);
    if (!RUN_FINISHED.has(r.status)) return;
    // 중간에 멈췄어도 받은 릴스는 쓴다. 못 받은 사람은 검색으로 걸린 릴스 조회수가 그대로 남는다.
    const items = await datasetItems(r.datasetId || run.reel_dataset_id, 20000, REEL_FIELDS);
    await processReelItems(db, items, stats);
    if (r.status !== "SUCCEEDED") stats.partialReels = r.status;
    const { hikerPk: _pk, ...rest } = stats;
    return finish(db, id, rest);
  }
}

/** 최근 릴스 결과 → 콘텐츠 랭킹 저장 · 사람별 최근 릴스 조회수 · 대표 릴스 갱신. stats 에 집계를 더한다. */
async function processReelItems(db: any, items: any[], stats: any, cacheMs = 120_000) {
  {
    const byUser = recentReelViews(items);
    const bestReel = bestRecentReel(items);
    // 콘텐츠 랭킹: 릴스 한 편씩 남기고 최근 릴스 썸네일을 보관한다(실패해도 순위 갱신은 계속).
    try {
      const contents = contentsFromReelItems(items);
      stats.contents = Number(stats.contents || 0) + Number((await saveContents(db, contents)) || 0);
      // 리스트업 게시물용으로 새로 받은 릴스면 그 사람들의 3편을 먼저 보관 대상으로.
      if (stats.listup) stats.listupWanted = await markListupWanted(db, [...new Set(contents.map((c) => c.username))]);
      // 순위에 들 릴스를 표시하고, 그 썸네일 · 영상부터 보관한다(남은 것은 백그라운드 작업이 이어서).
      stats.mediaWanted = await markWanted(db);
      stats.thumbs = await cacheWantedMedia(db, cacheMs);
    } catch (e) {
      stats.contentError = String((e as Error)?.message || "").slice(0, 160);
    }
    const users = [...byUser.keys()];
    if (users.length) {
      const fol = (await db.sql`
        SELECT username, followers FROM discovery_profiles
        WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(users)}::jsonb))
      `) as any[];
      const followers = new Map(fol.map((x) => [String(x.username), Number(x.followers || 0)]));
      const rows = users
        .map((u) => {
          const views = (byUser.get(u) || []).filter((v) => v > 0);
          const f = followers.get(u) || 0;
          if (!views.length || !f) return null;
          const med = medianOf(views);
          return {
            username: u,
            views,
            median: Math.round(med),
            rate: Math.round((med / f) * 1000) / 1000,
            hit: Math.round((views.filter((v) => v >= f).length / views.length) * 1000) / 1000,
            top: bestReel.get(u) || {},
          };
        })
        .filter(Boolean);
      if (rows.length) {
        await db.sql`
          UPDATE discovery_profiles p SET
            reel_views = x.views,
            avg_views = x.median,
            view_rate = x.rate,
            hit_rate = x.hit,
            reels_collected_at = NOW(),
            -- 대표 릴스: 이번에 받은 최근 릴스(고정 · 60일 지난 것 제외) 중 가장 많이 본 것으로 바꾼다.
            -- 예전에 터진 릴스가 대표로 계속 남지 않게, 조회수가 더 낮아도 최근 것으로 바꾼다.
            top_post = CASE WHEN COALESCE(x.top->>'url', '') <> '' THEN x.top ELSE p.top_post END
          FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(username TEXT, views JSONB, median NUMERIC, rate NUMERIC, hit NUMERIC, top JSONB)
          WHERE p.username = x.username
        `;
      }
      stats.reels = Number(stats.reels || 0) + rows.length;
    }
  }
}

/** 프로필 결과(Apify 모양) → 행으로 바꿔 저장하고 순위 대상 사진을 보관한다. 저장한 행을 돌려준다. */
async function saveProfileItems(db: any, items: any[], stats: any, meta: { market: string; platform: string }, tiktok: boolean, category: string): Promise<any[]> {
  const best = stats.best || {};
  // 멈췄다 다시 시도한 수집은 같은 프로필이 두 번 들어 있을 수 있다. 한 사람당 한 줄만 남긴다.
  const unique = new Map<string, NonNullable<ReturnType<typeof profileToRow>>>();
  for (const it of items) {
    const key = `${tiktok ? TIKTOK_PREFIX : ""}${String(it?.username || "").toLowerCase()}`;
    const row = profileToRow(it, Date.now(), Array.isArray(best[key]?.reelViews) ? best[key].reelViews : [], meta.market);
    if (row) unique.set(row.username, row);
  }
  // 숫자 칸에 빈 값 · 무한대가 섞이면 DB 가 저장 전체를 거부한다. 저장 전에 0 으로 바꾼다(광고 반응은 '없음'을 유지).
  const NUM = ["followers", "follows", "posts_count", "avg_likes", "avg_comments", "avg_views", "engagement_rate", "view_rate", "posts_30d", "score", "ad_count", "avg_comments_adj", "event_count", "med_likes", "med_comments"] as const;
  const rows = [...unique.values()].map((row) => {
    const { reelViews: _views, ...top } = best[row.username] || {};
    const clean: any = { ...row, top_post: top };
    for (const k of NUM) clean[k] = Number.isFinite(Number(clean[k])) ? Number(clean[k]) : 0;
    if (clean.ad_retention !== null && !Number.isFinite(Number(clean.ad_retention))) clean.ad_retention = null;
    if (!clean.tier) clean.tier = "";
    return clean;
  });
  if (rows.length) {
    const saved = await saveProfiles(db, rows, category, meta.market, meta.platform);
    if (saved.skipped) {
      stats.skippedRows = Number(stats.skippedRows || 0) + saved.skipped;
      stats.skipReason = saved.reason;
    }
  }
  // 인스타 사진 주소는 몇 시간 뒤 막히므로, 순위 대상의 프로필 사진은 지금 받아 둔다.
  try {
    await cacheAvatars(rows.filter((x) => x.eligible).map((x) => ({ username: x.username, url: x.profile_pic_url })));
  } catch {
    // 사진은 없어도 순위에는 지장이 없다.
  }
  return rows;
}

/**
 * 프로필 저장. 한 번에 저장하다 실패하면(값 하나가 DB 조건에 안 맞는 경우) 25명씩, 그래도 실패하면
 * 한 명씩 저장하고 안 되는 사람만 건너뛴다. 한 명 때문에 수집 전체가 멈추지 않게 하려는 것이다.
 */
async function saveProfiles(db: any, rows: any[], category: string, market = "kr", platform = "instagram"): Promise<{ skipped: number; reason: string }> {
  const cat = JSON.stringify([category]);
  const write = async (part: any[]) => {
    const payload = JSON.stringify(part);
        await db.sql`
          INSERT INTO discovery_profiles (
            username, full_name, biography, profile_pic_url, business_category, is_business, is_private, is_verified,
            is_korean, followers, follows, posts_count, avg_likes, avg_comments, avg_views, engagement_rate, view_rate,
            posts_30d, last_post_at, tier, eligible, content_ok, score, categories, top_post, recent_captions, recent_images, ad_count, ad_retention, avg_comments_adj, event_count, collected_at,
            market, platform, med_likes, med_comments
          )
          SELECT
            username, full_name, biography, profile_pic_url, business_category, is_business, is_private, is_verified,
            is_korean, COALESCE(followers, 0), COALESCE(follows, 0), COALESCE(posts_count, 0), COALESCE(avg_likes, 0), COALESCE(avg_comments, 0),
            COALESCE(avg_views, 0), COALESCE(engagement_rate, 0), COALESCE(view_rate, 0),
            COALESCE(posts_30d, 0), last_post_at, COALESCE(tier, ''), COALESCE(eligible, false), COALESCE(content_ok, false), COALESCE(score, 0), ${cat}::jsonb, top_post, recent_captions, recent_images, ad_count, ad_retention, avg_comments_adj, event_count, NOW(),
            ${market}, ${platform}, med_likes, med_comments
          FROM jsonb_to_recordset(${payload}::jsonb) AS x(
            username TEXT, full_name TEXT, biography TEXT, profile_pic_url TEXT, business_category TEXT,
            is_business BOOLEAN, is_private BOOLEAN, is_verified BOOLEAN, is_korean BOOLEAN,
            followers INT, follows INT, posts_count INT, avg_likes NUMERIC, avg_comments NUMERIC, avg_views NUMERIC,
            engagement_rate NUMERIC, view_rate NUMERIC, posts_30d INT, last_post_at TIMESTAMPTZ, tier TEXT,
            eligible BOOLEAN, content_ok BOOLEAN, score NUMERIC, top_post JSONB, recent_captions TEXT, recent_images JSONB, ad_count INT, ad_retention NUMERIC, avg_comments_adj NUMERIC, event_count INT, med_likes NUMERIC, med_comments NUMERIC
          )
          ON CONFLICT (username) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            biography = EXCLUDED.biography,
            profile_pic_url = EXCLUDED.profile_pic_url,
            business_category = EXCLUDED.business_category,
            is_business = EXCLUDED.is_business,
            is_private = EXCLUDED.is_private,
            is_verified = EXCLUDED.is_verified,
            is_korean = EXCLUDED.is_korean,
            followers = EXCLUDED.followers,
            follows = EXCLUDED.follows,
            posts_count = EXCLUDED.posts_count,
            avg_likes = EXCLUDED.avg_likes,
            avg_comments = EXCLUDED.avg_comments,
            -- 프로필 수집 결과에는 조회수가 없다. 최근 릴스로 받아 둔 조회수가 있으면 지우지 않고, 새 팔로워로 비율만 다시 계산한다.
            avg_views = CASE WHEN discovery_profiles.reels_collected_at IS NOT NULL AND discovery_profiles.avg_views > 0 THEN discovery_profiles.avg_views
                             WHEN EXCLUDED.avg_views > 0 THEN EXCLUDED.avg_views ELSE discovery_profiles.avg_views END,
            engagement_rate = EXCLUDED.engagement_rate,
            view_rate = COALESCE(ROUND((CASE WHEN discovery_profiles.reels_collected_at IS NOT NULL AND discovery_profiles.avg_views > 0 THEN discovery_profiles.avg_views
                                    WHEN EXCLUDED.avg_views > 0 THEN EXCLUDED.avg_views ELSE discovery_profiles.avg_views END)
                              / NULLIF(EXCLUDED.followers, 0), 3), 0),
            posts_30d = EXCLUDED.posts_30d,
            last_post_at = EXCLUDED.last_post_at,
            tier = EXCLUDED.tier,
            eligible = EXCLUDED.eligible AND discovery_profiles.ai_account_type IN ('', 'creator') AND discovery_profiles.ai_style <> 'product',
            content_ok = (EXCLUDED.content_ok OR EXCLUDED.eligible) AND discovery_profiles.ai_account_type IN ('', 'creator') AND discovery_profiles.ai_style <> 'product',
            recent_captions = EXCLUDED.recent_captions,
            recent_images = EXCLUDED.recent_images,
            ad_count = EXCLUDED.ad_count,
            ad_retention = EXCLUDED.ad_retention,
            avg_comments_adj = EXCLUDED.avg_comments_adj,
            event_count = EXCLUDED.event_count,
            med_likes = EXCLUDED.med_likes,
            med_comments = EXCLUDED.med_comments,
            score = EXCLUDED.score,
            categories = CASE WHEN discovery_profiles.categories @> EXCLUDED.categories
              THEN discovery_profiles.categories ELSE discovery_profiles.categories || EXCLUDED.categories END,
            top_post = CASE WHEN COALESCE(EXCLUDED.top_post->>'url', '') <> '' THEN EXCLUDED.top_post ELSE discovery_profiles.top_post END,
            collected_at = NOW()
        `;
        await db.sql`
          INSERT INTO discovery_profile_snapshots (username, followers, avg_views, engagement_rate, score)
          SELECT username, followers, avg_views, engagement_rate, score
          FROM jsonb_to_recordset(${payload}::jsonb) AS x(username TEXT, followers INT, avg_views NUMERIC, engagement_rate NUMERIC, score NUMERIC)
        `;
  };
  try {
    await write(rows);
    return { skipped: 0, reason: "" };
  } catch {
    // 아래에서 나눠 저장한다.
  }
  let skipped = 0;
  let reason = "";
  for (let i = 0; i < rows.length; i += 25) {
    const part = rows.slice(i, i + 25);
    try {
      await write(part);
      continue;
    } catch {
      // 한 명씩.
    }
    for (const row of part) {
      try {
        await write([row]);
      } catch (e) {
        skipped += 1;
        if (!reason) {
          const c = (e as any)?.cause || {};
          reason = String(c.column ? `${c.column}: ${c.message || ""}` : c.message || (e as Error)?.message || "").slice(0, 160);
          console.error("[discovery] skip row", reason);
        }
      }
    }
  }
  return { skipped, reason };
}

/**
 * 분류가 끝난 뒤: 순위에 오를 계정(본인이 나오는 인플루언서)만 최근 릴스 5개를 받는다. 최근 6일 안에 이미
 * 받았거나 요청한 사람은 건너뛴다(매주 갱신 때는 다시 받는다). 받을 사람이 없거나 수집 업체를 쓸 수 없으면 바로 끝낸다.
 */
async function afterClassify(db: any, id: number, stats: any) {
  const usernames: string[] = Array.isArray(stats.usernames) ? stats.usernames : [];
  if (!usernames.length || !apifyConfigured()) return finish(db, id, stats);
  // 틱톡은 프로필 수집 때 최근 영상 조회수를 이미 받았다. 인스타 릴스 단계는 건너뛴다.
  const tiktokUsers = usernames.filter((u) => u.startsWith(TIKTOK_PREFIX));
  if (tiktokUsers.length === usernames.length) return finish(db, id, stats);
  const targets = (await db.sql`
    UPDATE discovery_profiles SET reels_requested_at = NOW()
    WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(usernames.filter((u) => !u.startsWith(TIKTOK_PREFIX)))}::jsonb))
      AND eligible AND NOT excluded
      AND (reels_requested_at IS NULL OR reels_requested_at < NOW() - INTERVAL '6 days'
           -- 요청했는데 아무것도 못 받은 사람은 30분 뒤 다시 요청할 수 있다.
           OR (reels_collected_at IS NULL AND reels_requested_at < NOW() - INTERVAL '30 minutes'))
    RETURNING username
  `) as any[];
  const list = targets.map((t) => String(t.username));
  if (!list.length) return finish(db, id, stats);
  // HikerAPI 수집이면 최근 릴스도 HikerAPI 로(차례마다 나눠서).
  if (stats.provider === HIKER && (await hikerAvailable(db, Math.min(list.length, HIKER_BATCH)))) {
    await db.sql`
      UPDATE discovery_runs SET stage = 'reels', reel_run_id = ${HIKER}, reel_dataset_id = '',
        stats = ${JSON.stringify({ ...stats, reelTargets: list.length, reelPending: list })}::jsonb, updated_at = NOW()
      WHERE id = ${id}
    `;
    return;
  }
  try {
    const run = await startActor(REEL_ACTOR, { username: list, resultsLimit: RECENT_REELS, skipPinnedPosts: true });
    await db.sql`
      UPDATE discovery_runs SET stage = 'reels', reel_run_id = ${run.id}, reel_dataset_id = ${run.datasetId},
        stats = ${JSON.stringify({ ...stats, reelTargets: list.length })}::jsonb, updated_at = NOW()
      WHERE id = ${id}
    `;
  } catch (e) {
    // 릴스를 못 받아도 순위는 낼 수 있다(검색 릴스 조회수로). 요청 표시를 되돌리고 끝낸다.
    await db.sql`UPDATE discovery_profiles SET reels_requested_at = NULL WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(list)}::jsonb))`;
    return finish(db, id, { ...stats, reelError: String((e as Error)?.message || "").slice(0, 160) });
  }
}


const CLASSIFY_BATCH = 10;
const CLASSIFY_PER_TICK = 20;
// 한 차례에 묶음 2개(약 1분)를 넘지 않게 해 3분 잠금 안에서 끝낸다.

/** 결과를 집계해 끝낸다. 순위 대상 수는 AI 가 인플루언서가 아니라고 본 계정을 뺀 값이다. */
async function finish(db: any, id: number, stats: any) {
  const usernames: string[] = Array.isArray(stats.usernames) ? stats.usernames : [];
  const rows = (await db.sql`
    SELECT tier, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE ai_classified_at IS NOT NULL)::int AS classified
    FROM discovery_profiles
    WHERE eligible AND NOT excluded AND username IN (SELECT jsonb_array_elements_text(${JSON.stringify(usernames)}::jsonb))
    GROUP BY tier
  `) as any[];
  const byTier: Record<string, number> = {};
  let eligible = 0;
  let classified = 0;
  for (const r of rows) {
    byTier[r.tier] = Number(r.n);
    eligible += Number(r.n);
    classified += Number(r.classified);
  }
  const extra = (await db.sql`
    SELECT COUNT(*) FILTER (WHERE ai_style = 'product')::int AS product_only,
           COUNT(*) FILTER (WHERE ai_account_type = 'virtual')::int AS virtual_ai
    FROM discovery_profiles
    WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(usernames)}::jsonb))
  `) as any[];
  // 작업용 칸(남은 목록 · HikerAPI 사용자 번호)은 끝난 기록에 남기지 않는다.
  const { usernames: _u, hikerPk: _pk, pending: _p, reelPending: _rp, eligibleSoFar: _e, ...rest } = stats;
  const done = { ...rest, eligible, byTier, classified, productOnly: Number(extra[0]?.product_only || 0), virtual: Number(extra[0]?.virtual_ai || 0) + Number(rest.virtualRule || 0), nonCreators: Math.max(0, usernames.length - eligible) };
  await db.sql`
    UPDATE discovery_runs SET stage = 'done', stats = ${JSON.stringify(done)}::jsonb, finished_at = NOW(), updated_at = NOW()
    WHERE id = ${id}
  `;
  await publishAfterRun(db);
}

/**
 * 수집이 끝나면 순위를 바로 다시 확정한다(새로 찾은 좋은 인플루언서 · 새 조회수가 랭킹에 바로 보이게).
 * 여러 수집이 비슷하게 끝날 때 몇 번씩 돌지 않도록 10분에 한 번까지만.
 */
async function publishAfterRun(db: any) {
  // 수집이 끝나 새로 분류된 국내 후보가 있으면 무드 점수도 이어서 매긴다(이미 도는 무드 실행이 없을 때만).
  try {
    const moodActive = (await db.sql`SELECT 1 FROM discovery_runs WHERE stage = 'mood' LIMIT 1`) as any[];
    if (!moodActive.length) {
      const pending = await moodCandidates(db, false);
      if (pending.length) await startMoodRuns(db, pending, pending.length > 1500 ? 2 : 1, "auto");
    }
  } catch (e) {
    console.error("[discovery] auto mood failed", String((e as Error)?.message || "").slice(0, 120));
  }
  // 월요일 00~09시(KST)는 주간 수집 중이라 바로 확정하지 않는다(09:00 에 한 번에 확정).
  const kst = new Date(Date.now() + 9 * 3_600_000);
  if (kst.getUTCDay() === 1 && kst.getUTCHours() < 9) return;
  try {
    const claimed = (await db.sql`
      INSERT INTO discovery_settings (key, value) VALUES ('last_auto_publish', to_jsonb(NOW()))
      ON CONFLICT (key) DO UPDATE SET value = to_jsonb(NOW()), updated_at = NOW()
      WHERE (discovery_settings.value #>> '{}')::timestamptz < NOW() - INTERVAL '10 minutes'
      RETURNING key
    `) as any[];
    if (!claimed.length) return;
    // 순환 참조를 피하려고 여기서 불러온다(주간 확정 모듈이 이 모듈을 쓴다).
    const { publishWeekly } = await import("./discovery-weekly.mts");
    await publishWeekly(db);
  } catch (e) {
    console.error("[discovery] auto publish failed", String((e as Error)?.message || "").slice(0, 120));
  }
}

/** 진행 중인 실행을 한 단계씩 넘긴다. 다른 곳에서 방금 손댄 실행은 건너뛴다. */
/**
 * Apify 월 한도에 걸린 실행을 HikerAPI 로 돌린다. HikerAPI 하루 상한이 남아 있어야 넘기고,
 * 남지 않았거나 틱톡이면 1시간 쉬게 잠가 둔다(그동안 다시 집지 않는다).
 */
async function switchToHiker(db: any, run: any) {
  const id = Number(run.id);
  const stats = parse(run.stats);
  const meta = await categoryMeta(db, String(run.category_key)).catch(() => ({ platform: "instagram" } as any));
  const tiktok = meta?.platform === "tiktok";
  // 브랜드 · 태그된 게시물 수집은 HikerAPI 에 같은 기능이 없어서 넘기지 않는다.
  const special = Array.isArray(stats.brands) || !!stats.mentionsOf;
  const canHiker = !tiktok && !(run.stage === "hashtags" && special) && (await hikerAvailable(db, 40));
  if (!canHiker) {
    await db.sql`
      UPDATE discovery_runs SET locked_until = NOW() + INTERVAL '1 hour',
        error = ${tiktok ? "Apify 월 한도에 걸려 쉬는 중 (틱톡은 Apify 로만 수집해요)"
          : special && run.stage === "hashtags" ? "Apify 월 한도에 걸려 쉬는 중 (브랜드 · 태그 수집은 Apify 로만 해요)"
          : "Apify 월 한도에 걸렸고 오늘 HikerAPI 상한도 다 써서 쉬는 중"}
      WHERE id = ${id}
    `;
    return;
  }
  const next = { ...stats, provider: HIKER, hikerCalls: Number(stats.hikerCalls || 0), apifyLimit: true };
  if (run.stage === "hashtags") {
    const hashtags = arrOf(run.hashtags);
    const keywords = arrOf(run.keywords);
    await db.sql`
      UPDATE discovery_runs SET
        hashtag_run_id = ${hashtags.length ? HIKER : ""}, hashtag_dataset_id = '',
        keyword_run_id = ${keywords.length ? HIKER : ""}, keyword_dataset_id = '',
        stats = ${JSON.stringify(next)}::jsonb, locked_until = NULL,
        error = 'Apify 월 한도에 걸려 HikerAPI 로 이어서 수집해요', updated_at = NOW()
      WHERE id = ${id}
    `;
    return;
  }
  await db.sql`
    UPDATE discovery_runs SET stats = ${JSON.stringify(next)}::jsonb, locked_until = NULL,
      error = 'Apify 월 한도에 걸려 HikerAPI 로 이어서 수집해요', updated_at = NOW()
    WHERE id = ${id}
  `;
}

export async function advanceDiscoveryRuns(db: any) {
  // 처리하는 동안 6분간 잠근다(사진 보관까지). 처리가 끝나면 바로 푼다.
  const claimed = (await db.sql`
    UPDATE discovery_runs SET updated_at = NOW(), locked_until = NOW() + INTERVAL '6 minutes'
    WHERE stage IN ('hashtags', 'profiles', 'classify', 'reels', 'mood')
      AND updated_at < NOW() - INTERVAL '20 seconds'
      AND (locked_until IS NULL OR locked_until < NOW())
    RETURNING *
  `) as any[];
  // 실행마다 따로 잠겨 있으니 동시에 넘긴다(AI 분류처럼 오래 걸리는 실행이 다른 수집을 붙잡지 않게).
  await Promise.allSettled(claimed.map(async (run) => {
    try {
      await advanceOne(db, run);
      await db.sql`UPDATE discovery_runs SET locked_until = NULL, error = '' WHERE id = ${Number(run.id)} AND stage <> 'failed'`;
    } catch (err) {
      // DB 오류는 "Failed query: (쿼리 전문)" 으로 감싸여 와서 원인이 잘린다. 원인 문장을 먼저 쓴다.
      const cause = (err as any)?.cause?.message || (err as any)?.cause?.detail || "";
      const message = String(cause || (err as Error)?.message || "수집 중 오류가 났어요.").replace(/^Failed query:[\s\S]*$/, "DB 저장 오류").slice(0, 300);
      // 원인을 화면에서 볼 수 있게 남기고(실패로 끝내지는 않는다) 잠금을 푼다. 업체 응답 원문은 남기지 않는다.
      console.error("[discovery] advance failed", Number(run.id), run.stage, message);
      // Apify 월 한도에 걸리면 20초마다 같은 실패를 되풀이하지 않는다.
      // 인스타그램 실행은 HikerAPI 로 넘기고(다음 차례부터), 틱톡처럼 넘길 곳이 없으면 1시간 쉬었다 본다.
      if (/Apify 월 사용 한도/.test(message)) {
        try {
          await switchToHiker(db, run);
        } catch (e2) {
          console.error("[discovery] hiker switch failed", Number(run.id), String((e2 as Error)?.message || "").slice(0, 120));
        }
        return;
      }
      try {
        await db.sql`UPDATE discovery_runs SET locked_until = NULL, error = ${`다시 시도 중: ${message}`} WHERE id = ${Number(run.id)}`;
      } catch {
        // 다음 차례에 잠금 시간이 지나면 다시 집는다.
      }
      // 업체가 잠시 응답하지 않는 경우가 있다. 실패로 끝내지 않고 다음 차례에 다시 본다.
      // 단, 6시간이 넘도록 끝나지 않으면 실패로 정리한다.
      const age = Date.now() - Date.parse(String(run.created_at));
      if (age > 6 * 3_600_000) await fail(db, Number(run.id), (err as Error)?.message || "수집 중 오류가 났어요.");
    }
  }));
  return claimed.length;
}

/**
 * 실패했거나 끝난 실행을 다시 계산한다. 업체에 남아 있는 릴스 · 프로필 결과를 다시 읽을 뿐, 프로필을 받아 둔
 * 실행은 새로 수집하지 않는다(프로필 수집 전에 멈춘 실행만 프로필 수집을 새로 시작한다).
 */
export async function retryDiscoveryRun(db: any, id: number) {
  const rows = (await db.sql`
    UPDATE discovery_runs SET
      -- 받아 둔 릴스부터 다시 읽어야 조회수 · 대표 릴스가 함께 계산된다. 프로필은 새로 받지 않는다.
      stage = CASE WHEN hashtag_run_id = '' AND keyword_run_id = '' AND profile_run_id <> '' THEN 'profiles' ELSE 'hashtags' END,
      stats = stats - 'classifyMisses' - 'aiError',
      error = '', finished_at = NULL, locked_until = NULL, updated_at = NOW() - INTERVAL '1 minute'
    WHERE id = ${id} AND (stage = 'failed' OR (stage = 'done' AND profile_run_id <> '')) AND (profile_run_id <> '' OR hashtag_run_id <> '' OR keyword_run_id <> '')
    RETURNING id
  `) as any[];
  return Boolean(rows[0]);
}

/**
 * 비슷한 계정으로 넓히기(HikerAPI): 기준 계정(순위 상위)마다 인스타가 추천하는 비슷한 계정을 받아,
 * 아직 DB에 없는 사람만 프로필 → AI 분류 → 최근 릴스 순서로 수집한다(해시태그를 안 쓰는 사람까지 잡힌다).
 */
export async function startExpandRun(db: any, categoryKey: string, seeds: string[], maxNew: number, createdBy: string) {
  // 추천 받기는 오래 걸려서(기준 계정당 2회) 백그라운드 작업의 첫 차례에서 한다.
  const rows = (await db.sql`
    INSERT INTO discovery_runs (category_key, stage, profile_run_id, profile_dataset_id, created_by, kind, stats)
    VALUES (${categoryKey}, 'profiles', ${HIKER}, '', ${createdBy}, 'expand',
      ${JSON.stringify({ provider: HIKER, hikerCalls: 0, seeds: seeds.length, seedList: seeds, maxNew, pending: [] })}::jsonb)
    RETURNING *
  `) as any[];
  return rows[0];
}

/** 분류가 안 된 순위 후보(최근 hours 시간 안에 받은 사람)만 AI 분류를 다시 돌린다(수집 없음). */
export async function startClassifyRun(db: any, categoryKey: string, hours: number, createdBy: string) {
  const rows = (await db.sql`
    SELECT username FROM discovery_profiles
    WHERE eligible AND NOT excluded AND ai_classified_at IS NULL AND platform = 'instagram'
      AND collected_at > NOW() - make_interval(hours => ${hours})
    ORDER BY score DESC LIMIT 1000
  `) as any[];
  const usernames = rows.map((r) => String(r.username));
  if (!usernames.length) return null;
  const ins = (await db.sql`
    INSERT INTO discovery_runs (category_key, stage, created_by, kind, stats)
    VALUES (${categoryKey}, 'classify', ${createdBy}, 'classify', ${JSON.stringify({ usernames, candidates: usernames.length, classifyOnly: true })}::jsonb)
    RETURNING *
  `) as any[];
  return ins[0];
}

/**
 * 순위 대상 다시 받기(새 수집 없이): 프로필(최신 사진 주소 · 숫자) → AI 재확인(최신 사진으로) → 최근 릴스.
 * 사진이 비어 있거나 릴스 · 대표 릴스가 빈 계정을 채우고, AI 계정을 다시 거른다.
 */
export async function startFillRun(db: any, categoryKey: string, usernames: string[], createdBy: string) {
  if (!usernames.length) return null;
  const meta = await categoryMeta(db, categoryKey);
  const ig = usernames.filter((u) => !u.startsWith(TIKTOK_PREFIX));
  if (meta.platform !== "tiktok" && ig.length && (await hikerAvailable(db, Math.min(ig.length, HIKER_BATCH) * 2))) {
    const rows = (await db.sql`
      INSERT INTO discovery_runs (category_key, stage, profile_run_id, profile_dataset_id, created_by, kind, stats)
      VALUES (${categoryKey}, 'profiles', ${HIKER}, '', ${createdBy}, 'fill',
        ${JSON.stringify({ candidates: ig.length, fill: true, provider: HIKER, hikerCalls: 0, pending: ig })}::jsonb)
      RETURNING *
    `) as any[];
    return rows[0];
  }
  const run = meta.platform === "tiktok"
    ? await startTikTokProfiles(usernames.filter((u) => u.startsWith(TIKTOK_PREFIX)))
    : await startActor(PROFILE_ACTOR, { usernames: usernames.filter((u) => !u.startsWith(TIKTOK_PREFIX)) });
  const rows = (await db.sql`
    INSERT INTO discovery_runs (category_key, stage, profile_run_id, profile_dataset_id, created_by, kind, stats)
    VALUES (${categoryKey}, 'profiles', ${run.id}, ${run.datasetId}, ${createdBy}, 'fill',
      ${JSON.stringify({ candidates: usernames.length, fill: true })}::jsonb)
    RETURNING *
  `) as any[];
  return rows[0];
}

/**
 * 조회수 복구: 받아 둔 최근 릴스(reel_views)에서 조회수 중앙값 · 비율 · 터진 비율을 다시 계산한다.
 * 그래도 조회수가 없는 순위 대상은 다음 수집 때 최근 릴스를 다시 받도록 요청 표시를 지운다.
 */
export async function repairReelViews(db: any) {
  const fixed = (await db.sql`
    UPDATE discovery_profiles p SET
      avg_views = x.med,
      view_rate = COALESCE(ROUND(x.med / NULLIF(p.followers, 0), 3), 0),
      hit_rate = ROUND(x.hits::numeric / NULLIF(x.n, 0), 3)
    FROM (
      SELECT username,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY v))::numeric AS med,
        COUNT(*) AS n,
        COUNT(*) FILTER (WHERE v >= followers) AS hits
      FROM (
        SELECT username, followers, (jsonb_array_elements_text(reel_views))::numeric AS v
        FROM discovery_profiles
        WHERE reels_collected_at IS NOT NULL AND jsonb_array_length(reel_views) > 0
      ) t
      WHERE v > 0
      GROUP BY username
    ) x
    WHERE p.username = x.username
    RETURNING p.username
  `) as any[];
  const reset = (await db.sql`
    UPDATE discovery_profiles SET reels_requested_at = NULL
    WHERE eligible AND NOT excluded AND avg_views = 0
    RETURNING username
  `) as any[];
  return { fixed: fixed.length, needReels: reset.length };
}


const MOOD_BATCH = 6;

/** 무드 점수 대상: 국내 뷰티 · 패션 · 리빙 순위 후보(AI 분류됨). force 가 아니면 아직 안 본 계정만. */
export async function moodCandidates(db: any, force: boolean): Promise<string[]> {
  const rows = (await db.sql`
    SELECT username FROM discovery_profiles
    WHERE eligible AND NOT excluded AND platform = 'instagram'
      AND ai_classified_at IS NOT NULL
      AND COALESCE(NULLIF(ai_market, ''), market) = 'kr'
      AND tier IN ('nano', 'micro', 'macro', 'mega')
      AND (ai_categories @> '["beauty"]'::jsonb OR ai_categories @> '["fashion"]'::jsonb OR ai_categories @> '["living"]'::jsonb)
      AND (${force} OR ai_mood_at IS NULL)
    ORDER BY score DESC
  `) as any[];
  return rows.map((r) => String(r.username));
}
const MOOD_BATCHES_PER_TICK = 3;

/** 무드 점수 매기기(수집 없음): 계정 목록을 나눠 실행 여러 개로 동시에 돌린다. */
export async function startMoodRuns(db: any, usernames: string[], parts: number, createdBy: string) {
  const runs: any[] = [];
  const n = Math.max(1, Math.min(parts, 6));
  const size = Math.ceil(usernames.length / n);
  for (let i = 0; i < usernames.length; i += size) {
    const list = usernames.slice(i, i + size);
    const rows = (await db.sql`
      INSERT INTO discovery_runs (category_key, stage, created_by, kind, stats)
      VALUES ('beauty', 'mood', ${createdBy}, 'mood', ${JSON.stringify({ moodList: list, moodDone: 0, moodScored: 0, candidates: list.length })}::jsonb)
      RETURNING *
    `) as any[];
    runs.push(rows[0]);
  }
  return runs;
}

async function advanceMood(db: any, id: number, stats: any) {
  const list: string[] = Array.isArray(stats.moodList) ? stats.moodList : [];
  const offset = Number(stats.moodDone || 0);
  if (offset >= list.length) {
    // 끝나면 아직 무드가 없는 후보(새로 분류된 계정 · 멈춘 실행 몫 · 실패한 묶음)를 이어서 맡는다.
    // 여러 실행이 동시에 끝나도 겹치지 않게, 진행 중인 무드 실행 중 번호가 가장 작은 실행만 이어 맡는다.
    const refills = Number(stats.moodRefills || 0);
    const active = (await db.sql`SELECT id, stats FROM discovery_runs WHERE stage = 'mood' AND id <> ${id}`) as any[];
    const lowest = active.every((r) => Number(r.id) > id);
    if (refills < 8 && lowest) {
      const busy = new Set<string>();
      for (const r of active) {
        const st = typeof r.stats === "string" ? JSON.parse(r.stats || "{}") : r.stats || {};
        const l: string[] = Array.isArray(st.moodList) ? st.moodList : [];
        for (const u of l.slice(Number(st.moodDone || 0))) busy.add(u);
      }
      const next = (await moodCandidates(db, false)).filter((u) => !busy.has(u));
      if (next.length) {
        await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify({ ...stats, moodList: next, moodDone: 0, moodRefills: refills + 1, candidates: Number(stats.candidates || 0) + next.length })}::jsonb, updated_at = NOW() WHERE id = ${id}`;
        return;
      }
    }
    const { moodList: _l, ...rest } = stats;
    await db.sql`UPDATE discovery_runs SET stage = 'done', stats = ${JSON.stringify(rest)}::jsonb, finished_at = NOW(), updated_at = NOW() WHERE id = ${id}`;
    await publishAfterRun(db);
    return;
  }
  const slice = list.slice(offset, offset + MOOD_BATCH * MOOD_BATCHES_PER_TICK);
  const thumbs = (await db.sql`
    SELECT username, code, thumb_cached, thumb_url FROM (
      SELECT username, code, thumb_cached, thumb_url, ROW_NUMBER() OVER (PARTITION BY username ORDER BY posted_at DESC NULLS LAST) AS rn
      FROM discovery_contents
      WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(slice)}::jsonb))
        AND posted_at > NOW() - INTERVAL '90 days'
    ) t WHERE rn <= 4
  `) as any[];
  const profiles = (await db.sql`
    SELECT username, ai_summary, recent_captions, recent_images FROM discovery_profiles
    WHERE username IN (SELECT jsonb_array_elements_text(${JSON.stringify(slice)}::jsonb))
  `) as any[];
  // 블롭에 보관한 썸네일 사본을 읽어 base64 로(사이트 주소는 AI 가 받지 못한다).
  // 사본이 없으면 저장된 인스타 주소로 한 번 받아 보고(아직 막히지 않았으면) 사본도 남긴다.
  const store = getStore(THUMB_STORE);
  const imgs = new Map<string, { mediaType: string; data: string }[]>();
  const okType = (t: string) => (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(t) ? t : "image/jpeg");
  void okType;
  const add = (u: string, buf: ArrayBuffer, type: string) => {
    const img = shrinkImage(buf, type);
    if (img) imgs.set(u, [...(imgs.get(u) || []), img]);
  };
  await Promise.all(thumbs.map(async (t) => {
    const code = String(t.code);
    const got = t.thumb_cached ? await store.getWithMetadata(code, { type: "arrayBuffer" }).catch(() => null) : null;
    if (got?.data) return add(String(t.username), got.data as ArrayBuffer, String(got.metadata?.type || "image/jpeg"));
    if (!t.thumb_url) return;
    const fresh = await fetchAvatar(String(t.thumb_url));
    if ("error" in fresh) return;
    add(String(t.username), fresh.buf, fresh.type);
    try {
      await store.set(code, fresh.buf, { metadata: { type: fresh.type } });
      await db.sql`UPDATE discovery_contents SET thumb_cached = true WHERE code = ${code}`;
    } catch {
      // 사본 저장만 실패: 점수는 그대로 매긴다.
    }
  }));
  // 릴스 사진이 모자라면 프로필의 최근 게시물 사진으로 채운다.
  await Promise.all(profiles.map(async (p) => {
    const u = String(p.username);
    if ((imgs.get(u) || []).length >= 2) return;
    const list: string[] = typeof p.recent_images === "string" ? JSON.parse(p.recent_images || "[]") : p.recent_images || [];
    for (const src of list.slice(0, 4)) {
      if ((imgs.get(u) || []).length >= 4) break;
      const got = await fetchAvatar(String(src));
      if (!("error" in got)) add(u, got.buf, got.type);
    }
  }));
  // 썸네일이 2장 미만인 계정은 볼 수 없으니 건너뛴다(점수 비어 있음 = 중간값).
  const items = profiles
    .map((p) => ({ username: String(p.username), summary: String(p.ai_summary || ""), captions: String(p.recent_captions || ""), images: imgs.get(String(p.username)) || [] }))
    .filter((x) => x.images.length >= 2);
  // 사진이 모자라 못 본 계정은 본 것으로 표시해(점수는 비워 둠 = 중간값) 이어 맡기에서 다시 고르지 않는다.
  const unseen = profiles.map((p) => String(p.username)).filter((u) => !items.some((x) => x.username === u));
  if (unseen.length) await db.sql`UPDATE discovery_profiles SET ai_mood_at = NOW() WHERE username = ANY(${unseen}) AND ai_mood_at IS NULL`;
  let scored = 0;
  let aiError = "";
  for (let i = 0; i < items.length; i += MOOD_BATCH) {
    try {
      const res = await scoreMood(items.slice(i, i + MOOD_BATCH));
      if (res.length) {
        await db.sql`
          UPDATE discovery_profiles p SET ai_mood = x.mood, ai_mood_note = x.note, ai_senior = x.senior, ai_male = x.male, ai_mood_at = NOW()
          FROM jsonb_to_recordset(${JSON.stringify(res)}::jsonb) AS x(username TEXT, mood INT, senior BOOLEAN, male BOOLEAN, note TEXT)
          WHERE p.username = x.username
        `;
        scored += res.length;
      }
    } catch (e) {
      aiError = describeFetchError(e);
    }
  }
  const next = { ...stats, moodDone: offset + slice.length, moodScored: Number(stats.moodScored || 0) + scored, moodSkipped: Number(stats.moodSkipped || 0) + (slice.length - items.length) };
  if (aiError) next.aiError = aiError.slice(0, 200);
  else delete next.aiError;
  // AI 가 통째로 실패한 차례는 같은 자리를 다음 차례에 다시 본다(연속 5번이면 넘긴다).
  if (!scored && items.length && aiError) {
    const misses = Number(stats.moodMisses || 0) + 1;
    if (misses < 5) {
      await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify({ ...stats, moodMisses: misses, aiError: aiError.slice(0, 200) })}::jsonb, updated_at = NOW() WHERE id = ${id}`;
      return;
    }
  }
  next.moodMisses = 0;
  await db.sql`UPDATE discovery_runs SET stats = ${JSON.stringify(next)}::jsonb, updated_at = NOW() WHERE id = ${id}`;
}
