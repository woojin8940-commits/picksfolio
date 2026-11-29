-- 브랜드 · 대행사가 직접 운영하는 협업.
--
-- 지금까지 협업은 담당자가 리스트업에서 "진행하기"를 눌러야 생겼고, 인플루언서는 픽스폴리오
-- 회원이어야 했다. 도구로 쓰는 브랜드는 인스타 프로필 링크만 넣어 인플루언서를 추가한다.
-- 회원이 아니면 creator_username 은 'ig:<아이디>' 로 두고, 표시는 instagram_handle 로 한다.
--
--   self_managed     브랜드가 직접 추가 · 운영하는 협업(담당자 없음). 일정 변경 · 취소 · 지급 완료를
--                    브랜드가 한다.
--   instagram_handle 인스타 아이디(@ 없이 소문자)
--   instagram_url    브랜드가 넣은 프로필 링크
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS self_managed BOOLEAN DEFAULT FALSE;
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS instagram_handle TEXT DEFAULT '';
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS instagram_url TEXT DEFAULT '';
-- 브랜드가 직접 운영하는 협업의 지급 완료(브랜드가 버튼으로 표시한다).
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS paid_by TEXT DEFAULT '';
-- 도구 모드로 등록한 캠페인. 운영 승인 · 담당자 배정 없이 바로 진행되고, 담당자 대기열에 올라가지 않는다.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS self_managed BOOLEAN DEFAULT FALSE;
