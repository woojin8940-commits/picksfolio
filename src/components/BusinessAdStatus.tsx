import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import { ChevronDown, ExternalLink, Loader2, Pause, Play, Plus, RefreshCw, RotateCcw, Search, Settings2, SlidersHorizontal, Trash2 } from 'lucide-react';
import { formatKoreanWon, formatNumberWithCommas } from '../utils/formatters';
import { ctaLabel, placementSummary, targetSummary } from '../utils/adBoosts';
import { AD_STATUS_LABEL, AdResult, AdStatus, EVENT_LABEL, OBJECTIVE_LABEL, resultKind, resultOf } from '../utils/adResults';
import {
  AD_DATE_RANGES,
  AdDateRange,
  MetaAdWithLive,
  STEP_LABELS,
  adsManagerUrl,
  deleteMetaAd,
  fetchMetaAds,
  needsReconnect,
  notifyMetaAdsChanged,
  setMetaAdStatus,
  subscribeMetaAds,
  clearSelectedPageId,
} from '../utils/metaAdsApi';
import { useMetaAdConnection } from '../hooks/useMetaAdConnection';
import MetaAdConnectCard from './MetaAdConnectCard';
import AdCreateModal from './AdCreateModal';
import AdBoostModal from './AdBoostModal';
import MetaAdDeleteDialog from './MetaAdDeleteDialog';
import MetaPageEngagementPanel from './MetaPageEngagement';
import AdOverview, { OverviewView } from './AdOverview';
import AdPixelPanel from './AdPixelPanel';
import PixelSetupCard from './PixelSetupCard';

/**
 * 광고 현황 — 픽스폴리오 안에서 돌리고 있는 콘텐츠 광고.
 *
 * 캠페인 이력에서 "이 콘텐츠가 잘 됐다"를 찾은 다음 브랜드가 하는 일은 하나다.
 * 그 콘텐츠에 돈을 더 붙이는 것. 지금은 그 동작을 하려면 인플루언서가 올린 게시물의
 * 파트너십 코드를 들고 메타 광고 관리자로 넘어가서, 게시물을 다시 찾아 광고를 만들고,
 * 성과를 보러 또 그쪽으로 들어가야 한다. 이력은 픽스폴리오에 있고 광고는 메타에 있어서
 * 둘을 사람이 손으로 잇는다.
 *
 * 이 화면은 그 광고 쪽을 이력 바로 아래로 가져오는 자리다. 목록은 픽스폴리오에서
 * 메타 Marketing API 로 만든 광고(api-meta-ads-ads 가 저장한 캠페인·광고 ID)이고, 상태와
 * 지표는 열 때마다 메타에서 새로 읽는다(effective_status · insights). 상태를 우리 쪽에
 * 복사해 두면 메타에서 반려된 광고가 이 화면에서는 계속 '검토 중' 으로 남는다.
 *
 * 지표는 메타 광고 관리자가 쓰는 것과 같은 이름·같은 계산식으로 둔다. 브랜드가 이미
 * 광고 관리자에서 보던 숫자와 이름이 다르면 같은 값을 두 번 확인하게 되고, 그러면
 * 이 화면을 거칠 이유가 없어진다. 그래서 저장하는 값은 API가 그대로 주는 원본
 * (노출·클릭·도달·전환·전환 가치·지출)만 두고, CTR·CPC·CPM·빈도·ROAS 는 화면에서
 * 계산한다 — 연동 후에도 계산식이 한 군데 남는다.
 *
 * 다만 한 카드에 지표를 다 펼치면 무슨 광고인지가 숫자에 묻힌다. 광고를 훑을 때 실제로
 * 보는 노출·클릭·CTR·CPC 만 기본으로 두고, 나머지는 '지표 더보기'로 접어 둔다.
 *
 * 예시 데이터는 없다. 연동 전이거나 광고가 없으면 빈 화면과 그 이유를 보여 준다 —
 * 절반만 진짜인 화면이 제일 위험하기 때문이다.
 *
 * 그 위에 연동이라는 관문을 하나 둔다. 광고 지표는 메타 광고 계정 단위로만 존재하므로,
 * 계정이 정해지지 않은 상태에서 요약과 목록을 그리면 "누구의 광고인지 모르는 숫자"가
 * 된다. 그래서 연동 전에는 화면 전체를 연동 안내로 바꾸고, 연동 후에도 광고 계정을
 * 고르기 전까지는 목록을 열지 않는다. 연동·계정 선택 상태는 utils/adAccounts 에 있고,
 * 부스팅 창도 같은 값을 읽어 '연동 광고 계정' 을 채운다.
 *
 * 광고가 이력에서만 출발하지는 않는다. 자체 촬영물이나 인플루언서 콘텐츠가 아직 없는
 * 신제품처럼, 돌릴 소재가 캠페인 밖에 있는 경우가 있다. 그래서 상단에 '새 광고 만들기'
 * 를 두고 직접 소재 업로드 창(AdCreateModal)을 연다. 그 광고도 부스팅과 같은 목록에
 * 올라오고, 카드에서 '자체 소재' 배지와 광고 목적으로 구분된다 — 목록을 둘로 나누면
 * 브랜드는 돌고 있는 광고를 두 화면에서 세야 한다.
 *
 * 아래에는 고른 페이스북 페이지의 게시물 참여(반응·댓글·공유)를 같이 둔다
 * (pages_read_engagement). 광고가 페이지 반응을 얼마나 움직였는지를 같은 화면에서 본다.
 */

interface BusinessAdStatusProps {
  businessUsername: string;
  companyName: string;
}

/*
 * 화면 상태(AdStatus)는 메타의 effective_status 를 옮긴 값이다(서버의 displayStatus 와 같다).
 * 'draft' 는 메타에 광고까지 다 만들지 못한 기록으로, 카드에서 '이어서 만들기' 로 멈춘 단계부터
 * 다시 한다. 이름과 색은 한눈에 보기 표와 같이 쓰므로 utils/adResults 에 있다.
 */

type AdItem = {
  id: string;
  campaignTitle: string;
  /**
   * 소재를 올린 인플루언서. 브랜드가 직접 올린 소재로 만든 광고에는 없다 —
   * 그 자리에는 광고가 나가는 페이지 이름을 대신 적는다.
   */
  creatorHandle?: string;
  /** 인플루언서가 게시물에 올려 둔 파트너십 코드. 광고로 돌릴 수 있는 근거다. */
  partnershipCode?: string;
  /**
   * 브랜드가 직접 올린 소재로 만든 광고. 파트너십 광고와 한 목록에 섞이므로,
   * 카드에서 '자체 소재' 배지와 광고 목적으로 구분해 준다.
   */
  own?: boolean;
  /** 광고 목적(판매 · 트래픽 · 참여 · 인지도). 부스팅과 자체 소재 모두. */
  objectiveLabel: string;
  /** 광고가 나가는 페이지 이름. 자체 소재 광고에만 있다. */
  pageName?: string;
  /** CTA 문구와 연결 URL 을 한 줄로. 자체 소재 광고에만 있다. */
  ctaLine?: string;
  status: AdStatus;
  startDate: string;
  endDate: string;
  impressions: number;
  /** 모든 클릭(프로필 · 더보기 포함). */
  clicks: number;
  /** 링크 클릭. 광고 관리자의 CTR(링크 클릭률) · CPC(링크 클릭당 비용)의 기준이다. */
  linkClicks: number;
  /** 웹사이트 · 게시물 이벤트별 횟수(구매 · 장바구니 · 랜딩 페이지 조회 …). */
  events: Record<string, number>;
  /** 광고 관리자의 '결과' — 성과 목표에 맞춘 숫자와 결과당 비용. */
  result: AdResult;
  resultKey: string;
  /** 광고를 한 번 이상 본 사람 수. 노출과 달리 사람 단위라 중복이 없다. */
  reach: number;
  /** 메타 기준 '결과' 수. 이 화면에서는 구매 전환으로 둔다. */
  conversions: number;
  /** 전환으로 생긴 매출. ROAS 의 분자다. */
  conversionValueKrw: number;
  budgetKrw: number;
  spendKrw: number;
  /** 광고 소재 썸네일. 부스팅으로 만든 광고는 이력에서 고른 게시물 썸네일이 들어온다. */
  thumbnailUrl?: string;
  /** 집행할 때 고른 타겟·노출 위치. 부스팅으로 만든 광고에만 있다. */
  targetLine?: string;
  placementLine?: string;
  /**
   * 이 광고가 들어 있는 메타 광고 계정(act_… ).
   *
   * 실제 연동에서도 광고는 계정 하나에만 속하므로, 계정을 바꾸면 목록이 바뀌어야 한다.
   * 서버가 계정별로 걸러서 돌려준다(?account=).
   */
  adAccountId?: string;
  /** 서버 기록 원본. 이어서 만들기·일시중지·재개에 쓴다. */
  source: MetaAdWithLive;
  /** 메타 effective_status 원문. 광고 관리자와 같은 말로 카드에 같이 적는다. */
  effectiveStatus: string;
  /** 반려 사유·게재 문제(메타 문장 그대로). */
  notes: string[];
};

/**
 * 메타 광고 관리자와 같은 계산식으로 파생 지표를 만든다.
 *
 * 분모가 0인 구간(검수 중이라 노출이 아직 없는 광고)에서는 0을 돌려주고,
 * 그리는 쪽에서 '—' 로 비워 둔다. 0.00% 로 찍으면 "성과가 나빴다"로 읽힌다.
 */
const deriveMetrics = (ad: AdItem) => ({
  /** 클릭(전체) ÷ 노출 */
  ctr: ad.impressions > 0 ? (ad.clicks / ad.impressions) * 100 : 0,
  /** 링크 클릭 ÷ 노출 — 광고 관리자의 CTR(링크 클릭률) */
  linkCtr: ad.impressions > 0 ? (ad.linkClicks / ad.impressions) * 100 : 0,
  /** 지출 ÷ 링크 클릭 — 광고 관리자의 CPC(링크 클릭당 비용) */
  cpc: ad.linkClicks > 0 ? Math.round(ad.spendKrw / ad.linkClicks) : 0,
  /** 노출 1,000회당 비용 */
  cpm: ad.impressions > 0 ? Math.round((ad.spendKrw / ad.impressions) * 1000) : 0,
  /** 노출 ÷ 도달 = 한 사람이 평균 몇 번 봤나 */
  frequency: ad.reach > 0 ? ad.impressions / ad.reach : 0,
  /** 지출 ÷ 전환 = 전환 한 건에 든 비용 */
  cpa: ad.conversions > 0 ? Math.round(ad.spendKrw / ad.conversions) : 0,
  /** 전환 가치 ÷ 지출 */
  roas: ad.spendKrw > 0 ? ad.conversionValueKrw / ad.spendKrw : 0,
});

const Kpi: React.FC<{ label: string; value: string; unit?: string; hint?: string; pending?: boolean }> = ({
  label, value, unit, hint, pending,
}) => (
  <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
    <p className="text-[12px] font-black text-slate-400">{label}</p>
    <p className={`text-lg font-black mt-1.5 ${pending ? 'text-slate-300' : 'text-slate-900'}`}>
      {value}
      {unit && <span className="text-[12.5px] font-bold ml-0.5">{unit}</span>}
    </p>
    {hint && <p className="text-[12px] text-slate-400 font-medium mt-2 leading-tight">{hint}</p>}
  </div>
);

/** 예산 대비 지출. 남은 예산이 얼마인지가 이 화면에서 제일 자주 보는 숫자다. */
const SpendBar: React.FC<{ budget: number; spend: number }> = ({ budget, spend }) => {
  const pct = budget > 0 ? Math.min(100, Math.round((spend / budget) * 100)) : 0;
  const nearlyDone = pct >= 90;
  return (
    <div className="mt-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-black text-slate-500">
          예산 {formatKoreanWon(budget)} 중 {formatKoreanWon(spend)} 지출
        </span>
        <span className={`text-[12px] font-black ${nearlyDone ? 'text-rose-500' : 'text-slate-400'}`}>{pct}%</span>
      </div>
      <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${nearlyDone ? 'bg-rose-500' : 'bg-blue-600'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {budget > spend && (
        <p className="text-[12px] text-slate-400 font-medium mt-1">
          남은 예산 {formatKoreanWon(budget - spend)}
        </p>
      )}
    </div>
  );
};

const Metric: React.FC<{ label: string; value: string; unit?: string; hint?: string; pending?: boolean }> = ({
  label, value, unit, hint, pending,
}) => (
  <div className="bg-slate-50 rounded-xl px-3 py-2">
    <p className="text-[12px] font-black text-slate-400">{label}</p>
    <p className={`text-[13px] font-black mt-0.5 ${pending ? 'text-slate-300' : 'text-slate-900'}`}>
      {value}
      {unit && <span className="text-[12px] font-bold ml-0.5">{unit}</span>}
    </p>
    {hint && <p className="text-[11px] text-slate-400 font-medium mt-0.5 leading-tight">{hint}</p>}
  </div>
);

/** 접었다 펴는 줄. '지표 더보기'와 상단 요약에서 같은 모양을 쓴다. */
const MoreToggle: React.FC<{ open: boolean; onClick: () => void; openLabel: string; closeLabel: string }> = ({
  open, onClick, openLabel, closeLabel,
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-expanded={open}
    className="mt-2.5 w-full flex items-center justify-center gap-1 py-1.5 rounded-xl border border-slate-100 text-[12.5px] font-black text-slate-500 hover:bg-slate-50 transition-colors"
  >
    {open ? closeLabel : openLabel}
    <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
  </button>
);

interface AdCardProps {
  ad: AdItem;
  /** 이 카드에서 요청이 진행 중인지(버튼을 잠근다). */
  busy: boolean;
  onToggle: (ad: AdItem, next: 'ACTIVE' | 'PAUSED') => void;
  onContinue: (ad: AdItem) => void;
  onDelete: (ad: AdItem) => void;
  /** 지표가 '전체 기간' 인지. 다른 기간이면 예산 소진 막대 대신 그 기간 지출만 적는다. */
  rangeAll: boolean;
  /** 구매 · 구매당 비용 · ROAS 를 보일지. 픽셀 구매가 잡히는 계정에서만 켠다. */
  showPurchase?: boolean;
}

const AdCard: React.FC<AdCardProps> = ({ ad, busy, onToggle, onContinue, onDelete, rangeAll, showPurchase = true }) => {
  // 카드마다 따로 접는다 — 한 광고를 자세히 보는 중에 다른 카드가 같이 펴질 이유가 없다.
  const [open, setOpen] = useState(false);
  const badge = AD_STATUS_LABEL[ad.status];
  const m = deriveMetrics(ad);
  const waiting = ad.status === 'review';
  const record = ad.source;
  const canPause = !!record.adId && (ad.status === 'active' || ad.status === 'review' || ad.status === 'issue');
  const canResume = !!record.adId && ad.status === 'paused';

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 md:p-5">
      <div className="flex items-start gap-3">
        {/* 광고 소재 썸네일. 부스팅으로 만든 광고는 이력에서 고른 게시물이 그대로 소재다. */}
        {ad.thumbnailUrl ? (
          <img
            src={ad.thumbnailUrl}
            alt=""
            loading="lazy"
            className="w-14 h-14 rounded-xl object-cover bg-slate-100 flex-shrink-0"
          />
        ) : (
          <div className="w-14 h-14 rounded-xl bg-slate-100 flex-shrink-0 flex items-center justify-center">
            <span className="text-[11px] text-slate-400 font-black">소재</span>
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-black text-slate-900 truncate">{ad.campaignTitle}</span>
            <span className={`px-1.5 py-0.5 rounded text-[12px] font-black ${badge.cls}`}>{badge.label}</span>
            {/* 소재가 어디서 왔는지. 한 목록에 섞여 있으니 카드에서 바로 구분되어야 한다. */}
            {ad.own && (
              <span className="px-1.5 py-0.5 rounded text-[12px] font-black bg-violet-50 text-violet-600">
                자체 소재
              </span>
            )}
            {ad.objectiveLabel && (
              <span className="px-1.5 py-0.5 rounded text-[12px] font-black bg-slate-100 text-slate-500">
                {ad.objectiveLabel}
              </span>
            )}
          </div>
          {/* 메타 원문 상태와 ID — 광고 관리자에서 같은 광고를 찾을 수 있게. */}
          <p className="text-[12px] text-slate-400 font-medium mt-0.5 break-all">
            Meta 상태 {ad.effectiveStatus || '—'}
            {record.campaignId ? ` · 캠페인 ID ${record.campaignId}` : ''}
            {record.adId ? ` · 광고 ID ${record.adId}` : ''}
            {record.step === 'done' ? (record.pixelId ? ` · 픽셀 ${record.pixelId}` : ' · 픽셀 추적 없음') : ''}
          </p>
          <p className="text-[12.5px] text-slate-400 font-bold mt-0.5">
            {ad.creatorHandle ? `@${ad.creatorHandle}` : ad.pageName || '자체 소재'}
            {` · ${ad.startDate} ~ ${ad.endDate}`}
          </p>
          {ad.partnershipCode && (
            <p className="text-[12px] text-slate-400 font-medium mt-0.5">
              파트너십 코드 {ad.partnershipCode}
            </p>
          )}
          {ad.ctaLine && (
            <p className="text-[12px] text-slate-400 font-medium mt-0.5 break-all">{ad.ctaLine}</p>
          )}
          {(ad.targetLine || ad.placementLine) && (
            <p className="text-[12px] text-slate-400 font-medium mt-0.5">
              {[ad.targetLine, ad.placementLine].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>

      {/*
        광고를 훑을 때 실제로 보는 네 개. 맨 앞은 광고 관리자의 '결과' — 이 광고가 노린 성과 목표의
        숫자다. 판매 광고는 구매, 트래픽 광고는 링크 클릭처럼 목적마다 다르다. 나머지는 토글 안에 둔다.
      */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
        <Metric
          label={`결과 · ${ad.result.label}`}
          value={ad.result.value > 0 ? formatNumberWithCommas(ad.result.value) : '—'}
          pending={ad.result.value === 0}
        />
        <Metric
          label={ad.result.perThousand ? '결과당 비용(1,000회)' : '결과당 비용'}
          value={ad.result.costPer > 0 ? formatNumberWithCommas(ad.result.costPer) : '—'}
          unit={ad.result.costPer > 0 ? '원' : undefined}
          pending={ad.result.costPer === 0}
        />
        <Metric
          label="노출수"
          value={ad.impressions > 0 ? formatNumberWithCommas(ad.impressions) : '—'}
          unit={ad.impressions > 0 ? '회' : undefined}
          pending={ad.impressions === 0}
        />
        <Metric
          label="CTR(링크)"
          value={m.linkCtr > 0 ? m.linkCtr.toFixed(2) : '—'}
          unit={m.linkCtr > 0 ? '%' : undefined}
          hint="링크 클릭 ÷ 노출"
          pending={m.linkCtr === 0}
        />
      </div>

      <MoreToggle
        open={open}
        onClick={() => setOpen((v) => !v)}
        openLabel="지표 더보기"
        closeLabel="지표 접기"
      />

      {open && (
        <div className="mt-2 grid grid-cols-2 md:grid-cols-3 gap-2 animate-in fade-in duration-200">
          <Metric
            label="링크 클릭"
            value={ad.linkClicks > 0 ? formatNumberWithCommas(ad.linkClicks) : '—'}
            unit={ad.linkClicks > 0 ? '회' : undefined}
            hint={ad.clicks > 0 ? `클릭(전체) ${formatNumberWithCommas(ad.clicks)}회 · CTR(전체) ${m.ctr.toFixed(2)}%` : undefined}
            pending={ad.linkClicks === 0}
          />
          <Metric
            label="CPC(링크)"
            value={m.cpc > 0 ? formatNumberWithCommas(m.cpc) : '—'}
            unit={m.cpc > 0 ? '원' : undefined}
            hint="지출 ÷ 링크 클릭"
            pending={m.cpc === 0}
          />
          <Metric
            label="CPM"
            value={m.cpm > 0 ? formatNumberWithCommas(m.cpm) : '—'}
            unit={m.cpm > 0 ? '원' : undefined}
            hint="노출 1,000회당 비용"
            pending={m.cpm === 0}
          />
          <Metric
            label="도달"
            value={ad.reach > 0 ? formatNumberWithCommas(ad.reach) : '—'}
            unit={ad.reach > 0 ? '명' : undefined}
            hint="광고를 한 번 이상 본 사람"
            pending={ad.reach === 0}
          />
          <Metric
            label="빈도"
            value={m.frequency > 0 ? m.frequency.toFixed(2) : '—'}
            unit={m.frequency > 0 ? '회' : undefined}
            hint="한 사람이 평균 본 횟수"
            pending={m.frequency === 0}
          />
          {showPurchase && <><Metric
            label="구매"
            value={ad.conversions > 0 ? formatNumberWithCommas(ad.conversions) : '—'}
            unit={ad.conversions > 0 ? '건' : undefined}
            hint={ad.linkClicks > 0 ? `링크 클릭 대비 ${((ad.conversions / ad.linkClicks) * 100).toFixed(1)}%` : undefined}
            pending={ad.conversions === 0}
          />
          <Metric
            label="구매당 비용"
            value={m.cpa > 0 ? formatNumberWithCommas(m.cpa) : '—'}
            unit={m.cpa > 0 ? '원' : undefined}
            hint="지출 ÷ 구매"
            pending={m.cpa === 0}
          />
          <Metric
            label="ROAS"
            value={m.roas > 0 ? m.roas.toFixed(2) : '—'}
            unit={m.roas > 0 ? '배' : undefined}
            hint={
              ad.conversionValueKrw > 0
                ? `전환 가치 ${formatKoreanWon(ad.conversionValueKrw)}`
                : '전환 가치 ÷ 지출'
            }
            pending={m.roas === 0}
          /></>}
          {/*
            픽셀로 잡힌 나머지 이벤트(구매 외). 광고 관리자에서 열을 하나씩 추가해야 보이던 값을
            있는 것만 모아 둔다.
          */}
          {Object.entries(ad.events)
            .filter(([key]) => !['PURCHASE', 'LINK_CLICK'].includes(key))
            .map(([key, value]) => (
              <Metric
                key={key}
                label={EVENT_LABEL[key] || key}
                value={formatNumberWithCommas(value)}
                unit="건"
                hint={ad.spendKrw > 0 ? `건당 ${formatNumberWithCommas(Math.round(ad.spendKrw / value))}원` : undefined}
              />
            ))}
        </div>
      )}

      {rangeAll ? (
        <SpendBar budget={ad.budgetKrw} spend={ad.spendKrw} />
      ) : (
        <p className="mt-2.5 text-[12px] font-black text-slate-500">
          선택 기간 지출 {formatKoreanWon(ad.spendKrw)} · 예산 {formatKoreanWon(ad.budgetKrw)}
        </p>
      )}

      {waiting && (
        <p className="text-[12px] text-amber-600 font-black mt-2">
          Meta가 광고를 검토하고 있습니다. 검토가 끝나면 노출이 시작되고 지표가 쌓입니다.
        </p>
      )}

      {ad.status === 'draft' && (
        <div className="mt-2 rounded-xl bg-rose-50 border border-rose-100 px-3 py-2">
          <p className="text-[12px] text-rose-700 font-black">
            {(() => {
              const next = STEP_LABELS.find((s) => s.step === record.step);
              return next ? `'${next.label}' 단계에서 멈췄습니다.` : '광고를 다 만들지 못했습니다.';
            })()}
          </p>
          {record.error && (
            <p className="text-[12px] text-rose-600 font-medium mt-0.5 leading-relaxed break-words">{record.error}</p>
          )}
        </div>
      )}

      {ad.notes.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {ad.notes.map((note) => (
            <p key={note} className="text-[12px] text-orange-600 font-bold leading-relaxed break-words">
              {note}
            </p>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {ad.status === 'draft' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onContinue(ad)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[12.5px] font-black hover:bg-blue-700 disabled:opacity-60 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            설정 확인하고 이어서 만들기
          </button>
        )}
        {canPause && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggle(ad, 'PAUSED')}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-600 hover:bg-slate-50 disabled:opacity-60 transition-colors"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pause className="w-3.5 h-3.5" />}
            일시중지
          </button>
        )}
        {canResume && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggle(ad, 'ACTIVE')}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-black hover:bg-emerald-700 disabled:opacity-60 transition-colors"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            광고 진행
          </button>
        )}
        {record.campaignId && (
          <a
            href={adsManagerUrl(record)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12.5px] font-black text-blue-600 hover:bg-blue-50 transition-colors"
          >
            광고 관리자에서 보기
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => onDelete(ad)}
          className="ml-auto flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12.5px] font-black text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-60 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          삭제
        </button>
      </div>
    </div>
  );
};

/**
 * 서버 기록 + 메타 실시간 값을 광고 카드가 읽는 모양으로 바꾼다.
 *
 * 부스팅과 자체 소재 광고가 같은 목록에 들어온다. 다른 것은 위쪽 세 줄뿐이다 —
 * 제목이 캠페인 이름인지 광고 제목인지, 그 아래가 인플루언서인지 페이지인지,
 * 근거가 파트너십 코드인지 CTA·연결 URL 인지.
 */
const recordToAd = (ad: MetaAdWithLive): AdItem => {
  const own = ad.source === 'own';
  const live = ad.meta;
  const status: AdStatus = ad.step !== 'done' ? 'draft' : live.displayStatus;
  return {
    id: ad.id,
    campaignTitle: (own ? ad.headline : ad.campaignTitle) || ad.name || '제목 없음',
    creatorHandle: own ? undefined : ad.creatorHandle,
    partnershipCode: own ? undefined : ad.partnershipCode,
    own,
    objectiveLabel:
      // 픽셀이 없어 판매를 트래픽으로 돌려 집행한 광고는 실제 집행 목적을 같이 적는다.
      ad.objective === 'conversions' && ad.metaObjective === 'OUTCOME_TRAFFIC'
        ? '판매→트래픽'
        : OBJECTIVE_LABEL[ad.objective] || '판매',
    pageName: ad.pageName,
    ctaLine: own ? [ctaLabel(ad.cta), ad.linkUrl].filter(Boolean).join(' · ') || undefined : undefined,
    status,
    startDate: ad.startDate,
    endDate: ad.endDate,
    impressions: live.impressions || 0,
    clicks: live.clicks || 0,
    linkClicks: live.linkClicks || live.events?.LINK_CLICK || 0,
    events: live.events || {},
    result: resultOf(ad),
    resultKey: resultKind(ad).key,
    reach: live.reach || 0,
    conversions: live.conversions || 0,
    conversionValueKrw: live.conversionValue || 0,
    // 일일 예산 광고는 하루치로 저장된다. 소진 막대는 기간 전체와 견줘야 하므로 일수를 곱한다.
    budgetKrw:
      ad.budgetType === 'daily'
        ? ad.budgetKrw *
          Math.max(1, Math.round((Date.parse(`${ad.endDate}T00:00:00`) - Date.parse(`${ad.startDate}T00:00:00`)) / 86400000) + 1)
        : ad.budgetKrw,
    spendKrw: Math.round(live.spend || 0),
    thumbnailUrl: ad.thumbnailUrl,
    targetLine: targetSummary(ad),
    placementLine: placementSummary(ad),
    adAccountId: ad.adAccountId,
    source: ad,
    effectiveStatus: live.effectiveStatus,
    notes: [...(live.reviewFeedback || []), ...(live.issues || []), ...(ad.warnings || [])],
  };
};

/**
 * 목록 위 안내 — 이 숫자가 어디서 왔는지.
 *
 * 조회 시각과 출처를 같이 적는다. 메타 광고 관리자의 숫자와 몇 분 차이가 날 수 있는데
 * (메타 인사이트 자체가 지연된다), 언제 읽은 값인지 적어 두면 차이를 설명할 수 있다.
 */
const LiveNotice: React.FC<{ fetchedAt: string; loading: boolean; onRefresh: () => void }> = ({
  fetchedAt,
  loading,
  onRefresh,
}) => (
  <button
    type="button"
    onClick={onRefresh}
    disabled={loading}
    title="광고 상태와 지표는 Meta 광고 계정에서 바로 읽은 값이며, 메타 광고 관리자와 같은 이름·계산식을 씁니다"
    className="flex-shrink-0 self-start md:self-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12.5px] font-black text-emerald-700 hover:bg-emerald-50 disabled:opacity-60 transition-colors"
  >
    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
    {fetchedAt
      ? `${new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} 조회`
      : '새로고침'}
  </button>
);

/**
 * 연동 콜백이 돌려준 실패 이유를 브랜드가 읽을 수 있는 문장으로 바꾼다.
 *
 * 그대로 적으면 `token_exchange_failed` 같은 값이 화면에 서게 되고, 읽는 사람은
 * 다시 눌러 봐야 하는지 우리에게 물어봐야 하는지 알 수 없다. 원문은 URL 에서 이미
 * 지워지므로 여기서 문장으로 남긴다.
 */
const metaAdsErrorText = (code: string): string => {
  switch (code) {
    case 'user_denied':
    case 'access_denied':
      return '연동이 취소되었습니다. 광고 계정을 쓰려면 Facebook 동의 화면에서 권한을 허용해 주세요.';
    case 'missing_app_config':
      return 'Meta 앱 설정이 준비되지 않아 연동을 마치지 못했습니다. 잠시 후 다시 시도해 주세요.';
    case 'token_exchange_failed':
      return 'Meta 로그인 정보를 확인하지 못했습니다. 다시 연동해 주세요.';
    case 'state_expired':
    case 'state_used':
      return '연동 요청이 만료되었습니다. 연동하기를 다시 눌러 주세요.';
    case 'state_browser_mismatch':
      return '연동하기를 누른 브라우저(또는 앱)와 다른 곳에서 동의가 끝나 연동하지 않았습니다. 연동하기를 누른 곳에서 다시 시도해 주세요.';
    case 'diagnosis_store_failed':
      return '연동 결과를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    case 'missing_code':
      return 'Meta에서 연동 정보를 받지 못했습니다. 다시 연동해 주세요.';
    case 'krw_account_required':
      return '접근 가능한 원화(KRW) 광고 계정이 필요합니다. Meta 광고 계정 통화를 확인해 주세요.';
    default:
      return '연동을 마치지 못했습니다. 다시 연동해 주세요.';
  }
};

const BusinessAdStatus: React.FC<BusinessAdStatusProps> = ({ businessUsername, companyName }) => {
  const cleanUsername = (businessUsername || '').replace(/^biz\//, '').toLowerCase();

  // 필터는 이력 화면과 같은 방식으로 둔다 — 건수가 적어 화면에서 추리는 편이 빠르다.
  const [filter, setFilter] = useState<'' | 'running' | 'ended'>('');
  /** 목적 · 인플루언서 필터와 검색. 광고가 수십 개가 되면 상태만으로는 추릴 수 없다. */
  const [objectiveFilter, setObjectiveFilter] = useState('');
  const [creatorFilter, setCreatorFilter] = useState('');
  const [query, setQuery] = useState('');
  /** 한눈에 보기 묶음(광고별 · 인플루언서별 · 목적별). */
  const [view, setView] = useState<OverviewView>('ads');
  /** 지표 기간. 광고 관리자의 날짜 선택과 같은 값이다. */
  const [range, setRange] = useState<AdDateRange>('maximum');
  const rangeLabel = AD_DATE_RANGES.find((r) => r.value === range)?.label || '전체 기간';
  const [summaryOpen, setSummaryOpen] = useState(false);
  /** 묶어 보기 · 목적 · 인플루언서 필터를 펼쳤는지. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** 픽셀 · 페이지 반응 패널을 펼쳤는지. */
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [metaAds, setMetaAds] = useState<MetaAdWithLive[]>([]);
  const [adsLoading, setAdsLoading] = useState(false);
  const [adsError, setAdsError] = useState('');
  const [adsNeedReconnect, setAdsNeedReconnect] = useState(false);
  const [fetchedAt, setFetchedAt] = useState('');
  /** 카드 버튼(일시중지·광고 진행·이어서 만들기)을 누른 광고. 그 카드만 잠근다. */
  const [busyId, setBusyId] = useState('');
  const [actionError, setActionError] = useState('');
  // 직접 올린 소재로 광고를 만드는 창.
  const [createOpen, setCreateOpen] = useState(false);
  /** '이어서 만들기' 로 연 멈춘 광고. 소재 출처에 따라 만들 때 쓴 창을 다시 연다. */
  const [resumeTarget, setResumeTarget] = useState<MetaAdWithLive | null>(null);
  /** 삭제를 확인 중인 광고. */
  const [deleteTarget, setDeleteTarget] = useState<MetaAdWithLive | null>(null);

  const {
    connection,
    accounts,
    account,
    connected,
    permissions,
    diagnosis,
    loading: connectionLoading,
    connecting,
    error: connectionError,
    connect,
    disconnect,
    selectAccount,
    refresh: refreshConnection,
  } = useMetaAdConnection(cleanUsername);

  /**
   * 메타 로그인에서 돌아온 결과(?meta_ads_connected / ?meta_ads_error).
   *
   * 콜백은 진단 결과를 저장한 뒤 이 화면으로 돌려보낸다. 파라미터를 읽어 배너를
   * 띄우고 URL 을 정리한다 — 남겨 두면 새로고침할 때마다 같은 안내가 다시 뜬다.
   * 연동 상태 자체는 서버에서 다시 읽는다(화면이 파라미터를 보고 '연동됨' 으로
   * 적으면, 실패한 연동도 성공으로 보일 수 있다).
   */
  const [callbackNotice, setCallbackNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ok = params.get('meta_ads_connected');
    const failed = params.get('meta_ads_error');
    if (!ok && !failed) return;

    if (ok) {
      setCallbackNotice({ ok: true, text: 'Meta 계정 연동을 마쳤습니다. 아래에서 광고 계정을 선택해 주세요.' });
      // 새로 연동·재연동했으면 예전에 고른 페이지는 잊는다 — 페이지는 목록에서 다시 직접 고른다.
      clearSelectedPageId(cleanUsername);
      // 방금 저장된 진단 결과를 읽어 온다(캐시가 아니라 서버에서).
      void refreshConnection(true);
    } else {
      setCallbackNotice({ ok: false, text: metaAdsErrorText(failed || '') });
    }

    params.delete('meta_ads_connected');
    params.delete('meta_ads_error');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
  }, [refreshConnection, cleanUsername]);

  // '연동 설정' 으로 안내 화면을 다시 펼친 상태. 연동이 되어 있어도 계정을 바꾸거나
  // 다시 연동하러 들어올 수 있어야 하므로 연동 상태와는 따로 둔다.
  const [settingsOpen, setSettingsOpen] = useState(false);

  /**
   * 고른 광고 계정의 광고를 서버에서 읽는다(기록 + 메타 실시간 상태·지표).
   *
   * 이력 화면이나 집행 창에서 광고를 만들면 notifyMetaAdsChanged 로 알려 와서 바로
   * 다시 읽는다. 브랜드는 집행 직후 이 화면으로 넘어오므로, 새로고침해야 보이는 목록은
   * "집행이 안 됐다"로 읽힌다.
   */
  const accountId = account?.id || '';
  const adsRequest = useRef(0);
  const adsScope = `${cleanUsername}:${connected}:${connectionLoading}:${accountId}:${range}`;
  const currentAdsScope = useRef(adsScope);
  currentAdsScope.current = adsScope;
  const loadAds = useCallback(async () => {
    if (currentAdsScope.current !== adsScope) return;
    const request = ++adsRequest.current;
    if (!cleanUsername || connectionLoading) {
      setMetaAds([]);
      setFetchedAt('');
      setAdsError('');
      setAdsNeedReconnect(false);
      setAdsLoading(false);
      return;
    }
    setAdsLoading(true);
    const res = await fetchMetaAds(cleanUsername, accountId, range);
    if (request !== adsRequest.current || currentAdsScope.current !== adsScope) return;
    if (res.ok) {
      setMetaAds(res.ads);
      setFetchedAt(res.fetchedAt);
      setAdsError(res.errors?.length ? res.errors.join(' / ') : '');
      setAdsNeedReconnect(!!res.reconnectRequired);
    } else {
      setMetaAds([]);
      setFetchedAt('');
      setAdsError(res.error);
      setAdsNeedReconnect(needsReconnect(res));
    }
    setAdsLoading(false);
  }, [cleanUsername, connected, connectionLoading, accountId, range, adsScope]);

  useEffect(() => {
    setMetaAds([]);
    setFetchedAt('');
    void loadAds();
    const unsubscribe = subscribeMetaAds(() => void loadAds());
    return () => { ++adsRequest.current; unsubscribe(); };
  }, [loadAds]);

  // 광고 관리자에서 지운 광고가 여기서도 빠지도록, 창으로 돌아오면(그리고 1분마다) 다시 읽는다.
  // 첫 조회는 위에서 하므로 폴링은 한 주기 뒤에 시작한다.
  useVisiblePolling(() => loadAds(), 60_000, connected && !!accountId, accountId, 60_000);

  const toggleAd = async (ad: AdItem, next: 'ACTIVE' | 'PAUSED') => {
    setBusyId(ad.id);
    setActionError('');
    const res = await setMetaAdStatus(cleanUsername, ad.id, next);
    // 광고 관리자에서 이미 지운 광고면 서버가 기록을 지웠다 — 목록에서 바로 뺀다.
    if (!res.ok && (res as { removed?: boolean }).removed) setMetaAds((prev) => prev.filter((a) => a.id !== ad.id));
    if (!res.ok) setActionError(res.error);
    setBusyId('');
    await loadAds();
  };

  /**
   * 멈춘 광고는 같은 값으로 다시 부르면 같은 자리에서 또 멈춘다. 그래서 바로 다시 시도하지
   * 않고, 저장된 설정을 채운 집행 창을 열어 브랜드가 확인·수정한 뒤 다시 만들게 한다.
   */
  const continueAd = (ad: AdItem) => {
    setActionError('');
    setResumeTarget(ad.source);
  };

  /** 지운 뒤 목록을 다시 읽는다. 실패하면 창이 메타 문장을 그대로 보여 준다. */
  const removeAd = async (removeFromMeta: boolean): Promise<string> => {
    if (!deleteTarget) return '';
    setBusyId(deleteTarget.id);
    const res = await deleteMetaAd(cleanUsername, deleteTarget.id, removeFromMeta);
    setBusyId('');
    if (!res.ok) return res.error;
    setMetaAds((prev) => prev.filter((a) => a.id !== deleteTarget.id));
    setDeleteTarget(null);
    notifyMetaAdsChanged();
    return '';
  };

  const accountAds = useMemo(() => metaAds.map(recordToAd), [metaAds]);

  /**
   * 구매 · ROAS 를 보일지. 구매는 브랜드 쇼핑몰의 Meta 픽셀로만 잡혀서, 픽셀을 설치하지 않은
   * 브랜드(스마트스토어 판매 등)에게는 항상 '—' 인 칸이 된다. 이 계정 광고에 구매가 한 건이라도
   * 잡혔을 때만 칸을 연다. 픽셀 만들기 · 설치 안내는 '연동 설정' 안에 둔다.
   */
  const showPurchase = useMemo(
    () => accountAds.some((ad) => ad.conversions > 0 || ad.conversionValueKrw > 0),
    [accountAds],
  );

  /**
   * 광고 계정을 이 브라우저에서 아직 고르지 않았는데, 이미 집행한 광고 기록이 있으면
   * 그 광고가 나간 계정을 자동으로 고른다. 고른 계정은 브라우저에만 남아서 다른 기기나
   * 팀원 계정에서는 매번 비어 있었고, 그때마다 광고 목록 대신 연동 설정 화면이 떴다.
   */
  useEffect(() => {
    if (!connected || account || !accounts.length || !accountAds.length) return;
    const used = accountAds.find((ad) => !!ad.adAccountId && accounts.some((a) => a.id === ad.adAccountId));
    if (used?.adAccountId) selectAccount(used.adAccountId);
  }, [connected, account, accounts, accountAds, selectAccount]);

  /** 필터 선택지 — 지금 계정에 실제로 있는 목적 · 인플루언서만. */
  const objectiveOptions = useMemo(() => [...new Set(accountAds.map((a) => a.objectiveLabel))], [accountAds]);
  const creatorOptions = useMemo(
    () => [...new Set(accountAds.map((a) => (a.creatorHandle ? `@${a.creatorHandle}` : '자체 소재')))],
    [accountAds],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return accountAds.filter((ad) => {
      if (filter === 'running' && !['active', 'review', 'issue', 'draft'].includes(ad.status)) return false;
      if (filter === 'ended' && !['ended', 'paused', 'rejected'].includes(ad.status)) return false;
      if (objectiveFilter && ad.objectiveLabel !== objectiveFilter) return false;
      if (creatorFilter && (ad.creatorHandle ? `@${ad.creatorHandle}` : '자체 소재') !== creatorFilter) return false;
      if (q) {
        const hay = [ad.campaignTitle, ad.creatorHandle, ad.pageName, ad.source.name, ad.source.campaignId, ad.source.adId]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [accountAds, filter, objectiveFilter, creatorFilter, query]);

  const totals = useMemo(() => {
    const base = {
      ads: 0,
      live: 0,
      impressions: 0,
      clicks: 0,
      linkClicks: 0,
      reach: 0,
      conversions: 0,
      conversionValue: 0,
      budget: 0,
      spend: 0,
    };
    for (const ad of visible) {
      base.ads++;
      if (ad.status === 'active') base.live++;
      base.impressions += ad.impressions;
      base.clicks += ad.clicks;
      base.linkClicks += ad.linkClicks;
      // 도달은 사람 단위라 광고끼리 겹친다. 여기서는 광고별 도달의 단순 합이고,
      // 중복 제거는 메타 쪽에서만 가능하다 — 그래서 화면에도 그렇게 적어 둔다.
      base.reach += ad.reach;
      base.conversions += ad.conversions;
      base.conversionValue += ad.conversionValueKrw;
      base.budget += ad.budgetKrw;
      base.spend += ad.spendKrw;
    }
    return base;
  }, [visible]);

  // 광고 관리자의 CPC(링크 클릭당 비용) · CTR(링크 클릭률)과 같은 기준.
  const avgCpc = totals.linkClicks > 0 ? Math.round(totals.spend / totals.linkClicks) : 0;
  const avgCtr = totals.impressions > 0 ? (totals.linkClicks / totals.impressions) * 100 : 0;
  const avgCpa = totals.conversions > 0 ? Math.round(totals.spend / totals.conversions) : 0;
  const avgCpm = totals.impressions > 0 ? Math.round((totals.spend / totals.impressions) * 1000) : 0;
  const avgFrequency = totals.reach > 0 ? totals.impressions / totals.reach : 0;
  const avgRoas = totals.spend > 0 ? totals.conversionValue / totals.spend : 0;
  const spendPct = totals.budget > 0 ? Math.round((totals.spend / totals.budget) * 100) : 0;
  // 검토 중인 광고는 아직 노출이 없다. 건수에 같이 들어가므로 몇 건인지 적는다.
  const reviewCount = visible.filter((ad) => ad.status === 'review').length;
  /** '상세 필터' 안에 걸린 조건 수. 접혀 있어도 걸려 있다는 걸 버튼에 적는다. */
  const extraFilterCount = (objectiveFilter ? 1 : 0) + (creatorFilter ? 1 : 0) + (view !== 'ads' ? 1 : 0);

  /**
   * 연동 안내로 화면을 바꾸는 조건.
   *
   * 연동이 없을 때, 연동은 됐지만 광고 계정을 아직 고르지 않았을 때, 그리고 '연동 설정'
   * 으로 직접 열었을 때. 앞의 두 경우는 붙일 데이터가 정해지지 않은 상태라 요약·목록을
   * 그려도 전부 빈 값이 된다.
   */
  const showConnectGuide = !connected || !account || settingsOpen;
  const unsupportedAccount = diagnosis?.accounts?.find(a => a.id === connection.selectedAccountId && a.currency?.toUpperCase() !== 'KRW');

  return (
    <div className="p-4 md:p-14 w-full animate-in fade-in duration-500">
      <div className="mb-6 md:mb-10 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl md:text-3xl font-black text-slate-900">Meta 광고현황</h2>
            {/* 숫자가 어디서 오는지. 연동하고 계정을 골랐을 때만 붙는다. */}
            {connected && account && !adsNeedReconnect && !adsError && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-[12px] font-black">
                Meta 실시간
              </span>
            )}
          </div>
          <p className="text-slate-400 text-xs md:text-sm font-bold mt-1">
            캠페인 이력에서 메타 부스팅한 인플루언서 게시물과, 직접 올린 소재로 집행한 광고를 확인합니다
          </p>
        </div>

        <div className="flex-shrink-0 flex flex-wrap items-center justify-end gap-1.5">
          {/* 연동을 마친 뒤에도 계정을 바꾸러 돌아올 자리. 목록 화면에서는 작게 둔다. */}
          {connected && account && !settingsOpen && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-500 hover:bg-slate-50 transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5" />
              연동 설정
            </button>
          )}

          {/*
            이력에 게시물이 없어도 광고를 시작할 수 있는 자리. 부스팅은 캠페인 이력에서
            출발하므로, 자체 소재로 돌리려는 브랜드에게는 이 화면에 들어올 문이 없었다.
          */}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[12.5px] font-black hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={3} />
            새 광고 만들기
          </button>
        </div>
      </div>

      {/*
        메타에서 돌아온 결과. 연동 카드보다 위에 둔다 — 방금 누른 버튼의 결과가
        카드 안쪽 상태 변화보다 먼저 읽혀야 한다.
      */}
      {callbackNotice && (
        <div
          className={`mb-3 rounded-2xl border px-4 py-3 ${
            callbackNotice.ok
              ? 'bg-emerald-50 border-emerald-100'
              : 'bg-rose-50 border-rose-100'
          }`}
        >
          <p
            className={`text-[12px] font-black ${
              callbackNotice.ok ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            {callbackNotice.text}
          </p>
        </div>
      )}

      {showConnectGuide ? (
        <>
          <MetaAdConnectCard
            connected={connected}
            connectedAt={connection.connectedAt}
            metaUserName={connection.metaUserName}
            accounts={accounts}
            selectedAccountId={connection.selectedAccountId}
            permissions={permissions}
            diagnosis={diagnosis}
            loading={connectionLoading}
            connecting={connecting}
            error={connectionError || (unsupportedAccount ? '원화(KRW) 광고 계정만 사용할 수 있습니다. 원화 계정을 선택해 주세요.' : '') || (adsNeedReconnect ? adsError : '')}
            onConnect={connect}
            onDisconnect={() => {
              void disconnect().then(ok => { if (ok) setSettingsOpen(false); });
            }}
            onSelectAccount={selectAccount}
            onBack={settingsOpen ? () => setSettingsOpen(false) : undefined}
          />
          {/* 구매 추적(픽셀). 기본 화면에는 두지 않고 연동 설정 안에서만 만든다 · 안내한다.
              픽셀을 설치한 계정은 구매가 잡히는 순간 광고현황에 구매 · ROAS 칸이 자동으로 열린다. */}
          {connected && account && (
            <div className="mt-4">
              <PixelSetupCard key={`${cleanUsername}:${account.id}`} username={cleanUsername} adAccountId={account.id} brandName={companyName || ''} />
            </div>
          )}
          {(!connected || !account) && accountAds.length > 0 && (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-black text-slate-900">저장된 광고 기록</h3>
              <p className="mt-1 text-[12.5px] text-slate-500">연동 상태와 광고 계정 권한을 확인해 주세요. 기존 광고 기록은 유지됩니다.</p>
              <div className="mt-3 divide-y divide-slate-100">
                {accountAds.map(ad => (
                  <div key={ad.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-bold text-slate-800">{ad.campaignTitle}</p>
                      <p className="text-[12px] text-slate-400">{ad.adAccountId} · {ad.source.campaignId || ad.id}</p>
                    </div>
                    {ad.source.campaignId && (
                      <a href={adsManagerUrl(ad.source)} target="_blank" rel="noreferrer" className="text-[12.5px] font-bold text-blue-600">Meta에서 확인</a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {/*
            보는 조건 한 줄 — 어느 계정의, 어느 기간 숫자인지. 요약 · 목록 · 픽셀 성과가 모두
            이 두 값을 따른다(상태와 예산은 기간과 무관하다). 기간은 광고 관리자의 날짜 선택과 같은 값이다.
          */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-3 mb-3 flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="relative md:w-72 flex-shrink-0">
              <select
                id="ad-account-select"
                aria-label="광고 계정"
                value={account.id}
                onChange={(e) => selectAccount(e.target.value)}
                title={`${account.businessName} · ${account.currency}`}
                className="w-full appearance-none pl-3 pr-9 py-2 rounded-xl border border-slate-200 bg-white text-[12px] font-bold text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-colors"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.id}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto md:flex-1">
              {AD_DATE_RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setRange(r.value)}
                  className={`px-2.5 py-1.5 rounded-lg text-[12.5px] font-black whitespace-nowrap transition-colors ${
                    range === r.value ? 'bg-blue-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <LiveNotice fetchedAt={fetchedAt} loading={adsLoading} onRefresh={() => void loadAds()} />
          </div>


          {adsError && (
            <div className="mb-3 rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3">
              <p className="text-[12px] font-black text-rose-700">Meta에서 광고를 불러오지 못했습니다</p>
              <p className="text-[12.5px] text-rose-600 font-medium mt-1 leading-relaxed break-words">{adsError}</p>
              {adsNeedReconnect && (
                <button
                  type="button"
                  onClick={() => void connect()}
                  disabled={connecting}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[12.5px] font-black hover:bg-rose-700 disabled:opacity-60"
                >
                  Meta 계정 다시 연동하기
                </button>
              )}
            </div>
          )}

          {actionError && (
            <div className="mb-3 rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3">
              <p className="text-[12px] font-black text-rose-700">Meta 응답</p>
              <p className="text-[12.5px] text-rose-600 font-medium mt-1 leading-relaxed break-words">{actionError}</p>
            </div>
          )}

          {/*
            핵심 숫자 넷 — 쓴 돈, 보여진 횟수, 들어온 사람, 팔린 것. 나머지 지표는 접어 둔다.
            광고 개수는 목록 제목에 붙인다.
          */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Kpi
              label={range === 'maximum' ? '지출' : `지출 · ${rangeLabel}`}
              value={totals.spend > 0 ? formatNumberWithCommas(totals.spend) : '—'}
              unit={totals.spend > 0 ? '원' : undefined}
              pending={totals.spend === 0}
              hint={
                range === 'maximum'
                  ? `예산 ${formatKoreanWon(totals.budget)}의 ${spendPct}%`
                  : `전체 예산 ${formatKoreanWon(totals.budget)}`
              }
            />
            <Kpi
              label="노출수"
              value={totals.impressions > 0 ? formatNumberWithCommas(totals.impressions) : '—'}
              unit={totals.impressions > 0 ? '회' : undefined}
              pending={totals.impressions === 0}
              hint={avgCpm > 0 ? `CPM ${formatNumberWithCommas(avgCpm)}원` : '노출 후 표시'}
            />
            <Kpi
              label="링크 클릭"
              value={totals.linkClicks > 0 ? formatNumberWithCommas(totals.linkClicks) : '—'}
              unit={totals.linkClicks > 0 ? '회' : undefined}
              pending={totals.linkClicks === 0}
              hint={avgCpc > 0 ? `CTR ${avgCtr.toFixed(2)}% · CPC ${formatNumberWithCommas(avgCpc)}원` : '클릭 후 표시'}
            />
            {showPurchase ? (
              <Kpi
                label="구매 · ROAS"
                value={totals.conversions > 0 ? formatNumberWithCommas(totals.conversions) : '—'}
                unit={totals.conversions > 0 ? '건' : undefined}
                pending={totals.conversions === 0}
                hint={
                  totals.conversions > 0
                    ? `ROAS ${avgRoas.toFixed(2)}배 · 구매당 ${formatNumberWithCommas(avgCpa)}원`
                    : '픽셀로 측정한 웹사이트 구매'
                }
              />
            ) : (
              <Kpi
                label="총 도달"
                value={totals.reach > 0 ? formatNumberWithCommas(totals.reach) : '—'}
                unit={totals.reach > 0 ? '명' : undefined}
                pending={totals.reach === 0}
                hint={avgFrequency > 0 ? `평균 빈도 ${avgFrequency.toFixed(2)}회` : '노출 후 표시'}
              />
            )}
          </div>

          <MoreToggle
            open={summaryOpen}
            onClick={() => setSummaryOpen((v) => !v)}
            openLabel="지표 더보기"
            closeLabel="지표 접기"
          />

          {summaryOpen && (
            <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-3 animate-in fade-in duration-200">
              {showPurchase && <Kpi
                label="총 도달"
                value={totals.reach > 0 ? formatNumberWithCommas(totals.reach) : '—'}
                unit={totals.reach > 0 ? '명' : undefined}
                pending={totals.reach === 0}
                hint="광고별 도달의 합계입니다 (사람 단위 중복 제거 전)"
              />}
              <Kpi
                label="평균 빈도"
                value={avgFrequency > 0 ? avgFrequency.toFixed(2) : '—'}
                unit={avgFrequency > 0 ? '회' : undefined}
                pending={avgFrequency === 0}
                hint="노출 합계 ÷ 도달 합계"
              />
              <Kpi
                label="클릭(전체)"
                value={totals.clicks > 0 ? formatNumberWithCommas(totals.clicks) : '—'}
                unit={totals.clicks > 0 ? '회' : undefined}
                pending={totals.clicks === 0}
                hint="프로필 · 더보기 클릭까지 포함"
              />
              {showPurchase && <Kpi
                label="구매 전환 가치"
                value={totals.conversionValue > 0 ? formatNumberWithCommas(totals.conversionValue) : '—'}
                unit={totals.conversionValue > 0 ? '원' : undefined}
                pending={totals.conversionValue === 0}
                hint="픽셀 구매 이벤트에 실린 금액의 합계"
              />}
            </div>
          )}

          {/*
            광고 목록. 제목 줄에는 개수 · 상태 · 검색만 두고, 묶어 보기와 목적 · 인플루언서 필터는
            '상세 필터' 안에 접어 둔다 — 대부분은 상태와 검색만으로 찾는다.
          */}
          <div className="mt-8 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h3 className="text-[15px] font-black text-slate-900">
                광고 {formatNumberWithCommas(totals.ads)}개
              </h3>
              <span className="text-[12.5px] font-bold text-slate-400">
                게재 중 {totals.live}개{reviewCount > 0 ? ` · Meta 검토 중 ${reviewCount}개` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {([['', '전체'], ['running', '진행 중'], ['ended', '종료·중지']] as ['' | 'running' | 'ended', string][]).map(
                ([key, label]) => (
                  <button
                    key={key || 'all'}
                    onClick={() => setFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-[12.5px] font-black transition-colors ${
                      filter === key
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ),
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="광고 · 캠페인 · ID 검색"
                  aria-label="광고 검색"
                  className="pl-7 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-bold text-slate-700 w-44 focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12.5px] font-black transition-colors ${
                  filtersOpen || extraFilterCount > 0
                    ? 'bg-blue-50 text-blue-600'
                    : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                상세 필터{extraFilterCount > 0 ? ` ${extraFilterCount}` : ''}
              </button>
            </div>
          </div>

          {filtersOpen && (
            <div className="mt-2 bg-slate-50 rounded-xl p-2.5 flex flex-wrap items-center gap-1.5 animate-in fade-in duration-200">
              <span className="text-[12.5px] font-black text-slate-500 mr-0.5">묶어 보기</span>
              <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5 mr-2" role="tablist" aria-label="묶어 보기">
                {([['ads', '광고별'], ['campaign', '캠페인별'], ['creator', '인플루언서별'], ['objective', '목적별']] as [OverviewView, string][]).map(
                  ([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={view === key}
                      onClick={() => setView(key)}
                      className={`px-2.5 py-1 rounded-md text-[12.5px] font-black transition-colors ${
                        view === key ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
              <select
                value={objectiveFilter}
                onChange={(e) => setObjectiveFilter(e.target.value)}
                aria-label="광고 목적"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-600"
              >
                <option value="">모든 목적</option>
                {objectiveOptions.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
              <select
                value={creatorFilter}
                onChange={(e) => setCreatorFilter(e.target.value)}
                aria-label="인플루언서"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-600 max-w-[160px]"
              >
                <option value="">모든 인플루언서</option>
                {creatorOptions.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            </div>
          )}

          {adsLoading && metaAds.length === 0 ? (
            <div className="mt-4 bg-white rounded-2xl border border-slate-100 p-10 flex items-center justify-center gap-2 text-sm text-slate-400 font-bold">
              <Loader2 className="w-4 h-4 animate-spin" />
              Meta에서 광고 상태를 불러오는 중
            </div>
          ) : visible.length === 0 ? (
            <div className="mt-4 bg-white rounded-2xl border border-slate-100 p-10 text-center">
              {accountAds.length === 0 ? (
                <>
                  <p className="text-sm text-slate-400 font-bold">이 광고 계정으로 집행한 광고가 아직 없습니다.</p>
                  <p className="text-[12.5px] text-slate-400 font-medium mt-1">
                    캠페인 이력에서 성과가 좋았던 인플루언서 게시물을 메타 부스팅하거나, '새 광고 만들기'로 직접 올린 소재를
                    집행하면 여기에 올라옵니다.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm text-slate-400 font-bold">이 조건에 맞는 광고가 없습니다.</p>
                  <p className="text-[12.5px] text-slate-400 font-medium mt-1">필터를 풀고 다시 확인해 보세요.</p>
                </>
              )}
            </div>
          ) : (
            <AdOverview
              ads={visible}
              view={view}
              showPurchase={showPurchase}
              renderDetail={(row) => {
                const ad = visible.find((v) => v.id === row.id);
                return ad ? (
                  <AdCard
                    ad={ad}
                    busy={busyId === ad.id}
                    rangeAll={range === 'maximum'}
                    showPurchase={showPurchase}
                    onToggle={(target, next) => void toggleAd(target, next)}
                    onContinue={continueAd}
                    onDelete={(target) => setDeleteTarget(target.source)}
                  />
                ) : null;
              }}
            />
          )}

          {/*
            심화 분석 — 픽셀 전환 퍼널과 페이지 게시물 반응. 매번 보는 숫자가 아니라서 접어 둔다.
            접으면 패널을 그리지 않으므로 그 사이엔 Meta 호출도 하지 않는다.
          */}
          <div className="mt-8">
            <MoreToggle
              open={insightsOpen}
              onClick={() => setInsightsOpen((v) => !v)}
              openLabel="심화 분석 보기 · 픽셀 전환 · 페이지 게시물 반응"
              closeLabel="심화 분석 접기"
            />
            {insightsOpen && (
              <div className="animate-in fade-in duration-200">
                {accountAds.length > 0 || !adsLoading ? (
              <AdPixelPanel key={`${cleanUsername}:${account.id}`} username={cleanUsername} adAccountId={account.id} ads={visible} rangeLabel={rangeLabel} />
                ) : null}
                <div className="mt-6">
                  <MetaPageEngagementPanel username={cleanUsername} enabled={connected} />
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/*
        만든 광고는 서버에 기록되고 notifyMetaAdsChanged 로 이 목록이 다시 읽는다.
        닫을 때 지워 둔다 — 다시 열었을 때 지난번 입력이나 성공 화면이 남으면 안 된다.
      */}
      {createOpen && (
        <AdCreateModal
          open
          onClose={() => setCreateOpen(false)}
          account={account}
          username={cleanUsername}
        />
      )}

      {/* 멈춘 광고 이어서 만들기 — 만들 때 쓴 창을 저장된 설정으로 채워 다시 연다. */}
      {resumeTarget?.source === 'own' && (
        <AdCreateModal
          open
          onClose={() => setResumeTarget(null)}
          account={accounts.find((a) => a.id === resumeTarget.adAccountId) || account}
          username={cleanUsername}
          resume={resumeTarget}
        />
      )}
      {resumeTarget?.source === 'partnership' && (
        <AdBoostModal
          open
          onClose={() => setResumeTarget(null)}
          businessUsername={cleanUsername}
          campaignId={resumeTarget.campaignRef || ''}
          campaignTitle={resumeTarget.campaignTitle || ''}
          collabId={resumeTarget.collabId || ''}
          creatorHandle={resumeTarget.creatorHandle || ''}
          partnershipCode={resumeTarget.partnershipCode || ''}
          thumbnailUrl={resumeTarget.thumbnailUrl || ''}
          resume={resumeTarget}
        />
      )}

      {deleteTarget && (
        <MetaAdDeleteDialog
          record={deleteTarget}
          busy={busyId === deleteTarget.id}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={removeAd}
        />
      )}
    </div>
  );
};

export default BusinessAdStatus;
