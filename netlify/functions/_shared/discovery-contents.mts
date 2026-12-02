import { getStore } from "@netlify/blobs";
import { fetchAvatar } from "./discovery-avatars.mts";
import { scoreRows } from "./discovery-score.mts";
import { REEL_ACTOR, startActor, type ContentRow } from "./influencer-discovery.mts";

/**
 * 콘텐츠 랭킹(한국 인스타 릴스).
 *
 *   분야   뷰티 · 패션 · 홈리빙(올린 사람의 AI 분야) · 일상(AI 태그 · 요약에 일상 · 브이로그 · 데일리)
 *   규모   올린 사람의 팔로워 등급: 나노 · 마이크로 · 매크로
 *   기간   최근 30일에 올린 릴스
 *   순위   인플루언서 랭킹과 같은 식(댓글 55 · 조회수 30 · 좋아요 15, 목록 안 로그 눈금, 이벤트 · 키워드 댓글 보정,
 *          조회수 대비 댓글이 너무 적으면 조회수 점수 감점). 한 사람이 목록을 채우지 않게 사람당 2편까지. 상위 50편.
 *   대상   인플루언서 랭킹과 같은 사람(활동 중 · 브랜드/연예인/AI/제품 계정 제외 · 한국 계정)
 */

export const THUMB_STORE = "discovery-thumbs";
export const CONTENT_LIMIT = 50;
export const CONTENT_TIERS = ["nano", "micro", "macro"] as const;
export const CONTENT_CATEGORIES = [
  { key: "beauty", label: "뷰티" },
  { key: "fashion", label: "패션" },
  { key: "living", label: "홈·리빙" },
  { key: "daily", label: "일상" },
] as const;
const DAILY = "(일상|브이로그|vlog|데일리|일상기록|라이프스타일|하루)";
const PER_CREATOR = 2;

export async function saveContents(db: any, rows: ContentRow[]) {
  if (!rows.length) return 0;
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    await db.sql`
      INSERT INTO discovery_contents (code, username, platform, url, caption, thumb_url, posted_at, views, likes, comments, is_ad, collected_at)
      SELECT code, username, 'instagram', url, caption, thumb_url, posted_at, views, likes, comments, is_ad, NOW()
      FROM jsonb_to_recordset(${JSON.stringify(part)}::jsonb) AS x(
        code TEXT, username TEXT, url TEXT, caption TEXT, thumb_url TEXT, posted_at TIMESTAMPTZ, views BIGINT, likes BIGINT, comments BIGINT, is_ad BOOLEAN
      )
      ON CONFLICT (code) DO UPDATE SET
        views = GREATEST(discovery_contents.views, EXCLUDED.views),
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        caption = EXCLUDED.caption,
        is_ad = EXCLUDED.is_ad,
        thumb_url = CASE WHEN EXCLUDED.thumb_url <> '' THEN EXCLUDED.thumb_url ELSE discovery_contents.thumb_url END,
        collected_at = NOW()
    `;
  }
  return rows.length;
}

/** 최근 35일 릴스의 썸네일을 블롭에 보관(아직 없는 것만, 8개씩). 인스타 주소는 몇 시간 뒤 막힌다. */
export async function cacheThumbs(db: any, rows: ContentRow[], deadline = Date.now() + 240_000) {
  const store = getStore(THUMB_STORE);
  // 순위에 들 가능성이 큰(조회수 많은) 것부터. 시간 안에 못 받은 것은 화면에서 처음 볼 때 한 번 더 받아 본다.
  const recent = rows
    .filter((r) => r.thumb_url && r.posted_at && Date.parse(r.posted_at) > Date.now() - 35 * 86_400_000)
    .sort((a, b) => b.views - a.views);
  const done: string[] = [];
  for (let i = 0; i < recent.length && Date.now() < deadline; i += 8) {
    await Promise.all(
      recent.slice(i, i + 8).map(async (r) => {
        const got = await fetchAvatar(r.thumb_url);
        if ("error" in got) return;
        try {
          await store.set(r.code, got.buf, { metadata: { type: got.type } });
          done.push(r.code);
        } catch {
          // 다음에 다시.
        }
      }),
    );
  }
  if (done.length) await db.sql`UPDATE discovery_contents SET thumb_cached = true WHERE code = ANY(${done})`;
  return done.length;
}

/** 콘텐츠 랭킹 한 목록(분야 · 규모). */
export async function contentRanking(db: any, category: string, tier: string) {
  const daily = category === "daily";
  const rows = (await db.sql`
    SELECT c.code, c.username, c.url, c.caption, c.posted_at, c.views, c.likes, c.comments, c.is_ad, c.thumb_cached,
      p.full_name, p.followers, p.is_verified
    FROM discovery_contents c
    JOIN discovery_profiles p ON p.username = c.username
    WHERE c.platform = 'instagram'
      AND c.posted_at > NOW() - INTERVAL '30 days'
      AND c.views > 0
      AND p.eligible AND NOT p.excluded AND p.platform = 'instagram'
      AND p.tier = ${tier}
      AND p.ai_classified_at IS NOT NULL
      AND COALESCE(NULLIF(p.ai_market, ''), p.market) = 'kr'
      AND length(regexp_replace(COALESCE(p.recent_captions, '') || ' ' || COALESCE(p.biography, ''), '[^가-힣]', '', 'g'))::float
          / NULLIF(length(regexp_replace(COALESCE(p.recent_captions, '') || ' ' || COALESCE(p.biography, ''), '[^가-힣a-zA-Z]', '', 'g')), 0) >= 0.2
      AND (CASE WHEN ${daily}
            THEN (p.ai_tags::text ~* ${DAILY} OR COALESCE(p.ai_summary, '') ~* ${DAILY})
            ELSE p.ai_categories @> ${JSON.stringify([category])}::jsonb END)
  `) as any[];
  // 인플루언서 점수 식을 릴스 한 편에 그대로 쓴다(조회수 · 좋아요 · 댓글 = 그 릴스의 값).
  const scored = scoreRows(
    rows.map((r) => ({
      ...r,
      avg_views: Number(r.views),
      med_likes: Number(r.likes),
      med_comments: Number(r.comments),
      avg_likes: Number(r.likes),
      avg_comments: Number(r.comments),
      recent_captions: String(r.caption || ""),
    })),
  ).sort((a, b) => b.score - a.score);
  const per = new Map<string, number>();
  const top: any[] = [];
  for (const x of scored) {
    const n = per.get(x.row.username) || 0;
    if (n >= PER_CREATOR) continue;
    per.set(x.row.username, n + 1);
    top.push(x.row);
    if (top.length >= CONTENT_LIMIT) break;
  }
  return {
    pool: rows.length,
    contents: top.map((r, i) => ({
      rank: i + 1,
      code: String(r.code),
      url: String(r.url),
      caption: String(r.caption || "").slice(0, 120),
      postedAt: r.posted_at,
      views: Number(r.views || 0),
      likes: Number(r.likes || 0),
      comments: Number(r.comments || 0),
      isAd: Boolean(r.is_ad),
      thumb: Boolean(r.thumb_cached),
      username: String(r.username),
      fullName: String(r.full_name || ""),
      followers: Number(r.followers || 0),
      isVerified: Boolean(r.is_verified),
    })),
  };
}

/**
 * 콘텐츠 수집: 한국 순위 대상(나노~매크로) 인스타 계정의 최근 릴스를 받는다. 최근 6일 안에 받은 사람은 건너뛴다.
 * 수집 실행 하나를 '릴스' 단계로 바로 만든다(끝나면 릴스 단계가 조회수 갱신 · 콘텐츠 저장 · 썸네일 보관을 한다).
 */
export async function startContentsRun(db: any, createdBy: string, limit = 3000, perUser = 8) {
  const targets = (await db.sql`
    UPDATE discovery_profiles SET reels_requested_at = NOW()
    WHERE username IN (
      SELECT p.username FROM discovery_profiles p
      WHERE p.eligible AND NOT p.excluded AND p.platform = 'instagram'
        AND p.tier IN ('nano', 'micro', 'macro')
        AND p.ai_classified_at IS NOT NULL
        AND COALESCE(NULLIF(p.ai_market, ''), p.market) = 'kr'
        AND p.last_post_at > NOW() - INTERVAL '30 days'
        AND NOT EXISTS (SELECT 1 FROM discovery_contents c WHERE c.username = p.username AND c.collected_at > NOW() - INTERVAL '6 days')
      ORDER BY p.score DESC NULLS LAST
      LIMIT ${limit}
    )
    RETURNING username
  `) as any[];
  const list = targets.map((t) => String(t.username));
  if (!list.length) return null;
  const run = await startActor(REEL_ACTOR, { username: list, resultsLimit: perUser, skipPinnedPosts: true });
  const rows = (await db.sql`
    INSERT INTO discovery_runs (category_key, stage, reel_run_id, reel_dataset_id, created_by, kind, stats)
    VALUES ('beauty', 'reels', ${run.id}, ${run.datasetId}, ${createdBy}, 'contents',
      ${JSON.stringify({ reelTargets: list.length, contents: true })}::jsonb)
    RETURNING *
  `) as any[];
  return { run: rows[0], targets: list.length };
}
