-- CS 답변을 픽스폴리오에서 원래 플랫폼으로 등록한 기록. 추가만 한다.
ALTER TABLE ops_cs_inquiries ADD COLUMN IF NOT EXISTS secret BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ops_cs_inquiries ADD COLUMN IF NOT EXISTS answer TEXT;
ALTER TABLE ops_cs_inquiries ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ;
ALTER TABLE ops_cs_inquiries ADD COLUMN IF NOT EXISTS answer_ref TEXT;
