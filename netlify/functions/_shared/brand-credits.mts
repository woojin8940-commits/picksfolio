/**
 * 브랜드 크레딧: 작업량만큼 차감한다.
 *   - 멤버십 브랜드: 결제 주기(결제일 ~ 다음 결제일)마다 등급 크레딧 지급(입문 300 · 스탠다드 1,000 · 프로 2,500, 예전 스타트 1,000 · 브랜드 2,500). 이월 없음.
 *   - 멤버십이 없는 브랜드: 처음 한 번 TRIAL_CREDITS(결과는 가려진 채로 체험).
 *   - 운영자는 차감하지 않는다.
 * 차감 기준(CREDIT_COSTS): 추천 인플루언서 1명 15(10명 = 150) · 참고 게시물 분석 20. '더 찾아보기'는 수집 1회 50 + 새로 찾은 인원(1명 15).
 * 리스트업은 시작할 때 최대치를 먼저 잡아 두고, 끝나면 실제로 찾은 인원으로 정산해 남는 만큼 돌려준다.
 */
export const MONTHLY_CREDITS = 1000;
/** 체험: 10명 리스트업 한 번(150). */
export const TRIAL_CREDITS = 150;
export const CREDIT_COSTS = {
  /** AI 리스트업 추천 인플루언서 1명(AI 판별 · 최근 게시물 3개 포함). */
  perInfluencer: 15,
  /** 참고 게시물 링크 분석 1회. */
  postRead: 20,
  /** '더 찾아보기'로 새로 수집할 때마다 기본 차감(찾은 인원과 상관없이). 찾은 인원은 1명 15 따로. 리스트업마다 뒤에서 하는 수집은 차감 없음. */
  moreRound: 50,
} as const;

/** 등급별 월 크레딧. 프로 · 브랜드 2,500, 입문 300, 그 밖의 브랜드 등급 1,000. */
export const creditsForTier = (tier: string | null | undefined) =>
  !tier ? 0 : tier === "brand_business" || tier === "brand_pro_v2" ? 2500 : tier === "brand_entry" ? 300 : MONTHLY_CREDITS;

/**
 * 결제 주기(멤버십 결제일 ~ 다음 결제일)마다 등급 크레딧을 새로 채운다(이월 없음).
 * 주기 중에 등급을 올리면 차이만큼 더 준다. 멤버십이 없으면 처음 한 번 체험 크레딧.
 */
/** 다음 달 1일 0시(한국 시각)를 UTC ISO 로. 무료로 열린 브랜드의 크레딧 주기 끝. */
const nextMonthKst = (now = Date.now()) => {
  const k = new Date(now + 9 * 3600_000);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() + 1, 1) - 9 * 3600_000).toISOString();
};

/**
 * opened: 데이터가 열린 브랜드(멤버십 구독자, 또는 2026-12-10부터 무료 — 입점 승인 + 판매 중 어필리에이트 상품 2개 이상).
 * 멤버십이 없어도 열려 있으면 매달(한국 시각 달력 기준) MONTHLY_CREDITS 를 채운다(이월 없음).
 */
export async function ensureCredits(db: any, owner: string, opened?: boolean): Promise<{ balance: number; periodEnd: string | null; member: boolean; monthly: number }> {
  const { brandQuotaStatus } = await import("./brand-quota.mts");
  const q = await brandQuotaStatus(owner).catch(() => null);
  const paid = Boolean(q?.tier);
  const grant = paid && q
    ? { tier: String(q.tier), end: q.cycle.end, monthly: creditsForTier(q.tier) }
    : opened ? { tier: "unlocked", end: nextMonthKst(), monthly: MONTHLY_CREDITS } : null;
  const member = Boolean(grant);
  const monthly = grant?.monthly || 0;
  const rows = (await db.sql`SELECT * FROM brand_credits WHERE owner = ${owner}`) as any[];
  const row = rows[0];
  if (grant) {
    const end = grant.end;
    const sameCycle = row?.period_end && Math.abs(new Date(row.period_end).getTime() - new Date(end).getTime()) < 60_000;
    if (!sameCycle) {
      const up = (await db.sql`
        INSERT INTO brand_credits (owner, balance, period_end, cycle_credits, updated_at) VALUES (${owner}, ${monthly}, ${end}, ${monthly}, NOW())
        ON CONFLICT (owner) DO UPDATE SET balance = ${monthly}, period_end = ${end}, cycle_credits = ${monthly}, updated_at = NOW()
        RETURNING balance, period_end
      `) as any[];
      await db.sql`INSERT INTO brand_credit_ledger (owner, delta, reason, ref, balance_after) VALUES (${owner}, ${monthly}, 'grant', ${grant.tier}, ${monthly})`;
      return { balance: Number(up[0].balance), periodEnd: up[0].period_end, member, monthly };
    }
    const given = Number(row.cycle_credits || 0);
    if (monthly > given) {
      const add = monthly - given;
      const up = (await db.sql`
        UPDATE brand_credits SET balance = balance + ${add}, cycle_credits = ${monthly}, updated_at = NOW() WHERE owner = ${owner} RETURNING balance, period_end
      `) as any[];
      await db.sql`INSERT INTO brand_credit_ledger (owner, delta, reason, ref, balance_after) VALUES (${owner}, ${add}, 'grant', ${`upgrade:${grant.tier}`}, ${Number(up[0].balance)})`;
      return { balance: Number(up[0].balance), periodEnd: up[0].period_end, member, monthly };
    }
    return { balance: Number(row.balance || 0), periodEnd: row.period_end, member, monthly };
  }
  if (!row || !row.trial_given) {
    const up = (await db.sql`
      INSERT INTO brand_credits (owner, balance, trial_given, updated_at) VALUES (${owner}, ${TRIAL_CREDITS}, true, NOW())
      ON CONFLICT (owner) DO UPDATE SET balance = brand_credits.balance + ${TRIAL_CREDITS}, trial_given = true, updated_at = NOW()
      RETURNING balance, period_end
    `) as any[];
    await db.sql`INSERT INTO brand_credit_ledger (owner, delta, reason, balance_after) VALUES (${owner}, ${TRIAL_CREDITS}, 'trial', ${Number(up[0].balance)})`;
    return { balance: Number(up[0].balance), periodEnd: null, member, monthly };
  }
  return { balance: Number(row?.balance || 0), periodEnd: row?.period_end || null, member, monthly };
}

/** 잔액이 충분하면 차감하고 true. 모자라면 false(아무것도 안 바꾼다). */
export async function spendCredits(db: any, owner: string, amount: number, reason: string, ref: string): Promise<boolean> {
  if (amount <= 0) return true;
  const rows = (await db.sql`
    UPDATE brand_credits SET balance = balance - ${amount}, updated_at = NOW()
    WHERE owner = ${owner} AND balance >= ${amount}
    RETURNING balance
  `) as any[];
  if (!rows[0]) return false;
  await db.sql`INSERT INTO brand_credit_ledger (owner, delta, reason, ref, balance_after) VALUES (${owner}, ${-amount}, ${reason}, ${ref}, ${Number(rows[0].balance)})`;
  return true;
}

/** 돌려주기(정산). */
export async function refundCredits(db: any, owner: string, amount: number, ref: string) {
  if (amount <= 0) return;
  const rows = (await db.sql`
    UPDATE brand_credits SET balance = balance + ${amount}, updated_at = NOW() WHERE owner = ${owner} RETURNING balance
  `) as any[];
  if (!rows[0]) return;
  await db.sql`INSERT INTO brand_credit_ledger (owner, delta, reason, ref, balance_after) VALUES (${owner}, ${amount}, 'refund', ${ref}, ${Number(rows[0].balance)})`;
}

/** 리스트업 시작 때 잡아 둘 크레딧(최대치). */
/** 리스트업 시작 때 잡아 두는 크레딧: 요청 인원 + 게시물 분석(뒤에서 하는 수집은 차감하지 않는다). */
export const listupReserve = (want: number, hasPost: boolean) => want * CREDIT_COSTS.perInfluencer + (hasPost ? CREDIT_COSTS.postRead : 0);

/**
 * 리스트업이 끝났을 때(완료 · 실패) 실제 작업량으로 정산한다. 운영자 리스트업은 건너뛴다.
 *   완료: 찾은 인원 × 1명 단가 + 게시물 분석 + '더 찾아보기'로 실제로 수집한 횟수(rounds) × 수집 단가
 *         (하루 수집 횟수를 넘겨 수집하지 못하면 수집 차감은 돌려준다)
 *   실패: 0 (전부 돌려준다)
 */
export async function settleListup(db: any, listupId: number) {
  const rows = (await db.sql`SELECT id, owner, status, post_url, result, credits_charged, more_rounds_paid, rounds FROM discovery_listups WHERE id = ${listupId}`) as any[];
  const l = rows[0];
  if (!l || String(l.owner).startsWith("operator:")) return;
  const result = typeof l.result === "string" ? JSON.parse(l.result || "{}") : l.result || {};
  const found = Array.isArray(result?.picks) ? result.picks.length : 0;
  const target = String(l.status) === "failed"
    ? 0
    : found * CREDIT_COSTS.perInfluencer + (l.post_url ? CREDIT_COSTS.postRead : 0) + Number(l.rounds || 0) * CREDIT_COSTS.moreRound;
  const charged = Number(l.credits_charged || 0);
  if (target === charged) return;
  // 한 번만 정산되게: 차감액을 먼저 맞춘다(동시에 두 번 돌아도 한쪽만 바꾼다).
  const fixed = (await db.sql`
    UPDATE discovery_listups SET credits_charged = ${target} WHERE id = ${listupId} AND credits_charged = ${charged} RETURNING id
  `) as any[];
  if (!fixed[0]) return;
  if (target < charged) await refundCredits(db, String(l.owner), charged - target, `listup:${listupId}`);
  else {
    const ok = await spendCredits(db, String(l.owner), target - charged, "listup", `listup:${listupId}`);
    // 잔액이 모자라 추가 차감을 못 하면 잡아 둔 만큼으로 끝낸다(결과는 그대로).
    if (!ok) await db.sql`UPDATE discovery_listups SET credits_charged = ${charged} WHERE id = ${listupId}`;
  }
}
