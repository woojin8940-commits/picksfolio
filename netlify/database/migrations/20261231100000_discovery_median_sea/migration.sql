-- 인플루언서 발굴 — 평소 반응(중앙값) 점수 · 동남아 통합.
--
-- 1) 게시물 하나만 크게 터지고(고정 게시물 포함) 나머지는 평범한 계정이 위로 오지 않게, 점수의 좋아요 · 댓글을
--    최근 게시물(고정 게시물 제외)의 중앙값으로 본다. 화면의 평균 숫자는 그대로 보여 준다.
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS med_likes NUMERIC;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS med_comments NUMERIC;

-- 2) 해외는 나라별로 나누지 않는다: 베트남 · 태국 · 인도네시아를 '동남아' 하나로 본다. 나라별 카테고리는 수집용으로만
--    남기고(검색어가 나라마다 다르다) 화면 · 순위 확정에서는 숨긴다.
ALTER TABLE discovery_categories ADD COLUMN IF NOT EXISTS visible BOOLEAN NOT NULL DEFAULT true;
UPDATE discovery_categories SET visible = false WHERE market IN ('vn', 'th', 'id');
INSERT INTO discovery_categories (key, label, hashtags, keywords, sort, market, platform, base) VALUES
  ('sea_tt_beauty', '동남아 뷰티 (틱톡)', '[]'::jsonb, '[]'::jsonb, 40, 'sea', 'tiktok', 'beauty'),
  ('sea_tt_fashion', '동남아 패션 (틱톡)', '[]'::jsonb, '[]'::jsonb, 41, 'sea', 'tiktok', 'fashion'),
  ('sea_tt_living', '동남아 홈·리빙 (틱톡)', '[]'::jsonb, '[]'::jsonb, 42, 'sea', 'tiktok', 'living')
ON CONFLICT (key) DO NOTHING;
