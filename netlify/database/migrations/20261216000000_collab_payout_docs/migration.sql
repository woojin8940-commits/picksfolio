-- 정산 정보 링크(도구 모드).
--
-- 브랜드가 직접 운영하는 협업은 브랜드가 인플루언서에게 직접 정산금을 보낸다. 그 전에 받는
-- 서류를 링크 하나로 모은다(가입 없이 입력).
--
--   · 개인(프리랜서)   : 이름 · 주민등록번호 · 신분증 사본 · 입금 계좌 · 통장 사본 — 3.3% 원천징수 신고용
--   · 개인/법인 사업자 : 상호 · 사업자등록번호 · 사업자등록증 사본 · 입금 계좌 · 통장 사본 — 세금계산서용
--
-- 주민등록번호와 계좌번호는 AES-256-GCM 으로 암호화해 둔다(pii-crypto.mts). 서류 사본은 공개
-- 이미지 저장소가 아니라 비공개 Blob 저장소(payout-docs)에 암호화해 넣고, 여기에는 그 키만 둔다.
-- 브랜드(그 협업을 운영하는 쪽)와 담당자만 열람한다. 링크 쪽에는 가린 값만 돌려준다.
CREATE TABLE IF NOT EXISTS collab_payout_docs (
  collab_id TEXT PRIMARY KEY,
  payee_type TEXT NOT NULL DEFAULT '',
  payee_name TEXT NOT NULL DEFAULT '',
  rrn_enc TEXT NOT NULL DEFAULT '',
  business_number TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  account_holder TEXT NOT NULL DEFAULT '',
  account_number_enc TEXT NOT NULL DEFAULT '',
  account_last4 TEXT NOT NULL DEFAULT '',
  doc_key TEXT NOT NULL DEFAULT '',
  doc_type TEXT NOT NULL DEFAULT '',
  doc_name TEXT NOT NULL DEFAULT '',
  bankbook_key TEXT NOT NULL DEFAULT '',
  bankbook_type TEXT NOT NULL DEFAULT '',
  bankbook_name TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
