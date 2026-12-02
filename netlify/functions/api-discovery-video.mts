import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { VIDEO_STORE } from "./_shared/discovery-contents.mts";

/**
 * 콘텐츠 랭킹 — 릴스 미리보기 영상(마우스를 올리면 재생).
 *
 * 수집할 때 받아 둔 사본(블롭)을 스트리밍으로 돌려준다. 사본이 없으면 404(화면은 썸네일만 보여 준다).
 */

export default async (req: Request) => {
  const code = (new URL(req.url).searchParams.get("c") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  if (!code) return new Response("Not found", { status: 404 });
  const store = getStore(VIDEO_STORE);
  const meta = await store.getMetadata(code).catch(() => null);
  if (!meta) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const stream = await store.get(code, { type: "stream" }).catch(() => null);
  if (!stream) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const size = Number((meta.metadata as any)?.size || 0);
  return new Response(stream as ReadableStream, {
    headers: {
      "Content-Type": String((meta.metadata as any)?.type || "video/mp4"),
      ...(size ? { "Content-Length": String(size) } : {}),
      "Cache-Control": "public, max-age=604800",
    },
  });
};

export const config: Config = {
  path: "/api/discovery-video",
};
