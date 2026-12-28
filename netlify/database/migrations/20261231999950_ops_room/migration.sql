-- 쇼핑몰 운영실(브랜드 대시보드 "운영" 메뉴) — 판매 채널 연결 · 일별 매출 · 브랜드 기억.
--
-- 새 표만 만든다(기존 표는 건드리지 않는다).
--
-- ops_channel_connections
--   브랜드 한 곳 × 채널 하나에 한 줄. 무신사 · 에이블리는 판매자 로그인 정보를, 지그재그는
--   파트너센터 API 키를 받는다. 비밀 값은 OPS_CHANNEL_KEY 로 암호화한 문자열(secret_enc)로만
--   둔다 — 평문 열은 없다. login_hint 는 화면에 보여 줄 가린 아이디(예: "ab***")다.
--   수집 로봇(workers/ops-collector)이 status · last_collected_at · last_error_code 를 고친다.
CREATE TABLE IF NOT EXISTS ops_channel_connections (
  id BIGSERIAL PRIMARY KEY,
  business_username TEXT NOT NULL,
  channel TEXT NOT NULL,                       -- 'musinsa' | 'ably' | 'zigzag' | 'cafe24' | 'smartstore'
  method TEXT NOT NULL,                        -- 'login' | 'api_key' | 'private_app'
  login_hint TEXT NOT NULL DEFAULT '',
  secret_enc TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',      -- 'pending' | 'active' | 'needs_reauth' | 'error' | 'disconnected'
  consent_at TIMESTAMPTZ,
  last_collected_at TIMESTAMPTZ,
  last_error_code TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_username, channel)
);

CREATE INDEX IF NOT EXISTS ops_channel_connections_status_idx
  ON ops_channel_connections (status, last_collected_at);

-- ops_sales_daily
--   수집 로봇이 채널에서 읽은 하루치 매출을 상품별로 쌓는다. 구매자 정보는 넣지 않는다
--   (이름 · 주소 · 연락처 열이 없다). 같은 날 · 같은 상품을 다시 수집하면 덮어쓴다.
CREATE TABLE IF NOT EXISTS ops_sales_daily (
  id BIGSERIAL PRIMARY KEY,
  business_username TEXT NOT NULL,
  channel TEXT NOT NULL,
  sale_date DATE NOT NULL,
  product_key TEXT NOT NULL,                   -- 채널 상품 번호(없으면 상품명)
  product_name TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 0,
  gross_amount BIGINT NOT NULL DEFAULT 0,      -- 원
  fee_amount BIGINT NOT NULL DEFAULT 0,        -- 원
  refund_amount BIGINT NOT NULL DEFAULT 0,     -- 원
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_username, channel, sale_date, product_key)
);

CREATE INDEX IF NOT EXISTS ops_sales_daily_owner_date_idx
  ON ops_sales_daily (business_username, sale_date DESC);

-- ops_brand_memory
--   브랜드 기억(고정 모델 · 말투 · 교환 정책 · 금지 표현 · 항상 넣을 것). 브랜드 하나에 한 줄.
CREATE TABLE IF NOT EXISTS ops_brand_memory (
  business_username TEXT PRIMARY KEY,
  model_rules TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT '',
  policy TEXT NOT NULL DEFAULT '',
  banned_words TEXT NOT NULL DEFAULT '',
  always_include TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
