import { kstToday } from "./affiliate-sale-period.mts";

/**
 * 브랜드 무료 이용 조건.
 *
 * 멤버십(구독)을 없애고(2026-12-10), 브랜드는 무료로 쓴다.
 * 2026-12-11부터 상품 등록 조건을 없앴다 — 가입(입점 신청)을 운영자가 승인하면(approved)
 * 인플루언서 · 콘텐츠 랭킹, 광고 레퍼런스, AI 리스트업의 전체 데이터가 바로 열린다(unlocked).
 * 새 가입은 승인 전에는 로그인도 못 한다(business-auth). onSale 은 안내용으로만 남긴다.
 * 조회가 실패하면 잠근다(fail-closed).
 */
export const UNLOCK_PRODUCTS = 0;

export type BrandUnlock = { status: string; approved: boolean; onSale: number; unlocked: boolean; need: number };

export async function brandUnlock(db: any, username: string): Promise<BrandUnlock> {
  const clean = String(username || "").trim().toLowerCase().replace(/^biz\//, "");
  const locked: BrandUnlock = { status: "", approved: false, onSale: 0, unlocked: false, need: UNLOCK_PRODUCTS };
  if (!clean) return locked;
  try {
    const today = kstToday();
    const rows = (await db.sql`
      SELECT
        (SELECT status FROM affiliate_store_applications WHERE business_username = ${clean} LIMIT 1) AS status,
        (SELECT COUNT(*)::int FROM affiliate_store_products
          WHERE business_username = ${clean} AND deleted_at IS NULL AND status = 'on_sale'
            AND (sale_start_date IS NULL OR sale_start_date <= ${today}::date)
            AND (sale_end_date IS NULL OR sale_end_date >= ${today}::date)) AS on_sale
    `) as any[];
    const status = String(rows[0]?.status || "");
    const onSale = Number(rows[0]?.on_sale || 0);
    const approved = status === "approved";
    return { status, approved, onSale, unlocked: approved, need: UNLOCK_PRODUCTS };
  } catch (e) {
    console.warn("[brand-unlock] lookup failed:", (e as Error)?.message);
    return locked;
  }
}
