
export enum TemplateType {
  SHOPPABLE_GRID = 'shoppable_grid',
  PORTFOLIO = 'portfolio',
  LINK_LIST = 'link_list'
}

export interface ProductOption {
  id: string;
  name: string;       // e.g. "사이즈", "컬러"
  values: string[];   // e.g. ["S", "M", "L"] or ["블랙", "화이트"]
}

export interface Product {
  id: string;
  name: string;
  price?: string;
  image?: string;
  link: string;
  options?: ProductOption[];
}

export type BlockDisplayType = 'grid' | 'minimal' | 'text';

export interface Block {
  id: string;
  title: string;
  category: string;
  coverMedia: string;
  coverMediaPosition?: { x: number; y: number };
  mediaType: 'image' | 'video';
  products: Product[];
  colSpan?: 1 | 2 | 3;
  displayType?: BlockDisplayType;
  textContent?: string;
  fontSizePx?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  highlight?: string;
}

export interface DesignSettings {
  templateType: TemplateType;
  theme: string;
  accentColor: string;
  borderRadius: 'none' | 'md' | 'full';
  gridGap: number;
  gridColumns: number;
  gridStyle: 'magazine' | 'standard';
  fontFamily: 'Sans' | 'Serif' | 'Mono';
  buttonStyle: 'solid' | 'outline' | 'ghost';
  backgroundType: 'solid' | 'gradient' | 'image';
  customGradient?: string;
  /**
   * 테마 프리셋을 쓰지 않고 팔레트에서 직접 고른 배경색(`theme: 'custom'`).
   * 예전 계정은 이 값이 없고 customGradient 에 배경이 들어 있다 — utils/themeColor 의
   * customBackgroundOf 가 두 필드를 같은 순서로 읽는다.
   */
  customBackground?: string;
  /**
   * 카테고리 버튼(상품명 검색바 위의 줄) 색.
   *
   * 예전에는 선택된 칸이 포인트 색 + 흰 글씨, 나머지는 테마가 정한 회색으로 고정이었다.
   * 배경색을 자유롭게 고를 수 있게 되면서 그 고정 색이 어긋나는 경우가 생겼다 — 크림색
   * 배경에 흰 글씨 버튼이 얹히는 식이다. 그래서 선택된 칸과 선택되지 않은 칸의
   * 배경·글자색을 따로 고를 수 있게 두고, 비워 두면 지금까지와 같은 테마 색으로 그린다.
   */
  categoryBgColor?: string;
  categoryTextColor?: string;
  categoryIdleBgColor?: string;
  categoryIdleTextColor?: string;
  /** 커버 위 표시 이름 · 소개 글자색. 비어 있으면 테마 글자색 / 포인트 색으로 그린다. */
  profileNameColor?: string;
  profileBioColor?: string;
  profileLayout: 'center' | 'left';
  homePriority: 'products' | 'portfolio' | 'curation';
  background_image?: string;
  portfolioHeaderImage?: string;
  portfolioHeaderImagePosition?: string;
  portfolioHeaderColor?: string;
  portfolioFontSize?: 'small' | 'medium' | 'large';
  title?: string;
  description?: string;
}

export type ProposalCategory = '광고' | '커머스';
export type ProposalStatus = 'pending' | 'accepted' | 'rejected' | 'completed';

export type CollabCategory = '광고' | '커머스' | '기타';
export type CollabStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export interface CollabRecord {
  id: string;
  title: string;
  company_name: string;
  category: CollabCategory;
  date: string;
  end_date?: string;
  fee: number;
  status: CollabStatus;
  memo?: string;
  created_at: string;
  updated_at?: string;
}

export interface ProductFolder {
  id: string;
  name: string;
  icon?: string;
  order: number;
  blockIds: string[];
}

export interface OpenScheduleItem {
  id: string;
  title: string;
  date: string;
  time?: string;
  description?: string;
  link?: string;
  isActive: boolean;
  created_at: string;
}

export interface BusinessProposal {
  id: string;
  influencer_username: string;
  category: ProposalCategory;
  company_name: string;
  contact_person: string;
  contact_email: string;
  contact_phone: string;
  title: string;
  content: string;
  start_date: string;
  end_date: string;
  fee: number;
  revenue_share?: number;
  reference_links: string[];
  attachments?: string[];
  business_username?: string;
  status: ProposalStatus;
  rejection_reason?: string;
  // 수락할 때 인플루언서가 이 브랜드에게 넘긴 연락처.
  influencer_kakao_id?: string;
  influencer_phone?: string;
  contact_shared_at?: string;
  created_at: string;
  updated_at?: string;
}

// Business (Enterprise) Account Types
export interface BusinessAccount {
  id: string;
  company_name: string;
  business_number: string;
  contact_person: string;
  contact_email: string;
  contact_phone: string;
  username: string;
  password_hash?: string;
  created_at: string;
  updated_at?: string;
}

// 셀러 레코드 — 지금은 멤버십·정기결제 상태만 담는다.
// 사업자등록증 심사와 정산 계좌 등록은 라이브 커머스 전용 절차였고, 라이브 커머스를
// 접으면서 함께 없앴다(예전 제출 기록은 서버 응답에서 걸러진다).
export interface SellerVerification {
  membership_active?: boolean;
  /** 'operator_grant' 이면 운영자가 결제 없이 부여한 멤버십. */
  membership_source?: string | null;
  /** 서버가 빌링키 대신 내려 주는 "결제 수단 등록됨" 여부. */
  billing_key_registered?: boolean;
  membership_plan?: 'standard' | 'standard_ai' | 'commerce' | 'pro' | 'brand_dm' | 'brand_campaign' | 'brand_growth' | 'brand_starter' | 'brand_standard' | 'brand_pro' | 'brand_start' | 'brand_business' | 'brand_entry' | 'brand_standard_v2' | 'brand_pro_v2' | 'live' | null;
  membership_started_at?: string | null;
  billing_key?: string | null;
  billing_key_issued_at?: string | null;
  // 빌링키를 발급한 PG. 지금은 모든 정기결제가 포트원('portone')을 거친다
  // (카드 = 나이스정보통신 수기 빌링키, 간편결제 = 카카오페이 빌링키).
  billing_provider?: string | null;
  membership_payment_method?: string | null;
  // Recurring (anniversary) billing state for the paid memberships.
  membership_amount_krw?: number | null;
  // 브랜드 정액제: 결제된 직원 좌석 수와 다음 결제일부터 쓸 좌석 수(줄이기 예약).
  membership_extra_seats?: number | null;
  membership_extra_seats_scheduled?: number | null;
  // 브랜드 멤버십: 다음 결제일부터 쓸 등급(내리기 예약).
  membership_plan_scheduled?: 'brand_campaign' | 'brand_growth' | 'brand_starter' | 'brand_standard' | 'brand_pro' | 'brand_start' | 'brand_business' | 'brand_entry' | 'brand_standard_v2' | 'brand_pro_v2' | null;
  last_billing_at?: string | null;
  next_billing_date?: string | null;
  billing_failures?: number;
  billing_history?: MembershipBillingHistoryEntry[];
  // 해지 예약 — 해지는 즉시 차단이 아니라 결제한 이용 기간이 끝나는 날 종료된다.
  // 예약이 걸리면 다음 달 결제가 나가지 않고, membership_ends_at 까지는
  // membership_active 가 true 로 유지되어 남은 기간을 그대로 쓸 수 있다.
  membership_cancel_at_period_end?: boolean;
  membership_canceled_at?: string | null;
  membership_ends_at?: string | null;
  membership_ended_at?: string | null;
  // 출시 혜택 코드로 시작한 구독. 무료 기간은 별도 상태가 아니라 "첫 청구일을 그만큼
  // 미룬 구독"으로 표현되므로(next_billing_date = membership_promo_free_until),
  // 아래 값들은 화면에 "언제까지 무료인지"를 안내하는 데 쓴다.
  membership_promo_code?: string | null;
  membership_promo_free_months?: number | null;
  membership_promo_free_until?: string | null;
  /** 첫 2주 무료 체험을 쓴 계정(한 번만). */
  membership_trial_used?: boolean;
  /** 무료 체험이 끝나는 날(= 첫 청구일). */
  membership_trial_until?: string | null;
  membership_promo_redeemed_at?: string | null;
  // 라이브 커머스 멤버십(별도 구독)은 판매를 종료했다. 아래 필드는 예전 구독자
  // 기록에만 남아 있는 레거시 값이며 새로 쓰이지 않는다.
  live_plan_active?: boolean;
  live_plan_started_at?: string | null;
  live_plan_amount_krw?: number | null;
  live_plan_last_billing_at?: string | null;
  live_plan_next_billing_date?: string | null;
  live_plan_billing_failures?: number;
  verified_at?: string;
  updated_at?: string;
}

export interface MembershipBillingHistoryEntry {
  at: string;
  // 'live_plan' 은 판매 종료된 라이브 커머스 멤버십의 과거 청구 기록에만 남는다.
  tier: 'standard' | 'standard_ai' | 'commerce' | 'pro' | 'brand_dm' | 'brand_campaign' | 'brand_growth' | 'brand_starter' | 'brand_standard' | 'brand_pro' | 'brand_start' | 'brand_business' | 'brand_entry' | 'brand_standard_v2' | 'brand_pro_v2' | 'live_plan';
  amountKrw: number;
  // 'promo' 는 출시 혜택 코드로 무료로 시작한 구독의 첫 기록이다(금액 0).
  kind: 'initial' | 'recurring' | 'promo' | 'seats' | 'upgrade' | 'addon';
  seats?: number;
  success: boolean;
  paymentId?: string;
  error?: string;
}

export type SettlementStatus = 'scheduled' | 'pending' | 'completed';

export interface Settlement {
  id: string;
  proposal_id: string;
  influencer_username: string;
  business_username: string;
  company_name: string;
  title: string;
  amount: number;
  /**
   * 아직 금액이 정해지지 않은 정산. 공동구매처럼 담당자가 인플루언서와 조율해
   * 금액을 확정하는 협업은 담당자가 값을 넣기 전까지 0원이 아니라 "협의중"으로
   * 보여야 한다.
   */
  amount_pending?: boolean;
  scheduled_date: string;
  status: SettlementStatus;
  completed_at?: string;
  memo?: string;
  /**
   * 이 정산이 어디서 온 협업인가.
   *
   *   campaign — 픽스폴리오 담당자가 관리하는 캠페인. 금액과 지급 완료를 담당자가
   *              잡으므로 인플루언서·브랜드 화면에서는 읽기만 한다.
   *   proposal — 브랜드가 직접 보낸 비즈니스 제안. 브랜드가 인플루언서에게 직접
   *              지급하므로 양쪽 중 누가 완료를 누르든 완료다.
   *   affiliate — 판매 연동형(어필리에이트) 캠페인의 월 정산 한 줄(id 'aff_<lineId>').
   *              운영 콘솔이 지급을 마쳐야 완료로 바뀌고, 인플루언서는 읽기만 한다.
   */
  source?: 'campaign' | 'proposal' | 'affiliate';
  /** 협업의 보수 방식. 공동구매 정산을 금액 대신 수수료율로 보여줄 때 쓴다. */
  reward_mode?: 'paid' | 'barter' | 'groupbuy' | 'affiliate';
  /**
   * 어필리에이트 정산 줄의 세부(source='affiliate' 에만). amount 는 원천징수 전
   * 금액(gross)이고, 실제로 들어오는 돈은 net 이다.
   */
  affiliate?: {
    /** 정산 월(YYYY-MM). */
    period: string;
    /** 그 달 내 링크로 확정된 판매액. */
    salesAmount: number;
    /** 내 몫 수수료(원천징수 전). */
    gross: number;
    /** 원천징수 3.3%(소득세 3% + 지방소득세 0.3%). */
    withholding: number;
    /** 실지급액 = gross − withholding. */
    net: number;
    batchStatus: string;
  };
  /** 공동구매 판매 수수료(%). 공동구매가 아니면 0. */
  groupbuy_rate?: number;
  /**
   * 브랜드가 픽스폴리오에 보내는 일괄 정산금의 수납 상태. 브랜드 화면(role=business)
   * 응답에만 실리고, 캠페인 협업에서 온 정산에만 붙는다.
   *
   * `status` 와 다른 사실을 말한다 — `status` 는 인플루언서에게 지급이 끝났는지이고,
   * 이 값은 브랜드가 보낸 돈이 접수됐는지다. 브랜드가 자기 화면에서 확인하고 싶은
   * 것은 뒤쪽이다.
   */
  brand_settlement?: {
    campaign_id: string;
    received: boolean;
    received_amount: number;
    invoice_amount: number;
    memo: string;
  };
  created_at: string;
  updated_at?: string;
}
