import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { requireOperator } from "./_shared/manager-auth.mts";
import { HikerError, extract, hikerConfigured, hikerGet, nextCursor, type HikerMedia, type HikerUser } from "./_shared/hikerapi.mts";
import { hikerProfiles, hikerReels, hikerSearchItems, newTally } from "./_shared/hiker-collect.mts";
import { ownersFromHashtagItems, profileToRow, recentReelViews } from "./_shared/influencer-discovery.mts";

/**
 * 운영자 전용: HikerAPI 를 몇 번만 불러서 무엇을 얼마나 주는지 확인한다(Apify 와 비교용).
 *
 *   GET ?action=hashtag&q=육아템   해시태그 게시물(릴스 포함) 1페이지(1회 과금)
 *   GET ?action=keyword&q=약사      키워드로 계정 검색 1페이지(1회)
 *   GET ?action=similar&q=username  그 계정 프로필 + 비슷한 계정 추천(2회)
 *   GET ?action=profile&q=username  프로필 + 릴스 1페이지(2회)
 *   GET ?action=pipeline&q=해시태그 실제 수집 코드로 한 바퀴(저장 없이): 해시태그 → 작성자 2명 프로필 · 점수 → 1명 최근 릴스(약 6회)
 *
 * 응답 원문은 돌려주지도 로그에 남기지도 않는다. 정리된 계정 · 게시물과 우리 DB에 이미 있는지만 보여 준다.
 */

const clean = (v: string | null) => String(v || "").trim().replace(/^[#@]/, "").slice(0, 60);

type Step = { path: string; ok: boolean; ms: number; error?: string; users: number; medias: number; hasCursor: boolean };

export default async (req: Request) => {
  const operator = await requireOperator(req);
  if (!operator.ok) return operator.response;
  if (req.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405 });
  if (!hikerConfigured()) return Response.json({ error: "HIKERAPI_KEY 가 Netlify 환경변수에 없어요." }, { status: 400 });

  const url = new URL(req.url);
  const action = String(url.searchParams.get("action") || "");
  const q = clean(url.searchParams.get("q"));
  if (action === "balance") {
    // 잔액 · 요금제(숫자와 짧은 값만).
    try {
      const b = await hikerGet("/sys/balance");
      const pick: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(b || {})) if (typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length < 40)) pick[k] = v;
      return Response.json({ success: true, balance: pick });
    } catch (e) {
      return Response.json({ error: e instanceof HikerError ? e.message : "잔액을 불러오지 못했어요." }, { status: 502 });
    }
  }
  if (!q) return Response.json({ error: "검색어를 입력해 주세요." }, { status: 400 });

  const steps: Step[] = [];
  const users = new Map<string, HikerUser>();
  const medias = new Map<string, HikerMedia>();
  const call = async (path: string, params: Record<string, string | number | boolean | undefined>) => {
    const t = Date.now();
    try {
      const json = await hikerGet(path, params);
      const got = extract(json);
      for (const u of got.users) users.set(u.username, { ...users.get(u.username), ...u });
      for (const m of got.medias) if (!medias.has(m.code)) medias.set(m.code, m);
      steps.push({ path, ok: true, ms: Date.now() - t, users: got.users.length, medias: got.medias.length, hasCursor: !!nextCursor(json) });
      return { json, got };
    } catch (e) {
      const err = e instanceof HikerError ? e.message : "알 수 없는 오류";
      steps.push({ path, ok: false, ms: Date.now() - t, error: err, users: 0, medias: 0, hasCursor: false });
      return null;
    }
  };

  if (action === "fields") {
    // 필드 이름 확인용: 게시물 1개의 키 이름과 숫자 값만(글 · 주소는 돌려주지 않는다). 프로필 1회 + 게시물 2종 각 1회.
    const t = newTally();
    const prof = await hikerProfiles(t, [q.toLowerCase()], 30_000, 1);
    const pk = prof.pks[q.toLowerCase()];
    const shape = (m: any) => {
      if (!m) return null;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(m)) {
        if (typeof v === "number" || typeof v === "boolean") out[k] = v;
        else if (v && typeof v === "object") out[k] = Array.isArray(v) ? `[${v.length}]` : `{${Object.keys(v).slice(0, 12).join(",")}}`;
        else out[k] = typeof v;
      }
      return out;
    };
    const g2 = pk ? await hikerGet("/g2/user/medias", { user_id: pk }).catch(() => null) : null;
    const clips = pk ? await hikerGet("/v2/user/clips", { user_id: pk }).catch(() => null) : null;
    const { rawMedias } = await import("./_shared/hiker-collect.mts");
    return Response.json({ success: true, action, q, pk: !!pk, g2Top: g2 ? Object.keys(g2) : null, g2Media: shape(rawMedias(g2)[0]), clipsMedia: shape(rawMedias(clips)[0]) });
  }

  if (action === "pipeline") {
    // 실제 수집에서 쓰는 변환 · 점수 계산을 그대로 돌려 본다. DB 에는 저장하지 않는다.
    const t = newTally();
    const search = await hikerSearchItems(t, [q], [], 10, 60_000);
    const owners = ownersFromHashtagItems(search.tagItems);
    const top = [...owners.entries()].sort((a, b) => b[1].reaction - a[1].reaction).slice(0, 2);
    const prof = await hikerProfiles(t, top.map(([u]) => u), 60_000, 2);
    const rows = prof.items.map((it) => {
      const r = profileToRow(it, Date.now(), owners.get(it.username)?.reelViews || [], "kr");
      return r && {
        username: r.username, followers: r.followers, posts_count: r.posts_count, tier: r.tier, eligible: r.eligible, score: r.score,
        avg_likes: r.avg_likes, avg_comments: r.avg_comments, avg_views: r.avg_views, engagement_rate: r.engagement_rate, view_rate: r.view_rate,
        posts_30d: r.posts_30d, last_post_at: r.last_post_at, is_korean: r.is_korean, is_business: r.is_business, business_category: r.business_category,
        ad_count: r.ad_count, recent_images: r.recent_images.length, latestPosts: it.latestPosts.length, captionChars: r.recent_captions.length,
      };
    });
    const first = prof.items[0];
    const reels = first ? await hikerReels(t, [{ username: first.username, pk: prof.pks[first.username] }], 60_000, 1) : { items: [], done: [] };
    const views = recentReelViews(reels.items.filter((x) => !x.isPinned));
    const sample = search.tagItems[0];
    return Response.json({
      success: true, action, q, requests: t.calls, failed: t.failed, error: t.lastError || "",
      search: { items: search.tagItems.length, owners: owners.size, withViews: search.tagItems.filter((x) => (x.videoPlayCount || x.videoViewCount || 0) > 0).length, withTime: search.tagItems.filter((x) => x.timestamp).length, withImage: search.tagItems.filter((x) => x.displayUrl).length,
        sample: sample && { ownerUsername: sample.ownerUsername, shortCode: sample.shortCode, timestamp: sample.timestamp, views: sample.videoPlayCount ?? sample.videoViewCount, likes: sample.likesCount, comments: sample.commentsCount, captionChars: sample.caption.length, isReel: sample.productType === "clips" } },
      profiles: rows,
      reels: first ? { username: first.username, items: reels.items.length, recentViews: views.get(first.username) || [], withVideo: reels.items.filter((x) => x.videoUrl).length } : null,
    });
  }

  if (action === "hashtag") {
    // 예전 해시태그 엔드포인트(top · recent · clips)는 HikerAPI 에서 410 Gone — 인스타 앱 화면 그대로인 g2 로.
    await call("/g2/hashtag/medias", { name: q });
  } else if (action === "keyword") {
    await call("/v2/fbsearch/accounts", { query: q });
  } else if (action === "similar" || action === "profile") {
    const prof = await call("/v2/user/by/username", { username: q.toLowerCase() });
    const me = prof?.got.users.find((u) => u.username === q.toLowerCase()) || prof?.got.users[0];
    if (me?.pk) {
      if (action === "similar") await call("/v2/user/suggested/profiles", { user_id: me.pk });
      else await call("/v2/user/clips", { user_id: me.pk });
    }
  } else {
    return Response.json({ error: "action 은 hashtag · keyword · similar · profile · pipeline 중 하나예요." }, { status: 400 });
  }

  // 게시물 주인 중 응답에 계정 정보가 없는 사람도 목록에 넣는다.
  for (const m of medias.values()) if (m.owner && !users.has(m.owner)) users.set(m.owner, { username: m.owner });

  const db = getDatabase();
  const names = [...users.keys()];
  const known = new Set<string>();
  if (names.length) {
    try {
      const rows = (await db.sql`SELECT LOWER(username) AS u FROM discovery_profiles WHERE LOWER(username) = ANY(${names})`) as any[];
      for (const r of rows) known.add(String(r.u));
    } catch {
      /* DB 확인은 참고용 */
    }
  }

  // 같은 해시태그로 Apify 가 최근에 수집한 기록(비교용).
  let apify: any[] = [];
  if (action === "hashtag") {
    try {
      apify = ((await db.sql`
        SELECT id, created_at, status, stats->>'posts' AS posts, stats->>'owners' AS owners, stats->>'candidates' AS candidates
        FROM discovery_runs WHERE hashtags @> ${JSON.stringify([q])}::jsonb ORDER BY created_at DESC LIMIT 3
      `) as any[]).map((r) => ({ id: Number(r.id), createdAt: r.created_at, status: r.status, posts: Number(r.posts || 0), owners: Number(r.owners || 0), candidates: Number(r.candidates || 0) }));
    } catch {
      apify = [];
    }
  }

  const ownerPosts = new Map<string, HikerMedia[]>();
  for (const m of medias.values()) if (m.owner) ownerPosts.set(m.owner, [...(ownerPosts.get(m.owner) || []), m]);
  const list = [...users.values()]
    .map((u) => {
      const posts = ownerPosts.get(u.username) || [];
      const plays = posts.map((p) => p.plays).filter((x): x is number => typeof x === "number");
      return { ...u, known: known.has(u.username), posts: posts.length, maxPlays: plays.length ? Math.max(...plays) : undefined };
    })
    .sort((a, b) => (b.followers || 0) - (a.followers || 0) || (b.maxPlays || 0) - (a.maxPlays || 0))
    .slice(0, 200);

  const mediaList = [...medias.values()];
  return Response.json({
    success: true,
    action,
    q,
    requests: steps.length,
    steps,
    summary: {
      accounts: users.size,
      newAccounts: [...users.keys()].filter((u) => !known.has(u)).length,
      medias: mediaList.length,
      mediasWithOwner: mediaList.filter((m) => m.owner).length,
      mediasWithPlays: mediaList.filter((m) => typeof m.plays === "number").length,
      accountsWithFollowers: [...users.values()].filter((u) => typeof u.followers === "number").length,
    },
    apify,
    accounts: list,
  });
};

export const config: Config = { path: "/api/admin/hikerapi-probe" };
