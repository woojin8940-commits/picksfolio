import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { startContentsRun } from "./_shared/discovery-contents.mts";
import { weeklySettings } from "./_shared/discovery-weekly.mts";
import { wakeDiscoveryWorker } from "./_shared/discovery-worker.mts";

/**
 * 콘텐츠 랭킹 주간 갱신 — 월요일 00~08시(KST) 사이 20분마다 확인해서, 인플루언서 주간 수집이 모두 끝나면
 * (또는 07:00 이 되면) 한 번만 시작한다. 주간 수집이 이미 최근 릴스를 받은 사람(6일 안)은 건너뛰고
 * 나머지 순위 대상의 최근 릴스를 받아 09:00 확정 전에 콘텐츠 랭킹을 채운다.
 * 주간 자동 수집(weekly.enabled)을 끄면 이것도 돌지 않는다.
 */
export default async () => {
  try {
    const db = getDatabase();
    const settings = await weeklySettings(db);
    if (!settings.enabled) return new Response("disabled");
    // 이번 주에 이미 시작했으면 그만.
    const started = (await db.sql`SELECT id FROM discovery_runs WHERE created_by = 'weekly-contents' AND created_at > NOW() - INTERVAL '12 hours' LIMIT 1`) as any[];
    if (started[0]) return new Response("already");
    // 인플루언서 주간 수집이 아직 돌고 있으면 기다린다(07:00 KST = 22:00 UTC 부터는 기다리지 않는다).
    // 주간 수집이 아직 시작 전이거나 돌고 있으면 기다린다(07:00 KST = 22:00 UTC 부터는 기다리지 않는다).
    const late = new Date().getUTCHours() >= 22;
    const weekly = (await db.sql`
      SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE stage IN ('hashtags', 'profiles', 'classify', 'reels'))::int AS active
      FROM discovery_runs WHERE kind = 'weekly' AND created_at > NOW() - INTERVAL '12 hours'
    `) as any[];
    if (!late && (!Number(weekly[0]?.total) || Number(weekly[0]?.active))) return new Response("waiting");
    const res = await startContentsRun(db, "weekly-contents", 2000, 8);
    if (res) await wakeDiscoveryWorker();
  } catch (e) {
    console.error("[discovery-contents-weekly] start failed:", String((e as Error)?.message || "").slice(0, 160));
  }
  return new Response("ok");
};

// 일요일 15:00~22:40 UTC = 월요일 00:00~07:40 KST, 20분마다
export const config: Config = { schedule: "*/20 15-22 * * 0" };
