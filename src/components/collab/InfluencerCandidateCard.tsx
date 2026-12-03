import React, { useState } from 'react';
import { formatCountKo, formatKoreanWon, formatNumberWithCommas, parseWonText } from '../../utils/formatters';
import { reelTrendOf, trendIsVolatile, trendTone } from '../../utils/reelTrend';
import { MediaLink, MediaThumb } from './MediaThumb';
import { ReelStats } from '../DiscoveryMedia';
import { copyText } from '../../utils/clipboard';

/**
 * 인플루언서 후보 카드.
 *
 * 리스트업 화면 세 곳(브랜드 명단 · 담당자 풀 · 담당자 명단)과 지원자 목록이 같은
 * 카드를 쓴다. 브랜드가 사람을 고를 때 보는 숫자가 화면마다 다르게 생기면, 고른
 * 근거를 나중에 맞춰 볼 수 없다.
 *
 * ── 그림을 크게 두는 이유 ──
 *
 * 예전에는 카드 하나를 한 줄로 접어 두고 썸네일을 42px 조각으로 오른쪽에 붙였다.
 * 한 화면에 여러 명을 담는 데는 좋았지만, 그 크기로는 어떤 영상인지 알아볼 수 없어
 * 그림을 실은 뜻이 사라졌다 — 브랜드는 결국 숫자만 보고 고르거나, 계정 하나하나를
 * 인스타그램에서 다시 열어 봐야 했다. 사람을 고르는 마지막 판단은 "이 계정 톤이
 * 우리 제품과 맞는가"이고, 그건 숫자가 아니라 그림이 답한다.
 *
 * 그래서 릴스 3편을 카드 폭을 셋으로 나눠 채운다. 세로 9:16 을 그대로 늘리면 카드
 * 하나가 화면을 다 먹으므로 4:5 로 잘라, 알아볼 수 있는 크기와 여러 명을 견주는
 * 스크롤 사이를 맞춘다.
 *
 *   겉(항상 보임): 인스타 아이디·출처 배지 · 최근 릴스 3편(크게) · 릴스 동향 배지 ·
 *                  담당자 추천 이유 · 팔로워 / 평균 조회수 / 광고비
 *   안(펼쳐야 보임): 릴스 동향 설명, 피드 그림, 소개, 나머지 단가, 링크,
 *                  그리고 부르는 쪽이 넘긴 details(연락처처럼 고른 뒤에 필요한 것)
 *
 * 고르는 동작(children)은 접지 않는다. 수락 버튼을 펼침 안에 두면 결정한 사람이
 * 버튼을 찾느라 한 번 더 눌러야 한다.
 *
 * ── 숫자 옆의 출처 표시 ──
 *
 * 팔로워·평균 조회수는 본인이 적은 값일 수도 있고 메타 API 로 받아온 값일 수도 있다.
 * 둘을 같은 굵기로 보여주면 브랜드는 어느 숫자도 믿지 않게 된다.
 *
 * ── 릴스 3편과 동향 ──
 *
 * 조회수 하나만 보면 터진 영상 한 개로 계정 전체를 잘못 판단한다. 그래서 최근 3편을
 * 편별 조회수와 함께 싣고, 최근 절반과 그 이전 절반을 비교한 동향을 배지로 붙인다.
 * 최고와 최저가 몇 배씩 벌어지는 계정은 평균 조회수를 그대로 믿을 수 없다는 뜻이라
 * 펼침 안에 그 경고를 적는다.
 *
 * 릴스·피드는 메타 API 로만 채워진다(recent_feed / recent_reels). 본인 입력 계정에는
 * 이 영역이 아예 나오지 않는다 — 빈 칸을 그려 두면 "활동을 안 하는 사람"으로 잘못
 * 읽히므로, 데이터가 없으면 자리를 접는다.
 *
 * 그림을 누르면 인스타에서 그 게시물이 열린다. 수락 전 브랜드 화면에서도 열린다 —
 * 서버가 지우는 것은 실명·픽스폴리오 아이디·캡션이고, 게시물 주소는 내보낸다
 * (campaign-listup.mts 의 maskSnapshot). 단 링크가 비어 오는 경우(수기 입력 계정,
 * 오래 전에 굳은 스냅샷)도 있으므로, 카드는 링크 없이도 그림이 보이게 그린다.
 */

export type CandidateMetrics = {
  username: string;
  profileImage?: string;
  name?: string;
  instagramHandle?: string;
  instagramUrl?: string;
  followers?: number;
  avgViews?: number;
  avgLikes?: number;
  avgComments?: number;
  reelsCount?: number;
  metricsSource?: string;
  recentReels?: any[];
  recentFeed?: any[];
  syncedAt?: string;
  intro?: string;
  categories?: string;
  adPrice?: string;
  postPrice?: string;
  shortPrice?: string;
};

/** 명단 행(snapshot)과 후보 풀 항목을 같은 모양으로 맞춘다. */
export const metricsFrom = (raw: any): CandidateMetrics => {
  const snap = raw?.snapshot && typeof raw.snapshot === 'object' ? raw.snapshot : raw || {};
  return {
    username: String(raw?.influencerUsername || raw?.username || snap.username || ''),
    profileImage: snap.profileImage || raw?.profileImage || '',
    name: snap.name || raw?.name || '',
    instagramHandle: snap.instagramHandle || raw?.instagramHandle || '',
    instagramUrl: snap.instagramUrl || raw?.instagramUrl || '',
    followers: Number(snap.followers || raw?.followers || 0),
    avgViews: Number(snap.avgViews || raw?.avgViews || 0),
    avgLikes: Number(snap.avgLikes || raw?.avgLikes || 0),
    avgComments: Number(snap.avgComments || raw?.avgComments || 0),
    reelsCount: Number(snap.reelsCount || raw?.reelsCount || 0),
    metricsSource: snap.metricsSource || raw?.metricsSource || '',
    recentReels: Array.isArray(snap.recentReels)
      ? snap.recentReels
      : Array.isArray(raw?.recentReels)
        ? raw.recentReels
        : [],
    recentFeed: Array.isArray(snap.recentFeed)
      ? snap.recentFeed
      : Array.isArray(raw?.recentFeed)
        ? raw.recentFeed
        : [],
    syncedAt: snap.syncedAt || raw?.syncedAt || '',
    intro: snap.intro || raw?.intro || '',
    categories: snap.categories || raw?.categories || '',
    adPrice: snap.adPrice || raw?.adPrice || '',
    postPrice: snap.postPrice || raw?.postPrice || '',
    shortPrice: snap.shortPrice || raw?.shortPrice || '',
  };
};

/**
 * 캠페인 형식이 숏폼 계열인지 피드 계열인지. 판정 기준은 서버가 지급 단가를 채울 때
 * 쓰는 것과 같다(campaign-listup.mts 의 registeredPayoutFee). 같은 기준으로 갈라야
 * 화면에서 강조된 단가와 실제로 제안에 들어가는 금액이 어긋나지 않는다.
 */
export const formatKindOf = (contentFormat?: string | null): 'short' | 'post' | '' =>
  /short|reel|릴스|숏|영상|video/i.test(String(contentFormat || ''))
    ? 'short'
    : /post|feed|피드|게시물|이미지|image/i.test(String(contentFormat || ''))
      ? 'post'
      : '';

/**
 * 이 캠페인 형식에 해당하는 등록 단가를 원 단위 숫자로. 후보를 단가순으로 세우는
 * 쪽과 카드가 같은 값을 봐야 "싼 순서"가 카드에 적힌 금액과 맞는다. 형식을 모르는
 * 캠페인에서는 숏폼 단가를 먼저 보고, 없으면 게시물 단가를 쓴다.
 */
export const registeredPriceOf = (raw: any, contentFormat?: string | null): number => {
  const m = metricsFrom(raw);
  const kind = formatKindOf(contentFormat);
  const pick =
    kind === 'post'
      ? m.postPrice || ''
      : kind === 'short'
        ? m.shortPrice || ''
        : m.shortPrice || m.postPrice || '';
  return parseWonText(pick);
};

/** 정렬에 쓰는 값. 목록을 정렬하는 쪽과 카드가 같은 규칙으로 숫자를 꺼내야 한다. */
export const candidateSortValues = (raw: any) => {
  const m = metricsFrom(raw);
  return { followers: m.followers || 0, avgViews: m.avgViews || 0 };
};

export type MediaSlot = {
  id: string;
  thumbnailUrl: string;
  permalink: string;
  /** 릴스만 조회수를 갖는다. 피드 사진에는 조회수 지표가 없다. */
  views: number;
  likes: number | null;
  comments: number | null;
  isReel: boolean;
  isVideo: boolean;
};

/** 카드 그림 칸 수. 항상 셋이다 — 이유는 buildMediaStrip 주석에 적었다. */
export const MEDIA_SLOTS = 3;

/**
 * 카드 앞면 그림 세 칸을 만든다.
 *
 * 예전에는 릴스 편수에 따라 칸 수를 바꿨다(한두 편이면 2칸, 셋이면 3칸). 그림을
 * 크게 보여 주려는 뜻이었지만 결과는 반대였다 — 릴스가 한 편뿐인 계정에서 그
 * 한 편이 카드 폭의 절반을 4:5 로 차지해, 후보 한 명이 화면 한 장을 다 먹었다.
 * 그러면 여러 명을 나란히 견줄 수 없고, 카드가 크다고 정보가 늘어나지도 않는다.
 *
 * 그래서 칸 수를 셋으로 고정하고, 릴스로 못 채운 자리를 최근 피드로 잇는다.
 * 계정 톤을 읽는 데 필요한 것은 "릴스인지 사진인지"가 아니라 최근에 무엇을
 * 올렸는지이고, 카드 높이는 계정마다 같아야 훑는 눈이 같은 자리에서 멈춘다.
 * 릴스는 조회수를 함께 실어 피드 사진과 구분한다.
 *
 * reelsOnly 는 그 예외다. 지원자 목록처럼 "이 사람이 숏폼을 어떻게 만드는가"만
 * 보는 자리에서는 사진으로 칸을 메우면 판단에 쓰이지 않는 그림이 절반을 차지한다.
 * 이때는 릴스와 피드의 영상만 쓰고, 셋을 못 채우면 못 채운 채로 둔다.
 */
export const buildMediaStrip = (
  reels: any[],
  feed: any[],
  opts?: { reelsOnly?: boolean },
): MediaSlot[] => {
  const slots: MediaSlot[] = [];
  const seen = new Set<string>();

  const push = (item: any, isReel: boolean) => {
    if (slots.length >= MEDIA_SLOTS) return;
    const id = String(item?.id || '');
    // 릴스는 피드에도 같이 들어온다(둘 다 메타의 media 목록에서 나온다). 같은
    // 게시물을 두 칸에 그리면 최근 게시물이 셋인 계정으로 잘못 읽힌다.
    if (id && seen.has(id)) return;
    if (id) seen.add(id);
    slots.push({
      id: id || `${isReel ? 'reel' : 'feed'}-${slots.length}`,
      thumbnailUrl: String(item?.thumbnailUrl || ''),
      permalink: String(item?.permalink || ''),
      views: Number(item?.views || 0),
      likes: typeof item?.likes === 'number' ? item.likes : null,
      comments: typeof item?.comments === 'number' ? item.comments : null,
      isReel,
      isVideo: isReel || String(item?.mediaType || '').toUpperCase() === 'VIDEO',
    });
  };

  for (const reel of Array.isArray(reels) ? reels : []) push(reel, true);
  for (const item of Array.isArray(feed) ? feed : []) {
    const isVideo = String(item?.mediaType || '').toUpperCase() === 'VIDEO';
    // 릴스 전용 칸에서는 피드의 영상만 잇는다. 메타는 릴스를 피드 목록에도 함께
    // 내려 주므로, 릴스 목록이 짧아도 여기서 숏폼이 더 나오는 계정이 있다.
    if (opts?.reelsOnly && !isVideo) continue;
    push(item, opts?.reelsOnly ? true : false);
  }
  return slots;
};

/** 지표 출처. 클래스 이름은 문자열 조립 없이 표에서 꺼내야 Tailwind 가 살려 둔다. */
const SOURCE_BADGE: Record<string, { label: string; cls: string }> = {
  meta_api: { label: '메타 연동 확인', cls: 'bg-emerald-50 text-emerald-600' },
  self: { label: '본인 입력', cls: 'bg-amber-50 text-amber-600' },
  none: { label: '미등록', cls: 'bg-slate-100 text-slate-400' },
};

/**
 * 가로로 붙는 지표 칸.
 *
 * 값은 만 단위로 접어 짧게 적고(2.4만), 정확한 숫자는 title 로 단다. 후보를 나란히
 * 놓고 비교하는 자리라 자릿수보다 크기가 먼저 읽혀야 한다. 값에 색을 주는 이유도
 * 같다 — 카드를 훑을 때 눈이 먼저 닿는 곳이 팔로워·조회수여야 한다. 색은 픽스폴리오
 * 파랑(--color-blue-primary)이다. 강조색을 브랜드 색 밖에서 가져오면, 다른 회사
 * 서비스에서 그대로 옮겨 온 화면처럼 보인다.
 *
 * 여기에는 자릿수가 정해진 숫자만 넣는다. 광고비처럼 길이를 알 수 없는 자유 문장은
 * 이 칸에 넣으면 잘리므로 아래 폭 전체 줄에 따로 적는다.
 */
const Stat: React.FC<{ label: string; value: string; title?: string; hint?: string }> = ({
  label,
  value,
  title,
  hint,
}) => (
  <div className="min-w-0">
    <p className="text-[12px] text-slate-400 font-black uppercase truncate">{label}</p>
    <p className="text-[17px] md:text-[19px] text-blue-600 font-black truncate" title={title}>
      {value}
    </p>
    {hint ? <p className="text-[12px] text-slate-400 font-medium truncate">{hint}</p> : null}
  </div>
);

/**
 * 담당자에게만 내려오는 성함·연락처.
 *
 * 명단을 훑다가 마음에 드는 사람이 나오면 담당자가 하는 다음 한 걸음은 전화다.
 * 그 번호를 찾으러 등록서 화면을 따로 열게 하지 않기 위해 카드 펼침 안에 둔다.
 * 겉이 아니라 펼침인 이유는 고를 때 필요한 것은 숫자와 릴스이고, 연락처는 고른
 * 뒤에 쓰는 값이기 때문이다 — 겉에 두면 카드 하나가 화면을 다 차지한다.
 *
 * 서버가 담당자 응답에만 contact 를 싣는다(campaign-listup.mts 의 loadManagerContacts).
 * 브랜드·인플루언서 응답에는 이 값이 아예 없으므로 이 자리도 그려지지 않는다.
 *
 * 담당자 캠페인 화면의 '선정된 인플루언서' 목록도 같은 칸을 쓴다(export 한 이유다) —
 * 연락처를 보여 주는 자리가 두 벌이 되면 한쪽만 고쳐져 전화·복사 동작이 갈라진다.
 */
export const ContactPanel: React.FC<{ contact: any; fallbackName?: string }> = ({
  contact,
  fallbackName,
}) => {
  const [copied, setCopied] = useState('');
  const entries: any[] = Array.isArray(contact?.entries) ? contact.entries : [];
  const name = String(contact?.name || fallbackName || '').trim();

  // 담당자는 대부분 컴퓨터로 명단을 본다. tel: 링크만 두면 번호를 손으로 다시
  // 적어야 하므로 누르면 바로 복사되게 한다. 클립보드를 못 쓰는 환경에서는
  // 링크 동작만 남는다.
  const copy = async (value: string) => {
    if (!(await copyText(value))) return;
    setCopied(value);
    window.setTimeout(() => setCopied(''), 1500);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
      <p className="text-[12px] text-slate-400 font-black">연락처 · 담당자만 보임</p>

      <div className="flex items-center gap-2">
        <svg
          className="w-3.5 h-3.5 text-slate-400 flex-shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
          />
        </svg>
        {name ? (
          <span className="text-xs text-slate-800 font-bold">{name}</span>
        ) : (
          <span className="text-xs text-slate-400 font-medium">성함 미등록</span>
        )}
      </div>

      {entries.map((e, i) => {
        const value = String(e?.value || '');
        // 카톡 아이디는 걸 수 있는 주소가 없다 — 복사해서 친구 추가에 쓴다.
        const kind =
          e?.kind === 'phone' || e?.kind === 'email' || e?.kind === 'kakao' ? e.kind : 'text';
        const href =
          kind === 'phone'
            ? `tel:${value.replace(/[^\d+]/g, '')}`
            : kind === 'email'
              ? `mailto:${value}`
              : '';
        return (
          <div key={`${value}-${i}`} className="flex items-center gap-2">
            {kind === 'kakao' ? (
              <svg
                className="w-3.5 h-3.5 text-amber-500 flex-shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 01-2.6-.34L4 21l1.4-3.6A7.5 7.5 0 013 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                />
              </svg>
            ) : kind === 'email' ? (
              <svg
                className="w-3.5 h-3.5 text-blue-500 flex-shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                />
              </svg>
            ) : (
              <svg
                className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
                />
              </svg>
            )}
            {href ? (
              <a
                href={href}
                className="text-xs text-slate-800 font-bold hover:underline break-all"
              >
                {value}
              </a>
            ) : (
              <span className="text-xs text-slate-800 font-bold break-all">{value}</span>
            )}
            {/* 어디에 적어 낸 값인지. 등록서와 지원서의 번호가 다를 때 어느 쪽으로
                걸지는 담당자가 판단한다. */}
            {e?.source && (
              <span className="text-[12px] text-slate-400 font-bold flex-shrink-0">{e.source}</span>
            )}
            <button
              type="button"
              onClick={() => copy(value)}
              className="ml-auto px-2 py-0.5 rounded-md text-[12px] font-black bg-slate-100 text-slate-500 hover:bg-slate-200 flex-shrink-0"
            >
              {copied === value ? '복사됨' : '복사'}
            </button>
          </div>
        );
      })}

      {entries.length === 0 && (
        <p className="text-[12.5px] text-slate-400 font-medium">
          등록된 연락처가 없습니다. 인스타 DM 으로 연락해 주세요.
        </p>
      )}
    </div>
  );
};

interface InfluencerCandidateCardProps {
  /** 명단 행 또는 후보 풀 항목. 둘 다 그대로 넣을 수 있다. */
  data: any;
  /** 카드 오른쪽 위에 놓을 배지(선택 상태 · 제안 상태). */
  badges?: React.ReactNode;
  /** 카드 아래에 놓을 동작 영역. 접히지 않는다. */
  children?: React.ReactNode;
  /** 펼쳤을 때만 나오는 부가 정보(연락처·링크처럼 고른 뒤에 필요한 것). */
  details?: React.ReactNode;
  /** 담당자가 붙인 추천 이유. */
  note?: string;
  /** 처음부터 펼친 상태로 그린다. 후보가 한 명뿐인 화면에서 쓴다. */
  defaultExpanded?: boolean;
  /**
   * 카드에 실을 그림의 종류.
   *
   * 'mixed'(기본) — 릴스로 시작해 피드 사진으로 세 칸을 채운다. 계정 톤을 보는 자리.
   * 'reels' — 릴스·숏폼만 최대 세 편. 지원자 목록처럼 "숏폼을 어떻게 만드는가"만
   *           보는 자리에서 쓴다. 피드 사진 영역도 함께 접힌다.
   */
  mediaMode?: 'mixed' | 'reels';
  /**
   * 이 카드를 보고 있는 캠페인의 콘텐츠 형식('shortform' · 'feed').
   *
   * 인플루언서는 피드 단가와 숏폼 단가를 따로 등록한다. 그 둘을 나란히 적어 두면
   * 어느 쪽이 이 캠페인의 값인지는 보는 사람이 매번 머리로 맞춰야 하고, 실제로
   * 명단에 올릴 때 다른 형식의 단가를 그대로 옮겨 적는 일이 생겼다. 형식을 넘겨
   * 주면 해당하는 줄을 위로 올려 강조하고, 다른 형식은 참고용으로 내려 둔다.
   * 캠페인 맥락이 없는 화면(인플루언서 검색 등)은 넘기지 않으면 예전대로 나란히
   * 보인다.
   */
  contentFormat?: string;
  /**
   * 브랜드 화면에서 쓰는 단가 — 픽스폴리오 담당자가 정한 제시가.
   *
   * 이 값을 넘기면 인플루언서가 등록한 단가 대신 이 금액만 보여 준다(금액이 0 이면
   * "담당자 안내 예정"). 브랜드에게 보이는 단가는 언제나 담당자가 정한 금액이어야 한다.
   * 담당자 화면은 넘기지 않는다 — 등록 단가를 보고 제시가를 정해야 하기 때문이다.
   */
  managerPrice?: { fee?: number; secondUseFee?: number } | null;
  /**
   * 배지를 어디에 둘지. 'right'(기본)는 아이디 줄 오른쪽, 'below'는 아이디 줄 아래 한 줄.
   * 배지가 많은 화면(운영자 크리에이터 명단)은 'below'를 쓴다 — 오른쪽에 몰아 두면
   * 아이디 칸이 좁아져 아이디 · 출처 글자가 세로로 꺾인다.
   */
  badgesPlacement?: 'right' | 'below';
  /** 광고비 줄을 감춘다. 수수료로 정산하는 어필리에이트 지원자 목록처럼 단가가 의미 없는 자리에서 쓴다. */
  hidePrice?: boolean;
}

const InfluencerCandidateCard: React.FC<InfluencerCandidateCardProps> = ({
  data,
  badges,
  badgesPlacement = 'right',
  children,
  details,
  note,
  defaultExpanded,
  mediaMode = 'mixed',
  contentFormat,
  managerPrice,
  hidePrice,
}) => {
  const [expanded, setExpanded] = useState(!!defaultExpanded);
  const m = metricsFrom(data);
  const source = SOURCE_BADGE[m.metricsSource || 'none'] || SOURCE_BADGE.none;
  const allReels = m.recentReels || [];
  const trend = reelTrendOf(allReels);
  const reelsOnly = mediaMode === 'reels';
  // 릴스 전용 카드에서는 피드 사진을 아예 다루지 않는다. 겉의 세 칸만 바꾸고
  // 펼침 안에 사진 아홉 칸을 그대로 두면, 사진을 빼려던 자리에 더 많은 사진이 남는다.
  const feed = reelsOnly ? [] : (m.recentFeed || []).slice(0, 9);
  // 릴스로 시작해 피드로 잇는 그림 세 칸. 릴스가 한 편뿐인 계정에서도 카드 높이가
  // 같아야 후보 여러 명을 나란히 견줄 수 있다.
  const media = buildMediaStrip(allReels, m.recentFeed || [], { reelsOnly });
  const reelSlots = media.filter(slot => slot.isReel).length;

  /**
   * 단가.
   *
   * 브랜드가 후보를 고를 때 마지막으로 보는 값이라 잘려서는 안 된다. 예전에는
   * 팔로워·조회수와 나란히 3분할 칸에 넣고 넘치면 말줄임(...)으로 잘랐는데,
   * 단가는 "게시물 30만원 / 숏폼 50만원" 같은 자유 문장이라 실제로는 대부분
   * 잘려 나갔다 — 값이 있는데 못 읽는 상태가 제일 나쁘다. 그래서 단가는 숫자 칸에서
   * 빼내 아래 한 줄(폭 전체)로 내리고, 항목마다 줄을 나눠 전부 적는다.
   *
   * 게시물·숏폼 단가가 따로 있으면 그것이 원본이고, 광고비(ad_price)는 그 둘을
   * 합쳐 만든 문장이므로 같이 적지 않는다(같은 값이 두 번 보인다). 둘 다 없을 때만
   * 광고비 문장을 '/' 로 갈라 줄별로 적는다.
   */
  const rawPriceLines: Array<{ label: string; value: string }> =
    m.postPrice || m.shortPrice
      ? ([
          m.postPrice ? { label: '게시물', value: m.postPrice } : null,
          m.shortPrice ? { label: '숏폼', value: m.shortPrice } : null,
        ].filter(Boolean) as Array<{ label: string; value: string }>)
      : String(m.adPrice || '')
          .split('/')
          .map(part => part.trim())
          .filter(Boolean)
          .map(part => {
            // "게시물 30만원" 처럼 앞에 항목 이름이 붙어 오면 그대로 라벨로 쓴다.
            const matched = part.match(/^(게시물|숏폼|릴스|스토리|영상|광고)\s+(.+)$/);
            return matched
              ? { label: matched[1], value: matched[2] }
              : { label: '광고', value: part };
          });

  /**
   * 이 캠페인의 형식에 해당하는 단가 줄을 앞으로.
   *
   * 판정 기준은 서버가 지급 단가를 채울 때 쓰는 것과 같다
   * (registeredPayoutFee — 숏폼 계열이면 숏폼 단가, 피드 계열이면 게시물 단가).
   * 같은 기준으로 갈라야 화면에서 강조된 줄과 실제로 제안에 들어가는 금액이 어긋나지
   * 않는다.
   */
  const formatKind = formatKindOf(contentFormat);
  const matchesFormat = (label: string) =>
    formatKind === 'short'
      ? ['숏폼', '릴스', '영상'].includes(label)
      : formatKind === 'post'
        ? ['게시물', '피드'].includes(label)
        : false;
  const priceLines = (
    formatKind
      ? [...rawPriceLines].sort(
          (a, b) => Number(matchesFormat(b.label)) - Number(matchesFormat(a.label)),
        )
      : rawPriceLines
  ).map(line => ({ ...line, match: formatKind ? matchesFormat(line.label) : false }));
  /** 캠페인 형식은 아는데 그 형식의 단가가 등록되지 않은 사람. 담당자가 물어봐야 한다. */
  const formatPriceMissing = Boolean(formatKind) && priceLines.length > 0 && !priceLines[0].match;

  /**
   * 카드 맨 위 한 줄은 인스타 아이디다.
   *
   * 예전에는 등록 이름을 먼저 뒀는데, 브랜드가 이 사람을 다시 찾아보는 단서는
   * 이름이 아니라 계정이다("김하실"로는 아무 데서도 못 찾는다). 그래서 아이디를
   * 크게 올리고, 이름·카테고리는 그 아래 한 줄로 접는다. 리스트업처럼 서버가
   * 아이디를 지워 보내는 화면에서는 가려진 이름이 그 자리를 대신한다.
   */
  const handle = m.instagramHandle || m.username;
  const idLine = handle ? `@${handle}` : m.name || '비공개';
  const subLine = [
    m.name && handle ? m.name : '',
    m.instagramHandle && m.username && m.instagramHandle !== m.username
      ? `픽스폴리오 @${m.username}`
      : '',
    m.categories || '',
  ]
    .filter(Boolean)
    .join(' · ');

  // 펼침 안에 실을 것이 하나도 없으면 버튼을 만들지 않는다. 눌러도 아무 일이 없는
  // 버튼이 목록에 줄줄이 있으면 다른 카드의 펼침까지 안 눌러 보게 된다.
  // 추천 이유(note)는 겉에 두므로 여기서 세지 않는다.
  // 연락처는 담당자 응답에만 실려 온다. 지표가 비어 있는 후보라도 연락처가 있으면
  // 펼칠 것이 있는 카드다.
  const contact = data?.contact && typeof data.contact === 'object' ? data.contact : null;
  const hasMore = !!(
    feed.length > 0 ||
    trend ||
    m.intro ||
    m.instagramUrl ||
    contact ||
    details
  );

  /**
   * 그림 한 칸. 폭은 카드를 셋으로 나눈 칸이 정하고, 그림은 4:5 로 자른다.
   * 9:16 을 그대로 두면 카드 하나가 화면을 다 먹어 여러 명을 견줄 수 없고, 폭을
   * 고정한 조각으로 두면 무슨 영상인지 알아볼 수 없다.
   *
   * 조회수 줄은 릴스에만 붙는다. 피드 사진에는 조회수 지표 자체가 없어서, 같은
   * 자리에 '비공개'라고 적으면 값을 숨긴 계정으로 잘못 읽힌다.
   */
  const mediaThumb = (slot: MediaSlot) => {
    const hasStats = slot.views > 0 || slot.likes !== null || slot.comments !== null;
    const inner = (
      <div className="relative overflow-hidden rounded-lg">
        {/* 메타 주소는 만료된다. 죽은 주소는 회색 자리로 남겨 "게시물이 없는
            계정"과 구분한다(MediaThumb 주석). */}
        <MediaThumb
          src={slot.thumbnailUrl}
          label={slot.isVideo ? '영상' : '사진'}
          className="w-full aspect-[4/5] rounded-lg"
        />
        {/* 반응 수치는 콘텐츠 랭킹과 같은 자리(썸네일 아래쪽). 피드 사진은 조회수가 없어 좋아요 · 댓글만. */}
        {hasStats && (
          <ReelStats size="sm" views={slot.isReel ? slot.views : null} likes={slot.likes} likesHidden={slot.likes === null} comments={slot.comments} />
        )}
      </div>
    );
    return (
      <MediaLink key={slot.id} permalink={slot.permalink} className="block">
        {inner}
      </MediaLink>
    );
  };

  return (
    <div className="bg-white rounded-xl border border-slate-100 p-3 md:p-4 flex flex-col h-full">
      {/* 인스타 아이디 · 출처 · 상태 배지를 한 줄에 둔다. 목록에서 사람을 구분하는
          것은 이 줄 하나뿐이고, 그 구분자는 계정 아이디다. */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {m.profileImage ? (
            <img
              src={m.profileImage}
              alt={`${idLine} 프로필`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
              className="w-9 h-9 rounded-full object-cover bg-slate-100 flex-shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-slate-100 flex-shrink-0 flex items-center justify-center text-[13px] font-black text-slate-300">
              {String(handle || m.name || '?').replace('@', '').slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-black text-slate-900 truncate min-w-0" title={idLine}>
                {idLine}
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[12px] font-black whitespace-nowrap flex-shrink-0 ${source.cls}`}>
                {source.label}
              </span>
            </div>
            {subLine && (
              <p className="text-[12.5px] text-slate-400 font-bold truncate">{subLine}</p>
            )}
          </div>
        </div>
        {badges && badgesPlacement === 'right' && (
          <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap justify-end">{badges}</div>
        )}
      </div>
      {badges && badgesPlacement === 'below' && (
        <div className="flex items-center gap-1.5 flex-wrap mt-2">{badges}</div>
      )}

      {/* 최근 게시물 세 칸. 계정 톤은 숫자가 아니라 그림이 답한다. 칸 수를 세 개로
          못박아 릴스가 한 편뿐인 계정도 같은 높이의 카드로 나온다 — 후보를 나란히
          견주는 화면에서 카드 크기가 사람마다 다르면 비교 자체가 안 된다. */}
      {media.length > 0 && (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <p className="text-[12px] text-slate-400 font-black uppercase">
              {reelsOnly
                ? `최근 릴스 · 숏폼 ${media.length}편`
                : reelSlots > 0
                  ? `최근 릴스 ${reelSlots}편`
                  : '최근 게시물'}
            </p>
            {trend && trend.percent !== null && (
              <span
                className={`px-1.5 py-0.5 rounded text-[12px] font-black ${trendTone(trend.percent).cls}`}
              >
                {trendTone(trend.percent).label} {trend.percent > 0 ? '+' : ''}
                {trend.percent}%
              </span>
            )}
          </div>
          {/* grid-cols-3 을 문자열로 조합하지 않고 그대로 적는다. 테일윈드는 소스에
              적힌 글자만 보고 클래스를 만든다. */}
          <div className="grid grid-cols-3 gap-2">
            {media.map(slot => mediaThumb(slot))}
          </div>
        </div>
      )}

      {/* 담당자 추천 이유는 그림 바로 아래 겉에 둔다. 왜 이 사람을 올렸는지가
          펼침 안에 숨어 있으면 브랜드는 그 이유를 못 보고 숫자만으로 거른다. */}
      {note && (
        <div className="mt-3 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
          <p className="text-[12px] text-slate-400 font-black mb-0.5">추천 이유</p>
          <p className="text-[12px] text-slate-600 font-medium whitespace-pre-wrap leading-relaxed">
            {note}
          </p>
        </div>
      )}

      {/* 좋아요는 싣지 않는다. 브랜드가 후보를 고를 때 쓰는 숫자는 도달(조회수)과
          그 값을 사는 가격이고, 좋아요를 나란히 두면 릴스 조회수와 사진 반응이
          섞여 비교 기준이 흐려진다. 평균 좋아요·댓글은 인사이트 점수 계산에는
          그대로 쓰인다. */}
      <div className="bg-slate-50 rounded-lg px-3 py-2 mt-3">
        <div className="grid grid-cols-2 gap-2">
          <Stat
            label="팔로워"
            value={m.followers ? formatCountKo(m.followers) : '—'}
            title={m.followers ? formatNumberWithCommas(m.followers) : ''}
          />
          <Stat
            label="평균 조회수"
            value={m.avgViews ? formatCountKo(m.avgViews) : '—'}
            title={m.avgViews ? formatNumberWithCommas(m.avgViews) : ''}
            hint={m.reelsCount ? `릴스 ${m.reelsCount}편 기준` : ''}
          />
        </div>

        {/* 광고비는 폭 전체를 쓴다. 자유 문장이라 길이를 정할 수 없으므로 자르지 않고
            줄을 늘린다 — 단가를 못 읽으면 브랜드는 이 카드에서 결정을 못 한다. */}
        {!hidePrice && (
        <div className="mt-2 pt-2 border-t border-slate-200/70">
          <p className="text-[12px] text-slate-400 font-black uppercase">광고비</p>
          {managerPrice !== undefined ? (
            Number(managerPrice?.fee || 0) > 0 ? (
              <div className="mt-0.5 space-y-0.5">
                <p className="text-[15px] md:text-[17px] text-blue-600 font-black break-keep leading-snug">
                  {formatKoreanWon(Number(managerPrice?.fee || 0))}
                </p>
                {Number(managerPrice?.secondUseFee || 0) > 0 && (
                  <p className="text-[12.5px] text-slate-500 font-bold">
                    2차 활용 {formatKoreanWon(Number(managerPrice?.secondUseFee || 0))}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[13px] text-slate-400 font-black break-keep leading-snug mt-0.5">
                담당자가 금액을 안내해 드립니다
              </p>
            )
          ) : priceLines.length > 0 ? (
            <div className="mt-0.5 space-y-0.5">
              {priceLines.map((p, i) => (
                <div key={`${p.label}-${i}`} className="flex items-baseline gap-1.5">
                  <span className="shrink-0 text-[12px] text-slate-400 font-black">{p.label}</span>
                  <span
                    className={`font-black break-keep leading-snug ${
                      formatKind && !p.match
                        ? 'text-[13px] text-slate-400'
                        : 'text-[15px] md:text-[17px] text-blue-600'
                    }`}
                  >
                    {p.value}
                  </span>
                  {p.match && (
                    <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-600 text-[11px] font-black">
                      이 캠페인
                    </span>
                  )}
                </div>
              ))}
              {formatPriceMissing && (
                <p className="text-[12px] font-bold text-amber-600 leading-relaxed break-keep">
                  이 캠페인 형식({formatKind === 'short' ? '숏폼' : '피드 게시물'})의 단가는 등록되어 있지 않습니다. 금액을 직접 확인해 주세요.
                </p>
              )}
            </div>
          ) : (
            <p className="text-[15px] md:text-[17px] text-slate-300 font-black">미기재</p>
          )}
        </div>
        )}
      </div>

      {hasMore && (
        <button
          onClick={() => setExpanded(v => !v)}
          aria-expanded={expanded}
          className="mt-2 inline-flex items-center gap-1 text-[12px] font-black text-slate-400 hover:text-slate-600"
        >
          {expanded ? '접기' : '자세히 보기'}
          <svg
            className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      )}

      {expanded && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-3">
          {/* 그림은 이미 겉에 크게 실었으므로 여기서는 숫자로 읽는 동향만 적는다. */}
          {allReels.length > 0 && (
            <div>
              <p className="text-[12px] text-slate-400 font-black uppercase mb-1">최근 릴스 동향</p>
              {trend ? (
                <p className="text-[12.5px] text-slate-500 font-medium leading-relaxed">
                  최근 {formatNumberWithCommas(trend.recent)}회
                  {trend.previous > 0 ? ` ← 이전 ${formatNumberWithCommas(trend.previous)}회` : ''}
                  {' · '}최고 {formatNumberWithCommas(trend.best)} / 최저{' '}
                  {formatNumberWithCommas(trend.worst)}
                  {trendIsVolatile(trend)
                    ? ' · 편차가 커서 평균보다 최저값을 기준으로 보는 편이 안전합니다'
                    : ''}
                </p>
              ) : (
                // 연동은 됐지만 조회수 권한을 못 받은 계정. "0회"로 적으면 안 본 영상이 된다.
                <p className="text-[12.5px] text-slate-500 font-medium">
                  조회수 비공개 계정으로 동향은 집계 전입니다
                </p>
              )}
            </div>
          )}

          {feed.length > 0 && (
            <div>
              <p className="text-[12px] text-slate-400 font-black uppercase mb-1.5">
                최근 피드 {feed.length}개
              </p>
              {/* 한 줄에 아홉 칸으로 늘어놓으면 칸 하나가 손톱만 해져 무엇이 찍혔는지
                  알 수 없다. 세 칸(넓은 화면은 다섯 칸)으로 줄여 그림을 키운다. */}
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {feed.map((f: any, i: number) => {
                  const isVideo = String(f?.mediaType || '').toUpperCase() === 'VIDEO';
                  return (
                    <MediaLink key={f?.id || i} permalink={f?.permalink} className="relative block">
                      <MediaThumb
                        src={f?.thumbnailUrl}
                        className="w-full aspect-square rounded-lg"
                      />
                      {isVideo && (
                        <span className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-white/80" />
                      )}
                    </MediaLink>
                  );
                })}
              </div>
            </div>
          )}

          {m.intro && (
            <p className="text-[12.5px] text-slate-600 font-medium whitespace-pre-wrap">{m.intro}</p>
          )}

          {m.instagramUrl && (
            <a
              href={m.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-[12.5px] text-blue-600 font-bold hover:underline break-all"
            >
              {m.instagramUrl}
            </a>
          )}

          {contact && <ContactPanel contact={contact} fallbackName={m.name} />}

          {details}
        </div>
      )}

      {/* 카드 높이는 한 줄에 놓인 옆 카드에 따라 달라진다. 고르는 버튼을 카드 아래에
          붙여 두지 않으면 두 카드의 버튼 높이가 어긋나 훑으면서 누르기 어렵다. */}
      {children && (
        <div className="mt-auto">
          <div className="mt-2.5 border-t border-slate-100 pt-2.5">{children}</div>
        </div>
      )}
    </div>
  );
};

export default InfluencerCandidateCard;
