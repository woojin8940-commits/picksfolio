import React, { useState, useRef, useEffect, useMemo } from 'react';
import { formatNumberWithCommas, formatKoreanWon, digitsOnly, todayInSeoul, formatPhoneInput } from '../../utils/formatters';
import { apiService, authHeaders } from '../../services/apiService';
import { brandPlanService } from '../../services/brandPlanService';
import ImageCropper from '../ImageCropper';
import { CAMPAIGN_TOOL_MODE } from '../../utils/featureFlags';
import DateRangeCalendar from './DateRangeCalendar';
import {
  PICKABLE_REWARD_MODES, rewardModeOf, normalizePickableRewardMode, COMMISSION_RANGE,
  stageMarksFor,
  PRODUCT_PROVIDE, AD_OBJECTIVES, CHANNELS, CONTENT_FORMATS, GENDERS, AGE_BANDS,
  INFLUENCER_STYLES, EXCLUDE_KEYWORDS,
  derivedTitle, derivedRequirements, contentFormatLabel,
} from '../../utils/campaignBrief';

/**
 * 광고비 지급형의 최소 집행 예산.
 *
 * 픽스폴리오는 마이크로 인플루언서 시딩·어필리에이트 플랫폼이라, 등록 화면에서
 * 나노·마이크로·매크로·메가 규모도, 모집 인원도 묻지 않는다. 브랜드는 예산만
 * 정하고, 후보는 담당자가 마이크로 인플루언서 중심으로 리스트업한다.
 */

const MIN_PAID_BUDGET = 100_000;

/** 협업 도구 모드의 진행 방식 설명. 담당자가 리스트업 · 진행을 맡던 예전 문구 대신. */
const TOOL_MODE_LINE = '광고비를 지급하고 콘텐츠를 의뢰해요.';
/** 어필리에이트(공구): 판매 · 배송 · 수수료 지급을 브랜드가 직접 한다. 픽스폴리오는 모집 · 리스트업만. */
const AFFILIATE_TOOL_LINE = '내 쇼핑몰에서 판매하고 인플루언서 수수료만 직접 지급해요. 픽스폴리오 수수료는 없어요.';

/**
 * 캠페인 등록.
 *
 * 묻는 것은 세 가지다.
 *   ① 제품 정보  — 무엇을 알릴 것인가
 *   ② 캠페인 설정 — 어떻게 진행하고, 얼마를 쓰고, 언제 올릴 것인가
 *   ③ 희망 인플루언서 — 누가 몇 명 올리면 좋겠는가
 *
 * ③ 은 진행 방식에 따라 아예 없어진다. 제품 협찬형·공동구매는 캠페인 협업 목록에
 * 걸어 두고 지원을 받는 방식이라, 브랜드가 규모(나노·매크로…)나 성별을 미리 못 박을 수
 * 없다. 지원자가 누구일지 모르는 상태에서 정한 구성은 지킬 수 없는 약속이고, 그 조건을
 * 목록에 걸어 두면 해당하지 않는 인플루언서는 아예 지원하지 않는다. 그래서 그 방식에서는
 * 인원(협찬 인원 / 모집 인원)만 받고 단계를 하나 줄인다 — 광고 목적도 담당자 리스트업에
 * 쓰는 값이라 같이 뺀다.
 *
 * 예전에는 여기에 패키지가 있었다. 브랜드가 패키지를 고르면 1인 단가가 정해지고,
 * 모집 인원은 예산 ÷ 단가로 계산됐다. 그런데 그 나눗셈이 실제 섭외와 맞지 않았다.
 * 예산 5,000만원을 시딩 단가로 나누면 500명이 나오는데, 브랜드가 실제로 원하는 것은
 * "메가 한 명을 중심에 두고 마이크로를 여러 명" 같은 구성이었다.
 *
 * 그래서 패키지를 없애고 예산과 인원을 직접 받는다. 한동안은 나노·마이크로·매크로·메가
 * 규모별로 인원을 배분하게 했지만, 픽스폴리오를 마이크로 인플루언서 시딩·어필리에이트
 * 플랫폼으로 잡으면서 규모 선택과 모집 인원을 없앴다. 광고비 지급형은 예산만 받고,
 * 몇 명과 진행할지는 담당자의 리스트업과 브랜드의 선정으로 정해진다.
 *
 * 진행 방식은 세 갈래다. 광고비 지급형은 구성안·콘텐츠 검수를 거치고 정산이 붙는다.
 * 제품 협찬형은 광고비 없이 제품만 제공하므로 검수와 정산 단계가 없다. 공동구매는
 * 판매 콘텐츠라 검수를 거치고 수수료 정산이 붙는다 — 진행 단계 표시는 stageMarksFor()
 * 한 곳에서 만들고, 협업에 실제로 생기는 단계와 짝을 맞춰 둔다.
 *
 * 가이드라인은 등록에서 빼서 등록 직후 상세 화면의 배너로 옮겼다. 가이드라인은
 * 인플루언서가 정해진 뒤에 쓰는 것이 자연스럽고, 등록 단계에서 필수로 두면 "아직
 * 안 정했는데"로 등록 자체가 멈춘다.
 */

export interface CampaignBriefDraft {
  id?: string;
  type: string;
  title: string;
  description: string;
  brand_name: string;
  thumbnail_url: string;
  category: string;
  reward_type: string;
  reward_amount: string;
  requirements: string;
  max_applicants: number;
  start_date: string;
  end_date: string;
  product_name?: string;
  product_url?: string;
  upload_channel?: string;
  content_format?: string;
  video_concept?: string;
  guideline_url?: string;
  guideline_note?: string;
  guideline_files?: unknown;
  detail_images?: unknown;
  second_use_fee?: number | string;
  second_use_note?: string;
  upload_from?: string;
  upload_to?: string;
  plan_due?: string;
  video_due?: string;
  settle_due?: string;
  plan_required?: boolean;
  shipping_required?: boolean;
  video_required?: boolean;
  reward_mode?: string;
  tier_counts?: string;
  product_provide?: string;
  ad_objective?: string;
  budget_krw?: number;
  seeding_count?: number;
  groupbuy_commission_rate?: number | string;
  groupbuy_product_price?: number | string;
  groupbuy_sale_price?: number | string;
  influencer_gender?: string;
  influencer_ages?: string;
  sns_category?: string;
  follower_tiers?: string;
  min_views?: number;
  influencer_styles?: string;
  exclude_keywords?: string;
  target_audience?: string;
  wanted_influencers?: string;
  contact_person?: string;
  contact_phone?: string;
  contact_email?: string;
}

interface CampaignRegisterWizardProps {
  businessUsername: string;
  companyName: string;
  /** 수정 모드면 기존 캠페인. 새로 만들면 null. */
  editing: CampaignBriefDraft | null;
  /**
   * 지난 캠페인에 적어 둔 담당자. 새 캠페인의 담당자 칸을 미리 채우지는 않고,
   * "지난 캠페인과 같은 담당자" 버튼으로만 쓴다 — 자동으로 채워 두면 담당이
   * 바뀐 캠페인에도 예전 사람의 번호가 그대로 저장된다.
   */
  lastContact?: { person: string; phone: string; email: string } | null;
  categories: Array<{ value: string; label: string }>;
  onCancel: () => void;
  onSaved: () => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

/**
 * 단계 목록.
 *
 * '희망 인플루언서'는 광고비 지급형에서만 쓴다. 지원을 받아 고르는 방식에서는 물을
 * 것이 없어서 빈 단계가 되고, 빈 단계를 남겨 두면 브랜드는 "여기서 뭘 골라야 하지"에서
 * 멈춘다. 그래서 아래 목록을 진행 방식으로 걸러 쓴다 — 단계 번호가 아니라 key 로
 * 검사하는 이유도 이것이다. 걸러낸 뒤에는 인덱스가 뜻하는 단계가 달라진다.
 */
const ALL_STEPS = [
  { key: 'product', label: '제품 정보', hint: '무엇을 알릴까요' },
  { key: 'campaign', label: '캠페인 설정', hint: '어떻게 진행할까요' },
  { key: 'influencer', label: '희망 인플루언서', hint: '누가 몇 명 올릴까요' },
];

const INPUT =
  'w-full border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500';
const LABEL = 'block text-xs font-black text-slate-700 mb-1.5';

/** 화면에 쉼표를 넣어 보여 주고, 서버에는 숫자만 보낸다(digitsOnly 는 공용 서식에서 온다). */

/**
 * 담당자 이메일 검사. 완벽한 주소 검사는 하지 않는다 — 정규식으로 걸러낼 수 있는
 * 것은 "@ 와 점이 있는가"까지이고, 그 이상은 실제로 보내 봐야 안다. 오타를 잡으려는
 * 것이 아니라 전화번호나 이름이 이메일 칸에 들어간 경우를 막는 것이 목적이다.
 */
const isEmail = (raw: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());

/** 쉼표로 이어 저장된 값 ↔ 배열. 수정 모드에서 기존 캠페인을 되읽을 때 쓴다. */
const splitCsv = (raw: unknown): string[] =>
  String(raw ?? '').split(',').map(s => s.trim()).filter(Boolean);

/**
 * 진행 일정 날짜 한 줄. 기획안 · 영상 초안처럼 빼도 되는 단계는 "이 단계 없음"으로 끌 수 있다.
 * 끄면 협업이 생길 때 그 단계를 건너뛴다.
 */
const ScheduleDateRow: React.FC<{
  label: string;
  value: string;
  enabled?: boolean;
  onToggle?: (on: boolean) => void;
  onChange: (value: string) => void;
}> = ({ label, value, enabled = true, onToggle, onChange }) => (
  <div>
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <span className="text-xs font-black text-slate-700">{enabled ? `${label} *` : label}</span>
      {onToggle && (
        <label className="flex items-center gap-1.5 text-[12.5px] font-bold text-slate-500 cursor-pointer select-none">
          <input type="checkbox" checked={!enabled} onChange={(e) => onToggle(!e.target.checked)} />
          이 단계 없음
        </label>
      )}
    </div>
    {enabled ? (
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} className={INPUT} />
    ) : (
      <p className="text-[12.5px] text-slate-400 font-medium bg-slate-50 rounded-xl px-4 py-3">이 캠페인은 이 단계 없이 진행해요.</p>
    )}
  </div>
);

/** 진행 일정 순서 확인 — 기획안 ≤ 영상 초안 ≤ 업로드 마감 ≤ 정산. */
const scheduleOrderMessage = (f: {
  plan_due: string; video_due: string; settle_due: string; upload_from: string; upload_to: string;
  plan_required: boolean; video_required: boolean;
}): string => {
  if (f.plan_required && !f.plan_due) return '기획안 제출일을 선택해 주세요. 기획안이 없으면 "이 단계 없음"을 눌러 주세요.';
  if (f.video_required && !f.video_due) return '영상 초안 제출일을 선택해 주세요. 초안이 없으면 "이 단계 없음"을 눌러 주세요.';
  if (!f.settle_due) return '정산 예정일을 선택해 주세요.';
  const uploadDue = f.upload_to || f.upload_from;
  const chain: Array<[string, string]> = [];
  if (f.plan_required) chain.push(['기획안 제출일', f.plan_due]);
  if (f.video_required) chain.push(['영상 초안 제출일', f.video_due]);
  if (uploadDue) chain.push(['업로드 마감일', uploadDue]);
  chain.push(['정산 예정일', f.settle_due]);
  for (let i = 1; i < chain.length; i += 1) {
    if (chain[i][1] < chain[i - 1][1]) return `${chain[i][0]}은 ${chain[i - 1][0]}보다 빠를 수 없어요.`;
  }
  return '';
};

/** 단계별 작성 상태. 사이드바에서 완료/미입력으로 보여 준다. */
type FieldState = { label: string; done: boolean; required: boolean };

const CampaignRegisterWizard: React.FC<CampaignRegisterWizardProps> = ({
  businessUsername,
  companyName,
  editing,
  lastContact,
  categories,
  onCancel,
  onSaved,
  onNotify,
}) => {
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  /**
   * 캠페인 등록은 누구나 한다(2026-12). 멤버십 정기결제가 실패한 상태만 막는다. 새로 등록할 때만 확인한다.
   * 확인하지 못했으면(네트워크 등) 막지 않고 서버 판단에 맡긴다 — 서버가 한 번 더 본다.
   */
  const [membershipGate, setMembershipGate] = useState<null | 'no_plan' | 'past_due'>(null);
  useEffect(() => {
    if (editing) return;
    let alive = true;
    brandPlanService.overview().then((res) => {
      if (!alive || !res.success) return;
      const q = res.quota;
      if (q && !q.enforced) return;
      // 2026-12: 멤버십 없이도 캠페인을 등록한다. 결제가 실패한 구독자만 막는다.
      if (q?.tier && q.pastDue) setMembershipGate('past_due');
    });
    return () => { alive = false; };
  }, [editing]);
  const gateText =
    membershipGate === 'no_plan'
      ? '캠페인 등록은 멤버십 회원만 할 수 있어요. 작성한 내용은 임시 저장되니, 멤버십을 구독한 뒤 이어서 등록해 주세요.'
      : membershipGate === 'past_due'
        ? '멤버십 정기결제가 실패한 상태예요. 결제 수단을 확인해 결제가 다시 되면 캠페인을 등록할 수 있습니다.'
        : '';
  const [thumbnailPreview, setThumbnailPreview] = useState(editing?.thumbnail_url || '');
  const [uploadingImage, setUploadingImage] = useState(false);
  // 콘텐츠 가이드 파일 — 만들 때 올려 두면 진행 화면과 모든 단계 링크에 바로 보인다(선택).
  const [guideFiles, setGuideFiles] = useState<{ url: string; name: string; mimeType?: string; uploadedAt?: string }[]>(() => {
    let v: unknown = editing?.guideline_files;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } }
    return Array.isArray(v) ? (v as any[]).filter(f => f && typeof f.url === 'string') : [];
  });
  const [guideUploading, setGuideUploading] = useState(false);
  const guideInputRef = useRef<HTMLInputElement>(null);
  const addGuideFiles = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    setGuideUploading(true);
    const added: typeof guideFiles = [];
    for (const file of Array.from(picked)) {
      const res = await apiService.uploadAttachment(businessUsername, file, undefined, 'guideline');
      if (res.url) added.push({ url: res.url, name: file.name, mimeType: file.type || '', uploadedAt: new Date().toISOString() });
      else onNotify(res.error || `${file.name} 업로드에 실패했어요.`, 'error');
    }
    if (added.length) setGuideFiles(prev => [...prev, ...added].slice(0, 20));
    setGuideUploading(false);
    if (guideInputRef.current) guideInputRef.current.value = '';
  };
  // 어필리에이트 상품 상세페이지 이미지 — 인플루언서가 지원 전에 상품을 자세히 본다(어필리에이트는 필수).
  const [detailImages, setDetailImages] = useState<{ url: string; name: string; mimeType?: string; uploadedAt?: string }[]>(() => {
    let v: unknown = editing?.detail_images;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } }
    return Array.isArray(v) ? (v as any[]).filter(f => f && typeof f.url === 'string') : [];
  });
  const [detailUploading, setDetailUploading] = useState(false);
  const detailInputRef = useRef<HTMLInputElement>(null);
  const addDetailImages = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    setDetailUploading(true);
    const added: typeof detailImages = [];
    for (const file of Array.from(picked)) {
      if (!file.type.startsWith('image/')) { onNotify(`${file.name}은 이미지가 아니에요.`, 'error'); continue; }
      const res = await apiService.uploadAttachment(businessUsername, file, undefined, 'guideline');
      if (res.url) added.push({ url: res.url, name: file.name, mimeType: file.type || '', uploadedAt: new Date().toISOString() });
      else onNotify(res.error || `${file.name} 업로드에 실패했어요.`, 'error');
    }
    if (added.length) setDetailImages(prev => [...prev, ...added].slice(0, 20));
    setDetailUploading(false);
    if (detailInputRef.current) detailInputRef.current.value = '';
  };
  const [cropperSrc, setCropperSrc] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingFileRef = useRef<File | null>(null);

  useEffect(() => () => {
    if (cropperSrc) URL.revokeObjectURL(cropperSrc);
  }, [cropperSrc]);

  useEffect(() => () => {
    if (thumbnailPreview.startsWith('blob:')) URL.revokeObjectURL(thumbnailPreview);
  }, [thumbnailPreview]);

  // 작성 중인 내용을 브라우저에 남겨 둔다. 캠페인 등록은 제품 이미지를 찾거나 예산을
  // 확인하러 자리를 뜨는 일이 흔하고, 그때 탭을 닫으면 처음부터 다시 적어야 했다.
  // 수정 모드에서는 쓰지 않는다 — 서버에 있는 값이 기준이어야 한다.
  const draftKey = `picks_campaign_draft_${businessUsername.replace(/^biz\//, '').toLowerCase()}`;

  const initialForm = {
    brand_name: editing?.brand_name || companyName,
    product_name: editing?.product_name || '',
    thumbnail_url: editing?.thumbnail_url || '',
    category: editing?.category || '',
    product_url: editing?.product_url || '',
    description: editing?.description || '',
    product_provide: editing?.product_provide || 'provide',

    // 캠페인마다 받는 담당자. 계정 가입자와 다를 수 있어(대행사, 담당 교체) 캠페인
    // 행에 따로 남긴다 — 픽스폴리오 담당자가 이 캠페인 건으로 연락할 상대다.
    contact_person: editing?.contact_person || '',
    contact_phone: formatPhoneInput(String(editing?.contact_phone || '')),
    contact_email: editing?.contact_email || '',

    reward_mode: normalizePickableRewardMode(editing?.reward_mode),
    upload_channel: editing?.upload_channel || CHANNELS[0],
    // 숏폼(릴스)인가 피드 게시물인가. 인플루언서의 지급 단가가 이 값으로 갈린다.
    // 커머스형은 형식을 묻지 않으므로(hasContentFormat) 저장할 때 빈 값이 된다.
    content_format: editing?.content_format || CONTENT_FORMATS[0].value,
    // 지원을 받는 방식(제품 협찬형 · 커머스형)의 모집기간.
    //
    // 예전에는 등록 즉시 모집을 시작해 희망 업로드 시작일에 닫았다. 그래서 두 달
    // 뒤에 올릴 캠페인은 두 달 내내 목록에 걸려 있었고, 당장 진행할 캠페인은
    // 모집이 며칠밖에 열리지 않았다 — 브랜드가 정할 수 있어야 하는 값이다.
    // 저장되는 곳은 campaigns 의 start_date · end_date 이고, end_date 가 지나면
    // 서버가 지원을 막는다(api-campaign-applications).
    // 예전 캠페인에는 ISO 시각이 들어 있어 달력이 못 읽는다 — 날짜 부분만 쓴다.
    recruit_from: String(editing?.start_date || '').slice(0, 10),
    recruit_to: String(editing?.end_date || '').slice(0, 10),
    budget_krw: formatNumberWithCommas(digitsOnly(editing?.budget_krw || '')),
    // 지원을 받아 고르는 방식의 인원. 제품 협찬형은 협찬 인원, 공동구매는 모집 인원이고
    // 세는 대상은 둘 다 사람이다 — 예전에는 제품 수(개)를 받았는데, 한 사람에게 제품
    // 하나를 보내는 캠페인에서 같은 수를 두 가지 이름으로 부르고 있었다.
    apply_headcount: String(editing?.seeding_count || editing?.max_applicants || ''),
    commission_rate: digitsOnly(editing?.groupbuy_commission_rate || ''),
    // 커머스형 상품 가격. 정가와 인플루언서 진행 가격(할인가)을 따로 받는다.
    product_price: formatNumberWithCommas(digitsOnly(editing?.groupbuy_product_price || '')),
    sale_price: formatNumberWithCommas(digitsOnly(editing?.groupbuy_sale_price || '')),
    upload_from: editing?.upload_from || '',
    upload_to: editing?.upload_to || '',
    // 진행 일정 — 협업이 생기면 이 날짜가 단계별 마감일이 되고 캘린더에 그대로 나온다.
    plan_due: String(editing?.plan_due || '').slice(0, 10),
    video_due: String(editing?.video_due || '').slice(0, 10),
    settle_due: String(editing?.settle_due || '').slice(0, 10),
    plan_required: editing?.plan_required !== false,
    shipping_required: editing?.shipping_required !== false,
    video_required: editing?.video_required !== false,
    video_concept: editing?.video_concept || '',

    influencer_gender: editing?.influencer_gender || 'any',
    influencer_ages: splitCsv(editing?.influencer_ages),
    sns_category: editing?.sns_category || '',
    ad_objective: editing?.ad_objective || 'awareness',
    target_audience: editing?.target_audience || '',
    wanted_influencers: editing?.wanted_influencers || '',
    influencer_styles: splitCsv(editing?.influencer_styles),
    exclude_keywords: splitCsv(editing?.exclude_keywords),
  };

  const [form, setForm] = useState<typeof initialForm>(initialForm);

  /**
   * 저장된 초안. 되살리지 않고, 되살릴지 물어본다.
   *
   * 예전에는 등록 화면을 열면 저장된 초안이 그대로 채워져 있었다. 자리를 뜬 사람에게는
   * 편했지만, 지난 캠페인을 올리고 나서 다음 캠페인을 등록하러 온 사람에게는 남의
   * 내용처럼 보이는 값이 이미 들어 있었고, 어디가 예전 값인지 몰라 한 칸씩 지워야 했다.
   * 그래서 기본은 빈 폼이고, 초안이 있으면 배너로 "이어서 작성"을 고를 수 있게 한다.
   *
   * 초안은 첫 렌더에서 읽어 상태로 들고 있는다. 아래 자동 저장 useEffect 가 마운트
   * 직후 빈 폼을 저장해 버리므로, 그 시점 이후에 localStorage 를 읽으면 이미 늦다.
   */
  const [savedDraft, setSavedDraft] = useState<Partial<typeof initialForm> | null>(() => {
    if (editing) return null;
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<typeof initialForm>;
      // 열었다 닫은 흔적까지 물어보면 배너가 잡음이 된다. 적기 시작한 초안만 묻는다.
      const written = !!String(parsed.product_name || '').trim() || !!String(parsed.description || '').trim();
      return written ? parsed : null;
    } catch {
      return null; // 저장된 내용이 깨졌으면 없는 것으로 본다.
    }
  });

  const restoreDraft = () => {
    if (!savedDraft) return;
    setForm(p => ({ ...p, ...savedDraft, reward_mode: normalizePickableRewardMode(savedDraft.reward_mode) }));
    setThumbnailPreview(savedDraft.thumbnail_url || '');
    setSavedDraft(null);
  };

  useEffect(() => {
    if (editing) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(form));
      setSavedAt(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }));
    } catch { /* 용량이 찼으면 자동 저장만 포기한다. 작성은 계속할 수 있어야 한다. */ }
  }, [form, editing, draftKey]);

  const patch = (key: keyof typeof form, value: any) => setForm(p => ({ ...p, [key]: value }));

  /** 칩·체크박스처럼 여러 개를 고르는 항목. 이미 있으면 뺀다. */
  const toggle = (key: 'influencer_ages' | 'influencer_styles' | 'exclude_keywords', value: string) =>
    setForm(p => {
      const list = p[key] as string[];
      return { ...p, [key]: list.includes(value) ? list.filter(v => v !== value) : [...list, value] };
    });

  // ------------------------------------------------------------------ 파생값
  const mode = rewardModeOf(form.reward_mode);
  const isBarter = form.reward_mode === 'barter';
  const isGroupBuy = form.reward_mode === 'groupbuy';
  const pickableModes = PICKABLE_REWARD_MODES;
  // 모집기간을 브랜드가 정하는 방식인지. 지원을 받는 방식에만 모집 시작·마감이 있다.
  const hasRecruitPeriod = mode.openApply;
  // 희망 업로드 일정을 묻는지. 커머스형(공동구매)은 모집기간만 정하면 되고, 게시 시점은
  // 판매 일정에 맞춰 담당자와 인플루언서가 정한다.
  const hasUploadSchedule = !isGroupBuy;
  // 규모별 배분을 브랜드가 직접 정하는 방식인지. 단계 구성과 필수 항목이 여기서 갈린다.
  const picksInfluencer = mode.pickInfluencer;
  const budgetKrw = Number(digitsOnly(form.budget_krw) || 0);
  const applyHeadcount = Number(digitsOnly(form.apply_headcount) || 0);
  const commissionRate = Number(digitsOnly(form.commission_rate) || 0);
  // 담당자 연락처는 보기 좋게 하이픈을 넣은 채로 들고 있고, 검사와 저장은 숫자로 한다.
  const contactPhoneDigits = digitsOnly(form.contact_phone);
  // 광고비 지급형은 모집 인원을 묻지 않는다(0 = 정해 두지 않음). 지원을 받는 방식만 인원을 받는다.
  const headcount = picksInfluencer ? 0 : applyHeadcount;
  const badCommission =
    isGroupBuy &&
    (commissionRate < COMMISSION_RANGE.min || commissionRate > COMMISSION_RANGE.max);
  const productPrice = Number(digitsOnly(form.product_price) || 0);
  const salePrice = Number(digitsOnly(form.sale_price) || 0);
  // 진행 가격은 할인이 들어간 판매가라 정가보다 비쌀 수 없다.
  const badSalePrice = isGroupBuy && productPrice > 0 && salePrice > productPrice;
  const discountRate = productPrice > 0 && salePrice > 0 && salePrice < productPrice
    ? Math.round((1 - salePrice / productPrice) * 100)
    : 0;

  // 진행 방식이 단계를 정한다. 지원을 받아 고르는 방식은 '희망 인플루언서'가 없다.
  const steps = useMemo(
    // 도구 모드에서는 인플루언서를 브랜드가 인스타 링크로 직접 추가하므로 '희망 인플루언서'를 묻지 않는다.
    () => (picksInfluencer && !CAMPAIGN_TOOL_MODE ? ALL_STEPS : ALL_STEPS.filter(s => s.key !== 'influencer')),
    [picksInfluencer],
  );

  // 마지막 단계에서 진행 방식을 바꿔 단계가 줄어들면 지금 보고 있는 단계가 사라진다.
  useEffect(() => {
    setStep(s => Math.min(s, steps.length - 1));
  }, [steps.length]);

  // 지금 단계의 key. 위 useEffect 가 반영되기 전 한 번은 범위를 넘을 수 있어 기본값을 둔다.
  const stepKey = steps[step]?.key || steps[0].key;

  // ------------------------------------------------------------------ 이미지
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      onNotify('이미지 크기는 20MB 이하만 가능합니다.', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    pendingFileRef.current = file;
    setCropperSrc(URL.createObjectURL(file));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCropConfirm = async (croppedBlob: Blob) => {
    const file = pendingFileRef.current;
    if (cropperSrc) URL.revokeObjectURL(cropperSrc);
    setCropperSrc(null);
    pendingFileRef.current = null;
    if (!file) return;
    setUploadingImage(true);
    try {
      setThumbnailPreview(URL.createObjectURL(croppedBlob));
      const extension = croppedBlob.type === 'image/png' ? 'png' : croppedBlob.type === 'image/webp' ? 'webp' : 'jpg';
      const thumbnail = new File(
        [croppedBlob],
        file.name.replace(/\.[^.]+$/, `.${extension}`),
        { type: croppedBlob.type || 'image/jpeg' },
      );
      const uploaded = await apiService.uploadAttachment(businessUsername, thumbnail, undefined, 'campaigns');
      if (uploaded.url) {
        patch('thumbnail_url', uploaded.url);
      } else {
        onNotify(uploaded.error || '이미지 업로드에 실패했습니다.', 'error');
        setThumbnailPreview('');
      }
    } catch {
      onNotify('이미지 업로드 중 오류가 발생했습니다.', 'error');
      setThumbnailPreview('');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleCropCancel = () => {
    if (cropperSrc) URL.revokeObjectURL(cropperSrc);
    setCropperSrc(null);
    pendingFileRef.current = null;
  };

  // ------------------------------------------------------------------ 작성 상태
  /**
   * 숏폼 캠페인인가.
   *
   * 컨셉 칸의 이름이 여기서 갈린다. 피드 게시물 캠페인에서 "영상 컨셉"을 물으면
   * 브랜드는 찍지도 않을 영상의 흐름을 적게 된다 — 실제로 받아야 하는 것은 사진에
   * 담길 장면과 본문의 결이다. 저장하는 칸(video_concept)은 하나로 둔다.
   */
  const isShortformFormat = form.content_format !== 'feed';
  // 커머스형은 형식을 고르지 않는다. 숏폼으로 단정하지 않도록 이름도 중립으로 둔다.
  const conceptLabel = !mode.hasContentFormat
    ? '콘텐츠 컨셉'
    : isShortformFormat
      ? '영상 컨셉'
      : '게시물 컨셉';

  /**
   * 사이드바가 보여 주는 항목별 상태.
   *
   * 필수 항목이 어디에 남았는지 항목 단위로 보이지 않으면, 브랜드는 "다음"을 누른
   * 뒤에야 무엇이 비었는지 알게 된다. 단계 안에서 미리 보이도록 목록으로 만든다.
   * 단계가 방식에 따라 빠지므로 배열 대신 key 로 찾는다.
   */
  const fieldStates = useMemo<Record<string, FieldState[]>>(() => ({
    product: [
      { label: '브랜드명', done: !!form.brand_name.trim(), required: true },
      { label: '제품명', done: !!form.product_name.trim(), required: true },
      { label: '제품 대표 이미지', done: !!form.thumbnail_url, required: false },
      ...(CAMPAIGN_TOOL_MODE && isGroupBuy ? [{ label: '상세페이지 이미지', done: detailImages.length > 0, required: true }] : []),
      { label: '콘텐츠 가이드', done: guideFiles.length > 0, required: CAMPAIGN_TOOL_MODE && !isGroupBuy },
      { label: '제품 카테고리', done: !!form.category, required: true },
      { label: '제품 URL', done: !!form.product_url.trim(), required: !CAMPAIGN_TOOL_MODE || isGroupBuy },
      // 도구 모드에는 인플루언서가 지원하며 읽는 소개 · 제공 방식이 필요 없다(가이드로 전달한다).
      ...(CAMPAIGN_TOOL_MODE && isGroupBuy ? [{ label: '제품 소개', done: !!form.description.trim(), required: true }] : []),
      ...(CAMPAIGN_TOOL_MODE ? [] : [
        { label: '제품 소개', done: !!form.description.trim(), required: true },
        { label: '제품 제공 방식', done: !!form.product_provide, required: true },
      ]),
      // 도구 모드에는 픽스폴리오 담당자가 없어 연락받을 사람을 묻지 않는다.
      ...(CAMPAIGN_TOOL_MODE ? [] : [
        { label: '담당자 이름', done: !!form.contact_person.trim(), required: true },
        { label: '담당자 연락처', done: digitsOnly(form.contact_phone).length >= 9, required: true },
        { label: '담당자 이메일', done: isEmail(form.contact_email), required: true },
      ]),
    ],
    campaign: [
      { label: '진행 방식', done: !!form.reward_mode, required: true },
      { label: '업로드 채널', done: !!form.upload_channel, required: true },
      ...(mode.hasContentFormat
        ? [{ label: '콘텐츠 형식', done: !!form.content_format, required: true }]
        : []),
      ...(CAMPAIGN_TOOL_MODE ? [] : picksInfluencer
        ? [{ label: '광고 집행 예산', done: budgetKrw >= MIN_PAID_BUDGET, required: true }]
        : [{ label: mode.headcountLabel, done: applyHeadcount > 0, required: true }]),
      ...(isGroupBuy
        ? [
            { label: '판매 수수료', done: commissionRate > 0 && !badCommission, required: true },
            { label: '상품 가격', done: productPrice > 0, required: true },
            { label: '인플루언서 진행 가격', done: salePrice > 0 && !badSalePrice, required: true },
          ]
        : []),
      ...(hasRecruitPeriod
        ? [{ label: '모집기간', done: !!form.recruit_from && !!form.recruit_to, required: true }]
        : []),
      ...(hasUploadSchedule
        ? [
            { label: '업로드 일정', done: !!form.upload_from, required: true },
            ...(form.plan_required ? [{ label: '기획안 제출일', done: !!form.plan_due, required: true }] : []),
            ...(form.video_required ? [{ label: '영상 초안 제출일', done: !!form.video_due, required: true }] : []),
            { label: '정산 예정일', done: !!form.settle_due, required: true },
          ]
        : []),
      ...(CAMPAIGN_TOOL_MODE ? [] : [{ label: conceptLabel, done: !!form.video_concept.trim(), required: true }]),
    ],
    influencer: [
      { label: '성별', done: !!form.influencer_gender, required: true },
      { label: '연령', done: form.influencer_ages.length > 0, required: true },
      { label: 'SNS 채널 카테고리', done: !!form.sns_category, required: true },
      { label: '광고 목적', done: !!form.ad_objective, required: true },
      { label: '타겟 오디언스', done: !!form.target_audience.trim(), required: false },
      { label: '인플루언서 스타일', done: form.influencer_styles.length > 0, required: false },
      { label: '제외 조건', done: form.exclude_keywords.length > 0, required: false },
    ],
  }), [
    form, mode, picksInfluencer, isGroupBuy, hasRecruitPeriod, hasUploadSchedule, conceptLabel,
    applyHeadcount, commissionRate, productPrice, salePrice, badSalePrice,
    badCommission, budgetKrw, headcount, guideFiles, detailImages,
  ]);

  /** 그 단계에서 반드시 있어야 하는 것. 없으면 다음으로 넘기지 않는다. */
  const stepError = (key: string): string => {
    if (key === 'product') {
      if (!form.brand_name.trim()) return '브랜드명을 입력해 주세요.';
      if (!form.product_name.trim()) return '제품명을 입력해 주세요.';
      if (!form.category) return '제품 카테고리를 선택해 주세요.';
      // 제품 링크도 필수다. 인플루언서는 상세 페이지를 보고 지원을 정하고, 담당자는
      // 운영 콘솔에서 이 링크로 상품을 확인한 뒤 조건을 조율한다.
      if (!form.product_url.trim() && !CAMPAIGN_TOOL_MODE) return '제품 URL(상품 링크)을 입력해 주세요.';
      if (!CAMPAIGN_TOOL_MODE && !form.description.trim()) return '제품 소개를 입력해 주세요. 인플루언서가 가장 먼저 읽는 내용입니다.';
      if (CAMPAIGN_TOOL_MODE) {
        // 도구 모드에서는 가이드가 진행의 출발점이다. 모든 단계 링크에 같이 보이므로 등록할 때 받는다.
        if (guideUploading) return '가이드 파일을 올리는 중이에요. 잠시만 기다려 주세요.';
        if (isGroupBuy) {
          // 어필리에이트는 인플루언서가 상세 페이지를 보고 지원한다. 상품 링크를 받고 가이드는 선택.
          if (detailUploading) return '상세페이지 이미지를 올리는 중이에요. 잠시만 기다려 주세요.';
          if (detailImages.length === 0) return '상품 상세페이지 이미지를 올려 주세요.';
          if (!form.product_url.trim()) return '판매하는 상품 링크를 입력해 주세요.';
          if (!form.description.trim()) return '제품 소개를 입력해 주세요. 인플루언서가 지원할지 정할 때 가장 먼저 읽어요.';
          return '';
        }
        if (guideFiles.length === 0) return '콘텐츠 가이드 파일(PDF · 이미지)을 올려 주세요.';
        return '';
      }
      if (!form.contact_person.trim()) return '캠페인 담당자 이름을 입력해 주세요.';
      if (!contactPhoneDigits) return '캠페인 담당자 연락처를 입력해 주세요.';
      // 휴대폰(10~11)뿐 아니라 02 지역번호(9)로 적는 브랜드가 있어 9자리부터 받는다.
      if (contactPhoneDigits.length < 9) return '담당자 연락처를 끝까지 입력해 주세요.';
      // 이메일도 필수다. 계약서 · 세금계산서 · 정산 안내는 전화로 보낼 수 없는
      // 서류이고, 계정 이메일로 대신 보내면 대행사 계정에서는 이 캠페인을 모르는
      // 사람에게 간다.
      if (!form.contact_email.trim()) return '캠페인 담당자 이메일을 입력해 주세요.';
      if (!isEmail(form.contact_email)) return '담당자 이메일 주소를 다시 확인해 주세요.';
      return '';
    }
    if (key === 'campaign') {
      if (picksInfluencer) {
        if (!CAMPAIGN_TOOL_MODE && budgetKrw < MIN_PAID_BUDGET) {
          return `광고 집행 예산은 ${formatKoreanWon(MIN_PAID_BUDGET)}부터 입력할 수 있습니다.`;
        }
      } else if (applyHeadcount < 1) {
        return `${mode.headcountLabel}을 1명 이상 입력해 주세요.`;
      }
      if (isGroupBuy && badCommission) {
        return `판매 수수료는 ${COMMISSION_RANGE.min}% ~ ${COMMISSION_RANGE.max}% 사이로 입력해 주세요.`;
      }
      if (isGroupBuy) {
        if (productPrice < 1) return '상품 가격을 입력해 주세요.';
        if (salePrice < 1) return '인플루언서 진행 가격을 입력해 주세요.';
        if (badSalePrice) return '인플루언서 진행 가격은 상품 가격보다 높을 수 없습니다.';
      }
      if (hasRecruitPeriod) {
        if (!form.recruit_from || !form.recruit_to) return '모집기간을 선택해 주세요.';
        if (form.recruit_from > form.recruit_to) return '모집기간의 시작일이 마감일보다 늦습니다.';
      }
      if (hasUploadSchedule) {
        if (!form.upload_from) return '업로드 일정을 선택해 주세요.';
        if (form.upload_to && form.upload_from > form.upload_to) {
          return '업로드 일정의 시작일이 마감일보다 늦습니다.';
        }
        const scheduleError = scheduleOrderMessage(form);
        if (scheduleError) return scheduleError;
      }
      if (mode.hasContentFormat && !form.content_format) return '콘텐츠 형식을 골라 주세요.';
      if (!CAMPAIGN_TOOL_MODE && !form.video_concept.trim()) return `원하는 ${conceptLabel}을 적어 주세요.`;
      return '';
    }
    if (key === 'influencer') {
      if (form.influencer_ages.length === 0) return '희망 연령대를 한 개 이상 선택해 주세요.';
      if (!form.sns_category) return 'SNS 채널 카테고리를 선택해 주세요.';
      return '';
    }
    return '';
  };

  const goNext = () => {
    const err = stepError(steps[step].key);
    if (err) { onNotify(err, 'error'); return; }
    if (step === steps.length - 1) { submit(); return; }
    setStep(s => s + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goTo = (index: number) => {
    // 뒤로는 자유롭게, 앞으로는 지금 단계를 통과해야 한다.
    if (index <= step) { setStep(index); return; }
    const err = stepError(steps[step].key);
    if (err) { onNotify(err, 'error'); return; }
    setStep(index);
  };

  // ------------------------------------------------------------------ 제출
  const submit = async () => {
    if (gateText) { onNotify(gateText, 'error'); return; }
    for (let i = 0; i < steps.length; i++) {
      const err = stepError(steps[i].key);
      if (err) { setStep(i); onNotify(err, 'error'); return; }
    }

    setSubmitting(true);
    try {
      const requirements = derivedRequirements({
        mode: form.reward_mode,
        gender: form.influencer_gender,
        ages: form.influencer_ages,
        snsCategory: form.sns_category,
        styles: form.influencer_styles,
        excludes: form.exclude_keywords,
        headcount,
        channel: form.upload_channel,
      });

      const payload = {
        // 캠페인 유형은 진행 방식이 정한다. 공동구매는 협업 단계 묶음 자체가 달라서
        // (상품 정보 전달 → 판매 시작 → 수수료 정산) 서버가 type 으로 갈라 본다.
        type: mode.campaignType,
        // 물어보지 않고 만드는 값들. 예전에는 브랜드가 직접 적었다.
        title: derivedTitle(form.product_name, form.brand_name),
        description: form.description,
        brand_name: form.brand_name,
        thumbnail_url: form.thumbnail_url,
        guideline_files: guideFiles,
        detail_images: isGroupBuy ? detailImages : [],
        category: form.category,
        // 제품 협찬형은 지급할 광고비가 없다 — 보상 유형을 '제품 제공'으로 남기고
        // 금액은 비워 둔다. 0 을 넣으면 인플루언서 화면에 보상이 "0원"으로 크게 찍힌다.
        // 공동구매는 판매 수수료로 정산하므로 '수익 배분'으로 남긴다.
        reward_type: isBarter ? 'product' : isGroupBuy ? 'revenue_share' : 'fixed',
        reward_amount: '',
        requirements,
        max_applicants: headcount,
        // 모집기간. 지원을 받는 방식은 브랜드가 고른 기간을 그대로 쓰고, 담당자가
        // 후보를 찾아 오는 방식(광고비 지급형)은 목록에 걸리지 않으므로 예전처럼
        // 등록 즉시 ~ 희망 업로드 시작일로 둔다.
        start_date: hasRecruitPeriod ? (form.recruit_from || todayInSeoul()) : todayInSeoul(),
        end_date: hasRecruitPeriod ? (form.recruit_to || '') : (form.upload_from || ''),
        // 커머스형은 형식을 못 박지 않는다. 빈 값으로 저장하면 상세·명단 화면이
        // 형식 줄 자체를 그리지 않고, 담당자 단가도 형식에 묶이지 않는다.
        content_format: mode.hasContentFormat ? form.content_format : '',
        second_use_fee: 0,
        second_use_note: mode.secondUseNote,

        product_name: form.product_name,
        product_url: form.product_url,
        upload_channel: form.upload_channel,
        video_concept: form.video_concept,
        // 업로드 일정을 묻지 않는 방식은 방식을 바꾸기 전에 골라 둔 날짜가 남아 있어도 보내지 않는다.
        upload_from: hasUploadSchedule ? form.upload_from : '',
        upload_to: hasUploadSchedule ? form.upload_to : '',
        plan_due: hasUploadSchedule && form.plan_required ? form.plan_due : '',
        video_due: hasUploadSchedule && form.video_required ? form.video_due : '',
        settle_due: hasUploadSchedule ? form.settle_due : '',
        plan_required: form.plan_required,
        shipping_required: form.shipping_required,
        video_required: form.video_required,

        reward_mode: form.reward_mode,
        // 지원을 받아 고르는 방식에는 희망 인플루언서 조건이 없다. 폼에 남아 있는 값이
        // 있어도(방식을 바꾸기 전에 골라 둔 값) 보내지 않는다 — 조건으로 저장되면
        // 지원 화면에 "여성 20대 나노"가 걸려 지원 자체가 줄어든다.
        // 규모별 배분은 더 이상 받지 않는다. 예전 캠페인을 수정해 저장하면 비워진다.
        tier_counts: '',
        // 패키지를 걷어내기 전에 만들어진 화면들이 아직 이 값을 읽는다. 진행 방식에서
        // 짝이 되는 값을 남겨 둬야 그쪽에서 협업 단계를 엉뚱하게 잡지 않는다.
        package_tier: isBarter ? 'seeding' : 'full',
        product_provide: form.product_provide,
        ad_objective: picksInfluencer ? form.ad_objective : '',
        budget_krw: picksInfluencer && !CAMPAIGN_TOOL_MODE ? budgetKrw : 0,
        // 제품 협찬형의 협찬 인원. 컬럼은 예전 시딩 건수 칸을 그대로 쓴다.
        seeding_count: isBarter ? applyHeadcount : 0,
        groupbuy_commission_rate: isGroupBuy ? commissionRate : 0,
        groupbuy_product_price: isGroupBuy ? productPrice : 0,
        groupbuy_sale_price: isGroupBuy ? salePrice : 0,
        influencer_gender: picksInfluencer ? form.influencer_gender : 'any',
        influencer_ages: picksInfluencer ? form.influencer_ages : [],
        sns_category: picksInfluencer ? form.sns_category : '',
        // 규모(팔로워 구간)는 고르지 않는다. 담당자는 마이크로 인플루언서 중심으로 찾는다.
        follower_tiers: [],
        // 희망 최소 조회수는 더 이상 받지 않는다. 컬럼과 예전 캠페인의 값은 그대로
        // 두고(이미 저장된 조건이므로), 새로 등록하는 캠페인에서는 0 으로 남긴다.
        // 수정할 때는 아예 보내지 않는다 — 0 을 보내면 서버가 예전 값을 지웠다.
        ...(editing ? {} : { min_views: 0 }),
        influencer_styles: picksInfluencer ? form.influencer_styles : [],
        exclude_keywords: picksInfluencer ? form.exclude_keywords : [],
        target_audience: picksInfluencer ? form.target_audience : '',
        wanted_influencers: picksInfluencer ? form.wanted_influencers.trim() : '',

        // 담당자는 진행 방식과 무관하게 항상 보낸다. 어떤 방식이든 담당자가 브랜드에
        // 확인할 일이 생긴다.
        contact_person: form.contact_person.trim(),
        contact_phone: contactPhoneDigits,
        contact_email: form.contact_email.trim(),
      };

      const res = await fetch('/api/campaigns', {
        method: editing ? 'PATCH' : 'POST',
        headers: await authHeaders(
          { 'Content-Type': 'application/json' },
          { account: businessUsername },
        ),
        body: JSON.stringify(
          editing
            ? { id: editing.id, ...payload }
            : { ...payload, business_username: businessUsername },
        ),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        // 인증에서 막힌 경우는 입력 문제가 아니다. 원문("다른 계정의 정보에는…")만
        // 보여 주면 브랜드는 무엇을 고쳐야 하는지 알 수 없으니, 다시 로그인하라고
        // 알려 준다. 작성 내용은 임시 저장에 남아 있어 로그인 후 이어서 쓸 수 있다.
        if (res.status === 401 || res.status === 403) {
          onNotify(
            '로그인 정보가 만료되었습니다. 비즈니스 계정으로 다시 로그인하면 작성한 내용은 그대로 남아 있습니다.',
            'error',
          );
          return;
        }
        onNotify(err.error || (editing ? '수정 실패' : '등록 실패'), 'error');
        return;
      }
      if (!editing) {
        try { localStorage.removeItem(draftKey); } catch { /* 지우지 못해도 등록은 끝났다. */ }
      }
      const saved = await res.json().catch(() => ({}));
      onNotify(
        editing
          ? saved.requiresApproval ? '주요 내용이 변경되어 관리자 재승인 대기로 저장했습니다.' : '캠페인이 수정되었습니다.'
          : CAMPAIGN_TOOL_MODE && isGroupBuy
            ? '어필리에이트를 만들었어요. 인플루언서 어필리에이트 목록에 올라가 지원을 받고, 리스트업 요청도 할 수 있어요.'
          : CAMPAIGN_TOOL_MODE
            ? '캠페인을 만들었어요. 인플루언서 탭에서 인스타 프로필 링크로 함께할 분을 추가해 주세요.'
          : picksInfluencer
            ? '캠페인이 등록되었습니다. 담당자가 조건에 맞는 인플루언서를 찾아 리스트업해 드립니다.'
            : '캠페인이 등록되었습니다. 승인 후 캠페인 협업 목록에 올라가고, 지원자가 모이면 그 중에서 고르실 수 있습니다.',
      );
      onSaved();
    } catch {
      onNotify('서버 오류가 발생했습니다.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ------------------------------------------------------------------ 렌더 조각
  const chip = (active: boolean) =>
    `px-3 py-2 rounded-xl text-xs font-black border transition-colors ${
      active
        ? 'bg-slate-900 text-white border-slate-900'
        : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400'
    }`;

  // 협업 도구 모드: 일정 칸(기획안 · 영상 초안 · 업로드 · 정산)과 같은 단계로 보여 준다.
  const stageMarks = CAMPAIGN_TOOL_MODE
    ? ['콘텐츠 가이드', '제품 배송', '기획안', '영상 초안', '업로드', '정산'].map((label) => ({ label, included: true }))
    : stageMarksFor(form.reward_mode);

  /** 단계마다 하나씩. 단계가 빠질 수 있으니 목록이 아니라 key 로 찾는다. */
  const TIPS: Record<string, { title: string; body: string }> = {
    product: CAMPAIGN_TOOL_MODE
      ? {
          title: '무엇을 적으면 되나요?',
          body: '캠페인을 구분할 브랜드명 · 제품명 · 카테고리만 적으면 돼요. 촬영 방향이나 필수 문구는 콘텐츠 가이드 파일로 올려 두면 진행 화면과 모든 단계 링크에 함께 보여요.',
        }
      : {
          title: '제품 소개는 왜 필요할까요?',
          body: '인플루언서가 지원 여부를 정할 때 가장 먼저 읽는 내용입니다. 제품의 특징과 꼭 강조하고 싶은 점을 두세 줄로 적어 주세요.',
        },
    campaign: CAMPAIGN_TOOL_MODE
      ? {
          title: '일정은 어떻게 쓰이나요?',
          body: '여기서 정한 기획안 · 영상 초안 · 업로드 · 정산 날짜가 인플루언서마다 단계 마감으로 들어가고 캘린더에 그대로 찍혀요. 마감은 진행하면서 사람마다 바꿀 수 있어요.',
        }
      : {
      title: picksInfluencer
        ? '예산은 어떻게 정할까요?'
        : isGroupBuy
          ? '커머스는 무엇이 다를까요?'
          : '제품 협찬형은 무엇이 다를까요?',
      body: picksInfluencer
        ? '쓸 수 있는 총액을 적어 주세요. 담당자가 이 예산 안에서 진행할 후보를 리스트업해 드리고, 1인 금액은 후보를 확정할 때 정해집니다.'
        : isGroupBuy
          ? '캠페인 협업 목록에 올라가고, 판매를 함께할 인플루언서가 직접 지원합니다. 광고비 대신 판매 수수료로 정산하며, 콘텐츠 검수와 수수료 정산 단계가 있습니다.'
          : '캠페인 협업 목록에 올라가고, 인플루언서가 직접 지원합니다. 광고비 없이 제품만 제공하므로 구성안·콘텐츠 검수 단계가 없고, 가이드를 전달한 뒤 업로드를 확인하는 흐름으로 진행됩니다.',
        },
    influencer: {
      title: '왜 마이크로 인플루언서일까요?',
      body: '팬층이 뚜렷한 마이크로 인플루언서 여러 명이 같은 시기에 올리면 반응률이 안정적이고 구매 전환으로 이어지기 쉽습니다. 조건만 정해 주시면 담당자가 맞는 후보를 리스트업해 드립니다.',
    },
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
      {cropperSrc && (
        <ImageCropper src={cropperSrc} onCrop={handleCropConfirm} onCancel={handleCropCancel} aspectRatio={1} />
      )}

      {/* ------------------------------------------------------------ 본문 */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="px-5 md:px-7 pt-6 pb-4 border-b border-slate-100">
          <h2 className="text-xl font-black text-slate-900">
            {editing ? '캠페인 수정' : '캠페인 등록'}
          </h2>
          <p className="text-xs text-slate-400 font-medium mt-1">
            {CAMPAIGN_TOOL_MODE
              ? '등록 후 인플루언서를 추가하고 단계별 링크로 진행해요.'
              : `${steps.length}단계만 채우면 담당자가 이어서 진행합니다. 제목과 지원 조건은 적으신 내용으로 자동 정리됩니다.`}
          </p>
          {gateText && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-bold text-amber-800 flex items-center justify-between gap-2 flex-wrap">
              <span>{gateText}</span>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('navigate-membership'))}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[12.5px] font-black text-amber-800"
              >
                멤버십 보기
              </button>
            </div>
          )}

          {/* 저장된 초안은 물어보고 되살린다. 새 캠페인을 등록하러 온 사람에게 지난
              내용이 이미 채워져 있으면 어디가 예전 값인지 몰라 한 칸씩 지워야 한다. */}
          {savedDraft && (
            <div className="mt-4 rounded-2xl border border-blue-100 bg-blue-50 p-4">
              <p className="text-xs font-black text-blue-900">
                작성하던 캠페인이 있습니다
                {savedDraft.product_name ? ` · ${savedDraft.product_name}` : ''}
              </p>
              <p className="text-[12.5px] text-blue-700 font-medium mt-1 leading-relaxed">
                이어서 작성하거나, 지금 화면(빈 폼)에서 새로 시작하실 수 있습니다.
              </p>
              <div className="flex items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={restoreDraft}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-[12.5px] font-black hover:bg-blue-700"
                >
                  이어서 작성
                </button>
                <button
                  type="button"
                  onClick={() => setSavedDraft(null)}
                  className="px-3.5 py-2 rounded-xl bg-white border border-blue-200 text-blue-700 text-[12.5px] font-black hover:bg-blue-100"
                >
                  새로 시작
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1 mt-5 overflow-x-auto">
            {steps.map((s, i) => (
              <React.Fragment key={s.key}>
                <button type="button" onClick={() => goTo(i)} className="flex items-center gap-2 flex-shrink-0 group">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-black transition-colors ${
                      i === step ? 'bg-slate-900 text-white' : i < step ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {i < step ? '✓' : i + 1}
                  </span>
                  <span className={`text-[12.5px] font-black whitespace-nowrap ${i === step ? 'text-slate-900' : 'text-slate-400 group-hover:text-slate-600'}`}>
                    {s.label}
                  </span>
                </button>
                {i < steps.length - 1 && <span className="flex-1 h-px bg-slate-200 min-w-[16px]" />}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="px-5 md:px-7 py-6 space-y-5">
          {/* ---------------------------------------------- ① 제품 정보 */}
          {stepKey === 'product' && (
            <>
              {/* 도구 모드: 무엇을 만들지 먼저 고른다. 어필리에이트는 상품 링크 · 소개가 필요해 첫 단계가 달라진다. */}
              {CAMPAIGN_TOOL_MODE && !editing && pickableModes.length > 1 && (
                <div>
                  <label className={LABEL}>무엇을 만들까요? *</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {pickableModes.map(m => {
                      const active = form.reward_mode === m.value;
                      return (
                        <button
                          key={m.value}
                          type="button"
                          onClick={() => patch('reward_mode', m.value)}
                          aria-pressed={active}
                          className={`text-left p-3 rounded-xl border-2 transition-colors ${active ? 'border-slate-900 bg-slate-50' : 'border-slate-100 hover:border-slate-300'}`}
                        >
                          <span className="inline-block px-1.5 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-black">{m.tagline}</span>
                          <p className="text-[13px] font-black text-slate-900 mt-1.5">{m.value === 'groupbuy' ? '어필리에이트 (공구)' : '광고 캠페인'}</p>
                          <p className="text-[12px] text-slate-500 font-medium mt-1 leading-snug">{m.value === 'groupbuy' ? AFFILIATE_TOOL_LINE : TOOL_MODE_LINE}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={LABEL}>브랜드명 *</label>
                  <input
                    type="text"
                    value={form.brand_name}
                    onChange={e => patch('brand_name', e.target.value)}
                    className={INPUT}
                    placeholder="픽스폴리오"
                  />
                </div>
                <div>
                  <label className={LABEL}>제품명 *</label>
                  <input
                    type="text"
                    value={form.product_name}
                    onChange={e => patch('product_name', e.target.value)}
                    className={INPUT}
                    placeholder="수분 진정 크림 50ml"
                  />
                </div>
              </div>

              <div>
                <label className={LABEL}>제품 대표 이미지</label>
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center flex-shrink-0">
                    {thumbnailPreview ? (
                      <img src={thumbnailPreview} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[12px] font-black text-slate-300">이미지</span>
                    )}
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingImage}
                      className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black disabled:opacity-50"
                    >
                      {uploadingImage ? '업로드 중...' : thumbnailPreview ? '이미지 변경' : '이미지 선택'}
                    </button>
                    <p className="text-[12.5px] text-slate-400 font-medium mt-1.5">JPG · PNG · 5MB 이하</p>
                  </div>
                  <input ref={fileInputRef} type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                </div>
              </div>

              <div>
                {CAMPAIGN_TOOL_MODE && isGroupBuy && (
                <div>
                  <label className={LABEL}>상품 상세페이지 *</label>
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-4">
                    {detailImages.length > 0 && (
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 mb-3">
                        {detailImages.map((f, i) => (
                          <div key={`${f.url}-${i}`} className="relative aspect-[3/4] rounded-xl overflow-hidden border border-slate-100 bg-white">
                            <img src={f.url} alt={f.name} className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => setDetailImages(prev => prev.filter((_, j) => j !== i))}
                              aria-label={`${f.name} 삭제`}
                              className="whitespace-nowrap absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white text-[12px] font-black"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => detailInputRef.current?.click()}
                        disabled={detailUploading}
                        className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black disabled:opacity-50 flex-shrink-0"
                      >
                        {detailUploading ? '올리는 중...' : detailImages.length ? '이미지 더 올리기' : '상세페이지 올리기'}
                      </button>
                      <p className="text-[12.5px] text-slate-400 font-medium">상세페이지 캡처나 이미지를 순서대로 올려 주세요. 인플루언서가 지원하기 전에 그대로 봐요.</p>
                    </div>
                    <input
                      ref={detailInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={e => void addDetailImages(e.target.files)}
                      className="hidden"
                    />
                  </div>
                </div>
              )}
                <label className={`${LABEL} ${CAMPAIGN_TOOL_MODE && isGroupBuy ? 'mt-5' : ''}`}>{CAMPAIGN_TOOL_MODE && !isGroupBuy ? '콘텐츠 가이드 *' : '콘텐츠 가이드'}</label>
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-4">
                  {guideFiles.length > 0 && (
                    <ul className="space-y-1.5 mb-3">
                      {guideFiles.map((f, i) => (
                        <li key={`${f.url}-${i}`} className="flex items-center gap-2 rounded-xl bg-white border border-slate-100 px-3 py-2">
                          <span className="text-[12px] font-black text-slate-400 flex-shrink-0">
                            {/pdf/i.test(f.mimeType || f.name) ? 'PDF' : '이미지'}
                          </span>
                          <a href={f.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 text-xs font-bold text-slate-700 truncate hover:underline">
                            {f.name}
                          </a>
                          <button
                            type="button"
                            onClick={() => setGuideFiles(prev => prev.filter((_, j) => j !== i))}
                            className="text-[12.5px] font-black text-slate-400 hover:text-red-500 flex-shrink-0"
                          >
                            삭제
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => guideInputRef.current?.click()}
                      disabled={guideUploading}
                      className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black disabled:opacity-50 flex-shrink-0"
                    >
                      {guideUploading ? '올리는 중...' : guideFiles.length ? '파일 더 올리기' : '가이드 파일 올리기'}
                    </button>
                    <p className="text-[12.5px] text-slate-400 font-medium">
                      {CAMPAIGN_TOOL_MODE && isGroupBuy
                        ? 'PDF · 이미지 · 선택 사항이에요. 촬영 방향이나 필수 문구가 있으면 올려 주세요.'
                        : CAMPAIGN_TOOL_MODE
                        ? 'PDF · 이미지. 인플루언서가 모든 단계 링크에서 바로 열어 봐요.'
                        : 'PDF · 이미지 · 선택 사항이에요. 나중에 진행사항에서 올려도 돼요.'}
                    </p>
                  </div>
                  <input
                    ref={guideInputRef}
                    type="file"
                    accept="application/pdf,image/*"
                    multiple
                    onChange={e => void addGuideFiles(e.target.files)}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={LABEL}>제품 카테고리 *</label>
                  <select value={form.category} onChange={e => patch('category', e.target.value)} className={INPUT}>
                    {categories.map(c => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL}>{CAMPAIGN_TOOL_MODE ? '제품 URL' : '제품 URL *'}</label>
                  <input
                    type="url"
                    value={form.product_url}
                    onChange={e => patch('product_url', e.target.value)}
                    className={INPUT}
                    placeholder="상품 상세 페이지 링크 (예: https://...)"
                  />
                </div>
              </div>

              {(!CAMPAIGN_TOOL_MODE || isGroupBuy) && (
              <div>
                <label className={LABEL}>제품 소개 *</label>
                <textarea
                  value={form.description}
                  onChange={e => patch('description', e.target.value)}
                  rows={5}
                  maxLength={1000}
                  className={INPUT}
                  placeholder="제품의 특징과 꼭 강조하고 싶은 점을 적어 주세요."
                />
                <p className="text-[12.5px] text-slate-400 font-medium mt-1 text-right">
                  {form.description.length}/1,000
                </p>
              </div>
              )}

              {!CAMPAIGN_TOOL_MODE && (<>
              <div>
                <label className={LABEL}>제품 제공 방식 *</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PRODUCT_PROVIDE.map(p => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => patch('product_provide', p.value)}
                      className={`text-left px-4 py-3 rounded-xl border transition-colors ${
                        form.product_provide === p.value
                          ? 'border-slate-900 bg-slate-50'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`w-4 h-4 rounded-full border-[5px] flex-shrink-0 ${
                            form.product_provide === p.value ? 'border-slate-900' : 'border-slate-200'
                          }`}
                        />
                        <span className="text-sm font-black text-slate-900">{p.label}</span>
                      </span>
                      <span className="block text-[12.5px] text-slate-400 font-medium mt-1 pl-6">{p.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
              </>)}

              {/*
                캠페인 담당자.

                계정 가입 정보에 적힌 연락처만으로는 부족했다. 대행사 계정 하나로 여러
                브랜드를 올리거나 가입한 사람이 이미 퇴사한 경우, 담당자가 전화를 걸면
                이 캠페인을 모르는 사람이 받는다. 그래서 캠페인마다 "이 건으로 물어볼
                사람"을 받는다.

                지난 캠페인 값을 자동으로 채우지 않고 버튼으로 두는 이유: 미리 채워
                두면 담당이 바뀐 캠페인에도 예전 사람의 번호가 그대로 저장된다. 대신
                한 번 누르면 채워지므로 매번 다시 적을 필요는 없다.
              */}
              {!CAMPAIGN_TOOL_MODE && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <p className="text-xs font-black text-slate-900">캠페인 담당자 *</p>
                    <p className="text-[12.5px] text-slate-500 font-medium mt-0.5">
                      이 캠페인 진행 중 픽스폴리오 담당자가 연락할 분입니다. 제품 발송,
                      촬영 일정, 2차 활용처럼 브리프로 답이 안 나오는 건을 여기로 확인합니다.
                    </p>
                  </div>
                  {!editing && lastContact?.person && lastContact?.phone && (
                    <button
                      type="button"
                      onClick={() => setForm(prev => ({
                        ...prev,
                        contact_person: lastContact.person,
                        contact_phone: formatPhoneInput(lastContact.phone),
                        contact_email: lastContact.email || prev.contact_email,
                      }))}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-[12.5px] font-black text-slate-600 hover:border-slate-500 flex-shrink-0"
                    >
                      지난 캠페인과 동일
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={LABEL}>담당자 이름 *</label>
                    <input
                      type="text"
                      value={form.contact_person}
                      onChange={e => patch('contact_person', e.target.value.slice(0, 60))}
                      className={INPUT}
                      placeholder="김담당"
                    />
                  </div>
                  <div>
                    <label className={LABEL}>담당자 연락처 *</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      value={form.contact_phone}
                      onChange={e => patch('contact_phone', formatPhoneInput(e.target.value))}
                      className={INPUT}
                      placeholder="010-0000-0000"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label className={LABEL}>담당자 이메일 *</label>
                  <input
                    type="email"
                    value={form.contact_email}
                    onChange={e => patch('contact_email', e.target.value.slice(0, 200))}
                    className={INPUT}
                    placeholder="manager@brand.com"
                  />
                  <p className="text-[12.5px] text-slate-400 font-medium mt-1.5">
                    계약서 · 세금계산서 · 정산 안내가 이 주소로 갑니다.
                  </p>
                </div>
              </div>
              )}
            </>
          )}

          {/* ---------------------------------------------- ② 캠페인 설정 */}
          {stepKey === 'campaign' && (
            <>
              {!CAMPAIGN_TOOL_MODE && (
              <div>
                <label className={LABEL}>진행 방식 *</label>
                {/* 방식을 한 줄에 나란히 둔다 — 나란히 보이지 않으면 무엇을 고르는지
                    비교가 안 되고, 두 줄로 접히면 마지막 방식이 덤처럼 보인다. */}
                <div className={`grid grid-cols-1 ${pickableModes.length >= 3 ? 'sm:grid-cols-3' : pickableModes.length === 2 ? 'sm:grid-cols-2' : ''} gap-2`}>
                  {pickableModes.map(m => {
                    const active = form.reward_mode === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => patch('reward_mode', m.value)}
                        className={`text-left p-3 rounded-xl border-2 transition-colors ${
                          active ? 'border-slate-900 bg-slate-50' : 'border-slate-100 hover:border-slate-300'
                        }`}
                      >
                        <span className="inline-block px-1.5 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-black">
                          {m.tagline}
                        </span>
                        <p className="text-[13px] font-black text-slate-900 mt-1.5">{m.label}</p>
                        <p className="text-[12px] text-slate-500 font-medium mt-1 leading-snug">
                          {CAMPAIGN_TOOL_MODE ? (m.value === 'groupbuy' ? AFFILIATE_TOOL_LINE : TOOL_MODE_LINE) : <>{m.lines[0]}<br />{m.lines[1]}</>}
                        </p>
                        {/* 지원을 받는 방식인지 아닌지가 이후 단계를 바꾼다. 고르기 전에 알려 준다. */}
                        {!CAMPAIGN_TOOL_MODE && <p className="text-[11px] font-black text-slate-400 mt-1.5 leading-snug">
                          {m.openApply && m.managerListup
                            ? '목록에 노출해 지원을 받고 · 담당자도 후보를 리스트업'
                            : m.openApply ? '캠페인 협업 목록에 노출 · 인플루언서가 직접 지원' : '목록에 노출하지 않고 담당자가 후보를 리스트업'}
                        </p>}
                      </button>
                    );
                  })}
                </div>
              </div>
              )}

              {/* 진행 방식이 정하는 단계. 협업 화면에 실제로 생기는 단계와 짝을 맞춰 둔다.
                  제품 협찬형·커머스형은 담당자가 화면 밖에서 진행하므로 단계를 약속으로
                  내걸지 않고, 무엇이 대신 일어나는지만 적는다. */}
              {!mode.hasWorkroom ? (
                <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                  <p className="text-[12.5px] font-black text-slate-700">{mode.label} 진행 방법</p>
                  <p className="text-[12.5px] text-slate-500 font-medium mt-1.5 leading-relaxed break-keep">
                    {CAMPAIGN_TOOL_MODE && isGroupBuy
                      ? '등록하면 인플루언서 어필리에이트 목록에 올라가 지원을 받아요. 지원자를 확인해 함께할 분을 고르고, 판매 · 배송 · 수수료 지급은 브랜드에서 직접 진행해요. 리스트업 요청을 하면 픽스폴리오가 판매에 맞는 인플루언서도 찾아 드려요.'
                      : '지원자를 수락하면 픽스폴리오 담당자가 배정되어 브랜드와 인플루언서 양쪽에 직접 연락해 조건과 일정을 정리합니다. 화면에서 단계를 하나씩 눌러 진행하지 않아도 됩니다.'}
                  </p>
                  {!(CAMPAIGN_TOOL_MODE && isGroupBuy) && <p className="text-[12.5px] text-slate-400 font-medium mt-1.5">{mode.secondUseNote}</p>}
                </div>
              ) : (
              <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                <p className="text-[12.5px] font-black text-slate-700 mb-3">{mode.label} 진행 단계</p>
                <div className="flex items-center gap-1 overflow-x-auto pb-1">
                  {stageMarks.map((s, i) => (
                    <React.Fragment key={s.label}>
                      <div className="flex flex-col items-center gap-1.5 flex-shrink-0 w-[76px]">
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-[12.5px] font-black ${
                            s.included ? 'bg-slate-900 text-white' : 'bg-white text-slate-300 border border-slate-200'
                          }`}
                        >
                          {s.included ? '✓' : '—'}
                        </span>
                        <span className={`text-[12px] font-black text-center leading-tight ${s.included ? 'text-slate-700' : 'text-slate-300'}`}>
                          {s.label}
                        </span>
                      </div>
                      {i < stageMarks.length - 1 && <span className="w-4 h-px bg-slate-200 flex-shrink-0" />}
                    </React.Fragment>
                  ))}
                </div>
                <p className="text-[12.5px] text-slate-400 font-medium mt-2">
                  {CAMPAIGN_TOOL_MODE
                    ? '단계마다 인플루언서에게 보낼 링크가 만들어져요.'
                    : `${mode.secondUseNote} · 제외된 단계는 협업에도 생기지 않습니다.`}
                </p>
              </div>
              )}

              <div>
                <label className={LABEL}>업로드 채널 *</label>
                <div className="flex gap-2">
                  {CHANNELS.map(c => (
                    <button key={c} type="button" onClick={() => patch('upload_channel', c)} className={chip(form.upload_channel === c)}>
                      {c}
                    </button>
                  ))}
                </div>
                {/* 유튜브·틱톡은 산출물 규격과 검수 기준이 달라 아직 받지 않는다. */}
                <p className="text-[12.5px] text-slate-400 font-medium mt-1.5">
                  현재는 인스타그램 캠페인만 진행합니다.
                </p>
              </div>

              {/* 콘텐츠 형식. 인플루언서의 지급 단가(릴스 단가 · 피드 단가)가 이
                  선택으로 갈리므로, 예산을 적기 전에 고르는 자리에 둔다.
                  커머스형은 묻지 않는다 — 판매가 목적이라 인플루언서가 자기 계정에서
                  가장 잘 팔리는 형태로 자유롭게 만드는 쪽이 낫다. */}
              {mode.hasContentFormat && (
              <div>
                <label className={LABEL}>콘텐츠 형식 *</label>
                <div className="grid grid-cols-2 gap-2">
                  {CONTENT_FORMATS.map(f => {
                    const active = form.content_format === f.value;
                    return (
                      <button
                        key={f.value}
                        type="button"
                        onClick={() => patch('content_format', f.value)}
                        className={`text-left px-4 py-3 rounded-xl border transition-colors ${
                          active
                            ? 'bg-slate-900 border-slate-900'
                            : 'bg-white border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        <span className={`block text-xs font-black ${active ? 'text-white' : 'text-slate-700'}`}>
                          {f.label}
                        </span>
                        <span className={`block text-[12.5px] font-medium mt-0.5 leading-relaxed break-keep ${active ? 'text-white/60' : 'text-slate-400'}`}>
                          {f.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              )}

              {CAMPAIGN_TOOL_MODE ? null : picksInfluencer ? (
                <div>
                  <label className={LABEL}>광고 집행 예산 *</label>
                  <div className="flex items-center gap-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.budget_krw}
                      onChange={e => patch('budget_krw', formatNumberWithCommas(digitsOnly(e.target.value)))}
                      className={`${INPUT} max-w-[220px]`}
                      placeholder="50,000,000"
                    />
                    <span className="text-sm font-black text-slate-500">원</span>
                  </div>
                  <p className="text-[12.5px] text-slate-400 font-medium mt-1.5">
                    쓸 수 있는 총액을 적어 주세요. 담당자가 이 예산 안에서 후보를 리스트업합니다.
                  </p>
                </div>
              ) : (
                <div>
                  <label className={LABEL}>{mode.headcountLabel} *</label>
                  <div className="flex items-center gap-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.apply_headcount}
                      onChange={e => patch('apply_headcount', digitsOnly(e.target.value))}
                      className={`${INPUT} max-w-[160px]`}
                      placeholder="20"
                    />
                    <span className="text-sm font-black text-slate-500">명</span>
                  </div>
                  <p className="text-[12.5px] text-slate-400 font-medium mt-1.5">
                    {isBarter
                      ? '제품을 협찬할 인플루언서 수입니다. 지원자 중에서 이 인원만큼 골라 진행합니다.'
                      : '함께 판매할 인플루언서 수입니다. 지원자 중에서 이 인원만큼 골라 진행합니다.'}
                  </p>
                </div>
              )}

              {/* 수수료율은 담당자에게만 전달되는 값이다. 인플루언서 화면에는
                  "담당자와 협의"로만 나가고 숫자는 노출되지 않는다 — 실제 수수료는
                  담당자가 인플루언서와 이야기하며 정하기 때문에, 먼저 보여 준
                  숫자가 확정 조건처럼 읽히면 조율이 어려워진다. */}
              {isGroupBuy && (
                <div>
                  <label className={LABEL}>{CAMPAIGN_TOOL_MODE ? '인플루언서 수수료 *' : '희망 판매 수수료 *'}</label>
                  <div className="flex items-center gap-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={form.commission_rate}
                      onChange={e => patch('commission_rate', digitsOnly(e.target.value).slice(0, 2))}
                      className={`${INPUT} max-w-[120px]`}
                      placeholder="15"
                    />
                    <span className="text-sm font-black text-slate-500">%</span>
                  </div>
                  <p className={`text-[12.5px] font-medium mt-1.5 ${badCommission && form.commission_rate ? 'text-rose-500 font-black' : 'text-slate-400'}`}>
                    판매 금액에서 인플루언서에게 지급할 비율입니다. {COMMISSION_RANGE.min}% ~ {COMMISSION_RANGE.max}% 사이로 적어 주세요.
                    {CAMPAIGN_TOOL_MODE ? (
                      <>
                        <br />
                        <span className="text-blue-600 font-black">픽스폴리오 수수료는 없어요.</span> 인플루언서가 지원할 때 이 비율을 보고, 수수료는 브랜드가 인플루언서에게 직접 지급해요.
                      </>
                    ) : (
                      <>
                        <br />
                        <span className="text-blue-600 font-black">입력하신 % 안에 픽스폴리오 수수료 5%가 포함됩니다.</span>
                        <br />
                        이 비율은 담당자에게만 전달되고 캠페인 화면에는 노출되지 않습니다. 최종 수수료는 담당자가 인플루언서와 협의해 정합니다.
                      </>
                    )}
                  </p>
                </div>
              )}

              {/* 공동구매는 정가보다 싸게 파는 것이 전제라 정가와 진행 가격을 따로 받는다.
                  두 값이 있어야 인플루언서가 "얼마짜리를 얼마에 파는지" 보고 지원을 정한다. */}
              {isGroupBuy && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={LABEL}>상품 가격 *</label>
                    <div className="flex items-center gap-3">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={form.product_price}
                        onChange={e => patch('product_price', formatNumberWithCommas(digitsOnly(e.target.value).slice(0, 9)))}
                        className={`${INPUT} max-w-[200px]`}
                        placeholder="39,000"
                      />
                      <span className="text-sm font-black text-slate-500">원</span>
                    </div>
                    <p className="text-[12.5px] text-slate-400 font-medium mt-1.5">평소 판매하는 정가입니다.</p>
                  </div>
                  <div>
                    <label className={LABEL}>인플루언서 진행 가격 *</label>
                    <div className="flex items-center gap-3">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={form.sale_price}
                        onChange={e => patch('sale_price', formatNumberWithCommas(digitsOnly(e.target.value).slice(0, 9)))}
                        className={`${INPUT} max-w-[200px]`}
                        placeholder="29,000"
                      />
                      <span className="text-sm font-black text-slate-500">원</span>
                    </div>
                    <p className={`text-[12.5px] font-medium mt-1.5 ${badSalePrice ? 'text-rose-500 font-black' : 'text-slate-400'}`}>
                      {badSalePrice
                        ? '진행 가격은 상품 가격보다 높을 수 없습니다.'
                        : discountRate > 0
                          ? `할인이 적용된 공동구매 판매가입니다. 정가 대비 ${discountRate}% 할인`
                          : '할인이 적용된 공동구매 판매가입니다.'}
                    </p>
                  </div>
                </div>
              )}

              {/* 모집기간. 지원을 받는 방식만 있다 — 담당자가 후보를 찾아 오는
                  캠페인은 목록에 걸리지 않으므로 모집이라는 개념이 없다.
                  마감일이 지나면 목록에서 내려가고 서버가 지원을 막는다. */}
              {hasRecruitPeriod && (
                <div>
                  <label className={LABEL}>모집기간 *</label>
                  <DateRangeCalendar
                    from={form.recruit_from}
                    to={form.recruit_to}
                    onChange={(nextFrom, nextTo) =>
                      setForm(p => ({ ...p, recruit_from: nextFrom, recruit_to: nextTo }))
                    }
                  />
                  <p className="text-[12.5px] text-slate-400 font-medium mt-1.5 leading-relaxed break-keep">
                    마감일까지 캠페인 협업 목록에 노출되고 인플루언서가 지원할 수 있습니다.
                    마감일이 지나면 목록에서 자동으로 내려가고 지원도 닫힙니다.
                  </p>
                </div>
              )}

              {hasUploadSchedule && (
                <div className="space-y-4">
                  <div>
                    <label className={LABEL}>진행 일정 *</label>
                    <p className="text-[12.5px] text-slate-400 font-medium leading-relaxed break-keep">
                      정한 날짜가 인플루언서별 단계 마감일이 되고, 캠페인 캘린더에 그대로 나와요. 특정 인플루언서만 일정이 다르면 진행 보드에서 따로 바꿀 수 있어요.
                    </p>
                  </div>
                  {/* 제품 배송. 날짜는 없고, 배송이 없는 캠페인이면 꺼서 기획안부터 시작한다. */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-black text-slate-700">제품 배송</span>
                      <label className="flex items-center gap-1.5 text-[12.5px] font-bold text-slate-500 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={!form.shipping_required}
                          onChange={(e) => setForm(p => ({ ...p, shipping_required: !e.target.checked }))}
                        />
                        배송 없음
                      </label>
                    </div>
                    <p className="text-[12.5px] text-slate-400 font-medium bg-slate-50 rounded-xl px-4 py-3">
                      {form.shipping_required
                        ? '인플루언서가 배송지를 남기면 송장을 입력해 발송해요. 발송하면 기획안 단계가 열려요.'
                        : '배송 단계 없이 기획안부터 시작해요.'}
                    </p>
                  </div>
                  <ScheduleDateRow
                    label="기획안 제출일"
                    value={form.plan_due}
                    enabled={form.plan_required}
                    onToggle={(on) => setForm(p => ({ ...p, plan_required: on }))}
                    onChange={(v) => setForm(p => ({ ...p, plan_due: v }))}
                  />
                  <ScheduleDateRow
                    label="영상 초안 제출일"
                    value={form.video_due}
                    enabled={form.video_required}
                    onToggle={(on) => setForm(p => ({ ...p, video_required: on }))}
                    onChange={(v) => setForm(p => ({ ...p, video_due: v }))}
                  />
                  <div>
                    <label className={LABEL}>업로드 일정 *</label>
                    <DateRangeCalendar
                      from={form.upload_from}
                      to={form.upload_to}
                      onChange={(nextFrom, nextTo) =>
                        setForm(p => ({ ...p, upload_from: nextFrom, upload_to: nextTo }))
                      }
                    />
                    <p className="text-[12.5px] text-slate-400 font-medium mt-1.5 break-keep">마감일까지 올리면 돼요. 마감일을 고르지 않으면 시작일이 마감이에요.</p>
                  </div>
                  <ScheduleDateRow
                    label="정산 예정일"
                    value={form.settle_due}
                    onChange={(v) => setForm(p => ({ ...p, settle_due: v }))}
                  />
                </div>
              )}

              {!CAMPAIGN_TOOL_MODE && (
              <div>
                <label className={LABEL}>{conceptLabel} *</label>
                <textarea
                  value={form.video_concept}
                  onChange={e => patch('video_concept', e.target.value)}
                  rows={4}
                  maxLength={500}
                  className={INPUT}
                  placeholder={
                    isShortformFormat
                      ? '예) 아침 세안 후 바르는 장면으로 시작해, 발림성과 흡수력을 클로즈업으로 보여 주세요.'
                      : '예) 세면대에 제품을 놓고 찍은 사진 한 장과 텍스처 클로즈업을 함께 올려 주세요.'
                  }
                />
                <p className="text-[12.5px] text-slate-400 font-medium mt-1 text-right">
                  {form.video_concept.length}/500
                </p>
              </div>
              )}
            </>
          )}

          {/* ---------------------------------------------- ③ 희망 인플루언서 */}
          {stepKey === 'influencer' && (
            <>
              <div>
                <label className={LABEL}>성별 *</label>
                <div className="flex gap-2">
                  {GENDERS.map(g => (
                    <button key={g.value} type="button" onClick={() => patch('influencer_gender', g.value)} className={chip(form.influencer_gender === g.value)}>
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={LABEL}>연령 * <span className="text-slate-400 font-bold">(복수 선택)</span></label>
                <div className="flex flex-wrap gap-2">
                  {AGE_BANDS.map(a => (
                    <button key={a} type="button" onClick={() => toggle('influencer_ages', a)} className={chip(form.influencer_ages.includes(a))}>
                      {a}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={LABEL}>SNS 채널 카테고리 *</label>
                <select value={form.sns_category} onChange={e => patch('sns_category', e.target.value)} className={INPUT}>
                  {categories.map(c => (
                    <option key={c.value} value={c.label === '카테고리 선택' ? '' : c.label}>{c.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={LABEL}>광고 목적 *</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {AD_OBJECTIVES.map(o => {
                    const active = form.ad_objective === o.value;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        onClick={() => patch('ad_objective', o.value)}
                        className={`text-left p-4 rounded-2xl border-2 transition-colors ${
                          active ? 'border-slate-900 bg-slate-50' : 'border-slate-100 hover:border-slate-300'
                        }`}
                      >
                        <span className="text-lg">{o.icon}</span>
                        <p className="text-sm font-black text-slate-900 mt-1">{o.label}</p>
                        <p className="text-[12.5px] text-slate-500 font-medium mt-1 leading-relaxed">
                          {o.lines[0]}<br />{o.lines[1]}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className={LABEL}>타겟 오디언스</label>
                <input
                  type="text"
                  value={form.target_audience}
                  onChange={e => patch('target_audience', e.target.value)}
                  className={INPUT}
                  placeholder="예) 민감성 피부로 고민하는 20대 후반 직장인"
                />
                <p className="text-[12.5px] text-slate-400 font-medium mt-1">
                  제품을 쓸 사람을 적어 주세요. 인플루언서 조건과 함께 담당자에게 전달됩니다.
                </p>
              </div>

              <div>
                <label className={LABEL}>인플루언서 스타일</label>
                <div className="flex flex-wrap gap-2">
                  {INFLUENCER_STYLES.map(s => (
                    <button key={s} type="button" onClick={() => toggle('influencer_styles', s)} className={chip(form.influencer_styles.includes(s))}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={LABEL}>함께하고 싶은 인플루언서 <span className="text-slate-400 font-bold">(선택)</span></label>
                <p className="text-[12.5px] text-blue-600 font-bold mb-2 leading-relaxed">
                  픽스폴리오 리스트업과 별개로, 진행을 원하는 인플루언서가 있다면 알려 주세요. 담당자가 직접 연락해 리스트업에 올려 드리고, 캠페인당 2명까지는 선정 인원에서 빼 드려요.
                </p>
                <textarea
                  value={form.wanted_influencers}
                  onChange={e => patch('wanted_influencers', e.target.value)}
                  rows={2}
                  maxLength={1000}
                  placeholder="인스타그램 아이디나 프로필 링크 (예: @picksfolio, 여러 명이면 쉼표로 구분)"
                  className={`${INPUT} resize-y`}
                />
              </div>

              <div>
                <label className={LABEL}>제외하고 싶은 인플루언서</label>
                <div className="flex flex-wrap gap-2">
                  {EXCLUDE_KEYWORDS.map(s => (
                    <button key={s} type="button" onClick={() => toggle('exclude_keywords', s)} className={chip(form.exclude_keywords.includes(s))}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-5 md:px-7 py-4 border-t border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (step === 0 ? onCancel() : setStep(s => s - 1))}
            className="px-4 py-2.5 rounded-xl text-xs font-black text-slate-500 hover:bg-slate-100 transition-colors"
          >
            {step === 0 ? '취소' : '이전으로'}
          </button>
          <button
            type="button"
            onClick={goNext}
            disabled={submitting}
            className="px-6 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {submitting
              ? '저장 중...'
              : step === steps.length - 1
                ? (editing ? '수정 완료' : '캠페인 생성 완료')
                : '다음 →'}
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------ 사이드바 */}
      <aside className="lg:sticky lg:top-6 space-y-3">
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-black text-slate-900">{steps[step]?.label}</p>
            <span className="text-[12px] font-black text-slate-400">{step + 1} / {steps.length}</span>
          </div>
          <p className="text-[12.5px] text-slate-400 font-medium mt-0.5">{steps[step]?.hint}</p>

          <div className="mt-4 space-y-1.5">
            {(fieldStates[stepKey] || []).map(f => (
              <div key={f.label} className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-bold text-slate-500 truncate">
                  {f.label}
                  {f.required && <span className="text-rose-400 ml-0.5">*</span>}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[12px] font-black flex-shrink-0 ${
                    f.done
                      ? 'bg-emerald-50 text-emerald-600'
                      : f.required
                        ? 'bg-rose-50 text-rose-500'
                        : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {f.done ? '완료' : '미입력'}
                </span>
              </div>
            ))}
          </div>

          {!editing && savedAt && (
            <p className="text-[12px] font-black text-emerald-600 mt-4">✓ 자동 저장됨 · {savedAt}</p>
          )}
        </div>

        {/* 지금까지 고른 것으로 정해진 조건. 인원을 배분하면 바로 바뀐다. */}
        {step >= 1 && (
          <div className="bg-slate-900 rounded-2xl p-5 text-white">
            <p className="text-[12.5px] font-black text-white/60">현재 설정</p>
            <p className="text-sm font-black mt-2">{mode.label}</p>
            <div className="mt-3 space-y-1.5 text-[12.5px] font-bold">
              {!picksInfluencer && (
                <div className="flex items-center justify-between">
                  <span className="text-white/50">{mode.headcountLabel}</span>
                  <span>{headcount}명</span>
                </div>
              )}
              {CAMPAIGN_TOOL_MODE ? null : picksInfluencer ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-white/50">집행 예산</span>
                    <span>{formatKoreanWon(budgetKrw) || '0원'}</span>
                  </div>
                </>
              ) : (
                <>
                  {isGroupBuy && (
                    <div className="flex items-center justify-between">
                      <span className="text-white/50">{CAMPAIGN_TOOL_MODE ? '인플루언서 수수료' : '희망 판매 수수료'}</span>
                      <span>{commissionRate > 0 ? (CAMPAIGN_TOOL_MODE ? `${commissionRate}%` : `${commissionRate}% (담당자 전달용)`) : '-'}</span>
                    </div>
                  )}
                  {isGroupBuy && (
                    <div className="flex items-center justify-between">
                      <span className="text-white/50">상품 가격</span>
                      <span>{productPrice > 0 ? `${formatNumberWithCommas(productPrice)}원` : '-'}</span>
                    </div>
                  )}
                  {isGroupBuy && (
                    <div className="flex items-center justify-between">
                      <span className="text-white/50">진행 가격</span>
                      <span>
                        {salePrice > 0 ? `${formatNumberWithCommas(salePrice)}원` : '-'}
                        {discountRate > 0 && <span className="text-rose-300"> ({discountRate}%↓)</span>}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-white/50">인플루언서</span>
                    <span>지원자 중 선택</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between">
                <span className="text-white/50">채널</span>
                <span>{form.upload_channel}</span>
              </div>
              {mode.hasContentFormat ? (
                <div className="flex items-center justify-between">
                  <span className="text-white/50">형식</span>
                  <span>{contentFormatLabel(form.content_format)}</span>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <span className="text-white/50">형식</span>
                  <span>자유 (인플루언서 선택)</span>
                </div>
              )}
              {hasRecruitPeriod && form.recruit_from && (
                <div className="flex items-center justify-between">
                  <span className="text-white/50">모집</span>
                  <span>{form.recruit_from}{form.recruit_to ? ` ~ ${form.recruit_to}` : ''}</span>
                </div>
              )}
              {hasUploadSchedule && form.upload_from && (
                <div className="flex items-center justify-between">
                  <span className="text-white/50">업로드</span>
                  <span>{form.upload_from}{form.upload_to ? ` ~ ${form.upload_to}` : ''}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 후보 수를 숫자로 약속하지 않는다. 리스트업은 담당자가 캠페인을 확인한 뒤
            만들고, 조건에 맞는 사람이 몇 명인지는 그때 정해진다. 등록 화면에서
            "약 N명"을 보여 주면 지키지 못할 약속이 된다. */}
        {stepKey === 'influencer' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
            <p className="text-xs font-black text-slate-900">담당자에게 전달되는 조건</p>
            <p className="text-[12.5px] text-slate-500 font-medium mt-2 leading-relaxed">
              등록하시면 담당자가 아래 조건으로 후보를 찾아 리스트업해 드립니다.
              보시고 마음에 드는 후보만 남기면 됩니다.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                GENDERS.find(g => g.value === form.influencer_gender)?.label,
                ...form.influencer_ages,
                form.sns_category,
                ...form.influencer_styles,
              ]
                .filter(Boolean)
                .map((label, i) => (
                  <span key={`${label}-${i}`} className="px-2 py-1 rounded-full bg-slate-100 text-slate-600 text-[12px] font-black">
                    {label}
                  </span>
                ))}
            </div>
          </div>
        )}

        {/* 지원을 받아 고르는 방식은 리스트업이 없다. 대신 지원이 어떻게 들어오고
            누가 고르는지를 등록 전에 적어 둔다 — 등록 후 "지원자가 왜 없나요"를 가장
            많이 묻는 지점이다. */}
        {!picksInfluencer && stepKey === 'campaign' && (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
            <p className="text-xs font-black text-slate-900">지원은 이렇게 들어옵니다</p>
            <ol className="mt-3 space-y-2">
              {[
                '등록하시면 담당자 승인 후 캠페인 협업 목록에 올라갑니다.',
                '조건을 보고 인플루언서가 직접 지원합니다.',
                `지원자 목록에서 함께할 분을 ${mode.headcountLabel}만큼 고르시면 담당자가 협업을 만들어 드립니다.`,
              ].map((line, i) => (
                <li key={i} className="flex gap-2">
                  <span className="w-4 h-4 rounded-full bg-slate-900 text-white text-[11px] font-black flex items-center justify-center flex-shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  <span className="text-[12.5px] text-slate-500 font-medium leading-relaxed">{line}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="bg-amber-50 rounded-2xl border border-amber-100 p-5">
          <p className="text-[12.5px] font-black text-amber-700">작성 Tip</p>
          <p className="text-xs font-black text-amber-900 mt-2">{TIPS[stepKey].title}</p>
          <p className="text-[12.5px] text-amber-700 font-medium mt-1.5 leading-relaxed">{TIPS[stepKey].body}</p>
        </div>
      </aside>
    </div>
  );
};

export default CampaignRegisterWizard;
