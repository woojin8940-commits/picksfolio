import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { wakeDiscoveryWorker } from "./_shared/discovery-worker.mts";

/**
 * 인플루언서 발굴 수집 진행 (5분마다).
 *
 * 운영자가 수집을 시작해 놓고 화면을 닫아도 끝까지 진행되도록, 진행 중인 수집이 있으면 백그라운드 작업을
 * 깨운다. 진행 중인 실행이 없으면 아무것도 하지 않는다.
 */
export default async () => {
  try {
    // 진행 중인 수집이 있으면 백그라운드 작업을 깨운다(일은 거기서 한다).
    const active = (await getDatabase().sql`
      SELECT COUNT(*)::int AS n FROM discovery_runs WHERE stage IN ('hashtags', 'profiles', 'classify', 'reels')
    `) as any[];
    if (Number(active[0]?.n)) await wakeDiscoveryWorker();
  } catch {
    // 다음 차례에 다시 시도한다.
  }
  return new Response("ok");
};

export const config: Config = {
  schedule: "*/5 * * * *",
};
