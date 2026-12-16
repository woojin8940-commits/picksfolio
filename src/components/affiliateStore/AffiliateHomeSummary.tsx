import React, { useEffect, useState } from 'react';
import { ChevronRight, Handshake, Store } from 'lucide-react';
import { affiliateStoreService, won, type MyAffiliateItem } from '../../services/affiliateStoreService';
import { dDay } from './AffiliateStepBoard';

/**
 * 인플루언서 대시보드 홈의 어필리에이트 요약(예전 캠페인 지원 · 협업 캠페인 자리).
 *
 * 진행 중인 어필리에이트 수 · 판매액 · 수수료와, 지금 해야 할 일(선정돼 배송정보 입력 대기 ·
 * 업로드 마감이 다가오는 협업)을 보여 준다. 크리에이터 승인 전이거나 불러오지 못하면 숫자 없이
 * 둘러보기 버튼만 남는다.
 */
interface Props {
  onBrowse?: () => void;
  onMyAffiliate?: () => void;
}

const AffiliateHomeSummary: React.FC<Props> = ({ onBrowse, onMyAffiliate }) => {
  const [items, setItems] = useState<MyAffiliateItem[] | null>(null);
  const [totals, setTotals] = useState({ sales: 0, commission: 0, orders: 0 });
  const [awaitingShipping, setAwaitingShipping] = useState(0);

  useEffect(() => {
    let alive = true;
    void affiliateStoreService.myAffiliate().then(res => {
      if (!alive || res.error) return;
      setItems(res.items || []);
      setTotals({ sales: res.totals?.sales || 0, commission: res.totals?.commission || 0, orders: res.totals?.orders || 0 });
    });
    void affiliateStoreService.myRequestStatuses().then(res => {
      if (alive && !res.error) setAwaitingShipping(res.awaitingShippingCount || 0);
    });
    return () => { alive = false; };
  }, []);

  // 할 일이 남은 협업: 배송 단계 · 콘텐츠 업로드(링크 · 파트너십 코드) 단계.
  const todo = (items || [])
    .filter(i => !i.hiddenAt && (
      i.shippingStatus === 'awaiting_info' || i.shippingStatus === 'info_submitted'
      || (i.shippingStatus === 'shipped' && !(i.contentUrl && i.partnershipCode))
    ))
    .slice(0, 3);

  return (
    <section className="space-y-3">
      {onBrowse && (
        <button
          onClick={onBrowse}
          className="group w-full flex items-center gap-3 rounded-xl border border-blue-200 bg-white px-4 py-3.5 md:py-4 text-left transition hover:border-blue-400"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white"><Store className="h-[18px] w-[18px]" strokeWidth={2} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm md:text-[15px] font-semibold text-slate-900">어필리에이트 상품 둘러보기</span>
            <span className="block text-xs text-slate-500 truncate">브랜드가 올린 상품을 고르고 판매 신청해 보세요.</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-blue-600" />
        </button>
      )}

      {awaitingShipping > 0 && onMyAffiliate && (
        <button
          onClick={onMyAffiliate}
          className="w-full flex items-center justify-between gap-3 rounded-xl bg-blue-600 text-white px-4 py-3.5 text-left hover:bg-blue-700"
        >
          <span className="text-sm font-semibold">브랜드에 선정된 어필리에이트가 {awaitingShipping}건 있어요! 배송정보를 입력해 협업을 시작하세요.</span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
      )}

      {items && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 md:p-5">
          <div className="flex items-center justify-between mb-3">
            <h4 className="flex items-center gap-2 text-base md:text-lg font-semibold text-slate-900"><Handshake className="h-5 w-5 text-slate-500" strokeWidth={1.8} /> MY 어필리에이트</h4>
            {onMyAffiliate && (
              <button onClick={onMyAffiliate} className="text-xs font-medium text-slate-500 hover:text-slate-900 flex items-center gap-0.5">
                전체 보기 <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              ['진행 중', `${items.length}건`],
              ['판매액', won(totals.sales)],
              ['수수료', won(totals.commission)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-500">{label}</p>
                <p className={`text-sm md:text-lg font-bold ${label === '수수료' ? 'text-blue-600' : 'text-slate-900'}`}>{value}</p>
              </div>
            ))}
          </div>
          {todo.length > 0 ? (
            <div className="mt-3 divide-y divide-slate-50">
              {todo.map(i => {
                const s = i.shippingStatus === 'awaiting_info' ? '배송정보 입력'
                  : i.shippingStatus === 'info_submitted' ? '발송 대기'
                  : i.contentUrl ? '파트너십 코드 입력'
                  : `콘텐츠 업로드${dDay(i.uploadDeadline)}`;
                return (
                  <button key={i.id} onClick={onMyAffiliate} className="w-full flex items-center gap-3 py-2.5 text-left">
                    {i.productImage && <img src={i.productImage} alt="" className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-slate-400 truncate">{i.brandName}</p>
                      <p className="text-[13px] font-medium text-slate-900 truncate">{i.productName}</p>
                    </div>
                    <span className="shrink-0 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-600">{s}</span>
                  </button>
                );
              })}
              <p className="pt-2 text-[12.5px] text-slate-400">상품을 받은 뒤 10일 안에 콘텐츠를 올리고 링크와 파트너십 코드를 입력해 주세요.</p>
            </div>
          ) : items.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">아직 진행 중인 어필리에이트가 없어요. 상품을 둘러보고 판매 신청해 보세요.</p>
          ) : null}
        </div>
      )}
    </section>
  );
};

export default AffiliateHomeSummary;
