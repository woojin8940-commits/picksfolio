import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { collectCafe24Inquiries, collectCafe24Sales, markCafe24Error } from "./_shared/ops-cafe24.mts";
import { enqueueJob } from "./_shared/ops-jobs.mts";

/**
 * 운영실 카페24 매출 수집 — 3시간마다 최근 3일을 다시 읽어 덮어쓴다(취소 · 반품 반영).
 * CS 모아보기(게시판 권한)를 켠 몰은 최근 7일 문의도 모아 AI 답변 초안을 맡긴다.
 * 호출할 때마다 액세스 토큰이 갱신되면서 refresh token 도 새로 받으므로, 2주 만료로 끊기지 않는다.
 */
export default async () => {
  const db = getDatabase();
  const rows = (await db.sql`
    SELECT business_username FROM ops_channel_connections
    WHERE channel = 'cafe24' AND method = 'oauth' AND status IN ('pending', 'active', 'error')
    ORDER BY last_collected_at NULLS FIRST LIMIT 100
  `) as Record<string, unknown>[];
  let ok = 0, failed = 0;
  for (const r of rows) {
    const business = String(r.business_username);
    try { await collectCafe24Sales(db, business, 3); ok++; }
    catch (e) { failed++; await markCafe24Error(db, business, e).catch(() => undefined); continue; }
    // CS 모아보기를 켠 몰이면 새 문의도 모으고, 새로 들어온 게 있으면 답변 초안을 맡긴다.
    try {
      const added = await collectCafe24Inquiries(db, business, 7);
      if (added > 0) await enqueueJob(db, business, "cs", {});
    } catch (e) {
      console.warn(`[ops-cafe24-collect] inquiries failed for one mall: ${e instanceof Error ? e.message : "error"}`);
    }
  }
  try { await db.sql`DELETE FROM cafe24_oauth_states WHERE expires_at < NOW() - INTERVAL '1 day'`; } catch { /* 다음에 다시 */ }
  console.log(`[ops-cafe24-collect] ok=${ok} failed=${failed}`);
};

export const config: Config = { schedule: "0 */3 * * *" };
