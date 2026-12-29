import { getDatabase } from "@picks/netlify-database";
import type { Config, Context } from "@netlify/functions";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { checkRateLimit } from "./_shared/rate-limit.mts";
import { canUseOpsRoom } from "./_shared/ops-room.mts";
import { connectionForBusiness } from "./_shared/ops-cafe24.mts";
import { CODE_TTL_MINUTES, mcpResource, randomToken, redirectHost, revokeGrant, sha256, siteOrigin } from "./_shared/mcp-oauth.mts";

/**
 * 브랜드 대시보드 "AI 비서 연결" 화면용 API. 로그인된 대표만 쓴다.
 *
 *   GET    /api/mcp-account/:username/request?id=   동의 화면에 보일 승인 요청 정보
 *   POST   /api/mcp-account/:username/approve        { requestId, allow } → { redirect }
 *   GET    /api/mcp-account/:username/connections    연결된 AI 비서 + 최근 호출 기록
 *   DELETE /api/mcp-account/:username/connections?id= 연결 끊기
 */

const norm = (raw: unknown) => String(raw ?? "").trim().toLowerCase().replace(/^biz\//, "");
const bad = (error: string, status = 400) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

export default async (req: Request, context: Context) => {
  const username = norm(context.params.username);
  const action = String(context.params.action || "");
  if (!username) return bad("Missing username");
  const auth = await requireAccountOwner(req, username);
  if (!auth.ok) return auth.response;
  // 운영자가 대신 들어온 경우에도 남의 계정으로 AI 비서를 연결해 주지는 않는다.
  if (auth.isAdmin && action === "approve") return bad("대표 본인만 AI 비서를 연결할 수 있어요.", 403);
  const db = getDatabase();
  if (!canUseOpsRoom(username)) {
    const linked = await connectionForBusiness(db, username).catch(() => null);
    if (!linked) return bad("아직 열리지 않은 기능이에요.", 403);
  }

  if (action === "request" && req.method === "GET") {
    const id = new URL(req.url).searchParams.get("id") || "";
    const rows = (await db.sql`
      SELECT client_name, redirect_uri FROM mcp_oauth_requests
      WHERE id = ${id} AND consumed_at IS NULL AND expires_at > NOW()
    `) as Record<string, unknown>[];
    if (!rows[0]) return bad("연결 요청이 만료됐어요. AI 비서에서 연결을 다시 시작해 주세요.", 404);
    return Response.json({ clientName: String(rows[0].client_name || "AI 비서"), host: redirectHost(String(rows[0].redirect_uri)) });
  }

  if (action === "approve" && req.method === "POST") {
    const limited = await checkRateLimit({ bucket: "mcp-approve", key: username, limit: 20, windowSeconds: 600 });
    if (!limited.ok) return limited.response;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = String(body.requestId || "");
    const rows = (await db.sql`
      UPDATE mcp_oauth_requests SET consumed_at = NOW()
      WHERE id = ${id} AND consumed_at IS NULL AND expires_at > NOW()
      RETURNING client_id, client_name, redirect_uri, code_challenge, state, scope, resource
    `) as Record<string, unknown>[];
    const r = rows[0];
    if (!r) return bad("연결 요청이 만료됐어요. AI 비서에서 연결을 다시 시작해 주세요.", 404);
    const back = new URL(String(r.redirect_uri));
    if (String(r.state || "")) back.searchParams.set("state", String(r.state));
    back.searchParams.set("iss", siteOrigin());
    if (body.allow !== true) {
      back.searchParams.set("error", "access_denied");
      return Response.json({ redirect: back.toString() });
    }
    const code = randomToken("pfm_code_", 24);
    await db.sql`
      INSERT INTO mcp_oauth_codes (code_hash, client_id, client_name, username, redirect_uri, code_challenge, scope, resource, expires_at)
      VALUES (${sha256(code)}, ${String(r.client_id)}, ${String(r.client_name)}, ${username}, ${String(r.redirect_uri)},
              ${String(r.code_challenge)}, ${String(r.scope)}, ${String(r.resource || "") ? mcpResource() : ""},
              NOW() + make_interval(mins => ${CODE_TTL_MINUTES}))
    `;
    back.searchParams.set("code", code);
    return Response.json({ redirect: back.toString() }, { headers: { "Cache-Control": "no-store" } });
  }

  if (action === "connections") {
    if (req.method === "GET") {
      const grants = (await db.sql`
        SELECT id, client_name, created_at, last_used_at FROM mcp_oauth_grants
        WHERE username = ${username} AND revoked_at IS NULL
        ORDER BY created_at DESC LIMIT 20
      `) as Record<string, unknown>[];
      const logs = (await db.sql`
        SELECT l.tool, l.ok, l.called_at, g.client_name FROM mcp_call_logs l
        LEFT JOIN mcp_oauth_grants g ON g.id = l.grant_id
        WHERE l.username = ${username}
        ORDER BY l.called_at DESC LIMIT 20
      `) as Record<string, unknown>[];
      return Response.json({
        mcpUrl: mcpResource(),
        connections: grants.map((g) => ({ id: Number(g.id), name: String(g.client_name || "AI 비서"), connectedAt: iso(g.created_at), lastUsedAt: iso(g.last_used_at) })),
        activity: logs.map((l) => ({ tool: String(l.tool), ok: !!l.ok, at: iso(l.called_at), name: String(l.client_name || "AI 비서") })),
      });
    }
    if (req.method === "DELETE") {
      const id = Number(new URL(req.url).searchParams.get("id"));
      if (!Number.isInteger(id) || id <= 0) return bad("연결을 골라 주세요.");
      const done = await revokeGrant(db, id, username);
      if (!done) return bad("이미 끊긴 연결이에요.", 404);
      return Response.json({ ok: true });
    }
  }

  return bad("Not found", 404);
};

export const config: Config = { path: "/api/mcp-account/:username/:action" };
