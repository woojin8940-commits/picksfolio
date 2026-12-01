import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 인플루언서 발굴 백그라운드 작업 호출.
 *
 * 사진을 함께 보는 AI 분류는 한 묶음에 수십 초가 걸려 일반 함수 시간 제한을 넘는다. 그래서 수집 진행은
 * 백그라운드 함수(최대 15분)가 맡고, 화면 · 예약 함수는 깨우기만 한다. 아무나 깨우지 못하도록 서버 비밀값으로
 * 서명하고, 서명은 5분만 유효하다.
 */

function secret(): string {
  const s = process.env.DISCOVERY_WORKER_SECRET || process.env.INSTAGRAM_APP_SECRET;
  if (!s) throw new Error("discovery worker secret is not configured");
  return s;
}

const sign = (body: string) => createHmac("sha256", secret()).update(`discovery-worker-v1:${body}`).digest("hex");

export function verifyDiscoveryWorker(body: string, supplied: string | null): boolean {
  if (!supplied || !/^[a-f0-9]{64}$/.test(supplied)) return false;
  try {
    if (!timingSafeEqual(Buffer.from(sign(body), "hex"), Buffer.from(supplied, "hex"))) return false;
    const ts = Number(JSON.parse(body)?.ts || 0);
    return Math.abs(Date.now() - ts) < 5 * 60_000;
  } catch {
    return false;
  }
}

export async function wakeDiscoveryWorker(): Promise<boolean> {
  const origin = new URL(process.env.URL || "https://picks-folio.com");
  if (origin.protocol !== "https:" || origin.username || origin.password) return false;
  const body = JSON.stringify({ ts: Date.now() });
  try {
    const res = await fetch(new URL("/.netlify/functions/discovery-worker-background", origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Discovery-Worker-Signature": sign(body) },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(3_000),
    });
    return res.status === 202;
  } catch (e) {
    console.error("[discovery-worker] wake failed:", (e as Error)?.message);
    return false;
  }
}
