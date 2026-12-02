-- 인플루언서 발굴 — 수집 대기열.
--
-- 운영자 화면 없이도 정해 둔 수집을 차례로 시작할 수 있게, 대기열(discovery_settings 'queue')을 둔다.
-- 5분마다 도는 예약 함수가 대기열 앞에서부터, 같은 카테고리에 진행 중인 수집이 없고 동시에 도는 대기열 수집이
-- 3개 미만일 때 하나씩 시작한다. 마지막에 'publish' 항목이 있으면 모든 수집이 끝난 뒤 이번 주 순위를 확정한다.
--
-- 처음 넣는 대기열: 해외 수집(일본 · 영어권 인스타 먼저, 이어서 틱톡).
INSERT INTO discovery_settings (key, value) VALUES
  ('queue', '[
    {"category":"jp_beauty","resultsLimit":30,"maxProfiles":400},
    {"category":"jp_fashion","resultsLimit":30,"maxProfiles":400},
    {"category":"jp_living","resultsLimit":30,"maxProfiles":400},
    {"category":"en_beauty","resultsLimit":30,"maxProfiles":400},
    {"category":"en_fashion","resultsLimit":30,"maxProfiles":400},
    {"category":"en_living","resultsLimit":30,"maxProfiles":400},
    {"category":"vn_tt_beauty","resultsLimit":20,"maxProfiles":300},
    {"category":"th_tt_beauty","resultsLimit":20,"maxProfiles":300},
    {"category":"id_tt_beauty","resultsLimit":20,"maxProfiles":300},
    {"category":"en_tt_beauty","resultsLimit":20,"maxProfiles":300},
    {"category":"vn_tt_fashion","resultsLimit":20,"maxProfiles":300},
    {"category":"th_tt_fashion","resultsLimit":20,"maxProfiles":300},
    {"category":"id_tt_fashion","resultsLimit":20,"maxProfiles":300},
    {"category":"en_tt_fashion","resultsLimit":20,"maxProfiles":300},
    {"category":"vn_tt_living","resultsLimit":20,"maxProfiles":300},
    {"category":"th_tt_living","resultsLimit":20,"maxProfiles":300},
    {"category":"id_tt_living","resultsLimit":20,"maxProfiles":300},
    {"category":"en_tt_living","resultsLimit":20,"maxProfiles":300},
    {"action":"publish"}
  ]'::jsonb)
ON CONFLICT (key) DO NOTHING;
