import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ExternalLink, Flag, Globe2, Play, Plus, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { apiService } from '../../services/apiService';
import { PlatformMark } from '../PlatformLogo';
import { LockBanner, LockedAvatar, LockedName, ReelPreview, ReelStats, TeaserMore } from '../DiscoveryMedia';

/**
 * 인플루언서 발굴 — 카테고리별 등급 TOP 100 (운영자 콘솔).
 *
 * 카테고리마다 해시태그를 등록하고 "수집 실행"을 누르면, 그 해시태그의 최근 릴스 작성자를 모아
 * 공개 프로필 지표(팔로워 · 최근 게시물 반응 · 릴스 조회수)로 등급과 점수를 매긴다. 수집은 몇 분
 * 걸리며, 화면을 닫아도 서버에서 끝까지 진행된다.
 */

type Tier = { key: string; label: string; min: number; max: number; limit?: number; range?: string };
type Category = { key: string; label: string; hashtags: string[]; keywords: string[]; counts: Record<string, number>; platform?: string; market?: string; tiers?: Tier[] };

/** 화면 구분: 한국 인스타 / 해외 인스타 / 해외 틱톡. */
type Section = 'kr' | 'global' | 'tiktok';
const SECTIONS: { key: Section; label: string; sub: string }[] = [
  { key: 'kr', label: '한국', sub: '인스타그램 · 팔로워 규모별' },
  { key: 'global', label: '해외', sub: '인스타그램 · 일본 · 영어권' },
  { key: 'tiktok', label: '틱톡', sub: '틱톡 · 영어권 · 동남아' },
];
/** 틱톡은 틱톡 로고(글자색을 따르는 단색 마크). */
const TikTokIcon: React.FC<{ className?: string; strokeWidth?: number }> = () => <PlatformMark platform="tiktok" size={15} />;
const SECTION_ICON: Record<Section, React.ComponentType<{ className?: string; strokeWidth?: number }>> = { kr: Flag, global: Globe2, tiktok: TikTokIcon };
const REGION_LABEL: Record<string, string> = { jp: '일본', en: '영어권', sea: '동남아' };
const BASE_LABEL: Record<string, string> = { beauty: '뷰티', fashion: '패션', living: '홈·리빙' };
const sectionOf = (c: Category): Section => (c.platform === 'tiktok' ? 'tiktok' : (c.market || 'kr') === 'kr' ? 'kr' : 'global');
const baseOf = (c: Category) => (c.key.includes('_') ? c.key.split('_').pop() || c.key : c.key);
const baseLabel = (c: Category) => BASE_LABEL[baseOf(c)] || c.label;
type Run = {
  id: number;
  category: string;
  stage: 'hashtags' | 'profiles' | 'classify' | 'done' | 'failed';
  hashtags: string[];
  keywords: string[];
  resultsLimit: number;
  stats: Record<string, any>;
  error: string;
  createdAt: string;
  finishedAt: string | null;
};

const STAGE_LABEL: Record<Run['stage'], string> = {
  hashtags: '릴스 수집 중 (검색 · 해시태그)',
  profiles: '작성자 프로필 수집 중',
  classify: 'AI 분류 중',
  done: '완료',
  failed: '실패',
};
const STAGE_STYLE: Record<Run['stage'], string> = {
  hashtags: 'bg-amber-100 text-amber-700',
  profiles: 'bg-amber-100 text-amber-700',
  classify: 'bg-violet-100 text-violet-700',
  done: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
};

export const compact = (n: number) => {
  if (!n) return '0';
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}만`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}천`;
  return String(Math.round(n));
};
const when = (v: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const tierRange = (t: Tier) => t.range || (t.max >= 100_000_000 ? `${compact(t.min)} 이상` : `${compact(t.min)}~${compact(t.max)}`);
const isActive = (r: Run) => r.stage === 'hashtags' || r.stage === 'profiles' || r.stage === 'classify';

/** 프로필 사진. 인스타 사진 주소는 다른 사이트에서 바로 못 쓰고 며칠 뒤 만료돼서, 서버가 받아 둔 사본을 쓴다. */
export const Avatar: React.FC<{ username: string; eager?: boolean }> = ({ username, eager }) => {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-100 to-slate-200 text-base font-bold uppercase text-slate-400">
        {username.slice(0, 1)}
      </span>
    );
  }
  return (
    <img
      src={`/api/discovery-avatar?u=${encodeURIComponent(username)}`}
      alt=""
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
      className="h-14 w-14 shrink-0 rounded-full bg-slate-100 object-cover ring-2 ring-white shadow-sm"
    />
  );
};

export const Stat: React.FC<{ label: string; value: string; hint?: string; href?: string }> = ({ label, value, hint, href }) => (
  <div className="min-w-0" title={hint}>
    <div className="text-[11px] text-slate-400">{label}</div>
    {href && value !== '-'
      ? <a href={href} target="_blank" rel="noreferrer" className="block truncate text-[15px] font-semibold tabular-nums text-blue-600 hover:underline">{value}</a>
      : <div className="truncate text-[15px] font-semibold tabular-nums text-slate-900">{value}</div>}
  </div>
);

/** 1~3위 배지 색. */
const rankStyle = (r: number) =>
  r === 1 ? 'bg-amber-400 text-white' : r === 2 ? 'bg-slate-400 text-white' : r === 3 ? 'bg-orange-400 text-white' : 'bg-slate-100 text-slate-600';

/**
 * mode: operator(기본) — 순위 + 운영 도구(수집 · 검색어 · 주간 갱신). brand — 순위만(브랜드 대시보드용).
 */

type ReelPost = { code: string; url: string; views: number; likes: number | null; likesHidden: boolean; comments: number; isAd: boolean; thumb: boolean; video: boolean; postedAt: string | null };

const reelAgo = (v: string | null) => {
  const t = v ? Date.parse(v) : NaN;
  if (!Number.isFinite(t)) return '';
  const d = Math.floor((Date.now() - t) / 86_400_000);
  return d <= 0 ? '오늘' : `${d}일 전`;
};

/** 랭킹에서 인플루언서를 펼치면 최근 60일 릴스 중 반응 좋은 6편. */
const InfluencerReels: React.FC<{ username: string }> = ({ username }) => {
  const [posts, setPosts] = useState<ReelPost[] | null>(null);
  useEffect(() => {
    let live = true;
    void apiService.getInfluencerReels(username).then((res) => { if (live) setPosts(res.posts || []); });
    return () => { live = false; };
  }, [username]);
  if (!posts) return <p className="py-8 text-center text-sm text-slate-400">불러오는 중…</p>;
  if (!posts.length) return <p className="py-8 text-center text-sm text-slate-400">최근 60일 릴스가 아직 없어요.</p>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {posts.map((p) => (
        <a key={p.code} href={p.url} target="_blank" rel="noreferrer" className="group block">
          <span className="relative block aspect-[9/16] overflow-hidden rounded-xl bg-slate-100">
            {p.thumb ? <ReelPreview code={p.code} video={p.video} /> : <span className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">미리보기 준비 중</span>}
            {p.isAd && <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">광고</span>}
            <ReelStats views={p.views || null} likes={p.likes} likesHidden={p.likesHidden} comments={p.comments} />
          </span>
          <span className="mt-1.5 block text-[11px] text-slate-400">{reelAgo(p.postedAt)}</span>
        </a>
      ))}
    </div>
  );
};

const AdminInfluencerDiscovery: React.FC<{ token: string; mode?: 'operator' | 'brand'; onUpgrade?: () => void; initialRanking?: Promise<any> }> = ({ token, mode = 'operator', onUpgrade, initialRanking }) => {
  const [toolsOpen, setToolsOpen] = useState(false);
  const [data, setData] = useState<{ configured: boolean; locked?: boolean; ai: string; weekly?: { enabled: boolean; resultsLimit: number }; tiers: Tier[]; limits: number[]; categories: Category[]; runs: Run[] } | null>(null);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('');
  const [tier, setTier] = useState('micro');
  const [profiles, setProfiles] = useState<any[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [limit, setLimit] = useState(30);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ key: string; label: string; keywords: string; hashtags: string } | null>(null);
  const [excludeAsk, setExcludeAsk] = useState('');
  const [openRow, setOpenRow] = useState('');
  const [toast, setToast] = useState('');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const view = 'week' as const;
  const [sort, setSort] = useState<'score' | 'views' | 'comments'>('score');
  useEffect(() => { setOpenRow(''); }, [category, tier, sort]);
  const [meta, setMeta] = useState<{ view: string; weekStart?: string; pool?: number; hasPrev?: boolean }>({ view: 'live' });

  const notify = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(''), 3200);
  };

  const load = useCallback(async () => {
    const res = await apiService.getInfluencerDiscovery(token);
    if (res.error) return setError(res.error);
    setError('');
    setData(res);
    setCategory((cur) => cur || res.categories?.[0]?.key || '');
  }, [token]);

  const cat = data?.categories.find((c) => c.key === category) || null;
  const tiers = cat?.tiers || data?.tiers || [];
  const activeTier = !tiers.length || tiers.some(t => t.key === tier)
    ? tier
    : tiers.find(t => t.key === 'micro')?.key || tiers[0].key;

  useEffect(() => {
    if (activeTier !== tier) setTier(activeTier);
  }, [activeTier, tier]);

  const [hiddenCount, setHiddenCount] = useState(0);
  const loadListRequest = React.useRef<AbortController | null>(null);
  const fromStartup = React.useRef<{ category: string; tier: string } | null>(null);
  const listCriteria = React.useRef({ category, tier: activeTier, token, q, view, sort });
  listCriteria.current = { category, tier: activeTier, token, q, view, sort };

  const showRank = useCallback((res: any) => {
    setProfiles(res?.profiles || []);
    setHiddenCount(Number(res?.hiddenCount || 0));
    setMeta({ view: res?.view || 'live', weekStart: res?.weekStart, pool: res?.pool, hasPrev: res?.hasPrev });
  }, []);

  const loadInitial = useCallback(async (signal?: AbortSignal, ready?: Promise<any>) => {
    const res = await (ready || apiService.getInfluencerRankStart(token, signal));
    if (signal?.aborted) return;
    if (!res.catalog || res.error) {
      setError(res.error || '랭킹을 불러오지 못했어요.');
      return;
    }
    fromStartup.current = res.category ? { category: res.category, tier: res.tier } : null;
    setError('');
    setData(res.catalog);
    setTier(res.tier);
    setCategory(res.category);
    showRank(res.ranking);
  }, [token, showRank]);
  const loadList = useCallback(async () => {
    const current = listCriteria.current;
    if (!current.category) return;
    loadListRequest.current?.abort();
    const controller = new AbortController();
    loadListRequest.current = controller;
    setListLoading(true);
    const res = await apiService.getInfluencerDiscoveryTop(current.category, current.tier, current.token, current.q, current.view, current.sort, { signal: controller.signal });
    if (controller.signal.aborted) return;
    setListLoading(false);
    if (res.error) return setError(res.error);
    showRank(res);
    if (typeof res.locked === 'boolean' && mode === 'brand') {
      setData(current => current && current.locked !== res.locked ? { ...current, locked: res.locked } : current);
    }
  }, [mode, showRank]);

  const saveWeekly = async (patch: { enabled?: boolean; resultsLimit?: number }) => {
    const res = await apiService.influencerDiscoveryAction({ action: 'weeklySettings', ...patch }, token);
    if (res.error) return setError(res.error);
    setData((d) => (d ? { ...d, weekly: res.weekly } : d));
    notify('저장했어요.');
  };

  const publishNow = async () => {
    setBusy(true);
    const res = await apiService.influencerDiscoveryAction({ action: 'publishNow' }, token);
    setBusy(false);
    if (res.error) return setError(res.error);
    notify('지금 데이터로 이번 주 순위를 확정했어요.');
    void loadList();
  };

  // 브랜드들이 리스트업에서 찾았지만 모자랐던 조건(정기 수집 때 함께 모은다).
  const [demands, setDemands] = useState<{ category: string; pending: number }[]>([]);
  const loadDemands = useCallback(async () => {
    if (mode !== 'operator') return;
    const res = await apiService.influencerDiscoveryAction({ action: 'demandSummary' }, token);
    if (!res.error) setDemands(res.demands || []);
  }, [mode, token]);
  const collectDemandsNow = async () => {
    setBusy(true);
    const res = await apiService.influencerDiscoveryAction({ action: 'demandCollect' }, token);
    setBusy(false);
    if (res.error) return setError(res.error);
    notify(res.started?.length ? `쌓인 조건으로 수집 ${res.started.length}건을 시작했어요.` : '모을 조건이 없어요.');
    void loadDemands();
    void load();
  };

  useEffect(() => {
    if (mode === 'operator') {
      void load();
      return;
    }
    const controller = new AbortController();
    void loadInitial(controller.signal, initialRanking);
    return () => controller.abort();
  }, [load, loadInitial, mode, initialRanking]);
  useEffect(() => {
    const initial = fromStartup.current;
    if (initial?.category === category && initial.tier === activeTier && !q && sort === 'score') {
      fromStartup.current = null;
      return;
    }
    void loadList();
    return () => loadListRequest.current?.abort();
  }, [loadList, category, activeTier, token, q, view, sort]);
  useEffect(() => { void loadDemands(); }, [loadDemands]);

  const active = useMemo(() => (data?.runs || []).some(isActive), [data]);

  // 수집이 진행 중이면 20초마다 서버에 다음 단계로 넘기라고 한 뒤 상태를 다시 읽는다.
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(async () => {
      const before = (data?.runs || []).filter(isActive).map((r) => r.id);
      await apiService.influencerDiscoveryAction({ action: 'advance' }, token);
      const res = await apiService.getInfluencerDiscovery(token);
      if (res.error) return;
      setData(res);
      const finished = (res.runs || []).some((r: Run) => before.includes(r.id) && (r.stage === 'done' || r.stage === 'failed'));
      if (finished) void loadList();
    }, 20_000);
    return () => window.clearInterval(t);
  }, [active, data, token, loadList]);

  const catRuns = (data?.runs || []).filter((r) => r.category === category).slice(0, 5);
  const catActive = catRuns.some(isActive);

  const run = async () => {
    if (!cat) return;
    setBusy(true);
    const res = await apiService.influencerDiscoveryAction({ action: 'run', category: cat.key, resultsLimit: limit }, token);
    setBusy(false);
    if (res.error) return setError(res.error);
    setError('');
    notify('수집을 시작했어요. 몇 분 뒤 결과가 채워져요.');
    void load();
  };

  const saveCategory = async () => {
    if (!editing) return;
    setBusy(true);
    const res = await apiService.influencerDiscoveryAction({ action: 'saveCategory', key: editing.key, label: editing.label, keywords: editing.keywords, hashtags: editing.hashtags }, token);
    setBusy(false);
    if (res.error) return setError(res.error);
    setError('');
    setEditing(null);
    setCategory(res.key || category);
    notify('저장했어요.');
    void load();
  };

  const exclude = async (username: string) => {
    const res = await apiService.influencerDiscoveryAction({ action: 'exclude', username }, token);
    setExcludeAsk('');
    if (res.error) return setError(res.error);
    setProfiles((prev) => prev.filter((p) => p.username !== username));
    notify(`@${username} 을(를) 목록에서 뺐어요.`);
    void load();
  };

  const operator = mode === 'operator';
  const cats = data?.categories || [];
  const section: Section = cat ? sectionOf(cat) : 'kr';
  const sectionCats = cats.filter((c) => sectionOf(c) === section);
  const regions = section === 'kr' ? [] : Array.from(new Set(sectionCats.map((c) => c.market || ''))).filter(Boolean);
  const region = cat?.market || '';
  const baseCats = section === 'kr' ? sectionCats : sectionCats.filter((c) => c.market === region);
  const pickSection = (sec: Section) => {
    const first = cats.find((c) => sectionOf(c) === sec && (!cat || baseOf(c) === baseOf(cat))) || cats.find((c) => sectionOf(c) === sec);
    if (first) { setCategory(first.key); setEditing(null); }
  };
  const pickRegion = (m: string) => {
    const next = sectionCats.find((c) => c.market === m && cat && baseOf(c) === baseOf(cat)) || sectionCats.find((c) => c.market === m);
    if (next) setCategory(next.key);
  };
  const tierList = cat ? (cat.tiers || data?.tiers || []) : [];
  const single = tierList.length === 1;
  const sectionTotal = (sec: Section) => cats.filter((c) => sectionOf(c) === sec).length;

  if (!data && !error) return <div className="py-16 text-center text-sm text-slate-400">불러오는 중…</div>;

  return (
    <div className="space-y-6">
      {toast && <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">{toast}</div>}
      {data?.locked && <LockBanner onUpgrade={onUpgrade} what="인플루언서" />}
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          {!data && (
            <button type="button" onClick={() => mode === 'brand' ? void loadInitial() : void load()} className="ml-auto shrink-0 font-semibold">
              다시 시도
            </button>
          )}
          <button type="button" onClick={() => setError('')} className="shrink-0 text-red-400 hover:text-red-600" aria-label="닫기"><X className="h-4 w-4" /></button>
        </div>
      )}
      {operator && data && !data.configured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          수집 업체 연결(APIFY_TOKEN)이 아직 적용되지 않았어요. Netlify 환경변수를 넣은 뒤 다시 배포하면 수집할 수 있어요.
        </div>
      )}

      {/* 머리말 */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">인플루언서 순위</h2>
        <p className="mt-1 text-sm text-slate-500">
          평소 반응(댓글 · 조회수 · 좋아요)이 꾸준히 좋은 순서예요
          {meta.view === 'week' && meta.weekStart ? ` · ${Number(String(meta.weekStart).slice(5, 7))}월 ${Number(String(meta.weekStart).slice(8, 10))}일 업데이트` : ''}
        </p>
      </div>

      {/* 1단: 한국 / 해외 / 틱톡 — 한 덩어리 세그먼트 버튼 + 고른 구분의 설명 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          {SECTIONS.filter((x) => sectionTotal(x.key) > 0).map((x) => {
            const Icon = SECTION_ICON[x.key];
            const on = section === x.key;
            return (
              <button
                key={x.key}
                type="button"
                onClick={() => pickSection(x.key)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm transition ${on ? 'bg-slate-900 font-semibold text-white shadow-sm' : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'}`}
              >
                <Icon className="h-4 w-4" strokeWidth={on ? 2.2 : 1.8} />
                {x.label}
              </button>
            );
          })}
        </div>
        <span className="text-xs text-slate-400">{SECTIONS.find((x) => x.key === section)?.sub}</span>
      </div>

      {/* 2단: 지역 · 분야 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {regions.length > 0 && (
          <div className="inline-flex rounded-full bg-slate-100 p-1">
            {regions.map((m) => (
              <button key={m} type="button" onClick={() => pickRegion(m)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${region === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {REGION_LABEL[m] || m}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {baseCats.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => { setCategory(c.key); setEditing(null); }}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${category === c.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}
            >
              {baseLabel(c)}
            </button>
          ))}
        </div>
      </div>

      {cat && (
        <div className="space-y-3">
          {/* 3단: 등급 · 검색 */}
          <div className="flex flex-wrap items-center gap-2">
            {single ? (
              <span className="text-sm text-slate-500"><b className="font-semibold text-slate-900">TOP {tierList[0].limit || 100}</b> · 팔로워 1천 이상</span>
            ) : (
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                {tierList.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTier(t.key)}
                    title={`팔로워 ${tierRange(t)}`}
                    className={`rounded-lg px-3.5 py-1.5 text-sm transition ${activeTier === t.key ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    {t.label} <span className="text-xs text-slate-400">{tierRange(t)}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="inline-flex rounded-xl bg-slate-100 p-1" role="group" aria-label="정렬">
              {([['score', '종합'], ['views', '조회수순'], ['comments', '댓글순']] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSort(k)}
                  aria-pressed={sort === k}
                  className={`rounded-lg px-3.5 py-1.5 text-sm transition ${sort === k ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); setQ(query.trim()); }} className="ml-auto flex items-center gap-1 rounded-lg bg-white px-2 ring-1 ring-slate-200">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                value={query}
                onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setQ(''); }}
                placeholder="직업 · 특징 검색 (예: 약사, 육아맘)"
                className="w-48 py-2 text-sm outline-none"
              />
            </form>
            <button type="button" onClick={() => { void load(); void loadList(); }} className="inline-flex items-center rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="새로고침">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          {/* 목록 */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {listLoading && profiles.length === 0 && <p className="px-4 py-16 text-center text-sm text-slate-400">불러오는 중…</p>}
            {!listLoading && profiles.length === 0 && (
              <p className="px-4 py-16 text-center text-sm text-slate-400">
                {q ? `'${q}'에 맞는 인플루언서가 없어요.` : '아직 순위가 준비되지 않았어요.'}
              </p>
            )}
            {profiles.map((p, index) => {
              const tt = p.username.startsWith('tt:');
              const handle = p.username.replace(/^tt:/, '');
              const canOpen = !p.masked && !tt;
              const isOpen = canOpen && openRow === p.username;
              return (
                <div key={p.username} className="border-b border-slate-100 last:border-b-0">
                <div
                  className={`group flex flex-col gap-3 px-4 py-4 hover:bg-slate-50/70 md:flex-row md:items-center md:gap-5 md:px-5 ${canOpen ? 'cursor-pointer' : ''}`}
                  aria-expanded={canOpen ? isOpen : undefined}
                  role={canOpen ? 'button' : undefined}
                  tabIndex={canOpen ? 0 : undefined}
                  onClick={(e) => {
                    if (!canOpen || (e.target as HTMLElement).closest('a, button')) return;
                    setOpenRow(isOpen ? '' : p.username);
                  }}
                  onKeyDown={(e) => {
                    if (!canOpen || (e.key !== 'Enter' && e.key !== ' ') || e.target !== e.currentTarget) return;
                    e.preventDefault();
                    setOpenRow(isOpen ? '' : p.username);
                  }}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
                    <div className="flex w-8 shrink-0 flex-col items-center">
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${rankStyle(p.rank)}`}>{p.rank}</span>
                      {p.prevRank !== undefined && (
                        p.prevRank === null
                          ? <span className="mt-0.5 text-[10px] font-bold text-emerald-600">NEW</span>
                          : p.prevRank > p.rank
                            ? <span className="mt-0.5 text-[10px] font-semibold text-red-500">▲{p.prevRank - p.rank}</span>
                            : p.prevRank < p.rank
                              ? <span className="mt-0.5 text-[10px] font-semibold text-blue-500">▼{p.rank - p.prevRank}</span>
                              : null
                      )}
                    </div>
                    {p.masked ? <LockedAvatar mosaic={p.avatarMosaic} eager={index < 4} /> : <Avatar username={p.username} eager={index < 4} />}
                    <div className="min-w-0 flex-1">
                      {p.masked ? (
                        <>
                          <LockedName />
                          <div className="mt-1 h-3 w-16 rounded bg-slate-100" aria-hidden />
                        </>
                      ) : (
                        <>
                          <div className="flex min-w-0 items-center gap-1.5">
                            <a href={tt ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}/`} target="_blank" rel="noreferrer" className="truncate font-semibold text-slate-900 hover:text-blue-600">
                              {p.fullName || handle}
                            </a>
                            {p.isVerified && <span className="text-xs text-blue-500" title="인증 계정">✓</span>}
                            <ExternalLink className="h-3 w-3 shrink-0 text-slate-300 group-hover:text-slate-400" />
                          </div>
                          <div className="truncate text-xs text-slate-400">@{handle}</div>
                        </>
                      )}
                      {p.ai?.summary
                        ? <p className="mt-1 line-clamp-1 text-[13px] text-slate-600">{p.ai.summary}</p>
                        : p.biography && <p className="mt-1 line-clamp-1 text-[13px] text-slate-400">{p.biography}</p>}
                      {p.ai && (p.ai.jobs.length > 0 || p.ai.tags.length > 0) && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {p.ai.jobs.map((j: string) => <span key={`j${j}`} className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">{j}</span>)}
                          {p.ai.tags.slice(0, 4).map((t: string) => <span key={`t${t}`} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{t}</span>)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="grid shrink-0 grid-cols-5 gap-3 pl-11 md:w-[440px] md:pl-0">
                    <Stat label="팔로워" value={`${compact(p.followers)}${p.rough ? '+' : ''}`} />
                    <Stat
                      label="평균 조회수"
                      value={p.avgViews ? `${compact(p.avgViews)}${p.rough ? '+' : ''}` : '-'}
                      hint={p.masked ? undefined : p.reelsCollected ? `최근 ${(p.reelViews || []).length}개 조회수 중앙값 (${(p.reelViews || []).map((v: number) => compact(v)).join(' · ')})` : '최근 영상 조회수 중앙값'}
                    />
                    <Stat label="평균 좋아요" value={`${compact(p.avgLikes)}${p.rough ? '+' : ''}`} />
                    <Stat label="평균 댓글" value={`${compact(p.avgComments)}${p.rough ? '+' : ''}`} />
                    <Stat label={tt ? '대표 영상' : '대표 릴스'} value={p.topPost?.views ? `${compact(p.topPost.views)}${p.rough ? '+' : ''}` : '-'} href={p.masked ? undefined : p.topPost?.url} />
                  </div>
                  {operator && (
                    <div className="flex shrink-0 justify-end md:w-12">
                      {excludeAsk === p.username ? (
                        <span className="inline-flex gap-1">
                          <button type="button" onClick={() => exclude(p.username)} className="rounded-md bg-red-600 px-2 py-1 text-xs font-semibold text-white">제외</button>
                          <button type="button" onClick={() => setExcludeAsk('')} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100">취소</button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setExcludeAsk(p.username)} className="rounded-md p-1.5 text-slate-300 opacity-0 transition hover:bg-slate-100 hover:text-slate-500 group-hover:opacity-100" aria-label="순위에서 제외" title="순위에서 제외">
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}
                  {canOpen && (
                    <span className="hidden shrink-0 md:flex"><ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} /></span>
                  )}
                </div>
                {isOpen && (
                  <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-5 md:px-5">
                    <p className="mb-3 text-sm font-semibold text-slate-900">최근 릴스</p>
                    <InfluencerReels username={p.username} />
                  </div>
                )}
                </div>
              );
            })}
          </div>
          {data?.locked && <TeaserMore hidden={hiddenCount} unit="명" onUpgrade={onUpgrade} />}
          <p className="text-xs leading-relaxed text-slate-400">
            순위는 같은 목록 안에서 평소 반응이 몇 배 더 많은지로 매겨요: 댓글 55% · 조회수(최근 5개 중앙값) 30% · 좋아요 15%. 조회수에 비해 댓글이 지나치게 적은 계정은 조회수 점수를 줄여요. 최근 30일에 2개 이상 올린 계정만 들어와요.
            좋아요 · 댓글도 최근 게시물(고정 게시물 제외)의 중앙값이라 한 번만 크게 터진 계정은 위로 오지 않고, 이벤트 · 추첨 게시물 댓글은 보정해요.
            회사 · 브랜드 · 쇼핑몰 · 매체, 제품만 나오는 계정, AI 계정, 연예인 계정, 30일 넘게 게시하지 않은 계정은 빠져요.
            {section === 'kr' ? ' 팔로워는 등급을 나누는 데만 써요. 나노 · 마이크로 · 매크로까지 보여 줘요.' : ' 해외는 팔로워 1천 이상(나노~매크로) 계정 중 상위 100명이에요.'}
          </p>
        </div>
      )}

      {/* 운영 도구 */}
      {operator && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/60">
          <button type="button" onClick={() => setToolsOpen((v) => !v)} className="flex w-full items-center justify-between px-5 py-3 text-sm font-semibold text-slate-600">
            <span className="inline-flex items-center gap-2">운영 도구 <span className="font-normal text-slate-400">수집 · 검색어 · 주간 갱신{active ? ' · 수집 진행 중' : ''}</span></span>
            <span className="text-slate-400">{toolsOpen ? '접기' : '펼치기'}</span>
          </button>
          {toolsOpen && (
            <div className="space-y-4 border-t border-slate-200 p-5">
              {data?.ai && (
                <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <Sparkles className="h-3.5 w-3.5 text-violet-500" /> 수집한 계정은 AI({data.ai})가 사진과 글을 보고 계정 종류 · 분야 · 활동 국가를 분류해요.
                </p>
              )}
              {data?.weekly && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                  <span className="font-bold text-slate-900">매주 월요일 자동 갱신</span>
                  <span className="text-slate-600">03:00 수집 → 09:00 확정</span>
                  <label className="flex items-center gap-2 text-slate-600">
                    검색어당 릴스
                    <select value={data.weekly.resultsLimit} onChange={(e) => void saveWeekly({ resultsLimit: Number(e.target.value) })} className="rounded-lg border border-slate-200 px-2 py-1 text-sm text-slate-900">
                      {[20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}개</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={() => void saveWeekly({ enabled: !data.weekly!.enabled })} className={`rounded-full px-3 py-1 text-xs font-semibold ${data.weekly.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                    {data.weekly.enabled ? '켜짐' : '꺼짐'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => void publishNow()} className="ml-auto rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50">
                    지금 데이터로 순위 확정
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                <span className="font-bold text-slate-900">브랜드가 찾은 조건</span>
                <span className="text-slate-600">
                  {demands.length
                    ? demands.map((d) => `${data?.categories.find((c) => c.key === d.category)?.label || d.category} ${d.pending}건`).join(' · ')
                    : '쌓인 조건이 없어요'}
                </span>
                <button type="button" disabled={busy || !demands.length} onClick={() => void collectDemandsNow()} className="ml-auto rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50">
                  쌓인 조건으로 수집
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setEditing({ key: '', label: '', keywords: '', hashtags: '' })} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-500 ring-1 ring-slate-300 hover:bg-white">
                  <Plus className="h-4 w-4" /> 카테고리 추가
                </button>
              </div>

              {editing && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-sm font-bold text-slate-900">{editing.key ? '카테고리 수정' : '새 카테고리'}</p>
                  <input value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} placeholder="카테고리 이름 (예: 헬스)" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  <label className="block text-xs font-semibold text-slate-500">검색어 (띄어쓰기 가능)</label>
                  <textarea value={editing.keywords} onChange={(e) => setEditing({ ...editing, keywords: e.target.value })} placeholder="쉼표나 줄바꿈으로 구분 (예: 헬스, 홈트레이닝, 다이어트 식단)" rows={2} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  <label className="block text-xs font-semibold text-slate-500">해시태그</label>
                  <textarea value={editing.hashtags} onChange={(e) => setEditing({ ...editing, hashtags: e.target.value })} placeholder="쉼표나 줄바꿈으로 구분 (예: 헬스타그램, 운동하는여자, 홈트)" rows={3} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={saveCategory} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">저장</button>
                    <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">취소</button>
                  </div>
                </div>
              )}

              {cat && !editing && (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900">{cat.label} · 검색어 {(cat.keywords || []).length}개 · 해시태그 {cat.hashtags.length}개</p>
                      {(cat.keywords || []).length > 0 && <p className="mt-1 text-sm leading-relaxed text-slate-600">{cat.keywords.map((k) => `"${k}"`).join('  ')}</p>}
                      <p className="mt-1 text-sm leading-relaxed text-slate-500">{cat.hashtags.map((h) => `#${h}`).join('  ')}</p>
                      {cat.market === 'sea' && <p className="mt-1 text-xs text-slate-400">동남아는 베트남 · 태국 카테고리에서 나라별 현지어로 수집해 합쳐 보여 줘요.</p>}
                    </div>
                    <button type="button" onClick={() => setEditing({ key: cat.key, label: cat.label, keywords: (cat.keywords || []).join(', '), hashtags: cat.hashtags.join(', ') })} className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
                      검색어 · 해시태그 수정
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      검색어마다 최근 게시물
                      <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
                        {(data?.limits || [20, 30, 50, 100]).map((n) => <option key={n} value={n}>{n}개</option>)}
                      </select>
                    </label>
                    <button type="button" disabled={busy || catActive || !data?.configured || (!(cat.keywords || []).length && !cat.hashtags.length)} onClick={run} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                      <Play className="h-4 w-4" /> {catActive ? '수집 중' : '수집 실행'}
                    </button>
                  </div>
                  {catRuns.length > 0 && (
                    <div className="space-y-2 border-t border-slate-100 pt-4">
                      <p className="text-xs font-semibold text-slate-400">최근 수집</p>
                      {catRuns.map((r) => (
                        <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STAGE_STYLE[r.stage] || 'bg-slate-100 text-slate-600'}`}>{STAGE_LABEL[r.stage] || r.stage}</span>
                          <span className="text-slate-500">{when(r.createdAt)}</span>
                          {r.stats.candidates != null && <span className="text-slate-600">프로필 {r.stats.candidates}명</span>}
                          {r.stage === 'done' && r.stats.eligible != null && <span className="font-semibold text-emerald-700">· 순위 대상 {r.stats.eligible}명</span>}
                          {r.stats.partialProfiles && r.stage !== 'failed' && <span className="text-amber-600">(일부만 반영)</span>}
                          {r.error && <span className="text-red-600">{r.error}</span>}
                          {(r.stage === 'failed' || r.stage === 'done') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                const res = await apiService.influencerDiscoveryAction({ action: 'retry', id: r.id }, token);
                                setBusy(false);
                                if (res.error) return setError(res.error);
                                notify('받아 둔 결과로 다시 계산하고 있어요.');
                                void load();
                              }}
                              className="rounded-md px-2 py-0.5 text-xs font-semibold text-blue-600 ring-1 ring-blue-200 hover:bg-blue-50 disabled:opacity-50"
                            >
                              {r.stage === 'failed' ? '받은 결과로 다시 처리' : '다시 계산'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminInfluencerDiscovery;
