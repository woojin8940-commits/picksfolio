import { getDatabase } from "@picks/netlify-database";
import { verifyDiscoveryWorker } from "./_shared/discovery-worker.mts";
import { advanceDiscoveryRuns } from "./_shared/influencer-discovery-runs.mts";
import { activeListups, advanceListups } from "./_shared/discovery-listup.mts";
import { cacheWantedMedia, checkContentCategories, pendingContentChecks, pendingMedia } from "./_shared/discovery-contents.mts";
import { advanceBrands, brandPipelineActive } from "./_shared/discovery-brands.mts";
import { advanceMega, megaActive } from "./_shared/discovery-mega.mts";

/**
 * 인플루언서 발굴 수집 진행(백그라운드, 최대 15분).
 *
 * 진행 중인 수집이 없어질 때까지(또는 13분까지) 20초 간격으로 단계를 넘긴다. 같은 실행을 두 작업이 동시에
 * 집지 않도록 advanceDiscoveryRuns 가 실행마다 잠근다. 깨우는 쪽이 여러 번 깨워도 안전하다.
 */
export default async (req: Request) => {
  const body = await req.text();
  if (body.length > 256 || !verifyDiscoveryWorker(body, req.headers.get("x-discovery-worker-signature"))) return;

  const db = getDatabase();
  const deadline = Date.now() + 13 * 60_000;
  while (Date.now() < deadline) {
    // 수집 진행과 AI 리스트업(브랜드 요청)을 함께 넘긴다.
    // 콘텐츠 랭킹 썸네일 · 영상 보관도 함께(인스타 주소가 막히기 전에).
    const [runs, listups, media, checks, brands, mega] = await Promise.allSettled([advanceDiscoveryRuns(db), advanceListups(db), cacheWantedMedia(db, 60_000), checkContentCategories(db, 60_000), advanceBrands(db), advanceMega(db)]);
    for (const r of [runs, listups, media, checks, brands, mega]) if (r.status === "rejected") console.error("[discovery-worker] advance failed:", (r.reason as Error)?.message);
    let active = 0;
    try {
      const rows = (await db.sql`
        SELECT COUNT(*)::int AS n FROM discovery_runs WHERE stage IN ('hashtags', 'profiles', 'classify', 'reels')
      `) as any[];
      active = Number(rows[0]?.n || 0);
    } catch {
      active = 0;
    }
    try {
      active += await activeListups(db);
      active += await pendingMedia(db);
      active += await pendingContentChecks(db);
      active += await brandPipelineActive(db);
      active += await megaActive(db);
    } catch {
      // 리스트업 표가 아직 없으면(배포 직후) 수집만 본다.
    }
    if (!active) break;
    await new Promise((r) => setTimeout(r, 12_000));
  }
};
