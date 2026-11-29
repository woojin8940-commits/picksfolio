-- 제품 배송이 없는 캠페인. 꺼 두면 인플루언서마다 배송 단계를 건너뛰고 기획안부터 시작한다.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS shipping_required BOOLEAN DEFAULT TRUE;
