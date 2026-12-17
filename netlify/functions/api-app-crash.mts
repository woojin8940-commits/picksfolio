import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { requireAdmin } from "./_shared/admin-auth.mts";

/**
 * 앱(iOS · Android) 오류 기록.
 *
 *   POST /api/app-crash   앱이 화면 오류를 잡으면 보낸다(로그인 없이도 받는다 — 로그인 전 화면도 깨질 수 있다).
 *   GET  /api/app-crash   운영자: 최근 기록 50건.
 *
 * 오류 문구와 위치(스택)만 남긴다. 토큰 · 이메일 · 전화번호처럼 보이는 문자열은 지운다.
 * 한 기록은 4KB 를 넘지 않게 자르고, 같은 오류가 한꺼번에 쏟아져도 하루 500건까지만 받는다.
 */

const STORE = "app-crash";
const MAX_PER_DAY = 500;

const scrub = (s: unknown, max: number) =>
  String(s ?? "")
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, "[jwt]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [token]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b01[0-9][- ]?\d{3,4}[- ]?\d{4}\b/g, "[phone]")
    .slice(0, max);

export default async (req: Request) => {
  const store = getStore({ name: STORE, consistency: "strong" });

  if (req.method === "GET") {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;
    const { blobs } = await store.list();
    const keys = blobs.map((b) => b.key).sort().reverse().slice(0, 50);
    const items = [];
    for (const key of keys) {
      try {
        items.push(await store.get(key, { type: "json" }));
      } catch {
        // 하나 못 읽어도 나머지는 보여 준다.
      }
    }
    return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
  }

  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  let body: any = null;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "잘못된 요청" }, { status: 400 });
  }

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  try {
    const { blobs } = await store.list({ prefix: `${day}/` });
    if (blobs.length >= MAX_PER_DAY) return Response.json({ ok: true, dropped: true });
  } catch {
    // 개수를 못 세도 기록은 남긴다.
  }

  const record = {
    at: now.toISOString(),
    where: scrub(body?.where, 80),
    message: scrub(body?.message, 600),
    stack: scrub(body?.stack, 2500),
    componentStack: scrub(body?.componentStack, 800),
    fatal: Boolean(body?.fatal),
    platform: scrub(body?.platform, 20),
    appVersion: scrub(body?.appVersion, 20),
    build: scrub(body?.build, 20),
    signedIn: Boolean(body?.signedIn),
  };
  const key = `${day}/${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await store.setJSON(key, record);
  } catch (e) {
    console.warn("[app-crash] save failed:", (e as Error)?.message);
  }
  console.warn("[app-crash]", record.where, record.message.slice(0, 200));
  return Response.json({ ok: true });
};

export const config: Config = {
  path: "/api/app-crash",
};
