import { getStore } from "@netlify/blobs";

/**
 * 인플루언서 발굴 — 프로필 사진 보관.
 *
 * 인스타 사진 주소는 발급 몇 시간 뒤부터 403 으로 막힌다. 그래서 프로필을 받은 그 자리에서 사진을 받아
 * 블롭에 넣어 둔다. 화면은 /api/discovery-avatar 로 이 사본을 읽는다.
 */

export const AVATAR_STORE = "discovery-avatars";
const ALLOWED_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net|tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|ibyteimg\.com|muscdn\.com)$/i;
const MAX_BYTES = 1_000_000;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export function allowedAvatarUrl(src: string): boolean {
  try {
    const u = new URL(src);
    return u.protocol === "https:" && ALLOWED_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

export async function fetchAvatar(src: string): Promise<{ buf: ArrayBuffer; type: string } | { error: string }> {
  if (!allowedAvatarUrl(src)) return { error: "host" };
  try {
    const res = await fetch(src, { redirect: "follow", signal: AbortSignal.timeout(8_000), headers: { "User-Agent": UA, Accept: "image/*" } });
    const type = res.headers.get("content-type") || "";
    if (!res.ok || !type.startsWith("image/")) return { error: `upstream:${res.status}` };
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return { error: "too-large" };
    return { buf, type };
  } catch (e) {
    return { error: `fetch:${String((e as Error)?.name || "error")}` };
  }
}

/** 아직 보관하지 않은 사진만 8개씩 받아 둔다. 실패한 사진은 건너뛴다(화면은 첫 글자를 보여 준다). */
export async function cacheAvatars(items: { username: string; url: string }[]): Promise<number> {
  const store = getStore(AVATAR_STORE);
  let saved = 0;
  for (let i = 0; i < items.length; i += 8) {
    await Promise.all(
      items.slice(i, i + 8).map(async ({ username, url }) => {
        if (!url) return;
        try {
          const exists = await store.getMetadata(username);
          if (exists) return;
        } catch {
          // 없으면 받는다.
        }
        const got = await fetchAvatar(url);
        if ("error" in got) return;
        try {
          await store.set(username, got.buf, { metadata: { type: got.type } });
          saved += 1;
        } catch {
          // 다음 수집 때 다시 시도한다.
        }
      }),
    );
  }
  return saved;
}
