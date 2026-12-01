import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { publishWeekly } from "./_shared/discovery-weekly.mts";

/** 인플루언서 발굴 — 매주 월요일 09:00(KST) 이번 주 순위 확정. */
export default async () => {
  try {
    await publishWeekly(getDatabase());
  } catch (e) {
    console.error("[discovery-publish] failed:", (e as Error)?.message);
  }
  return new Response("ok");
};

// 월요일 00:00 UTC = 월요일 09:00 KST
export const config: Config = { schedule: "0 0 * * 1" };
