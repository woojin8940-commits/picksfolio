-- 콘텐츠 랭킹 — 릴스 분야 확인 다시 시도.
--
-- 처음 배포 때 AI 쪽이 썸네일 주소를 못 가져오고(robots.txt), 그다음 모델 응답이 비어 와서 확인이 실패한 채
-- 시도 횟수(3번)를 다 써 버린 릴스가 있다. 고친 코드로 다시 확인하도록 횟수를 비운다.
UPDATE discovery_contents SET content_check_tries = 0
WHERE content_checked_at IS NULL AND content_check_tries > 0;
