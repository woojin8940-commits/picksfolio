-- 쇼핑몰 운영실 — CS 모아보기.
--
-- ops_cs_inquiries
--   채널마다 들어온 고객 문의 한 건에 한 줄. 카페24는 게시판(상품 Q&A · 1:1 문의)에서 자동으로
--   모으고, 무신사 · 에이블리 · 지그재그는 대표가 붙여 넣은 문의를 나눠 넣는다.
--   AI 가 쓴 답변 초안(draft)과 분류(type)를 같은 줄에 둔다.
--   작성자 이름 · 연락처 · 주문번호 같은 구매자 정보는 담지 않는다(열이 없다). 문의 글 자체는
--   답변을 쓰려고 보관하고, 로그에는 남기지 않는다.
CREATE TABLE IF NOT EXISTS ops_cs_inquiries (
  id BIGSERIAL PRIMARY KEY,
  business_username TEXT NOT NULL,
  channel TEXT NOT NULL,                       -- 'cafe24' | 'musinsa' | 'ably' | 'zigzag'
  external_id TEXT NOT NULL,                   -- 카페24: 게시판번호:글번호 · 붙여넣기: 내용 해시
  product_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  asked_at TIMESTAMPTZ,
  type TEXT NOT NULL DEFAULT '',               -- 배송 | 사이즈 | 교환 | 환불 | 상품 | 기타
  draft TEXT NOT NULL DEFAULT '',
  needs_owner BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'new',          -- 'new' | 'drafted' | 'done'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_username, channel, external_id)
);

CREATE INDEX IF NOT EXISTS ops_cs_inquiries_owner_idx ON ops_cs_inquiries (business_username, status, asked_at DESC);

-- ops_channel_connections.meta
--   연결마다 수집 요약(예: 카페24로 들어온 주문 경로별 건수)을 남긴다. 구매자 정보는 넣지 않는다.
ALTER TABLE ops_channel_connections ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;
