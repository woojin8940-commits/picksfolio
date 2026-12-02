import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Sparkles } from 'lucide-react';
import { apiService } from '../services/apiService';
import { Avatar, Stat, compact } from './admin/AdminInfluencerDiscovery';

/**
 * AI 인플루언서 리스트업(브랜드 대시보드).
 *
 * 브랜드가 제품 · 타깃 · 원하는 분위기를 적으면, 인플루언서 순위 후보(활동 중 · 브랜드/연예인/AI 계정 제외)
 * 가운데 요청에 맞는 사람을 AI 가 골라 이유와 함께 보여 준다.
 */

type Category = { key: string; label: string; market?: string; platform?: string; tiers?: unknown[] };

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
  '30대 직장인 여성 대상 데일리 출근룩 브랜드예요. 깔끔하고 미니멀한 코디를 올리는 분이면 좋겠어요.',
  '민감성 피부용 진정 앰플을 홍보하려고 해요. 피부 고민을 솔직하게 리뷰하는 크리에이터를 찾아요.',
  '신혼부부 대상 주방용품이에요. 요리 · 살림 콘텐츠를 꾸준히 올리는 분을 원해요.',
];

const baseOf = (key: string) => (key.includes('_') ? key.split('_').pop() || key : key);

const AiInfluencerListup: React.FC = () => {
  const [cats, setCats] = useState<Category[]>([]);
  const [region, setRegion] = useState('kr');
  const [platform, setPlatform] = useState<'instagram' | 'tiktok'>('instagram');
  const [base, setBase] = useState('beauty');
  const [tiers, setTiers] = useState<string[]>(['micro', 'macro']);
  const [count, setCount] = useState(20);
  const [brief, setBrief] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ ai: boolean; profiles: any[]; jobs: string[]; otherTiers: Record<string, number> } | null>(null);

  useEffect(() => {
    void apiService.getInfluencerDiscovery().then((res) => {
      if (res?.error) return setError(res.error);
      setCats(res?.categories || []);
    });
  }, []);

  // 고른 지역 · 플랫폼 · 분야에 맞는 순위 카테고리.
  const category = useMemo(
    () => cats.find((c) => (c.market || 'kr') === region && (c.platform || 'instagram') === platform && baseOf(c.key) === base) || null,
    [cats, region, platform, base],
  );
  const hasTikTok = cats.some((c) => (c.market || 'kr') === region && c.platform === 'tiktok');
  const hasInstagram = cats.some((c) => (c.market || 'kr') === region && (c.platform || 'instagram') === 'instagram');
  // 해외 · 틱톡은 나노~매크로를 한 목록으로만 본다(메가 없음).
  const tiered = region === 'kr' && platform === 'instagram';

  useEffect(() => {
    if (platform === 'tiktok' && !hasTikTok && hasInstagram) setPlatform('instagram');
    if (platform === 'instagram' && !hasInstagram && hasTikTok) setPlatform('tiktok');
  }, [platform, hasTikTok, hasInstagram]);

  const toggleTier = (k: string) => setTiers((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!category) return setError('이 조건의 인플루언서 데이터가 아직 없어요. 다른 지역이나 분야를 골라 주세요.');
    if (brief.trim().length < 5) return setError('원하는 인플루언서를 조금 더 자세히 적어 주세요.');
    if (tiered && !tiers.length) return setError('팔로워 규모를 하나 이상 골라 주세요.');
    setError('');
    setLoading(true);
    const res = await apiService.aiInfluencerListup({ category: category.key, tiers: tiered ? tiers : [], brief: brief.trim(), count });
    setLoading(false);
    if (res.error) return setError(res.error);
    setResult({ ai: Boolean(res.ai), profiles: res.profiles || [], jobs: res.jobs || [], otherTiers: res.otherTiers || {} });
  };

  const chip = (on: boolean) =>
    `rounded-full px-4 py-1.5 text-sm font-semibold transition ${on ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
          <Sparkles className="h-6 w-6 text-violet-500" /> AI 인플루언서 리스트업
        </h2>
        <p className="mt-1 text-sm text-slate-500">제품과 원하는 인플루언서를 적으면, AI가 반응 좋은 인플루언서 중에서 잘 맞는 분을 골라 드려요.</p>
      </div>

      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 md:p-6">
        <div>
          <label className="mb-2 block text-sm font-semibold text-slate-900">어떤 인플루언서를 찾으세요?</label>
          <textarea
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            rows={4}
            maxLength={600}
            placeholder="제품, 타깃 고객, 원하는 콘텐츠 분위기를 적어 주세요."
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
          <button
            type="submit"
            disabled={loading}
            className="ml-auto inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-violet-500 disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? 'AI가 고르는 중…' : 'AI로 리스트업'}
          </button>
        </div>
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      </form>

      {loading && (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-16 text-center text-sm text-slate-400">
          후보를 살펴보고 있어요. 10~20초쯤 걸려요.
        </div>
      )}

      {!loading && result && (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-lg font-bold text-slate-900">추천 {result.profiles.length}명</h3>
            {!result.ai && <span className="text-xs text-slate-400">AI 응답이 늦어 요청 낱말과 반응 순으로 골랐어요</span>}
          </div>
          {result.jobs.length > 0 && (
            <p className="rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-800">
              직업이 <b>{result.jobs.join(' · ')}</b>(으)로 확인된 인플루언서만 골랐어요.
              {Object.keys(result.otherTiers).length > 0 && (
                <> 다른 팔로워 규모에도 있어요: {TIERS.filter((t) => result.otherTiers[t.key]).map((t) => `${t.label} ${result.otherTiers[t.key]}명`).join(' · ')}</>
              )}
            </p>
          )}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {result.profiles.length === 0 && <p className="px-4 py-16 text-center text-sm text-slate-400">{result.jobs.length ? `이 팔로워 규모에는 ${result.jobs.join(' · ')} 인플루언서가 아직 없어요. 팔로워 규모를 넓혀 보세요.` : '조건에 맞는 인플루언서를 찾지 못했어요. 조건을 넓혀 보세요.'}</p>}
            {result.profiles.map((p) => {
              const tt = String(p.username).startsWith('tt:');
              const handle = String(p.username).replace(/^tt:/, '');
              return (
                <div key={p.username} className="group flex flex-col gap-3 border-b border-slate-100 px-4 py-4 last:border-b-0 md:flex-row md:items-center md:gap-5 md:px-5">
                  <div className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-50 text-xs font-bold text-violet-700">{p.rank}</span>
                    <Avatar username={p.username} />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <a href={tt ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}/`} target="_blank" rel="noreferrer" className="truncate font-semibold text-slate-900 hover:text-blue-600">
                          {p.fullName || handle}
                        </a>
                        {p.isVerified && <span className="text-xs text-blue-500" title="인증 계정">✓</span>}
                        <ExternalLink className="h-3 w-3 shrink-0 text-slate-300" />
                      </div>
                      <div className="truncate text-xs text-slate-400">@{handle}</div>
                      {p.reason
                        ? <p className="mt-1 text-[13px] font-medium text-violet-700">{p.reason}</p>
                        : p.ai?.summary && <p className="mt-1 line-clamp-1 text-[13px] text-slate-600">{p.ai.summary}</p>}
                      {p.ai && (p.ai.jobs?.length > 0 || p.ai.tags?.length > 0) && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {(p.ai.jobs || []).map((j: string) => <span key={`j${j}`} className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">{j}</span>)}
                          {(p.ai.tags || []).slice(0, 4).map((t: string) => <span key={`t${t}`} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{t}</span>)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="grid shrink-0 grid-cols-4 gap-3 pl-10 md:w-[360px] md:pl-0">
                    <Stat label="팔로워" value={compact(p.followers)} />
                    <Stat label="평균 조회수" value={p.avgViews ? compact(p.avgViews) : '-'} />
                    <Stat label="평균 좋아요" value={compact(p.avgLikes)} />
                    <Stat label="평균 댓글" value={compact(p.avgComments)} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default AiInfluencerListup;
