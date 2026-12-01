-- 인플루언서 발굴 — 매주 월요일 갱신.
--
-- 매주 월요일 새벽에 카테고리마다 자동 수집(검색어 · 해시태그 + 순위에 든 사람 다시 받기 + 그들이 태그한 계정)을
-- 돌리고, 오전 9시에 등급별 순위를 확정해 기록한다. 화면은 확정된 이번 주 순위를 기본으로 보여 주고, 지난주
-- 대비 순위 변화를 함께 보여 준다.
CREATE TABLE IF NOT EXISTS discovery_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO discovery_settings (key, value) VALUES
  ('weekly', '{"enabled": true, "resultsLimit": 50, "maxProfiles": 1500, "mentionLimit": 300}'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS discovery_rank_snapshots (
  id BIGSERIAL PRIMARY KEY,
  week_start DATE NOT NULL,
  category_key TEXT NOT NULL,
  tier TEXT NOT NULL,
  rank INT NOT NULL,
  username TEXT NOT NULL,
  score NUMERIC NOT NULL DEFAULT 0,
  breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  pool INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS discovery_rank_snapshots_week_idx ON discovery_rank_snapshots (category_key, tier, week_start DESC);
CREATE UNIQUE INDEX IF NOT EXISTS discovery_rank_snapshots_unique ON discovery_rank_snapshots (week_start, category_key, tier, username);

ALTER TABLE discovery_runs ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'manual';
