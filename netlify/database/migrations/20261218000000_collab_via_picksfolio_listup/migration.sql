-- 픽스폴리오 리스트업으로 들어온 협업(도구 모드).
--
-- 브랜드가 직접 운영하는 캠페인에서도 픽스폴리오에 리스트업을 맡길 수 있다. 담당자가 올린 후보를
-- 브랜드가 선정하면 다른 인플루언서와 똑같이 진행사항에서 진행하지만, 정산은 브랜드가 픽스폴리오에
-- 한 번에 보내고 픽스폴리오가 인플루언서에게 지급한다. 이 표시가 그 구분이다.
ALTER TABLE campaign_collabs ADD COLUMN IF NOT EXISTS via_picksfolio_listup BOOLEAN NOT NULL DEFAULT false;
