import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { startContentsRun } from "./_shared/discovery-contents.mts";
import { weeklySettings } from "./_shared/discovery-weekly.mts";
import { wakeDiscoveryWorker } from "./_shared/discovery-worker.mts";

/**
 * 콘텐츠 랭킹 주간 갱신 — 매주 월요일 06:00(KST).
 * 월요일 03:00 인플루언서 주간 수집이 순위 대상의 최근 릴스를 이미 받았으면(6일 안) 그 사람은 건너뛰고,
 * 나머지 순위 대상의 최근 릴스를 받아 09:00 순위 확정 전에 콘텐츠 랭킹을 새로 채운다.
 * 주간 자동 수집(weekly.enabled)을 끄면 이것도 돌지 않는다.
 */
export default async () => {
  try {
    const db = getDatabase();
    const settings = await weeklySettings(db);
    if (!settings.enabled) return new Response("disabled");
    const res = await startContentsRun(db, "weekly-contents", 2000, 8);
    if (res) await wakeDiscoveryWorker();
  } catch (e) {
    console.error("[discovery-contents-weekly] start failed:", String((e as Error)?.message || "").slice(0, 160));
  }
  return new Response("ok");
};

// 일요일 21:00 UTC = 월요일 06:00 KST
export const config: Config = { schedule: "0 21 * * 0" };
