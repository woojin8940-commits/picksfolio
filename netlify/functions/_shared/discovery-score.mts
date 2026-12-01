/**
 * 인플루언서 발굴 — 심사 점수(기준 2).
 *
 * 같은 카테고리 · 같은 등급 안에서 상대 순위(백분위)로 매긴다. 고정 기준(예: 조회 3배 이상 만점)은 상위권이
 * 모두 만점에 몰려 차이가 안 났다.
 *
 *   평소 릴스 반응 30   최근 릴스 5개 조회수 중앙값 ÷ 팔로워 (백분위)
 *   꾸준히 터짐   15   최근 릴스 5개 중 팔로워 이상 조회된 비율 (백분위)
 *   좋아요 · 댓글 15   (평균 좋아요 + 평균 댓글) ÷ 팔로워, 이벤트 게시물 포함 (백분위)
 *   광고 반응     15   광고 반응 ÷ 일반 반응. 광고는 원래 낮으니 60% 이상이면 만점, 20% 이하 0점 (절대 기준)
 *   성장세       15   1주 이상 전 기록 대비 주당 팔로워 증가율 (백분위)
 *   활동         10   최근 30일 게시 수(8개 만점) 60% + 마지막 게시일 40% (절대 기준)
 *
 * 값이 없는 항목(릴스를 아직 못 받음 · 광고 게시물 없음 · 기록이 1주 미만)은 빼고, 나머지 비중으로 100점을 나눈다.
 */

export const TIER_LIMIT: Record<string, number> = { nano: 100, micro: 100, macro: 100, mega: 30 };

type Row = Record<string, any>;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

function percentiles(values: (number | null)[]): (number | null)[] {
  const present = values.map((v, i) => [v, i] as const).filter(([v]) => v !== null) as [number, number][];
  const out: (number | null)[] = values.map(() => null);
  if (!present.length) return out;
  const sorted = [...present].sort((a, b) => a[0] - b[0]);
  const m = sorted.length;
  // 같은 값은 같은 순위(평균 순위)로.
  let i = 0;
  while (i < m) {
    let j = i;
    while (j + 1 < m && sorted[j + 1][0] === sorted[i][0]) j++;
    const rank = (i + j) / 2;
    for (let k = i; k <= j; k++) out[sorted[k][1]] = m === 1 ? 1 : rank / (m - 1);
    i = j + 1;
  }
  return out;
}

const DAY = 86_400_000;

export function scoreRows(rows: Row[], now = Date.now()) {
  const reel = rows.map((r) => (r.reels_collected_at ? n(r.view_rate) : n(r.view_rate) || null));
  const hits = rows.map((r) => (r.reels_collected_at && r.hit_rate !== null && r.hit_rate !== undefined ? n(r.hit_rate) : null));
  const eng = rows.map((r) => {
    const f = n(r.followers) || 0;
    return f ? ((n(r.avg_likes) || 0) + (n(r.avg_comments) || 0)) / f : null;
  });
  const growth = rows.map((r) => {
    const past = n(r.past_followers);
    const days = n(r.past_days);
    const f = n(r.followers);
    if (!past || !days || days < 6 || f === null) return null;
    return ((f - past) / past) * (7 / days);
  });
  const pReel = percentiles(reel);
  const pHits = percentiles(hits);
  const pEng = percentiles(eng);
  const pGrowth = percentiles(growth);

  return rows.map((r, i) => {
    const adRet = r.ad_retention === null || r.ad_retention === undefined ? null : n(r.ad_retention);
    const ad = adRet === null ? null : Math.max(0, Math.min(1, (adRet - 0.2) / 0.4));
    const last = r.last_post_at ? Date.parse(String(r.last_post_at)) : 0;
    const age = last ? (now - last) / DAY : Infinity;
    const recency = age <= 3 ? 1 : age <= 7 ? 0.7 : age <= 30 ? 0.4 : 0;
    const activity = 0.6 * Math.min((n(r.posts_30d) || 0) / 8, 1) + 0.4 * recency;

    const parts: [string, number | null, number][] = [
      ["reels", pReel[i], 30],
      ["hits", pHits[i], 15],
      ["engagement", pEng[i], 15],
      ["ad", ad, 15],
      ["growth", pGrowth[i], 15],
      ["activity", activity, 10],
    ];
    const used = parts.filter(([, v]) => v !== null);
    const total = used.reduce((a, [, , w]) => a + w, 0) || 1;
    let score = used.reduce((a, [, v, w]) => a + (v as number) * w, 0) * (100 / total);
    // 참여율이 비정상적으로 높으면(25% 초과) 절반만 준다.
    if ((n(r.engagement_rate) || 0) > 25) score *= 0.5;
    const breakdown = Object.fromEntries(parts.map(([k, v]) => [k, v === null ? null : Math.round(v * 100)]));
    return {
      row: r,
      score: Math.round(score * 10) / 10,
      breakdown,
      growthWeekly: growth[i] === null ? null : Math.round((growth[i] as number) * 1000) / 10,
    };
  });
}
