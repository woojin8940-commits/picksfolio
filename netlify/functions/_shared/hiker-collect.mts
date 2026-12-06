import { HikerError, hikerConfigured, hikerGet } from "./hikerapi.mts";

/**
 * HikerAPI 로 인스타 수집 — 결과를 지금 수집 파이프라인이 쓰는 Apify 결과 모양으로 바꿔서 돌려준다.
 * (ownersFromHashtagItems · profileToRow · recentReelViews · contentsFromReelItems 를 그대로 쓰기 위해)
 *
 *   해시태그     /g2/hashtag/medias        1페이지 = 1회(첫 페이지 약 8개, 다음 약 20개)
 *   키워드       /gql/topsearch            1회(계정 · 게시물이 섞여 온다 — 게시물만 쓴다)
 *   프로필       /v2/user/by/username      1회 + 최근 게시물 /g2/user/medias 1회
 *   최근 릴스    /v2/user/clips            1회
 *
 * 하루 호출 상한: HIKER_DAILY_CALLS(기본 300 — Start 단가 $0.02 기준 하루 $6). 넘으면 Apify 로 돌아간다.
 * Standard($0.001) 이상이면 이 값을 크게 올린다. 원문 응답 · 키는 남기지 않는다.
 */

export const HIKER_DAILY_CALLS = () => Math.max(0, Number(process.env.HIKER_DAILY_CALLS || 300));

/** 하루 호출 상한: 운영자가 정한 값(discovery_settings 'hiker'.dailyCalls)이 있으면 그것, 없으면 환경변수. */
export async function hikerDailyLimit(db: any): Promise<number> {
  try {
    const rows = (await db.sql`SELECT value FROM discovery_settings WHERE key = 'hiker'`) as any[];
    const v = rows[0]?.value;
    const n = Number((typeof v === "string" ? JSON.parse(v || "{}") : v || {}).dailyCalls);
    if (Number.isFinite(n) && n >= 0) return n;
  } catch {
    // 설정 표가 없으면 환경변수.
  }
  return HIKER_DAILY_CALLS();
}

/** 최근 24시간 HikerAPI 호출 수(수집 기록 합계). */
export async function hikerUsedToday(db: any): Promise<number> {
  const rows = (await db.sql`
    SELECT COALESCE(SUM((stats->>'hikerCalls')::int), 0)::int AS n
    FROM discovery_runs WHERE COALESCE(finished_at, updated_at, created_at) > NOW() - INTERVAL '1 day'
  `) as any[];
  return Number(rows[0]?.n || 0);
}

/** 이번 수집에서 HikerAPI 를 쓸지: 키가 있고, 오늘 쓴 호출이 상한 아래일 때. */
export async function hikerAvailable(db: any, need = 50): Promise<boolean> {
  if (!hikerConfigured()) return false;
  try {
    const limit = await hikerDailyLimit(db);
    if (!limit) return false;
    return (await hikerUsedToday(db)) + need <= limit;
  } catch {
    return false;
  }
}

/** 응답 안의 계정 객체(아이디 + 번호가 있는 것)를 모두 꺼낸다. */
export function rawUsers(json: unknown): any[] {
  const out = new Map<string, any>();
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 10 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as any;
    if (isUser(o)) {
      const k = String(o.username).toLowerCase();
      if (!out.has(k)) out.set(k, o);
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(json, 0);
  return [...out.values()];
}

/** 비슷한 계정 추천: 기준 계정마다 프로필(번호) 1회 + 추천 1회. 비공개 계정은 뺀다. */
export async function hikerSimilar(t: HikerTally, seeds: string[], budgetMs = 120_000, concurrency = 4) {
  const start = Date.now();
  const found = new Map<string, number>();
  await pool(
    seeds.map((seed) => async () => {
      if (Date.now() - start >= budgetMs || t.noFunds) return;
      const uj = await get(t, "/v2/user/by/username", { username: seed });
      const u = uj ? rawUser(uj, seed) : null;
      const id = u ? String(u.pk ?? u.id ?? "") : "";
      if (!id) return;
      const sj = await get(t, "/v2/user/suggested/profiles", { user_id: id });
      if (!sj) return;
      for (const x of rawUsers(sj)) {
        const name = s(x.username).toLowerCase();
        if (!name || name === seed.toLowerCase() || x.is_private) continue;
        found.set(name, (found.get(name) || 0) + 1);
      }
    }),
    concurrency,
  );
  // 여러 기준 계정에서 겹쳐 추천된 계정부터.
  return [...found.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u);
}

/* ───────────── 응답 → Apify 모양 ───────────── */

const n = (...vals: unknown[]) => {
  for (const v of vals) {
    const x = Number(v);
    if (v !== undefined && v !== null && v !== "" && Number.isFinite(x)) return x;
  }
  return undefined;
};
const s = (v: unknown) => (typeof v === "string" ? v : "");
/**
 * 키 읽기. 웹 GraphQL 응답(/g2/...)은 일부 키 앞에 접두어가 붙어 온다(예: "1ltaken_at").
 * 정확한 키가 없으면 "<숫자><글자>키" 모양을 찾는다.
 */
const f = (o: any, name: string): any => {
  if (!o || typeof o !== "object") return undefined;
  if (o[name] !== undefined) return o[name];
  for (const k of Object.keys(o)) if (k.length > name.length && k.endsWith(name) && /^\d+[a-z]?$/.test(k.slice(0, k.length - name.length))) return o[k];
  return undefined;
};

const isMedia = (o: any) => o && typeof o === "object" && (typeof o.code === "string" || typeof o.shortcode === "string") && (o.user?.username || o.owner?.username);
const isUser = (o: any) => o && typeof o === "object" && typeof o.username === "string" && (o.pk !== undefined || o.id !== undefined || o.pk_id !== undefined);

/** 응답 안의 게시물 객체(작성자가 있는 것)를 모두 꺼낸다. 음악 · 추천 계정 같은 다른 계정은 섞지 않는다. */
export function rawMedias(json: unknown): any[] {
  const out = new Map<string, any>();
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 16 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as any;
    if (isMedia(o)) {
      const code = o.code || o.shortcode;
      if (!out.has(code)) out.set(code, o);
      // 앨범 안의 사진(carousel)은 따로 세지 않는다.
      return;
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(json, 0);
  return [...out.values()];
}

/** 응답에서 그 아이디의 계정 객체(가장 자세한 것)를 찾는다. */
export function rawUser(json: unknown, username: string): any | null {
  const want = username.toLowerCase();
  let best: any = null;
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 8 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as any;
    if (isUser(o) && String(o.username).toLowerCase() === want) {
      if (!best || Object.keys(o).length > Object.keys(best).length) best = o;
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(json, 0);
  return best;
}

/** 게시물 하나 → Apify 릴스/게시물 결과 모양. */
export function mediaToItem(m: any) {
  const code = s(m.code) || s(m.shortcode);
  const owner = s(m.user?.username) || s(m.owner?.username);
  const taken = n(f(m, "taken_at"), m.taken_at_timestamp, m.taken_at_ts, f(m.caption, "created_at"));
  const isReel = m.product_type === "clips" || m.media_type === 2 || m.is_video === true || m.__typename === "GraphVideo";
  const caption = s(f(m.caption, "text")) || s(m.caption_text) || s(m.caption) || s(m.edge_media_to_caption?.edges?.[0]?.node?.text);
  // 인스타 조회수만(페이스북 교차 게시 조회수 제외) — Apify videoPlayCount 와 같은 기준.
  const plays = n(f(m, "ig_play_count"), f(m, "play_count"), m.clips_metadata?.play_count, m.video_play_count);
  const views = n(typeof m.view_count === "number" ? m.view_count : undefined, m.video_view_count);
  const tagged = [
    ...(Array.isArray(m.usertags?.in) ? m.usertags.in.map((t: any) => s(t?.user?.username)) : []),
    ...(Array.isArray(m.edge_media_to_tagged_user?.edges) ? m.edge_media_to_tagged_user.edges.map((e: any) => s(e?.node?.user?.username)) : []),
  ].filter(Boolean);
  const coauthors = (Array.isArray(m.coauthor_producers) ? m.coauthor_producers : []).map((u: any) => s(u?.username)).filter(Boolean);
  const sponsored = Boolean(m.is_paid_partnership || (Array.isArray(m.sponsor_tags) && m.sponsor_tags.length) || m.edge_media_to_sponsor_user?.edges?.length);
  const pinned = Boolean((Array.isArray(m.timeline_pinned_user_ids) && m.timeline_pinned_user_ids.length) || (Array.isArray(m.clips_tab_pinned_user_ids) && m.clips_tab_pinned_user_ids.length) || m.pinned_for_users?.length);
  const display = s(m.image_versions2?.candidates?.[0]?.url) || s(m.thumbnail_url) || s(m.display_url) || s(m.thumbnail_src) || s(m.resources?.[0]?.thumbnail_url);
  const video = s(m.video_versions?.[0]?.url) || s(m.video_url);
  return {
    ownerUsername: owner.toLowerCase(),
    shortCode: code,
    id: String(m.pk ?? m.id ?? code),
    url: `https://www.instagram.com/${isReel ? "reel" : "p"}/${code}/`,
    timestamp: taken ? new Date(taken * 1000).toISOString() : undefined,
    type: isReel ? "Video" : "Image",
    productType: isReel ? "clips" : "feed",
    videoPlayCount: plays,
    videoViewCount: views,
    likesCount: n(f(m, "like_count"), m.edge_liked_by?.count, m.edge_media_preview_like?.count),
    commentsCount: n(f(m, "comment_count"), m.edge_media_to_comment?.count),
    displayUrl: display,
    videoUrl: video,
    caption,
    isSponsored: sponsored,
    paidPartnership: Boolean(m.is_paid_partnership),
    isPinned: pinned,
    mentions: [...caption.matchAll(/@([A-Za-z0-9._]{2,30})/g)].map((x) => x[1]),
    taggedUsers: tagged.map((username) => ({ username })),
    coauthorProducers: coauthors.map((username: string) => ({ username })),
  };
}

/** 계정 + 최근 게시물 → Apify 프로필 결과 모양. */
export function userToProfileItem(u: any, medias: any[]) {
  const aiFlags: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(u || {})) if (/(^|_)ai(_|$)|ai_?generated|is_?ai/i.test(k) && (v === true || (typeof v === "string" && v))) aiFlags[k] = v;
  return {
    username: s(u?.username).toLowerCase(),
    fullName: s(u?.full_name),
    biography: s(u?.biography),
    profilePicUrl: s(u?.profile_pic_url),
    profilePicUrlHD: s(u?.hd_profile_pic_url_info?.url) || s(u?.profile_pic_url_hd),
    businessCategoryName: s(u?.category) || s(u?.category_name) || s(u?.business_category_name),
    isBusinessAccount: Boolean(u?.is_business),
    private: Boolean(u?.is_private),
    verified: Boolean(u?.is_verified),
    followersCount: n(u?.follower_count, u?.edge_followed_by?.count) ?? 0,
    followsCount: n(u?.following_count, u?.edge_follow?.count) ?? 0,
    postsCount: n(u?.media_count, u?.edge_owner_to_timeline_media?.count) ?? 0,
    latestPosts: medias.map(mediaToItem).sort((a, b) => Date.parse(b.timestamp || "") - Date.parse(a.timestamp || "")).slice(0, 12),
    ...aiFlags,
  };
}

/* ───────────── 수집 ───────────── */

export type HikerTally = { calls: number; failed: number; lastError: string; noFunds: boolean };
export const newTally = (): HikerTally => ({ calls: 0, failed: 0, lastError: "", noFunds: false });

async function get(t: HikerTally, path: string, params: Record<string, string | number | boolean | undefined>) {
  t.calls += 1;
  try {
    return await hikerGet(path, params);
  } catch (e) {
    t.failed += 1;
    t.lastError = e instanceof HikerError ? e.message : "HikerAPI 오류";
    // 잔액 부족(402) · 키 오류(401)만 전체를 멈춘다. 403 · 404 는 그 계정만 못 받은 것(비공개 · 제한 계정 등).
    if (e instanceof HikerError && (e.status === 402 || e.status === 401)) t.noFunds = true;
    return null;
  }
}

const pageOf = (json: any) => {
  const c = json?.next_page_id ?? json?.page_id ?? json?.end_cursor ?? json?.next_max_id ?? json?.page_info?.end_cursor;
  return typeof c === "string" && c ? c : undefined;
};

/**
 * 해시태그 · 키워드로 게시물 수집. 해시태그마다 perTag 개쯤(최대 3페이지), 키워드는 1회씩.
 * 시간 예산(ms)을 넘기면 받은 데까지만 돌려준다.
 */
export async function hikerSearchItems(t: HikerTally, hashtags: string[], keywords: string[], perTag: number, budgetMs = 150_000) {
  const start = Date.now();
  const tagItems: any[] = [];
  const keyItems: any[] = [];
  const tagJobs = hashtags.map((tag) => async () => {
    let page: string | undefined;
    let got = 0;
    for (let i = 0; i < 3 && got < perTag && Date.now() - start < budgetMs && !t.noFunds; i++) {
      const json = await get(t, "/g2/hashtag/medias", { name: tag.replace(/^#/, ""), page_id: page });
      if (!json) break;
      const items = rawMedias(json).map(mediaToItem).filter((x) => x.ownerUsername);
      tagItems.push(...items);
      got += items.length;
      page = pageOf(json);
      if (!page) break;
    }
  });
  const keyJobs = keywords.map((q) => async () => {
    if (Date.now() - start >= budgetMs || t.noFunds) return;
    const json = await get(t, "/gql/topsearch", { query: q, flat: true });
    if (json) keyItems.push(...rawMedias(json).map(mediaToItem).filter((x) => x.ownerUsername));
  });
  // 동시에 4개씩.
  await pool([...tagJobs, ...keyJobs], 4);
  return { tagItems, keyItems };
}

/** 프로필 + 최근 게시물(계정당 2회, 비공개면 1회). 못 받은 아이디는 failed 로. */
export async function hikerProfiles(t: HikerTally, usernames: string[], budgetMs = 150_000, concurrency = 6) {
  const start = Date.now();
  const items: any[] = [];
  const done: string[] = [];
  const failed: string[] = [];
  const pks: Record<string, string> = {};
  await pool(
    usernames.map((name) => async () => {
      if (Date.now() - start >= budgetMs || t.noFunds) return;
      const uj = await get(t, "/v2/user/by/username", { username: name });
      const u = uj ? rawUser(uj, name) : null;
      if (!u) {
        if (!t.noFunds) {
          failed.push(name);
          done.push(name);
        }
        return;
      }
      let medias: any[] = [];
      if (!u.is_private && (u.pk || u.id)) {
        const mj = await get(t, "/g2/user/medias", { user_id: String(u.pk ?? u.id) });
        if (mj) medias = rawMedias(mj).filter((m) => s(m.user?.username || m.owner?.username).toLowerCase() === name.toLowerCase());
        else if (t.noFunds) return;
      }
      items.push(userToProfileItem(u, medias));
      if (u.pk ?? u.id) pks[name.toLowerCase()] = String(u.pk ?? u.id);
      done.push(name);
    }),
    concurrency,
  );
  return { items, done, failed, pks };
}

/** 최근 릴스(계정당 1회). 아이디로 사용자 번호를 모르면 프로필을 먼저 받는다(1회 더). */
export async function hikerReels(t: HikerTally, users: { username: string; pk?: string }[], budgetMs = 150_000, concurrency = 6) {
  const start = Date.now();
  const items: any[] = [];
  const done: string[] = [];
  await pool(
    users.map(({ username, pk }) => async () => {
      if (Date.now() - start >= budgetMs || t.noFunds) return;
      let id = pk;
      if (!id) {
        const uj = await get(t, "/v2/user/by/username", { username });
        const u = uj ? rawUser(uj, username) : null;
        id = u ? String(u.pk ?? u.id ?? "") : "";
        if (!id) {
          if (!t.noFunds) done.push(username);
          return;
        }
      }
      const cj = await get(t, "/v2/user/clips", { user_id: id });
      if (!cj && t.noFunds) return;
      if (cj) items.push(...rawMedias(cj).filter((m) => s(m.user?.username || m.owner?.username).toLowerCase() === username.toLowerCase()).map(mediaToItem));
      done.push(username);
    }),
    concurrency,
  );
  return { items, done };
}

async function pool(jobs: (() => Promise<unknown>)[], size: number) {
  let i = 0;
  const workers = Array.from({ length: Math.min(size, jobs.length) }, async () => {
    while (i < jobs.length) {
      const job = jobs[i++];
      try {
        await job();
      } catch {
        // 한 건 실패로 전체를 멈추지 않는다.
      }
    }
  });
  await Promise.all(workers);
}
