-- "내 뮤즈 연결": 픽스폴리오 MCP 서버(/mcp)에 붙는 AI 비서(뮤즈 · Claude 등)의 OAuth 기록. 추가만 한다.
-- 토큰 · 코드는 원문을 저장하지 않고 SHA-256 해시만 둔다.

-- 동적 등록(RFC 7591)으로 들어온 AI 비서 앱
CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL DEFAULT '',
  redirect_uris JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- /oauth/authorize 로 들어와 대표의 승인을 기다리는 요청(10분)
CREATE TABLE IF NOT EXISTS mcp_oauth_requests (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL DEFAULT '',
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'picks.read',
  resource TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 승인 뒤 발급한 1회용 코드(10분)
CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'picks.read',
  resource TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 연결 한 건(= 설정 화면의 "연결된 AI 비서" 한 줄). 끊으면 revoked_at.
CREATE TABLE IF NOT EXISTS mcp_oauth_grants (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'picks.read',
  resource TEXT NOT NULL DEFAULT '',
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mcp_oauth_grants_user_idx ON mcp_oauth_grants (username, revoked_at);

-- 접근 토큰(1시간) + 갱신 토큰(30일). 갱신하면 이전 줄은 revoked_at.
CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
  id BIGSERIAL PRIMARY KEY,
  grant_id BIGINT NOT NULL,
  access_hash TEXT NOT NULL UNIQUE,
  refresh_hash TEXT NOT NULL UNIQUE,
  access_expires_at TIMESTAMPTZ NOT NULL,
  refresh_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mcp_oauth_tokens_grant_idx ON mcp_oauth_tokens (grant_id);

-- 도구 호출 기록: 누가 · 어느 연결로 · 어떤 도구를 · 언제. 요청 · 응답 내용은 남기지 않는다.
CREATE TABLE IF NOT EXISTS mcp_call_logs (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  grant_id BIGINT NOT NULL,
  tool TEXT NOT NULL,
  ok BOOLEAN NOT NULL DEFAULT TRUE,
  called_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mcp_call_logs_user_idx ON mcp_call_logs (username, called_at DESC);
