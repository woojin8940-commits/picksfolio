-- 무드 점수 2차: 중장년(50대 이상) 콘셉트 계정은 인플루언서 · 콘텐츠 랭킹에서 뺀다(브랜드 주 타깃이 20~30대).
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_senior BOOLEAN NOT NULL DEFAULT false;
