-- AI 인플루언서 리스트업 작업.
--
-- 브랜드가 요청(글 · 참고 게시물 링크)을 넣으면 백그라운드에서 순서대로 처리한다:
--   reading(참고 게시물 읽기) → searching(가진 데이터에서 고르기) → collecting(부족하면 새로 수집) → finalizing → done
CREATE TABLE IF NOT EXISTS discovery_listups (
  id BIGSERIAL PRIMARY KEY,
  owner TEXT NOT NULL,
  category_key TEXT NOT NULL,
  tiers JSONB NOT NULL DEFAULT '[]'::jsonb,
  brief TEXT NOT NULL DEFAULT '',
  post_url TEXT NOT NULL DEFAULT '',
  want INT NOT NULL DEFAULT 20,
  status TEXT NOT NULL DEFAULT 'queued',
  reference JSONB NOT NULL DEFAULT '{}'::jsonb,
  run_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  rounds INT NOT NULL DEFAULT 0,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  eta_at TIMESTAMPTZ,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS discovery_listups_owner_idx ON discovery_listups (owner, created_at DESC);
CREATE INDEX IF NOT EXISTS discovery_listups_status_idx ON discovery_listups (status);
