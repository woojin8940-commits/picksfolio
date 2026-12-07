import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiService } from '../services/apiService';
import { compact } from './admin/AdminInfluencerDiscovery';
import { LockBanner, LockedAvatar, LockedName, LockedThumb, ReelPreview, ReelStats, TeaserMore } from './DiscoveryMedia';

/**
 * 콘텐츠 랭킹 — 한국 인스타 릴스, 최근 30일.
 *
 * 분야(뷰티 · 패션 · 홈리빙 · 일상) × 올린 사람 규모(나노 · 마이크로 · 매크로)마다 반응 좋은 릴스 50편.
 * 순위 식은 인플루언서 랭킹과 같다(댓글 55 · 조회수 30 · 좋아요 15). 썸네일은 서버가 보관한 사본을 쓰고,
 * 누르면 인스타그램 원래 게시물이 열린다.
 */

const CATEGORIES = [
  { key: 'beauty', label: '뷰티' },
  { key: 'fashion', label: '패션' },
  { key: 'living', label: '홈·리빙' },
  { key: 'daily', label: '일상' },
];
const TIERS = [
  { key: 'nano', label: '나노', range: '1천~1만' },
  { key: 'micro', label: '마이크로', range: '1만~10만' },
  { key: 'macro', label: '매크로', range: '10만~50만 이상' },
];

type Content = {
  rank: number;
  mosaic?: string;
  avatarMosaic?: string;
  rough?: boolean;
  code: string;
  url: string;
  caption: string;
  postedAt: string;
  views: number;
  likes: number;
  comments: number;
  isAd: boolean;
  username: string;
  fullName: string;
  followers: number;
  isVerified: boolean;
  video?: boolean;
  likesHidden?: boolean;
  masked?: boolean;
};

const ago = (v: string) => {
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return '';
  const d = Math.floor((Date.now() - t) / 86_400_000);
  return d <= 0 ? '오늘' : `${d}일 전`;
};

const ContentRanking: React.FC<{ token?: string; onUpgrade?: () => void; initialRanking?: Promise<any> }> = ({ token, onUpgrade, initialRanking }) => {
  const [category, setCategory] = useState('beauty');
  const [tier, setTier] = useState('micro');
  const [sort, setSort] = useState<'score' | 'views' | 'comments'>('score');
  const [items, setItems] = useState<Content[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [hiddenCount, setHiddenCount] = useState(0);

  const loadRequest = React.useRef<AbortController | null>(null);
  const initial = React.useRef(initialRanking);
  const load = useCallback(async (refresh = false) => {
    loadRequest.current?.abort();
    const controller = new AbortController();
    loadRequest.current = controller;
    setLoading(true);
    if (refresh || !(!token && category === 'beauty' && tier === 'micro' && sort === 'score')) initial.current = undefined;
    const res = await (initial.current || apiService.getContentRanking(category, tier, token, sort, controller.signal));
    if (controller.signal.aborted) return;
    initial.current = undefined;
    setLoading(false);
    if (res.error) return setError(res.error);
    setError('');
    setItems(res.contents || []);
    setLocked(Boolean(res.locked));
    setHiddenCount(Number(res.hiddenCount || 0));
  }, [category, tier, token, sort]);

  useEffect(() => {
    void load();
    return () => loadRequest.current?.abort();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">콘텐츠 랭킹</h2>
        <p className="mt-1 text-sm text-slate-500">최근 30일 동안 한국 인플루언서가 올린 릴스 중 반응(댓글 · 조회수 · 좋아요)이 좋은 순서예요</p>
      </div>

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
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          {TIERS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTier(t.key)}
              title={`팔로워 ${t.range}`}
              className={`rounded-lg px-3.5 py-1.5 text-sm transition ${tier === t.key ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              {t.label} <span className="text-xs text-slate-400">{t.range}</span>
            </button>
          ))}
        </div>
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
        <button type="button" onClick={() => void load(true)} className="ml-auto inline-flex items-center rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="새로고침">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {locked && <LockBanner onUpgrade={onUpgrade} what="콘텐츠와 올린 인플루언서" />}
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {loading && items.length === 0 && <p className="py-16 text-center text-sm text-slate-400">불러오는 중…</p>}
      {!loading && !error && !locked && items.length === 0 && (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-16 text-center text-sm text-slate-400">아직 랭킹이 준비되지 않았어요. 릴스를 모으는 중이에요.</p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {items.map((c, index) => (
          c.masked ? (
            <div key={c.code} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="relative block aspect-[9/16] overflow-hidden bg-slate-100">
                <LockedThumb seed={c.rank} mosaic={c.mosaic} />
                <span className={`pointer-events-none absolute left-2 top-2 flex h-7 min-w-[28px] items-center justify-center rounded-md px-1.5 text-xs font-bold shadow-sm ${c.rank <= 3 ? 'bg-blue-600 text-white' : 'bg-white/95 text-slate-800'}`}>{c.rank}</span>
                <ReelStats views={c.views} likes={c.likes} likesHidden={c.likesHidden} comments={c.comments} rough={c.rough} />
              </div>
              <div className="flex items-center gap-2 p-2.5">
                <LockedAvatar size={32} mosaic={c.avatarMosaic} eager={index < 4} />
                <span className="min-w-0">
                  <LockedName />
                  <span className="block truncate text-[11px] text-slate-400">팔로워 {compact(c.followers)}+</span>
                </span>
              </div>
            </div>
          ) : (
          <div key={c.code} className="group overflow-hidden rounded-xl border border-slate-200 bg-white">
            <a href={c.url} target="_blank" rel="noreferrer" className="relative block aspect-[9/16] overflow-hidden bg-slate-100">
              <ReelPreview code={c.code} video={c.video} />
              <span className={`pointer-events-none absolute left-2 top-2 flex h-7 min-w-[28px] items-center justify-center rounded-md px-1.5 text-xs font-bold shadow-sm ${c.rank <= 3 ? 'bg-blue-600 text-white' : 'bg-white/95 text-slate-800'}`}>
                {c.rank}
              </span>
              {c.isAd && <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">광고</span>}
              <ReelStats views={c.views} likes={c.likes} likesHidden={c.likesHidden} comments={c.comments} />
            </a>
            <div className="p-2.5">
              <a href={`https://www.instagram.com/${c.username}/`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2">
                <img src={`/api/discovery-avatar?u=${encodeURIComponent(c.username)}`} alt="" loading={index < 4 ? 'eager' : 'lazy'} decoding="async" className="h-8 w-8 shrink-0 rounded-full bg-slate-100 object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-slate-900">{c.fullName || c.username}</span>
                  <span className="block truncate text-[11px] text-slate-400">@{c.username} · 팔로워 {compact(c.followers)} · {ago(c.postedAt)}</span>
                </span>
              </a>
            </div>
          </div>
          )
        ))}
      </div>
      {locked && <TeaserMore hidden={hiddenCount} unit="편" onUpgrade={onUpgrade} />}
    </div>
  );
};

export default ContentRanking;
