import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { startWeekly } from "./_shared/discovery-weekly.mts";
import { wakeDiscoveryWorker } from "./_shared/discovery-worker.mts";

/** 인플루언서 발굴 — 매주 월요일 00:00(KST) 자동 수집 시작. 00~09시에 수집 · 콘텐츠 릴스를 마치고 09:00 에 한 번에 확정한다. */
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

// 일요일 15:00 UTC = 월요일 00:00 KST
export const config: Config = { schedule: "0 15 * * 0" };
