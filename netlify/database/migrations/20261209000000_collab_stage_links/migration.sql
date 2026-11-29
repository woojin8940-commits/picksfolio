-- 단계별 입력 링크(도구 모드).
--
-- 브랜드가 직접 운영하는 협업(campaign_collabs.self_managed)은 인플루언서가 가입하지 않아도
-- 진행된다. 단계마다(배송 · 기획안 · 영상 초안 · 업로드) 링크를 하나씩 만들고, 그 링크를 받은
-- 사람은 이름만 적고 입력하거나(인플루언서) 피드백 · 승인 · 수정 요청을 한다(브랜드 · 대행사 · 고객사).
-- 링크는 공유 링크라 다시 복사할 수 있게 토큰을 그대로 두고, 다시 만들면 예전 링크는 막힌다.
CREATE TABLE IF NOT EXISTS collab_stage_links (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  collab_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS collab_stage_links_collab_idx ON collab_stage_links (collab_id);
