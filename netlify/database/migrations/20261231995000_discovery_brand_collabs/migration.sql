-- 브랜드 랭킹 — 수집 경로 더하기.
--   collab   Meta 브랜디드 콘텐츠 라이브러리(유료 파트너십 표시 광고)에서 브랜드별 협업 게시물 → 게시물 상세(조회수 · 좋아요 · 댓글)를 따로 받는다(details_needed).
--   hashtag  브랜드 이름 해시태그 게시물 중 @브랜드 · 태그 + 광고 표시가 있는 것.
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS collab_status TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS collab_run_id TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS collab_dataset_id TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS collab_posts INT NOT NULL DEFAULT 0;
ALTER TABLE discovery_brand_posts ADD COLUMN IF NOT EXISTS details_needed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE discovery_brand_posts ADD COLUMN IF NOT EXISTS details_tries INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS discovery_brand_posts_details_idx ON discovery_brand_posts (details_needed) WHERE details_needed;
CREATE INDEX IF NOT EXISTS discovery_brands_collab_idx ON discovery_brands (collab_status);
