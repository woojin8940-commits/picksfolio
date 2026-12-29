import type { Config } from "@netlify/functions";
import { MCP_SCOPE, mcpResource, siteOrigin } from "./_shared/mcp-oauth.mts";

/**
 * MCP 클라이언트(뮤즈 · Claude 등)가 로그인 방법을 스스로 찾아가는 안내 문서.
 *   /.well-known/oauth-protected-resource(/mcp)   — RFC 9728: 이 MCP 서버는 어느 인증 서버를 쓰는지
 *   /.well-known/oauth-authorization-server       — RFC 8414: 인증 서버 주소들
 *   /.well-known/openid-configuration             — 위와 같은 내용(이 문서만 찾는 클라이언트용)
 */
const json = (body: unknown) =>
  Response.json(body, {
    headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" },
  });

export default async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" } });
  }
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const origin = siteOrigin();
  const path = new URL(req.url).pathname.replace(/\/+$/, "");

  if (path.startsWith("/.well-known/oauth-protected-resource")) {
    return json({
      resource: mcpResource(),
      authorization_servers: [origin],
      scopes_supported: [MCP_SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: "픽스폴리오",
      resource_documentation: `${origin}/business-admin?tab=ops-ai`,
    });
  }

  return json({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [MCP_SCOPE],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
};

export const config: Config = {
  path: [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-authorization-server/mcp",
    "/.well-known/openid-configuration",
  ],
};
