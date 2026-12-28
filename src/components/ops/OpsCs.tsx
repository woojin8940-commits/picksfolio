import React, { useState } from 'react';
import { Copy, Loader2 } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton, JobStrip } from './OpsShell';
import { useOpsQueue } from './useOpsData';
import { opsApi, JOB_LABEL, agoLabel, type OpsTask } from '../../services/opsApi';

/**
 * CS 답변 — 채널 관리자 화면에서 문의를 복사해 붙여 넣으면 AI 가 하나씩 나눠 유형을 분류하고
 * 답변 초안을 쓴다. 브랜드 기억(말투 · 정책)과 등록한 상품 정보만 쓰고, 모르는 사실은
 * [확인 필요]로 남긴다. 환불 · 보상처럼 대표가 정할 문의는 따로 표시한다.
 * 답변 발송은 대표가 각 채널에서 직접 한다(복사 버튼).
 */
const OpsCs: React.FC<{ username: string; onOpenMenu: () => void }> = ({ username, onOpenMenu }) => {
  const queue = useOpsQueue(username);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setMsg('');
    try {
      const r = await opsApi.startJob(username, { kind: 'cs', text });
      queue.watch(r.jobIds);
      setText('');
      setMsg('문의를 나눠 답변을 쓰고 있어요. 보통 1분 안에 끝나요.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '맡기지 못했어요.');
    } finally {
      setSending(false);
    }
  };

  const csTasks = queue.tasks.filter((t) => t.kind === 'cs');

  return (
    <OpsPage title="CS 답변" onOpenMenu={onOpenMenu}>
      <JobStrip jobs={queue.jobs} failed={queue.failed} labels={JOB_LABEL} onDismiss={queue.dismissFailed} />
      <Card>
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="ops-cs-text" className="text-sm font-semibold text-slate-900">고객 문의를 붙여 넣어 주세요</label>
          <textarea
            id="ops-cs-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            maxLength={8000}
            placeholder={'무신사 · 에이블리 관리자 화면의 문의를 여러 개 한꺼번에 복사해 넣어도 돼요.\n주문자 이름 · 연락처 · 주소는 빼고 넣어 주세요.'}
            className="w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm leading-relaxed outline-none placeholder:text-slate-400 focus:border-blue-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">{text.length.toLocaleString('ko-KR')} / 8,000자</span>
            <PrimaryButton type="submit" disabled={sending || text.trim().length < 5}>
              {sending && <Loader2 className="h-4 w-4 animate-spin" />}답변 초안 만들기
            </PrimaryButton>
          </div>
        </form>
        {msg && <p className="mt-3 text-sm text-slate-600">{msg}</p>}
      </Card>

      {csTasks.map((t) => <DraftGroup key={t.id} task={t} username={username} onDone={() => queue.refresh()} />)}
      {queue.loaded && !csTasks.length && !queue.jobs.some((j) => j.kind === 'cs') && (
        <Card><p className="text-sm text-slate-500">확인할 답변 초안이 없어요.</p></Card>
      )}
    </OpsPage>
  );
};

const DraftGroup: React.FC<{ task: OpsTask; username: string; onDone: () => void }> = ({ task, username, onDone }) => {
  const drafts = task.payload.drafts || [];
  const [copied, setCopied] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const copy = (i: number, s: string) => { void navigator.clipboard?.writeText(s).then(() => setCopied(i)); };
  const finish = async () => {
    setBusy(true);
    try { await opsApi.decide(username, task.id, 'approve'); onDone(); } catch { setBusy(false); }
  };

  return (
    <Card className="!pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{task.title}</h2>
          <p className="text-xs text-slate-500">{task.meta} · {agoLabel(task.createdAt)}</p>
        </div>
        <PrimaryButton disabled={busy} onClick={finish} className="!bg-slate-900">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}모두 보냈어요
        </PrimaryButton>
      </div>
      {drafts.map((d, i) => (
        <div key={`${i}-${d.inquiry}`} className="flex flex-wrap gap-3 border-t border-slate-100 py-4">
          <span className={`h-fit rounded-full px-2.5 py-1 text-xs ${d.needsOwner ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
            {d.type}{d.needsOwner ? ' · 대표 확인' : ''}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">{d.inquiry}</p>
            <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{d.answer}</p>
          </div>
          <GhostButton onClick={() => copy(i, d.answer)} aria-label="답변 복사" className="!min-h-[36px] !px-3">
            <Copy className="h-3.5 w-3.5" />{copied === i ? '복사함' : '복사'}
          </GhostButton>
        </div>
      ))}
    </Card>
  );
};

export default OpsCs;
