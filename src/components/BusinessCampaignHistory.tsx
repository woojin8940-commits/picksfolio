import { buildXlsx, downloadBlob, type Cell } from '../utils/xlsxWriter';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { authHeaders } from '../services/apiService';
import { formatKoreanWon, formatNumberWithCommas } from '../utils/formatters';
import AdBoostModal from './AdBoostModal';
import { instagramPostUrl } from '../utils/instagramPostUrl';
import { useLanguage } from '../contexts/LanguageContext';

/** 캠페인 카테고리 값(beauty 등)의 화면 이름. 필터에 영문 값이 그대로 보이지 않게 한다. */
const CATEGORY_LABEL: Record<string, string> = {
  beauty: '뷰티', fashion: '패션', food: '식품', lifestyle: '라이프스타일', travel: '여행', health: '건강',
  tech: 'IT/테크', parenting: '육아', pet: '반려동물', interior: '인테리어', sports: '스포츠',
  entertainment: '엔터테인먼트', education: '교육', other: '기타',
};

/**
 * 캠페인 이력 — 지난 캠페인에서 올라간 게시물의 성과.
 *
 * 브랜드가 두 번째 캠페인을 열 때 가장 먼저 하는 질문은 "지난번에 뭐가 잘 됐지"다.
 * 캠페인 관리 화면은 진행 중인 건을 다루는 곳이라 끝난 캠페인이 목록에서 사라지고,
 * 그래서 브랜드는 매번 처음부터 다시 고르게 된다. 이 화면은 그 반대편이다 — 끝난
 * 것부터 본다.
 *
 * 숫자는 추정하지 않는다. 게시물 지표는 인플루언서 채널의 메타 연동으로 받아온
 * 값만 쓰고, 맞춰지지 않은 게시물은 "집계 전"으로 두고 이유를 적는다(업로드 전 /
 * 연동 없음 / 최근 목록에서 밀려남). 절반만 집계된 조회수를 전체처럼 보여 주면
 * 브랜드는 그 CPV 를 근거로 다음 예산을 잘못 잡는다. 그래서 집계 커버리지
 * (게시물 N건 중 M건)를 숫자 옆에 항상 같이 적는다.
 *
 * 캠페인이 쌓이면 한 번에 다 보내는 방식은 무겁다(게시물 · 인사이트까지 실린다). 그래서
 * 기간 · 상태 · 카테고리 · 캠페인명 · 인플루언서 조건과 정렬을 서버에 넘기고, 한 쪽에
 * 20건씩 받는다. 위쪽 합계는 그 쪽이 아니라 "조건에 맞는 전체" 기준이다.
 *
 * 이 화면은 브랜드가 인플루언서와 진행한 협업의 성과만 본다. 브랜드 자기 계정 · 페이지의
 * 게시물 반응은 싣지 않는다. 부스팅한 광고의 성과는 광고 현황에서 본다.
 *
 * 캠페인별 보기: 캠페인 하나를 고르면 위 합계가 그 캠페인 기준이 되고, 그 캠페인이 바로 펼쳐진다.
 */

interface BusinessCampaignHistoryProps {
  businessUsername: string;
  companyName: string;
  /** 부스팅 요청 뒤 광고 현황으로 넘어갈 수 있게 해 준다. */
  onViewAdStatus?: () => void;
  /**
   * 'affiliate' 면 어필리에이트 이력만 보여 준다(캠페인 메뉴가 없어져 브랜드 이력은 어필리에이트뿐이다).
   * 상품 하나 = 이력 한 건, 선정된 인플루언서 한 명 = 게시물 한 건. 게시물 주소 · 코드는 인플루언서가
   * MY 어필리에이트에 올린 업로드 링크 · 파트너십 코드이고, 광고비 · CPV 대신 판매액을 보여 준다.
   */
  source?: 'campaign' | 'affiliate';
}

type PostMetric = {
  views: number;
  likes: number;
  comments: number;
  /** 공유 수. 인사이트로 받지 못한 게시물은 null(또는 예전 캐시라 없음). */
  shares?: number | null;
  thumbnailUrl: string;
  permalink: string;
  timestamp: string;
  from: 'reels' | 'feed';
};

type HistoryPost = {
  collabId: string;
  creatorUsername: string;
  instagramHandle: string;
  status: string;
  cancelled: boolean;
  uploadUrl: string;
  fee: number;
  followers: number;
  metricsSource: string;
  /**
   * 인플루언서가 업로드 단계에 남긴 브랜디드 콘텐츠 파트너십 코드.
   *
   * 브랜드가 이 게시물을 자기 광고로 돌릴 수 있는지를 가르는 값이다. 코드가 없으면
   * 메타에서 그 게시물을 광고 소재로 지정할 수 없으니, 버튼을 눌러 보고 나서
   * 막히는 대신 목록에서 미리 '코드 없음'으로 보여 준다.
   */
  partnershipCode: string;
  /**
   * 업로드 단계에 함께 올라온 클린본 영상. 코드와 한 쌍으로 쓰인다 — 코드로 게시물을
   * 광고 소재로 지정하고, 새 소재로 편집해 돌릴 때 이 원본 파일이 필요하다.
   */
  cleanFileUrl: string;
  cleanFileName: string;
  metrics: PostMetric | null;
  /**
   * 도달 · 저장수. 인플루언서가 인사이트를 연동했고 최근 릴스에서 찾은 게시물만 값이 있다.
   * 못 받은 값은 null 이다 — 0 으로 두면 아무도 안 봤거나 저장하지 않은 게시물로 읽힌다.
   */
  insights?: { reach: number | null; saved: number | null } | null;
  /** 지표를 마지막으로 받아 온 시각. 엑셀의 "마지막 수집일". */
  collectedAt?: string | null;
  profileImage?: string;
  reason: string;
  /** 어필리에이트: 이 인플루언서 전용 링크의 판매액 · 주문 수(취소 · 환불 제외). */
  sales?: number;
  orders?: number;
  /** 종합 점수(0~100). 같은 조건의 게시물끼리 비교한 백분위 평균. 집계가 없으면 null. */
  score?: number | null;
};

/** 인플루언서 종합 순위 한 줄(조건에 맞는 게시물의 종합 점수 평균). */
type CreatorRank = {
  creatorUsername: string;
  instagramHandle: string;
  posts: number;
  campaigns: number;
  score: number;
  avgViews: number;
  avgReach: number;
  cpv: number;
  sales: number;
};

type HistoryCampaign = {
  id: string;
  title: string;
  category: string;
  type: string;
  status: string;
  /** 협업 메뉴에서 내린 캠페인. 이력에는 그대로 남는다(기록이므로). */
  removed?: boolean;
  /** 회사 안의 담당자(관리자 또는 직원 이름). */
  ownerName?: string;
  rewardMode: string;
  thumbnailUrl: string;
  startDate: string;
  endDate: string;
  budgetKrw: number;
  createdAt: string | null;
  collabs: number;
  uploaded: number;
  matched: number;
  views: number;
  likes: number;
  comments: number;
  /** 공유 수 합계 — 공유 수를 받은 게시물(sharesMatched)만 더한 값. */
  shares?: number;
  sharesMatched?: number;
  spend: number;
  /** CPV 의 분자 — 지표가 맞춰진 게시물의 지급액만. spend 는 확정 지급액 전부다. */
  measuredSpend: number;
  cpv: number;
  /** 도달 · 저장수 합계와, 그 값을 받은 게시물 수. */
  reach?: number;
  saved?: number;
  insightsMatched?: number;
  /** 어필리에이트: 이 상품이 픽스폴리오를 통해 팔린 금액 · 주문 수. */
  sales?: number;
  orders?: number;
  /** 어필리에이트: 상품의 지금 판매 상태(on_sale · paused · ended · deleted …). */
  saleState?: string;
  /** 종합 점수(0~100). 게시물당 평균 지표를 다른 캠페인과 비교한 백분위 평균. */
  score?: number | null;
  posts: HistoryPost[];
};

type HistoryTotals = {
  campaigns: number;
  collabs: number;
  uploaded: number;
  matched: number;
  views: number;
  reactions: number;
  comments: number;
  shares: number;
  sharesMatched: number;
  spend: number;
  measuredSpend: number;
  cpv: number;
  reach: number;
  saved: number;
  insightsMatched: number;
  sales?: number;
  orders?: number;
};

const EMPTY_TOTALS: HistoryTotals = {
  campaigns: 0, collabs: 0, uploaded: 0, matched: 0, views: 0, reactions: 0,
  comments: 0, shares: 0, sharesMatched: 0, spend: 0, measuredSpend: 0, cpv: 0,
  reach: 0, saved: 0, insightsMatched: 0,
};

/** 팔로워 분포 한 칸. 서버는 메타가 준 키(F · 18-24 · KR)와 인원 수를 그대로 보낸다. */
type AudienceSlice = { key: string; value: number };
type CreatorAudience = {
  gender: AudienceSlice[];
  age: AudienceSlice[];
  country: AudienceSlice[];
  reason: string;
  fetchedAt: string;
};

/** 성별 이름은 화면 언어로 직접 붙인다(비율과 한 줄로 묶여 번역 사전으로는 맞출 수 없다). */
const GENDER_LABEL: Record<string, Record<string, string>> = {
  ko: { F: '여성', M: '남성' },
  en: { F: 'Women', M: 'Men' },
  ja: { F: '女性', M: '男性' },
};

/** 받은 값 안에서의 비율(%). 10% 이상은 정수, 그 아래는 소수 한 자리. */
const shareOf = (value: number, total: number): number => {
  if (!total) return 0;
  const pct = (value / total) * 100;
  return pct >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10;
};

/** 국가 코드 → 지금 화면 언어의 이름. 브라우저가 이름을 모르면 코드 그대로 둔다. */
const regionName = (code: string, language: string): string => {
  try {
    const names = new Intl.DisplayNames([language], { type: 'region' });
    return names.of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
};

/**
 * 협업한 인플루언서의 팔로워 분포 — 성별 · 많은 연령대 두 칸 · 많은 국가 세 칸.
 *
 * 브랜드가 묻는 것은 "우리 타깃에게 닿았나"라서, 그래프 대신 읽히는 비율 한 줄씩만 둔다.
 * 메타는 팔로워 100명 미만이거나 집계 전인 계정에 분포를 주지 않는다. 그때는 이유를 적는다.
 */
const AudienceSummary: React.FC<{ audience?: CreatorAudience }> = ({ audience }) => {
  const { language } = useLanguage();
  if (!audience) return null;
  const genderTotal = audience.gender.reduce((sum, r) => sum + r.value, 0);
  const ageTotal = audience.age.reduce((sum, r) => sum + r.value, 0);
  const countryTotal = audience.country.reduce((sum, r) => sum + r.value, 0);
  const hasAny = genderTotal + ageTotal + countryTotal > 0;
  return (
    <div className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2">
      <p className="text-[12px] font-black text-slate-500">팔로워 분포</p>
      {hasAny ? (
        <div className="mt-1 space-y-0.5 text-[12px] font-bold text-slate-600 leading-snug">
          {genderTotal > 0 && (
            <p>
              <span className="text-slate-400">성별 </span>
              {audience.gender
                .filter((r) => r.key.toUpperCase() !== 'U')
                .map((r) => `${(GENDER_LABEL[language] || GENDER_LABEL.ko)[r.key.toUpperCase()] || r.key} ${shareOf(r.value, genderTotal)}%`)
                .join(' · ')}
            </p>
          )}
          {ageTotal > 0 && (
            <p>
              <span className="text-slate-400">연령 </span>
              {[...audience.age]
                .sort((a, b) => b.value - a.value)
                .slice(0, 2)
                .map((r) => `${r.key} ${shareOf(r.value, ageTotal)}%`)
                .join(' · ')}
            </p>
          )}
          {countryTotal > 0 && (
            <p>
              <span className="text-slate-400">국가 </span>
              {[...audience.country]
                .sort((a, b) => b.value - a.value)
                .slice(0, 3)
                .map((r) => `${regionName(r.key, language)} ${shareOf(r.value, countryTotal)}%`)
                .join(' · ')}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-0.5 text-[12px] text-slate-400 font-medium leading-snug">
          {audience.reason === 'few_followers'
            ? '팔로워 100명 이상인 계정부터 인스타그램이 분포를 제공합니다.'
            : '인스타그램이 아직 분포를 집계하지 않았습니다.'}
        </p>
      )}
    </div>
  );
};

/** 지표를 못 붙인 이유를 브랜드가 할 일로 바꿔서 적는다. */
const REASON_LABEL: Record<string, string> = {
  not_uploaded: '업로드 전',
  not_linked: '파트너십 코드 확인 필요',
  plan_locked: '스타트부터 집계',
  out_of_window: '집계 전',
  cancelled: '취소된 협업',
};

/**
 * 저장소 파일을 "내려받기"로 여는 주소.
 *
 * 스토리지는 download 값이 붙은 요청만 첨부파일로 내려보낸다. 링크에 download 속성만
 * 달아도 다른 도메인의 파일에는 듣지 않고, 그러면 클린본 영상이 새 탭에서 재생되기만
 * 한다 — 브랜드가 하려던 일은 그 파일을 광고 소재로 쓰기 위해 받는 것이다.
 */
const downloadHref = (url: string, name: string) => {
  if (!/^https?:\/\//i.test(url)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}download=${encodeURIComponent(name || 'file')}`;
};

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  active: { label: '모집중', cls: 'bg-emerald-50 text-emerald-600' },
  closed: { label: '마감', cls: 'bg-slate-100 text-slate-500' },
  completed: { label: '종료', cls: 'bg-slate-100 text-slate-500' },
  draft: { label: '작성 중', cls: 'bg-amber-50 text-amber-600' },
  pending: { label: '승인 대기', cls: 'bg-amber-50 text-amber-600' },
  rejected: { label: '반려', cls: 'bg-rose-50 text-rose-500' },
  // 서버가 실제로 쓰는 상태 값. 없으면 화면에 'inactive' 같은 코드가 그대로 찍혔다.
  inactive: { label: '마감', cls: 'bg-slate-100 text-slate-500' },
  pending_approval: { label: '승인 대기', cls: 'bg-amber-50 text-amber-600' },
  admin_rejected: { label: '반려', cls: 'bg-rose-50 text-rose-500' },
};

/** 모집중이 아니면 전부 '마감' 쪽으로 묶는다. 이력 화면에서 필요한 구분은 그 둘이다. */
type StatusFilter = '' | 'open' | 'closed';

/**
 * 이력을 가르는 기준은 카테고리가 아니라 성과다. 브랜드가 "지난번에 뭐가 잘 됐지"를
 * 물을 때 알고 싶은 건 그게 패션 캠페인이었는지가 아니라 조회수·댓글·공유·CPV 중
 * 어느 쪽으로 잘 됐는지다. 그래서 카테고리 구분을 빼고 그 축의 정렬만 남긴다.
 *
 * 좋아요를 댓글과 묶어 보던 축은 댓글과 공유로 나눴다. 좋아요는 스쳐 가며 누르는
 * 반응이라 콘텐츠가 대화를 만들었는지(댓글), 남에게 퍼졌는지(공유)를 가려 주지 못한다.
 */
type SortKey = 'recent' | 'overall' | 'views' | 'reach' | 'comments' | 'shares' | 'cpv' | 'sales';

const SORT_TABS: [SortKey, string][] = [
  ['recent', '최신순'],
  ['overall', '종합순'],
  ['views', '조회수순'],
  ['reach', '도달순'],
  ['comments', '댓글순'],
  ['shares', '공유순'],
  ['cpv', 'CPV순'],
];

/** 한 쪽에 보이는 캠페인 수. */
const PAGE_SIZE = 20;

type PeriodKey = 'all' | 'month' | '3m' | '6m' | 'year' | 'custom';
const PERIOD_TABS: [PeriodKey, string][] = [
  ['all', '전체 기간'],
  ['month', '이번 달'],
  ['3m', '최근 3개월'],
  ['6m', '최근 6개월'],
  ['year', '올해'],
  ['custom', '직접 선택'],
];

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 기간 버튼 → 서버에 넘길 from · to(YYYY-MM-DD). 비어 있으면 그쪽 끝은 열려 있다. */
const periodRange = (key: PeriodKey, customFrom: string, customTo: string): { from: string; to: string } => {
  const now = new Date();
  const today = ymd(now);
  switch (key) {
    case 'month':
      return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
    case '3m':
      return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 3, now.getDate())), to: today };
    case '6m':
      return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 6, now.getDate())), to: today };
    case 'year':
      return { from: `${now.getFullYear()}-01-01`, to: today };
    case 'custom':
      return { from: customFrom, to: customTo };
    default:
      return { from: '', to: '' };
  }
};

type Pagination = { page: number; pageSize: number; totalCount: number; pageCount: number };

/** 검색어는 치는 동안 매번 부르지 않고 잠깐 멈췄을 때 넘긴다. */
const useDebounced = <T,>(value: T, ms = 350): T => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
};

/** 페이지 번호 줄 — 지금 쪽 앞뒤 두 쪽과 처음 · 끝. */
const pageNumbers = (page: number, count: number): (number | '…')[] => {
  const set = new Set([1, count, page - 2, page - 1, page, page + 1, page + 2].filter((n) => n >= 1 && n <= count));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('…');
    out.push(n);
  });
  return out;
};
/** 어필리에이트 이력은 광고비가 없어 CPV 대신 판매액순으로 본다. */
const AFFILIATE_SORT_TABS: [SortKey, string][] = [
  ['recent', '최신순'],
  ['overall', '종합순'],
  ['sales', '판매액순'],
  ['views', '조회수순'],
  ['comments', '댓글순'],
  ['shares', '공유순'],
];

const Kpi: React.FC<{ label: string; value: string; unit?: string; hint?: string; pending?: boolean }> = ({
  label, value, unit, hint, pending,
}) => (
  <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
    <p className="text-[12px] font-black text-slate-400">{label}</p>
    <p className={`text-lg font-black mt-1.5 ${pending ? 'text-slate-300' : 'text-slate-900'}`}>
      {value}
      {unit && <span className="text-[12.5px] font-bold ml-0.5">{unit}</span>}
    </p>
    {pending && (
      <span className="inline-block mt-2 px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 text-[12px] font-black">
        집계 전
      </span>
    )}
    {hint && <p className="text-[12px] text-slate-400 font-medium mt-2 leading-tight">{hint}</p>}
  </div>
);

const BusinessCampaignHistory: React.FC<BusinessCampaignHistoryProps> = ({ businessUsername, onViewAdStatus, source = 'campaign' }) => {
  const cleanUsername = (businessUsername || '').replace(/^biz\//, '').toLowerCase();
  const affiliate = source === 'affiliate';
  const cacheKey = `picks_biz_${affiliate ? 'affiliate' : 'campaign'}_history_${cleanUsername}`;

  const cached = useMemo(() => {
    try {
      const rawCache = localStorage.getItem(cacheKey);
      return rawCache ? JSON.parse(rawCache) : null;
    } catch { return null; }
  }, [cacheKey]);

  const [campaigns, setCampaigns] = useState<HistoryCampaign[]>(cached?.campaigns || []);
  const [totals, setTotals] = useState<HistoryTotals>({ ...EMPTY_TOTALS, ...(cached?.totals || {}) });
  /** 협업한 인플루언서별 팔로워 분포. 연동하지 않았거나 인사이트를 끈 인플루언서는 없다. */
  const [audiences, setAudiences] = useState<Record<string, CreatorAudience>>(cached?.audiences || {});
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [sort, setSort] = useState<SortKey>('recent');
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [titleQuery, setTitleQuery] = useState('');
  const [creatorQuery, setCreatorQuery] = useState('');
  const [category, setCategory] = useState('');
  /** 캠페인별 보기 — 비어 있으면 모든 캠페인. */
  const [campaignId, setCampaignId] = useState('');
  /** 내가 맡은 캠페인만 / 회사 전체(관리자 · 직원 모두). 성과만 보이고 연락처는 담당자 화면에만 있다. */
  const [scope, setScope] = useState<'mine' | 'company'>('mine');
  const [campaignOptions, setCampaignOptions] = useState<{ id: string; title: string; startDate: string | null }[]>(
    cached?.campaignOptions || [],
  );
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState<string[]>(cached?.categories || []);
  const [creatorRanking, setCreatorRanking] = useState<CreatorRank[]>(cached?.creatorRanking || []);
  const [accountTotals, setAccountTotals] = useState<{ campaigns: number; views: number }>(
    cached?.accountTotals || { campaigns: 0, views: 0 },
  );
  const [pagination, setPagination] = useState<Pagination>(
    cached?.pagination || { page: 1, pageSize: PAGE_SIZE, totalCount: (cached?.campaigns || []).length, pageCount: 1 },
  );
  /** 조건을 바꿔 다시 읽는 중. 처음 읽을 때(loading)와 달리 지난 목록을 흐리게 남겨 둔다. */
  const [refreshing, setRefreshing] = useState(false);
  const debouncedTitle = useDebounced(titleQuery.trim());
  const debouncedCreator = useDebounced(creatorQuery.trim());
  const range = periodRange(period, customFrom, customTo);
  const [openId, setOpenId] = useState<string | null>(null);
  /** 이력에서 삭제 중인 어필리에이트 상품. */
  const [removingId, setRemovingId] = useState('');
  /** 부스팅 창을 연 게시물. 창이 캠페인 제목·인플루언서·썸네일을 그대로 받아 쓴다. */
  const [boostTarget, setBoostTarget] = useState<{ campaign: HistoryCampaign; post: HistoryPost } | null>(null);
  // 광고 현황에서 연동한 메타 계정·광고 계정. 연동 전이면 아래 광고·페이지 칸을 그리지 않는다.

  // 조건이 바뀌면 첫 쪽부터 다시 본다.
  useEffect(() => {
    setPage(1);
  }, [sort, status, period, customFrom, customTo, debouncedTitle, debouncedCreator, category, campaignId, scope]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (affiliate) params.set('source', 'affiliate');
    if (range.from) params.set('from', range.from);
    if (range.to) params.set('to', range.to);
    if (status) params.set('status', status);
    if (category) params.set('category', category);
    if (campaignId) params.set('campaignId', campaignId);
    if (!affiliate && scope === 'company') params.set('scope', 'company');
    if (debouncedTitle) params.set('q', debouncedTitle);
    if (debouncedCreator) params.set('creator', debouncedCreator);
    if (sort !== 'recent') params.set('sort', sort);
    params.set('page', String(page));
    params.set('pageSize', String(PAGE_SIZE));
    return params.toString();
  }, [affiliate, range.from, range.to, status, category, campaignId, scope, debouncedTitle, debouncedCreator, sort, page]);
  /**
   * 엑셀로 내려받기 — 지금 고른 조건(캠페인 · 기간 · 내 캠페인/브랜드 전체) 그대로, 쪽을 나누지 않고.
   * 시트 1은 캠페인별 요약, 시트 2는 인플루언서별 상세(마지막 수집일 포함).
   */
  const [exporting, setExporting] = useState(false);
  const exportXlsx = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams(queryString);
      params.delete('page');
      params.delete('pageSize');
      params.set('export', '1');
      const res = await fetch(`/api/business/campaign-history/${encodeURIComponent(cleanUsername)}?${params.toString()}`, {
        headers: await authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || '엑셀로 내려받지 못했어요.');
        return;
      }
      const list: HistoryCampaign[] = Array.isArray(data.campaigns) ? data.campaigns : [];
      const day = (v: unknown) => String(v || '').slice(0, 10);
      const num = (v: unknown): Cell => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      const summary: Cell[][] = [[
        '캠페인', '담당자', '카테고리', '시작일', '종료일', '인플루언서', '업로드', '광고비 합계',
        '조회수', '좋아요', '댓글', '공유', '도달', '저장', 'CPV',
      ]];
      const detail: Cell[][] = [[
        '캠페인', '인스타그램', '팔로워', '광고비', '상태', '게시물 링크', '파트너십 코드',
        '조회수', '좋아요', '댓글', '공유', '도달', '저장', '마지막 수집일',
      ]];
      for (const c of list) {
        summary.push([
          c.title || '제목 없음', c.ownerName || '', c.category || '', day(c.startDate), day(c.endDate),
          c.collabs, c.uploaded, c.spend, c.views, c.likes, c.comments,
          (c.sharesMatched || 0) > 0 ? num(c.shares) : null,
          (c.insightsMatched || 0) > 0 ? num(c.reach) : null,
          (c.insightsMatched || 0) > 0 ? num(c.saved) : null,
          c.cpv > 0 ? c.cpv : null,
        ]);
        for (const p of c.posts) {
          const m = p.metrics;
          detail.push([
            c.title || '제목 없음',
            p.instagramHandle ? `@${p.instagramHandle.replace(/^@/, '')}` : p.creatorUsername,
            p.followers > 0 ? p.followers : null,
            p.fee > 0 ? p.fee : null,
            p.cancelled ? '취소' : p.uploadUrl ? '업로드 완료' : '업로드 전',
            p.uploadUrl || '',
            p.partnershipCode || '',
            m ? num(m.views) : null,
            m ? num(m.likes) : null,
            m ? num(m.comments) : null,
            m ? num(m.shares ?? null) : null,
            num(p.insights?.reach ?? null),
            num(p.insights?.saved ?? null),
            m && p.collectedAt ? day(p.collectedAt) : '',
          ]);
        }
      }
      const blob = buildXlsx([
        { name: '캠페인별 요약', rows: summary, widths: [32, 12, 12, 12, 12, 10, 8, 14, 12, 10, 10, 10, 12, 10, 10] },
        { name: '인플루언서별 상세', rows: detail, widths: [32, 20, 10, 12, 12, 44, 24, 12, 10, 10, 10, 12, 10, 14] },
      ]);
      const stamp = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '');
      downloadBlob(blob, `캠페인이력_${stamp}.xlsx`);
    } catch {
      setError('엑셀로 내려받지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setExporting(false);
    }
  };

  /** 아무 조건 없이 첫 쪽을 볼 때만 기기에 남겨 둔다(다음에 열 때 바로 그린다). */
  const isDefaultView = !range.from && !range.to && !status && !category && !campaignId && scope === 'mine' && !debouncedTitle && !debouncedCreator && sort === 'recent' && page === 1;

  const requestSeq = React.useRef(0);
  /** 스타터 멤버십: 성과 숫자를 받지 않는다(스탠다드부터). */
  const [metricsLocked, setMetricsLocked] = useState(false);
  const fetchHistory = useCallback(async () => {
    const seq = ++requestSeq.current;
    setRefreshing(true);
    try {
      const res = await fetch(`/api/business/campaign-history/${encodeURIComponent(cleanUsername)}?${queryString}`, {
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (seq !== requestSeq.current) return;
      if (!res.ok) {
        setError(data?.error || '캠페인 이력을 불러오지 못했습니다.');
        return;
      }
      setCampaigns(data.campaigns || []);
      setTotals({ ...EMPTY_TOTALS, ...(data.totals || {}) });
      setAccountTotals(data.accountTotals || { campaigns: 0, views: 0 });
      setCategories(Array.isArray(data.categories) ? data.categories : []);
      setCreatorRanking(Array.isArray(data.creatorRanking) ? data.creatorRanking : []);
      setCampaignOptions(Array.isArray(data.campaignOptions) ? data.campaignOptions : []);
      // 캠페인 하나를 골랐으면 그 캠페인을 바로 펼쳐 인플루언서별 성과를 보여 준다.
      if (campaignId && Array.isArray(data.campaigns) && data.campaigns.length === 1) {
        setOpenId(String(data.campaigns[0].id));
      }
      setPagination(data.pagination || { page: 1, pageSize: PAGE_SIZE, totalCount: (data.campaigns || []).length, pageCount: 1 });
      setAudiences(data.audiences || {});
      setMetricsLocked(data.metricsLocked === true);
      setError('');
      if (isDefaultView) {
        try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      }
    } catch {
      if (seq === requestSeq.current) setError('네트워크 상태를 확인해 주세요.');
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [cleanUsername, cacheKey, queryString, isDefaultView, campaignId]);

  useEffect(() => { fetchHistory(); }, [fetchHistory]);

  // 판매가 끝난(판매 중지 · 종료 · 삭제) 어필리에이트 상품을 이력에서 내린다. 주문 · 정산 기록은 그대로 남는다.
  const removeFromHistory = async (c: HistoryCampaign) => {
    const ok = affiliate
      ? window.confirm(`'${c.title || '이 상품'}'을(를) 어필리에이트 이력에서 삭제할까요?\n주문 · 정산 기록은 그대로 남습니다.`)
      : window.confirm(`'${c.title || '이 캠페인'}'을(를) 캠페인 이력에서 삭제할까요?\n게시물 성과 데이터(조회 · 도달 · 좋아요 · 댓글 · 공유 · 저장, 날짜별 기록, 게시물 사진)가 함께 삭제되며 되돌릴 수 없습니다.\n진행 · 정산 기록은 남습니다.`);
    if (!ok) return;
    setRemovingId(c.id);
    try {
      const res = await fetch(`/api/business/campaign-history/${encodeURIComponent(cleanUsername)}`, {
        method: 'POST',
        headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify(affiliate ? { action: 'hide_affiliate', productId: c.id } : { action: 'hide_campaign', campaignId: c.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        window.alert(data?.error || '이력에서 삭제하지 못했습니다.');
        return;
      }
      setOpenId(null);
      setCampaigns((prev) => {
        const next = prev.filter((x) => x.id !== c.id);
        try {
          const raw = localStorage.getItem(cacheKey);
          if (raw) localStorage.setItem(cacheKey, JSON.stringify({ ...JSON.parse(raw), campaigns: next }));
        } catch {}
        return next;
      });
      void fetchHistory();
    } catch {
      window.alert('네트워크 상태를 확인해 주세요.');
    } finally {
      setRemovingId('');
    }
  };

  // 서버가 조건 · 정렬 · 쪽을 이미 적용해 보낸다. 합계도 조건에 맞는 전체 기준이다.
  const visible = campaigns;
  const shown = totals;

  /** 캠페인 한 줄의 지표 칸 — 화면 폭에 따라 열 또는 한 줄로 그린다. key 는 정렬 키와 같다. */
  const metricCells = (c: HistoryCampaign): { key: string; label: string; value: string }[] => {
    const n = (v: number, ok: boolean, unit = '') => (ok && v > 0 ? `${formatNumberWithCommas(v)}${unit}` : ok ? `0${unit}` : '—');
    const cells = [
      { key: 'overall', label: '종합', value: typeof c.score === 'number' ? `${c.score}점` : '—' },
      { key: 'views', label: '조회', value: c.views > 0 ? formatNumberWithCommas(c.views) : '—' },
      ...(!affiliate
        ? [
            { key: 'reach', label: '도달', value: n(c.reach ?? 0, (c.insightsMatched ?? 0) > 0) },
            { key: 'saved', label: '저장', value: n(c.saved ?? 0, (c.insightsMatched ?? 0) > 0) },
          ]
        : []),
      { key: 'comments', label: '댓글', value: n(c.comments, c.matched > 0) },
      { key: 'shares', label: '공유', value: n(c.shares ?? 0, (c.sharesMatched ?? 0) > 0) },
      affiliate
        ? { key: 'sales', label: '판매', value: (c.sales ?? 0) > 0 ? formatKoreanWon(c.sales ?? 0) : '—' }
        : { key: 'cpv', label: 'CPV', value: c.cpv > 0 ? `${formatNumberWithCommas(c.cpv)}원` : '—' },
    ];
    return cells;
  };

  const filtered = !!(range.from || range.to || status || category || campaignId || debouncedTitle || debouncedCreator);
  const coverage = shown.uploaded > 0 ? `업로드 ${shown.uploaded}건 중 ${shown.matched}건 집계` : '';
  // 공유 수는 인사이트 값이라 조회수·댓글보다 덜 채워진다. 몇 건에서 받았는지를 따로 적는다.
  const shareCoverage =
    shown.uploaded > 0 ? `업로드 ${shown.uploaded}건 중 ${shown.sharesMatched}건 집계` : '';
  // 도달 · 저장수도 인사이트 값이라 따로 센다.
  const insightCoverage =
    shown.uploaded > 0 ? `업로드 ${shown.uploaded}건 중 ${shown.insightsMatched}건 집계` : '';

  if (loading) {
    return (
      <div className="p-4 md:p-14 w-full">
        <div className="h-8 w-40 bg-slate-100 rounded-lg animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 mt-8">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-24 bg-slate-100 rounded-2xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-14 w-full animate-in fade-in duration-500">
      <div className="mb-6 md:mb-10">
        <h2 className="text-xl md:text-3xl font-black text-slate-900">캠페인 이력</h2>
        <p className="text-slate-400 text-xs md:text-sm font-bold mt-1">
          {affiliate
            ? '지금까지 진행한 어필리에이트와 인플루언서가 올린 콘텐츠 · 파트너십 코드 · 판매 성과를 확인하고, 콘텐츠를 2차 광고로 돌릴 수 있습니다'
            : '지금까지 진행한 캠페인과 인플루언서 게시물의 성과를 확인합니다'}
        </p>
      </div>

      {error && (
        <div className="mb-5 bg-rose-50 border border-rose-100 rounded-2xl px-4 py-3">
          <p className="text-[12px] text-rose-600 font-bold">{error}</p>
          <button
            onClick={() => { setLoading(true); fetchHistory(); }}
            className="mt-1.5 text-[12.5px] text-rose-500 font-black underline"
          >
            다시 시도
          </button>
        </div>
      )}

      <div className={`grid grid-cols-2 md:grid-cols-4 ${affiliate ? 'xl:grid-cols-5' : 'xl:grid-cols-7'} gap-3`}>
        <Kpi
          label={affiliate ? (filtered ? '어필리에이트 (필터)' : '진행한 어필리에이트') : (filtered ? '캠페인 (필터)' : '진행한 캠페인')}
          value={formatNumberWithCommas(shown.campaigns)}
          unit="건"
          hint={`${affiliate ? '선정 인플루언서' : '확정 협업'} ${formatNumberWithCommas(shown.collabs)}명 · 업로드 ${formatNumberWithCommas(shown.uploaded)}건`}
        />
        <Kpi
          label="전체 조회수"
          value={shown.views > 0 ? formatNumberWithCommas(shown.views) : '—'}
          unit={shown.views > 0 ? '회' : undefined}
          pending={shown.views === 0}
          hint={coverage || '업로드가 확인되면 여기에 쌓입니다'}
        />
        {!affiliate && (
          <Kpi
            label="도달"
            value={shown.insightsMatched > 0 ? formatNumberWithCommas(shown.reach) : '—'}
            unit={shown.insightsMatched > 0 ? '명' : undefined}
            pending={shown.insightsMatched === 0}
            hint={insightCoverage || '파트너십 코드로 받아옵니다'}
          />
        )}
        {!affiliate && (
          <Kpi
            label="저장"
            value={shown.insightsMatched > 0 ? formatNumberWithCommas(shown.saved) : '—'}
            unit={shown.insightsMatched > 0 ? '회' : undefined}
            pending={shown.insightsMatched === 0}
            hint={insightCoverage || '파트너십 코드로 받아옵니다'}
          />
        )}
        <Kpi
          label="콘텐츠 댓글"
          value={shown.matched > 0 ? formatNumberWithCommas(shown.comments) : '—'}
          unit={shown.matched > 0 ? '개' : undefined}
          pending={shown.matched === 0}
          hint={coverage}
        />
        <Kpi
          label="공유"
          value={shown.sharesMatched > 0 ? formatNumberWithCommas(shown.shares) : '—'}
          unit={shown.sharesMatched > 0 ? '회' : undefined}
          pending={shown.sharesMatched === 0}
          hint={shareCoverage || '파트너십 코드로 받아옵니다'}
        />
        {affiliate ? (
        <Kpi
          label="픽스폴리오 판매액"
          value={(shown.sales ?? 0) > 0 ? formatNumberWithCommas(shown.sales ?? 0) : '—'}
          unit={(shown.sales ?? 0) > 0 ? '원' : undefined}
          pending={(shown.sales ?? 0) === 0}
          hint={`인플루언서 전용 링크 주문 ${formatNumberWithCommas(shown.orders ?? 0)}건 · 취소 · 환불 제외`}
        />
        ) : (
        <Kpi
          label="평균 CPV"
          value={shown.cpv > 0 ? formatNumberWithCommas(shown.cpv) : '—'}
          unit={shown.cpv > 0 ? '원' : undefined}
          pending={shown.cpv === 0}
          hint={
            shown.measuredSpend > 0
              ? `집계된 게시물 광고비 ${formatKoreanWon(shown.measuredSpend)} ÷ 그 게시물 조회수`
              : '확정 광고비가 등록되면 계산됩니다'
          }
        />
        )}
      </div>

      {/* 필터를 걸면 위 숫자가 그 조건만의 합계로 바뀐다. 전체 기준을 잃어버리지
          않도록 계정 전체 합계를 한 줄로 남겨 둔다. */}
      {filtered && (
        <p className="text-[12px] text-slate-400 font-bold mt-2">
          계정 전체 기준: 캠페인 {formatNumberWithCommas(accountTotals.campaigns)}건 · 조회수{' '}
          {accountTotals.views > 0 ? `${formatNumberWithCommas(accountTotals.views)}회` : '집계 전'}
        </p>
      )}

      {metricsLocked && (
        <div className="mt-5 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 p-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <div className="flex-1">
            <p className="text-sm font-black text-slate-900">📊 성과 집계는 새 멤버십(스타트 · 브랜드)에서 이용할 수 있어요</p>
            <p className="text-[12.5px] font-bold text-slate-500 mt-0.5 break-keep">
              지금 이용 중인 예전 스타터에서는 캠페인과 게시물 목록만 보여요. 스타트나 브랜드로 바꾸면 조회수 · 도달 · 반응 · CPV와 Meta 부스팅을 바로 쓸 수 있어요.
            </p>
          </div>
        </div>
      )}

      <div className="mt-5 bg-blue-50 border border-blue-100 rounded-2xl p-4">
        <p className="text-[12px] font-black text-blue-800">게시물 지표는 광고 파트너십 코드로 받아옵니다</p>
        <p className="text-[12.5px] text-blue-600 font-medium mt-1 leading-relaxed">
          인플루언서가 업로드 단계에 남긴 광고 파트너십 코드로, 연동한 Meta 계정에서 조회수 · 도달 · 좋아요 · 댓글 · 공유 · 저장과 게시물 사진을 가져옵니다.
          파트너십 코드가 없으면 인플루언서가 채널을 연동한 경우에만 집계됩니다.
          인플루언서가 직접 적은 숫자는 성과 근거로 쓰지 않습니다. 지표는 이력을 열 때와 매일 아침에 새로 받아 옵니다.
        </p>
      </div>

      {/* 기간 — 위 합계와 아래 목록이 모두 이 기간을 따른다. 캠페인 기간이 겹치면 포함한다. */}
      <div className="mt-6 bg-white rounded-2xl border border-slate-100 shadow-sm p-3 space-y-2.5">
        {!affiliate && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl">
            {([['mine', '내 캠페인'], ['company', '브랜드 전체']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { setScope(key); setCampaignId(''); setOpenId(null); }}
                className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-black transition-all ${scope === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void exportXlsx()}
            disabled={exporting}
            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[12.5px] font-black text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            {exporting ? '만드는 중...' : '엑셀 다운로드'}
          </button>
          </div>
        )}
        {/* 캠페인별 보기 — 하나를 고르면 위 합계와 목록이 그 캠페인만 따른다. */}
        {campaignOptions.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] font-black text-slate-500 flex-shrink-0">{affiliate ? '상품별 보기' : '캠페인별 보기'}</span>
            <select
              value={campaignId}
              onChange={(e) => { setCampaignId(e.target.value); setOpenId(null); }}
              aria-label={affiliate ? '상품별 보기' : '캠페인별 보기'}
              className="flex-1 min-w-0 md:flex-none md:w-80 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-700 truncate"
            >
              <option value="">{affiliate ? '모든 상품' : '모든 캠페인'}</option>
              {campaignOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title || '제목 없음'}{o.startDate ? ` · ${String(o.startDate).slice(0, 10)}` : ''}
                </option>
              ))}
            </select>
            {campaignId && (
              <button
                type="button"
                onClick={() => { setCampaignId(''); setOpenId(null); }}
                className="px-2.5 py-1.5 rounded-lg text-[12.5px] font-black text-slate-500 border border-slate-200 hover:bg-slate-50 flex-shrink-0"
              >
                전체 보기
              </button>
            )}
          </div>
        )}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {PERIOD_TABS.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setPeriod(key)}
              className={`px-3 py-1.5 rounded-lg text-[12.5px] font-black whitespace-nowrap transition-colors ${
                period === key ? 'bg-blue-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
          {period === 'custom' && (
            <div className="flex items-center gap-1 ml-1">
              <input
                type="date"
                value={customFrom}
                max={customTo || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label="시작일"
                className="px-2 py-1 rounded-lg border border-slate-200 text-[12.5px] font-bold text-slate-700"
              />
              <span className="text-[12.5px] text-slate-400 font-bold">~</span>
              <input
                type="date"
                value={customTo}
                min={customFrom || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label="종료일"
                className="px-2 py-1 rounded-lg border border-slate-200 text-[12.5px] font-bold text-slate-700"
              />
            </div>
          )}
        </div>

        {/* 검색 · 상태 · 카테고리 */}
        <div className="flex flex-col md:flex-row md:items-center gap-1.5">
          <input
            value={titleQuery}
            onChange={(e) => setTitleQuery(e.target.value)}
            placeholder={affiliate ? '상품명 검색' : '캠페인명 검색'}
            aria-label={affiliate ? '상품명 검색' : '캠페인명 검색'}
            className="md:w-52 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-bold text-slate-700 focus:outline-none focus:border-blue-500"
          />
          <input
            value={creatorQuery}
            onChange={(e) => setCreatorQuery(e.target.value)}
            placeholder="인플루언서 검색 (@아이디)"
            aria-label="인플루언서 검색"
            className="md:w-52 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-bold text-slate-700 focus:outline-none focus:border-blue-500"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {([['', '전체 상태'], ['open', affiliate ? '판매중' : '모집중'], ['closed', affiliate ? '판매 종료' : '마감']] as [StatusFilter, string][]).map(
              ([key, label]) => (
                <button
                  key={key || 'any'}
                  onClick={() => setStatus(key)}
                  className={`px-3 py-1.5 rounded-lg text-[12.5px] font-black transition-colors ${
                    status === key
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ),
            )}
            {categories.length > 0 && (
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                aria-label="카테고리"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-600 max-w-[160px]"
              >
                <option value="">모든 카테고리</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{CATEGORY_LABEL[c] || c}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* 인플루언서 종합 순위 — 지표를 하나씩 고르지 않고 "평균적으로 누가 제일 좋았나"를 본다. */}
      {creatorRanking.length > 0 && (
        <section className="mt-4 bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
          <div className="flex items-baseline justify-between gap-2 mb-2">
            <h3 className="text-[13px] font-black text-slate-900">인플루언서 종합 순위</h3>
            <span className="text-[12px] font-bold text-slate-400">{`지금 조건 기준 · 상위 ${creatorRanking.length}명`}</span>
          </div>
          <ol className="divide-y divide-slate-100">
            {creatorRanking.map((r, i) => (
              <li key={r.creatorUsername} className="flex items-center gap-3 py-2">
                <span className={`w-6 text-center text-[12px] font-black flex-shrink-0 ${i < 3 ? 'text-blue-600' : 'text-slate-400'}`}>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-black text-slate-900 truncate">
                    @{r.instagramHandle || r.creatorUsername}
                  </p>
                  <p className="text-[12px] font-bold text-slate-400 truncate">
                    {`게시물 ${r.posts}건 · 캠페인 ${r.campaigns}개`}
                    {r.avgViews > 0 ? ` · 평균 조회 ${formatNumberWithCommas(r.avgViews)}` : ''}
                    {!affiliate && r.avgReach > 0 ? ` · 평균 도달 ${formatNumberWithCommas(r.avgReach)}` : ''}
                    {!affiliate && r.cpv > 0 ? ` · CPV ${formatNumberWithCommas(r.cpv)}원` : ''}
                    {affiliate && r.sales > 0 ? ` · 판매 ${formatKoreanWon(r.sales)}` : ''}
                  </p>
                </div>
                <span className="px-2 py-1 rounded-lg bg-blue-50 text-blue-600 text-[12px] font-black flex-shrink-0">
                  {`${r.score}점`}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-[12px] text-slate-400 font-medium mt-2 leading-relaxed">
            {affiliate
              ? '종합 점수는 조회 · 댓글 · 공유 · 판매액을 같은 조건의 다른 게시물과 비교한 순위를 평균 낸 100점 만점 점수예요. 집계된 지표만 반영합니다.'
              : '종합 점수는 조회 · 도달 · 저장 · 댓글 · 공유 · CPV(낮을수록 좋음)를 같은 조건의 다른 게시물과 비교한 순위를 평균 낸 100점 만점 점수예요. 집계된 지표만 반영합니다.'}
          </p>
        </section>
      )}

      {/* 정렬 · 건수 */}
      <div className="mt-4 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
        <p className="text-[12px] font-black text-slate-700">
          {affiliate ? '어필리에이트' : '캠페인'} {formatNumberWithCommas(pagination.totalCount)}건
          {pagination.totalCount > 0 && (
            <span className="text-[12.5px] font-bold text-slate-400 ml-1.5">
              {`${(pagination.page - 1) * pagination.pageSize + 1}–${Math.min(pagination.page * pagination.pageSize, pagination.totalCount)}`}
            </span>
          )}
          {refreshing && <span className="text-[12.5px] font-bold text-slate-400 ml-1.5">불러오는 중…</span>}
        </p>
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {(affiliate ? AFFILIATE_SORT_TABS : SORT_TABS).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setSort(key)}
              className={`px-3 py-1.5 rounded-lg text-[12.5px] font-black whitespace-nowrap transition-colors ${
                sort === key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="mt-6 bg-white rounded-2xl border border-slate-100 p-10 text-center">
          <p className="text-sm text-slate-400 font-bold">
            {!filtered && accountTotals.campaigns === 0
              ? (affiliate ? '아직 진행한 어필리에이트가 없습니다.' : '아직 진행한 캠페인이 없습니다.')
              : (affiliate ? '이 조건에 맞는 어필리에이트가 없습니다.' : '이 조건에 맞는 캠페인이 없습니다.')}
          </p>
          <p className="text-[12.5px] text-slate-400 font-medium mt-1">
            {!filtered && accountTotals.campaigns === 0
              ? (affiliate
                ? '어필리에이트 › 진행관리에서 인플루언서를 선정하면 진행 이력이 이 화면에 쌓입니다.'
                : '캠페인 협업에서 캠페인을 등록하면 진행 이력이 이 화면에 쌓입니다.')
              : '기간 · 검색 · 필터 조건을 바꿔 다시 확인해 보세요.'}
          </p>
        </div>
      ) : (
        <div className={`mt-3 space-y-2 transition-opacity ${refreshing ? 'opacity-60' : ''}`}>
          {visible.map((c) => {
            const open = openId === c.id;
            const badge = affiliate
              ? (c.status === 'active'
                ? { label: '판매중', cls: 'bg-emerald-50 text-emerald-600' }
                : c.saleState === 'paused' || c.saleState === 'draft'
                  ? { label: '판매 중지', cls: 'bg-red-50 text-red-500' }
                  : { label: '판매 종료', cls: 'bg-slate-100 text-slate-500' })
              : STATUS_LABEL[c.status] || { label: c.status || '상태 미정', cls: 'bg-slate-100 text-slate-500' };
            return (
              <div key={c.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                <button
                  onClick={() => setOpenId(open ? null : c.id)}
                  className="w-full text-left px-4 py-3 md:px-5 hover:bg-slate-50/60 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    {c.thumbnailUrl ? (
                      <img
                        src={c.thumbnailUrl}
                        alt=""
                        loading="lazy"
                        className="w-11 h-11 rounded-xl object-cover bg-slate-100 flex-shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-slate-100 flex-shrink-0" />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-black text-slate-900 truncate">{c.title || '제목 없음'}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[12px] font-black ${badge.cls}`}>{badge.label}</span>
                        {!affiliate && scope === 'company' && c.ownerName && (
                          <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-600 text-[12px] font-black">{`담당자: ${c.ownerName}`}</span>
                        )}
                        {/* 협업 메뉴에서 내린 캠페인. 이력은 기록이라 남겨 두지만,
                            "협업 메뉴에 없는데 여기 있다"가 화면에서 설명되어야 한다. */}
                        {c.removed && (
                          <span className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-400 text-[12px] font-bold">
                            삭제된 상품
                          </span>
                        )}
                      </div>
                      <p className="text-[12.5px] text-slate-400 font-bold mt-0.5">
                        {c.startDate || '기간 미정'}
                        {c.endDate ? ` ~ ${c.endDate}` : ''}
                        {affiliate
                          ? ` · 선정 ${c.collabs}명 · 업로드 ${c.uploaded}건`
                          : ` · 협업 ${c.collabs}명 · 업로드 ${c.uploaded}건`}
                      </p>

                      {/* 좁은 화면: 숫자를 한 줄로. */}
                      <div className="md:hidden flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
                        {metricCells(c).map((m) => (
                          <span key={m.key} className={`text-[12.5px] ${m.key === sort ? 'font-black text-blue-600' : 'font-bold text-slate-500'}`}>
                            {m.label} {m.value}
                          </span>
                        ))}
                      </div>
                      {c.uploaded > 0 && c.matched < c.uploaded && (
                        <p className="text-[12px] font-black text-amber-600 mt-1">{c.uploaded - c.matched}건 집계 전</p>
                      )}
                    </div>

                    {/* 넓은 화면: 지표를 열로 맞춰 캠페인끼리 바로 비교한다. 지금 정렬 기준 열을 강조한다. */}
                    <div className={`hidden md:grid ${affiliate ? 'grid-cols-6 w-[460px]' : 'grid-cols-7 w-[540px]'} gap-2 flex-shrink-0`}>
                      {metricCells(c).map((m) => (
                        <div key={m.key} className="text-right">
                          <p className={`text-[11px] font-black ${m.key === sort ? 'text-blue-500' : 'text-slate-400'}`}>{m.label}</p>
                          <p className={`text-[12px] font-black truncate ${m.key === sort ? 'text-blue-600' : 'text-slate-900'}`}>{m.value}</p>
                        </div>
                      ))}
                    </div>

                    <span className="text-slate-300 text-[12.5px] font-black flex-shrink-0 w-8 text-right">
                      {open ? '접기' : '보기'}
                    </span>
                  </div>
                </button>

                {open && (
                  <div className="border-t border-slate-100 p-4 md:p-5 bg-slate-50/50">
                    {affiliate && c.status !== 'active' && (
                      <div className="flex items-center justify-between gap-3 mb-3 bg-white border border-slate-100 rounded-xl px-3 py-2.5">
                        <p className="text-[12.5px] text-slate-500 font-bold leading-snug">
                          판매가 끝난 상품이에요. 이력에서 삭제해도 주문 · 정산 기록은 그대로 남아요.
                        </p>
                        <button
                          type="button"
                          disabled={removingId === c.id}
                          onClick={() => removeFromHistory(c)}
                          className="whitespace-nowrap h-8 px-3 rounded-lg border border-red-200 text-[12.5px] font-black text-red-500 hover:bg-red-50 disabled:opacity-50 flex-shrink-0"
                        >
                          {removingId === c.id ? '삭제 중…' : '이력에서 삭제'}
                        </button>
                      </div>
                    )}
                    {!affiliate && (
                      <div className="flex justify-end mb-2">
                        <button
                          type="button"
                          disabled={removingId === c.id}
                          onClick={() => removeFromHistory(c)}
                          className="whitespace-nowrap h-7 px-2.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-400 hover:border-red-200 hover:text-red-500 disabled:opacity-50"
                        >
                          {removingId === c.id ? '삭제 중…' : '이력에서 삭제'}
                        </button>
                      </div>
                    )}
                    {c.posts.length === 0 ? (
                      <p className="text-[12.5px] text-slate-400 font-bold text-center py-4">
                        {affiliate ? '아직 선정된 인플루언서가 없습니다.' : '아직 확정된 협업이 없습니다.'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2">
                        {(sort === 'overall'
                          ? [...c.posts].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
                          : c.posts
                        ).map((p) => {
                          const n = (v: number | null | undefined) => (typeof v === 'number' ? formatNumberWithCommas(v) : '—');
                          const postUrl = p.metrics?.permalink || p.uploadUrl;
                          const canBoost = !!p.partnershipCode && !p.cancelled;
                          // 한 사람당 카드 한 장을 작게 — 인플루언서가 많아도 한눈에 비교되게 숫자만 격자로 둔다.
                          const stats: [string, string][] = affiliate
                            ? [
                                ['조회', p.metrics ? (p.metrics.views > 0 ? n(p.metrics.views) : '비공개') : '—'],
                                ['판매', (p.sales ?? 0) > 0 ? formatKoreanWon(p.sales ?? 0) : '—'],
                                ['주문', (p.orders ?? 0) > 0 ? n(p.orders) : '—'],
                              ]
                            : [
                                ['조회', p.metrics ? (p.metrics.views > 0 ? n(p.metrics.views) : '비공개') : '—'],
                                ['도달', n(p.insights?.reach)],
                                ['좋아요', p.metrics ? n(p.metrics.likes) : '—'],
                                ['댓글', p.metrics ? n(p.metrics.comments) : '—'],
                                ['공유', p.metrics ? n(p.metrics.shares) : '—'],
                                ['저장', n(p.insights?.saved)],
                              ];
                          return (
                            <div
                              key={p.collabId}
                              className={`bg-white rounded-xl border border-slate-100 p-2.5 ${p.cancelled ? 'opacity-60' : ''}`}
                            >
                              <div className="flex gap-2.5">
                              {/* 게시물 사진(원본 비율 — 피드는 피드대로, 릴스는 릴스대로) + 바로 아래 부스팅 버튼. 아직 못 받았으면 빈 칸에 상태만. */}
                              <div className="w-28 flex-shrink-0 self-start">
                              {postUrl && p.metrics?.thumbnailUrl ? (
                                <a href={instagramPostUrl(postUrl)} target="_blank" rel="noopener noreferrer" className="block">
                                  <img
                                    src={p.metrics.thumbnailUrl}
                                    alt=""
                                    loading="lazy"
                                    className="w-28 h-auto rounded-lg bg-slate-100 hover:opacity-90"
                                  />
                                </a>
                              ) : (
                                <div className="w-28 aspect-[9/16] rounded-lg bg-slate-100 flex items-center justify-center">
                                  <span className="text-[11px] text-slate-400 font-black text-center px-1">
                                    {p.metrics ? '사진 준비 중' : p.reason === 'not_uploaded' ? '업로드 전' : REASON_LABEL[p.reason] || '집계 전'}
                                  </span>
                                </div>
                              )}
                                  <button
                                    type="button"
                                    disabled={!canBoost}
                                    onClick={() => setBoostTarget({ campaign: c, post: p })}
                                    title={
                                      canBoost
                                        ? undefined
                                        : affiliate
                                          ? '인플루언서가 MY 어필리에이트에 파트너십 코드를 올리면 2차 광고로 돌릴 수 있습니다.'
                                          : '인플루언서가 업로드 단계에 파트너십 코드를 남기면 광고로 돌릴 수 있습니다.'
                                    }
                                    className={`mt-1.5 w-full py-1.5 rounded-md text-[12px] font-black transition-colors ${
                                      canBoost ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                    }`}
                                  >
                                    {canBoost ? '메타 부스팅' : '코드 없음'}
                                  </button>
                              </div>
                              <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                {p.profileImage && (
                                  <img src={p.profileImage} alt="" loading="lazy" className="w-5 h-5 rounded-full object-cover bg-slate-100 flex-shrink-0" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="text-[12px] font-black text-slate-900 truncate flex items-center gap-1">
                                    <span className="truncate">{p.instagramHandle ? `@${p.instagramHandle}` : `@${p.creatorUsername}`}</span>
                                    {typeof p.score === 'number' && (
                                      <span className="px-1 rounded bg-blue-50 text-blue-600 text-[11px] font-black flex-shrink-0">{`${p.score}점`}</span>
                                    )}
                                  </p>
                                </div>
                              </div>
                              <p className="text-[12px] text-slate-400 font-bold truncate">
                                {p.followers > 0 ? `팔로워 ${formatNumberWithCommas(p.followers)}` : '팔로워 미등록'}
                                {p.fee > 0 ? ` · ${formatKoreanWon(p.fee)}` : ''}
                                {!affiliate && p.metrics && p.metrics.views > 0 && p.fee > 0
                                  ? ` · CPV ${formatNumberWithCommas(Math.round(p.fee / p.metrics.views))}원`
                                  : ''}
                              </p>

                              {p.metrics || affiliate ? (
                                <div className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1.5 max-w-[260px]">
                                  {stats.map(([label, value]) => (
                                    <div key={label} className="min-w-0">
                                      <p className="text-[11px] font-bold text-slate-400 leading-none">{label}</p>
                                      <p className="text-[14px] font-black text-slate-900 truncate leading-tight mt-0.5">{value}</p>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="mt-2 rounded-lg bg-slate-50 px-2 py-2 text-[12px] text-slate-400 font-bold text-center">
                                  {p.reason === 'not_uploaded'
                                    ? '업로드 전'
                                    : p.reason === 'cancelled'
                                      ? '취소된 협업'
                                      : REASON_LABEL[p.reason] || '집계 전'}
                                </p>
                              )}

                              {!affiliate && !p.cancelled && <AudienceSummary audience={audiences[p.creatorUsername]} />}

                              <div className="mt-2 flex items-center gap-1.5">
                                {postUrl ? (
                                  <a
                                    href={instagramPostUrl(postUrl)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2 py-1 rounded-md border border-slate-200 text-[12px] font-black text-slate-600 hover:border-slate-900 hover:text-slate-900"
                                  >
                                    게시물
                                  </a>
                                ) : null}
                                {!affiliate && p.cleanFileUrl && (
                                  <a
                                    href={downloadHref(p.cleanFileUrl, p.cleanFileName || '클린본 영상')}
                                    download={p.cleanFileName || '클린본 영상'}
                                    title={p.cleanFileName || '클린본 영상'}
                                    className="px-2 py-1 rounded-md border border-slate-200 text-[12px] font-black text-slate-600 hover:border-slate-900 hover:text-slate-900"
                                  >
                                    클린본
                                  </a>
                                )}
                              </div>
                              </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!affiliate && c.budgetKrw > 0 && (
                      <p className="text-[12px] text-slate-400 font-medium mt-3">
                        등록 예산 {formatKoreanWon(c.budgetKrw)}
                        {c.spend > 0 ? ` · 광고비 합계 ${formatKoreanWon(c.spend)}` : ' · 광고비는 담당자가 조건을 확정하면 채워집니다'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pagination.pageCount > 1 && (
        <nav className="mt-5 flex items-center justify-center gap-1" aria-label="쪽 이동">
          <button
            type="button"
            disabled={pagination.page <= 1 || refreshing}
            onClick={() => { setPage(pagination.page - 1); setOpenId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            className="px-3 py-1.5 rounded-lg text-[12.5px] font-black text-slate-500 border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40"
          >
            이전
          </button>
          {pageNumbers(pagination.page, pagination.pageCount).map((n, i) =>
            n === '…' ? (
              <span key={`gap-${i}`} className="px-1 text-[12.5px] font-bold text-slate-400">…</span>
            ) : (
              <button
                key={n}
                type="button"
                disabled={refreshing}
                onClick={() => { setPage(n); setOpenId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                aria-current={n === pagination.page ? 'page' : undefined}
                className={`min-w-[32px] px-2 py-1.5 rounded-lg text-[12.5px] font-black transition-colors ${
                  n === pagination.page ? 'bg-slate-900 text-white' : 'text-slate-500 border border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                {n}
              </button>
            ),
          )}
          <button
            type="button"
            disabled={pagination.page >= pagination.pageCount || refreshing}
            onClick={() => { setPage(pagination.page + 1); setOpenId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            className="px-3 py-1.5 rounded-lg text-[12.5px] font-black text-slate-500 border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40"
          >
            다음
          </button>
        </nav>
      )}

      {boostTarget && (
        <AdBoostModal
          open
          onClose={() => setBoostTarget(null)}
          // 부스팅 창의 '연동 광고 계정' 은 광고 현황에서 연동한 계정을 그대로 읽는다.
          businessUsername={cleanUsername}
          campaignId={boostTarget.campaign.id}
          campaignTitle={boostTarget.campaign.title || '제목 없음'}
          collabId={boostTarget.post.collabId}
          creatorHandle={boostTarget.post.instagramHandle || boostTarget.post.creatorUsername}
          partnershipCode={boostTarget.post.partnershipCode}
          // 미리보기는 창이 업로드 주소로 실제 게시물 이미지를 받아 그린다. 캠페인 대표 이미지는
          // 다른 사진이라 대신 쓰지 않는다 — 광고로 나갈 게시물과 다르게 보인다.
          thumbnailUrl={boostTarget.post.metrics?.thumbnailUrl || ''}
          onViewAdStatus={onViewAdStatus}
        />
      )}
    </div>
  );
};

export default BusinessCampaignHistory;
