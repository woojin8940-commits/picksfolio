import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { randomBytes } from "node:crypto";
import { createPayoutRequest, kstToday, payoutSettings } from "./_shared/affiliate-payouts.mts";

/**
 * 브랜드 어필리에이트 정산: 신청 없이 자동(2026-12-10).
 *
 * 브랜드는 지급 신청을 하지 않는다. 매달 마지막 날 밤(한국 시간)에 그때까지 구매확정된 정산액으로
 * 브랜드마다 지급 건을 자동으로 만들고, 지급 예정일은 다음 달 10일(scheduledDateFor)이다.
 * 정산 정보(계좌)를 등록하지 않은 브랜드는 건너뛴다 — 금액은 지급 가능으로 남아 다음 달에 함께 나간다.
 * 인플루언서는 지금처럼 직접 신청한다.
 *
 * 매일 23:30(한국 시간)에 깨어나 "내일이 1일"인 날에만 일한다(크론으로 말일을 바로 지정할 수 없어서).
 * 같은 달에 두 번 돌아도 지급 가능 금액이 이미 신청에 묶여 있어 중복 지급 건이 생기지 않는다.
 */
const newId = () => `apr_${Date.now().toString(36)}${randomBytes(5).toString("hex")}`;

export default async () => {
  const tomorrow = kstToday(new Date(Date.now() + 86_400_000));
  if (!tomorrow.endsWith("-01")) return;

  const db = getDatabase();
  const settings = await payoutSettings(db);
  const brands = (await db.sql`
    SELECT business_username, bank_name, account_encrypted, account_last4, account_holder, holder_mismatch
    FROM affiliate_brand_payout_accounts
    WHERE submitted_at IS NOT NULL AND account_encrypted IS NOT NULL AND account_encrypted <> ''
  `) as any[];

  let created = 0;
  for (const b of brands) {
    try {
      const r = await createPayoutRequest(db, "brand", String(b.business_username), {
        legalName: "",
        bankName: b.bank_name,
        accountEncrypted: b.account_encrypted,
        accountLast4: b.account_last4,
        accountHolder: b.account_holder,
        holderMismatch: !!b.holder_mismatch,
      }, { id: newId(), minAmount: settings.minBrand });
      if (r.ok) created++;
    } catch (e: any) {
      console.error("[brand-auto-payout] failed", e?.code || e?.name || "");
    }
  }
  if (created > 0) {
    try {
      await db.sql`
        INSERT INTO affiliate_store_notifications (recipient_type, recipient, kind, title, body, link)
        VALUES ('operator', 'operator', 'payout_requested', '브랜드 정산 자동 지급 건이 만들어졌어요', ${`브랜드 ${created}곳 · 다음 달 10일 지급`}, '')
      `;
    } catch { /* 운영자 알림만 빠진다 */ }
  }
};

export const config: Config = {
  // 매일 14:30 UTC = 23:30 KST
  schedule: "30 14 * * *",
};
