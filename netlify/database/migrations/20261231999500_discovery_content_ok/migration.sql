-- 콘텐츠 랭킹: 인플루언서 순위 조건(게시 수 · 참여율 등)에 못 미쳐도 릴스가 좋으면 올린다.
-- content_ok: 브랜드 · 가상 · 비공개 · 해외 계정이 아니고 등급이 있는 개인 계정(순위 대상 eligible 은 모두 포함).
-- content_person: 릴스 AI 확인에서 사람이 직접 나와 보여 주는 크리에이터 콘텐츠인지(브랜드 광고 · 제품만 · 정보 카드면 false).
ALTER TABLE discovery_profiles ADD COLUMN IF NOT EXISTS content_ok BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE discovery_contents ADD COLUMN IF NOT EXISTS content_person BOOLEAN;
UPDATE discovery_profiles SET content_ok = true
WHERE eligible OR (is_korean AND NOT is_private AND tier <> '' AND NOT excluded AND ai_account_type IN ('', 'creator') AND ai_style <> 'product');
