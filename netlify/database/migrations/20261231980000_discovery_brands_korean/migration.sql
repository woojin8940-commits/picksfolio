-- 브랜드 랭킹 — 국내 브랜드만. AI 가 한국 브랜드인지 본다(NULL = 아직 안 봄).
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS is_korean BOOLEAN;
ALTER TABLE discovery_brands ADD COLUMN IF NOT EXISTS korean_tries INT NOT NULL DEFAULT 0;
