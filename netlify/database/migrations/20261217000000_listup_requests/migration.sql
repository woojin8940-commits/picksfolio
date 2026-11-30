-- 인플루언서 리스트업 요청(도구 모드).
--
-- 브랜드가 직접 인플루언서를 추가해 운영하는 캠페인에서도, 원하면 픽스폴리오에 인플루언서
-- 리스트업을 맡길 수 있다. 브랜드가 고른 조건(인원 · 카테고리 · 팔로워 규모 · 성별 · 연령 ·
-- 형식 · 희망 단가 · 받고 싶은 날짜 · 요청사항)을 그대로 남기고, 운영자가 상태와 메모를 적는다.
CREATE TABLE IF NOT EXISTS listup_requests (
  id BIGSERIAL PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  business_username TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL DEFAULT '',
  criteria JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  memo TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS listup_requests_campaign_idx ON listup_requests (campaign_id);
CREATE INDEX IF NOT EXISTS listup_requests_created_idx ON listup_requests (created_at DESC);
