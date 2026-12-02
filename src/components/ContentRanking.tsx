import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Heart, MessageCircle, RefreshCw } from 'lucide-react';
import { apiService } from '../services/apiService';
import { compact } from './admin/AdminInfluencerDiscovery';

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
  { key: 'macro', label: '매크로', range: '10만~50만' },
];

type Content = {
  rank: number;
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
};

const ago = (v: string) => {
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return '';
  const d = Math.floor((Date.now() - t) / 86_400_000);
  return d <= 0 ? '오늘' : `${d}일 전`;
};

/** 썸네일 + 마우스를 올리면 소리 없이 재생(영상 사본이 있을 때). 영상이 준비되기 전까지는 썸네일이 그대로 보인다. */
const Preview: React.FC<{ code: string; video?: boolean }> = ({ code, video }) => {
  const [hover, setHover] = useState(false);
  const [ready, setReady] = useState(false);
  return (
    <span className="absolute inset-0" onMouseEnter={() => setHover(true)} onMouseLeave={() => { setHover(false); setReady(false); }}>
      <img src={`/api/discovery-thumb?c=${encodeURIComponent(code)}`} alt="" loading="lazy" className="h-full w-full object-cover" />
      {video && hover && (
        <video
          src={`/api/discovery-video?c=${encodeURIComponent(code)}`}
          muted
          autoPlay
          loop
          playsInline
          preload="auto"
          onPlaying={() => setReady(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${ready ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </span>
  );
};

const ContentRanking: React.FC<{ token?: string }> = ({ token }) => {
  const [category, setCategory] = useState('beauty');
  const [tier, setTier] = useState('micro');
  const [items, setItems] = useState<Content[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await apiService.getContentRanking(category, tier, token);
    setLoading(false);
    if (res.error) return setError(res.error);
    setError('');
    setItems(res.contents || []);
  }, [category, tier, token]);

  useEffect(() => { void load(); }, [load]);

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
        <button type="button" onClick={() => void load()} className="ml-auto inline-flex items-center rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="새로고침">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {loading && items.length === 0 && <p className="py-16 text-center text-sm text-slate-400">불러오는 중…</p>}
      {!loading && !error && items.length === 0 && (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-16 text-center text-sm text-slate-400">아직 랭킹이 준비되지 않았어요. 릴스를 모으는 중이에요.</p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {items.map((c) => (
          <div key={c.code} className="group overflow-hidden rounded-xl border border-slate-200 bg-white">
            <a href={c.url} target="_blank" rel="noreferrer" className="relative block aspect-[9/16] overflow-hidden bg-slate-100">
              <Preview code={c.code} video={c.video} />
              <span className={`pointer-events-none absolute left-2 top-2 flex h-7 min-w-[28px] items-center justify-center rounded-md px-1.5 text-xs font-bold shadow-sm ${c.rank <= 3 ? 'bg-blue-600 text-white' : 'bg-white/95 text-slate-800'}`}>
                {c.rank}
              </span>
              {c.isAd && <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">광고</span>}
              <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-end bg-gradient-to-t from-black/60 to-transparent px-2.5 pb-2 pt-8 text-[11px] font-medium text-white/90">
                {ago(c.postedAt)}
              </span>
            </a>
            <div className="p-2.5">
              <a href={`https://www.instagram.com/${c.username}/`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2">
                <img src={`/api/discovery-avatar?u=${encodeURIComponent(c.username)}`} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-full bg-slate-100 object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-slate-900">{c.fullName || c.username}</span>
                  <span className="block truncate text-[11px] text-slate-400">@{c.username} · 팔로워 {compact(c.followers)}</span>
                </span>
              </a>
              <div className="mt-2.5 grid grid-cols-3 gap-1 border-t border-slate-100 pt-2">
                {[
                  { icon: Eye, label: '조회수', value: c.views },
                  { icon: Heart, label: '좋아요', value: c.likes },
                  { icon: MessageCircle, label: '댓글', value: c.comments },
                ].map((m) => (
                  <div key={m.label} className="min-w-0">
                    <div className="flex items-center gap-1 text-[10px] text-slate-400"><m.icon className="h-3 w-3" />{m.label}</div>
                    <div className="truncate text-[13px] font-semibold tabular-nums text-slate-900">{compact(m.value)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ContentRanking;
