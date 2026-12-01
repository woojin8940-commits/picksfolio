import { getDatabase } from "@picks/netlify-database";
import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";

/**
 * 인플루언서 발굴 — 프로필 사진.
 *
 * 인스타 사진 주소는 다른 사이트에서 바로 띄우면 막히는 경우가 있고, 며칠 뒤 만료된다. 처음 요청 때 서버가
 * 받아 블롭에 보관하고 그 사본을 돌려준다. 발굴 목록에 있는 계정의 공개 프로필 사진만, 인스타 · 페이스북
 * 이미지 서버 주소만 받는다.
 */

const ALLOWED_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
const MAX_BYTES = 1_000_000;

export default async (req: Request) => {
  const u = new URL(req.url).searchParams.get("u") || "";
  const username = u.toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 60);
  if (!username) return new Response("Not found", { status: 404 });

  const store = getStore("discovery-avatars");
  const cached = await store.getWithMetadata(username, { type: "arrayBuffer" }).catch(() => null);
  if (cached?.data) {
    return new Response(cached.data, {
      headers: { "Content-Type": String(cached.metadata?.type || "image/jpeg"), "Cache-Control": "public, max-age=604800" },
    });
  }

  const rows = (await getDatabase().sql`
    SELECT profile_pic_url FROM discovery_profiles WHERE username = ${username} AND NOT excluded
  `) as any[];
  const src = String(rows[0]?.profile_pic_url || "");
  let host = "";
  try {
    host = new URL(src).hostname;
  } catch {
    host = "";
  }
  if (!src.startsWith("https://") || !ALLOWED_HOST.test(host)) return new Response("Not found", { status: 404 });

  try {
    const res = await fetch(src, { redirect: "follow", signal: AbortSignal.timeout(8_000) });
    const type = res.headers.get("content-type") || "";
    if (!res.ok || !type.startsWith("image/")) return new Response("Not found", { status: 404 });
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return new Response("Not found", { status: 404 });
    await store.set(username, buf, { metadata: { type } }).catch(() => null);
    return new Response(buf, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=604800" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
};

export const config: Config = {
  path: "/api/discovery-avatar",
};
