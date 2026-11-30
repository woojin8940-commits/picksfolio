-- 캠페인 이력 화면에서 브랜드가 지운 캠페인. 캠페인 · 협업 · 정산 기록은 그대로 두고 이력 목록에서만 내린다.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS brand_history_hidden_at TIMESTAMPTZ;
