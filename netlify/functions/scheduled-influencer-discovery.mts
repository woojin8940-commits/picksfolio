import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { advanceDiscoveryRuns } from "./_shared/influencer-discovery-runs.mts";

/**
 * 인플루언서 발굴 수집 진행 (5분마다).
 *
 * 운영자가 수집을 시작해 놓고 화면을 닫아도, 해시태그 → 프로필 → 저장 단계가 끝까지 진행되게 한다.
 * 진행 중인 실행이 없으면 아무것도 하지 않는다.
 */
export default async () => {
  try {
    await advanceDiscoveryRuns(getDatabase());
  } catch {
    // 다음 차례에 다시 시도한다.
  }
  return new Response("ok");
};

export const config: Config = {
  schedule: "*/5 * * * *",
};
