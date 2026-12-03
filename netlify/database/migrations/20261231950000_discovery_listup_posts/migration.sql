-- AI 리스트업 — 추천 인플루언서마다 게시물 3개(썸네일 · 조회수 · 좋아요 · 댓글).
--
-- 리스트업에 뽑힌 사람의 반응 좋은 릴스 3편을 listup_wanted 로 표시하고, 콘텐츠 랭킹과 같은 방식으로 썸네일 · 영상 사본을 보관한다.
-- 받아 둔 릴스가 오래돼 썸네일 주소가 막혔으면 리스트업 한 건당 한 번 그 사람들의 릴스를 새로 받는다(media_requested_at).
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS listup_wanted BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS discovery_contents_listup_wanted_idx ON discovery_contents (listup_wanted) WHERE listup_wanted;
ALTER TABLE discovery_listups ADD COLUMN IF NOT EXISTS media_requested_at TIMESTAMPTZ;
