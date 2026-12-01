-- 인플루언서 발굴 — 인스타 키워드 검색을 해시태그와 함께 쓴다.
--
-- 해시태그를 적게 다는 인플루언서도 잡히도록, 카테고리마다 검색어(예: 뷰티, 피부관리 꿀팁)를 따로
-- 등록해 인스타 검색 결과의 릴스까지 모은다. 수집 한 번에 해시태그 수집과 키워드 수집을 함께 돌리고
-- 두 결과를 합쳐 반응 좋은 릴스의 작성자부터 프로필을 받는다.
ALTER TABLE discovery_categories ADD COLUMN IF NOT EXISTS keywords JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_runs ADD COLUMN IF NOT EXISTS keywords JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE discovery_runs ADD COLUMN IF NOT EXISTS keyword_run_id TEXT NOT NULL DEFAULT '';
ALTER TABLE discovery_runs ADD COLUMN IF NOT EXISTS keyword_dataset_id TEXT NOT NULL DEFAULT '';

-- 처음 카테고리는 뷰티 · 패션 · 홈·리빙 세 개로 시작한다. 아직 수집하지 않은 푸드 · 육아는 뺀다.
DELETE FROM discovery_categories c
WHERE c.key IN ('food', 'parenting')
  AND NOT EXISTS (SELECT 1 FROM discovery_runs r WHERE r.category_key = c.key);

UPDATE discovery_categories SET
  hashtags = '["메이크업","스킨케어","화장품추천","뷰티스타그램","데일리메이크업","피부관리","올리브영추천","메이크업튜토리얼","스킨케어루틴","쿠션추천","립추천","뷰티템","기초화장품","피부관리꿀팁","겟레디윗미"]'::jsonb,
  keywords = '["뷰티","메이크업","스킨케어","피부관리","피부관리 꿀팁","화장품 추천","데일리 메이크업","메이크업 튜토리얼","기초 화장품 추천","올리브영 추천템"]'::jsonb,
  updated_at = NOW()
WHERE key = 'beauty' AND keywords = '[]'::jsonb;

UPDATE discovery_categories SET
  hashtags = '["데일리룩","오오티디","여자코디","남자코디","패션스타그램","코디추천","데일리코디","직장인룩","출근룩","하객룩","데이트룩","겨울코디","봄코디","남친룩","여친룩"]'::jsonb,
  keywords = '["패션","데일리룩","코디","코디 추천","여자 코디","남자 코디","출근룩","데이트룩","하객룩","계절 코디"]'::jsonb,
  updated_at = NOW()
WHERE key = 'fashion' AND keywords = '[]'::jsonb;

UPDATE discovery_categories SET
  label = '홈·리빙',
  hashtags = '["살림템","살림스타그램","인테리어","집스타그램","자취템","살림꿀팁","홈카페","랜선집들이","수납정리","주방템","신혼집인테리어","오늘의집","집꾸미기","원룸인테리어","살림노하우"]'::jsonb,
  keywords = '["살림","살림 꿀팁","인테리어","집꾸미기","자취방 인테리어","수납 정리","주방템 추천","살림템 추천","홈카페","신혼집 인테리어"]'::jsonb,
  updated_at = NOW()
WHERE key = 'living' AND keywords = '[]'::jsonb;
