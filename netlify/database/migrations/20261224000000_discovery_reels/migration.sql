-- 인플루언서 발굴 — 심사 기준 2.
--
-- 검색으로 걸린 릴스는 그 사람의 잘된 릴스라 조회수가 부풀려진다. 순위 대상은 최근 릴스 5개를 따로 받아
-- 평소 조회수(중앙값)와 "팔로워 이상 조회된 릴스 비율"을 본다. 광고 게시물 반응이 일반 게시물 대비 얼마나
-- 유지되는지도 저장한다(광고는 원래 반응이 낮으니 점수는 너그럽게 준다).
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS reel_views JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS hit_rate NUMERIC;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ad_count INT NOT NULL DEFAULT 0;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS ad_retention NUMERIC;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS reels_requested_at TIMESTAMPTZ;
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS reels_collected_at TIMESTAMPTZ;
ALTER TABLE discovery_runs ADD COLUMN IF NOT EXISTS reel_run_id TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_runs ADD COLUMN IF NOT EXISTS reel_dataset_id TEXT NOT NULL DEFAULT '';
