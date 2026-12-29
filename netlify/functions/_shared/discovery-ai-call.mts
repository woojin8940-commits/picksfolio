/**
 * 인플루언서 랭킹 · 콘텐츠 랭킹 · 광고 레퍼런스 · AI 리스트업이 쓰는 AI 호출 한 곳.
 *
 * META_MODEL_API_KEY 가 있으면 메타 Muse(Meta Model API, OpenAI 호환 Chat Completions)로 먼저 보낸다.
 * 부르는 쪽은 그대로 Anthropic Messages 형식으로 만들고, 여기서 바꿔 보내고 답도 같은 모양으로 돌려준다.
 * Muse 가 실패하면(키 없음 · 오류 · 시간 초과) 원래 Claude 로 그대로 보낸다. Muse 가 연달아 실패하면
 * 5분 동안은 바로 Claude 로 보낸다.
 *
 * 로그엔 상태 코드 · 모델 이름만 남긴다(프롬프트 · 답 · 키는 남기지 않는다).
 *   META_MODEL_API_KEY   dev.meta.ai 에서 받은 키 (Netlify 환경변수)
 *   MUSE_MODEL           기본 muse-spark-1.3
 *   MUSE_BASE_URL        기본 https://api.meta.ai/v1
 */

const museKey = () => String(process.env.META_MODEL_API_KEY || "").trim();
export const museConfigured = () => !!museKey();
export const MUSE_MODEL = () => String(process.env.MUSE_MODEL || "muse-spark-1.3");
let museDownUntil = 0;
let museFails = 0;

type AnyBlock = Record<string, any>;

function toOpenAiContent(content: unknown): unknown {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return String(content ?? "");
  const parts: AnyBlock[] = [];
  for (const b of content as AnyBlock[]) {
    if (b?.type === "text") parts.push({ type: "text", text: String(b.text ?? "") });
    else if (b?.type === "image" && b.source?.type === "base64") {
      parts.push({ type: "image_url", image_url: { url: `data:${b.source.media_type || "image/jpeg"};base64,${b.source.data}` } });
    } else if (b?.type === "image" && b.source?.type === "url") {
      parts.push({ type: "image_url", image_url: { url: String(b.source.url) } });
    }
  }
  return parts;
}

function toChatBody(anthropic: AnyBlock) {
  const messages: AnyBlock[] = [];
  const sys = Array.isArray(anthropic.system)
    ? anthropic.system.map((b: AnyBlock) => String(b?.text ?? "")).join("\n")
    : String(anthropic.system ?? "");
  if (sys.trim()) messages.push({ role: "system", content: sys });
  for (const m of (anthropic.messages || []) as AnyBlock[]) {
    messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: toOpenAiContent(m.content) });
  }
  const body: AnyBlock = { model: MUSE_MODEL(), messages, max_tokens: Number(anthropic.max_tokens) || 4000 };
  if (typeof anthropic.temperature === "number") body.temperature = anthropic.temperature;
  return body;
}

async function callMuse(init: RequestInit): Promise<Response | null> {
  if (!museConfigured() || Date.now() < museDownUntil) return null;
  let anthropic: AnyBlock;
  try { anthropic = JSON.parse(String(init.body || "{}")); } catch { return null; }
  const base = String(process.env.MUSE_BASE_URL || "https://api.meta.ai/v1").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: init.signal ?? AbortSignal.timeout(60_000),
      headers: { "content-type": "application/json", Authorization: `Bearer ${museKey()}` },
      body: JSON.stringify(toChatBody(anthropic)),
    });
    const json = (await res.json().catch(() => null)) as AnyBlock | null;
    const choice = json?.choices?.[0];
    const text = typeof choice?.message?.content === "string"
      ? choice.message.content
      : Array.isArray(choice?.message?.content) ? choice.message.content.map((p: AnyBlock) => String(p?.text ?? "")).join("") : "";
    if (!res.ok || !text.trim()) {
      console.warn(`[discovery-ai] muse ${MUSE_MODEL()} → ${res.status}${res.ok ? " (empty)" : ""}, Claude 로 보냄`);
      museFails += 1;
      if (museFails >= 2) { museDownUntil = Date.now() + 5 * 60_000; museFails = 0; }
      return null;
    }
    museFails = 0;
    const stop = choice?.finish_reason === "length" ? "max_tokens" : "end_turn";
    return new Response(JSON.stringify({
      id: String(json?.id || ""),
      type: "message",
      role: "assistant",
      model: MUSE_MODEL(),
      content: [{ type: "text", text }],
      stop_reason: stop,
      usage: { input_tokens: Number(json?.usage?.prompt_tokens || 0), output_tokens: Number(json?.usage?.completion_tokens || 0) },
    }), { status: 200, headers: { "content-type": "application/json", "x-ai-provider": "muse" } });
  } catch (e) {
    console.warn(`[discovery-ai] muse ${MUSE_MODEL()} failed: ${(e as Error)?.name || "error"}, Claude 로 보냄`);
    museFails += 1;
    if (museFails >= 2) { museDownUntil = Date.now() + 5 * 60_000; museFails = 0; }
    return null;
  }
}

/** Anthropic Messages 요청을 받아 Muse → (실패 시) Claude 순서로 보낸다. 답은 Anthropic 모양. */
export async function discoveryAiFetch(url: string, init: RequestInit): Promise<Response> {
  const muse = await callMuse(init);
  if (muse) return muse;
  if (!process.env.ANTHROPIC_API_KEY || !process.env.ANTHROPIC_BASE_URL) {
    return new Response(JSON.stringify({ error: { type: "not_configured", message: "AI 연결이 없어요." } }), { status: 503 });
  }
  return fetch(url, init);
}
