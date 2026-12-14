import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { requireOperator } from "./_shared/manager-auth.mts";
import { HikerError, extract, hikerConfigured, hikerGet } from "./_shared/hikerapi.mts";

/**
 * 운영자 전용: 인스타그램에서 브랜드 계정을 찾고, 프로필에 공개된 연락처(공개 이메일 · 웹사이트)를 모은다.
 * 영업 메일 리스트를 만들 때 쓴다. HikerAPI 호출 1회마다 과금된다.
 *
 *   POST { action: 'discover', mode: 'keyword' | 'hashtag' | 'similar', q }
 *        keyword  계정 검색 1페이지(1회)
 *        hashtag  해시태그 게시물 1페이지의 작성자(1회)
 *        similar  그 계정과 비슷한 계정 추천(2회)
 *   POST { action: 'profiles', usernames: string[] }   최대 8명, 1명당 1회
 *
 * 응답 원문은 돌려주지도 로그에 남기지도 않는다. 프로필에서는 공개 이메일 · 웹사이트 · 카테고리 ·
 * 팔로워 수 · 소개글 속 이메일만 꺼낸다.
 */

const clean = (v: unknown) => String(v ?? "").trim().replace(/^[#@]/, "").slice(0, 60);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const err = (message: string, status = 400) => Response.json({ error: message }, { status });

/** 응답 안에서 username 이 같은 계정 객체를 찾는다. */
function findUser(json: any, username: string): any {
  const seen = new Set<unknown>();
  const stack: any[] = [json];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== "object" || seen.has(o)) continue;
    seen.add(o);
    if (typeof o.username === "string" && o.username.toLowerCase() === username) return o;
    for (const v of Object.values(o)) if (v && typeof v === "object") stack.push(v);
  }
  return null;
}

function contactOf(u: any, username: string) {
  const bio = typeof u?.biography === "string" ? u.biography : "";
  const links: string[] = [];
  if (typeof u?.external_url === "string" && u.external_url) links.push(u.external_url);
  if (Array.isArray(u?.bio_links)) for (const l of u.bio_links) if (typeof l?.url === "string") links.push(l.url);
  const publicEmail = typeof u?.public_email === "string" ? u.public_email.trim() : "";
  const bioEmail = (bio.match(EMAIL) || [""])[0];
  return {
    username,
    fullName: typeof u?.full_name === "string" ? u.full_name.slice(0, 60) : "",
    category: String(u?.category || u?.category_name || u?.business_category_name || "").slice(0, 40),
    followers: typeof u?.follower_count === "number" ? u.follower_count : null,
    isPrivate: u?.is_private === true,
    isBusiness: u?.is_business === true || u?.is_professional_account === true,
    email: (publicEmail || bioEmail || "").toLowerCase(),
    website: Array.from(new Set(links)).slice(0, 3),
    bio: bio.replace(/\s+/g, " ").slice(0, 160),
  };
}

// 임시: 수집 결과를 작업 환경으로 옮기는 1회용 보관함. 운영자가 넣고(POST stash), 무작위 키로 한 번만 꺼낸다(GET ?k=).
const stash = () => getStore({ name: "brand-contacts-stash", consistency: "strong" });
const STASH_KEY = /^[A-Za-z0-9]{32,64}$/;

export default async (req: Request) => {
  if (req.method === "GET") {
    const k = new URL(req.url).searchParams.get("k") || "";
    if (!STASH_KEY.test(k)) return err("not found", 404);
    const v = await stash().get(k);
    if (v == null) return err("not found", 404);
    await stash().delete(k);
    return new Response(v, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const operator = await requireOperator(req);
  if (!operator.ok) return operator.response;
  if (req.method !== "POST") return err("Method not allowed", 405);
  if (!hikerConfigured()) return err("HIKERAPI_KEY 가 Netlify 환경변수에 없어요.");

  const body = await req.json().catch(() => ({} as any));
  const action = String(body?.action || "");

  try {
    if (action === "discover") {
      const mode = String(body?.mode || "");
      const q = clean(body?.q);
      if (!q) return err("검색어를 입력해 주세요.");
      let json: any = null;
      if (mode === "keyword") json = await hikerGet("/v2/fbsearch/accounts", { query: q });
      else if (mode === "hashtag") json = await hikerGet("/g2/hashtag/medias", { name: q });
      else if (mode === "similar") {
        const me = await hikerGet("/v2/user/by/username", { username: q.toLowerCase() });
        const u = findUser(me, q.toLowerCase());
        const pk = u?.pk ?? u?.pk_id ?? u?.id;
        if (!pk) return err("그 계정을 찾지 못했어요.", 404);
        json = await hikerGet("/v2/user/suggested/profiles", { user_id: String(pk) });
      } else return err("mode 는 keyword · hashtag · similar 중 하나예요.");

      const got = extract(json);
      const names = new Map<string, any>();
      for (const u of got.users) names.set(u.username, u);
      for (const m of got.medias) if (m.owner && !names.has(m.owner)) names.set(m.owner, { username: m.owner });
      names.delete(q.toLowerCase());
      return Response.json({
        success: true,
        accounts: [...names.values()].map((u) => ({
          username: u.username,
          fullName: u.fullName || "",
          followers: u.followers ?? null,
          isPrivate: u.isPrivate ?? null,
          isBusiness: u.isBusiness ?? null,
          category: u.category || "",
        })),
      });
    }

    if (action === "stash") {
      const k = String(body?.k || "");
      const text = typeof body?.text === "string" ? body.text : "";
      if (!STASH_KEY.test(k) || !text || text.length > 4_000_000) return err("k / text 확인");
      await stash().set(k, text);
      return Response.json({ success: true, size: text.length });
    }

    if (action === "profiles") {
      const list = Array.isArray(body?.usernames) ? body.usernames : [];
      const usernames = Array.from(new Set(list.map((v: unknown) => clean(v).toLowerCase()).filter(Boolean))).slice(0, 8) as string[];
      if (!usernames.length) return err("계정을 넣어 주세요.");
      const rows = await Promise.all(usernames.map(async (username) => {
        try {
          const json = await hikerGet("/v2/user/by/username", { username }, 20000);
          const u = findUser(json, username);
          if (!u) return { username, error: "없음" };
          const row: Record<string, unknown> = contactOf(u, username);
          // media: true 면 최근 게시물 12개 중 릴스 개수도 센다(릴스 위주 계정 고르기용).
          const pk = u?.pk ?? u?.pk_id ?? u?.id;
          if (body?.media && pk && !u?.is_private) {
            try {
              const { rawMedias } = await import("./_shared/hiker-collect.mts");
              const ms = rawMedias(await hikerGet("/g2/user/medias", { user_id: String(pk) }, 20000)).slice(0, 12);
              row.recent = ms.length;
              row.reels = ms.filter((m: any) => m.product_type === "clips" || m.media_type === 2 || m.is_video === true).length;
              const ts = ms.map((m: any) => Number(m.taken_at || m.taken_at_timestamp || 0)).filter(Boolean);
              row.lastPostAt = ts.length ? new Date(Math.max(...ts) * 1000).toISOString() : null;
              // sponsors: true 면 '유료 광고' 게시물의 브랜드 계정과, 게시물에 태그·언급된 계정을 모은다.
              if (body?.sponsors) {
                const paid = new Set<string>();
                const tagged = new Map<string, number>();
                const add = (m: Map<string, number>, v: unknown) => {
                  const n = clean(v).toLowerCase();
                  if (n && n !== username) m.set(n, (m.get(n) || 0) + 1);
                };
                for (const m of ms as any[]) {
                  const isPaid = !!(m.is_paid_partnership || (Array.isArray(m.sponsor_tags) && m.sponsor_tags.length));
                  for (const s of Array.isArray(m.sponsor_tags) ? m.sponsor_tags : []) {
                    const n = clean(s?.sponsor?.username || s?.username).toLowerCase();
                    if (n) paid.add(n);
                  }
                  if (isPaid) {
                    for (const t of m?.usertags?.in || []) { const n = clean(t?.user?.username).toLowerCase(); if (n && n !== username) paid.add(n); }
                    for (const c of m?.coauthor_producers || []) { const n = clean(c?.username).toLowerCase(); if (n && n !== username) paid.add(n); }
                  }
                  for (const t of m?.usertags?.in || []) add(tagged, t?.user?.username);
                  const cap = String(m?.caption?.text ?? m?.caption_text ?? "");
                  for (const mm of cap.matchAll(/@([A-Za-z0-9._]{2,30})/g)) add(tagged, mm[1]);
                }
                row.paid = [...paid].slice(0, 20);
                row.tagged = [...tagged.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([n]) => n);
              }
            } catch { row.reels = null; }
          }
          return row;
        } catch (e) {
          return { username, error: e instanceof HikerError ? e.message.slice(0, 60) : "실패" };
        }
      }));
      return Response.json({ success: true, profiles: rows });
    }

    return err("action 은 discover · profiles 중 하나예요.");
  } catch (e) {
    return err(e instanceof HikerError ? e.message : "HikerAPI 를 불러오지 못했어요.", 502);
  }
};

export const config: Config = { path: "/api/admin/brand-contacts" };
