-- 인플루언서 랭킹 — 계정 무드(브랜드가 함께하고 싶은 결) 점수.
-- 최근 릴스 썸네일을 AI 가 보고 0~5 로 매긴다. 순위 점수에 배율로 곱한다(비어 있으면 중간값).
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_mood SMALLINT;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_mood_note TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_mood_at TIMESTAMPTZ;
