-- 인플루언서 발굴 — 이벤트 게시물 댓글 보정.
--
-- 댓글 이벤트 · 추첨 · 공구 신청("댓글 남기면 링크") 게시물은 평소보다 댓글이 몇 배씩 달린다. 순위 점수에는
-- 이런 게시물의 댓글을 그 사람의 일반 게시물 댓글(중앙값)의 2배까지만 세어 반영한다. 화면에는 실제 평균 댓글을
-- 그대로 보여 준다.
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS avg_comments_adj NUMERIC;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS event_count INT NOT NULL DEFAULT 0;
