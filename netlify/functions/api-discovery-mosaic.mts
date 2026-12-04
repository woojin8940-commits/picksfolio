import type { Config } from "@netlify/functions";
import { pixelate, readMosaicToken } from "./_shared/discovery-mosaic.mts";

/**
 * 모자이크 이미지: ?t=<토큰>. 토큰 안의 게시물 썸네일 · 프로필 사진을 같은 사이트의 썸네일 · 사진 주소에서 받아
 * 아주 작게 줄여(썸네일 가로 9칸 · 사진 6칸) 돌려준다. 화면은 image-rendering: pixelated 로 키운다.
 */
const miss = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export default async (req: Request) => {
  const url = new URL(req.url);
  const t = readMosaicToken(String(url.searchParams.get("t") || "").slice(0, 300));
  if (!t) return miss();
  const src = t.kind === "c"
    ? `${url.origin}/api/discovery-thumb?c=${encodeURIComponent(t.value)}`
    : `${url.origin}/api/discovery-avatar?u=${encodeURIComponent(t.value)}`;
  const res = await fetch(src).catch(() => null);
  if (!res || !res.ok) return miss();
  const small = pixelate(await res.arrayBuffer(), t.kind === "c" ? 9 : 6);
  if (!small) return miss();
  return new Response(small, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
};

export const config: Config = { path: "/api/discovery-mosaic" };
