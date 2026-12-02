-- 콘텐츠 랭킹 — 미리보기 영상 · 보관 대상 표시.
--
-- 순위에 들 릴스(목록마다 상위 70편)를 media_wanted 로 표시하고, 그 썸네일 · 영상을 먼저 보관한다.
-- 화면에는 썸네일 사본이 있는 릴스만 올린다(재생 아이콘 대신 빈칸이 보이지 않게). 영상은 마우스를 올리면 재생한다.
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS video_url TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS video_cached BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS media_wanted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS media_tries INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS discovery_contents_wanted_idx ON discovery_contents (media_wanted) WHERE media_wanted;
