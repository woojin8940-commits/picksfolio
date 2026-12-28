import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, ImagePlus, Loader2, Plus, Search, Sparkles, X } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton, JobStrip } from './OpsShell';
import { useOpsQueue } from './useOpsData';
import { opsApi, won, JOB_LABEL, agoLabel, type Cafe24ProductSummary, type OpsOutfitItem, type OpsOutfitSlot, type OpsTask } from '../../services/opsApi';

/**
 * 콘텐츠 스튜디오 — 네 단계.
 *   1 모델 만들기: 성별 · 나이대 · 체형 · 분위기 · 구도를 고르면 모델 후보 2장을 만들고, 고른 한 장이 우리 모델이 된다.
 *   2 코디 넣기: 상의 · 하의 · 아우터 · 신발 · 가방 등 칸마다 옷 사진을 올리거나 카페24 상품에서 고른다(최대 6칸).
 *   3 착장 사진 만들기: 우리 모델이 넣은 코디를 그대로 입은 사진을 1~3장 만든다.
 *   4 확인하고 릴스로: 사진을 확인하고 고른 사진으로만 릴스를 만든다(사진 확인 전에는 영상을 만들지 않는다).
 */

const Step: React.FC<{ n: number; title: string; hint?: string; children: React.ReactNode }> = ({ n, title, hint, children }) => (
  <Card className="space-y-4">
    <div className="flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">{n}</span>
      <div>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-slate-500">{hint}</p>}
      </div>
    </div>
    {children}
  </Card>
);

const SLOT_LABEL: Record<OpsOutfitSlot, string> = {
  top: '상의', bottom: '하의', outer: '아우터', dress: '원피스', shoes: '신발', bag: '가방', hat: '모자', accessory: '액세서리',
};
const SLOTS = Object.keys(SLOT_LABEL) as OpsOutfitSlot[];
const MAX_ITEMS = 6;

const OpsStudio: React.FC<{ username: string; onOpenMenu: () => void; onGoMemory: () => void; onGoConnect: () => void }> = ({
  username, onOpenMenu, onGoConnect,
}) => {
  const queue = useOpsQueue(username);
  const [modelImage, setModelImage] = useState<string | null>(null);
  const [modelRules, setModelRules] = useState('');
  const [rebuild, setRebuild] = useState(false);
  const [items, setItems] = useState<OpsOutfitItem[]>([]);
  const [styling, setStyling] = useState('');
  const [looks, setLooks] = useState(3);
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);
  const step2 = useRef<HTMLDivElement>(null);

  const loadModel = useCallback(() => {
    opsApi.memory(username)
      .then((r) => { setModelImage(r.memory?.modelImageUrl || ''); setModelRules(r.memory?.modelRules || ''); })
      .catch(() => setModelImage(''));
  }, [username]);
  useEffect(loadModel, [loadModel]);

  const modelTasks = queue.tasks.filter((t) => t.kind === 'studio_model');
  const imageTasks = queue.tasks.filter((t) => t.kind === 'studio_images');
  const videoTasks = queue.tasks.filter((t) => t.kind === 'studio_video');
  const modelRunning = queue.jobs.some((j) => j.kind === 'studio_model');

  const start = async () => {
    setSending(true);
    setMsg('');
    try {
      const r = await opsApi.startJob(username, { kind: 'studio_images', items, looks, styling });
      queue.watch(r.jobIds);
      setMsg('착장 사진을 만들고 있어요. 보통 2~4분 걸려요. 다 되면 아래 4번에 떠요.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '시작하지 못했어요.');
    } finally {
      setSending(false);
    }
  };

  const hasModel = !!modelImage;

  return (
    <OpsPage title="콘텐츠 스튜디오" onOpenMenu={onOpenMenu} sub="우리 모델을 만들고, 입힐 코디를 넣으면 모델이 그대로 입은 사진과 릴스를 만들어요.">
      <JobStrip jobs={queue.jobs} failed={queue.failed} labels={JOB_LABEL} onDismiss={queue.dismissFailed} />

      <Step n={1} title="모델 만들기" hint="원하는 모델을 고르면 후보 2장을 만들어요. 고른 모델이 앞으로 모든 사진에 나와요.">
        {modelImage === null ? (
          <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div>
        ) : (
          <>
            {hasModel && !rebuild && (
              <div className="flex flex-wrap items-end gap-4">
                <img src={modelImage} alt="지금 쓰는 모델" referrerPolicy="no-referrer" className="aspect-[9/16] w-28 rounded-xl bg-slate-100 object-cover" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-sm font-semibold text-slate-900">지금 쓰는 모델</p>
                  {modelRules && <p className="whitespace-pre-line text-xs leading-relaxed text-slate-500">{modelRules}</p>}
                  <GhostButton onClick={() => setRebuild(true)} className="!min-h-[36px] !px-3">새 모델 만들기</GhostButton>
                </div>
              </div>
            )}
            {(!hasModel || rebuild) && (
              <ModelBuilder username={username} running={modelRunning} onStarted={(ids) => queue.watch(ids)} onCancel={hasModel ? () => setRebuild(false) : undefined} />
            )}
            {modelTasks.map((t) => (
              <ModelReview key={t.id} task={t} username={username} onDone={() => { setRebuild(false); loadModel(); queue.refresh(); window.setTimeout(() => step2.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); }} />
            ))}
          </>
        )}
      </Step>

      <div ref={step2}>
        <Step n={2} title="입힐 코디 넣기" hint={`칸마다 옷 사진을 올리거나 카페24 상품에서 골라요. 최대 ${MAX_ITEMS}개까지 한 번에 입혀요.`}>
          <OutfitBoard username={username} items={items} onChange={setItems} onGoConnect={onGoConnect} />
        </Step>
      </div>

      <Step n={3} title="착장 사진 만들기" hint="우리 모델이 넣은 코디를 그대로 입은 사진을 만들어요. 장수만큼 포즈를 바꿔 드려요.">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">
            추가 요청 (선택)
            <input value={styling} onChange={(e) => setStyling(e.target.value)} maxLength={300} placeholder="예: 셔츠는 바지 안에 넣어 입기, 소매 한 번 걷기" className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-500" />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">
            장수
            <select value={looks} onChange={(e) => setLooks(Number(e.target.value))} className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none">
              {[1, 2, 3].map((n) => <option key={n} value={n}>{n}장</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PrimaryButton onClick={start} disabled={sending || !hasModel || !items.length}>
            {sending && <Loader2 className="h-4 w-4 animate-spin" />}착장 사진 {looks}장 만들기
          </PrimaryButton>
          {!hasModel ? <span className="text-sm text-slate-500">1번에서 모델을 먼저 정해 주세요.</span>
            : !items.length ? <span className="text-sm text-slate-500">2번에서 입힐 옷을 하나 이상 넣어 주세요.</span> : null}
        </div>
        {msg && <p className="text-sm text-slate-600">{msg}</p>}
      </Step>

      <Step n={4} title="확인하고 릴스로 만들기" hint="마음에 드는 사진만 골라 확정하면, 그 사진으로 6초 세로 릴스를 만들어요.">
        {!imageTasks.length && !videoTasks.length && (
          <p className="text-sm text-slate-500">{queue.jobs.some((j) => j.kind === 'studio_images' || j.kind === 'studio_video') ? '만드는 중이에요. 다 되면 여기에 떠요.' : '아직 확인할 사진이 없어요.'}</p>
        )}
        {imageTasks.map((t) => <ImageReview key={t.id} task={t} username={username} onDone={queue.watch} />)}
        {videoTasks.map((t) => <VideoReview key={t.id} task={t} username={username} onDone={() => queue.refresh()} />)}
      </Step>
    </OpsPage>
  );
};

// ── 1단계: 모델 정보 ────────────────────────────────────────

type Spec = Record<'gender' | 'age' | 'height' | 'body' | 'skin' | 'hair' | 'mood' | 'shot' | 'background' | 'extra', string>;
const CHOICES: { key: keyof Spec; label: string; options: string[] }[] = [
  { key: 'gender', label: '성별', options: ['여성', '남성'] },
  { key: 'age', label: '나이대', options: ['20대 초반', '20대 중후반', '30대', '40대 이상'] },
  { key: 'height', label: '키', options: ['작은 편', '보통', '큰 편'] },
  { key: 'body', label: '체형', options: ['마른 편', '슬림', '보통', '볼륨 있는', '건장한'] },
  { key: 'skin', label: '피부 톤', options: ['밝은 편', '보통', '건강한 톤', '태닝'] },
  { key: 'mood', label: '분위기', options: ['청순', '내추럴', '시크', '러블리', '캐주얼', '고급스러운'] },
  { key: 'shot', label: '촬영 구도', options: ['거울 셀카 (휴대폰으로 얼굴 가림)', '스튜디오 전신', '거리 스냅', '실내 일상'] },
];
const EMPTY_SPEC: Spec = { gender: '', age: '', height: '', body: '', skin: '', hair: '', mood: '', shot: '', background: '', extra: '' };

const ModelBuilder: React.FC<{ username: string; running: boolean; onStarted: (ids: number[]) => void; onCancel?: () => void }> = ({ username, running, onStarted, onCancel }) => {
  const [spec, setSpec] = useState<Spec>(EMPTY_SPEC);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof Spec, v: string) => setSpec((cur) => ({ ...cur, [k]: cur[k] === v ? '' : v }));
  const type = (k: keyof Spec, v: string) => setSpec((cur) => ({ ...cur, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setErr('');
    try {
      const r = await opsApi.startJob(username, { kind: 'studio_model', spec });
      onStarted(r.jobIds);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '시작하지 못했어요.');
    } finally {
      setSending(false);
    }
  };
  const field = 'min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none placeholder:text-slate-400 focus:border-blue-500';

  return (
    <form onSubmit={submit} className="space-y-4">
      {CHOICES.map((c) => (
        <fieldset key={c.key} className="space-y-1.5">
          <legend className="text-sm font-medium text-slate-800">{c.label}{c.key === 'gender' ? '' : ' (선택)'}</legend>
          <div className="flex flex-wrap gap-2">
            {c.options.map((o) => {
              const on = spec[c.key] === o;
              return (
                <button key={o} type="button" aria-pressed={on} onClick={() => set(c.key, o)}
                  className={`min-h-[40px] rounded-xl border px-3.5 text-sm ${on ? 'border-blue-600 bg-blue-50 font-medium text-blue-800' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}>
                  {o}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">헤어 (선택)<input value={spec.hair} onChange={(e) => type('hair', e.target.value)} maxLength={80} placeholder="예: 어깨 아래 긴 생머리, 흑발" className={field} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">배경 (선택)<input value={spec.background} onChange={(e) => type('background', e.target.value)} maxLength={80} placeholder="예: 흰 벽 피팅룸" className={field} /></label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">
        더 원하는 점 (선택)
        <textarea value={spec.extra} onChange={(e) => type('extra', e.target.value)} rows={2} maxLength={400} placeholder="예: 손이 작고 가는 편, 단발 앞머리" className={`${field} py-2`} />
      </label>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <PrimaryButton type="submit" disabled={sending || running || !spec.gender}>
          {sending || running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {running ? '모델을 만드는 중 · 1~2분' : '모델 후보 2장 만들기'}
        </PrimaryButton>
        {onCancel && <GhostButton type="button" onClick={onCancel}>지금 모델 그대로 쓰기</GhostButton>}
      </div>
    </form>
  );
};

const ModelReview: React.FC<{ task: OpsTask; username: string; onDone: () => void }> = ({ task, username, onDone }) => {
  const images = task.payload.images || [];
  const [picked, setPicked] = useState(images[0] || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true);
    setErr('');
    try {
      await opsApi.decide(username, task.id, decision, decision === 'approve' ? [picked] : undefined);
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '처리하지 못했어요.');
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">{task.title}</p>
        <span className="text-xs text-slate-500">{agoLabel(task.createdAt)} · 마음에 드는 모델을 눌러 골라요</span>
      </div>
      <div role="radiogroup" aria-label="모델 후보" className="grid grid-cols-2 gap-3 sm:max-w-md">
        {images.map((u, i) => {
          const on = picked === u;
          return (
            <button key={u} type="button" role="radio" aria-checked={on} aria-label={`모델 후보 ${i + 1}`} onClick={() => setPicked(u)}
              className={`relative overflow-hidden rounded-xl ring-2 ${on ? 'ring-blue-600' : 'ring-transparent opacity-70'}`}>
              <img src={u} alt="" className="aspect-[9/16] w-full bg-slate-100 object-cover" />
              <span className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full ${on ? 'bg-blue-600 text-white' : 'bg-white/90 text-slate-400'}`}><Check className="h-4 w-4" /></span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <PrimaryButton disabled={busy || !picked} onClick={() => decide('approve')}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}이 모델로 정하기</PrimaryButton>
        <GhostButton disabled={busy} onClick={() => decide('reject')}>둘 다 별로예요</GhostButton>
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
    </div>
  );
};

// ── 2단계: 코디 칸 ──────────────────────────────────────────

const OutfitBoard: React.FC<{ username: string; items: OpsOutfitItem[]; onChange: (v: OpsOutfitItem[]) => void; onGoConnect: () => void }> = ({ username, items, onChange, onGoConnect }) => {
  const [slot, setSlot] = useState<OpsOutfitSlot>('top');
  const [from, setFrom] = useState<'' | 'cafe24'>('');
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');
  const full = items.length >= MAX_ITEMS;

  // 원피스를 넣으면 상의 · 하의는 빼고, 상의 · 하의를 넣으면 원피스는 뺀다. 나머지 칸은 같은 칸이면 바꿔 넣는다.
  const add = (it: OpsOutfitItem) => {
    const clash = (s: OpsOutfitSlot) => s === it.slot
      || (it.slot === 'dress' && (s === 'top' || s === 'bottom'))
      || ((it.slot === 'top' || it.slot === 'bottom') && s === 'dress');
    onChange([...items.filter((x) => !clash(x.slot)), it].slice(0, MAX_ITEMS));
  };

  const upload = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setUploading(true);
    setErr('');
    try {
      const url = await opsApi.uploadImage(username, f);
      add({ slot, url, name: '' });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '사진을 올리지 못했어요.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      {items.length > 0 && (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {items.map((it) => (
            <li key={`${it.slot}-${it.url}`} className="relative space-y-1">
              <img src={it.url} alt={`${SLOT_LABEL[it.slot]}${it.name ? ` ${it.name}` : ''}`} referrerPolicy="no-referrer" className="aspect-[3/4] w-full rounded-lg bg-slate-100 object-cover" />
              <p className="text-xs font-medium text-slate-800">{SLOT_LABEL[it.slot]}</p>
              {it.name && <p className="line-clamp-1 text-xs text-slate-500">{it.name}</p>}
              <button type="button" onClick={() => onChange(items.filter((x) => x !== it))} aria-label={`${SLOT_LABEL[it.slot]} 빼기`}
                className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white"><X className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      )}

      {full ? (
        <p className="text-sm text-slate-500">{MAX_ITEMS}칸을 다 채웠어요. 바꾸려면 하나를 빼 주세요.</p>
      ) : (
        <div className="space-y-3 rounded-xl bg-slate-50 p-4">
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium text-slate-800">어떤 칸에 넣을까요?</legend>
            <div className="flex flex-wrap gap-2">
              {SLOTS.map((k) => (
                <button key={k} type="button" aria-pressed={slot === k} onClick={() => setSlot(k)}
                  className={`min-h-[40px] rounded-xl border px-3.5 text-sm ${slot === k ? 'border-blue-600 bg-white font-medium text-blue-800' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}>
                  {SLOT_LABEL[k]}{items.some((x) => x.slot === k) ? ' ✓' : ''}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 focus-within:ring-2 focus-within:ring-blue-300">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              {SLOT_LABEL[slot]} 사진 올리기
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
            </label>
            <GhostButton type="button" onClick={() => setFrom(from === 'cafe24' ? '' : 'cafe24')}>
              <Plus className="h-4 w-4" />{from === 'cafe24' ? '카페24 상품 닫기' : '카페24 상품에서 고르기'}
            </GhostButton>
          </div>
          <p className="text-xs text-slate-500">옷만 잘 보이는 정면 사진이 좋아요. 바닥에 펼쳐 찍거나 행거에 건 사진도 돼요.</p>
          {err && <p className="text-sm text-red-600">{err}</p>}
          {from === 'cafe24' && (
            <Cafe24Picker username={username} onGoConnect={onGoConnect}
              onPicked={(p) => { if (p.image) add({ slot, url: p.image, name: p.name }); else setErr('이 상품은 사진이 없어서 넣지 못했어요.'); }} />
          )}
        </div>
      )}
    </div>
  );
};

// ── 2단계: 카페24 상품에서 코디 칸 채우기 ───────────────────────────────────────

const Cafe24Picker: React.FC<{ username: string; onPicked: (p: { id: number; name: string; image: string }) => void; onGoConnect: () => void }> = ({ username, onPicked, onGoConnect }) => {
  const [q, setQ] = useState('');
  const [list, setList] = useState<Cafe24ProductSummary[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const search = useCallback(async (query: string) => {
    setLoading(true);
    setErr('');
    try {
      const r = await opsApi.cafe24Products(username, query);
      setConnected(r.connected !== false);
      setList(r.products);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, [username]);
  useEffect(() => { void search(''); }, [search]);

  const pick = async (p: Cafe24ProductSummary) => {
    setBusy(p.productNo);
    setErr('');
    try {
      const r = await opsApi.importCafe24Product(username, p.productNo);
      // 불러온 상세 사진이 있으면 그걸, 없으면 목록 사진을 쓴다.
      const list = await opsApi.products(username).catch(() => null);
      const full = list?.products.find((x) => x.id === r.id);
      onPicked({ id: r.id, name: p.name, image: full?.data.images?.[0] || p.image });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '불러오지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  if (!connected) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
        <p className="text-sm text-slate-700">카페24 자사몰을 연결하면 상품 목록이 여기에 떠요.</p>
        <PrimaryButton onClick={onGoConnect}>카페24 연결하기</PrimaryButton>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <form onSubmit={(e) => { e.preventDefault(); void search(q); }} className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="상품명으로 찾기" aria-label="상품명으로 찾기" className="min-h-[44px] w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-blue-500" />
        </div>
        <GhostButton type="submit">찾기</GhostButton>
      </form>
      {err && <p className="text-sm text-red-600">{err}</p>}
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 자사몰 상품을 불러오는 중</div>
      ) : list && list.length === 0 ? (
        <p className="text-sm text-slate-500">{q ? '찾는 상품이 없어요.' : '자사몰에 상품이 없어요.'}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {(list || []).map((p) => (
            <button key={p.productNo} onClick={() => pick(p)} disabled={!!busy} className="group flex flex-col gap-1.5 rounded-xl border border-slate-200 p-2 text-left hover:border-blue-400 disabled:opacity-60">
              <span className="relative block">
                {p.image ? <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[3/4] w-full rounded-lg bg-slate-100 object-cover" /> : <span className="block aspect-[3/4] w-full rounded-lg bg-slate-100" />}
                {busy === p.productNo && <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-white/70"><Loader2 className="h-5 w-5 animate-spin text-slate-700" /></span>}
                {!p.display && <span className="absolute left-1.5 top-1.5 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[11px] text-white">진열 안 함</span>}
              </span>
              <span className="line-clamp-2 text-sm text-slate-800">{p.name}</span>
              <span className="text-xs text-slate-500">{won(p.price)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ── 4단계: 확인하고 릴스로 ───────────────────────────────────────────────────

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
    <div className="space-y-4 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">{task.title}</p>
        <span className="text-xs text-slate-500">{agoLabel(task.createdAt)} · 사진을 눌러 고르거나 빼요</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((u, i) => {
          const on = picked.includes(u);
          return (
            <button key={u} type="button" onClick={() => toggle(u)} aria-pressed={on} aria-label={`사진 ${i + 1} ${on ? '고름' : '안 고름'}`}
              className={`relative overflow-hidden rounded-xl ring-2 ${on ? 'ring-blue-600' : 'ring-transparent opacity-60'}`}>
              <img src={u} alt={`모델 사진 ${i + 1}`} className="aspect-[9/16] w-full bg-slate-100 object-cover" />
              <span className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full ${on ? 'bg-blue-600 text-white' : 'bg-white/90 text-slate-400'}`}>
                <Check className="h-4 w-4" />
              </span>
            </button>
          );
        })}
      </div>
      {task.payload.caption && (
        <div>
          <p className="text-sm font-medium text-slate-900">캡션 초안</p>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">{task.payload.caption}</p>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <GhostButton disabled={busy} onClick={() => decide('reject')}>마음에 안 들어요</GhostButton>
        <PrimaryButton disabled={busy || !picked.length} onClick={() => decide('approve')}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}사진 {picked.length}장으로 릴스 만들기
        </PrimaryButton>
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
    </div>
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
    <div className="space-y-4 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">{task.title}</p>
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
        <PrimaryButton disabled={busy} onClick={finish}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}올렸어요 · 목록에서 빼기</PrimaryButton>
      </div>
    </div>
  );
};

export default OpsStudio;
