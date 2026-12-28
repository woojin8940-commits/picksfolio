import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { OpsPage, Card, Stat, PrimaryButton, GhostButton, SampleBadge } from './OpsShell';
import { opsApi, won, type OpsSales } from '../../services/opsApi';

export type OpsView = 'ops-sales' | 'ops-product' | 'ops-studio' | 'ops-cs' | 'ops-memory' | 'ops-connect' | 'ai-listup';

/**
 * 운영실 홈 — 아침 브리핑 · 승인함(묶음 승인) · 대표 직접 확인 · 자동 처리 보고 · 채팅 지시.
 *
 * 브리핑의 매출은 통합 매출 API 에서 읽는다(연결 전이면 연결을 안내한다). 승인함 · 직접 확인 ·
 * 자동 처리는 아직 각 기능이 연결되지 않아 예시로 보여 준다.
 */
const OpsHome: React.FC<{ username: string; companyName: string; onGo: (v: OpsView) => void; onOpenMenu: () => void }> = ({
  username, companyName, onGo, onOpenMenu,
}) => {
  const [sales, setSales] = useState<OpsSales | null>(null);
  const [done, setDone] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    opsApi.sales(username, 7).then((s) => alive && setSales(s)).catch(() => alive && setSales(null));
    return () => { alive = false; };
  }, [username]);

  const gross = sales?.channels.reduce((a, c) => a + c.gross, 0) ?? 0;
  const net = sales?.channels.reduce((a, c) => a + c.net, 0) ?? 0;
  const top = sales?.products[0];
  const hasSales = !!sales && sales.channels.length > 0;

  const approvals = [
    { id: 'pkg', kind: '상품 등록 + 콘텐츠', title: '신상 5개 패키지가 준비됐어요', meta: '상세페이지 5 · 모델컷 15 · 릴스 5 · 캡션 5', cta: '전체 승인', to: 'ops-studio' as OpsView },
    { id: 'cs', kind: 'CS', title: '답변 초안 12건', meta: '배송 7 · 사이즈 3 · 교환 2', cta: '일괄 승인', to: 'ops-cs' as OpsView },
    { id: 'inf', kind: '마케팅', title: '니트 공구에 맞는 인플루언서 10명', meta: '최근 릴스 반응 기준으로 골랐어요', cta: '후보 확정', to: 'ai-listup' as OpsView },
  ];
  const pending = approvals.filter((a) => !done[a.id]).length;

  return (
    <OpsPage title={`좋은 아침이에요, ${companyName || '대표'}님`} onOpenMenu={onOpenMenu}>
      <Card>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">아침 브리핑</h2>
          <span className="text-xs text-slate-500">최근 7일 · 연결된 채널 기준</span>
        </div>
        {hasSales ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="최근 7일 매출 (전 채널)" value={won(gross)} />
            <Stat label="실제로 남는 돈 (수수료·환불 뺀 금액)" value={won(net)} />
            <Stat label="가장 많이 팔린 상품" value={top?.name || '-'} note={top ? `${top.total.toLocaleString('ko-KR')}장` : undefined} />
          </div>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-xl bg-slate-50 p-5 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-900">판매 채널을 연결하면 매일 아침 매출이 여기 떠요</p>
              <p className="mt-1 text-sm text-slate-500">무신사 · 에이블리 · 지그재그를 한 번만 연결하면, 그다음부터는 로그인 없이 자동으로 모아요.</p>
            </div>
            <PrimaryButton onClick={() => onGo('ops-connect')}>채널 연결하기 <ArrowRight className="h-4 w-4" /></PrimaryButton>
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-900">승인 대기 <span className="text-blue-600">{pending}</span></h2>
            <SampleBadge />
          </div>
          {approvals.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500">{a.kind}</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900">{a.title}</p>
                <p className="mt-0.5 text-sm text-slate-500">{a.meta}</p>
              </div>
              {done[a.id] ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-blue-50 px-3.5 py-2.5 text-sm font-semibold text-blue-700"><CheckCircle2 className="h-4 w-4" /> 승인 완료</span>
              ) : (
                <div className="flex gap-2">
                  <GhostButton onClick={() => onGo(a.to)}>자세히 보기</GhostButton>
                  <PrimaryButton onClick={() => setDone((d) => ({ ...d, [a.id]: true }))}>{a.cta}</PrimaryButton>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">대표님이 직접 확인</h2>
          <div className="rounded-2xl bg-amber-50 p-5">
            <p className="text-sm font-semibold text-amber-900">가격 · 정산 · 환불은 대표님만 확정해요</p>
            <p className="mt-1 text-sm leading-relaxed text-amber-900/80">AI가 이런 일을 발견하면 여기에 모아서 알려 드려요. 지금은 확인할 일이 없어요.</p>
            <GhostButton className="mt-3 border-amber-300" onClick={() => onGo('ops-sales')}>통합 매출 보기</GhostButton>
          </div>
          <h2 className="pt-2 text-lg font-semibold text-slate-900">자동으로 처리했어요</h2>
          <div className="rounded-2xl border border-slate-200 bg-white px-5">
            {[
              ['리뷰 감사 답글', '예시 8건'],
              ['배송 문의 자동 답변', '예시 4건'],
              ['매출 수집', sales?.connections.length ? `${sales.connections.length}개 채널` : '연결 전'],
            ].map(([k, v], i, arr) => (
              <div key={k} className={`flex justify-between gap-2 py-3 text-sm ${i < arr.length - 1 ? 'border-b border-slate-100' : ''}`}>
                <span className="text-slate-800">{k}</span>
                <span className="text-slate-500">{v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <form onSubmit={(e) => e.preventDefault()} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white py-2.5 pl-5 pr-2.5">
        <label htmlFor="ops-cmd" className="whitespace-nowrap text-sm font-semibold text-slate-900">채팅으로 지시</label>
        <input id="ops-cmd" disabled placeholder="예: 어제 들어온 신상 5개 등록해줘 (곧 열려요)" className="min-w-0 flex-1 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400" />
        <button type="submit" disabled aria-label="지시 보내기" className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white disabled:bg-slate-300"><ArrowRight className="h-4 w-4" /></button>
      </form>
    </OpsPage>
  );
};

export default OpsHome;
