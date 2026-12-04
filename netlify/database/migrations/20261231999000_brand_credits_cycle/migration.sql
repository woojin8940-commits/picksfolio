-- 이번 결제 주기에 지급한 크레딧(등급을 올리면 차이만큼 더 준다).
ALTER TABLE brand_credits ADD COLUMN IF NOT EXISTS cycle_credits INT NOT NULL DEFAULT 0;
