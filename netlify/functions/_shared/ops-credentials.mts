import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * 쇼핑몰 운영실 — 판매 채널 연결 정보(무신사 · 에이블리 로그인, 지그재그 API 키) 암호화.
 * AES-256-GCM.
 *
 * 키: 서버 전용 환경변수 OPS_CHANNEL_KEY (VITE_ 접두사 금지). 32바이트 키를 base64(44자)
 *   또는 hex(64자)로 넣는다. 정산 개인정보 키(AFFILIATE_PII_KEY)와 섞지 않으려고 따로 둔다.
 *   키가 없으면 저장 · 복호화 모두 실패한다(평문으로 물러나지 않는다).
 *
 * 복호화는 이 함수들이 아니라 수집 로봇(workers/ops-collector)이 같은 키로 한다. 웹
 * 함수는 암호화해서 저장만 하고, 되돌려 읽는 곳이 없다.
 *
 * 저장 형식: "v1:<iv base64>:<tag base64>:<ciphertext base64>"
 *
 * 규칙: 평문 · 암호문 · 키를 로그 · 오류 메시지 · 응답에 넣지 않는다.
 */

export class OpsCryptoError extends Error {
  code: string;
  constructor(code: "NO_KEY" | "BAD_FORMAT" | "DECRYPT_FAILED") {
    super(`ops crypto ${code}`);
    this.name = "OpsCryptoError";
    this.code = code;
  }
}

const INFO = "picksfolio:ops-channel-credentials:v1";

export function deriveOpsKey(raw: string): Buffer {
  const value = String(raw || "").trim();
  if (!value) throw new OpsCryptoError("NO_KEY");
  let ikm: Buffer;
  if (/^[0-9a-f]{64}$/i.test(value)) ikm = Buffer.from(value, "hex");
  else {
    const b = Buffer.from(value, "base64");
    ikm = b.length === 32 ? b : Buffer.from(value, "utf8");
  }
  return Buffer.from(hkdfSync("sha256", ikm, Buffer.alloc(0), INFO, 32));
}

let cached: { raw: string; key: Buffer } | null = null;
function key(): Buffer {
  const raw = String(process.env.OPS_CHANNEL_KEY || "").trim();
  if (!raw) throw new OpsCryptoError("NO_KEY");
  if (cached && cached.raw === raw) return cached.key;
  cached = { raw, key: deriveOpsKey(raw) };
  return cached.key;
}

export const opsKeyConfigured = () => !!String(process.env.OPS_CHANNEL_KEY || "").trim();

export function encryptOpsSecret(plain: string, k: Buffer = key()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function decryptOpsSecret(stored: string, k: Buffer): string {
  const parts = String(stored || "").split(":");
  if (parts.length !== 4 || parts[0] !== "v1") throw new OpsCryptoError("BAD_FORMAT");
  try {
    const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(parts[1], "base64"));
    decipher.setAuthTag(Buffer.from(parts[2], "base64"));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new OpsCryptoError("DECRYPT_FAILED");
  }
}

/** 화면에 보여 줄 가린 아이디. 앞 2글자만 남긴다. */
export function maskLogin(login: string): string {
  const s = String(login || "").trim();
  if (!s) return "";
  return `${s.slice(0, 2)}${"*".repeat(Math.max(3, Math.min(8, s.length - 2)))}`;
}

/** 서버 환경변수 키(OPS_CHANNEL_KEY)로 저장된 값을 푼다. */
export const decryptStoredOpsSecret = (stored: string) => decryptOpsSecret(stored, key());
