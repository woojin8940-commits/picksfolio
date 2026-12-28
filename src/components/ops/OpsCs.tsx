import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, RefreshCw, Send } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton, JobStrip } from './OpsShell';
import { useOpsQueue } from './useOpsData';
import ChannelConnectBar from './ChannelConnectBar';
import { opsApi, JOB_LABEL, agoLabel, CHANNEL_LABEL, type OpsCsChannel, type OpsInquiry } from '../../services/opsApi';

/**
 * CS 모아보기 — 채널마다 흩어진 고객 문의를 한 목록에 모으고, AI 가 답변 초안을 붙여 둔다.
 *   카페24: 게시판(상품 Q&A · 1:1 문의)에서 3시간마다 자동으로 모은다(게시판 권한을 켠 경우).
 *   무신사 · 에이블리 · 지그재그: 아직 자동으로 못 가져온다. 관리자 화면에서 복사해 붙여 넣으면 같이 모인다.
 * 답변은 대표가 확인하고 버튼을 눌렀을 때만 올라간다.
 *   카페24: "카페24에 답변 등록" → 원글에 답글로 남는다(비밀글이면 답글도 비밀글).
 *   무신사 · 에이블리 · 지그재그: 아직 바로 올릴 수 없어 복사해서 붙여 넣고 "답변 완료"를 누른다.
 */
type Filter = 'all' | 'owner' | OpsCsChannel;
const PASTE_CHANNELS: OpsCsChannel[] = ['musinsa', 'ably', 'zigzag'];
const CHANNEL_TONE: Record<OpsCsChannel, string> = {
  cafe24: 'bg-sky-50 text-sky-800',
  musinsa: 'bg-slate-900 text-white',
  ably: 'bg-rose-50 text-rose-800',
  zigzag: 'bg-fuchsia-50 text-fuchsia-800',
};

const OpsCs: React.FC<{ username: string; onOpenMenu: () => void; onGoConnect: () => void }> = ({ username, onOpenMenu, onGoConnect }) => {
  const queue = useOpsQueue(username);
  const [items, setItems] = useState<OpsInquiry[]>([]);
  const [cafe24, setCafe24] = useState<{ connected: boolean; csOn: boolean; replyOn?: boolean; mallId: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await opsApi.cs(username);
      setItems(r.inquiries);
      setCafe24(r.cafe24);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : '불러오지 못했어요.');
    } finally {
      setLoaded(true);
    }
  }, [username]);
  useEffect(() => { void load(); }, [load]);
  // AI 가 초안을 쓰는 동안에는 목록을 다시 읽는다.
  const csRunning = queue.jobs.filter((j) => j.kind === 'cs' || j.kind === 'cafe24_cs').length;
  useEffect(() => {
    if (!csRunning) { void load(); return; }
    const t = window.setInterval(() => void load(), 6000);
    return () => window.clearInterval(t);
  }, [csRunning, load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length, owner: items.filter((i) => i.needsOwner).length };
    for (const i of items) c[i.channel] = (c[i.channel] || 0) + 1;
    return c;
  }, [items]);
  const shown = items.filter((i) => filter === 'all' || (filter === 'owner' ? i.needsOwner : i.channel === filter));

  const turnOnCafe24 = async () => {
    if (!cafe24?.mallId) { onGoConnect(); return; }
    try {
      const r = await opsApi.cafe24Connect(username, cafe24.mallId);
      window.location.assign(r.url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '시작하지 못했어요.');
    }
  };
  const refreshCafe24 = async () => {
    try { const r = await opsApi.csAction(username, 'refresh'); queue.watch(r.jobIds || []); }
    catch (e) { setErr(e instanceof Error ? e.message : '가져오지 못했어요.'); }
  };

  const tabs: [Filter, string][] = [
    ['all', '전체'], ['owner', '대표 확인'], ['cafe24', '카페24'], ['musinsa', '무신사'], ['ably', '에이블리'], ['zigzag', '지그재그'],
  ];

  return (
    <OpsPage title="CS 모아보기" onOpenMenu={onOpenMenu} sub="모든 채널의 고객 문의를 한곳에 모으고, AI가 답변 초안을 붙여 둬요.">
      <JobStrip jobs={queue.jobs} failed={queue.failed} labels={JOB_LABEL} onDismiss={queue.dismissFailed} />
      <ChannelConnectBar username={username} onConnect={onGoConnect} what="고객 문의" />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">카페24 자사몰</h2>
            <span className="text-xs text-slate-500">{cafe24?.csOn ? '자동으로 모으는 중 · 3시간마다' : '자동 모으기 꺼짐'}</span>
          </div>
          {!cafe24 ? (
            <p className="text-sm text-slate-500">확인하는 중</p>
          ) : !cafe24.connected ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">카페24를 연결하면 상품 Q&A · 1:1 문의를 자동으로 모아요.</p>
              <PrimaryButton onClick={onGoConnect}>카페24 연결하기</PrimaryButton>
            </div>
          ) : !cafe24.csOn ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">매출은 연결됐고, 고객 문의는 아직 권한이 없어요. 카페24 쪽 준비가 끝났다면 다시 연결하면 같이 모여요.</p>
              <GhostButton onClick={turnOnCafe24}>카페24 다시 연결하기</GhostButton>
            </div>
          ) : !cafe24.replyOn ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">문의는 모으고 있지만, 답변을 카페24에 바로 남기려면 한 번 더 연결해야 해요.</p>
              <GhostButton onClick={turnOnCafe24}>카페24 다시 연결하기</GhostButton>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">문의를 자동으로 모으고, 쓴 답변은 카페24 원글에 바로 남겨요.</p>
              <GhostButton onClick={refreshCafe24}><RefreshCw className="h-4 w-4" /> 지금 새로 가져오기</GhostButton>
            </div>
          )}
        </Card>
        <PasteBox username={username} onAdded={(ids) => { queue.watch(ids); void load(); }} />
      </div>

      {err && <p className="text-sm text-red-600">{err}</p>}

      <Card className="!p-0">
        <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-100 px-3 pt-3">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={`min-h-[40px] shrink-0 border-b-2 px-3 text-sm ${filter === k ? 'border-slate-900 font-semibold text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
              {label}{counts[k] ? <span className={`ml-1.5 ${k === 'owner' ? 'text-amber-700' : 'text-slate-400'}`}>{counts[k]}</span> : null}
            </button>
          ))}
        </div>
        {!loaded ? (
          <div className="flex items-center gap-2 p-5 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div>
        ) : shown.length === 0 ? (
          <p className="p-5 text-sm text-slate-500">{filter === 'all' ? '답할 문의가 없어요.' : '이 채널에 답할 문의가 없어요.'}</p>
        ) : (
          shown.map((i) => <InquiryRow key={i.id} item={i} username={username} canPost={i.channel === 'cafe24' && !!cafe24?.replyOn} onChanged={load} onWatch={queue.watch} />)
        )}
      </Card>
    </OpsPage>
  );
};

const PasteBox: React.FC<{ username: string; onAdded: (jobIds: number[]) => void }> = ({ username, onAdded }) => {
  const [channel, setChannel] = useState<OpsCsChannel>('musinsa');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setMsg('');
    try {
      const r = await opsApi.startJob(username, { kind: 'cs', channel, text });
      setText('');
      setMsg('목록에 넣었어요. AI가 답변을 쓰고 있어요.');
      onAdded(r.jobIds);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '넣지 못했어요.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">무신사 · 에이블리 · 지그재그</h2>
          <span className="text-xs text-slate-500">붙여 넣기</span>
        </div>
        <p className="text-sm text-slate-600">아직 자동으로 못 가져와요. 관리자 화면의 문의를 복사해 넣으면 같은 목록에 모여요.</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="채널">
          {PASTE_CHANNELS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={channel === c} onClick={() => setChannel(c)}
              className={`min-h-[36px] rounded-full px-3 text-sm ${channel === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
              {CHANNEL_LABEL[c]}
            </button>
          ))}
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={8000} aria-label="고객 문의"
          placeholder={'문의가 여러 개면 빈 줄로 나눠 주세요.\n주문자 이름 · 연락처 · 주소는 빼고 넣어 주세요.'}
          className="w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm leading-relaxed outline-none placeholder:text-slate-400 focus:border-blue-500" />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">{msg}</span>
          <PrimaryButton type="submit" disabled={sending || text.trim().length < 5}>
            {sending && <Loader2 className="h-4 w-4 animate-spin" />}목록에 넣기
          </PrimaryButton>
        </div>
      </form>
    </Card>
  );
};

const InquiryRow: React.FC<{
  item: OpsInquiry; username: string; canPost: boolean; onChanged: () => void; onWatch: (ids: number[]) => void;
}> = ({ item, username, canPost, onChanged, onWatch }) => {
  const [busy, setBusy] = useState<'' | 'done' | 'redraft' | 'send'>('');
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState(item.draft);
  const [edited, setEdited] = useState(false);
  const [msg, setMsg] = useState('');
  // AI 가 다시 쓴 초안이 오면, 대표가 손대지 않은 경우에만 바꿔 넣는다.
  useEffect(() => { if (!edited) setText(item.draft); }, [item.draft, edited]);

  const act = async (action: 'done' | 'redraft') => {
    setBusy(action);
    setMsg('');
    try {
      const r = await opsApi.csAction(username, action, item.id);
      if (action === 'redraft') setEdited(false);
      if (r.jobIds?.length) onWatch(r.jobIds);
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '처리하지 못했어요.');
    } finally {
      setBusy('');
    }
  };
  const send = async () => {
    setBusy('send');
    setMsg('');
    try {
      await opsApi.csSend(username, item.id, text);
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '등록하지 못했어요.');
      onChanged();
    } finally {
      setBusy('');
    }
  };
  const question = [item.title, item.body].filter(Boolean).join('\n');
  const sentAlready = !!item.answeredAt;

  return (
    <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 first:border-t-0 md:flex-row">
      <div className="flex shrink-0 flex-wrap gap-1.5 md:w-40 md:flex-col md:items-start">
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${CHANNEL_TONE[item.channel]}`}>{CHANNEL_LABEL[item.channel]}</span>
        {item.type && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">{item.type}</span>}
        {item.needsOwner && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">대표 확인</span>}
        <span className="text-xs text-slate-400">{agoLabel(item.askedAt)}</span>
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        {item.productName && <p className="text-xs text-slate-500">{item.productName}</p>}
        <p className="whitespace-pre-line text-sm font-medium text-slate-900">{question}</p>
        {item.status === 'done' && item.answer ? (
          <p className="whitespace-pre-line rounded-xl bg-emerald-50 px-4 py-3 text-sm leading-relaxed text-emerald-900">{item.answer}</p>
        ) : item.draft || edited ? (
          <label className="block">
            <span className="sr-only">답변</span>
            <textarea
              value={text}
              onChange={(e) => { setText(e.target.value); setEdited(true); }}
              rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
              maxLength={4000}
              disabled={sentAlready}
              className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-800 focus:border-slate-400 focus:bg-white focus:outline-none"
            />
          </label>
        ) : (
          <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 답변을 쓰는 중</p>
        )}
        {sentAlready && item.status !== 'done' && (
          <p className="text-xs text-amber-700">카페24에 보냈지만 결과를 받지 못했어요. 카페24 관리자에서 답변이 올라갔는지 확인하고 "답변 완료"를 눌러 주세요.</p>
        )}
        {msg && <p className="text-xs text-red-600">{msg}</p>}
      </div>
      {item.status !== 'done' && (
        <div className="flex shrink-0 gap-2 md:flex-col">
          {canPost && !sentAlready ? (
            <PrimaryButton disabled={!!busy || !text.trim()} onClick={send} className="!min-h-[36px] !px-3">
              {busy === 'send' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}카페24에 답변 등록
            </PrimaryButton>
          ) : (
            <GhostButton disabled={!text.trim()} onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)); }} className="!min-h-[36px] !px-3">
              <Copy className="h-3.5 w-3.5" />{copied ? '복사함' : '답변 복사'}
            </GhostButton>
          )}
          {!sentAlready && (
            <GhostButton disabled={!!busy} onClick={() => act('redraft')} className="!min-h-[36px] !px-3">
              {busy === 'redraft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}다시 쓰기
            </GhostButton>
          )}
          {(!canPost || sentAlready) && (
            <PrimaryButton disabled={!!busy} onClick={() => act('done')} className="!min-h-[36px] !px-3">
              {busy === 'done' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}답변 완료
            </PrimaryButton>
          )}
        </div>
      )}
    </div>
  );
};

export default OpsCs;
