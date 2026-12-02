import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Play, Plus, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { apiService } from '../../services/apiService';

/**
 * 인플루언서 발굴 — 카테고리별 등급 TOP 100 (운영자 콘솔).
 *
 * 카테고리마다 해시태그를 등록하고 "수집 실행"을 누르면, 그 해시태그의 최근 릴스 작성자를 모아
 * 공개 프로필 지표(팔로워 · 최근 게시물 반응 · 릴스 조회수)로 등급과 점수를 매긴다. 수집은 몇 분
 * 걸리며, 화면을 닫아도 서버에서 끝까지 진행된다.
 */

type Tier = { key: string; label: string; min: number; max: number; limit?: number };
type Category = { key: string; label: string; hashtags: string[]; keywords: string[]; counts: Record<string, number>; platform?: string; tiers?: Tier[] };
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

const compact = (n: number) => {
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
const tierRange = (t: Tier) => (t.max >= 100_000_000 ? `${compact(t.min)} 이상` : `${compact(t.min)}~${compact(t.max)}`);
const isActive = (r: Run) => r.stage === 'hashtags' || r.stage === 'profiles' || r.stage === 'classify';

/** 프로필 사진. 인스타 사진 주소는 다른 사이트에서 바로 못 쓰고 며칠 뒤 만료돼서, 서버가 받아 둔 사본을 쓴다. */
const Avatar: React.FC<{ username: string }> = ({ username }) => {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold uppercase text-slate-400">
        {username.slice(0, 1)}
      </span>
    );
  }
  return (
    <img
      src={`/api/discovery-avatar?u=${encodeURIComponent(username)}`}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-12 w-12 shrink-0 rounded-full bg-slate-100 object-cover ring-1 ring-slate-200"
    />
  );
};

const Stat: React.FC<{ label: string; value: string; hint?: string; href?: string }> = ({ label, value, hint, href }) => (
  <span className="inline-flex items-baseline gap-1 whitespace-nowrap" title={hint}>
    <span className="text-xs text-slate-400">{label}</span>
    {href && value !== '-'
      ? <a href={href} target="_blank" rel="noreferrer" className="font-semibold tabular-nums text-blue-600 hover:underline">{value}</a>
      : <span className="font-semibold tabular-nums text-slate-900">{value}</span>}
  </span>
);

const AdminInfluencerDiscovery: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<{ configured: boolean; ai: string; weekly?: { enabled: boolean; resultsLimit: number }; tiers: Tier[]; limits: number[]; categories: Category[]; runs: Run[] } | null>(null);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('');
  const [tier, setTier] = useState('micro');
  const [profiles, setProfiles] = useState<any[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [limit, setLimit] = useState(30);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ key: string; label: string; keywords: string; hashtags: string } | null>(null);
  const [excludeAsk, setExcludeAsk] = useState('');
  const [toast, setToast] = useState('');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'week' | 'live'>('week');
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

  // 틱톡 카테고리는 등급이 하나('all')뿐이다. 카테고리를 바꾸면 그 카테고리에 있는 등급으로 맞춘다.
  useEffect(() => {
    const c = data?.categories.find((x) => x.key === category);
    const keys = (c?.tiers || data?.tiers || []).map((t) => t.key);
    if (keys.length && !keys.includes(tier)) setTier(keys.includes('micro') ? 'micro' : keys[0]);
  }, [category, data, tier]);

  const loadList = useCallback(async () => {
    if (!category) return;
    setListLoading(true);
    const res = await apiService.getInfluencerDiscoveryTop(category, tier, token, q, view);
    setListLoading(false);
    if (res.error) return setError(res.error);
    setProfiles(res.profiles || []);
    setMeta({ view: res.view, weekStart: res.weekStart, pool: res.pool, hasPrev: res.hasPrev });
  }, [category, tier, token, q, view]);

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
    setView('week');
    void loadList();
  };

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadList(); }, [loadList]);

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

  const cat = data?.categories.find((c) => c.key === category) || null;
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

  if (!data && !error) return <div className="py-16 text-center text-sm text-slate-400">불러오는 중…</div>;

  return (
    <div className="space-y-5">
      {toast && <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">{toast}</div>}
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="shrink-0 text-red-400 hover:text-red-600" aria-label="닫기"><X className="h-4 w-4" /></button>
        </div>
      )}
      {data && !data.configured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          수집 업체 연결(APIFY_TOKEN)이 아직 적용되지 않았어요. Netlify 환경변수를 넣은 뒤 다시 배포하면 수집할 수 있어요.
        </div>
      )}

      {data?.ai && (
        <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <Sparkles className="h-3.5 w-3.5 text-violet-500" /> 수집한 계정은 AI({data.ai})가 최근 게시물 사진과 글을 보고 계정 종류 · 카테고리 · 직업 · 특징을 분류해요. 본인이 직접 나와 쓰는 계정만 순위에 오르고, 제품 · 손만 나오는 계정, AI 가상 인물 계정, 브랜드 · 쇼핑몰 · 매체 계정은 빠져요.
        </p>
      )}

      {/* 매주 갱신 */}
      {data?.weekly && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm">
          <span className="font-bold text-slate-900">매주 월요일 자동 갱신</span>
          <span className="text-slate-600">03:00 수집 시작 → 09:00 순위 확정</span>
          <label className="flex items-center gap-2 text-slate-600">
            검색어당 릴스
            <select
              value={data.weekly.resultsLimit}
              onChange={(e) => void saveWeekly({ resultsLimit: Number(e.target.value) })}
              className="rounded-lg border border-slate-200 px-2 py-1 text-sm text-slate-900"
            >
              {[20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}개</option>)}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void saveWeekly({ enabled: !data.weekly!.enabled })}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${data.weekly.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
          >
            {data.weekly.enabled ? '켜짐' : '꺼짐'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void publishNow()}
            className="ml-auto rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50"
          >
            지금 데이터로 순위 확정
          </button>
        </div>
      )}

      {/* 카테고리 */}
      <div className="flex flex-wrap items-center gap-2">
        {(data?.categories || []).map((c) => {
          const total = Object.values(c.counts || {}).reduce((a, b) => a + b, 0);
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => { setCategory(c.key); setEditing(null); }}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${category === c.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}
            >
              {c.label}
              <span className={`ml-1.5 text-xs ${category === c.key ? 'text-white/70' : 'text-slate-400'}`}>{total}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setEditing({ key: '', label: '', keywords: '', hashtags: '' })}
          className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-semibold text-slate-500 ring-1 ring-dashed ring-slate-300 hover:bg-slate-50"
        >
          <Plus className="h-4 w-4" /> 카테고리 추가
        </button>
      </div>

      {/* 카테고리 편집 */}
      {editing && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm font-bold text-slate-900">{editing.key ? '카테고리 수정' : '새 카테고리'}</p>
          <input
            value={editing.label}
            onChange={(e) => setEditing({ ...editing, label: e.target.value })}
            placeholder="카테고리 이름 (예: 헬스)"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <label className="block text-xs font-semibold text-slate-500">인스타 검색어 (띄어쓰기 가능)</label>
          <textarea
            value={editing.keywords}
            onChange={(e) => setEditing({ ...editing, keywords: e.target.value })}
            placeholder="쉼표나 줄바꿈으로 구분해 적어 주세요 (예: 헬스, 홈트레이닝, 다이어트 식단)"
            rows={2}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <label className="block text-xs font-semibold text-slate-500">해시태그</label>
          <textarea
            value={editing.hashtags}
            onChange={(e) => setEditing({ ...editing, hashtags: e.target.value })}
            placeholder="쉼표나 줄바꿈으로 구분해 적어 주세요 (예: 헬스타그램, 운동하는여자, 홈트)"
            rows={3}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <p className="text-xs text-slate-500">검색어와 해시태그가 다양할수록 후보가 많이 모여요. 각각 10~15개를 권장해요.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={saveCategory} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">저장</button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">취소</button>
          </div>
        </div>
      )}

      {/* 수집 */}
      {cat && !editing && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">{cat.label} 검색어 {(cat.keywords || []).length}개 · 해시태그 {cat.hashtags.length}개</p>
              {(cat.keywords || []).length > 0 && <p className="mt-1 text-sm leading-relaxed text-slate-600">{cat.keywords.map((k) => `"${k}"`).join('  ')}</p>}
              <p className="mt-1 text-sm leading-relaxed text-slate-500">{cat.hashtags.map((h) => `#${h}`).join('  ')}</p>
            </div>
            <button
              type="button"
              onClick={() => setEditing({ key: cat.key, label: cat.label, keywords: (cat.keywords || []).join(', '), hashtags: cat.hashtags.join(', ') })}
              className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
            >
              검색어 · 해시태그 수정
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              검색어 · 해시태그마다 최근 릴스
              <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
                {(data?.limits || [20, 30, 50, 100]).map((n) => <option key={n} value={n}>{n}개</option>)}
              </select>
            </label>
            <button
              type="button"
              disabled={busy || catActive || !data?.configured}
              onClick={run}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Play className="h-4 w-4" /> {catActive ? '수집 중' : '수집 실행'}
            </button>
            <span className="text-xs text-slate-500">
              릴스 최대 {(((cat.keywords || []).length + cat.hashtags.length) * limit).toLocaleString()}개 → 반응 좋은 작성자 최대 400명 프로필 · 사용량은 Apify 콘솔에서 확인할 수 있어요
            </span>
          </div>

          {catRuns.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold text-slate-400">최근 수집</p>
              {catRuns.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STAGE_STYLE[r.stage]}`}>{STAGE_LABEL[r.stage]}</span>
                  <span className="text-slate-500">{when(r.createdAt)}</span>
                  {r.stats.posts != null && <span className="text-slate-600">릴스 {r.stats.posts}개 · 작성자 {r.stats.owners}명</span>}
                  {r.stats.candidates != null && <span className="text-slate-600">· 새로 받은 프로필 {r.stats.candidates}명{r.stats.reused ? ` (최근 수집 ${r.stats.reused}명 재사용)` : ''}</span>}
                  {r.stage === 'done' && r.stats.eligible != null && <span className="font-semibold text-emerald-700">· 순위 대상 {r.stats.eligible}명</span>}
                  {r.stage === 'done' && Number(r.stats.virtual || 0) > 0 && <span className="text-slate-500">(AI 가상 인물 계정 {r.stats.virtual}개 제외)</span>}
                  {r.stage === 'done' && Number(r.stats.productOnly || 0) > 0 && <span className="text-slate-500">(제품만 나오는 계정 {r.stats.productOnly}개 제외)</span>}
                  {r.stage === 'done' && (Number(r.stats.brandRule || 0) + Number(r.stats.classified > 0 ? r.stats.nonCreators || 0 : 0)) > 0 && (
                    <span className="text-slate-500">(회사 · 브랜드 · 쇼핑몰 · 매체 {Number(r.stats.brandRule || 0) + Number(r.stats.classified > 0 ? r.stats.nonCreators || 0 : 0)}개 제외)</span>
                  )}
                  {r.stats.partialProfiles && r.stage !== 'failed' && <span className="text-amber-600">(프로필 수집이 중간에 멈춰 받은 만큼만 반영)</span>}
                  {r.error && <span className="text-red-600">{r.error}</span>}
                  {r.stats.aiError && <span className="text-amber-600">AI 분류 오류: {r.stats.aiError}</span>}
                  {(r.stage === 'failed' || r.stage === 'done') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const res = await apiService.influencerDiscoveryAction({ action: 'retry', id: r.id }, token);
                        setBusy(false);
                        if (res.error) return setError(res.error);
                        notify('받아 둔 결과로 다시 계산하고 있어요. 새로 수집하지 않아 Apify 비용이 들지 않아요.');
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

      {/* 등급 */}
      {cat && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              <button type="button" onClick={() => setView('week')} className={`rounded-md px-3 py-1.5 font-semibold ${view === 'week' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>이번 주 순위</button>
              <button type="button" onClick={() => setView('live')} className={`rounded-md px-3 py-1.5 font-semibold ${view === 'live' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>실시간</button>
            </div>
            <span className="text-slate-500">
              {meta.view === 'week' && meta.weekStart
                ? `${Number(String(meta.weekStart).slice(5, 7))}월 ${Number(String(meta.weekStart).slice(8, 10))}일 09:00 확정 · 후보 ${meta.pool ?? 0}명 중`
                : view === 'week'
                  ? '아직 확정된 순위가 없어 지금 데이터로 보여 드려요'
                  : `지금 데이터 기준 · 후보 ${meta.pool ?? 0}명 중`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(cat.tiers || data?.tiers || []).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTier(t.key)}
                className={`rounded-xl px-4 py-2 text-left transition ${tier === t.key ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'}`}
              >
                <span className="block text-sm font-bold">{t.label} <span className="font-normal opacity-80">{Math.min(cat.counts[t.key] || 0, t.limit || 100)}/{t.limit || 100}</span></span>
                <span className={`block text-xs ${tier === t.key ? 'text-white/70' : 'text-slate-400'}`}>팔로워 {tierRange(t)}</span>
              </button>
            ))}
            <form
              onSubmit={(e) => { e.preventDefault(); setQ(query.trim()); }}
              className="ml-auto flex items-center gap-1 rounded-lg bg-white px-2 ring-1 ring-slate-200"
            >
              <Search className="h-4 w-4 text-slate-400" />
              <input
                value={query}
                onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setQ(''); }}
                placeholder="직업 · 특징 검색 (예: 약사, 육아맘)"
                className="w-52 py-2 text-sm outline-none"
              />
            </form>
            <button type="button" onClick={() => { void load(); void loadList(); }} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">
              <RefreshCw className="h-4 w-4" /> 새로고침
            </button>
          </div>

          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {listLoading && profiles.length === 0 && <p className="px-4 py-12 text-center text-sm text-slate-400">불러오는 중…</p>}
            {!listLoading && profiles.length === 0 && (
              <p className="px-4 py-12 text-center text-sm text-slate-400">
                {q ? `'${q}'에 맞는 인플루언서가 없어요.` : '아직 이 등급에 해당하는 인플루언서가 없어요. 위에서 수집을 실행해 주세요.'}
              </p>
            )}
            {profiles.map((p) => (
              <div key={p.username} className="flex gap-3 px-4 py-4 hover:bg-slate-50/60 md:gap-4">
                <span className="w-9 shrink-0 pt-2 text-center">
                  <span className="block text-base font-bold text-slate-900">{p.rank}</span>
                  {p.prevRank !== undefined && (
                    p.prevRank === null
                      ? <span className="block text-[10px] font-bold text-emerald-600">NEW</span>
                      : p.prevRank > p.rank
                        ? <span className="block text-[11px] font-semibold text-red-500">▲{p.prevRank - p.rank}</span>
                        : p.prevRank < p.rank
                          ? <span className="block text-[11px] font-semibold text-blue-500">▼{p.rank - p.prevRank}</span>
                          : <span className="block text-[11px] text-slate-300">–</span>
                  )}
                </span>
                <Avatar username={p.username} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <a href={p.username.startsWith('tt:') ? `https://www.tiktok.com/@${p.username.slice(3)}` : `https://www.instagram.com/${p.username}/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:text-blue-600">
                      @{p.username.replace(/^tt:/, "")}{p.isVerified && <span className="text-blue-500" title="인증 계정">✓</span>}
                      <ExternalLink className="h-3 w-3 text-slate-400" />
                    </a>
                    {p.fullName && <span className="text-xs text-slate-500">{p.fullName}</span>}
                  </div>

                  {/* 핵심 숫자 */}
                  <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
                    <Stat label="팔로워" value={compact(p.followers)} />
                    <Stat
                      label="릴스 평균 조회수"
                      value={p.avgViews ? compact(p.avgViews) : '-'}
                      hint={p.reelsCollected ? `최근 릴스 ${(p.reelViews || []).length}개 조회수 중앙값 (${(p.reelViews || []).map((v: number) => compact(v)).join(' · ')})` : '검색으로 걸린 릴스 조회수(최근 릴스를 받으면 바뀌어요)'}
                    />
                    <Stat label="대표 릴스 조회수" value={p.topPost?.views ? `${compact(p.topPost.views)}회` : '-'} href={p.topPost?.url} />
                    <Stat label="평균 좋아요" value={compact(p.avgLikes)} />
                    <Stat label="평균 댓글" value={compact(p.avgComments)} />
                  </div>

                  {p.ai?.summary
                    ? <p className="mt-1.5 text-xs text-slate-600">{p.ai.summary}</p>
                    : p.biography && <p className="mt-1.5 line-clamp-2 text-xs text-slate-400">{p.biography}</p>}
                  {p.ai && (p.ai.jobs.length > 0 || p.ai.tags.length > 0) && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {p.ai.jobs.map((j: string) => <span key={`j${j}`} className="rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-semibold text-violet-700">{j}</span>)}
                      {p.ai.tags.map((t: string) => <span key={`t${t}`} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{t}</span>)}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="text-right">
                    <span className="block text-[11px] text-slate-400">점수</span>
                    <span
                      className="text-xl font-bold tabular-nums text-blue-600"
                      title={p.breakdown ? `릴스 조회수 ${p.breakdown.views ?? '-'} · 좋아요 ${p.breakdown.likes ?? '-'} · 댓글 ${p.breakdown.comments ?? '-'} · 활동 ${p.breakdown.activity ?? '-'} (같은 등급 안 상대 순위, 각 100점 기준)` : undefined}
                    >
                      {Math.round(p.score)}
                    </span>
                  </span>
                  {excludeAsk === p.username ? (
                    <span className="inline-flex gap-1">
                      <button type="button" onClick={() => exclude(p.username)} className="rounded-md bg-red-600 px-2 py-1 text-xs font-semibold text-white">제외</button>
                      <button type="button" onClick={() => setExcludeAsk('')} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100">취소</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setExcludeAsk(p.username)} className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 hover:text-slate-600">제외</button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            팔로워는 등급을 나누는 데만 써요. 점수는 같은 카테고리 · 같은 등급 안에서 실제 반응이 얼마나 많은지로 매겨요:
            평균 댓글 40%(이벤트 · 추첨 · 공구 신청 게시물 댓글은 그 사람의 일반 게시물 댓글 2배까지만 반영), 릴스 조회수(최근 릴스 5개 중앙값) 30%, 평균 좋아요 20%, 활동 10%.
            회사 · 브랜드 · 쇼핑몰 · 매체 계정, 제품만 나오는 계정, AI 가상 인물 계정, 비공개 · 한국어 없는 계정, 30일 넘게 게시하지 않은 계정은 빠져요. 메가는 상위 30명까지 보여 줘요.
          </p>
        </div>
      )}
    </div>
  );
};

export default AdminInfluencerDiscovery;
