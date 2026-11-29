-- 브랜드가 인플루언서를 추가할 때 적는 이름(실명 · 활동명). 인스타 아이디와 함께 보여 준다.
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS influencer_name TEXT DEFAULT '';
