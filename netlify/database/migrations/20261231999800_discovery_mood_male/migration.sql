-- 무드 점수: 계정 주인이 남성인 계정은 당분간 인플루언서 · 콘텐츠 랭킹에서 뺀다(운영 결정).
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ai_male BOOLEAN NOT NULL DEFAULT false;
