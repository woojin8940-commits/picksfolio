-- 인플루언서 발굴(카테고리별 등급 TOP 100).
--
-- 가입하지 않은 인플루언서도 찾을 수 있도록, 운영자가 카테고리마다 해시태그를 등록하면 외부 수집
-- 업체(Apify)로 그 해시태그의 릴스와 작성자 프로필을 받아 온다. 받아 온 공개 지표(팔로워 · 최근
-- 게시물 반응 · 릴스 조회수)로 등급(나노 · 마이크로 · 매크로 · 메가)과 점수를 매겨 등급별로 순위를 낸다.
-- 연락처는 저장하지 않는다. 제외 요청을 받으면 excluded 로 표시해 목록과 이후 수집에서 뺀다.

CREATE TABLE IF NOT EXISTS discovery_categories (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  hashtags JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS discovery_runs (
  id BIGSERIAL PRIMARY KEY,
  category_key TEXT NOT NULL,
  -- hashtags: 해시태그 릴스 수집 중 / profiles: 작성자 프로필 수집 중 / done / failed
  stage TEXT NOT NULL DEFAULT 'hashtags',
  hashtags JSONB NOT NULL DEFAULT '[]'::jsonb,
  results_limit INT NOT NULL DEFAULT 100,
  hashtag_run_id TEXT NOT NULL DEFAULT '',
  hashtag_dataset_id TEXT NOT NULL DEFAULT '',
  profile_run_id TEXT NOT NULL DEFAULT '',
  profile_dataset_id TEXT NOT NULL DEFAULT '',
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS discovery_runs_created_idx ON discovery_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS discovery_runs_stage_idx ON discovery_runs (stage);

CREATE TABLE IF NOT EXISTS discovery_profiles (
  username TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  biography TEXT NOT NULL DEFAULT '',
  profile_pic_url TEXT NOT NULL DEFAULT '',
  business_category TEXT NOT NULL DEFAULT '',
  is_business BOOLEAN NOT NULL DEFAULT false,
  is_private BOOLEAN NOT NULL DEFAULT false,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  is_korean BOOLEAN NOT NULL DEFAULT false,
  followers INT NOT NULL DEFAULT 0,
  follows INT NOT NULL DEFAULT 0,
  posts_count INT NOT NULL DEFAULT 0,
  avg_likes NUMERIC NOT NULL DEFAULT 0,
  avg_comments NUMERIC NOT NULL DEFAULT 0,
  avg_views NUMERIC NOT NULL DEFAULT 0,
  engagement_rate NUMERIC NOT NULL DEFAULT 0,
  view_rate NUMERIC NOT NULL DEFAULT 0,
  posts_30d INT NOT NULL DEFAULT 0,
  last_post_at TIMESTAMPTZ,
  tier TEXT NOT NULL DEFAULT '',
  eligible BOOLEAN NOT NULL DEFAULT false,
  score NUMERIC NOT NULL DEFAULT 0,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  top_post JSONB NOT NULL DEFAULT '{}'::jsonb,
  excluded BOOLEAN NOT NULL DEFAULT false,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS discovery_profiles_rank_idx ON discovery_profiles (tier, score DESC) WHERE eligible AND NOT excluded;
CREATE INDEX IF NOT EXISTS discovery_profiles_categories_idx ON discovery_profiles USING GIN (categories);

-- 주간 변화(상승세)를 보기 위한 기록. 수집할 때마다 한 줄씩 쌓는다.
CREATE TABLE IF NOT EXISTS discovery_profile_snapshots (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  followers INT NOT NULL DEFAULT 0,
  avg_views NUMERIC NOT NULL DEFAULT 0,
  engagement_rate NUMERIC NOT NULL DEFAULT 0,
  score NUMERIC NOT NULL DEFAULT 0,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS discovery_profile_snapshots_user_idx ON discovery_profile_snapshots (username, collected_at DESC);

INSERT INTO discovery_categories (key, label, hashtags, sort) VALUES
  ('beauty', '뷰티', '["메이크업","스킨케어","화장품추천","뷰티스타그램","데일리메이크업","피부관리","올리브영추천","메이크업튜토리얼"]'::jsonb, 1),
  ('fashion', '패션', '["데일리룩","오오티디","여자코디","남자코디","패션스타그램","코디추천","데일리코디"]'::jsonb, 2),
  ('food', '푸드', '["맛집추천","먹스타그램","레시피","집밥","요리스타그램","간단레시피"]'::jsonb, 3),
  ('parenting', '육아', '["육아스타그램","육아템","아기스타그램","육아맘","육아꿀팁"]'::jsonb, 4),
  ('living', '리빙', '["살림템","살림스타그램","인테리어","집스타그램","자취템","살림꿀팁"]'::jsonb, 5)
ON CONFLICT (key) DO NOTHING;
