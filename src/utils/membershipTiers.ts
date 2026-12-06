/**
 * 멤버십 티어(플랜) 정의 — 화면 공용.
 *
 * 서버(netlify/functions/_shared/membership-billing.mts)의 티어·가격·라벨과 반드시 같은
 * 값을 유지한다.
 *
 * 지금 판매하는 플랜은 브랜드 계정 전용 세 등급이다(2026-12) — 스타터(49,000 · 월 인플루언서 15명 ·
 * 팀원 1명), 스탠다드(89,000 · 30명 · 팀원 3명 · 성과 집계 · Meta 부스팅), 프로(179,000 · 70명 · 팀원 5명).
 * 캠페인 등록 수는 제한하지 않는다. 엔터프라이즈는 별도 문의. 라이트 · 그로스는 예전 구독자 갱신용.
 * 관리자 계정 1개 · 리스트업 · 이력/성과 · 자동 디엠이 포함되고, 직원 좌석은 1석당
 * 49,000원으로 결제한 만큼 늘린다. 자동 디엠 플랜(5,900)은 판매를 종료했다(예전 구독자는 다음 결제일까지 이용).
 * 스탠다드(4,900) · AI 협업(6,900) · 프로(18,700)도 예전 구독 기록을 읽기 위해서만 남는다.
 *
 * 라이브 커머스 멤버십(별도 구독)은 판매를 종료했다 — 결제·구독 경로가 모두 없어졌으므로
 * 여기에도 플랜이 없다. 커머스(13,900) 티어는 예전 구독자의 등급 비교를 위해서만 남는다
 * (신규 판매 없음).
 *
 * 모든 가격은 부가세(VAT 10%) 포함 금액이다.
 */

export type MembershipTier =
  | 'standard' | 'standard_ai' | 'commerce' | 'pro' | 'brand_dm'
  | 'brand_campaign' | 'brand_growth'
  | 'brand_starter' | 'brand_standard' | 'brand_pro'
  | 'brand_start' | 'brand_business'
  | 'brand_entry' | 'brand_standard_v2' | 'brand_pro_v2';
/** 브랜드 멤버십 등급(예전 라이트 · 그로스 포함). 새로 파는 것은 NEW_SALE_TIERS. */
export type BrandPlanTier = 'brand_campaign' | 'brand_growth' | 'brand_starter' | 'brand_standard' | 'brand_pro' | 'brand_start' | 'brand_business' | 'brand_entry' | 'brand_standard_v2' | 'brand_pro_v2';
export const isBrandPlanTier = (t: unknown): t is BrandPlanTier =>
  t === 'brand_campaign' || t === 'brand_growth' || t === 'brand_starter' || t === 'brand_standard' || t === 'brand_pro' || t === 'brand_start' || t === 'brand_business' ||
  t === 'brand_entry' || t === 'brand_standard_v2' || t === 'brand_pro_v2';
/** 2026-12 3차 개편: 지금 판매하는 등급(입문 · 스탠다드 · 프로). 엔터프라이즈는 문의. */
export const NEW_SALE_TIERS: readonly BrandPlanTier[] = ['brand_entry', 'brand_standard_v2', 'brand_pro_v2'];

/**
 * 출시 혜택 코드 자릿수(숫자). 서버의 netlify/functions/_shared/membership-promo.mts
 * PROMO_CODE_LENGTH 와 같은 값을 유지한다.
 */
export const PROMO_CODE_LENGTH = 9;

export const STANDARD_PRICE = 4900;
export const STANDARD_AI_PRICE = 6900;
export const COMMERCE_PRICE = 13900;
export const PRO_PRICE = 18700;
/** 판매 종료된 브랜드 자동 디엠 플랜(예전 구독 기록용). */
export const BRAND_DM_PRICE = 5900;
/** 브랜드 라이트 멤버십 월 이용료(관리자 계정 1개 · 자동 디엠 포함). */
export const BRAND_CAMPAIGN_PRICE = 179000;
/** 브랜드 그로스 멤버십 월 이용료. */
export const BRAND_GROWTH_PRICE = 399000;
/** 2026-12 등급 월 이용료(부가세 포함). 서버 BRAND_PLAN_PRICE_KRW 와 같다. */
export const BRAND_STARTER_PRICE = 49000;
export const BRAND_STANDARD_PRICE = 89000;
export const BRAND_PRO_PRICE = 179000;
/** 2026-12 2차: 결제 금액(VAT 포함). 서버 BRAND_START_KRW · BRAND_BUSINESS_KRW 와 같다. */
export const BRAND_START_PRICE = 207900;
export const BRAND_BUSINESS_PRICE = 403700;
/** 2026-12 3차: 결제 금액(VAT 포함). 서버 BRAND_ENTRY_KRW 등과 같다. */
export const BRAND_ENTRY_PRICE = 53900;
export const BRAND_STANDARD_V2_PRICE = 107800;
export const BRAND_PRO_V2_PRICE = 217800;
/** 표시가(VAT 별도). */
export const BRAND_LIST_PRICE: Partial<Record<BrandPlanTier, number>> = { brand_start: 189000, brand_business: 367000, brand_entry: 49000, brand_standard_v2: 98000, brand_pro_v2: 198000 };
/** 매달 주는 AI 리스트업 크레딧. 서버 brand-credits 와 같다. */
export const BRAND_MONTHLY_CREDITS: Partial<Record<BrandPlanTier, number>> = { brand_start: 1000, brand_business: 2500, brand_entry: 300, brand_standard_v2: 1000, brand_pro_v2: 2500 };
export const BRAND_PLAN_PRICE: Record<BrandPlanTier, number> = {
  brand_campaign: BRAND_CAMPAIGN_PRICE,
  brand_growth: BRAND_GROWTH_PRICE,
  brand_starter: BRAND_STARTER_PRICE,
  brand_standard: BRAND_STANDARD_PRICE,
  brand_pro: BRAND_PRO_PRICE,
  brand_start: BRAND_START_PRICE,
  brand_business: BRAND_BUSINESS_PRICE,
  brand_entry: BRAND_ENTRY_PRICE,
  brand_standard_v2: BRAND_STANDARD_V2_PRICE,
  brand_pro_v2: BRAND_PRO_V2_PRICE,
};
/** 한도 "무제한" 값. 서버 UNLIMITED 와 같다. 이 값 이상이면 '무제한'으로 적는다. */
export const UNLIMITED = 100000;
/** 등급별 월 한도(캠페인 등록 수 · 인플루언서 수). 서버 BRAND_PLAN_LIMITS 와 같다. */
export const BRAND_PLAN_LIMITS: Record<BrandPlanTier, { campaigns: number; selected: number }> = {
  brand_campaign: { campaigns: UNLIMITED, selected: 15 },
  brand_growth: { campaigns: UNLIMITED, selected: 40 },
  brand_starter: { campaigns: UNLIMITED, selected: 15 },
  brand_standard: { campaigns: UNLIMITED, selected: 30 },
  brand_pro: { campaigns: UNLIMITED, selected: 70 },
  brand_start: { campaigns: UNLIMITED, selected: UNLIMITED },
  brand_business: { campaigns: UNLIMITED, selected: UNLIMITED },
  brand_entry: { campaigns: UNLIMITED, selected: UNLIMITED },
  brand_standard_v2: { campaigns: UNLIMITED, selected: UNLIMITED },
  brand_pro_v2: { campaigns: UNLIMITED, selected: UNLIMITED },
};
/** 등급에 처음부터 들어 있는 팀원(직원) 좌석. 서버 BRAND_PLAN_INCLUDED_SEATS 와 같다. */
export const BRAND_PLAN_INCLUDED_SEATS: Record<BrandPlanTier, number> = {
  brand_campaign: 0,
  brand_growth: 1,
  brand_starter: 1,
  brand_standard: 3,
  brand_pro: 5,
  brand_start: 1,
  brand_business: 4,
  brand_entry: 0,
  brand_standard_v2: 2,
  brand_pro_v2: 4,
};
/** 성과 집계 · Meta 부스팅을 쓸 수 있는 등급(스타터 제외). 서버 brandHasInsights 와 같다. */
export const brandHasInsights = (tier: unknown): boolean =>
  tier === 'brand_standard' || tier === 'brand_pro' || tier === 'brand_campaign' || tier === 'brand_growth' || tier === 'brand_start' || tier === 'brand_business' ||
  tier === 'brand_entry' || tier === 'brand_standard_v2' || tier === 'brand_pro_v2';
/** 브랜드 등급 이름. */
export const BRAND_TIER_NAME: Record<BrandPlanTier, string> = {
  brand_campaign: '라이트',
  brand_growth: '그로스',
  brand_starter: '스타터',
  brand_standard: '스탠다드',
  brand_pro: '프로',
  brand_start: '스타트',
  brand_business: '브랜드',
  brand_entry: '입문',
  brand_standard_v2: '스탠다드',
  brand_pro_v2: '프로',
};
/** 추가 구매(이번 결제 주기만). */
/** 직원 좌석 1석의 월 금액. */
export const BRAND_SEAT_PRICE = 49000;

export const TIER_PRICE: Record<MembershipTier, number> = {
  standard: STANDARD_PRICE,
  standard_ai: STANDARD_AI_PRICE,
  commerce: COMMERCE_PRICE,
  pro: PRO_PRICE,
  brand_dm: BRAND_DM_PRICE,
  brand_campaign: BRAND_CAMPAIGN_PRICE,
  brand_growth: BRAND_GROWTH_PRICE,
  brand_starter: BRAND_STARTER_PRICE,
  brand_standard: BRAND_STANDARD_PRICE,
  brand_pro: BRAND_PRO_PRICE,
  brand_start: BRAND_START_PRICE,
  brand_business: BRAND_BUSINESS_PRICE,
  brand_entry: BRAND_ENTRY_PRICE,
  brand_standard_v2: BRAND_STANDARD_V2_PRICE,
  brand_pro_v2: BRAND_PRO_V2_PRICE,
};

export const TIER_LABEL: Record<MembershipTier, string> = {
  standard: '스탠다드 멤버십',
  standard_ai: 'AI 협업 멤버십',
  commerce: '커머스 멤버십',
  pro: '프로 플랜',
  brand_dm: '자동 디엠 플랜',
  brand_campaign: '라이트 멤버십',
  brand_growth: '그로스 멤버십',
  brand_starter: '스타터 멤버십',
  brand_standard: '스탠다드 멤버십',
  brand_pro: '프로 멤버십',
  brand_start: '스타트 멤버십',
  brand_business: '브랜드 멤버십',
  brand_entry: '입문 멤버십',
  brand_standard_v2: '스탠다드 멤버십',
  brand_pro_v2: '프로 멤버십',
};

export const TIER_RANK: Record<MembershipTier, number> = {
  standard: 1,
  standard_ai: 2,
  commerce: 3,
  pro: 4,
  brand_dm: 5,
  brand_campaign: 6,
  brand_growth: 7,
  brand_starter: 8,
  brand_standard: 9,
  brand_pro: 10,
  brand_start: 11,
  brand_business: 12,
  brand_entry: 13,
  brand_standard_v2: 14,
  brand_pro_v2: 15,
};

/** 저장된 플랜 값을 현재 티어로 환산한다(과거 'live' 는 커머스로 취급). */
export const normalizeTier = (plan: unknown): MembershipTier | null => {
  if (
    plan === 'standard' || plan === 'standard_ai' || plan === 'commerce' || plan === 'pro' ||
    plan === 'brand_dm' || plan === 'brand_campaign' || plan === 'brand_growth' ||
    plan === 'brand_starter' || plan === 'brand_standard' || plan === 'brand_pro' ||
    plan === 'brand_start' || plan === 'brand_business' ||
    plan === 'brand_entry' || plan === 'brand_standard_v2' || plan === 'brand_pro_v2'
  ) {
    return plan;
  }
  if (plan === 'live') return 'commerce';
  return null;
};

/** 플랜이 required 티어 이상인지(= 해당 기능을 쓸 수 있는지). */
export const tierAtLeast = (plan: unknown, required: MembershipTier): boolean => {
  const tier = normalizeTier(plan);
  return !!tier && TIER_RANK[tier] >= TIER_RANK[required];
};

/** 멤버십이 활성이고 required 티어 이상인지. */
export const membershipCovers = (
  membership: { membership_active?: boolean; membership_plan?: unknown } | null | undefined,
  required: MembershipTier,
): boolean => !!membership?.membership_active && tierAtLeast(membership?.membership_plan, required);

