import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { checkRateLimit } from "./_shared/rate-limit.mts";
import { canUseOpsRoom } from "./_shared/ops-room.mts";
import { connectionForBusiness } from "./_shared/ops-cafe24.mts";
import { MCP_SCOPE, mcpCaller, resourceMetadataUrl } from "./_shared/mcp-oauth.mts";
import { MCP_TOOLS, toolByName } from "./_shared/mcp-tools.mts";

/**
 * 픽스폴리오 MCP 서버 — https://picks-folio.com/mcp (Streamable HTTP, 상태 없음).
 *
 * 사장님이 자기 AI 비서(뮤즈 · Claude 등)에 커스텀 커넥터로 붙이면, 그 비서가 픽스폴리오의
 * 매출 · 승인 대기 · CS 문의 · 브랜드 기억을 읽어 갈 수 있다. 1차는 읽기 전용.
 *
 * - 인증: /oauth/* 에서 받은 Bearer 토큰. 없거나 만료면 401 + WWW-Authenticate(resource_metadata).
 * - 어느 브랜드인지는 토큰으로만 정한다. 도구 입력에 계정을 받지 않는다.
 * - 호출 기록은 계정 · 연결 · 도구 · 시각 · 성공 여부만 남긴다. 요청 · 응답 내용은 남기지 않는다.
 */

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "picksfolio", title: "픽스폴리오", version: "1.0.0" };
const INSTRUCTIONS =
  "픽스폴리오는 패션 브랜드의 판매 채널(카페24 · 무신사 · 에이블리 · 지그재그) 매출, CS 문의, 승인함, 브랜드 규칙을 한곳에 모아 둔 운영실이에요. " +
  "이 연결은 읽기 전용이에요. 답변 등록 · 승인 같은 실제 처리는 대표가 픽스폴리오 화면에서 해요. 금액 단위는 원(KRW)이에요.";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

type RpcId = string | number | null;
type RpcMessage = { jsonrpc?: string; id?: RpcId; method?: string; params?: Record<string, unknown> };

const rpcResult = (id: RpcId, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: RpcId, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...CORS, ...extra } });

const unauthorized = (description: string) =>
  json({ error: "invalid_token", error_description: description }, 401, {
    "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl()}", scope="${MCP_SCOPE}", error="invalid_token"`,
  });

const toolList = () =>
  MCP_TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));

export default async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  // 상태 없는 서버: 서버가 먼저 보내는 스트림(GET)과 세션 종료(DELETE)는 쓰지 않는다.
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST, OPTIONS", ...CORS } });

  const db = getDatabase();
  const caller = await mcpCaller(db, req).catch(() => null);
  if (!caller) return unauthorized("픽스폴리오 로그인이 필요해요.");
  // 운영실을 쓸 수 없는 계정이 된 경우(테스트 종료 · 카페24 연결 해제 등)에는 데이터를 주지 않는다.
  if (!canUseOpsRoom(caller.username)) {
    const linked = await connectionForBusiness(db, caller.username).catch(() => null);
    if (!linked) return json(rpcError(null, -32001, "이 계정은 아직 쇼핑몰 운영실을 쓸 수 없어요."), 403);
  }

  const limited = await checkRateLimit({ bucket: "mcp-call", key: caller.username, limit: 120, windowSeconds: 600 });
  if (!limited.ok) return json(rpcError(null, -32002, "요청이 너무 많아요. 잠시 후 다시 시도해 주세요."), 429, { "Retry-After": "60" });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(rpcError(null, -32700, "JSON 을 읽지 못했어요."), 400);
  }

  const handle = async (msg: RpcMessage): Promise<unknown | null> => {
    const id: RpcId = msg && (typeof msg.id === "string" || typeof msg.id === "number") ? msg.id : null;
    const isNotification = !msg || msg.id === undefined;
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return isNotification ? null : rpcError(id, -32600, "잘못된 요청이에요.");
    }
    if (isNotification) return null; // notifications/initialized 등: 답하지 않는다

    switch (msg.method) {
      case "initialize": {
        const asked = String(msg.params?.protocolVersion || "");
        return rpcResult(id, {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[1],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return rpcResult(id, {});
      case "tools/list":
        return rpcResult(id, { tools: toolList() });
      case "resources/list":
        return rpcResult(id, { resources: [] });
      case "prompts/list":
        return rpcResult(id, { prompts: [] });
      case "tools/call": {
        const name = String(msg.params?.name || "");
        const tool = toolByName(name);
        if (!tool) return rpcError(id, -32602, `없는 도구예요: ${name.slice(0, 60)}`);
        const args = (msg.params?.arguments && typeof msg.params.arguments === "object" ? msg.params.arguments : {}) as Record<string, unknown>;
        let ok = true;
        let result: unknown;
        try {
          const data = await tool.run(db, caller.username, args);
          result = { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false };
        } catch (e) {
          ok = false;
          console.error(`[mcp] tool ${tool.name} failed`, e instanceof Error ? e.name : "");
          result = { content: [{ type: "text", text: "데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요." }], isError: true };
        }
        try { await db.sql`INSERT INTO mcp_call_logs (username, grant_id, tool, ok) VALUES (${caller.username}, ${caller.grantId}, ${tool.name}, ${ok})`; } catch { /* 기록 실패는 응답을 막지 않는다 */ }
        return rpcResult(id, result);
      }
      default:
        return rpcError(id, -32601, `지원하지 않는 요청이에요: ${msg.method.slice(0, 60)}`);
    }
  };

  try { await db.sql`UPDATE mcp_oauth_grants SET last_used_at = NOW() WHERE id = ${caller.grantId}`; } catch { /* 무시 */ }

  if (Array.isArray(body)) {
    if (!body.length || body.length > 20) return json(rpcError(null, -32600, "잘못된 요청이에요."), 400);
    const out = (await Promise.all(body.map((m) => handle(m as RpcMessage)))).filter((r) => r !== null);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await handle(body as RpcMessage);
  return out === null ? new Response(null, { status: 202, headers: CORS }) : json(out);
};

export const config: Config = { path: ["/mcp", "/mcp/"] };
