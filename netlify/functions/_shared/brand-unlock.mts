import { kstToday } from "./affiliate-sale-period.mts";

/**
 * 브랜드 무료 이용 조건(2026-12-10).
 *
 * 멤버십(구독)을 없애고, 브랜드는 무료로 쓴다. 대신
 *   1. 어필리에이트 입점 신청을 운영자가 승인해야 대시보드를 쓸 수 있고(approved),
 *   2. 판매 중인 어필리에이트 상품이 UNLOCK_PRODUCTS 개 이상이어야
 *      인플루언서 · 콘텐츠 랭킹, 광고 레퍼런스, AI 리스트업의 전체 데이터가 열린다(unlocked).
 * 판매 중 = 삭제 안 됨 + status 'on_sale' + 오늘이 판매 기간 안. 상품을 내리면 다시 잠긴다.
 * 조회가 실패하면 잠근다(fail-closed).
 */
export const UNLOCK_PRODUCTS = 2;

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
    return { status, approved, onSale, unlocked: approved && onSale >= UNLOCK_PRODUCTS, need: UNLOCK_PRODUCTS };
  } catch (e) {
    console.warn("[brand-unlock] lookup failed:", (e as Error)?.message);
    return locked;
  }
}
