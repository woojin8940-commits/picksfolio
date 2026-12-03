import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { wakeDiscoveryWorker } from "./_shared/discovery-worker.mts";
import { activeListups } from "./_shared/discovery-listup.mts";
import { pendingContentChecks, pendingMedia } from "./_shared/discovery-contents.mts";
import { brandPipelineActive } from "./_shared/discovery-brands.mts";
import { megaActive } from "./_shared/discovery-mega.mts";
import { startDiscoveryRun } from "./_shared/influencer-discovery-runs.mts";
import { publishWeekly } from "./_shared/discovery-weekly.mts";
import { apifyConfigured } from "./_shared/influencer-discovery.mts";

const arr = (v: any) => (typeof v === "string" ? JSON.parse(v || "[]") : v || []);
const QUEUE_PARALLEL = 3;

/** 대기열 앞에서부터 수집을 시작한다(같은 카테고리가 진행 중이면 기다린다). 마지막 publish 는 모두 끝난 뒤. */
export async function drainQueue(db: any) {
  const rows = (await db.sql`SELECT value FROM discovery_settings WHERE key = 'queue'`) as any[];
  let queue: any[] = arr(rows[0]?.value);
  if (!queue.length || !apifyConfigured()) return;
  const active = (await db.sql`SELECT category_key, kind FROM discovery_runs WHERE stage IN ('hashtags', 'profiles', 'classify', 'reels')`) as any[];
  const busy = new Set(active.map((r) => String(r.category_key)));
  let running = active.filter((r) => String(r.kind) === "queue").length;
  const next: any[] = [];
  let stop = false;
  for (const item of queue) {
    if (stop) {
      next.push(item);
      continue;
    }
    if (item?.action === "publish") {
      // 앞의 수집이 모두 시작되고 끝났을 때만 확정한다.
      if (next.length || active.length) next.push(item);
      else await publishWeekly(db);
      continue;
    }
    const key = String(item?.category || "");
    if (!key || busy.has(key) || running >= QUEUE_PARALLEL) {
      if (key) next.push(item);
      continue;
    }
    const cat = (await db.sql`SELECT hashtags, keywords FROM discovery_categories WHERE key = ${key}`) as any[];
    if (!cat[0]) continue;
    try {
      await startDiscoveryRun(db, {
        categoryKey: key,
        hashtags: arr(cat[0].hashtags).slice(0, 30),
        keywords: arr(cat[0].keywords).slice(0, 30),
        resultsLimit: Number(item.resultsLimit) || 30,
        maxProfiles: Number(item.maxProfiles) || 0,
        createdBy: "queue",
        kind: "queue",
      });
      busy.add(key);
      running += 1;
    } catch (e) {
      // 사용 한도 등으로 시작하지 못하면 남겨 두고 다음 차례에 다시 시도한다.
      console.error("[discovery] queue start failed", key, String((e as Error)?.message || "").slice(0, 120));
      next.push(item);
      stop = true;
    }
  }
  queue = next;
  await db.sql`UPDATE discovery_settings SET value = ${JSON.stringify(queue)}::jsonb, updated_at = NOW() WHERE key = 'queue'`;
}

/**
 * 인플루언서 발굴 수집 진행 (5분마다).
 *
 * 운영자가 수집을 시작해 놓고 화면을 닫아도 끝까지 진행되도록, 진행 중인 수집이 있으면 백그라운드 작업을
 * 깨운다. 진행 중인 실행이 없으면 아무것도 하지 않는다.
 */
export default async () => {
  try {
    try {
      await drainQueue(getDatabase());
    } catch (e) {
      console.error("[discovery] queue failed", String((e as Error)?.message || "").slice(0, 120));
    }
    // 진행 중인 수집이 있으면 백그라운드 작업을 깨운다(일은 거기서 한다).
    const active = (await getDatabase().sql`
      SELECT COUNT(*)::int AS n FROM discovery_runs WHERE stage IN ('hashtags', 'profiles', 'classify', 'reels')
    `) as any[];
    let listups = 0;
    try {
      listups = (await activeListups(getDatabase())) + (await pendingMedia(getDatabase())) + (await pendingContentChecks(getDatabase())) + (await brandPipelineActive(getDatabase()).catch(() => 0)) + (await megaActive(getDatabase()).catch(() => 0));
    } catch {
      listups = 0;
    }
    if (Number(active[0]?.n) || listups) await wakeDiscoveryWorker();
  } catch {
    // 다음 차례에 다시 시도한다.
  }
  return new Response("ok");
};

export const config: Config = {
  schedule: "*/5 * * * *",
};
