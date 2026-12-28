import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * 상품 링크(도매 · 쇼핑몰 상세페이지)를 서버가 대신 열어 글과 이미지 주소를 뽑는다.
 *
 * 대표가 넣은 주소를 서버가 여는 자리라 내부망을 열지 않도록 막는다: https 만, 주소는 공개 IP 로
 * 풀리는 호스트만, 리다이렉트도 매번 같은 기준으로 본다. 받은 HTML 은 2MB 까지만 읽는다.
 */

const PRIVATE_V4 = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

function privateAddress(addr: string): boolean {
  if (isIP(addr) === 4) return PRIVATE_V4.some((r) => r.test(addr));
  const a = addr.toLowerCase();
  return a === "::1" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80") || a.startsWith("::ffff:") || a === "::";
}

async function assertPublic(url: URL) {
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("PAGE_URL_NOT_ALLOWED");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("PAGE_URL_NOT_ALLOWED");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => privateAddress(a.address))) throw new Error("PAGE_URL_NOT_ALLOWED");
}

const decode = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export type ProductPage = { url: string; title: string; text: string; images: string[] };

export async function fetchProductPage(raw: string): Promise<ProductPage> {
  let start: URL;
  try { start = new URL(raw); } catch { throw new Error("PAGE_URL_INVALID"); }

  // 리다이렉트는 직접 따라가며 매 주소마다 공개 주소인지 다시 확인한다.
  let current = start;
  let res: Response;
  for (let hop = 0; ; hop += 1) {
    await assertPublic(current);
    res = await fetch(current.toString(), {
      headers: { "user-agent": "Mozilla/5.0 (compatible; PicksfolioBot/1.0)", accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(20_000),
      redirect: "manual",
    });
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) break;
    if (hop >= 4) throw new Error("PAGE_TOO_MANY_REDIRECTS");
    current = new URL(location, current);
  }
  if (!res.ok) throw new Error(`PAGE_HTTP_${res.status}`);
  const reader = res.body?.getReader();
  let html = "";
  if (reader) {
    const dec = new TextDecoder();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      html += dec.decode(value, { stream: true });
      if (total > 2_000_000) { await reader.cancel(); break; }
    }
  }

  const meta = (name: string) => {
    const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']+)["']`, "i"))
      || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${name}["']`, "i"));
    return m ? decode(m[1]).trim() : "";
  };
  const title = meta("og:title") || decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim());

  const text = decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ").trim().slice(0, 12_000);

  const base = current;
  const seen = new Set<string>();
  const images: string[] = [];
  const push = (src: string) => {
    try {
      const u = new URL(decode(src.trim()), base);
      if (u.protocol !== "https:") return;
      if (!/\.(jpe?g|png|webp)(\?|$)/i.test(u.pathname + u.search) && !/image|img|goods|product/i.test(u.pathname)) return;
      if (/logo|icon|sprite|banner|btn|blank|loading/i.test(u.pathname)) return;
      const k = u.toString();
      if (!seen.has(k)) { seen.add(k); images.push(k); }
    } catch { /* 잘못된 주소는 건너뛴다 */ }
  };
  const og = meta("og:image");
  if (og) push(og);
  for (const m of html.matchAll(/<img[^>]+(?:data-src|data-original|src)=["']([^"']+)["']/gi)) {
    push(m[1]);
    if (images.length >= 16) break;
  }

  return { url: base.toString(), title, text, images };
}
