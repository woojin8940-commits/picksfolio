import React, { useState } from 'react';
import { Eye, Heart, Lock, MessageCircle } from 'lucide-react';

/**
 * 인플루언서 랭킹 · 콘텐츠 랭킹 · AI 리스트업이 같이 쓰는 조각.
 *
 *   ReelPreview   서버가 보관한 썸네일 + 마우스를 올리면 소리 없이 재생(영상 사본이 있을 때)
 *   ReelStats     썸네일 아래쪽 반응 수치(조회수 · 좋아요 · 댓글, 좋아요를 숨긴 글은 '비공개')
 *   LockedAvatar  멤버십이 없는 브랜드에게 사진 대신 보이는 자리
 *   LockBanner    멤버십 안내 줄
 */

const fmt = (n: number) => {
  if (!n) return '0';
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}만`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}천`;
  return String(Math.round(n));
};

export const ReelPreview: React.FC<{ code: string; video?: boolean }> = ({ code, video }) => {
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

/** 잠긴 썸네일 자리: 흐린 색면 + 자물쇠. */
export const LockedThumb: React.FC<{ seed?: number }> = ({ seed = 0 }) => {
  const hues = ['from-slate-300 via-slate-200 to-blue-100', 'from-blue-200 via-slate-200 to-slate-300', 'from-slate-200 via-indigo-100 to-slate-300'];
  return (
    <span className={`absolute inset-0 flex items-center justify-center bg-gradient-to-br ${hues[seed % hues.length]}`}>
      <span className="absolute inset-0 backdrop-blur-sm" />
      <Lock className="relative h-5 w-5 text-white drop-shadow" />
    </span>
  );
};

export const ReelStats: React.FC<{ views?: number | null; likes?: number | null; likesHidden?: boolean; comments?: number | null; size?: 'sm' | 'md' }> = ({ views, likes, likesHidden, comments, size = 'md' }) => {
  const hasViews = typeof views === 'number' && views > 0;
  const hidden = likesHidden || likes === null || likes === undefined;
  const icon = size === 'sm' ? 'h-3 w-3' : 'h-4 w-4';
  return (
    <span className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/40 to-transparent text-white ${size === 'sm' ? 'px-1.5 pb-1.5 pt-6 text-[11px]' : 'flex items-center gap-2.5 px-2.5 pb-2.5 pt-10 text-[13px]'} font-semibold`}>
      {size === 'sm' ? (
        <>
          {hasViews && <span className="flex items-center gap-0.5"><Eye className={icon} />{fmt(views as number)}</span>}
          <span className={`flex items-center gap-1.5 ${hasViews ? 'mt-0.5 text-[10px] font-medium text-white/90' : ''}`}>
            <span className="inline-flex items-center gap-0.5"><Heart className={icon} />{hidden ? '비공개' : fmt(Number(likes || 0))}</span>
            <span className="inline-flex items-center gap-0.5"><MessageCircle className={icon} />{fmt(Number(comments || 0))}</span>
          </span>
        </>
      ) : (
        <>
          {hasViews && <span className="inline-flex items-center gap-1"><Eye className={icon} />{fmt(views as number)}</span>}
          <span className="inline-flex items-center gap-1" title={hidden ? '작성자가 좋아요 수를 숨겼어요' : undefined}>
            <Heart className={icon} />{hidden ? <span className="text-[11px] font-medium text-white/80">비공개</span> : fmt(Number(likes || 0))}
          </span>
          <span className="inline-flex items-center gap-1"><MessageCircle className={icon} />{fmt(Number(comments || 0))}</span>
        </>
      )}
    </span>
  );
};

export const LockedAvatar: React.FC<{ size?: number }> = ({ size = 56 }) => (
  <span
    className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-200 to-slate-300 text-white"
    style={{ width: size, height: size }}
  >
    <Lock style={{ width: size * 0.36, height: size * 0.36 }} />
  </span>
);

/** 가려진 이름 자리. */
export const LockedName: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-center gap-1.5 ${className}`}>
    <span className="h-3.5 w-24 rounded bg-slate-200" aria-hidden />
    <span className="text-xs font-medium text-slate-400">멤버십 공개</span>
  </span>
);

export const LockBanner: React.FC<{ onUpgrade?: () => void; what?: string }> = ({ onUpgrade, what = '인플루언서와 콘텐츠' }) => (
  <div className="flex flex-col gap-3 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3.5 sm:flex-row sm:items-center">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-blue-600 ring-1 ring-blue-100">
      <Lock className="h-4 w-4" />
    </span>
    <p className="flex-1 text-sm text-slate-700">
      순위와 반응 수치는 그대로 볼 수 있어요. <b className="font-semibold text-slate-900">멤버십을 시작하면 {what}가 누구인지</b> 바로 공개돼요.
    </p>
    {onUpgrade && (
      <button type="button" onClick={onUpgrade} className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500">
        멤버십 보기
      </button>
    )}
  </div>
);


/** 랭킹은 브랜드 멤버십 회원만 — 결제 전에는 목록 대신 이 안내를 보여 준다. */
export const RankingPaywall: React.FC<{ onUpgrade?: () => void; what: string }> = ({ onUpgrade, what }) => (
  <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center">
    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
      <Lock className="h-5 w-5" />
    </span>
    <p className="mt-4 text-lg font-semibold text-slate-900">{`${what}은 브랜드 멤버십 회원만 볼 수 있어요`}</p>
    <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
      멤버십을 시작하면 인플루언서 · 콘텐츠 · 브랜드 랭킹과 AI 리스트업을 바로 쓸 수 있어요. 캠페인 등록 · 진행 · 이력 · 광고 현황은 멤버십 없이도 이용할 수 있어요.
    </p>
    {onUpgrade && (
      <button type="button" onClick={onUpgrade} className="mt-5 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500">
        멤버십 보기
      </button>
    )}
  </div>
);
