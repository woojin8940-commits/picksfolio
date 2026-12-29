import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { randomBytes } from "node:crypto";
import { checkRateLimit, clientIp } from "./_shared/rate-limit.mts";
import {
  ACCESS_TTL_SECONDS, MCP_SCOPE, REQUEST_TTL_MINUTES, cleanClientName, findClient, isAllowedRedirect, isValidChallenge,
  issueTokens, mcpResource, oauthError, oauthJson, pkceMatches, redirectHost, revokeGrant, sha256, siteOrigin,
} from "./_shared/mcp-oauth.mts";

/**
 * 픽스폴리오 MCP 서버용 OAuth 2.1 인증 서버.
 *
 *   POST /oauth/register   동적 클라이언트 등록(RFC 7591) — 공개 클라이언트만
 *   GET  /oauth/authorize  승인 요청을 저장하고 브랜드 대시보드의 동의 화면으로 보낸다
 *   POST /oauth/token      authorization_code(+PKCE) · refresh_token
 *   POST /oauth/revoke     토큰 폐기(RFC 7009) — 그 연결 전체를 끊는다
 *
 * 로그인 자체는 기존 브랜드 로그인을 그대로 쓴다. 동의 화면(대시보드 "AI 비서 연결")이 로그인된
 * 대표의 토큰으로 /api/mcp-account/:username/approve 를 불러 1회용 코드를 받는다.
 *
 * 규칙: 토큰 · 코드 · code_verifier 를 로그에 남기지 않는다.
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);

const page = (title: string, body: string, script = "", status = 200) =>
  new Response(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif;background:#f8fafc;color:#0f172a;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
main{background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:32px;max-width:420px;text-align:center}h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#64748b;line-height:1.6;margin:0}a{color:#2563eb;font-weight:700}</style>
</head><body><main>${body}</main>${script}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" } },
  );

const errorPage = (text: string, status = 400) =>
  page("픽스폴리오 · AI 비서 연결", `<h1>연결을 시작하지 못했어요</h1><p>${escapeHtml(text)}</p>`, "", status);

/** 승인 요청 오류를 클라이언트로 돌려보낸다(돌아갈 주소가 확인된 뒤에만). */
const redirectError = (redirectUri: string, error: string, state: string) => {
  const u = new URL(redirectUri);
  u.searchParams.set("error", error);
  if (state) u.searchParams.set("state", state);
  u.searchParams.set("iss", siteOrigin());
  return Response.redirect(u.toString(), 302);
};

async function readForm(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") || "";
  const out: Record<string, string> = {};
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    for (const [k, v] of Object.entries(body)) if (typeof v === "string") out[k] = v;
  } else {
    const params = new URLSearchParams(await req.text().catch(() => ""));
    params.forEach((v, k) => { out[k] = v; });
  }
  // client_secret_basic 로 보내는 클라이언트도 client_id 는 읽는다(비밀 값은 쓰지 않는다).
  const basic = (req.headers.get("authorization") || "").match(/^Basic\s+(.+)$/i);
  if (basic && !out.client_id) {
    try {
      const decoded = Buffer.from(basic[1], "base64").toString("utf8");
      out.client_id = decodeURIComponent(decoded.split(":")[0] || "");
    } catch { /* 무시 */ }
  }
  return out;
}

const resourceOk = (raw: string | undefined) => {
  if (!raw) return true;
  const want = mcpResource();
  return raw.replace(/\/+$/, "") === want || raw.replace(/\/+$/, "") === siteOrigin();
};

export default async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  const db = getDatabase();

  // ── 동적 클라이언트 등록 ─────────────────────────────────────────────
  if (path === "/oauth/register") {
    if (req.method !== "POST") return oauthError("invalid_request", "POST 로 보내 주세요.", 405);
    const limited = await checkRateLimit({ bucket: "mcp-register", key: clientIp(req), limit: 20, windowSeconds: 3600 });
    if (!limited.ok) return oauthError("slow_down", "잠시 후 다시 시도해 주세요.", 429);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return oauthError("invalid_client_metadata", "JSON 본문이 필요해요.");
    const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
    if (!uris.length || uris.length > 10 || !uris.every(isAllowedRedirect)) {
      return oauthError("invalid_redirect_uri", "redirect_uris 는 https 주소(개발용 localhost 허용)여야 해요.");
    }
    const grants = Array.isArray(body.grant_types) ? body.grant_types.map(String) : ["authorization_code", "refresh_token"];
    if (!grants.includes("authorization_code")) return oauthError("invalid_client_metadata", "authorization_code 만 지원해요.");
    const clientId = `pfc_${randomBytes(18).toString("base64url")}`;
    const clientName = cleanClientName(body.client_name, redirectHost(uris[0]) || "AI 비서");
    await db.sql`
      INSERT INTO mcp_oauth_clients (client_id, client_name, redirect_uris)
      VALUES (${clientId}, ${clientName}, ${JSON.stringify(uris)}::jsonb)
    `;
    return oauthJson({
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: MCP_SCOPE,
    }, 201);
  }

  // ── 승인 요청 → 대시보드 동의 화면 ─────────────────────────────────────
  if (path === "/oauth/authorize") {
    if (req.method !== "GET") return errorPage("잘못된 요청이에요.", 405);
    const limited = await checkRateLimit({ bucket: "mcp-authorize", key: clientIp(req), limit: 30, windowSeconds: 600 });
    if (!limited.ok) return errorPage("요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", 429);
    const q = new URL(req.url).searchParams;
    const clientId = q.get("client_id") || "";
    const redirectUri = q.get("redirect_uri") || "";
    const state = (q.get("state") || "").slice(0, 500);

    const client = await findClient(db, clientId).catch(() => null);
    if (!client) return errorPage("등록되지 않은 AI 비서예요. AI 비서에서 연결을 처음부터 다시 시작해 주세요.");
    // 돌아갈 주소가 등록된 것과 정확히 같아야 한다. 하나만 등록돼 있으면 생략도 허용한다.
    const target = redirectUri || (client.redirectUris.length === 1 ? client.redirectUris[0] : "");
    if (!target || !client.redirectUris.includes(target)) return errorPage("돌아갈 주소가 등록된 것과 달라요. AI 비서에서 연결을 다시 시작해 주세요.");

    if (q.get("response_type") !== "code") return redirectError(target, "unsupported_response_type", state);
    const challenge = q.get("code_challenge") || "";
    if (q.get("code_challenge_method") !== "S256" || !isValidChallenge(challenge)) return redirectError(target, "invalid_request", state);
    const scope = (q.get("scope") || MCP_SCOPE).split(/\s+/).filter(Boolean);
    if (scope.some((s) => s !== MCP_SCOPE && s !== "openid" && s !== "offline_access")) return redirectError(target, "invalid_scope", state);
    const resource = q.get("resource") || "";
    if (!resourceOk(resource)) return redirectError(target, "invalid_target", state);

    const requestId = randomBytes(18).toString("base64url");
    await db.sql`
      INSERT INTO mcp_oauth_requests (id, client_id, client_name, redirect_uri, code_challenge, state, scope, resource, expires_at)
      VALUES (${requestId}, ${client.clientId}, ${client.clientName}, ${target}, ${challenge}, ${state}, ${MCP_SCOPE},
              ${resource ? mcpResource() : ""}, NOW() + make_interval(mins => ${REQUEST_TTL_MINUTES}))
    `;
    const next = `/business-admin?tab=ops-ai&mcp_request=${encodeURIComponent(requestId)}`;
    const script = `<script>(function(){var t=${JSON.stringify(next)};try{sessionStorage.setItem('picks_business_redirect',t);sessionStorage.setItem('picks_mcp_request',${JSON.stringify(requestId)})}catch(e){}location.replace(t)})();</script>`;
    return page("픽스폴리오 · AI 비서 연결", `<h1>픽스폴리오로 이동하는 중…</h1><p>자동으로 이동하지 않으면 <a href="${escapeHtml(next)}">여기</a>를 눌러 주세요.</p>`, script);
  }

  // ── 토큰 발급 ─────────────────────────────────────────────────────
  if (path === "/oauth/token") {
    if (req.method !== "POST") return oauthError("invalid_request", "POST 로 보내 주세요.", 405);
    const limited = await checkRateLimit({ bucket: "mcp-token", key: clientIp(req), limit: 60, windowSeconds: 600 });
    if (!limited.ok) return oauthError("slow_down", "잠시 후 다시 시도해 주세요.", 429);
    const f = await readForm(req);
    if (!resourceOk(f.resource)) return oauthError("invalid_target", "이 서버의 MCP 주소가 아니에요.");

    if (f.grant_type === "authorization_code") {
      const code = f.code || "";
      if (!code || code.length > 200) return oauthError("invalid_grant", "코드가 없어요.");
      // 한 번만 쓸 수 있게 먼저 잠근다.
      const rows = (await db.sql`
        UPDATE mcp_oauth_codes SET used_at = NOW()
        WHERE code_hash = ${sha256(code)} AND used_at IS NULL AND expires_at > NOW()
        RETURNING client_id, client_name, username, redirect_uri, code_challenge, scope, resource
      `) as Record<string, unknown>[];
      const row = rows[0];
      if (!row) return oauthError("invalid_grant", "코드가 만료됐거나 이미 쓰였어요.");
      if (f.client_id && f.client_id !== String(row.client_id)) return oauthError("invalid_grant", "다른 AI 비서의 코드예요.");
      if (f.redirect_uri && f.redirect_uri !== String(row.redirect_uri)) return oauthError("invalid_grant", "돌아갈 주소가 달라요.");
      if (!pkceMatches(f.code_verifier || "", String(row.code_challenge))) return oauthError("invalid_grant", "PKCE 확인에 실패했어요.");

      const grant = (await db.sql`
        INSERT INTO mcp_oauth_grants (username, client_id, client_name, scope, resource)
        VALUES (${String(row.username)}, ${String(row.client_id)}, ${String(row.client_name)}, ${String(row.scope)}, ${String(row.resource || "")})
        RETURNING id
      `) as Record<string, unknown>[];
      const { access, refresh } = await issueTokens(db, Number(grant[0].id));
      return oauthJson({ access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_SECONDS, refresh_token: refresh, scope: String(row.scope) });
    }

    if (f.grant_type === "refresh_token") {
      const refresh = f.refresh_token || "";
      if (!refresh.startsWith("pfm_rt_") || refresh.length > 200) return oauthError("invalid_grant", "갱신 토큰이 올바르지 않아요.");
      const rows = (await db.sql`
        SELECT t.id, t.grant_id, t.revoked_at, t.refresh_expires_at > NOW() AS fresh, g.revoked_at AS grant_revoked, g.client_id, g.scope
        FROM mcp_oauth_tokens t JOIN mcp_oauth_grants g ON g.id = t.grant_id
        WHERE t.refresh_hash = ${sha256(refresh)}
        LIMIT 1
      `) as Record<string, unknown>[];
      const row = rows[0];
      if (!row || row.grant_revoked) return oauthError("invalid_grant", "연결이 끊겼어요. 다시 연결해 주세요.");
      if (f.client_id && f.client_id !== String(row.client_id)) return oauthError("invalid_grant", "다른 AI 비서의 토큰이에요.");
      if (row.revoked_at) {
        // 이미 바꿔 준 갱신 토큰이 다시 왔다 = 유출 가능성. 그 연결을 통째로 끊는다.
        await revokeGrant(db, Number(row.grant_id));
        console.warn(`[mcp-oauth] refresh reuse — grant ${Number(row.grant_id)} revoked`);
        return oauthError("invalid_grant", "연결이 끊겼어요. 다시 연결해 주세요.");
      }
      if (!row.fresh) return oauthError("invalid_grant", "연결이 오래돼 만료됐어요. 다시 연결해 주세요.");
      const locked = (await db.sql`
        UPDATE mcp_oauth_tokens SET revoked_at = NOW() WHERE id = ${Number(row.id)} AND revoked_at IS NULL RETURNING id
      `) as unknown[];
      if (!locked.length) return oauthError("invalid_grant", "이미 처리된 요청이에요.");
      const next = await issueTokens(db, Number(row.grant_id));
      return oauthJson({ access_token: next.access, token_type: "Bearer", expires_in: ACCESS_TTL_SECONDS, refresh_token: next.refresh, scope: String(row.scope) });
    }

    return oauthError("unsupported_grant_type", "authorization_code · refresh_token 만 지원해요.");
  }

  // ── 토큰 폐기 ─────────────────────────────────────────────────────
  if (path === "/oauth/revoke") {
    if (req.method !== "POST") return oauthError("invalid_request", "POST 로 보내 주세요.", 405);
    const f = await readForm(req);
    const token = f.token || "";
    if (token && token.length <= 200) {
      const hash = sha256(token);
      const rows = (await db.sql`
        SELECT grant_id FROM mcp_oauth_tokens WHERE access_hash = ${hash} OR refresh_hash = ${hash} LIMIT 1
      `) as Record<string, unknown>[];
      if (rows[0]) await revokeGrant(db, Number(rows[0].grant_id));
    }
    // RFC 7009: 모르는 토큰이어도 200
    return new Response(null, { status: 200, headers: { "Cache-Control": "no-store", ...CORS } });
  }

  return new Response("Not found", { status: 404 });
};

export const config: Config = {
  path: ["/oauth/register", "/oauth/authorize", "/oauth/token", "/oauth/revoke"],
};
