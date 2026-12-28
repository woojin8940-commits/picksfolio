import { getDatabase } from "@picks/netlify-database";
import { processOpsJobs, verifyOpsWorker } from "./_shared/ops-jobs.mts";

/**
 * 쇼핑몰 운영실 AI 작업 처리(백그라운드, 최대 15분). 화면에서 작업을 넣을 때 깨운다.
 * 서명이 맞는 요청만 받는다(_shared/ops-jobs.mts 의 wakeOpsWorker).
 */
export default async (req: Request) => {
  const body = await req.text();
  if (body.length > 256 || !verifyOpsWorker(body, req.headers.get("x-ops-worker-signature"))) return;
  const db = getDatabase();
  await processOpsJobs(db, Date.now() + 14 * 60_000);
};
