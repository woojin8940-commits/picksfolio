-- 어필리에이트(공구) 상품 상세페이지 이미지. 인플루언서가 지원 전에 상품을 자세히 볼 수 있게 브랜드가 올린다.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS detail_images JSONB NOT NULL DEFAULT '[]'::jsonb;
