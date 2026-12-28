import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { OpsPage, Card, Stat, PrimaryButton, GhostButton, JobStrip } from './OpsShell';
import { useOpsQueue } from './useOpsData';
import { opsApi, won, JOB_LABEL, CHANNEL_LABEL, agoLabel, type OpsSales, type OpsTask, type OpsJob, type OpsChannelState, type OpsInquiry } from '../../services/opsApi';

export type OpsView = 'ops-sales' | 'ops-studio' | 'ops-cs' | 'ops-memory' | 'ops-connect' | 'ai-listup';

const TASK_KIND: Record<OpsTask['kind'], { label: string; cta: string; to: OpsView }> = {
  product: { label: '상품', cta: '확인 완료', to: 'ops-studio' },
  cs: { label: 'CS', cta: '확인 완료', to: 'ops-cs' },
  studio_model: { label: '모델', cta: '', to: 'ops-studio' },
  studio_images: { label: '콘텐츠', cta: '승인하고 릴스 만들기', to: 'ops-studio' },
  studio_video: { label: '콘텐츠', cta: '확인 완료', to: 'ops-studio' },
};

/**
 * 운영실 홈 — 아침 브리핑(매출 + AI 요약) · 답할 문의 · 승인함 · 대표 직접 확인 · 처리 기록.
 * 모두 실제 데이터다.
 */
const OpsHome: React.FC<{ username: string; companyName: string; onGo: (v: OpsView) => void; onOpenMenu: () => void }> = ({
  username, companyName, onGo, onOpenMenu,
}) => {
  const queue = useOpsQueue(username);
  const [sales, setSales] = useState<OpsSales | null>(null);
  const [channels, setChannels] = useState<OpsChannelState[]>([]);
  const [briefing, setBriefing] = useState<OpsJob | null>(null);
  const [done, setDone] = useState<OpsTask[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [cmdMsg, setCmdMsg] = useState('');
  const [inquiries, setInquiries] = useState<OpsInquiry[]>([]);

  useEffect(() => {
    let alive = true;
    opsApi.sales(username, 7).then((s) => alive && setSales(s)).catch(() => alive && setSales(null));
    opsApi.channels(username).then((c) => alive && setChannels(c.channels)).catch(() => undefined);
    opsApi.tasks(username, 'done').then((t) => alive && setDone(t.tasks)).catch(() => undefined);
    opsApi.cs(username).then((r) => alive && setInquiries(r.inquiries)).catch(() => undefined);
    opsApi.briefing(username).then(async (b) => {
      if (!alive) return;
      if (b.briefing) { setBriefing(b.briefing); return; }
      // 오늘 브리핑이 없으면 만들어 둔다(매출 · 승인 대기가 있을 때만 AI 가 쓴다).
      const started = await opsApi.startBriefing(username).catch(() => null);
      if (started && alive) setBriefing({ id: started.jobId, kind: 'briefing', status: 'queued', error: '', result: {}, createdAt: null });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [username]);

  // 브리핑이 도는 중이면 다시 읽는다.
  useEffect(() => {
    if (!briefing || (briefing.status !== 'queued' && briefing.status !== 'running')) return;
    const t = window.setTimeout(() => {
      opsApi.job(username, briefing.id).then((r) => setBriefing(r.job)).catch(() => undefined);
    }, 4000);
    return () => window.clearTimeout(t);
  }, [briefing, username]);

  const gross = sales?.channels.reduce((a, c) => a + c.gross, 0) ?? 0;
  const net = sales?.channels.reduce((a, c) => a + c.net, 0) ?? 0;
  const top = sales?.products[0];
  const hasSales = !!sales && sales.channels.length > 0;
  const summary = String(briefing?.result?.summary || '');
  const todos = Array.isArray(briefing?.result?.todos) ? (briefing!.result.todos as string[]) : [];

  const ownerChecks = [
    ...inquiries.filter((i) => i.needsOwner).map((i) => ({
      key: `cs-${i.id}`, text: `${CHANNEL_LABEL[i.channel]} ${i.type || ''} 문의: ${(i.title || i.body).slice(0, 40)}`, to: 'ops-cs' as OpsView,
    })),
    ...channels.filter((c) => c.status === 'needs_reauth' || c.status === 'error').map((c) => ({
      key: `ch-${c.channel}`, text: `${CHANNEL_LABEL[c.channel]} 연결을 다시 확인해 주세요`, to: 'ops-connect' as OpsView,
    })),
  ];

  const decide = async (task: OpsTask) => {
    setBusy(task.id);
    try {
      await opsApi.decide(username, task.id, 'approve');
      setDone((d) => [{ ...task, status: 'approved', decidedAt: new Date().toISOString() }, ...d]);
      await queue.refresh();
    } catch (e) {
      setCmdMsg(e instanceof Error ? e.message : '처리하지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <OpsPage title={`좋은 아침이에요, ${companyName || '대표'}님`} onOpenMenu={onOpenMenu}>
      <JobStrip jobs={queue.jobs} failed={queue.failed} labels={JOB_LABEL} onDismiss={queue.dismissFailed} />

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
            {channels.some((c) => c.connected) ? (
              <div>
                <p className="text-sm font-semibold text-slate-900">최근 7일 동안 들어온 주문이 없어요</p>
                <p className="mt-1 text-sm text-slate-500">
                  {channels.filter((c) => c.connected).map((c) => c.label).join(' · ')} 연결됨. 주문이 들어오면 3시간 안에 여기 모여요.
                </p>
              </div>
            ) : (
              <div>
                <p className="text-sm font-semibold text-slate-900">판매 채널을 연결하면 매일 아침 매출이 여기 떠요</p>
                <p className="mt-1 text-sm text-slate-500">카페24 · 무신사 · 에이블리 · 지그재그를 한 번만 연결하면, 그다음부터 매출과 고객 문의를 자동으로 모아요.</p>
              </div>
            )}
            <PrimaryButton onClick={() => onGo('ops-connect')}>{channels.some((c) => c.connected) ? '채널 더 연결하기' : '채널 연결하기'} <ArrowRight className="h-4 w-4" /></PrimaryButton>
          </div>
        )}
        {(briefing?.status === 'queued' || briefing?.status === 'running') && (
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> AI가 오늘 할 일을 정리하는 중</p>
        )}
        {summary && (
          <div className="mt-4 space-y-2 rounded-xl border border-slate-100 p-4">
            <p className="text-sm leading-relaxed text-slate-800">{summary}</p>
            {todos.length > 0 && (
              <ul className="space-y-1 text-sm text-slate-700">
                {todos.map((t) => <li key={t} className="flex gap-2"><span className="text-blue-600">•</span>{t}</li>)}
              </ul>
            )}
          </div>
        )}
      </Card>

      {inquiries.length > 0 && (
        <button onClick={() => onGo('ops-cs')} className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-left hover:border-slate-300">
          <span>
            <span className="block text-base font-semibold text-slate-900">답할 고객 문의 {inquiries.length}건</span>
            <span className="mt-0.5 block text-sm text-slate-500">
              {(['cafe24', 'musinsa', 'ably', 'zigzag'] as const).map((c) => [c, inquiries.filter((i) => i.channel === c).length] as const)
                .filter(([, n]) => n).map(([c, n]) => `${CHANNEL_LABEL[c]} ${n}`).join(' · ')} · AI 답변 초안이 붙어 있어요
            </span>
          </span>
          <span className="text-sm font-semibold text-blue-700">CS 모아보기</span>
        </button>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">승인 대기 <span className="text-blue-600">{queue.tasks.length}</span></h2>
          {!queue.loaded && <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div>}
          {queue.loaded && !queue.tasks.length && (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-5 py-6 text-sm text-slate-500">
              확인할 일이 없어요. 콘텐츠 스튜디오에서 모델 사진을 만들면 여기에 올라와요.
            </div>
          )}
          {queue.tasks.map((t) => {
            const k = TASK_KIND[t.kind];
            return (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500">{k.label} · {agoLabel(t.createdAt)}</p>
                  <p className="mt-0.5 text-base font-semibold text-slate-900">{t.title}</p>
                  <p className="mt-0.5 text-sm text-slate-500">{t.meta}</p>
                </div>
                <div className="flex gap-2">
                  {/* 모델 후보는 두 장 중 하나를 골라야 해서 스튜디오에서만 정한다. */}
                  {k.cta ? (
                    <>
                      <GhostButton onClick={() => onGo(k.to)}>자세히 보기</GhostButton>
                      <PrimaryButton disabled={busy === t.id} onClick={() => decide(t)}>
                        {busy === t.id && <Loader2 className="h-4 w-4 animate-spin" />}{k.cta}
                      </PrimaryButton>
                    </>
                  ) : (
                    <PrimaryButton onClick={() => onGo(k.to)}>스튜디오에서 고르기</PrimaryButton>
                  )}
                </div>
              </div>
            );
          })}
          {queue.error && <p className="text-sm text-red-600">{queue.error}</p>}
        </div>

        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">대표님이 직접 확인</h2>
          <div className="rounded-2xl bg-amber-50 p-5">
            <p className="text-sm font-semibold text-amber-900">가격 · 환불 · 보상은 대표님만 확정해요</p>
            {ownerChecks.length ? (
              <ul className="mt-2 space-y-1.5">
                {ownerChecks.slice(0, 6).map((c) => (
                  <li key={c.key}>
                    <button onClick={() => onGo(c.to)} className="text-left text-sm leading-relaxed text-amber-900 underline-offset-2 hover:underline">{c.text}</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm leading-relaxed text-amber-900/80">지금은 확인할 일이 없어요.</p>
            )}
          </div>
          <h2 className="pt-2 text-lg font-semibold text-slate-900">처리한 일</h2>
          <div className="rounded-2xl border border-slate-200 bg-white px-5">
            {done.length === 0 && <p className="py-3 text-sm text-slate-500">아직 처리한 일이 없어요.</p>}
            {done.slice(0, 6).map((t, i, arr) => (
              <div key={t.id} className={`flex justify-between gap-2 py-3 text-sm ${i < arr.length - 1 ? 'border-b border-slate-100' : ''}`}>
                <span className="flex min-w-0 items-center gap-1.5 text-slate-800">
                  {t.status === 'approved' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                  <span className="truncate">{t.title}</span>
                </span>
                <span className="shrink-0 text-slate-500">{t.status === 'approved' ? '승인' : '반려'} · {agoLabel(t.decidedAt)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {cmdMsg && <p className="px-1 text-sm text-red-600">{cmdMsg}</p>}
    </OpsPage>
  );
};

export default OpsHome;
