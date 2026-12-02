import { getDatabase } from "@picks/netlify-database";
import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { fetchAvatar } from "./_shared/discovery-avatars.mts";
import { THUMB_STORE } from "./_shared/discovery-contents.mts";

/**
 * 콘텐츠 랭킹 — 릴스 썸네일.
 *
 * 수집할 때 받아 둔 사본(블롭)을 돌려준다. 없으면 저장된 주소로 한 번 받아 보고, 인스타가 막으면(주소 만료) 404.
 */

const miss = (reason: string) => new Response("Not found", { status: 404, headers: { "X-Thumb-Reason": reason, "Cache-Control": "no-store" } });

export default async (req: Request) => {
  const code = (new URL(req.url).searchParams.get("c") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  if (!code) return miss("code");
  const store = getStore(THUMB_STORE);
  const cached = await store.getWithMetadata(code, { type: "arrayBuffer" }).catch(() => null);
  if (cached?.data) {
    return new Response(cached.data, {
      headers: { "Content-Type": String(cached.metadata?.type || "image/jpeg"), "Cache-Control": "public, max-age=604800" },
    });
  }
  const db = getDatabase();
  const rows = (await db.sql`SELECT thumb_url FROM discovery_contents WHERE code = ${code}`) as any[];
  const src = String(rows[0]?.thumb_url || "");
  if (!src) return miss("no-url");
  const got = await fetchAvatar(src);
  if ("error" in got) return miss(got.error);
  await store.set(code, got.buf, { metadata: { type: got.type } }).catch(() => null);
  await db.sql`UPDATE discovery_contents SET thumb_cached = true WHERE code = ${code}`.catch(() => null);
  return new Response(got.buf, { headers: { "Content-Type": got.type, "Cache-Control": "public, max-age=604800" } });
};

export const config: Config = {
  path: "/api/discovery-thumb",
};
