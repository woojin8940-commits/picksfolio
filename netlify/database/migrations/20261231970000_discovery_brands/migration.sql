-- 브랜드 현황 — 인플루언서 광고 브랜드 랭킹.
--
-- 후보: 한국 인플루언서 릴스 캡션에 @로 많이 언급된 계정 → 프로필을 받아 AI 가 브랜드인지 · 분야(뷰티 · 패션 · 홈리빙)를 본다.
-- 분야마다 언급이 많은 브랜드를 골라(picked) 그 브랜드가 태그된 게시물을 모두 받는다(discovery_brand_posts).
-- 랭킹은 최근 30일 태그 게시물(브랜드 자신이 올린 것 제외)의 조회수 · 좋아요 · 댓글 합계로 매긴다.
CREATE TABLE IF NOT EXISTS discovery_brands (
  username TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  brand_name TEXT NOT NULL DEFAULT '',
  biography TEXT NOT NULL DEFAULT '',
  business_category TEXT NOT NULL DEFAULT '',
  profile_pic_url TEXT NOT NULL DEFAULT '',
  followers INT NOT NULL DEFAULT 0,
  mention_category TEXT NOT NULL DEFAULT '',
  mentions INT NOT NULL DEFAULT 0,
  profiled_at TIMESTAMPTZ,
  is_brand BOOLEAN,
  category_key TEXT NOT NULL DEFAULT '',
  ai_checked_at TIMESTAMPTZ,
  ai_tries INT NOT NULL DEFAULT 0,
  picked BOOLEAN NOT NULL DEFAULT false,
  tagged_status TEXT NOT NULL DEFAULT '',
  tagged_run_id TEXT NOT NULL DEFAULT '',
  tagged_dataset_id TEXT NOT NULL DEFAULT '',
  tagged_collected_at TIMESTAMPTZ,
  tagged_posts INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS discovery_brands_pick_idx ON discovery_brands (category_key, picked);
CREATE INDEX IF NOT EXISTS discovery_brands_tagged_idx ON discovery_brands (tagged_status);

CREATE TABLE IF NOT EXISTS discovery_brand_posts (
  brand_username TEXT NOT NULL,
  code TEXT NOT NULL,
  owner_username TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  posted_at TIMESTAMPTZ,
  views BIGINT NOT NULL DEFAULT 0,
  likes BIGINT NOT NULL DEFAULT 0,
  comments BIGINT NOT NULL DEFAULT 0,
  is_video BOOLEAN NOT NULL DEFAULT false,
  is_ad BOOLEAN NOT NULL DEFAULT false,
  is_event BOOLEAN NOT NULL DEFAULT false,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (brand_username, code)
);
CREATE INDEX IF NOT EXISTS discovery_brand_posts_brand_idx ON discovery_brand_posts (brand_username, posted_at DESC);
