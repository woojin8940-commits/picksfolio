-- 콘텐츠 랭킹 — 릴스 자체의 분야.
--
-- 올린 사람의 분야(예: 패션 · 뷰티 겸업)가 아니라 그 릴스가 실제로 무엇을 다루는지를 AI 가 썸네일 · 캡션으로 본다.
-- 랭킹은 릴스 자체의 분야가 맞는 것만 보여 준다(패션 목록에 뷰티 · 일상 릴스가 섞이지 않게).
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS content_categories JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS content_checked_at TIMESTAMPTZ;
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS content_check_tries INT NOT NULL DEFAULT 0;
