-- 브랜드 크레딧(AI 리스트업 등 작업량만큼 차감). 멤버십 결제 주기마다 월 1,000 크레딧(이월 없음).
CREATE TABLE IF NOT EXISTS brand_credits (
  owner TEXT PRIMARY KEY,                 -- 회사(브랜드) 아이디. 직원은 회사 크레딧을 같이 쓴다.
  balance INT NOT NULL DEFAULT 0,
  period_end TIMESTAMPTZ,                 -- 이번 지급분이 끝나는 때(다음 지급)
  trial_given BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS brand_credit_ledger (
  id BIGSERIAL PRIMARY KEY,
  owner TEXT NOT NULL,
  delta INT NOT NULL,                     -- +지급 / -차감 / +환불
  reason TEXT NOT NULL,                   -- grant | trial | listup | listup_post | listup_more | refund
  ref TEXT NOT NULL DEFAULT '',
  balance_after INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS brand_credit_ledger_owner_idx ON brand_credit_ledger (owner, created_at DESC);

-- 리스트업마다 지금까지 차감한 크레딧(끝나면 실제 작업량으로 정산).
ALTER TABLE discovery_listups ADD COLUMN IF NOT EXISTS credits_charged INT NOT NULL DEFAULT 0;
ALTER TABLE discovery_listups ADD COLUMN IF NOT EXISTS more_rounds_paid INT NOT NULL DEFAULT 0;
