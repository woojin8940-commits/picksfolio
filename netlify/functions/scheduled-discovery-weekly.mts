import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { startWeekly } from "./_shared/discovery-weekly.mts";
import { wakeDiscoveryWorker } from "./_shared/discovery-worker.mts";

/** 인플루언서 발굴 — 매주 월요일 03:00(KST) 자동 수집 시작. 09:00 순위 확정 전에 끝나도록 일찍 시작한다. */
export default async () => {
  try {
    const db = getDatabase();
    const res = await startWeekly(db);
    if (res.started) await wakeDiscoveryWorker();
  } catch (e) {
    console.error("[discovery-weekly] start failed:", (e as Error)?.message);
  }
  return new Response("ok");
};

// 일요일 18:00 UTC = 월요일 03:00 KST
export const config: Config = { schedule: "0 18 * * 0" };
