/**
 * Recurring billing for the paid memberships (스탠다드 / AI 협업 / 커머스 / 프로).
 *
 * The memberships are true monthly subscriptions. Each member pays on the anniversary
 * of the day they subscribed (가입일 기준): subscribe on the 8th → next charge on
 * the 8th of the following month, and so on.
 *
 * The flow has two halves that share this module:
 *   1. On subscribe (`api-billing-issue`), the first month is charged immediately
 *      against the freshly issued PortOne billing key, anchoring the billing day.
 *   2. A daily scheduler (`scheduled-membership-billing`) finds every subscription
 *      whose next billing day has arrived and charges it again, rolling the date
 *      forward by one month on success.
 *
 * Money lives in ₩ (the membership price); there are no credits here.
 */

// 브랜드(기업) 계정 전용 멤버십은 두 등급이다(엔터프라이즈는 별도 문의 · 운영자 부여).
//   · 'brand_campaign' = 라이트(월 179,000원) — 월 캠페인 2건 · 선정 인플루언서 20명
//   · 'brand_growth'   = 그로스(월 399,000원) — 월 캠페인 5건 · 선정 인플루언서 50명
// 둘 다 관리자 계정 1개 · 리스트업 · 캠페인 이력/성과 · 자동 디엠이 포함되고, 직원 좌석은
// 등급과 상관없이 1석당 월 49,000원으로 결제한 만큼 늘린다(brand-seats). 한도를 넘으면
// 캠페인 · 선정 인원을 추가 구매한다(brand-quota). 키 이름 brand_campaign 은 예전
// "정액제" 구독 기록을 그대로 라이트로 읽기 위해 유지한다.
//
// 'brand_dm'(자동 디엠 플랜, 월 5,900원)은 판매를 종료했다 — 정액제에 자동 디엠이 포함되기
// 때문이다. 예전 구독자는 다음 결제일까지 그대로 쓰고, 그날 청구 없이 끝난다. 스탠다드 ·
// AI 협업 · 커머스 · 프로도 예전 구독 기록을 읽기 위해서만 남는다.
//
// 2026-12 개편: 브랜드가 직접 운영하는 캠페인 도구에 맞춰 세 등급으로 바꿨다(엔터프라이즈는 문의).
//   · 'brand_starter'  = 스타터(월 49,000원)  — 월 인플루언서 15명 · 팀원 1명
//   · 'brand_standard' = 스탠다드(월 89,000원) — 월 인플루언서 30명 · 팀원 3명 · 성과 집계 · Meta 부스팅
//   · 'brand_pro'      = 프로(월 179,000원)   — 월 인플루언서 70명 · 팀원 5명 · 성과 집계 · Meta 부스팅
// 캠페인 등록 수는 제한하지 않는다(2026-12).
// 라이트(brand_campaign) · 그로스(brand_growth)는 새로 판매하지 않는다. 예전 구독자는 그대로 갱신된다.
//
// 2026-12 2차 개편: 두 등급 + 엔터프라이즈(문의). 표시가는 VAT 별도, 결제는 VAT 10% 를 더한 금액.
//   · 'brand_start'    = 스타트(월 189,000원 + VAT = 207,900원) — 대표 + 팀원 1명 · AI 리스트업 월 1,000 크레딧
//   · 'brand_business' = 브랜드(월 367,000원 + VAT = 403,700원) — 대표 + 팀원 4명(5명) · 월 2,500 크레딧
// 기능 제한 없음(성과 집계 · Meta 부스팅 포함), 캠페인 · 캠페인 인플루언서 무제한.
// 스타터 · 스탠다드 · 프로는 새로 판매하지 않는다. 예전 구독자는 예전 금액으로 그대로 갱신된다.
//
// 2026-12 3차 개편(12/6): 문턱을 낮춘 세 등급 + 엔터프라이즈(문의). 표시가 VAT 별도, 결제는 VAT 10% 포함.
//   · 'brand_entry'       = 입문(월 49,000원 + VAT = 53,900원)     — 대표 1명 · AI 리스트업 월 300 크레딧
//   · 'brand_standard_v2' = 스탠다드(월 98,000원 + VAT = 107,800원) — 대표 + 팀원 2명 · 월 1,000 크레딧
//   · 'brand_pro_v2'      = 프로(월 198,000원 + VAT = 217,800원)    — 대표 + 팀원 4명 · 월 2,500 크레딧
// 기능 제한 없음, 등급 차이는 크레딧과 사용 인원뿐. 스타트 · 브랜드는 새로 판매하지 않고 예전 구독자는 그대로 갱신된다.
// (1차 개편의 brand_standard · brand_pro 와 키가 다르다 — 예전 구독자의 금액이 바뀌지 않게 새 키를 쓴다.)
export type MembershipTier =
  | 'standard' | 'standard_ai' | 'commerce' | 'pro' | 'brand_dm'
  | 'brand_campaign' | 'brand_growth'
  | 'brand_starter' | 'brand_standard' | 'brand_pro'
  | 'brand_start' | 'brand_business'
  | 'brand_entry' | 'brand_standard_v2' | 'brand_pro_v2'

/** 브랜드 멤버십 등급(예전 등급 포함). */
export type BrandPlanTier = 'brand_campaign' | 'brand_growth' | 'brand_starter' | 'brand_standard' | 'brand_pro' | 'brand_start' | 'brand_business' | 'brand_entry' | 'brand_standard_v2' | 'brand_pro_v2'
export const BRAND_PLAN_TIERS: readonly BrandPlanTier[] = ['brand_campaign', 'brand_growth', 'brand_starter', 'brand_standard', 'brand_pro', 'brand_start', 'brand_business', 'brand_entry', 'brand_standard_v2', 'brand_pro_v2']

/** 지금 새로 구독할 수 있는 등급. */
export const NEW_SALE_TIERS: readonly BrandPlanTier[] = ['brand_entry', 'brand_standard_v2', 'brand_pro_v2']
export const isNewSaleTier = (tier: unknown): tier is BrandPlanTier => NEW_SALE_TIERS.includes(tier as BrandPlanTier)

/** 정기결제를 이어 가는 티어(예전 라이트 · 그로스 구독자 포함). */
export const SELLABLE_TIERS: readonly MembershipTier[] = BRAND_PLAN_TIERS
export const isBrandPlanTier = (tier: unknown): tier is BrandPlanTier =>
  BRAND_PLAN_TIERS.includes(tier as BrandPlanTier)

/** 등급별 월 이용료(관리자 계정 1개 포함)와 직원 좌석 1석 금액. 부가세 포함. */
export const BRAND_CAMPAIGN_BASE_KRW = 179000
export const BRAND_GROWTH_BASE_KRW = 399000
export const BRAND_STARTER_KRW = 49000
export const BRAND_STANDARD_KRW = 89000
export const BRAND_PRO_KRW = 179000
/** 2026-12 2차: 결제 금액(VAT 포함). 표시가는 189,000 · 367,000(VAT 별도). */
export const BRAND_START_KRW = 207900
export const BRAND_BUSINESS_KRW = 403700
/** 2026-12 3차: 결제 금액(VAT 포함). 표시가는 49,000 · 98,000 · 198,000(VAT 별도). */
export const BRAND_ENTRY_KRW = 53900
export const BRAND_STANDARD_V2_KRW = 107800
export const BRAND_PRO_V2_KRW = 217800
export const BRAND_PLAN_PRICE_KRW: Record<BrandPlanTier, number> = {
  brand_campaign: BRAND_CAMPAIGN_BASE_KRW,
  brand_growth: BRAND_GROWTH_BASE_KRW,
  brand_starter: BRAND_STARTER_KRW,
  brand_standard: BRAND_STANDARD_KRW,
  brand_pro: BRAND_PRO_KRW,
  brand_start: BRAND_START_KRW,
  brand_business: BRAND_BUSINESS_KRW,
  brand_entry: BRAND_ENTRY_KRW,
  brand_standard_v2: BRAND_STANDARD_V2_KRW,
  brand_pro_v2: BRAND_PRO_V2_KRW,
}
export const BRAND_SEAT_PRICE_KRW = 49000
/** 등급에 처음부터 들어 있는 직원 좌석(결제하지 않는다). 그로스는 1석. */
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
}

/** 한도 "무제한"을 나타내는 값. 화면은 이 값 이상이면 '무제한'으로 적는다. */
export const UNLIMITED = 100000

/**
 * 등급별 월 한도. 결제 주기마다 다시 채워지고 남은 것은 넘어가지 않는다.
 *   · campaigns = 이번 주기에 등록한 캠페인 수
 *   · selected  = 이번 주기에 캠페인에 넣은 인플루언서 수(직접 추가 · 픽스폴리오 리스트업 선정)
 * 예전 등급(라이트 · 그로스)은 캠페인 제한이 없고, 선정 인원만 센다.
 */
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
}

/** 성과 집계(캠페인 이력의 게시물 지표) · Meta 부스팅을 쓸 수 있는 등급. 스타터는 빠진다. */
export const brandHasInsights = (tier: unknown): boolean =>
  tier === 'brand_standard' || tier === 'brand_pro' || tier === 'brand_campaign' || tier === 'brand_growth' || tier === 'brand_start' || tier === 'brand_business' ||
  tier === 'brand_entry' || tier === 'brand_standard_v2' || tier === 'brand_pro_v2'

/** 한도 추가 구매. 그 결제 주기 안에서만 쓴다. */
export const ADDON_SELECTED_UNIT = 10 // 선정 인플루언서 10명 묶음
export const ADDON_SELECTED_PRICE_KRW = 49000 // 10명당
export type BrandAddonKind = 'campaign' | 'selected'
/** 한 번에 늘릴 수 있는 직원 좌석 수(오입력 방지용). 여러 번 나눠 사면 제한 없이 늘어난다. */
export const MAX_SEATS_PER_PURCHASE = 50

/** 브랜드 멤버십 월 청구액 = 등급 이용료 + 직원 좌석 수 × 좌석 금액. */
export const brandMonthlyKrw = (tier: BrandPlanTier, extraSeats: number): number =>
  BRAND_PLAN_PRICE_KRW[tier] + Math.max(0, Math.trunc(extraSeats || 0)) * BRAND_SEAT_PRICE_KRW

/** 라이트 기준 월 청구액(예전 호출부 호환). */
export const brandCampaignMonthlyKrw = (extraSeats: number): number => brandMonthlyKrw('brand_campaign', extraSeats)

/** 정기결제를 계속 이어 가는 티어. 그 밖의 예전 티어는 다음 결제일에 청구 없이 끝난다. */
export const isSellableTier = (tier: unknown): boolean =>
  SELLABLE_TIERS.includes(tier as MembershipTier)

/**
 * 라이브 커머스 멤버십(별도 구독)은 판매를 종료했다 — 결제·구독·정기청구 경로가
 * 모두 없어졌으므로 여기에도 플랜이 없다. 커머스(13,900) 티어는 예전 구독자의
 * 등급 비교를 위해서만 남는다(신규 판매 없음).
 */

// Keep these in sync with the prices shown in src/components/MembershipPlan.tsx.
// 표시가는 모두 부가세(VAT 10%) 포함 금액이다 — 결제도 이 금액 그대로 청구한다.
export const TIER_PRICE_KRW: Record<MembershipTier, number> = {
  standard: 4900,
  standard_ai: 6900,
  commerce: 13900,
  pro: 18700,
  brand_dm: 5900,
  brand_campaign: BRAND_CAMPAIGN_BASE_KRW,
  brand_growth: BRAND_GROWTH_BASE_KRW,
  brand_starter: BRAND_STARTER_KRW,
  brand_standard: BRAND_STANDARD_KRW,
  brand_pro: BRAND_PRO_KRW,
  brand_start: BRAND_START_KRW,
  brand_business: BRAND_BUSINESS_KRW,
  brand_entry: BRAND_ENTRY_KRW,
  brand_standard_v2: BRAND_STANDARD_V2_KRW,
  brand_pro_v2: BRAND_PRO_V2_KRW,
}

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
}

/** Normalise a stored plan value to a billable tier, or null if it isn't one.
 * Legacy 'live' installs map to the current 'commerce' tier. */
export const normalizeTier = (plan: unknown): MembershipTier | null => {
  if (
    plan === 'standard' || plan === 'standard_ai' || plan === 'commerce' || plan === 'pro' ||
    plan === 'brand_dm' || plan === 'brand_campaign' || plan === 'brand_growth' ||
    plan === 'brand_starter' || plan === 'brand_standard' || plan === 'brand_pro' ||
    plan === 'brand_start' || plan === 'brand_business' ||
    plan === 'brand_entry' || plan === 'brand_standard_v2' || plan === 'brand_pro_v2'
  ) {
    return plan
  }
  if (plan === 'live') return 'commerce'
  return null
}

/**
 * 라이브 커머스를 쓸 수 있는 상태인지 — 레거시 판정 전용.
 * 라이브 커머스 멤버십은 판매를 종료했으므로 새로 통과하는 경로는 없고,
 * 예전에 결제한 기록(live_plan_active) 또는 예전 커머스(구 'live') 멤버십을
 * 유지 중인 기존 구독자만 true 가 된다. 그 밖에는 모두 차단된다(fail-closed).
 */
export const hasLiveCommerceAccess = (
  record:
    | {
        membership_active?: boolean
        membership_plan?: unknown
        live_plan_active?: boolean
      }
    | null
    | undefined,
): boolean => {
  if (!record) return false
  if (record.live_plan_active) return true
  return Boolean(record.membership_active) && normalizeTier(record.membership_plan) === 'commerce'
}

/**
 * 티어 포함 관계. 상위 티어는 하위 티어의 기능을 모두 포함한다.
 *   standard  ⊂ standard_ai(AI 협업) ⊂ commerce(커머스) ⊂ pro(프로)
 * 프로 플랜만 디엠 자동화를 사용할 수 있다(featureTiers.dmAutomation).
 */
export const TIER_RANK: Record<MembershipTier, number> = {
  standard: 1,
  standard_ai: 2,
  commerce: 3,
  pro: 4,
  // 예전 어느 플랜에서든 자동 디엠 플랜으로 옮겨 갈 수 있어야 하므로 가장 위에 둔다
  // (api-billing-issue 는 같거나 낮은 티어로의 재구독을 막는다). 기능을 여닫는 데는
  // 등급을 쓰지 않는다 — 자동 디엠 판정은 dm-automation-access 가 플랜 이름으로 한다.
  brand_dm: 5,
  // 자동 디엠 플랜 구독자도 정액제로 옮겨 갈 수 있어야 하므로 그 위에 둔다.
  brand_campaign: 6,
  brand_growth: 7,
  // 2026-12 등급. 예전 플랜 구독자도 옮겨 올 수 있게 그 위에 둔다(브랜드 등급끼리는 등급 변경으로 처리).
  brand_starter: 8,
  brand_standard: 9,
  brand_pro: 10,
  brand_start: 11,
  brand_business: 12,
  brand_entry: 13,
  brand_standard_v2: 14,
  brand_pro_v2: 15,
}

/** `plan` 이 `required` 티어 이상인지(= 해당 기능을 쓸 수 있는지). */
export const tierAtLeast = (plan: unknown, required: MembershipTier): boolean => {
  const tier = normalizeTier(plan)
  if (!tier) return false
  return TIER_RANK[tier] >= TIER_RANK[required]
}

// After this many consecutive failed charge attempts the subscription is paused
// (membership_active → false). The member can re-subscribe to register a new card.
export const MAX_BILLING_FAILURES = 3

// ── Anniversary date math ────────────────────────────────────────────────────
/**
 * Add `months` calendar months to an ISO timestamp, preserving the day-of-month
 * where possible and clamping to the last day of shorter months (e.g. Jan 31 →
 * Feb 28, Aug 31 → Sep 30). Returns an ISO string at the same UTC time-of-day.
 *
 * 매월 청구(1개월)와 출시 혜택 무료 기간(6개월)이 같은 날짜 계산을 쓴다 — 무료
 * 기간은 "첫 청구일을 6개월 뒤로 미룬 구독"이므로, 그 뒤의 매월 청구가 같은
 * 날짜에 이어지려면 두 계산이 어긋나지 않아야 한다.
 */
export const addMonths = (fromIso: string, months: number): string => {
  const base = new Date(fromIso)
  const step = Math.trunc(months)
  const year = base.getUTCFullYear()
  const month = base.getUTCMonth()
  const day = base.getUTCDate()

  // Last day of the target month (day 0 = last day of the preceding month in JS).
  const lastDayOfTarget = new Date(Date.UTC(year, month + step + 1, 0)).getUTCDate()
  const targetDay = Math.min(day, lastDayOfTarget)

  const next = new Date(base)
  next.setUTCFullYear(year, month + step, targetDay)
  return next.toISOString()
}

/** Add one calendar month — the monthly billing anniversary step. */
export const addOneMonth = (fromIso: string): string => addMonths(fromIso, 1)

/** True when `dueIso` is now or in the past (the charge is due). */
export const isDue = (dueIso: string | null | undefined, now: Date): boolean => {
  if (!dueIso) return false
  const due = new Date(dueIso).getTime()
  return Number.isFinite(due) && due <= now.getTime()
}

// ── PortOne billing-key charge ───────────────────────────────────────────────
// storeId is the public PortOne V2 identifier (same one the browser SDK uses);
// the API secret is server-only.

const PORTONE_API_BASE = 'https://api.portone.io'
const PORTONE_STORE_ID = 'store-1e85edf9-8f37-490c-9419-5a1f15db9ab5'

const asciiSafe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'user'
const sdkCustomerId = (s: string) => s.replace(/[^\x00-\x7F]/g, (ch) => `_${(ch.codePointAt(0) ?? 0).toString(36)}`)

const ownerName = (username: string) =>
  String(username || '').trim().toLowerCase().replace(/^biz\//, '')

const ownedByAccount = (customerId: unknown, username: string): boolean => {
  const base = ownerName(username)
  if (!base) return false
  const actual = String(customerId || '').trim().toLowerCase()
  if (!actual) return false
  return actual === asciiSafe(base) || actual === sdkCustomerId(base)
}

export type MembershipChargePending = {
  paymentId: string
  billingKey: string
  tier: MembershipTier
  // 결제 주기 중간의 즉시 청구: 'seats' 직원 좌석 일할, 'upgrade' 등급 올리기 차액 일할,
  // 'addon' 캠페인 · 선정 인원 추가 구매.
  kind: 'initial' | 'recurring' | 'seats' | 'upgrade' | 'addon'
  startedAt: string
  scheduledDate?: string
  method?: 'card' | 'easypay'
  /** 이번 청구 금액. 없으면 티어 정가(예전 기록). */
  amountKrw?: number
  /** 정액제: recurring 은 이번 달 직원 좌석 수, seats 는 새로 늘리는 좌석 수. */
  seats?: number
  /** upgrade: 올라갈 등급. */
  toTier?: MembershipTier
  /** addon: 추가 구매 종류와 수량(캠페인 건수 · 선정 인원 수). */
  addonKind?: 'campaign' | 'selected'
  addonQty?: number
}

/** 청구 기록에 적힌 금액(없으면 티어 정가). */
export const pendingChargeAmount = (pending: MembershipChargePending): number =>
  Number.isInteger(pending.amountKrw) && (pending.amountKrw as number) > 0
    ? (pending.amountKrw as number)
    : TIER_PRICE_KRW[pending.tier]

export const verifyMembershipBillingKey = async (username: string, billingKey: string): Promise<boolean | null> => {
  const apiSecret = process.env.PORTONE_V2_API_SECRET
  if (!apiSecret) return null
  try {
    const res = await fetch(`${PORTONE_API_BASE}/billing-keys/${encodeURIComponent(billingKey)}?storeId=${encodeURIComponent(PORTONE_STORE_ID)}`, {
      headers: { Authorization: `PortOne ${apiSecret}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 404) return false
    if (!res.ok) return null
    const info = await res.json() as any
    return info?.status === 'ISSUED' && info?.billingKey === billingKey &&
      info?.storeId === PORTONE_STORE_ID && ownedByAccount(info?.customer?.id, username)
  } catch {
    return null
  }
}

type ChargeResult = { success: boolean; uncertain?: boolean; paymentId: string; amountKrw: number; error?: string }

const readCharge = async (
  apiSecret: string,
  paymentId: string,
  username: string,
  billingKey: string,
  amountKrw: number,
): Promise<'paid' | 'failed' | 'missing' | 'unknown'> => {
  try {
    const res = await fetch(`${PORTONE_API_BASE}/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `PortOne ${apiSecret}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 404) return 'missing'
    if (!res.ok) return 'unknown'
    const payment = await res.json() as any
    if (payment?.id !== paymentId || payment?.storeId !== PORTONE_STORE_ID ||
      payment?.currency !== 'KRW' || payment?.amount?.total !== amountKrw ||
      !ownedByAccount(payment?.customer?.id, username) ||
      (payment?.billingKey && payment.billingKey !== billingKey)) return 'unknown'
    if (payment.status === 'PAID') return 'paid'
    if (payment.status === 'FAILED' || payment.status === 'CANCELLED') return 'failed'
    return 'unknown'
  } catch {
    return 'unknown'
  }
}

export const readMembershipCharge = async (
  pending: MembershipChargePending,
  username: string,
): Promise<'paid' | 'failed' | 'missing' | 'unknown'> => {
  const apiSecret = process.env.PORTONE_V2_API_SECRET
  if (!apiSecret) return 'unknown'
  return readCharge(
    apiSecret,
    pending.paymentId,
    username,
    pending.billingKey,
    pendingChargeAmount(pending),
  )
}

/**
 * Charge one month of a membership against its stored PortOne billing key. Used
 * for both the first charge on subscribe and the recurring monthly charges.
 * Returns the verified paymentId on success; fails softly so the caller decides
 * whether to retry (scheduler) or surface the error (subscribe).
 */
export const chargeMembershipBillingKey = async (
  username: string,
  billingKey: string,
  tier: MembershipTier,
  paymentId: string,
  options: { amountKrw?: number; orderName?: string } = {},
): Promise<ChargeResult> => {
  const apiSecret = process.env.PORTONE_V2_API_SECRET
  const amountKrw = Number.isInteger(options.amountKrw) && (options.amountKrw as number) > 0
    ? (options.amountKrw as number)
    : TIER_PRICE_KRW[tier]
  if (!apiSecret) return { success: false, paymentId, amountKrw, error: '결제 설정이 완료되지 않았습니다.' }
  const before = await readCharge(apiSecret, paymentId, username, billingKey, amountKrw)
  if (before === 'paid') return { success: true, paymentId, amountKrw }
  if (before === 'failed') return { success: false, paymentId, amountKrw, error: '결제에 실패했습니다.' }
  try {
    await fetch(
      `${PORTONE_API_BASE}/payments/${encodeURIComponent(paymentId)}/billing-key`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `PortOne ${apiSecret}`,
        },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          billingKey,
          storeId: PORTONE_STORE_ID,
          orderName: options.orderName || `픽스폴리오 ${TIER_LABEL[tier]} 월 구독료`,
          customer: { id: asciiSafe(username) },
          amount: { total: amountKrw },
          currency: 'KRW',
        }),
      },
    )
    const after = await readCharge(apiSecret, paymentId, username, billingKey, amountKrw)
    if (after === 'paid') return { success: true, paymentId, amountKrw }
    if (after === 'failed') {
      return { success: false, paymentId, amountKrw, error: '결제에 실패했습니다. 결제 수단을 확인해 주세요.' }
    }
    return { success: false, uncertain: true, paymentId, amountKrw, error: '결제 결과를 확인할 수 없습니다.' }
  } catch {
    const after = await readCharge(apiSecret, paymentId, username, billingKey, amountKrw)
    if (after === 'paid') return { success: true, paymentId, amountKrw }
    if (after === 'failed') return { success: false, paymentId, amountKrw, error: '결제에 실패했습니다.' }
    return { success: false, uncertain: true, paymentId, amountKrw, error: '결제 결과를 확인할 수 없습니다.' }
  }
}

// ── 카드(나이스정보통신) 정기결제 빌링키 발급 (수기/키인) ─────────────────────────
// NICE V2 는 브라우저 SDK(requestIssueBillingKey)로 카드 빌링키를 발급할 수 없고
// (간편결제만 지원), 카드 정기결제는 REST API `POST /billing-keys` 수기(키인) 방식만
// 지원한다 — PortOne V2 NICE 문서 기준. 카드 정보를 서버에서 PortOne 으로 전달해
// 빌링키를 발급받고, 이후에는 발급된 빌링키로 매월 자동결제한다(카드 정보는 저장하지 않음).
//
// 카드 정기결제 채널(정기결제 전용 MID)은 일반결제(단건) 채널과 다르다. PortOne 실연동 승인으로
// 발급된 나이스정보통신 정기결제(수기/키인) 전용 채널(MID IM0029309m)의 채널 키를 사용한다.
// 채널 키는 브라우저에도 공개되는 식별자이며(시크릿 아님 — 서버 전용 값은 PORTONE_V2_API_SECRET),
// 환경변수 PORTONE_NICE_BILLING_CHANNEL_KEY 로 재정의할 수 있다.
const PORTONE_NICE_BILLING_CHANNEL_KEY =
  process.env.PORTONE_NICE_BILLING_CHANNEL_KEY?.trim() ||
  'channel-key-e5f534a5-d7a5-46de-8c92-2528d5e49e02'

export const isNiceCardBillingConfigured = () => !!PORTONE_NICE_BILLING_CHANNEL_KEY

export interface NiceCardCredential {
  number: string // 카드번호 (숫자만)
  expiryYear: string // 'YY'
  expiryMonth: string // 'MM'
  birthOrBusinessRegistrationNumber: string // 생년월일 6자리(개인) 또는 사업자등록번호 10자리
  passwordTwoDigits: string // 카드 비밀번호 앞 2자리
}

export const issueNiceCardBillingKey = async (
  username: string,
  card: NiceCardCredential,
): Promise<{ ok: true; billingKey: string } | { ok: false; error: string }> => {
  const apiSecret = process.env.PORTONE_V2_API_SECRET
  const channelKey = PORTONE_NICE_BILLING_CHANNEL_KEY
  if (!apiSecret) return { ok: false, error: '결제 설정이 완료되지 않았습니다.' }
  if (!channelKey)
    return {
      ok: false,
      error: '카드 정기결제(빌링) 채널이 아직 연결되지 않았습니다. 관리자에게 문의해 주세요.',
    }

  try {
    const res = await fetch(`${PORTONE_API_BASE}/billing-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `PortOne ${apiSecret}` },
      body: JSON.stringify({
        storeId: PORTONE_STORE_ID,
        channelKey,
        customer: { id: asciiSafe(username) },
        method: {
          card: {
            credential: {
              number: card.number,
              expiryYear: card.expiryYear,
              expiryMonth: card.expiryMonth,
              birthOrBusinessRegistrationNumber: card.birthOrBusinessRegistrationNumber,
              passwordTwoDigits: card.passwordTwoDigits,
            },
          },
        },
      }),
    })
    const data = (await res.json().catch(() => ({}))) as any
    if (!res.ok) {
      return { ok: false, error: data?.message || `카드 등록 실패 (${res.status})` }
    }
    const billingKey: string | undefined = data?.billingKeyInfo?.billingKey || data?.billingKey
    if (!billingKey) return { ok: false, error: '빌링키를 발급받지 못했습니다.' }
    return { ok: true, billingKey }
  } catch (e: any) {
    return { ok: false, error: e?.message || '카드 등록 요청에 실패했습니다.' }
  }
}

// 멤버십 청구 기록 한 건. 첫 결제(initial)와 매월 자동결제(recurring) 모두 같은 형태로
// 레코드의 billing_history 앞에 쌓인다(최대 50건). 화면 쪽 타입은 src/types.ts 의
// MembershipBillingHistoryEntry 와 대응한다.
export interface MembershipBillingEntry {
  at: string
  // 'live_plan' 은 판매 종료된 라이브 커머스 멤버십의 과거 청구 기록에만 남는다.
  tier: MembershipTier | 'live_plan'
  amountKrw: number
  // 'promo' 는 출시 혜택 코드로 시작한 구독의 첫 기록이다 — 청구가 없었으므로
  // amountKrw 는 0 이고, 무료 기간이 끝나는 날부터 'recurring' 이 이어진다.
  // 'seats' 는 결제 주기 중간에 직원 좌석을 늘린 일할 청구다.
  kind: 'initial' | 'recurring' | 'promo' | 'seats' | 'upgrade' | 'addon'
  success: boolean
  /** 정액제: 이 청구에 포함된(또는 새로 늘린) 직원 좌석 수. */
  seats?: number
  paymentId?: string
  error?: string
}

// 해지 처리 방식을 정한다. 결제한 이용 기간이 남아 있으면 그 기간이 끝나는 날(=다음 결제일)
// 종료되도록 예약하고, 남은 기간이 없으면(증정 멤버십처럼 결제일이 없거나 이미 지난 경우)
// 즉시 종료한다.
export const resolveCancellation = (
  record:
    | { membership_active?: boolean; next_billing_date?: string | null }
    | null
    | undefined,
  now: Date,
): { mode: 'scheduled'; endsAt: string } | { mode: 'immediate' } => {
  if (!record?.membership_active || !record.next_billing_date) return { mode: 'immediate' }
  const endsAt = new Date(record.next_billing_date).getTime()
  if (!Number.isFinite(endsAt) || endsAt <= now.getTime()) return { mode: 'immediate' }
  return { mode: 'scheduled', endsAt: new Date(endsAt).toISOString() }
}
