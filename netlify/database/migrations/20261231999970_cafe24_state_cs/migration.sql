-- 카페24 연결을 한 번에 — 매출 권한과 게시판(CS) 권한을 같이 요청했는지 state 에 남긴다.
-- 앱에 게시판 권한이 없어 카페24 가 거절하면, 콜백이 게시판 권한 없이 곧바로 다시 요청한다.
ALTER TABLE cafe24_oauth_states ADD COLUMN IF NOT EXISTS with_cs BOOLEAN NOT NULL DEFAULT FALSE;
