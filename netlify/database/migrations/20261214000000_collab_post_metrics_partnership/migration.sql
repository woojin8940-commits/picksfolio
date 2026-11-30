-- 파트너십 코드로 받은 게시물 성과(도달 · 공유 · 저장)를 함께 담는다.
--
-- 브랜드가 프로필 링크로 추가한 인플루언서는 픽스폴리오에 인스타를 연동하지 않아 게시물
-- 주인의 토큰이 없다. 대신 인플루언서가 업로드 단계에 남긴 파트너십 코드로 브랜드의 메타
-- 연동에서 그 게시물의 오가닉 인사이트(조회 · 도달 · 좋아요 · 댓글 · 공유 · 저장)를 받는다.
-- 기존 열(views · likes · comments)은 그대로 쓰고, 없던 세 값만 더한다. 못 받은 값은 NULL.
ALTER TABLE collab_post_metrics ADD COLUMN IF NOT EXISTS reach INTEGER;
ALTER TABLE collab_post_metrics ADD COLUMN IF NOT EXISTS shares INTEGER;
ALTER TABLE collab_post_metrics ADD COLUMN IF NOT EXISTS saves INTEGER;
