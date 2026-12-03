-- AI 리스트업 — 바로 보여 주기 + 브랜드가 찾은 조건 쌓기.
--
-- 리스트업은 저장된 데이터에서 바로 결과를 보여 주고, 새로 수집은 브랜드가 '더 찾아보기'를 누를 때만 한다(collect_requested).
-- 요청 인원보다 적게 찾은 조건은 discovery_demands 에 검색어 · 해시태그로 남겨 두고, 정기 수집 때 함께 모은다.
ALTER TABLE discovery_listups ADD COLUMN IF NOT EXISTS collect_requested BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS discovery_demands (
  id BIGSERIAL PRIMARY KEY,
  owner TEXT NOT NULL DEFAULT '',
  listup_id BIGINT,
  category_key TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  hashtags JSONB NOT NULL DEFAULT '[]'::jsonb,
  found INT NOT NULL DEFAULT 0,
  want INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  run_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  collected_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS discovery_demands_status_idx ON discovery_demands (status, category_key);
