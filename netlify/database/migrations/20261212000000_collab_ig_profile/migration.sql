-- 브랜드가 인스타 링크로 추가한 인플루언서의 공개 프로필(메타 Business Discovery).
-- 가입하지 않은 인플루언서라 creator_channels 가 없다. 하루 한 번 다시 받는다.
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_followers INTEGER;
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_follows INTEGER;
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_media_count INTEGER;
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_profile_image TEXT DEFAULT '';
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_profile_name TEXT DEFAULT '';
-- ok · not_professional(개인 계정 · 없는 계정) · unavailable(조회할 연동이 없음 · 메타 오류)
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_lookup_status TEXT DEFAULT '';
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS ig_checked_at TIMESTAMPTZ;
