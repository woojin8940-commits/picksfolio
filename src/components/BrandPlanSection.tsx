import React, { useCallback, useEffect, useState } from 'react';
import EnterpriseInquiryModal from './EnterpriseInquiryModal';
import { brandPlanService, type BrandPlanOverview } from '../services/brandPlanService';
import { apiService } from '../services/apiService';
import {
  BRAND_LIST_PRICE,
  BRAND_MONTHLY_CREDITS,
  BRAND_PLAN_INCLUDED_SEATS,
  BRAND_PLAN_LIMITS,
  BRAND_PLAN_PRICE,
  BRAND_SEAT_PRICE,
  BRAND_TIER_NAME,
  NEW_SALE_TIERS,
  UNLIMITED,
  brandHasInsights,
  type BrandPlanTier,
} from '../utils/membershipTiers';

interface BrandPlanSectionProps {
  /** 구독 시작(결제창 열기). MembershipPlan 의 카드 결제 흐름을 그대로 쓴다. */
  onSubscribe: (tier: BrandPlanTier) => void;
  /** 처음 구독하는 브랜드 — 결제 수단 등록 후 첫 한 달 무료. */
  trialEligible?: boolean;
  /** 이용 중일 때의 해지 · 해지 취소 버튼(MembershipPlan 이 그린다). */
  subscribedActions: (label: string) => React.ReactNode;
  isTeamMember: boolean;
  saving: boolean;
  onOpenTeam?: () => void;
  /** 등급 변경 · 추가 구매 뒤 구독 정보를 다시 읽는다. */
  onChanged?: () => void;
  /** 구독 정보가 바뀌면 다시 읽는 신호. */
  refreshKey?: unknown;
}

const won = (n: number) => `${Math.max(0, Math.round(n)).toLocaleString()}원`;
const TIER_NAME = BRAND_TIER_NAME;
const limitText = (n: number, unit: string) => (n >= UNLIMITED ? '무제한' : `${n}${unit}`);

const formatDate = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

/** 연도까지 적는 날짜. 1년짜리 제공 멤버십은 "11월 28일"만 쓰면 이미 지난 날로 읽힌다. */
const formatFullDate = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
};

const Meter: React.FC<{ label: string; used: number; total: number; unit: string }> = ({ label, used, total, unit }) => {
  const unlimited = total >= UNLIMITED;
  const pct = !unlimited && total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const full = !unlimited && total > 0 && used >= total;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-black text-slate-600">{label}</span>
        <span className={`text-sm font-black ${full ? 'text-red-600' : 'text-slate-900'}`}>
          {unlimited ? `${used}${unit} · 무제한` : `${used} / ${total}${unit}`}
        </span>
      </div>
      <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full rounded-full ${full ? 'bg-red-500' : 'bg-blue-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

/**
 * 브랜드 멤버십 — 스타트 · 브랜드 · 엔터프라이즈 카드와, 이용 중이면 이번 달 사용량 · 등급 변경 ·
 * 추가 구매. 가격 · 한도는 서버(/api/brand-plan)가 기준이고 화면 상수는 구독 전 안내용이다.
 */
const BrandPlanSection: React.FC<BrandPlanSectionProps> = ({
  onSubscribe, subscribedActions, isTeamMember, saving, onOpenTeam, onChanged, refreshKey, trialEligible,
}) => {
  const [data, setData] = useState<BrandPlanOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [credits, setCredits] = useState<{ balance: number | null; monthly?: number } | null>(null);
  const closeInquiry = useCallback(() => setInquiryOpen(false), []);

  const load = useCallback(async () => {
    const res = await brandPlanService.overview();
    if (res.success) setData(res);
    const c = await apiService.getBrandCredits().catch(() => null);
    if (c && !c.error) setCredits(c);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const run = async (fn: () => Promise<{ success: boolean; error?: string; chargedKrw?: number }>, done: (charged?: number) => string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fn();
    if (res.success) {
      setNotice(done(res.chargedKrw));
      onChanged?.();
    } else {
      setError(res.error || '처리하지 못했습니다.');
    }
    await load();
    setBusy(false);
  };

  const plan = data?.plan;
  const quota = data?.quota;
  const current = plan?.planActive ? plan.tier : null;
  const isOwner = !isTeamMember;

  const prorated = (full: number) => {
    const next = plan?.nextBillingDate ? Date.parse(plan.nextBillingDate) : NaN;
    if (!Number.isFinite(next) || next <= Date.now()) return full;
    const start = new Date(next);
    start.setMonth(start.getMonth() - 1);
    const ratio = Math.min(1, (next - Date.now()) / (next - start.getTime()));
    return Math.max(100, Math.round((full * ratio) / 10) * 10);
  };

  const upgrade = (tier: BrandPlanTier) => {
    if (!current) return;
    const diff = BRAND_PLAN_PRICE[tier] - BRAND_PLAN_PRICE[current];
    const amount = prorated(diff);
    const seats = plan?.scheduledSeats ?? plan?.extraSeats ?? 0;
    if (!window.confirm(
      `${TIER_NAME[tier]}로 올립니다.\n\n지금 결제: 약 ${won(amount)} (다음 결제일까지 남은 기간만큼 차액)\n다음 달부터: 월 ${won(BRAND_PLAN_PRICE[tier] + seats * BRAND_SEAT_PRICE)}\n\n결제가 끝나면 팀원 좌석과 AI 리스트업 크레딧이 바로 ${TIER_NAME[tier]} 기준으로 늘어나요. 진행할까요?`,
    )) return;
    run(() => brandPlanService.upgrade(tier), () => `${TIER_NAME[tier]}로 올렸어요. 팀원 좌석과 크레딧이 바로 늘어났습니다.`);
  };

  const scheduleDown = (tier: BrandPlanTier) => {
    if (!current) return;
    if (!window.confirm(`다음 결제일부터 ${TIER_NAME[tier]}로 내립니다. 그때까지는 ${TIER_NAME[current]} 조건을 그대로 쓸 수 있어요. 포함된 팀원 좌석이 ${BRAND_PLAN_INCLUDED_SEATS[tier]}석으로 바뀝니다. 진행할까요?`)) return;
    run(() => brandPlanService.schedule(tier), () => `다음 결제일부터 ${TIER_NAME[tier]}로 바뀌어요.`);
  };

  const cancelSchedule = () =>
    run(() => brandPlanService.schedule(current || 'brand_standard'), () => '등급 변경 예약을 취소했어요.');

  const card = (tier: BrandPlanTier, highlight: boolean) => {
    const limits = BRAND_PLAN_LIMITS[tier];
    const price = BRAND_PLAN_PRICE[tier];
    const listPrice = BRAND_LIST_PRICE[tier];
    const monthlyCredits = BRAND_MONTHLY_CREDITS[tier];
    const insights = brandHasInsights(tier);
    const isCurrent = current === tier;
    return (
      <div
        key={tier}
        className={`relative rounded-2xl border-2 bg-white p-6 shadow-sm flex flex-col ${
          isCurrent ? 'border-blue-500' : highlight ? 'border-indigo-200' : 'border-slate-200'
        }`}
      >
        {isCurrent ? (
          <span className="absolute -top-3 left-5 bg-blue-600 text-white text-[12.5px] font-black px-2.5 py-1 rounded-full">이용 중</span>
        ) : highlight ? (
          <span className="absolute -top-3 left-5 bg-indigo-600 text-white text-[12.5px] font-black px-2.5 py-1 rounded-full">추천</span>
        ) : null}
        <p className="text-lg font-black text-slate-900">{TIER_NAME[tier]}</p>
        <div className="flex items-end gap-1 mt-2">
          <span className="text-3xl font-black text-slate-900">{(listPrice ?? price).toLocaleString()}</span>
          <span className="text-slate-500 text-sm mb-1">원 / 월</span>
        </div>
        <p className="text-[12.5px] text-slate-400 font-bold">{listPrice ? `VAT 별도 · 결제 ${won(price)}` : '부가세 포함'}</p>
        <ul className="mt-4 space-y-2 text-sm text-slate-600 flex-1">
          <li className="flex justify-between"><span>사용 인원</span><strong className="text-slate-900">{`${BRAND_PLAN_INCLUDED_SEATS[tier] + 1}명`}<span className="text-[11.5px] font-bold text-slate-400">{BRAND_PLAN_INCLUDED_SEATS[tier] ? ` (대표 + 팀원 ${BRAND_PLAN_INCLUDED_SEATS[tier]})` : ' (대표)'}</span></strong></li>
          {monthlyCredits ? <li className="flex justify-between"><span>AI 리스트업</span><strong className="text-slate-900">{`월 ${monthlyCredits.toLocaleString()} 크레딧`}</strong></li> : null}
          <li className="flex justify-between"><span>캠페인</span><strong className="text-slate-900">무제한</strong></li>
          <li className="flex justify-between"><span>캠페인 인플루언서</span><strong className="text-slate-900">{limitText(limits.selected, '명')}</strong></li>
          <li className="flex items-start gap-2"><span className="text-green-500 font-bold">✓</span>인플루언서 · 콘텐츠 랭킹, 광고 레퍼런스</li>
          <li className="flex items-start gap-2"><span className="text-green-500 font-bold">✓</span>단계별 입력 링크 · 진행 관리</li>
          <li className="flex items-start gap-2"><span className="text-green-500 font-bold">✓</span>픽스폴리오 리스트업 요청</li>
          <li className={`flex items-start gap-2 ${insights ? '' : 'text-slate-300 line-through'}`}><span className={insights ? 'text-green-500 font-bold' : 'font-bold'}>{insights ? '✓' : '–'}</span>성과 집계</li>
          <li className={`flex items-start gap-2 ${insights ? '' : 'text-slate-300 line-through'}`}><span className={insights ? 'text-green-500 font-bold' : 'font-bold'}>{insights ? '✓' : '–'}</span>Meta 부스팅</li>
        </ul>
        <div className="mt-5">
          {isCurrent && plan?.granted ? (
            <div className="py-3 rounded-xl text-center text-sm font-bold bg-green-50 text-green-700 border border-green-200">{`✓ ${TIER_NAME[tier]} 이용 중 · 픽스폴리오 제공`}</div>
          ) : plan?.granted ? (
            <div className="py-3 rounded-xl text-center text-xs font-bold bg-slate-50 text-slate-500 border border-slate-200">등급 변경은 담당자에게 문의해 주세요</div>
          ) : isCurrent ? (
            isTeamMember ? (
              <div className="py-3 rounded-xl text-center text-sm font-bold bg-green-50 text-green-700 border border-green-200">✓ 회사가 이용 중</div>
            ) : (
              subscribedActions(`${TIER_NAME[tier]} 이용 중`)
            )
          ) : isTeamMember ? (
            <div className="py-3 rounded-xl text-center text-xs font-bold bg-slate-50 text-slate-500 border border-slate-200">구독은 회사 관리자 계정에서 할 수 있어요</div>
          ) : current ? (
            BRAND_PLAN_PRICE[tier] > BRAND_PLAN_PRICE[current] ? (
              <button type="button" disabled={busy || plan?.cancelAtPeriodEnd || plan?.chargePending} onClick={() => upgrade(tier)}
                className="w-full py-3 rounded-xl font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50">
                {`${TIER_NAME[tier]}로 올리기`}
              </button>
            ) : plan?.scheduledTier === tier ? (
              <button type="button" disabled={busy} onClick={cancelSchedule}
                className="w-full py-3 rounded-xl font-bold text-sm text-slate-600 border border-slate-200 hover:bg-slate-50 disabled:opacity-50">
                {`${formatDate(plan?.nextBillingDate)}부터 ${TIER_NAME[tier]} · 예약 취소`}
              </button>
            ) : (
              <button type="button" disabled={busy || plan?.cancelAtPeriodEnd} onClick={() => scheduleDown(tier)}
                className="w-full py-3 rounded-xl font-bold text-sm text-slate-600 border border-slate-200 hover:bg-slate-50 disabled:opacity-50">
                {`다음 결제일부터 ${TIER_NAME[tier]}로 내리기`}
              </button>
            )
          ) : (
            <button type="button" disabled={saving} onClick={() => onSubscribe(tier)}
              className={`w-full py-3 rounded-xl font-bold text-white transition-all disabled:opacity-50 ${
                highlight ? 'bg-gradient-to-r from-indigo-500 to-blue-500 hover:from-indigo-600 hover:to-blue-600' : 'bg-slate-900 hover:bg-slate-700'
              }`}>
              {trialEligible ? `${TIER_NAME[tier]} 한 달 무료로 시작` : `${TIER_NAME[tier]} 구독하기`}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {notice && <div className="bg-green-50 border border-green-200 text-green-700 text-sm font-bold rounded-xl px-4 py-3">✓ {notice}</div>}
      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm font-bold rounded-xl px-4 py-3">{error}</div>}

      {/* 이용 중이면 이번 달 사용량 */}
      {current && quota && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 md:p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <p className="text-base font-black text-slate-900">{`이번 달 사용량 · ${TIER_NAME[current]}`}</p>
            <p className="text-[12.5px] font-bold text-slate-400">
              {plan?.granted ? `${formatDate(quota.cycle.start)} ~ ${formatDate(quota.cycle.end)}` : `${formatDate(quota.cycle.start)} ~ ${formatDate(quota.cycle.end)} · 다음 결제 ${won(plan?.nextMonthlyKrw || 0)}`}
            </p>
          </div>
          <div className="grid gap-5">
            {quota.limits.selected < UNLIMITED && (
              <Meter label="인플루언서" used={quota.used.selected} total={quota.limits.selected + quota.addons.selected} unit="명" />
            )}
            {credits && credits.balance !== null && (credits.monthly || 0) > 0 && (
              <Meter label="AI 리스트업 크레딧" used={Math.max(0, (credits.monthly || 0) - credits.balance)} total={credits.monthly || 0} unit="" />
            )}
          </div>
          <p className="text-[12.5px] text-slate-400 font-medium mt-3 leading-relaxed">
            {quota.limits.selected < UNLIMITED
              ? '캠페인은 제한 없이 등록할 수 있고, 인플루언서는 캠페인에 넣을 때(직접 추가 · 픽스폴리오 리스트업 선정) 1명씩 차감돼요. 남은 인원은 다음 달로 넘어가지 않아요. 더 필요하면 등급을 올려 주세요.'
              : 'AI 리스트업은 찾은 인플루언서 1명당 15 크레딧, \'더 찾아보기\'로 새로 수집하면 1회당 50 크레딧이 차감돼요. 크레딧은 결제일마다 새로 채워지고 남은 크레딧은 넘어가지 않아요.'}
          </p>
          {quota.pastDue && (
            <p className="text-xs font-bold text-red-600 mt-2">정기결제가 실패했어요. 결제 수단을 확인해 주세요. 결제가 다시 될 때까지 캠페인 등록과 인플루언서 추가가 멈춥니다.</p>
          )}
          {plan?.scheduledTier && plan.scheduledTier !== current && (
            <p className="text-xs font-bold text-amber-600 mt-2">{`${formatDate(plan.nextBillingDate)}부터 ${TIER_NAME[plan.scheduledTier]}로 바뀌어요.`}</p>
          )}
          {plan?.granted && (
            <p className="text-xs font-bold text-emerald-700 mt-2">{`픽스폴리오가 제공한 멤버십이에요. ${formatFullDate(plan.nextBillingDate)}까지 결제 없이 이용해요. 한도 추가는 담당자에게 문의해 주세요.`}</p>
          )}
          {isOwner && (
            <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col md:flex-row gap-2">
              {onOpenTeam && (
                <button type="button" onClick={onOpenTeam}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold text-slate-600 border border-slate-200 hover:bg-slate-50">
                  {`팀원 · 좌석 관리 (팀원 ${(plan?.includedSeats || 0) + (plan?.extraSeats || 0)}석)`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {current && !NEW_SALE_TIERS.includes(current) && (
        <p className="text-[12.5px] font-bold text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
          {`지금 이용 중인 ${TIER_NAME[current]} 멤버십은 판매가 끝난 등급이에요. 그대로 이용하셔도 되고, 아래 새 등급으로 바꿀 수도 있어요.`}
        </p>
      )}
      <div className="grid md:grid-cols-3 gap-4">
        {card('brand_start', false)}
        {card('brand_business', true)}
        <div className="rounded-2xl border-2 border-slate-200 bg-white p-6 shadow-sm flex flex-col">
          <p className="text-lg font-black text-slate-900">엔터프라이즈</p>
          <p className="text-3xl font-black text-slate-900 mt-2">별도 문의</p>
          <ul className="mt-4 space-y-2 text-sm text-slate-600 flex-1">
            <li className="flex justify-between"><span>캠페인</span><strong className="text-slate-900">무제한</strong></li>
            <li className="flex justify-between"><span>사용 인원</span><strong className="text-slate-900">협의</strong></li>
            <li className="flex justify-between"><span>AI 리스트업</span><strong className="text-slate-900">협의</strong></li>
            <li className="flex items-start gap-2"><span className="text-green-500 font-bold">✓</span>브랜드의 모든 기능</li>
            <li className="flex items-start gap-2"><span className="text-green-500 font-bold">✓</span>해외 · 틱톡 · 경쟁 브랜드 맞춤 수집</li>
            <li className="flex items-start gap-2"><span className="text-green-500 font-bold">✓</span>맞춤 구성 · 전담 지원</li>
          </ul>
          <button
            type="button"
            onClick={() => setInquiryOpen(true)}
            className="mt-5 w-full py-3 rounded-xl font-bold text-center text-sm text-slate-700 border border-slate-300 hover:bg-slate-50"
          >
            도입 문의하기
          </button>
        </div>
      </div>
      <EnterpriseInquiryModal open={inquiryOpen} onClose={closeInquiry} />
    </div>
  );
};

export default BrandPlanSection;
