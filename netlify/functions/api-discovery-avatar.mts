import { getDatabase } from "@picks/netlify-database";
import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { AVATAR_STORE, fetchAvatar } from "./_shared/discovery-avatars.mts";

/**
 * 인플루언서 발굴 — 프로필 사진.
 *
 * 수집할 때 받아 둔 사본(블롭)을 돌려준다. 사본이 없으면 저장된 주소로 한 번 받아 보고, 인스타가 막으면
 * (주소 만료) 404 를 돌려준다 — 화면은 첫 글자를 보여 주고, 다음 수집 때 다시 받는다.
 */

const miss = (reason: string) => new Response("Not found", { status: 404, headers: { "X-Avatar-Reason": reason, "Cache-Control": "no-store" } });

export default async (req: Request) => {
  const u = new URL(req.url).searchParams.get("u") || "";
  // 틱톡 계정은 'tt:' 로 시작한다.
  const lower = u.toLowerCase();
  const username = (lower.startsWith("tt:") ? "tt:" + lower.slice(3).replace(/[^a-z0-9._]/g, "") : lower.replace(/[^a-z0-9._]/g, "")).slice(0, 63);
  if (!username) return miss("username");

  const store = getStore(AVATAR_STORE);
  const cached = await store.getWithMetadata(username, { type: "arrayBuffer" }).catch(() => null);
  if (cached?.data) {
    return new Response(cached.data, {
      headers: { "Content-Type": String(cached.metadata?.type || "image/jpeg"), "Cache-Control": "public, max-age=604800" },
    });
  }

  const rows = (await getDatabase().sql`
    SELECT profile_pic_url FROM discovery_profiles WHERE username = ${username} AND NOT excluded
    UNION ALL
    SELECT profile_pic_url FROM discovery_brands WHERE username = ${username} AND profile_pic_url <> ''
  `) as any[];
  const src = String(rows[0]?.profile_pic_url || "");
  if (!src) return miss("no-url");
  const got = await fetchAvatar(src);
  if ("error" in got) return miss(got.error);
  await store.set(username, got.buf, { metadata: { type: got.type } }).catch(() => null);
  return new Response(got.buf, { headers: { "Content-Type": got.type, "Cache-Control": "public, max-age=604800" } });
};

export const config: Config = {
  path: "/api/discovery-avatar",
};
