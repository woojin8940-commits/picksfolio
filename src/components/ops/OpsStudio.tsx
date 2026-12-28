import React, { useEffect, useState } from 'react';
import { Check, Download, Loader2 } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton, JobStrip } from './OpsShell';
import { useOpsQueue } from './useOpsData';
import { opsApi, JOB_LABEL, agoLabel, type OpsProduct, type OpsTask } from '../../services/opsApi';

/**
 * 콘텐츠 스튜디오 — 브랜드 기억의 고정 모델 사진에 등록한 상품을 입힌 착장컷을 먼저 만든다.
 * 대표가 사진을 고르고 확정해야 그 사진으로 릴스를 만든다(사진 확인 전에는 영상을 만들지 않는다).
 */
const OpsStudio: React.FC<{ username: string; onOpenMenu: () => void; onGoMemory: () => void }> = ({ username, onOpenMenu, onGoMemory }) => {
  const queue = useOpsQueue(username);
  const [products, setProducts] = useState<OpsProduct[]>([]);
  const [modelImage, setModelImage] = useState<string | null>(null);
  const [productId, setProductId] = useState<number | null>(null);
  const [styling, setStyling] = useState('');
  const [looks, setLooks] = useState(3);
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    opsApi.products(username).then((r) => {
      if (!alive) return;
      setProducts(r.products);
      const first = r.products.find((p) => p.status === 'approved') || r.products[0];
      setProductId((v) => v ?? first?.id ?? null);
    }).catch(() => undefined);
    opsApi.memory(username).then((r) => alive && setModelImage(r.memory?.modelImageUrl || '')).catch(() => alive && setModelImage(''));
    return () => { alive = false; };
  }, [username]);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) return;
    setSending(true);
    setMsg('');
    try {
      const r = await opsApi.startJob(username, { kind: 'studio_images', productId, looks, styling });
      queue.watch(r.jobIds);
      setMsg('모델컷을 만들고 있어요. 보통 2~4분 걸려요.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '맡기지 못했어요.');
    } finally {
      setSending(false);
    }
  };

  const imageTasks = queue.tasks.filter((t) => t.kind === 'studio_images');
  const videoTasks = queue.tasks.filter((t) => t.kind === 'studio_video');

  return (
    <OpsPage title="콘텐츠 스튜디오" onOpenMenu={onOpenMenu} sub="사진을 먼저 보여 드리고, 확정한 사진으로만 릴스를 만들어요.">
      <JobStrip jobs={queue.jobs} failed={queue.failed} labels={JOB_LABEL} onDismiss={queue.dismissFailed} />

      {modelImage === '' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-5">
          <p className="text-sm text-amber-900">브랜드 기억에 고정 모델 사진을 먼저 넣어 주세요. 모든 착장컷이 이 사진의 얼굴 · 체형 · 배경을 그대로 따라요.</p>
          <GhostButton className="border-amber-300" onClick={onGoMemory}>모델 사진 넣기</GhostButton>
        </div>
      )}

      <Card>
        {products.length === 0 ? (
          <p className="text-sm text-slate-500">먼저 상품 등록에서 상품을 읽혀 주세요. 상품 사진을 그대로 모델에게 입혀요.</p>
        ) : (
          <form onSubmit={start} className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto_auto] md:items-end">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-900">
              상품
              <select
                value={productId ?? ''}
                onChange={(e) => setProductId(Number(e.target.value))}
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-500"
              >
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === 'approved' ? '' : ' (승인 전)'}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-900">
              코디 요청 (선택)
              <input
                value={styling}
                onChange={(e) => setStyling(e.target.value)}
                maxLength={300}
                placeholder="예: 겨울 느낌, 흰 양말"
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-500"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-900">
              장수
              <select value={looks} onChange={(e) => setLooks(Number(e.target.value))} className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none">
                {[1, 2, 3].map((n) => <option key={n} value={n}>{n}장</option>)}
              </select>
            </label>
            <PrimaryButton type="submit" disabled={sending || !productId || !modelImage}>
              {sending && <Loader2 className="h-4 w-4 animate-spin" />}모델컷 만들기
            </PrimaryButton>
          </form>
        )}
        {msg && <p className="mt-3 text-sm text-slate-600">{msg}</p>}
      </Card>

      {imageTasks.map((t) => <ImageReview key={t.id} task={t} username={username} onDone={queue.watch} />)}
      {videoTasks.map((t) => <VideoReview key={t.id} task={t} username={username} onDone={() => queue.refresh()} />)}

      {queue.loaded && !imageTasks.length && !videoTasks.length && !queue.jobs.length && products.length > 0 && (
        <Card><p className="text-sm text-slate-500">확인할 사진이나 영상이 없어요. 상품을 고르고 모델컷을 만들어 보세요.</p></Card>
      )}
    </OpsPage>
  );
};

const ImageReview: React.FC<{ task: OpsTask; username: string; onDone: (ids: number[]) => void }> = ({ task, username, onDone }) => {
  const images = task.payload.images || [];
  const [picked, setPicked] = useState<string[]>(images);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toggle = (u: string) => setPicked((p) => (p.includes(u) ? p.filter((x) => x !== u) : [...p, u]));

  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true);
    setErr('');
    try {
      const r = await opsApi.decide(username, task.id, decision, decision === 'approve' ? picked : undefined);
      onDone(r.nextJobId ? [r.nextJobId] : []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '처리하지 못했어요.');
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">{task.title}</h2>
        <span className="text-xs text-slate-500">{agoLabel(task.createdAt)} · 릴스로 만들 사진을 골라 주세요</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((u, i) => {
          const on = picked.includes(u);
          return (
            <button key={u} type="button" onClick={() => toggle(u)} aria-pressed={on} aria-label={`사진 ${i + 1} ${on ? '선택됨' : '선택 안 됨'}`}
              className={`relative overflow-hidden rounded-xl ring-2 ${on ? 'ring-blue-600' : 'ring-transparent'}`}>
              <img src={u} alt={`착장컷 ${i + 1}`} className="aspect-[9/16] w-full bg-slate-100 object-cover" />
              <span className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full ${on ? 'bg-blue-600 text-white' : 'bg-white/90 text-slate-400'}`}>
                <Check className="h-4 w-4" />
              </span>
            </button>
          );
        })}
      </div>
      {task.payload.caption && (
        <div>
          <p className="text-sm font-semibold text-slate-900">캡션 초안</p>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">{task.payload.caption}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-500">확정한 사진마다 6초 세로 릴스를 만들어요. 영상은 크레딧을 많이 써요.</span>
        <div className="flex gap-2">
          <GhostButton disabled={busy} onClick={() => decide('reject')}>다시 만들기</GhostButton>
          <PrimaryButton disabled={busy || !picked.length} onClick={() => decide('approve')}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}사진 {picked.length}장 확정하고 릴스 만들기
          </PrimaryButton>
        </div>
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
    </Card>
  );
};

const VideoReview: React.FC<{ task: OpsTask; username: string; onDone: () => void }> = ({ task, username, onDone }) => {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const finish = async () => {
    setBusy(true);
    try { await opsApi.decide(username, task.id, 'approve'); onDone(); } catch { setBusy(false); }
  };
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">{task.title}</h2>
        <span className="text-xs text-slate-500">{agoLabel(task.createdAt)}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(task.payload.videos || []).map((u, i) => (
          <div key={u} className="space-y-2">
            <video src={u} controls playsInline className="aspect-[9/16] w-full rounded-xl bg-black object-cover" />
            <a href={u} target="_blank" rel="noopener noreferrer" download className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900">
              <Download className="h-3.5 w-3.5" /> 릴스 {i + 1} 내려받기
            </a>
          </div>
        ))}
      </div>
      {task.payload.caption && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-slate-50 p-4">
          <p className="min-w-0 flex-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{task.payload.caption}</p>
          <GhostButton onClick={() => { void navigator.clipboard?.writeText(task.payload.caption || '').then(() => setCopied(true)); }}>
            {copied ? '복사했어요' : '캡션 복사'}
          </GhostButton>
        </div>
      )}
      <div className="flex justify-end">
        <PrimaryButton disabled={busy} onClick={finish}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}확인 완료</PrimaryButton>
      </div>
    </Card>
  );
};

export default OpsStudio;
