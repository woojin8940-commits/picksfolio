-- 브랜드 랭킹 — 광고 콘텐츠 하나하나의 분야(뷰티 · 패션 · 홈리빙 · 기타)를 AI 가 캡션으로 본다.
-- 브랜드 분야가 아니라 콘텐츠 분야로 집계한다(뷰티 콘텐츠가 패션 랭킹에 섞이지 않게, 종합몰 광고도 분야별로).
-- source: 'tagged'(브랜드 태그 탭) · 'mention'(이미 모은 인플루언서 릴스 중 캡션에 @브랜드 + 광고 표시).
ALTER TABLE discovery_brand_posts ADD COLUMN IF NOT EXISTS content_category TEXT;
ALTER TABLE discovery_brand_posts ADD COLUMN IF NOT EXISTS category_tries INT NOT NULL DEFAULT 0;
ALTER TABLE discovery_brand_posts ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'tagged';
CREATE INDEX IF NOT EXISTS discovery_brand_posts_uncat_idx ON discovery_brand_posts (posted_at) WHERE content_category IS NULL AND is_ad;
