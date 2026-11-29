-- 인스타 링크로 추가한 인플루언서의 최근 게시물 3개(등록 시점, Business Discovery).
-- [{ permalink, type, imageUrl, likes, comments, views, timestamp }]
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_recent_media JSONB DEFAULT '[]'::jsonb;
