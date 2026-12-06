import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Link2, Sparkles } from 'lucide-react';
import { apiService } from '../services/apiService';
import { Avatar, Stat, compact } from './admin/AdminInfluencerDiscovery';
import { LockBanner, LockedAvatar, LockedName, LockedThumb, ReelPreview, ReelStats } from './DiscoveryMedia';

/**
 * AI 인플루언서 리스트업(브랜드 대시보드).
 *
 * 브랜드가 "어떤 인플루언서 찾아줘"라고 적거나 참고 게시물 링크를 넣으면, 서버가 백그라운드에서
 *   참고 게시물 읽기 → 요청에 맞춰 새로 수집(15~25분) → 모아 둔 데이터 + 새로 수집한 사람 중 요청에 정확히 맞는 사람 고르기 → 모자라면 '더 찾아보기'
 * 를 진행한다. 화면은 진행 상황 · 예상 시간을 보여 주고, 다 되면 순위(평소 반응) 순으로 결과를 보여 준다.
 * 화면을 닫아도 서버에서 계속 진행되고, 최근 요청 목록에서 다시 열 수 있다.
 */

type Category = { key: string; label: string; market?: string; platform?: string };
type Listup = {
  id: number;
  status: 'queued' | 'reading' | 'searching' | 'collecting' | 'finalizing' | 'done' | 'failed';
  category: string;
  brief: string;
  postUrl: string;
  want: number;
  found: number;
  note: string;
  etaSeconds: number;
  canMore?: boolean;
  createdAt: string;
  jobs?: string[];
  otherTiers?: Record<string, number>;
  profiles?: any[];
  postsPending?: boolean;
  locked?: boolean;
};

const REGIONS: { key: string; label: string }[] = [
  { key: 'kr', label: '한국' },
  { key: 'jp', label: '일본' },
  { key: 'en', label: '영어권' },
  { key: 'sea', label: '동남아' },
];
const BASES: { key: string; label: string }[] = [
  { key: 'beauty', label: '뷰티' },
  { key: 'fashion', label: '패션' },
  { key: 'living', label: '홈·리빙' },
];
const TIERS: { key: string; label: string; range: string }[] = [
  { key: 'nano', label: '나노', range: '1천~1만' },
  { key: 'micro', label: '마이크로', range: '1만~10만' },
  { key: 'macro', label: '매크로', range: '10만~50만' },
  { key: 'mega', label: '메가', range: '50만 이상' },
];
const EXAMPLES = [
  '약사 인플루언서 10명 찾아줘',
  '30대 직장인 여성 대상 데일리 출근룩 브랜드예요. 깔끔하고 미니멀한 코디를 올리는 분이면 좋겠어요.',
  '민감성 피부용 진정 앰플을 솔직하게 리뷰해 줄 크리에이터를 찾아요.',
];
const STEPS: { key: Listup['status']; label: string }[] = [
  { key: 'reading', label: '참고 게시물 읽기' },
  { key: 'searching', label: '검색어 만들기' },
  { key: 'collecting', label: '새 인플루언서 수집' },
  { key: 'finalizing', label: '맞는 인플루언서 고르기' },
];
const STATUS_LABEL: Record<Listup['status'], string> = {
  queued: '시작하는 중',
  reading: '참고 게시물 읽는 중',
  searching: '검색어 만드는 중',
  collecting: '새로 수집하는 중',
  finalizing: '맞는 인플루언서 고르는 중',
  done: '완료',
  failed: '실패',
};

const baseOf = (key: string) => (key.includes('_') ? key.split('_').pop() || key : key);
const active = (s?: string) => !!s && s !== 'done' && s !== 'failed';
const etaText = (sec: number) => (sec >= 90 ? `약 ${Math.ceil(sec / 60)}분` : sec > 0 ? '1분 안쪽' : '곧');
const LAST_KEY = 'picks_ai_listup_last';

/** 홈에서 문장만 적고 보낸 요청: 글에서 지역 · 플랫폼 · 분야 · 규모를 어림한다(화면에서 바꿀 수 있다). */
function guessFilters(text: string) {
  const t = text.toLowerCase();
  const region = /일본|japan/.test(t) ? 'jp' : /영어권|미국|영국|글로벌|영어/.test(t) ? 'en' : /동남아|베트남|태국/.test(t) ? 'sea' : 'kr';
  const platform: 'instagram' | 'tiktok' = /틱톡|tiktok/.test(t) ? 'tiktok' : 'instagram';
  const base = /패션|코디|옷|룩|가방|신발|ootd/.test(t) ? 'fashion' : /리빙|살림|인테리어|주방|요리|집|육아|가전|홈/.test(t) ? 'living' : 'beauty';
  const named = TIERS.filter((x) => t.includes(x.label));
  return { region, platform, base, tiers: named.length ? named.map((x) => x.key) : ['nano', 'micro', 'macro'] };
}

const AiInfluencerListup: React.FC<{ token?: string; initialBrief?: string; initialPostUrl?: string; autoStart?: boolean ; onUpgrade?: () => void }> = ({ token, initialBrief, initialPostUrl, autoStart , onUpgrade }) => {
  const guessed = useMemo(() => guessFilters(`${initialBrief || ''}`), [initialBrief]);
  const [cats, setCats] = useState<Category[]>([]);
  const [region, setRegion] = useState(autoStart ? guessed.region : 'kr');
  const [platform, setPlatform] = useState<'instagram' | 'tiktok'>(autoStart ? (/tiktok\.com/i.test(initialPostUrl || '') ? 'tiktok' : guessed.platform) : 'instagram');
  const [base, setBase] = useState(autoStart ? guessed.base : 'beauty');
  const [tiers, setTiers] = useState<string[]>(autoStart ? guessed.tiers : ['nano', 'micro', 'macro']);
  const [count, setCount] = useState(10);
  const [brief, setBrief] = useState(initialBrief || '');
  const [postUrl, setPostUrl] = useState(initialPostUrl || '');
  const autoDone = React.useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState<Listup | null>(null);
  const [recent, setRecent] = useState<Listup[]>([]);
  const [credits, setCredits] = useState<{ balance: number | null; periodEnd?: string | null; costs?: { perInfluencer: number; postRead: number; moreRound: number } } | null>(null);
  const loadCredits = useCallback(async () => {
    const res = await apiService.getBrandCredits(token);
    if (!res.error) setCredits(res);
  }, [token]);
  useEffect(() => { void loadCredits(); }, [loadCredits]);
  const doneStatus = current?.status;
  useEffect(() => { if (doneStatus === 'done' || doneStatus === 'failed') void loadCredits(); }, [doneStatus, loadCredits]);

  const loadRecent = useCallback(async () => {
    const res = await apiService.getAiListup(undefined, token);
    if (!res.error) setRecent(res.listups || []);
  }, [token]);

  const open = useCallback(async (id: number) => {
    const res = await apiService.getAiListup(id, token);
    if (res.error) return;
    setCurrent(res.listup);
    try { localStorage.setItem(LAST_KEY, String(id)); } catch { /* 저장 못 해도 괜찮다 */ }
  }, [token]);

  useEffect(() => {
    void apiService.getInfluencerDiscovery(token).then((res) => {
      if (res?.error) return setError(res.error);
      setCats(res?.categories || []);
    });
    void loadRecent();
    let last = 0;
    try { last = Number(localStorage.getItem(LAST_KEY) || 0); } catch { last = 0; }
    if (last && !autoStart) void open(last);
  }, [token, loadRecent, open, autoStart]);

  // 진행 중이면 5초마다 상태를 다시 읽는다.
  useEffect(() => {
    if (!current || !active(current.status)) return;
    const t = window.setInterval(async () => {
      const res = await apiService.getAiListup(current.id, token);
      if (res.error) return;
      setCurrent(res.listup);
      if (!active(res.listup.status)) void loadRecent();
    }, 5000);
    return () => window.clearInterval(t);
  }, [current, token, loadRecent]);

  // 다 끝났지만 게시물 썸네일을 아직 준비 중이면 15초마다 다시 읽는다(최대 10분).
  useEffect(() => {
    if (!current || active(current.status) || !current.postsPending) return;
    const started = Date.now();
    const t = window.setInterval(async () => {
      if (Date.now() - started > 600_000) return window.clearInterval(t);
      const res = await apiService.getAiListup(current.id, token);
      if (!res.error) setCurrent(res.listup);
    }, 15000);
    return () => window.clearInterval(t);
  }, [current, token]);

  const category = useMemo(
    () => cats.find((c) => (c.market || 'kr') === region && (c.platform || 'instagram') === platform && baseOf(c.key) === base) || null,
    [cats, region, platform, base],
  );
  const hasTikTok = cats.some((c) => (c.market || 'kr') === region && c.platform === 'tiktok');
  const hasInstagram = cats.some((c) => (c.market || 'kr') === region && (c.platform || 'instagram') === 'instagram');
  const tiered = region === 'kr' && platform === 'instagram';

  useEffect(() => {
    if (platform === 'tiktok' && !hasTikTok && hasInstagram) setPlatform('instagram');
    if (platform === 'instagram' && !hasInstagram && hasTikTok) setPlatform('tiktok');
  }, [platform, hasTikTok, hasInstagram]);
  useEffect(() => {
    if (/tiktok\.com/i.test(postUrl) && hasTikTok) setPlatform('tiktok');
    if (/instagram\.com/i.test(postUrl) && hasInstagram) setPlatform('instagram');
  }, [postUrl, hasTikTok, hasInstagram]);

  // 홈에서 보낸 요청은 카테고리를 불러오는 대로 바로 시작한다.
  useEffect(() => {
    if (!autoStart || autoDone.current || !cats.length) return;
    autoDone.current = true;
    void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, cats.length, category]);

  const toggleTier = (k: string) => setTiers((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!category) return setError('이 조건의 인플루언서 데이터가 아직 없어요. 다른 지역이나 분야를 골라 주세요.');
    if (brief.trim().length < 2 && !postUrl.trim()) return setError('원하는 인플루언서를 적거나 참고 게시물 링크를 넣어 주세요.');
    if (tiered && !tiers.length) return setError('팔로워 규모를 하나 이상 골라 주세요.');
    setError('');
    setBusy(true);
    const res = await apiService.aiInfluencerListup({ category: category.key, tiers: tiered ? tiers : [], brief: brief.trim(), postUrl: postUrl.trim(), count }, token);
    setBusy(false);
    void loadCredits();
    if (res.error) return setError(res.error);
    setCurrent(res.listup);
    try { localStorage.setItem(LAST_KEY, String(res.listup.id)); } catch { /* 저장 못 해도 괜찮다 */ }
    void loadRecent();
  };

  const findMore = async () => {
    if (!current) return;
    setBusy(true);
    const res = await apiService.influencerDiscoveryAction({ action: 'listupMore', id: current.id }, token);
    setBusy(false);
    void loadCredits();
    if (res.error) return setError(res.error);
    setCurrent(res.listup);
  };

  const chip = (on: boolean) =>
    `rounded-full px-4 py-1.5 text-sm font-semibold transition ${on ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`;
  const stepIndex = current ? STEPS.findIndex((s) => s.key === (current.status === 'queued' ? 'reading' : current.status)) : -1;
  const steps = current?.postUrl ? STEPS : STEPS.slice(1);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
          <Sparkles className="h-6 w-6 text-violet-500" /> AI 인플루언서 리스트업
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          원하는 인플루언서를 적거나 참고할 게시물 링크를 넣으세요. 조건에 정확히 맞는 인플루언서만 골라 반응 좋은 순서로 보여 드려요. 요청할 때마다 인스타그램 · 틱톡에서 새로 수집하고, 픽스폴리오가 모아 둔 데이터와 합쳐서 가장 잘 맞는 인플루언서를 골라요(15~25분). 모자라면 "더 찾아보기"로 한 번 더 수집할 수 있어요.
        </p>
      </div>

      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 md:p-6">
        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-900">어떤 인플루언서를 찾으세요?</label>
          <textarea
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            rows={3}
            maxLength={600}
            placeholder="예: 약사 인플루언서 10명 찾아줘 / 30대 직장인 대상 출근룩을 올리는 분"
            className="w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-slate-400"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {EXAMPLES.map((x) => (
              <button key={x} type="button" onClick={() => setBrief(x)} className="max-w-full truncate rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 hover:bg-slate-200">
                {x}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-900">참고 게시물 링크 <span className="font-normal text-slate-400">(선택 · 이런 콘텐츠를 올리는 인플루언서 찾기)</span></label>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:border-slate-400">
            <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              value={postUrl}
              onChange={(e) => setPostUrl(e.target.value)}
              placeholder="https://www.instagram.com/reel/... 또는 틱톡 영상 링크"
              className="w-full py-2.5 text-sm outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="mb-2 text-sm font-semibold text-slate-900">지역</div>
            <div className="flex flex-wrap gap-2">
              {REGIONS.filter((r) => cats.some((c) => (c.market || 'kr') === r.key)).map((r) => (
                <button key={r.key} type="button" onClick={() => setRegion(r.key)} className={chip(region === r.key)}>{r.label}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-slate-900">플랫폼</div>
            <div className="flex flex-wrap gap-2">
              {hasInstagram && <button type="button" onClick={() => setPlatform('instagram')} className={chip(platform === 'instagram')}>인스타그램</button>}
              {hasTikTok && <button type="button" onClick={() => setPlatform('tiktok')} className={chip(platform === 'tiktok')}>틱톡</button>}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-slate-900">분야</div>
            <div className="flex flex-wrap gap-2">
              {BASES.map((b) => (
                <button key={b.key} type="button" onClick={() => setBase(b.key)} className={chip(base === b.key)}>{b.label}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold text-slate-900">팔로워 규모</div>
            {tiered ? (
              <div className="flex flex-wrap gap-2">
                {TIERS.map((t) => (
                  <button key={t.key} type="button" onClick={() => toggleTier(t.key)} className={chip(tiers.includes(t.key))} title={`팔로워 ${t.range}`}>
                    {t.label} <span className="text-xs opacity-60">{t.range}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-1.5 text-sm text-slate-500">팔로워 1천~50만</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {[10, 20, 30].map((n) => (
              <button key={n} type="button" onClick={() => setCount(n)} className={`rounded-lg px-3.5 py-1.5 text-sm ${count === n ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                {n}명
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-400">글에 "10명"처럼 적으면 그 인원으로 찾아요</span>
          {credits && credits.balance !== null && credits.costs && (
            <span className="text-xs text-slate-500">
              남은 크레딧 <b className="text-slate-900">{credits.balance.toLocaleString()}</b> · {count}명 찾기 최대 {(credits.costs.moreRound || 0) + count * credits.costs.perInfluencer + (postUrl.trim() ? credits.costs.postRead : 0)} (수집 {credits.costs.moreRound || 0} + 찾은 인원만큼만 차감)
            </span>
          )}
          <button
            type="submit"
            disabled={busy}
            className="ml-auto inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-violet-500 disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            {busy ? '요청하는 중…' : 'AI로 리스트업'}
          </button>
        </div>
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      </form>

      {current && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{current.brief || '참고 게시물과 비슷한 인플루언서'}</p>
                {current.postUrl && <a href={current.postUrl} target="_blank" rel="noreferrer" className="block truncate text-xs text-blue-600 hover:underline">{current.postUrl}</a>}
              </div>
              <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${current.status === 'done' ? 'bg-emerald-50 text-emerald-700' : current.status === 'failed' ? 'bg-red-50 text-red-700' : 'bg-violet-50 text-violet-700'}`}>
                {STATUS_LABEL[current.status]}{active(current.status) ? ` · 남은 시간 ${etaText(current.etaSeconds)}` : ''}
              </span>
            </div>
            {active(current.status) && (
              <>
                <ol className="mt-4 grid gap-2 md:grid-cols-4">
                  {steps.map((s) => {
                    const idx = STEPS.findIndex((x) => x.key === s.key);
                    const state = idx < stepIndex ? 'done' : idx === stepIndex ? 'now' : 'todo';
                    return (
                      <li key={s.key} className={`rounded-lg px-3 py-2 text-xs ${state === 'now' ? 'bg-violet-600 font-semibold text-white' : state === 'done' ? 'bg-violet-50 text-violet-700' : 'bg-slate-50 text-slate-400'}`}>
                        {state === 'done' ? '✓ ' : ''}{s.label}
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-3 text-xs text-slate-500">
                  {current.status === 'collecting'
                    ? '인스타그램 · 틱톡에서 새 인플루언서를 모으고 AI가 확인하는 중이에요. 보통 15~25분 걸려요. 이 화면을 닫아도 계속 진행되고, 아래 최근 요청에서 다시 열 수 있어요.'
                    : current.status === 'finalizing'
                      ? '모아 둔 데이터와 새로 수집한 인플루언서를 합쳐서 요청에 정확히 맞는 사람을 AI가 고르는 중이에요. 보통 1~2분 걸려요.'
                      : '요청에 맞는 검색어와 해시태그를 만드는 중이에요. 곧 새로 수집을 시작해요.'}
                </p>
              </>
            )}
            {current.note && <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">{current.note}</p>}
            {current.status === 'done' && current.canMore && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-violet-100 bg-violet-50/60 px-4 py-3">
                <p className="flex-1 text-sm text-violet-900">조건에 맞는 인플루언서를 새로 수집해서 더 찾아볼까요? 15~25분 걸려요. 창을 닫아도 계속 진행돼요.{credits?.costs?.moreRound ? ` 새로 수집할 때마다 ${credits.costs.moreRound} 크레딧이 기본으로 차감되고, 찾은 인원은 1명당 ${credits.costs.perInfluencer} 크레딧이에요.` : ''}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void findMore()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4" /> 더 찾아보기{credits?.costs && current ? ` (최대 ${(credits.costs.moreRound || 0) + Math.max(0, (current.want || 0) - (current.found || 0)) * credits.costs.perInfluencer} 크레딧)` : ''}
                </button>
              </div>
            )}
            {(current.jobs || []).length > 0 && (
              <p className="mt-3 rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-800">
                직업이 <b>{(current.jobs || []).join(' · ')}</b>(으)로 확인된 인플루언서만 골랐어요.
                {Object.keys(current.otherTiers || {}).length > 0 && (
                  <> 고르지 않은 팔로워 규모에도 있어요: {TIERS.filter((t) => (current.otherTiers || {})[t.key]).map((t) => `${t.label} ${(current.otherTiers || {})[t.key]}명`).join(' · ')}</>
                )}
              </p>
            )}
          </div>

          {current.locked && (current.profiles || []).length > 0 && <LockBanner onUpgrade={onUpgrade} what="추천 인플루언서" />}
          {(current.profiles || []).length > 0 && (
            <>
              <h3 className="text-lg font-bold text-slate-900">
                {active(current.status) ? `지금까지 찾은 ${current.profiles?.length}명` : `추천 ${current.profiles?.length}명`}
                <span className="ml-2 text-sm font-normal text-slate-400">요청에 정확히 맞는 순 → 평소 반응 순</span>
              </h3>
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {(current.profiles || []).map((p) => {
                  const tt = String(p.username).startsWith('tt:');
                  const handle = String(p.username).replace(/^tt:/, '');
                  const posts: any[] = Array.isArray(p.posts) ? p.posts : [];
                  return (
                    <div key={p.username} className="group flex flex-col gap-4 border-b border-slate-100 px-4 py-4 last:border-b-0 lg:flex-row lg:items-center lg:gap-6 lg:px-5">
                      <div className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-50 text-xs font-bold text-violet-700">{p.rank}</span>
                        {p.masked ? <LockedAvatar mosaic={(p as any).avatarMosaic} /> : <Avatar username={p.username} />}
                        <div className="min-w-0 flex-1">
                          {p.masked ? (
                            <LockedName />
                          ) : (
                            <>
                              <div className="flex min-w-0 items-center gap-1.5">
                                <a href={tt ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}/`} target="_blank" rel="noreferrer" className="truncate font-semibold text-slate-900 hover:text-blue-600">
                                  {p.fullName || handle}
                                </a>
                                {p.isVerified && <span className="text-xs text-blue-500" title="인증 계정">✓</span>}
                                <ExternalLink className="h-3 w-3 shrink-0 text-slate-300" />
                              </div>
                              <div className="truncate text-xs text-slate-400">@{handle}</div>
                            </>
                          )}
                          {p.reason
                            ? <p className="mt-1 text-[13px] font-medium text-violet-700">{p.reason}</p>
                            : p.ai?.summary && <p className="mt-1 line-clamp-1 text-[13px] text-slate-600">{p.ai.summary}</p>}
                          {p.ai && (p.ai.jobs?.length > 0 || p.ai.tags?.length > 0) && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {(p.ai.jobs || []).map((j: string) => <span key={`j${j}`} className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">{j}</span>)}
                              {(p.ai.tags || []).slice(0, 4).map((t: string) => <span key={`t${t}`} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{t}</span>)}
                            </div>
                          )}
                          <div className="mt-3 grid max-w-[360px] grid-cols-4 gap-3">
                            <Stat label="팔로워" value={compact(p.followers)} />
                            <Stat label="평균 조회수" value={p.avgViews ? compact(p.avgViews) : '-'} />
                            <Stat label="평균 좋아요" value={compact(p.avgLikes)} />
                            <Stat label="평균 댓글" value={compact(p.avgComments)} />
                          </div>
                        </div>
                      </div>
                      {!tt && (
                        <div className="grid shrink-0 grid-cols-3 gap-2 pl-10 sm:max-w-[380px] lg:w-[348px] lg:pl-0">
                          {[0, 1, 2].map((i) => {
                            const x = posts[i];
                            if (!x) {
                              return (
                                <div key={i} className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-slate-50 text-[11px] text-slate-300 ring-1 ring-slate-100">
                                  {current.postsPending ? <span className="absolute inset-0 animate-pulse bg-slate-100" /> : '게시물 없음'}
                                </div>
                              );
                            }
                            const body = (
                              <>
                                {x.thumb ? <ReelPreview code={x.code} video={x.video} /> : p.masked ? <LockedThumb seed={p.rank + i} mosaic={(x as any).mosaic} /> : <span className={`absolute inset-0 bg-slate-100 ${x.pending || current.postsPending ? 'animate-pulse' : ''}`} />}
                                <ReelStats size="sm" views={x.views} likes={x.likes} likesHidden={x.likesHidden} comments={x.comments} rough={p.masked} />
                              </>
                            );
                            return x.url ? (
                              <a key={x.code} href={x.url} target="_blank" rel="noreferrer" className="relative block aspect-[3/4] overflow-hidden rounded-lg bg-slate-100">{body}</a>
                            ) : (
                              <div key={x.code} className="relative aspect-[3/4] overflow-hidden rounded-lg bg-slate-100">{body}</div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {current.status === 'done' && (current.profiles || []).length === 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-16 text-center text-sm text-slate-400">조건에 정확히 맞는 인플루언서를 찾지 못했어요. 팔로워 규모나 분야를 넓혀 보세요.</div>
          )}
        </div>
      )}

      {recent.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">최근 요청</h3>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {recent.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void open(r.id)}
                className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50 ${current?.id === r.id ? 'bg-violet-50/50' : ''}`}
              >
                <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{r.brief || r.postUrl}</span>
                <span className="shrink-0 text-xs text-slate-400">{r.found}/{r.want}명</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.status === 'done' ? 'bg-emerald-50 text-emerald-700' : r.status === 'failed' ? 'bg-red-50 text-red-700' : 'bg-violet-50 text-violet-700'}`}>
                  {STATUS_LABEL[r.status]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default AiInfluencerListup;
