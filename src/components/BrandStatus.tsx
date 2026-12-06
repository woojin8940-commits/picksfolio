import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { apiService } from '../services/apiService';
import { compact } from './admin/AdminInfluencerDiscovery';
import { LockBanner, LockedAvatar, TeaserMore, LockedName, ReelPreview, ReelStats } from './DiscoveryMedia';

/**
 * 브랜드 랭킹 — 분야별 인플루언서 광고 브랜드 랭킹(한국 인스타, 최근 50일, 브랜드 분야 기준, 분야별 20위).
 *
 * 브랜드가 태그된 인플루언서 게시물의 조회수 · 좋아요 · 댓글 합계로 순위를 매긴다(종합: 댓글 55 · 조회수 30 · 좋아요 15).
 * 브랜드를 누르면 그 브랜드 협업 콘텐츠 중 반응이 가장 좋았던 5편.
 */

const CATEGORIES = [
  { key: 'beauty', label: '뷰티' },
  { key: 'fashion', label: '패션' },
  { key: 'living', label: '홈·리빙' },
];
const SORTS = [
  { key: 'score', label: '종합' },
  { key: 'views', label: '조회수순' },
  { key: 'comments', label: '댓글순' },
  { key: 'likes', label: '좋아요순' },
];

type Brand = {
  avatarMosaic?: string;
  rough?: boolean; rank: number; username: string; name: string; followers: number; views: number; likes: number; comments: number; masked?: boolean };
type Post = { code: string; url: string; views: number; likes: number | null; likesHidden: boolean; comments: number; isAd: boolean; thumb: boolean; video: boolean; postedAt: string };

const ago = (v: string) => {
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return '';
  const d = Math.floor((Date.now() - t) / 86_400_000);
  return d <= 0 ? '오늘' : `${d}일 전`;
};

const TopPosts: React.FC<{ username: string; category: string }> = ({ username, category }) => {
  const [posts, setPosts] = useState<Post[] | null>(null);
  useEffect(() => {
    let live = true;
    void apiService.getBrandTopPosts(username, undefined, category).then((res) => { if (live) setPosts(res.posts || []); });
    return () => { live = false; };
  }, [username, category]);
  if (!posts) return <p className="py-8 text-center text-sm text-slate-400">불러오는 중…</p>;
  if (!posts.length) return <p className="py-8 text-center text-sm text-slate-400">최근 50일 광고 콘텐츠가 없어요.</p>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {posts.map((p, i) => (
        <a key={p.code} href={p.url} target="_blank" rel="noreferrer" className="group block">
          <span className="relative block aspect-[9/16] overflow-hidden rounded-xl bg-slate-100">
            {p.thumb ? <ReelPreview code={p.code} video={p.video} /> : <span className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">미리보기 준비 중</span>}
            <span className={`pointer-events-none absolute left-2 top-2 flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 text-[11px] font-bold shadow-sm ${i < 3 ? 'bg-blue-600 text-white' : 'bg-white/95 text-slate-800'}`}>{i + 1}</span>
            {p.isAd && <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">광고</span>}
            <ReelStats views={p.views || null} likes={p.likes} likesHidden={p.likesHidden} comments={p.comments} />
          </span>
          <span className="mt-1.5 block text-[11px] text-slate-400">{ago(p.postedAt)}</span>
        </a>
      ))}
    </div>
  );
};

const BrandStatus: React.FC<{ onUpgrade?: () => void; initialRanking?: Promise<any> }> = ({ onUpgrade, initialRanking }) => {
  const [category, setCategory] = useState('beauty');
  const [sort, setSort] = useState('score');
  const [brands, setBrands] = useState<Brand[]>([]);
  const [locked, setLocked] = useState(false);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');

  const loadRequest = React.useRef<AbortController | null>(null);
  const initial = React.useRef(initialRanking);
  const load = useCallback(async (refresh = false) => {
    loadRequest.current?.abort();
    const controller = new AbortController();
    loadRequest.current = controller;
    setLoading(true);
    if (refresh || !(category === 'beauty' && sort === 'score')) initial.current = undefined;
    const res = await (initial.current || apiService.getBrandRanking(category, sort, undefined, controller.signal));
    if (controller.signal.aborted) return;
    initial.current = undefined;
    setLoading(false);
    if (res.error) return setError(res.error);
    setError('');
    setBrands(res.brands || []);
    setLocked(Boolean(res.locked));
    setHiddenCount(Number(res.hiddenCount || 0));
  }, [category, sort]);

  useEffect(() => {
    setOpen(''); void load();
    return () => loadRequest.current?.abort();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">브랜드 랭킹</h2>
        <p className="mt-1 text-sm text-slate-500">최근 50일 동안 인플루언서 광고 반응이 좋았던 국내 브랜드 순위예요. 브랜드가 태그된 인플루언서 광고 콘텐츠(광고 · 협찬 표시가 있는 것)의 조회수 · 좋아요 · 댓글을 합쳤어요. 꾸준히 광고한 브랜드(광고 5편 · 인플루언서 3명 이상)만 분야마다 20위까지 보여 드려요.</p>
      </div>

      {locked && <LockBanner onUpgrade={onUpgrade} what="브랜드와 협업 콘텐츠" />}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setCategory(c.key)}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${category === c.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 p-1" role="group" aria-label="정렬">
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSort(s.key)}
              aria-pressed={sort === s.key}
              className={`rounded-lg px-3.5 py-1.5 text-sm transition ${sort === s.key ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void load(true)} className="ml-auto inline-flex items-center rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="새로고침">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="hidden grid-cols-[48px_1fr_110px_110px_110px_32px] gap-3 border-b border-slate-100 px-5 py-3 text-xs font-medium text-slate-400 md:grid">
          <span>순위</span>
          <span>브랜드</span>
          <span className="text-right">총 조회수</span>
          <span className="text-right">총 좋아요</span>
          <span className="text-right">총 댓글</span>
          <span />
        </div>
        {loading && brands.length === 0 && <p className="px-4 py-16 text-center text-sm text-slate-400">불러오는 중…</p>}
        {!loading && !error && brands.length === 0 && (
          <p className="px-4 py-16 text-center text-sm text-slate-400">아직 브랜드 랭킹이 준비되지 않았어요. 데이터를 모으는 중이에요.</p>
        )}
        {brands.map((b, index) => {
          const isOpen = open === b.username;
          return (
            <div key={b.username} className="border-b border-slate-100 last:border-b-0">
              <button
                type="button"
                disabled={b.masked}
                onClick={() => setOpen(isOpen ? '' : b.username)}
                aria-expanded={isOpen}
                className="grid w-full grid-cols-[36px_1fr_auto] items-center gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50/70 disabled:cursor-default disabled:hover:bg-transparent md:grid-cols-[48px_1fr_110px_110px_110px_32px] md:px-5"
              >
                <span className={`text-center text-sm font-bold tabular-nums md:text-left ${b.rank <= 3 ? 'text-blue-600' : 'text-slate-500'}`}>{b.rank}</span>
                <span className="flex min-w-0 items-center gap-3">
                  {b.masked ? (
                    <>
                      <LockedAvatar size={40} mosaic={b.avatarMosaic} eager={index < 4} />
                      <LockedName />
                    </>
                  ) : (
                    <>
                      <img src={`/api/discovery-avatar?u=${encodeURIComponent(b.username)}`} alt="" loading={index < 4 ? 'eager' : 'lazy'} decoding="async" className="h-10 w-10 shrink-0 rounded-full bg-slate-100 object-cover ring-1 ring-slate-100" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-900">{b.name}</span>
                        <span className="block truncate text-xs text-slate-400">@{b.username} · 팔로워 {compact(b.followers)}</span>
                      </span>
                    </>
                  )}
                </span>
                <span className="text-right text-sm font-semibold tabular-nums text-slate-900 md:hidden">{compact(b.views)}{b.rough ? '+' : ''}</span>
                <span className="hidden text-right text-sm font-semibold tabular-nums text-slate-900 md:block">{compact(b.views)}{b.rough ? '+' : ''}</span>
                <span className="hidden text-right text-sm tabular-nums text-slate-700 md:block">{compact(b.likes)}{b.rough ? '+' : ''}</span>
                <span className="hidden text-right text-sm tabular-nums text-slate-700 md:block">{compact(b.comments)}{b.rough ? '+' : ''}</span>
                <span className="hidden justify-end md:flex">{!b.masked && <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />}</span>
              </button>
              {isOpen && (
                <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-5 md:px-5">
                  <p className="mb-3 text-sm font-semibold text-slate-900">반응 좋은 협업 콘텐츠 TOP 5</p>
                  <TopPosts username={b.username} category={category} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {locked && <TeaserMore hidden={hiddenCount} unit="곳" onUpgrade={onUpgrade} />}
    </div>
  );
};

export default BrandStatus;
