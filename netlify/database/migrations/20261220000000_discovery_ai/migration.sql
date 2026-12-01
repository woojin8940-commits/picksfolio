-- 인플루언서 발굴 — AI(Claude) 분류.
--
-- 해시태그로 모은 후보는 그 해시태그를 한 번 쓴 사람까지 섞여 있다. 프로필 소개와 최근 캡션을 AI 가
-- 읽고 계정 종류(인플루언서 / 브랜드 · 쇼핑몰 / 매체 등), 실제 카테고리, 직업(약사 · 트레이너 등),
-- 콘텐츠 특징, 한 줄 소개를 붙인다. 인플루언서가 아닌 계정은 순위에서 뺀다.
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS recent_captions TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_account_type TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_categories JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_jobs JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_tags JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_model TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_classified_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS discovery_profiles_ai_categories_idx ON discovery_profiles USING GIN (ai_categories);
CREATE INDEX IF NOT EXISTS discovery_profiles_ai_jobs_idx ON discovery_profiles USING GIN (ai_jobs);
