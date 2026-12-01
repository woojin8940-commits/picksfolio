-- 인플루언서 발굴 — 수집 단계 처리 잠금.
--
-- 한 단계를 처리하는 데(결과 내려받기 · 다음 수집 시작) 수십 초가 걸릴 수 있다. 그사이 화면 확인이나
-- 예약 함수가 같은 실행을 다시 집으면 프로필 수집이 두 번 시작될 수 있어, 처리 중에는 잠가 둔다.
ALTER TABLE discovery_runs ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
