-- 인플루언서 발굴 — 해외 수집 대기열을 더 크게.
--
-- 아직 시작하지 않은 대기열 수집의 규모를 키운다(인스타: 검색어당 릴스 50개 · 후보 1,000명, 틱톡: 검색어당 영상
-- 50개 · 후보 800명). 이미 시작한 일본 인스타는 같은 규모로 한 번 더 돌린다(최근 3일 안에 받은 프로필은 다시
-- 받지 않으므로 새 후보만 늘어난다). 순위 확정(publish)은 맨 뒤에 둔다.
WITH cur AS (
  SELECT e, ord
  FROM discovery_settings, jsonb_array_elements(value) WITH ORDINALITY AS t(e, ord)
  WHERE key = 'queue'
)
UPDATE discovery_settings SET value = (
  SELECT COALESCE(jsonb_agg(x ORDER BY o), '[]'::jsonb) FROM (
    SELECT e || (CASE WHEN e->>'category' LIKE '%\_tt\_%'
                      THEN '{"resultsLimit":50,"maxProfiles":800}'
                      ELSE '{"resultsLimit":50,"maxProfiles":1000}' END)::jsonb AS x,
           ord AS o
    FROM cur WHERE e ? 'category'
    UNION ALL
    SELECT j, 1000 + n FROM jsonb_array_elements('[
      {"category":"jp_beauty","resultsLimit":50,"maxProfiles":1000},
      {"category":"jp_fashion","resultsLimit":50,"maxProfiles":1000},
      {"category":"jp_living","resultsLimit":50,"maxProfiles":1000}
    ]'::jsonb) WITH ORDINALITY AS q(j, n)
    UNION ALL
    SELECT '{"action":"publish"}'::jsonb, 9999
  ) z
), updated_at = NOW()
WHERE key = 'queue';
