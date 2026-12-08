/**
 * 인플루언서 발굴 — 심사 점수(기준 3).
 *
 * 팔로워는 등급(나노 · 마이크로 · 매크로 · 메가)을 나누는 데만 쓴다. 순위는 같은 카테고리 · 같은 등급 안에서
 * 실제 반응(조회수 · 좋아요 · 댓글)이 많은 사람이 위로 오도록, 같은 목록 안에서 로그 눈금(몇 배 더 많은지)으로 매긴다.
 *
 *   (2026-12 개편) 댓글 55 · 조회수 30(조회 대비 댓글이 적으면 깎음) · 좋아요 15 · 활동 0(조건으로만). 아래는 이전 설명.
 *   댓글         40   최근 게시물(고정 제외) 댓글 중앙값. 이벤트 · 추첨 · 공구 신청 게시물 댓글은 일반 게시물 댓글의 2배까지만 센다
 *   릴스 조회수   30   최근 릴스 5개 조회수 중앙값(한 번 터진 것에 흔들리지 않는 평소 조회수)
 *   좋아요       20   최근 게시물(고정 제외) 좋아요 중앙값
 *   활동         10   최근 30일 게시 수(8개 만점) 60% + 마지막 게시일 40%
 */

export const TIER_LIMIT: Record<string, number> = { nano: 100, micro: 100, macro: 100, mega: 50, all: 100 };
/** 틱톡은 등급을 나누지 않고 나노 · 마이크로 · 매크로(메가 포함)를 합쳐 100명만 본다. */
export const ALL_TIER = { key: "all", label: "나노~매크로", min: 1_000, max: 1_000_000_000 } as const;
export const ALL_TIER_KEYS = ["nano", "micro", "macro"];

import { COMMENT_TRIGGER, isEventPost } from "./influencer-discovery.mts";

type Row = Record<string, any>;

/**
 * 댓글 보정(이미 저장된 계정에도 적용): 최근 캡션 절반 이상이 '댓글 남기면 DM' · 이벤트 게시물이거나,
 * 댓글이 좋아요보다 많으면(키워드 댓글로 부풀려진 경우) 댓글은 좋아요의 30%까지만 센다.
 * 좋아요를 숨긴 계정은 그런 게시물이 절반 이상일 때 30%만 센다.
 */
export function adjustComments(r: Row, comments: number | null, likes: number | null): number | null {
  if (comments === null) return null;
  const caps = String(r.recent_captions || "").split(" / ").filter(Boolean);
  const trig = caps.filter((c) => COMMENT_TRIGGER.test(c) || isEventPost({ caption: c })).length;
  const mostlyTrigger = caps.length > 0 && trig / caps.length >= 0.5;
  // 좋아요 중앙값이 비었거나(-1 · 0, 좋아요 숨김 게시물 섞임) 작으면 평균 좋아요도 본다.
  const avgLikes = Number(r.avg_likes) || 0;
  const avgComments = Number(r.avg_comments) || 0;
  const l = Math.max(likes && likes > 0 ? likes : 0, avgLikes > 0 ? avgLikes : 0);
  const inflated = comments > l || avgComments > avgLikes;
  if (l > 0) {
    if (mostlyTrigger || inflated) return Math.min(comments, l * 0.3);
    return comments;
  }
  return mostlyTrigger ? comments * 0.3 : comments;
}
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

/**
 * 크기 점수(0~1): 로그 눈금으로 목록 안 하위 5% ~ 상위 1% 사이 어디쯤인지.
 * 백분위만 쓰면 상위권끼리는 반응이 10배 차이 나도 점수가 몇 점밖에 안 벌어졌다. 로그 눈금은 '몇 배 더 많은지'를 그대로 반영한다.
 */
function logScaled(values: (number | null)[]): (number | null)[] {
  const logs = values.map((v) => (v === null || v === undefined || !(v > 0) ? null : Math.log1p(v)));
  const present = (logs.filter((v) => v !== null) as number[]).sort((a, b) => a - b);
  if (!present.length) return logs.map(() => null);
  const q = (f: number) => present[Math.min(present.length - 1, Math.max(0, Math.round(f * (present.length - 1))))];
  const lo = q(0.05);
  const hi = q(0.99);
  const span = hi - lo || 1;
  return values.map((v, i) => (v === null || v === undefined ? null : logs[i] === null ? 0 : Math.max(0, Math.min(1, ((logs[i] as number) - lo) / span))));
}

const DAY = 86_400_000;

/**
 * 계정 무드(브랜드 적합성, AI 0~5점) 배율. 무드 칸이 없는 행(릴스 한 편 등)은 1,
 * 아직 못 본 계정(썸네일이 없어 점수가 비어 있음)은 중간보다 조금 높게.
 */
export function moodFactor(row: Row): number {
  if (!("ai_mood" in row)) return 1;
  const m = row.ai_mood;
  if (m === null || m === undefined || m === "") return 0.85;
  return [0.3, 0.45, 0.6, 0.8, 0.95, 1][Math.min(5, Math.max(0, Math.round(Number(m))))] ?? 0.85;
}

/**
 * 남성 크리에이터 배율. 브랜드 주 고객(20~30대 여성)과 결이 달라 다 빼지는 않고 점수를 낮춰,
 * 반응 · 무드가 특히 좋은 계정만 순위에 남게 한다.
 */
export const MALE_FACTOR = 0.7;
export function maleFactor(row: Row): number {
  return (row as any).ai_male === true ? MALE_FACTOR : 1;
}

export function scoreRows(rows: Row[], now = Date.now()) {
  const views = rows.map((r) => n(r.avg_views) || null);
  // 좋아요 · 댓글은 평소 반응(최근 게시물 중앙값, 고정 게시물 제외)으로 본다. 아직 계산 전인 계정은 평균으로.
  const has = (v: unknown) => v !== null && v !== undefined && v !== "";
  // 둘 다 비어 있으면(좋아요를 숨긴 콘텐츠) 좋아요 없이 매긴다.
  const likes = rows.map((r) => (has(r.med_likes) ? n(r.med_likes) : has(r.avg_likes) ? n(r.avg_likes) : null));
  // 댓글: 이벤트 게시물 댓글을 보정한 중앙값(없으면 보정 평균 → 실제 평균).
  const rawComments = rows.map((r) => (has(r.med_comments) ? n(r.med_comments) : has(r.avg_comments_adj) ? n(r.avg_comments_adj) : n(r.avg_comments)));
  const comments = rows.map((r, i) => adjustComments(r, rawComments[i], likes[i]));
  // 백분위 대신 로그 눈금(몇 배 더 많은지가 반영되게).
  const pViews = logScaled(views);
  const pLikes = logScaled(likes);
  const pComments = logScaled(comments);
  void percentiles;

  // 조회수 대비 댓글: 많이 보지만 댓글(소통 · 구매 반응)이 적은 계정은 조회수 점수를 깎는다.
  // 목록의 '조회 1만 회당 댓글' 중앙값의 절반에 못 미치면 그 비율만큼(최소 30%) 조회수 점수를 줄인다.
  const ratio = rows.map((_, i) => (views[i] && comments[i] !== null ? ((comments[i] as number) / (views[i] as number)) * 10_000 : null));
  const sortedRatio = (ratio.filter((v) => v !== null) as number[]).sort((a, b) => a - b);
  const medRatio = sortedRatio.length ? sortedRatio[Math.floor(sortedRatio.length / 2)] : 0;
  const viewPenalty = ratio.map((v) => (v === null || !medRatio ? 1 : Math.max(0.3, Math.min(1, v / (medRatio * 0.5)))));

  // 조회수 작업 의심: 조회수에 비해 좋아요 · 댓글이 둘 다 목록 중앙값의 35%에도 못 미치면 종합 점수 자체를 깎는다(최대 60%).
  // 좋아요나 댓글 중 하나라도 평범하면 깎지 않는다(조회만 많은 정보성 계정 등). 좋아요를 숨긴 계정은 댓글로만 본다.
  const likeRatio = rows.map((_, i) => (views[i] && likes[i] !== null ? (likes[i] as number) / (views[i] as number) : null));
  const sortedLike = (likeRatio.filter((v) => v !== null) as number[]).sort((a, b) => a - b);
  const medLike = sortedLike.length ? sortedLike[Math.floor(sortedLike.length / 2)] : 0;
  const inflation = rows.map((_, i) => {
    const lf = likeRatio[i] === null || !medLike ? null : Math.min(1, (likeRatio[i] as number) / (medLike * 0.35));
    const cf = ratio[i] === null || !medRatio ? null : Math.min(1, (ratio[i] as number) / (medRatio * 0.35));
    const ok = lf === null ? cf : cf === null ? lf : Math.max(lf, cf);
    return ok === null ? 1 : 0.4 + 0.6 * ok;
  });

  return rows.map((r, i) => {
    const last = r.last_post_at ? Date.parse(String(r.last_post_at)) : 0;
    const age = last ? (now - last) / DAY : Infinity;
    const recency = age <= 3 ? 1 : age <= 7 ? 0.7 : age <= 30 ? 0.4 : 0;
    const activity = 0.6 * Math.min((n(r.posts_30d) || 0) / 8, 1) + 0.4 * recency;

    const parts: [string, number | null, number][] = [
      ["comments", pComments[i], 55],
      ["views", pViews[i] === null ? null : (pViews[i] as number) * viewPenalty[i], 30],
      ["likes", pLikes[i], 15],
      // 활동(게시 횟수)은 점수에 넣지 않는다. 최근 30일 2개 이상 게시를 순위 조건으로만 쓴다.
      ["activity", activity, 0],
    ];
    const used = parts.filter(([, v]) => v !== null);
    const total = used.reduce((a, [, , w]) => a + w, 0) || 1;
    const score = used.reduce((a, [, v, w]) => a + (v as number) * w, 0) * (100 / total) * inflation[i] * moodFactor(r) * maleFactor(r);
    const breakdown: Record<string, number | null> = Object.fromEntries(parts.map(([k, v]) => [k, v === null ? null : Math.round(v * 100)]));
    if (inflation[i] < 1) breakdown.viewInflation = Math.round(inflation[i] * 100);
    if ((r as any).ai_male === true) breakdown.male = Math.round(MALE_FACTOR * 100);
    if ("ai_mood" in r) breakdown.mood = r.ai_mood === null || r.ai_mood === undefined ? null : Number(r.ai_mood);
    return { row: r, score: Math.round(score * 10) / 10, breakdown, growthWeekly: null as number | null };
  });
}


/**
 * 한 가지 지표 순: views(평소 릴스 조회수 중앙값) · comments(평소 댓글 — 이벤트 · 키워드 댓글을 보정한 값, 종합 점수와 같은 값).
 * 값이 없는 계정은 뺀다. value 는 정렬에 쓴 값(화면에 그대로 보여 준다).
 */
export function sortRowsBy(rows: Row[], metric: "views" | "comments") {
  const has = (v: unknown) => v !== null && v !== undefined && v !== "";
  const out = rows.map((r) => {
    if (metric === "views") return { row: r, value: n(r.avg_views) };
    const likes = has(r.med_likes) ? n(r.med_likes) : has(r.avg_likes) ? n(r.avg_likes) : null;
    const raw = has(r.med_comments) ? n(r.med_comments) : has(r.avg_comments_adj) ? n(r.avg_comments_adj) : n(r.avg_comments);
    return { row: r, value: Number(adjustComments(r, raw, likes) || 0) };
  });
  return out.filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
}
