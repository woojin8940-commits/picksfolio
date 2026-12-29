import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { getDatabase } from "@picks/netlify-database";
import { bearerToken } from "./user-auth.mts";

/**
 * 픽스폴리오 MCP 서버(/mcp)용 OAuth 2.1 공통 도구.
 *
 * - 공개 클라이언트(비밀 값 없음) + PKCE(S256)만 받는다.
 * - 토큰 · 코드는 원문을 저장하지 않고 SHA-256 해시로만 찾는다.
 * - 어느 브랜드 데이터인지는 토큰에 묶인 연결(grant)의 username 으로만 정한다. 도구 입력으로 계정을 받지 않는다.
 *
 * 규칙: 토큰 · 코드 · 검증 값을 로그에 남기지 않는다.
 */

export const MCP_SCOPE = "picks.read";
export const ACCESS_TTL_SECONDS = 3600;
export const REFRESH_TTL_DAYS = 30;
export const CODE_TTL_MINUTES = 10;
export const REQUEST_TTL_MINUTES = 10;

/** 이 서버의 바깥 주소. 배포 미리보기에서도 운영 주소로 고정해 토큰 대상(resource)이 흔들리지 않게 한다. */
export function siteOrigin(): string {
  const raw = (process.env.MCP_PUBLIC_ORIGIN || "https://picks-folio.com").trim().replace(/\/+$/, "");
  return /^https:\/\//.test(raw) ? raw : "https://picks-folio.com";
}
export const mcpResource = () => `${siteOrigin()}/mcp`;
export const resourceMetadataUrl = () => `${siteOrigin()}/.well-known/oauth-protected-resource/mcp`;

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const randomToken = (prefix: string, bytes = 32) => `${prefix}${randomBytes(bytes).toString("base64url")}`;

/** PKCE S256: base64url(SHA-256(verifier)) === challenge */
export function pkceMatches(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const derived = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const expected = Buffer.from(challenge);
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export const isValidChallenge = (v: string) => /^[A-Za-z0-9\-_]{43}$/.test(v);

/**
 * 돌아갈 주소로 받아 줄 모양: https 주소, 개발용 localhost(http), 앱 전용 스킴(예: cursor://).
 * 조각(#)이 있거나 javascript: 같은 위험한 스킴은 막는다.
 */
export function isAllowedRedirect(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (/^(javascript|data|file|vbscript|about|blob):$/i.test(url.protocol)) return false;
  return /^[a-z][a-z0-9+.-]{2,}:$/i.test(url.protocol);
}

export const redirectHost = (raw: string) => {
  try {
    const u = new URL(raw);
    return u.host || u.protocol.replace(/:$/, "");
  } catch {
    return "";
  }
};

export const cleanClientName = (raw: unknown, fallback: string) => {
  const name = String(raw ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 80);
  return name || fallback;
};

type Db = ReturnType<typeof getDatabase>;

export interface McpClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

/**
 * client_id 로 등록 정보를 찾는다.
 * 1) 동적 등록(/oauth/register)으로 받은 것
 * 2) client_id 가 https 주소이면 그 주소의 등록 문서(Client ID Metadata Document)
 */
export async function findClient(db: Db, clientId: string): Promise<McpClient | null> {
  if (!clientId || clientId.length > 500) return null;
  const rows = (await db.sql`
    SELECT client_id, client_name, redirect_uris FROM mcp_oauth_clients WHERE client_id = ${clientId}
  `) as Record<string, unknown>[];
  if (rows[0]) {
    const uris = Array.isArray(rows[0].redirect_uris) ? (rows[0].redirect_uris as unknown[]).map(String) : [];
    return { clientId, clientName: String(rows[0].client_name || ""), redirectUris: uris };
  }
  if (/^https:\/\//.test(clientId)) return fetchClientMetadata(clientId);
  return null;
}

async function fetchClientMetadata(clientId: string): Promise<McpClient | null> {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return null;
  }
  // 내부 주소로 요청을 보내게 만드는 것을 막는다: 도메인 이름만, 사설 · 루프백 이름은 거른다.
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.port || !host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":")
    || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return null;
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length > 20_000) return null;
    const doc = JSON.parse(text) as Record<string, unknown>;
    if (String(doc.client_id || "") !== clientId) return null;
    const uris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.map(String).filter(isAllowedRedirect).slice(0, 10) : [];
    if (!uris.length) return null;
    return { clientId, clientName: cleanClientName(doc.client_name, host), redirectUris: uris };
  } catch {
    return null;
  }
}

export interface McpCaller {
  username: string;
  grantId: number;
  clientName: string;
}

/** Authorization: Bearer <접근 토큰> → 연결된 브랜드. 만료 · 해제된 토큰이면 null. */
export async function mcpCaller(db: Db, req: Request): Promise<McpCaller | null> {
  const token = bearerToken(req);
  if (!token || !token.startsWith("pfm_at_") || token.length > 200) return null;
  const rows = (await db.sql`
    SELECT g.id, g.username, g.client_name, g.resource
    FROM mcp_oauth_tokens t
    JOIN mcp_oauth_grants g ON g.id = t.grant_id
    WHERE t.access_hash = ${sha256(token)}
      AND t.revoked_at IS NULL
      AND g.revoked_at IS NULL
      AND t.access_expires_at > NOW()
    LIMIT 1
  `) as Record<string, unknown>[];
  const row = rows[0];
  if (!row) return null;
  const resource = String(row.resource || "");
  if (resource && resource !== mcpResource()) return null;
  return { username: String(row.username), grantId: Number(row.id), clientName: String(row.client_name || "") };
}

/** 연결 하나를 끊는다: 연결과 그 연결로 나간 모든 토큰. */
export async function revokeGrant(db: Db, grantId: number, username?: string): Promise<boolean> {
  const rows = (username
    ? await db.sql`UPDATE mcp_oauth_grants SET revoked_at = NOW() WHERE id = ${grantId} AND username = ${username} AND revoked_at IS NULL RETURNING id`
    : await db.sql`UPDATE mcp_oauth_grants SET revoked_at = NOW() WHERE id = ${grantId} AND revoked_at IS NULL RETURNING id`) as unknown[];
  // 계정을 지정했는데 그 계정의 연결이 아니면 토큰도 건드리지 않는다.
  if (username && !rows.length) return false;
  await db.sql`UPDATE mcp_oauth_tokens SET revoked_at = NOW() WHERE grant_id = ${grantId} AND revoked_at IS NULL`;
  return rows.length > 0;
}

/** 새 토큰 한 쌍을 만들어 저장하고 원문을 돌려준다(원문은 이때 한 번만 존재한다). */
export async function issueTokens(db: Db, grantId: number) {
  const access = randomToken("pfm_at_");
  const refresh = randomToken("pfm_rt_");
  await db.sql`
    INSERT INTO mcp_oauth_tokens (grant_id, access_hash, refresh_hash, access_expires_at, refresh_expires_at)
    VALUES (${grantId}, ${sha256(access)}, ${sha256(refresh)},
            NOW() + make_interval(secs => ${ACCESS_TTL_SECONDS}),
            NOW() + make_interval(days => ${REFRESH_TTL_DAYS}))
  `;
  return { access, refresh };
}

export const oauthJson = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", Pragma: "no-cache", "Access-Control-Allow-Origin": "*", ...extra },
  });

export const oauthError = (error: string, description: string, status = 400) =>
  oauthJson({ error, error_description: description }, status);
