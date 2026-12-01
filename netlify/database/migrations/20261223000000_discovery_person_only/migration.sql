-- 인플루언서 발굴 — 본인이 직접 나오는 계정만 순위에.
--
-- 손 · 제품 · 글자만 보여 주는 제품 소개 · 정보 큐레이션 계정은 반응이 좋아도 협업 대상과 다르다.
-- 최근 게시물 썸네일 주소를 저장해 두고, AI 가 사진을 함께 보고 본인이 직접 나와 쓰는 계정(person)인지
-- 제품만 나오는 계정(product)인지 판단한다. 판단 기준이 바뀌면 ai_version 을 올려 다시 분류한다.
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS recent_images JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_style TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_version INT NOT NULL DEFAULT 0;
