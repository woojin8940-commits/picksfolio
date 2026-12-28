/**
 * 쇼핑몰 운영실 — Claude · 힉스필드 호출.
 *
 * Claude: 서버 환경변수 ANTHROPIC_API_KEY(+ ANTHROPIC_BASE_URL). 인플루언서 리스트업과 같은 키다.
 *   모델은 OPS_AI_MODEL(기본 claude-sonnet-5-5), 안 되면 claude-haiku-5-5 로 내려간다.
 * 힉스필드: 서버 환경변수 HIGGSFIELD_API_KEY_ID · HIGGSFIELD_API_KEY_SECRET (VITE_ 금지).
 *   인증은 "Authorization: Key <id>:<secret>". 요청은 대기열에 들어가고 status_url 로 결과를 받는다.
 *
 * 규칙: 키 · 응답 원문을 로그에 남기지 않는다.
 */

export type ClaudeBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "url"; url: string } };

export const claudeConfigured = () => !!String(process.env.ANTHROPIC_API_KEY || "").trim();

export async function callClaude(system: string, content: ClaudeBlock[], maxTokens = 2000): Promise<string> {
  if (!claudeConfigured()) throw new Error("AI_OFF");
  const base = String(process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/+$/, "");
  const url = /\/v1$/.test(base) ? `${base}/messages` : `${base}/v1/messages`;
  const models = [...new Set([String(process.env.OPS_AI_MODEL || "claude-sonnet-5-5"), "claude-haiku-5-5"])];
  let lastStatus = 0;
  for (const model of models) {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(120_000),
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": String(process.env.ANTHROPIC_API_KEY || ""),
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content }] }),
    });
    const body = (await res.json().catch(() => null)) as any;
    if (res.ok) {
      const text = (body?.content || []).filter((c: any) => c?.type === "text").map((c: any) => c.text).join("");
      if (text.trim()) return text;
      continue;
    }
    lastStatus = res.status;
    // 이미지 주소를 못 읽으면 400 이 온다 — 다음 모델이 아니라 호출부가 이미지 없이 다시 부른다.
    if (res.status === 400 && content.some((c) => c.type === "image")) throw new Error("AI_IMAGE_REJECTED");
    if (res.status !== 404 && res.status !== 400) break;
  }
  throw new Error(`AI_${lastStatus || "EMPTY"}`);
}

/** 답에서 첫 JSON 객체를 꺼낸다. */
export function parseJsonObject(text: string): any {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI_UNPARSABLE");
  return JSON.parse(m[0]);
}

// ── 힉스필드 ──────────────────────────────────────────────

const HF_BASE = "https://api.higgsfield.ai";

export const higgsfieldConfigured = () =>
  !!String(process.env.HIGGSFIELD_API_KEY_ID || "").trim() && !!String(process.env.HIGGSFIELD_API_KEY_SECRET || "").trim();

const hfAuth = () => `Key ${String(process.env.HIGGSFIELD_API_KEY_ID || "").trim()}:${String(process.env.HIGGSFIELD_API_KEY_SECRET || "").trim()}`;

export type HfSubmitted = { requestId: string; statusUrl: string };

async function hfSubmit(path: string, body: Record<string, unknown>, idempotencyKey: string): Promise<HfSubmitted> {
  if (!higgsfieldConfigured()) throw new Error("HF_OFF");
  const res = await fetch(`${HF_BASE}${path}`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { Authorization: hfAuth(), "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok || !data?.request_id) throw new Error(`HF_SUBMIT_${res.status}`);
  const statusUrl = String(data.status_url || `${HF_BASE}/requests/${data.request_id}/status`);
  if (!statusUrl.startsWith(`${HF_BASE}/`)) throw new Error("HF_BAD_STATUS_URL");
  return { requestId: String(data.request_id), statusUrl };
}

/** 모델 사진에 상품을 입힌다(Qwen Image 3 edit — 기준 사진 1장 + 상품 사진 최대 2장). */
export function hfEditImage(prompt: string, imageUrls: string[], key: string) {
  return hfSubmit("/alibaba/qwen-image-3/edit", {
    prompt,
    image_urls: imageUrls.slice(0, 3),
    resolution: "2k",
    aspect_ratio: "9:16",
    negative_prompt: "extra hands, three hands, extra fingers, deformed hands, plastic fabric texture, changed garment design, wrong color",
  }, key);
}

/** 글로 적은 모델 정보로 모델 사진을 만든다(SOUL V2 — 인물 · 패션 화보용). */
export function hfTextToImage(prompt: string, key: string) {
  return hfSubmit("/higgsfield-ai/soul/v2/standard", {
    prompt,
    aspect_ratio: "9:16",
    resolution: "1080p",
  }, key);
}

/** 모델 사진 1장 + 코디 사진 여러 장(최대 9장)을 한 번에 입힌다(Grok Imagine Image 2.0 — 참고 사진 10장까지). */
export function hfMultiEditImage(prompt: string, imageUrls: string[], key: string) {
  return hfSubmit("/xai/grok-imagine-image-2.0", {
    prompt,
    image_urls: imageUrls.slice(0, 10),
    resolution: "2k",
    aspect_ratio: "9:16",
    quality: "medium",
  }, key);
}

/** 확정한 사진으로 세로 릴스 클립을 만든다(Seedance 2.0 reference-to-video). */
export function hfImageToVideo(prompt: string, imageUrl: string, key: string) {
  return hfSubmit("/bytedance/seedance-2.0/reference-to-video", {
    prompt,
    image_urls: [imageUrl],
    duration: 6,
    resolution: "1080p",
    aspect_ratio: "9:16",
    generate_audio: false,
  }, key);
}

export type HfStatus =
  | { state: "pending" }
  | { state: "done"; images: string[]; video: string }
  | { state: "failed"; code: string };

export async function hfStatus(statusUrl: string): Promise<HfStatus> {
  if (!statusUrl.startsWith(`${HF_BASE}/`)) return { state: "failed", code: "HF_BAD_STATUS_URL" };
  const res = await fetch(statusUrl, { headers: { Authorization: hfAuth() }, signal: AbortSignal.timeout(20_000) });
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok || !data) return { state: "pending" };
  const status = String(data.status || "");
  if (status === "completed") {
    const images = Array.isArray(data.images) ? data.images.map((i: any) => String(i?.url || "")).filter(Boolean) : [];
    return { state: "done", images, video: String(data.video?.url || "") };
  }
  if (status === "failed" || status === "nsfw" || status === "canceled" || status === "cancelled") {
    return { state: "failed", code: `HF_${status.toUpperCase()}` };
  }
  return { state: "pending" };
}
