-- 캠페인 진행 일정 — 등록할 때 브랜드가 정한다.
--
-- 지금까지 협업 단계 마감일은 "협업 시작 + n일"로 자동 계산됐다. 도구로 쓰는 브랜드와
-- 대행사는 일정을 먼저 정하고 인플루언서를 맞춘다. 그래서 캠페인에 단계별 날짜를 두고,
-- 협업이 생길 때 이 날짜를 단계 마감일로 쓴다. 비어 있으면 예전처럼 자동 계산한다.
--
--   plan_due       기획안 제출일
--   video_due      영상 초안 제출일
--   settle_due     정산(지급) 예정일
--   plan_required  기획안 단계를 쓰는지 (끄면 협업에서 이 단계를 건너뛴다)
--   video_required 영상 초안 단계를 쓰는지
-- 업로드 일정은 기존 upload_from / upload_to 를 쓴다(마감은 upload_to, 없으면 upload_from).
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS plan_due TEXT DEFAULT '';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS video_due TEXT DEFAULT '';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS settle_due TEXT DEFAULT '';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS plan_required BOOLEAN DEFAULT TRUE;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS video_required BOOLEAN DEFAULT TRUE;
