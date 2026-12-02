-- 인플루언서 발굴 — 남은 대기열을 이번 달 사용 한도 안으로.
--
-- 틱톡 프로필(최근 영상) 수집이 생각보다 비싸서(후보 800명에 약 $11) 남은 틱톡은 검색어당 30개 · 후보 400명,
-- 일본 2차는 후보 600명으로 줄인다. 나라 지정 없이 받았던 베트남 뷰티 · 패션은 나라 지정으로 다시 넣는다.
WITH cur AS (
  SELECT e, ord FROM discovery_settings, jsonb_array_elements(value) WITH ORDINALITY AS t(e, ord) WHERE key = 'queue'
)
UPDATE discovery_settings SET value = (
  SELECT COALESCE(jsonb_agg(x ORDER BY o), '[]'::jsonb) FROM (
    SELECT e || (CASE WHEN e->>'category' LIKE '%\_tt\_%' THEN '{"resultsLimit":30,"maxProfiles":400}'
                      ELSE '{"resultsLimit":50,"maxProfiles":600}' END)::jsonb AS x, ord AS o
    FROM cur WHERE e ? 'category'
    UNION ALL
    SELECT j, 1000 + n FROM jsonb_array_elements('[
      {"category":"vn_tt_beauty","resultsLimit":30,"maxProfiles":400},
      {"category":"vn_tt_fashion","resultsLimit":30,"maxProfiles":400}
    ]'::jsonb) WITH ORDINALITY AS q(j, n)
    UNION ALL
    SELECT '{"action":"publish"}'::jsonb, 9999
  ) z
), updated_at = NOW()
WHERE key = 'queue';
