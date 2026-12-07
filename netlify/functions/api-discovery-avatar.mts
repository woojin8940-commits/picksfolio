import { getDatabase } from "@picks/netlify-database";
import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";
import { AVATAR_STORE, fetchAvatar } from "./_shared/discovery-avatars.mts";
import { hikerConfigured, hikerGet } from "./_shared/hikerapi.mts";
import { rawUser } from "./_shared/hiker-collect.mts";

/**
 * 인플루언서 발굴 — 프로필 사진.
 *
 * 수집할 때 받아 둔 사본(블롭)을 돌려준다. 사본이 없으면 저장된 주소로 한 번 받아 보고, 인스타가 막으면
 * (주소 만료) 404 를 돌려준다 — 화면은 첫 글자를 보여 주고, 다음 수집 때 다시 받는다.
 */

const miss = (reason: string) => new Response("Not found", { status: 404, headers: { "X-Avatar-Reason": reason, "Cache-Control": "no-store" } });

const photo = (data: ArrayBuffer, type: string) => new Response(data, {
  headers: {
    "Content-Type": type,
    "Cache-Control": "public, max-age=604800",
    "Netlify-CDN-Cache-Control": "public, durable, s-maxage=86400",
    "Netlify-Vary": "query=u",
  },
});

export default async (req: Request, context?: Context & { waitUntil?: (work: Promise<unknown>) => void }) => {
  const u = new URL(req.url).searchParams.get("u") || "";
  // 틱톡 계정은 'tt:' 로 시작한다.
  const lower = u.toLowerCase();
  const username = (lower.startsWith("tt:") ? "tt:" + lower.slice(3).replace(/[^a-z0-9._]/g, "") : lower.replace(/[^a-z0-9._]/g, "")).slice(0, 63);
  if (!username) return miss("username");

  const store = getStore(AVATAR_STORE);
  const cached = await store.getWithMetadata(username, { type: "arrayBuffer" }).catch(() => null);
  if (cached?.data) return photo(cached.data, String(cached.metadata?.type || "image/jpeg"));

  const rows = (await getDatabase().sql`
    SELECT profile_pic_url FROM discovery_profiles WHERE username = ${username} AND NOT excluded
    UNION ALL
    SELECT profile_pic_url FROM discovery_brands WHERE username = ${username} AND profile_pic_url <> ''
  `) as any[];
  const src = String(rows[0]?.profile_pic_url || "");
  let got = src ? await fetchAvatar(src) : ({ error: "no-url" } as const);
  // 저장된 주소가 만료됐으면(인스타 사진 주소는 며칠 뒤 막힌다) HikerAPI 로 새 주소를 한 번 받아 온다.
  // 같은 계정은 하루에 한 번만 시도한다(없는 계정 · 비공개 계정으로 계속 과금되지 않게).
  if ("error" in got && rows.length && hikerConfigured() && !username.startsWith("tt:")) {
    const tryKey = `retry:${username}`;
    const last = await store.getMetadata(tryKey).catch(() => null);
    const lastAt = Number((last?.metadata as any)?.at || 0);
    if (Date.now() - lastAt > 24 * 3600_000) {
      await store.set(tryKey, "1", { metadata: { at: Date.now() } }).catch(() => null);
      try {
        const u = rawUser(await hikerGet("/v2/user/by/username", { username }), username);
        const fresh = String(u?.hd_profile_pic_url_info?.url || u?.profile_pic_url_hd || u?.profile_pic_url || "");
        if (fresh) {
          got = await fetchAvatar(fresh);
          await getDatabase().sql`UPDATE discovery_profiles SET profile_pic_url = ${fresh.slice(0, 600)} WHERE username = ${username}`.then(() => null, () => null);
        }
      } catch {
        /* 다음 날 다시 */
      }
    }
  }
  if ("error" in got) return miss(got.error);
  const save = store.set(username, got.buf, { metadata: { type: got.type } }).catch(() => null);
  if (context?.waitUntil) context.waitUntil(save);
  else await save;
  return photo(got.buf, got.type);
};

export const config: Config = {
  path: "/api/discovery-avatar",
};
