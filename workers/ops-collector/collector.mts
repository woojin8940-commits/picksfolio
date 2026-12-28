/**
 * 쇼핑몰 운영실 — 판매 채널 매출 수집 로봇.
 *
 * Netlify 함수는 실행 시간이 짧아 브라우저를 띄울 수 없으므로, 이 스크립트는 별도의 작은
 * 서버에서 하루 1~2번(예: 새벽 5시) 돈다. 흐름:
 *
 *   1) GET  {PICKS_BASE_URL}/api/ops-worker/jobs      수집할 연결 목록(비밀 값은 암호문)
 *   2) OPS_CHANNEL_KEY 로 복호화 → 채널 어댑터(adapters/*)가 로그인 · 매출 화면에서 숫자만 읽음
 *   3) POST {PICKS_BASE_URL}/api/ops-worker/report    일별 · 상품별 매출과 연결 상태
 *
 * 환경변수(서버 전용): PICKS_BASE_URL, OPS_WORKER_TOKEN, OPS_CHANNEL_KEY
 *
 * 지키는 것
 *   - 아이디 · 비밀번호 · API 키 · 쿠키 · 응답 원문을 로그에 남기지 않는다.
 *   - 구매자 이름 · 주소 · 연락처는 읽지 않는다. 어댑터는 SalesRow 칸만 돌려준다.
 *   - 보안문자(캡차)나 문자 인증이 뜨면 풀지 않고 멈춘다 → needs_reauth 로 알리고, 대표에게
 *     "다시 연결해 주세요" 를 띄운다.
 *   - 연결 하나당 하루 1번만 로그인한다(서버가 20시간 안에 수집한 연결은 주지 않는다).
 *
 * 실행: npx tsx workers/ops-collector/collector.mts
 */
import { decryptOpsSecret, deriveOpsKey } from "../../netlify/functions/_shared/ops-credentials.mts";
import { adapters, AdapterError, type SalesRow } from "./adapters.mts";

type Job = { id: number; businessUsername: string; channel: string; method: string; secretEnc: string };

const BASE = String(process.env.PICKS_BASE_URL || "").replace(/\/$/, "");
const TOKEN = String(process.env.OPS_WORKER_TOKEN || "");

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}`, ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`api ${path} ${res.status}`);
  return res.json();
}

async function report(id: number, status: "active" | "needs_reauth" | "error", rows: SalesRow[] = [], errorCode = "") {
  await api("/api/ops-worker/report", {
    method: "POST",
    body: JSON.stringify({ connectionId: id, status, rows, errorCode }),
  });
}

async function main() {
  if (!BASE || !TOKEN) throw new Error("PICKS_BASE_URL / OPS_WORKER_TOKEN 이 없어요");
  const key = deriveOpsKey(String(process.env.OPS_CHANNEL_KEY || ""));
  const { jobs } = (await api("/api/ops-worker/jobs")) as { jobs: Job[] };
  console.log(`[ops-collector] jobs=${jobs.length}`);

  for (const job of jobs) {
    const adapter = adapters[job.channel];
    if (!adapter) continue;
    if (!adapter.implemented) {
      // 화면 구조를 실제 계정으로 확인하기 전까지는 수집하지 않는다(상태도 바꾸지 않는다).
      console.log(`[ops-collector] skip channel=${job.channel} reason=not_implemented`);
      continue;
    }
    let secret: Record<string, string>;
    try {
      secret = JSON.parse(decryptOpsSecret(job.secretEnc, key));
    } catch {
      console.log(`[ops-collector] job=${job.id} decrypt_failed`);
      await report(job.id, "error", [], "DECRYPT_FAILED");
      continue;
    }
    try {
      const rows = await adapter.collect(secret, { days: 3 });
      await report(job.id, "active", rows);
      console.log(`[ops-collector] job=${job.id} channel=${job.channel} rows=${rows.length}`);
    } catch (e) {
      const code = e instanceof AdapterError ? e.code : "UNKNOWN";
      const status = e instanceof AdapterError && e.reauth ? "needs_reauth" : "error";
      console.log(`[ops-collector] job=${job.id} channel=${job.channel} failed code=${code}`);
      await report(job.id, status, [], code);
    } finally {
      secret = {};
    }
  }
}

main().catch((e) => {
  console.error(`[ops-collector] fatal ${e instanceof Error ? e.message : "error"}`);
  process.exit(1);
});
