-- 브랜드 랭킹 — 브랜드 분야 정밀 검토(상위 모델).
--   review_status  ok | exclude(외식 · 유통 플랫폼 · 대기업 그룹 계정 등 랭킹 대상 아님) | '' (아직)
--   review_note    판단 이유(운영자 확인용)
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS review_tries INT NOT NULL DEFAULT 0;
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
