import React, { useEffect, useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { OpsPage, Card, Stat, PrimaryButton } from './OpsShell';
import ChannelConnectBar from './ChannelConnectBar';
import { opsApi, won, agoLabel, SALES_LABEL, METHOD_LABEL, type OpsSales, type OpsChannelState } from '../../services/opsApi';

/** 통합 매출 — 연결된 채널의 매출 · 수수료 · 실수령액과 상품별 합계. 수집 로봇이 채운 값을 읽는다. */
const OpsSalesView: React.FC<{ username: string; onConnect: () => void; onOpenMenu: () => void }> = ({ username, onConnect, onOpenMenu }) => {
  const [days, setDays] = useState(7);
  const [sales, setSales] = useState<OpsSales | null>(null);
  const [channels, setChannels] = useState<OpsChannelState[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    Promise.all([opsApi.sales(username, days), opsApi.channels(username)])
      .then(([s, c]) => { if (alive) { setSales(s); setChannels(c.channels); } })
      .catch((e) => alive && setError(e instanceof Error ? e.message : '불러오지 못했어요.'))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [username, days]);

  const connected = channels.filter((c) => c.connected);
  const cafe24Conn = channels.find((c) => c.channel === 'cafe24' && c.connected);
  // 직접 연결한 채널 + 카페24 마켓플러스로 들어온 마켓 채널(직접 연결 전이어도 매출이 있으면 보여 준다).
  const ORDER = ['cafe24', 'musinsa', 'ably', 'zigzag', 'etc'];
  const keys = [...new Set([...connected.map((c) => c.channel as string), ...(sales?.channels || []).map((x) => x.channel as string)])]
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const rows = keys.map((k) => {
    const conn = connected.find((c) => c.channel === k);
    const s = sales?.channels.find((x) => x.channel === k);
    return {
      channel: k,
      label: conn?.label || SALES_LABEL[k] || k,
      methodText: conn ? METHOD_LABEL[conn.method] : '카페24 마켓플러스로 들어온 주문',
      viaCafe24: !conn,
      status: conn?.status || cafe24Conn?.status || 'active',
      lastCollectedAt: conn?.lastCollectedAt ?? cafe24Conn?.lastCollectedAt ?? null,
      gross: s?.gross ?? 0, fee: s?.fee ?? 0, refund: s?.refund ?? 0, net: s?.net ?? 0,
    };
  });
  const sum = (k: 'gross' | 'fee' | 'refund' | 'net') => rows.reduce((a, r) => a + r[k], 0);
  const productChannels = keys;
  const hasMarketViaCafe24 = rows.some((r) => r.viaCafe24);

  const dayToggle = (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {[7, 30].map((d) => (
        <button key={d} type="button" onClick={() => setDays(d)} className={`rounded-md px-3 py-1.5 text-xs font-medium ${days === d ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>최근 {d}일</button>
      ))}
    </div>
  );

  return (
    <OpsPage title="통합 매출" onOpenMenu={onOpenMenu} actions={dayToggle}>
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div>
      ) : error ? (
        <Card><p className="text-sm text-red-600">{error}</p></Card>
      ) : rows.length === 0 ? (
        <Card className="flex flex-col items-start gap-3">
          <h2 className="text-lg font-semibold text-slate-900">아직 연결된 판매 채널이 없어요</h2>
          <p className="text-sm text-slate-500">카페24 자사몰을 연결하면 매출을 자동으로 모아요. 카페24 마켓플러스로 무신사 · 에이블리 · 지그재그에 같이 팔고 있다면 그 매출도 채널별로 나눠 보여 드려요.</p>
          <PrimaryButton onClick={onConnect}>채널 연결하기 <ArrowRight className="h-4 w-4" /></PrimaryButton>
        </Card>
      ) : (
        <>
          <ChannelConnectBar username={username} onConnect={onConnect} what="매출" />
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label={`최근 ${days}일 총매출`} value={won(sum('gross'))} />
            <Stat label="수수료 · 환불" value={won(sum('fee') + sum('refund'))} note="채널마다 수수료가 달라요" />
            <Stat label="실제로 남는 돈 (실수령액)" value={won(sum('net'))} note={hasMarketViaCafe24 ? '마켓 수수료는 아직 빼지 않은 금액이에요' : '로그인 · 엑셀 없이 자동 수집'} tone="dark" />
          </div>

          <Card>
            <h2 className="mb-3 text-base font-semibold text-slate-900">채널별 매출</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                    <th scope="col" className="py-2.5 pr-3">채널</th>
                    <th scope="col" className="py-2.5 pr-3">연결 방식</th>
                    <th scope="col" className="py-2.5 pr-3 text-right">매출</th>
                    <th scope="col" className="py-2.5 pr-3 text-right">수수료</th>
                    <th scope="col" className="py-2.5 pr-3 text-right">환불</th>
                    <th scope="col" className="py-2.5 pr-3 text-right">실수령액</th>
                    <th scope="col" className="py-2.5">마지막 수집</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.channel} className="border-b border-slate-100">
                      <th scope="row" className="py-3 pr-3 text-left font-semibold text-slate-900">{r.label}</th>
                      <td className="py-3 pr-3 text-slate-600">{r.methodText}</td>
                      <td className="py-3 pr-3 text-right">{r.gross.toLocaleString('ko-KR')}</td>
                      <td className="py-3 pr-3 text-right">{r.fee.toLocaleString('ko-KR')}</td>
                      <td className="py-3 pr-3 text-right">{r.refund.toLocaleString('ko-KR')}</td>
                      <td className="py-3 pr-3 text-right font-semibold">{r.net.toLocaleString('ko-KR')}</td>
                      <td className="py-3 text-slate-500">{r.status === 'needs_reauth' ? <span className="text-amber-700">다시 연결 필요</span> : agoLabel(r.lastCollectedAt)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 font-bold">
                    <th scope="row" className="py-3 pr-3 text-left">합계</th>
                    <td className="py-3 pr-3" />
                    <td className="py-3 pr-3 text-right">{sum('gross').toLocaleString('ko-KR')}</td>
                    <td className="py-3 pr-3 text-right">{sum('fee').toLocaleString('ko-KR')}</td>
                    <td className="py-3 pr-3 text-right">{sum('refund').toLocaleString('ko-KR')}</td>
                    <td className="py-3 pr-3 text-right">{sum('net').toLocaleString('ko-KR')}</td>
                    <td className="py-3" />
                  </tr>
                </tfoot>
              </table>
            </div>
            {rows.every((r) => !r.lastCollectedAt) && (
              <p className="mt-3 text-xs text-slate-500">연결은 끝났어요. 첫 수집이 끝나면 숫자가 채워져요.</p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-base font-semibold text-slate-900">상품별로 합쳐 보기 (장)</h2>
            {sales && sales.products.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                      <th scope="col" className="py-2.5 pr-3">상품</th>
                      {productChannels.map((c) => <th key={c} scope="col" className="py-2.5 pr-3 text-right">{SALES_LABEL[c] || c}</th>)}
                      <th scope="col" className="py-2.5 text-right">합계</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sales.products.map((p) => (
                      <tr key={p.name} className="border-b border-slate-100">
                        <th scope="row" className="py-3 pr-3 text-left font-medium text-slate-900">{p.name}</th>
                        {productChannels.map((c) => <td key={c} className="py-3 pr-3 text-right">{(p.perChannel[c] || 0).toLocaleString('ko-KR')}</td>)}
                        <td className="py-3 text-right font-bold">{p.total.toLocaleString('ko-KR')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-slate-500">수집된 판매 기록이 아직 없어요.</p>
            )}
          </Card>
        </>
      )}
    </OpsPage>
  );
};

export default OpsSalesView;
