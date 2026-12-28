import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton, JobStrip } from './OpsShell';
import { useOpsQueue } from './useOpsData';
import { opsApi, JOB_LABEL, agoLabel, type OpsProduct as Product } from '../../services/opsApi';

const URL_RE = /https:\/\/[^\s<>"']+/g;

/**
 * 상품 등록 — 링크를 넣으면 AI 가 상세페이지 글 · 이미지를 읽고 상품명 · 소재 · 핏 · 사이즈 · 설명 · FAQ
 * 초안을 만든다. 원본 안에서 서로 다른 정보와 원본에 없는 정보는 따로 표시한다.
 */
const OpsProduct: React.FC<{ username: string; onNext: () => void; onOpenMenu: () => void }> = ({ username, onNext, onOpenMenu }) => {
  const queue = useOpsQueue(username);
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    opsApi.products(username).then((r) => {
      setProducts(r.products);
      setSelected((s) => s ?? r.products[0]?.id ?? null);
    }).catch((e) => setMsg(e instanceof Error ? e.message : '불러오지 못했어요.'));
  }, [username]);
  useEffect(load, [load]);
  // 작업이 끝나면(진행 중 개수가 줄면) 목록을 새로 읽는다.
  const running = queue.jobs.filter((j) => j.kind === 'product').length;
  useEffect(() => { if (running === 0) load(); }, [running, load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const urls = [...new Set(input.match(URL_RE) || [])].slice(0, 5);
    if (!urls.length) { setMsg('https:// 로 시작하는 상품 링크를 넣어 주세요.'); return; }
    setSending(true);
    setMsg('');
    try {
      const r = await opsApi.startJob(username, { kind: 'product', urls });
      queue.watch(r.jobIds);
      setInput('');
      setMsg(`${urls.length}개 상품을 읽고 있어요. 보통 1~2분 걸려요.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '맡기지 못했어요.');
    } finally {
      setSending(false);
    }
  };

  const product = products.find((p) => p.id === selected) || null;
  const d = product?.data || {};
  const task = queue.tasks.find((t) => t.kind === 'product' && t.refId === product?.id);

  const approve = async () => {
    if (!task) return;
    setBusy(true);
    try {
      await opsApi.decide(username, task.id, 'approve');
      await queue.refresh();
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '승인하지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  const copyAll = () => {
    if (!product) return;
    const lines = [
      d.name, '',
      d.description, '',
      d.material && `소재: ${d.material}`,
      d.fit && `핏: ${d.fit}`,
      d.colors?.length ? `컬러: ${d.colors.join(', ')}` : undefined,
      ...(d.sizeTable || []).map((s) => `${s.size}: ${s.detail}`), '',
      ...(d.faq || []).flatMap((f) => [`Q. ${f.q}`, `A. ${f.a}`]),
    ].filter((x): x is string => typeof x === 'string');
    void navigator.clipboard?.writeText(lines.join('\n')).then(() => setMsg('상세페이지 글을 복사했어요.'));
  };

  return (
    <OpsPage title="상품 등록" onOpenMenu={onOpenMenu}>
      <JobStrip jobs={queue.jobs} failed={queue.failed} labels={JOB_LABEL} onDismiss={queue.dismissFailed} />
      <Card className="space-y-3">
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="ops-plink" className="text-sm font-semibold text-slate-900">도매 · 상품 링크를 넣어 주세요</label>
          <div className="flex flex-wrap gap-2">
            <input
              id="ops-plink"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="https://… (최대 5개, 띄어쓰기로 구분)"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500"
            />
            <PrimaryButton type="submit" disabled={sending || !input.trim()}>
              {sending && <Loader2 className="h-4 w-4 animate-spin" />}상세페이지 읽기
            </PrimaryButton>
          </div>
        </form>
        <p className="text-xs text-slate-500">로그인해야 보이는 페이지는 읽지 못해요. 그럴 땐 공개된 상품 페이지 링크를 넣어 주세요.</p>
        {msg && <p className="text-sm text-slate-600">{msg}</p>}
      </Card>

      {products.length === 0 ? (
        <Card><p className="text-sm text-slate-500">아직 등록한 상품이 없어요. 위에 링크를 넣으면 여기에 초안이 생겨요.</p></Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
          <Card className="space-y-1 p-3 md:p-3">
            {products.map((p) => (
              <button
                key={p.id}
                onClick={() => setSelected(p.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm ${p.id === selected ? 'bg-slate-900 text-white' : 'text-slate-800 hover:bg-slate-50'}`}
              >
                <span className="truncate">{p.name || '(이름 없음)'}</span>
                {p.status === 'approved' && <CheckCircle2 className={`h-4 w-4 shrink-0 ${p.id === selected ? 'text-white' : 'text-blue-600'}`} />}
              </button>
            ))}
          </Card>

          {product && (
            <div className="space-y-4">
              <Card className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">추천 상품명 · {agoLabel(product.createdAt)}</p>
                    <p className="mt-0.5 text-lg font-semibold text-slate-900">{d.name}</p>
                  </div>
                  <a href={product.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
                    원본 보기 <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                {d.images && d.images.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto">
                    {d.images.slice(0, 6).map((src) => (
                      <img key={src} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-28 w-20 shrink-0 rounded-lg bg-slate-100 object-cover" />
                    ))}
                  </div>
                )}
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {[['소재', d.material], ['핏', d.fit], ['컬러', d.colors?.join(', ')]].map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">{k}</p>
                      <p className="mt-1 text-sm text-slate-900">{v || '원본에 없음'}</p>
                    </div>
                  ))}
                </div>
                {d.sizeTable && d.sizeTable.length > 0 && (
                  <div>
                    <p className="text-sm font-semibold text-slate-900">사이즈</p>
                    <ul className="mt-1.5 space-y-1 text-sm text-slate-700">
                      {d.sizeTable.map((s) => <li key={s.size}><span className="font-medium text-slate-900">{s.size}</span> · {s.detail}</li>)}
                    </ul>
                  </div>
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-900">설명 문구</p>
                  <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">{d.description}</p>
                </div>
                {d.faq && d.faq.length > 0 && (
                  <div className="space-y-1.5 text-sm text-slate-700">
                    <p className="font-semibold text-slate-900">자주 묻는 질문</p>
                    {d.faq.map((f) => <p key={f.q}>Q. {f.q} — {f.a}</p>)}
                  </div>
                )}
              </Card>

              {((d.mismatches?.length || 0) + (d.missing?.length || 0)) > 0 && (
                <div className="rounded-2xl bg-amber-50 p-5">
                  <p className="text-sm font-semibold text-amber-900">확인이 필요한 곳 {(d.mismatches?.length || 0) + (d.missing?.length || 0)}개</p>
                  <ul className="mt-1.5 space-y-1 text-sm leading-relaxed text-amber-900/80">
                    {d.mismatches?.map((m) => <li key={m.issue}>{m.field && <b>{m.field}: </b>}{m.issue}</li>)}
                    {d.missing?.map((m) => <li key={m}>원본에 없음: {m}</li>)}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <GhostButton onClick={copyAll}>글 전체 복사</GhostButton>
                {product.status === 'approved' ? (
                  <PrimaryButton onClick={onNext}>모델컷 만들러 가기</PrimaryButton>
                ) : task ? (
                  <PrimaryButton onClick={approve} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}승인하기</PrimaryButton>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}
    </OpsPage>
  );
};

export default OpsProduct;
