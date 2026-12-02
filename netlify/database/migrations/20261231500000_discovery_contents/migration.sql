-- 콘텐츠 랭킹 — 릴스 한 편씩 보관.
--
-- 인플루언서별 최근 릴스를 받을 때(수집 '릴스' 단계) 사람별 평균만 남기지 않고 릴스 하나하나를 남긴다.
-- 썸네일은 인스타 주소가 몇 시간 뒤 막히므로 받은 자리에서 블롭(discovery-thumbs)에 사본을 둔다(thumb_cached).
CREATE TABLE IF NOT EXISTS discovery_contents (
  code TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'instagram',
  url TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  thumb_url TEXT NOT NULL DEFAULT '',
  thumb_cached BOOLEAN NOT NULL DEFAULT false,
  posted_at TIMESTAMPTZ,
  views BIGINT NOT NULL DEFAULT 0,
  likes BIGINT NOT NULL DEFAULT 0,
  comments BIGINT NOT NULL DEFAULT 0,
  is_ad BOOLEAN NOT NULL DEFAULT false,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS discovery_contents_user_idx ON discovery_contents (username);
CREATE INDEX IF NOT EXISTS discovery_contents_posted_idx ON discovery_contents (posted_at DESC);
