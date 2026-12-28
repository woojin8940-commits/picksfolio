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

-- 브랜드 기억에 고정 모델 기준 사진(공개 주소). 콘텐츠 스튜디오가 이 사진에 상품을 입힌다.
ALTER TABLE ops_brand_memory ADD COLUMN IF NOT EXISTS model_image_url TEXT NOT NULL DEFAULT '';

-- ops_products
--   상품 등록에서 AI 가 상세페이지를 읽고 정리한 상품. data 에 상품명 · 소재 · 핏 · 컬러 ·
--   사이즈 · 설명 · FAQ · 원본과 다른 점 · 상품 이미지 주소가 들어간다.
CREATE TABLE IF NOT EXISTS ops_products (
  id BIGSERIAL PRIMARY KEY,
  business_username TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',        -- 'draft' | 'approved'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ops_products_owner_idx ON ops_products (business_username, created_at DESC);

-- ops_jobs
--   오래 걸리는 AI 작업(상품 분석 · CS 초안 · 브리핑 · 모델 사진 · 릴스). 화면이 넣고 백그라운드
--   함수(ops-jobs-background)가 처리한다. 화면은 상태를 다시 읽어 결과를 보여 준다.
CREATE TABLE IF NOT EXISTS ops_jobs (
  id BIGSERIAL PRIMARY KEY,
  business_username TEXT NOT NULL,
  kind TEXT NOT NULL,                          -- 'product' | 'cs' | 'briefing' | 'studio_images' | 'studio_video'
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'queued',       -- 'queued' | 'running' | 'done' | 'failed'
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ops_jobs_queue_idx ON ops_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS ops_jobs_owner_idx ON ops_jobs (business_username, created_at DESC);

-- ops_tasks
--   승인함. AI 작업이 끝나면 대표가 확인할 묶음 하나가 한 줄로 쌓인다.
CREATE TABLE IF NOT EXISTS ops_tasks (
  id BIGSERIAL PRIMARY KEY,
  business_username TEXT NOT NULL,
  kind TEXT NOT NULL,                          -- 'product' | 'cs' | 'studio_images' | 'studio_video'
  title TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '',
  job_id BIGINT,
  ref_id BIGINT,                               -- 관련 상품(ops_products.id)
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',      -- 'pending' | 'approved' | 'rejected'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ops_tasks_owner_idx ON ops_tasks (business_username, status, created_at DESC);
