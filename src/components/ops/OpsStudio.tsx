import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, ImagePlus, Loader2, Search, X } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton, JobStrip } from './OpsShell';
import { useOpsQueue } from './useOpsData';
import { opsApi, won, JOB_LABEL, agoLabel, type Cafe24ProductSummary, type OpsProduct, type OpsTask } from '../../services/opsApi';

/**
 * 콘텐츠 스튜디오 — 세 단계로 나눠 보여 준다.
 *   1 옷 고르기: 카페24 자사몰 상품을 불러오거나, 아직 안 올린 신상 샘플 사진을 올린다.
 *   2 모델 사진 만들기: 브랜드 기억의 고정 모델에게 그 옷을 입힌 사진을 만든다.
 *   3 확인하고 릴스로: 사진을 골라 확정해야 그 사진으로 릴스를 만든다(사진 확인 전에는 영상을 만들지 않는다).
 */
type Source = 'cafe24' | 'sample';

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

const OpsStudio: React.FC<{ username: string; onOpenMenu: () => void; onGoMemory: () => void; onGoConnect: () => void }> = ({
  username, onOpenMenu, onGoMemory, onGoConnect,
}) => {
  const queue = useOpsQueue(username);
  const [products, setProducts] = useState<OpsProduct[]>([]);
  const [modelImage, setModelImage] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [source, setSource] = useState<Source>('cafe24');
  const [styling, setStyling] = useState('');
  const [looks, setLooks] = useState(3);
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);
  const step2 = useRef<HTMLDivElement>(null);

  const loadProducts = useCallback(async (selectId?: number) => {
    const r = await opsApi.products(username).catch(() => null);
    if (!r) return;
    setProducts(r.products);
    if (selectId) setSelectedId(selectId);
  }, [username]);

  useEffect(() => {
    void loadProducts();
    opsApi.memory(username).then((r) => setModelImage(r.memory?.modelImageUrl || '')).catch(() => setModelImage(''));
  }, [username, loadProducts]);

  const picked = (id: number) => {
    void loadProducts(id);
    setMsg('');
    window.setTimeout(() => step2.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  };

  const product = products.find((p) => p.id === selectedId) || null;

  const start = async () => {
    if (!product) return;
    setSending(true);
    setMsg('');
    try {
      const r = await opsApi.startJob(username, { kind: 'studio_images', productId: product.id, looks, styling });
      queue.watch(r.jobIds);
      setMsg('모델 사진을 만들고 있어요. 보통 2~4분 걸려요. 다 되면 아래 3번에 떠요.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '시작하지 못했어요.');
    } finally {
      setSending(false);
    }
  };

  const imageTasks = queue.tasks.filter((t) => t.kind === 'studio_images');
  const videoTasks = queue.tasks.filter((t) => t.kind === 'studio_video');

  return (
    <OpsPage title="콘텐츠 스튜디오" onOpenMenu={onOpenMenu} sub="옷을 고르면 우리 모델이 입은 사진을 만들고, 마음에 드는 사진으로 릴스를 만들어요.">
      <JobStrip jobs={queue.jobs} failed={queue.failed} labels={JOB_LABEL} onDismiss={queue.dismissFailed} />

      {modelImage === '' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-5">
          <p className="text-sm text-amber-900">먼저 브랜드 기억에 고정 모델 사진을 넣어 주세요. 모든 사진이 이 모델의 얼굴 · 체형 · 배경을 그대로 따라요.</p>
          <GhostButton className="border-amber-300" onClick={onGoMemory}>모델 사진 넣기</GhostButton>
        </div>
      )}

      <Step n={1} title="어떤 옷을 찍을까요?" hint="자사몰에 올린 상품을 고르거나, 아직 안 올린 샘플 사진을 올려 주세요.">
        <div role="tablist" className="inline-flex rounded-xl bg-slate-100 p-1">
          {([['cafe24', '카페24 상품에서 고르기'], ['sample', '새 샘플 사진 올리기']] as const).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={source === k}
              onClick={() => setSource(k)}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-medium ${source === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >{label}</button>
          ))}
        </div>
        {source === 'cafe24'
          ? <Cafe24Picker username={username} onPicked={picked} onGoConnect={onGoConnect} />
          : <SampleForm username={username} onSaved={picked} />}

        {products.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <p className="text-xs font-medium text-slate-500">최근에 고른 옷</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {products.slice(0, 12).map((p) => {
                const img = p.data.images?.[0];
                const on = p.id === selectedId;
                return (
                  <button key={p.id} onClick={() => picked(p.id)} className={`flex w-24 shrink-0 flex-col gap-1 rounded-xl p-1 text-left ring-2 ${on ? 'ring-blue-600' : 'ring-transparent hover:ring-slate-200'}`}>
                    {img ? <img src={img} alt="" referrerPolicy="no-referrer" className="aspect-[3/4] w-full rounded-lg bg-slate-100 object-cover" /> : <span className="aspect-[3/4] w-full rounded-lg bg-slate-100" />}
                    <span className="line-clamp-2 text-xs text-slate-700">{p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Step>

      <div ref={step2}>
        <Step n={2} title="모델 사진 만들기" hint="고른 옷을 우리 모델에게 입혀요. 장수만큼 코디를 다르게 해 드려요.">
          {product ? (
            <div className="grid gap-4 md:grid-cols-[120px_minmax(0,1fr)]">
              {product.data.images?.[0]
                ? <img src={product.data.images[0]} alt="" referrerPolicy="no-referrer" className="aspect-[3/4] w-[120px] rounded-xl bg-slate-100 object-cover" />
                : <span className="aspect-[3/4] w-[120px] rounded-xl bg-slate-100" />}
              <div className="space-y-3">
                <div>
                  <p className="text-xs text-slate-500">{product.data.origin === 'cafe24' ? '카페24 상품' : '새 샘플'}</p>
                  <p className="text-base font-semibold text-slate-900">{product.name}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">
                    코디 요청 (선택)
                    <input value={styling} onChange={(e) => setStyling(e.target.value)} maxLength={300} placeholder="예: 겨울 느낌, 흰 양말, 크림색 머플러" className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-500" />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">
                    장수
                    <select value={looks} onChange={(e) => setLooks(Number(e.target.value))} className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none">
                      {[1, 2, 3].map((n) => <option key={n} value={n}>{n}장</option>)}
                    </select>
                  </label>
                </div>
                <PrimaryButton onClick={start} disabled={sending || !modelImage}>
                  {sending && <Loader2 className="h-4 w-4 animate-spin" />}모델 사진 {looks}장 만들기
                </PrimaryButton>
                {msg && <p className="text-sm text-slate-600">{msg}</p>}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">1번에서 옷을 고르면 여기서 바로 만들 수 있어요.</p>
          )}
        </Step>
      </div>

      <Step n={3} title="확인하고 릴스로 만들기" hint="마음에 드는 사진만 골라 확정하면, 그 사진으로 6초 세로 릴스를 만들어요.">
        {!imageTasks.length && !videoTasks.length && (
          <p className="text-sm text-slate-500">{queue.jobs.some((j) => j.kind.startsWith('studio')) ? '만드는 중이에요. 다 되면 여기에 떠요.' : '아직 확인할 사진이 없어요.'}</p>
        )}
        {imageTasks.map((t) => <ImageReview key={t.id} task={t} username={username} onDone={queue.watch} />)}
        {videoTasks.map((t) => <VideoReview key={t.id} task={t} username={username} onDone={() => queue.refresh()} />)}
      </Step>
    </OpsPage>
  );
};

// ── 1단계: 카페24 상품 ───────────────────────────────────────

const Cafe24Picker: React.FC<{ username: string; onPicked: (id: number) => void; onGoConnect: () => void }> = ({ username, onPicked, onGoConnect }) => {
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
      onPicked(r.id);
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

// ── 1단계: 새 샘플 ──────────────────────────────────────────

const SampleForm: React.FC<{ username: string; onSaved: (id: number) => void }> = ({ username, onSaved }) => {
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState('');
  const [material, setMaterial] = useState('');
  const [fit, setFit] = useState('');
  const [colors, setColors] = useState('');
  const [sizes, setSizes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    setErr('');
    try {
      for (const f of Array.from(files).slice(0, 3 - images.length)) {
        const url = await opsApi.uploadImage(username, f);
        setImages((cur) => [...cur, url].slice(0, 3));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : '사진을 올리지 못했어요.');
    } finally {
      setUploading(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const r = await opsApi.createSample(username, { name, images, material, fit, colors, sizes });
      onSaved(r.id);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '저장하지 못했어요.');
    } finally {
      setSaving(false);
    }
  };

  const field = 'min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-normal outline-none placeholder:text-slate-400 focus:border-blue-500';

  return (
    <form onSubmit={save} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-2">
        <p className="text-sm font-medium text-slate-800">샘플 사진 (최대 3장)</p>
        <div className="flex flex-wrap gap-2">
          {images.map((u) => (
            <span key={u} className="relative">
              <img src={u} alt="" className="h-32 w-24 rounded-lg bg-slate-100 object-cover" />
              <button type="button" onClick={() => setImages((cur) => cur.filter((x) => x !== u))} aria-label="사진 빼기" className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {images.length < 3 && (
            <label className="flex h-32 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 text-xs text-slate-500 hover:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500">
              {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
              사진 추가
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
            </label>
          )}
        </div>
        <p className="text-xs text-slate-500">옷이 잘 보이는 정면 사진이 좋아요. 바닥에 펼쳐 찍은 사진이나 행거 사진도 돼요.</p>
      </div>
      <div className="grid gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">상품 이름<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="예: 울 혼방 크롭 니트" className={field} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">소재 (선택)<input value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="울 30 · 아크릴 70" className={field} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">핏 (선택)<input value={fit} onChange={(e) => setFit(e.target.value)} placeholder="크롭 · 여유 있는 품" className={field} /></label>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">컬러 (선택)<input value={colors} onChange={(e) => setColors(e.target.value)} placeholder="아이보리, 차콜" className={field} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-800">
          사이즈 (선택)
          <textarea value={sizes} onChange={(e) => setSizes(e.target.value)} rows={2} placeholder={'S: 어깨 38 · 총장 50\nM: 어깨 40 · 총장 52'} className={`${field} py-2`} />
          <span className="text-xs font-normal text-slate-500">CS 답변이 사이즈 문의에 답할 때도 이 내용을 써요.</span>
        </label>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <PrimaryButton type="submit" disabled={saving || uploading || !name.trim() || !images.length}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}이 옷으로 정하기
        </PrimaryButton>
      </div>
    </form>
  );
};

// ── 3단계 ───────────────────────────────────────────────────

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
