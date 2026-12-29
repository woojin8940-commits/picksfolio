import React, { useEffect, useState } from 'react';
import { AlertCircle, ChevronRight, ClipboardList, Loader2, PackageCheck, PackageOpen, RotateCcw, Truck, Wallet } from 'lucide-react';
import {
  affiliateStoreService, won, ORDER_STATUS_LABEL,
  type BrandCounts, type BrandOpsSummary, type OrderStatus, type StoreOrder,
} from '../../services/affiliateStoreService';
import type { BrandAffiliateTab } from './BrandAffiliateStore';

/**
 * 브랜드 대시보드 홈 — 어필리에이트 판매 현황(예전 AI 리스트업 입력창 자리).
 *
 * 매출 · 정산 숫자, 배송 단계별 주문 수, 지금 처리할 일, 최근 주문을 한 화면에 보여 준다.
 * 숫자를 누르면 어필리에이트 화면의 해당 탭으로 들어간다. 구매자 이름 · 연락처 · 주소는 여기서 보여 주지 않는다.
 */
interface Props {
  businessUsername: string;
  companyName: string;
  onGo: (tab: BrandAffiliateTab) => void;
}

const STATUS_TONE: Partial<Record<OrderStatus, string>> = {
  paid: 'bg-blue-50 text-blue-700',
  preparing: 'bg-amber-50 text-amber-700',
  shipped: 'bg-indigo-50 text-indigo-700',
  delivered: 'bg-emerald-50 text-emerald-700',
  confirmed: 'bg-slate-100 text-slate-700',
  return_requested: 'bg-rose-50 text-rose-700',
  cancelled: 'bg-slate-100 text-slate-500',
};

const shortDate = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? `${d.getMonth() + 1}.${d.getDate()}` : '';
};

const BrandAffiliateHome: React.FC<Props> = ({ businessUsername, companyName, onGo }) => {
  const [summary, setSummary] = useState<BrandOpsSummary | null>(null);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [counts, setCounts] = useState<Partial<BrandCounts> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([
      affiliateStoreService.brandOps(businessUsername, { view: 'orders', filter: 'all', sort: 'latest' }),
      affiliateStoreService.getBrandCounts(businessUsername),
    ]).then(([ops, c]) => {
      if (!alive) return;
      if (ops.error) setError(ops.error);
      else { setSummary(ops.summary || null); setOrders((ops.orders || []).slice(0, 6)); }
      if (!c.error) setCounts(c);
    }).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [businessUsername]);

  const oc = summary?.orderCounts;
  const st = summary?.settlement;
  const claimAction = summary?.claimCounts.action || 0;

  const pipeline: { label: string; value: number; icon: React.ElementType; tab: BrandAffiliateTab; hint: string }[] = [
    { label: '새 주문', value: oc?.new || 0, icon: ClipboardList, tab: 'orders', hint: '결제 완료 · 발송 준비 전' },
    { label: '배송 준비', value: oc?.preparing || 0, icon: PackageOpen, tab: 'orders', hint: '송장 입력 전' },
    { label: '배송 중', value: oc?.shipped || 0, icon: Truck, tab: 'orders', hint: '송장 입력됨' },
    { label: '배송 완료', value: oc?.delivered || 0, icon: PackageCheck, tab: 'orders', hint: '구매확정 포함' },
  ];

  const todos = [
    { show: (oc?.new || 0) > 0, text: `새 주문 ${oc?.new}건을 확인하고 발송을 준비해 주세요`, tab: 'orders' as const },
    { show: (oc?.preparing || 0) > 0, text: `배송 준비 중인 주문 ${oc?.preparing}건에 송장을 입력해 주세요`, tab: 'orders' as const },
    { show: claimAction > 0, text: `취소 · 반품 ${claimAction}건이 처리를 기다려요`, tab: 'claims' as const },
    { show: (counts?.shipPendingCount || 0) > 0, text: `선정한 인플루언서에게 협찬 상품 ${counts?.shipPendingCount}건을 보내 주세요`, tab: 'requests' as const },
    { show: (counts?.newRequestCount || 0) > 0, text: `새 판매 신청 ${counts?.newRequestCount}건이 들어왔어요`, tab: 'requests' as const },
  ].filter((t) => t.show);

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-lg md:text-xl font-semibold text-slate-900">안녕하세요, <span className="text-blue-600">{companyName}</span>님</p>
          <p className="mt-1 text-sm text-slate-500">어필리에이트 판매 · 배송 현황이에요.</p>
        </div>
        <button type="button" onClick={() => onGo('products')} className="inline-flex items-center gap-1 self-start text-sm font-medium text-blue-600 hover:underline md:self-auto">
          어필리에이트 관리 <ChevronRight className="h-4 w-4" />
        </button>
      </section>

      {loading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> 현황을 불러오는 중
        </div>
      ) : error ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <p className="text-sm text-slate-700">어필리에이트 상품을 올리면 매출과 배송 현황이 여기에 모여요.</p>
          <p className="mt-1 text-xs text-slate-500">{error}</p>
          <button type="button" onClick={() => onGo('products')} className="mt-4 inline-flex min-h-[40px] items-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">
            어필리에이트 시작하기
          </button>
        </div>
      ) : (
        <>
          {/* 매출 · 정산 */}
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl bg-slate-900 p-4 text-white">
              <span className="flex items-center gap-1.5 text-xs text-slate-300"><Wallet className="h-3.5 w-3.5" /> 총 판매 금액</span>
              <strong className="mt-1 block text-xl md:text-2xl font-bold tracking-tight">{won(st?.payment || 0)}</strong>
              <span className="text-xs text-slate-400">취소 · 환불 뺀 결제 금액</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">정산 받을 금액</span>
              <strong className="mt-1 block text-xl md:text-2xl font-bold tracking-tight text-slate-900">{won(st?.amount || 0)}</strong>
              <span className="text-xs text-slate-500">수수료 {won((st?.commission || 0) + (st?.platformFee || 0) + (st?.pgFee || 0))} 차감</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">정산 확정</span>
              <strong className="mt-1 block text-xl md:text-2xl font-bold tracking-tight text-slate-900">{won(st?.confirmedAmount || 0)}</strong>
              <span className="text-xs text-slate-500">구매확정된 주문</span>
            </div>
            <button type="button" onClick={() => onGo('orders')} className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-blue-300">
              <span className="text-xs text-slate-500">전체 주문</span>
              <strong className="mt-1 block text-xl md:text-2xl font-bold tracking-tight text-slate-900">{(oc?.all || 0).toLocaleString('ko-KR')}건</strong>
              <span className="text-xs text-slate-500">판매 중 상품 {(counts?.onSaleTotal || 0).toLocaleString('ko-KR')}개</span>
            </button>
          </section>

          {/* 배송 현황 */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">배송 현황</h2>
              <button type="button" onClick={() => onGo('orders')} className="inline-flex items-center gap-0.5 text-xs text-slate-500 hover:text-slate-800">
                주문 관리 <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-5">
              {pipeline.map((p) => (
                <button key={p.label} type="button" onClick={() => onGo(p.tab)} className="flex flex-col gap-1 rounded-lg bg-slate-50 p-3 text-left hover:bg-blue-50">
                  <span className="flex items-center gap-1.5 text-xs text-slate-500"><p.icon className="h-3.5 w-3.5" /> {p.label}</span>
                  <strong className="text-xl font-bold text-slate-900">{p.value.toLocaleString('ko-KR')}</strong>
                  <span className="text-[11px] text-slate-400">{p.hint}</span>
                </button>
              ))}
              <button type="button" onClick={() => onGo('claims')} className={`flex flex-col gap-1 rounded-lg p-3 text-left ${claimAction ? 'bg-rose-50 hover:bg-rose-100' : 'bg-slate-50 hover:bg-blue-50'}`}>
                <span className={`flex items-center gap-1.5 text-xs ${claimAction ? 'text-rose-700' : 'text-slate-500'}`}><RotateCcw className="h-3.5 w-3.5" /> 취소 · 반품</span>
                <strong className={`text-xl font-bold ${claimAction ? 'text-rose-700' : 'text-slate-900'}`}>{(summary?.claimCounts.all || 0).toLocaleString('ko-KR')}</strong>
                <span className={`text-[11px] ${claimAction ? 'text-rose-600' : 'text-slate-400'}`}>{claimAction ? `처리 필요 ${claimAction}건` : '처리할 건 없음'}</span>
              </button>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            {/* 할 일 */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-base font-semibold text-slate-900">지금 할 일</h2>
              {todos.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">지금 처리할 일이 없어요.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {todos.map((t) => (
                    <li key={t.text}>
                      <button type="button" onClick={() => onGo(t.tab)} className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left text-sm text-slate-800 hover:bg-slate-50">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                        <span className="flex-1">{t.text}</span>
                        <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 최근 주문 */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">최근 주문</h2>
                <button type="button" onClick={() => onGo('orders')} className="inline-flex items-center gap-0.5 text-xs text-slate-500 hover:text-slate-800">
                  전체 보기 <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              {orders.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">아직 들어온 주문이 없어요.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100">
                  {orders.map((o) => (
                    <li key={o.id} className="flex items-center gap-3 py-2.5 text-sm">
                      <span className="w-10 shrink-0 text-xs text-slate-400">{shortDate(o.paidAt || o.createdAt)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-900">{o.productName}{o.optionName ? <span className="font-normal text-slate-500"> · {o.optionName}</span> : null}</p>
                        <p className="truncate text-xs text-slate-500">{o.influencerUsername ? `@${o.influencerUsername}` : '직접 구매'} · {o.quantity}개</p>
                      </div>
                      <span className="shrink-0 font-semibold text-slate-900">{won(o.totalAmount)}</span>
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_TONE[o.status as OrderStatus] || 'bg-slate-100 text-slate-600'}`}>
                        {ORDER_STATUS_LABEL[o.status as OrderStatus] || o.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};

export default BrandAffiliateHome;
