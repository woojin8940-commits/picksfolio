-- 인플루언서 발굴 — 인도네시아 제외.
--
-- 동남아는 베트남 · 태국만 본다. 남은 대기열에서 인도네시아 수집을 빼고, 인도네시아 카테고리는 숨긴 채로 둔다.
UPDATE discovery_settings SET value = COALESCE((
  SELECT jsonb_agg(e ORDER BY ord)
  FROM discovery_settings s, jsonb_array_elements(s.value) WITH ORDINALITY AS t(e, ord)
  WHERE s.key = 'queue' AND COALESCE(e->>'category', '') NOT LIKE 'id\_%'
), '[]'::jsonb), updated_at = NOW()
WHERE key = 'queue';
