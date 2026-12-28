/**
 * 쇼핑몰 운영실 — 카페24 자사몰 연결(OAuth 2.0)과 매출 수집.
 *
 *   한 번 연결로 매출(주문 · 상품 · 상점)과 CS(게시판 문의) 권한을 같이 받는다. 앱에 게시판 권한이 없어
 *   카페24 가 거절하면 콜백이 게시판 권한 없이 곧바로 다시 요청한다(대표는 동의를 한 번 더 누를 뿐).
 *
 *   채널 연결 화면 "카페24 연결하기" → 쇼핑몰 아이디 입력
 *   → POST /api/business/ops/:u/cafe24-connect (로그인 확인, 1회용 state 발급 + 같은 값 쿠키)
 *   → GET  /api/ops-cafe24/start?mall_id&state (쿠키 · state 확인) → 302 카페24 동의 화면
 *   → GET  /api/cafe24/callback?code&state (개발자센터 Redirect URI) → 즉시 토큰 교환
 *   → cafe24_connections 저장(토큰 암호화) + ops_channel_connections 'cafe24' 활성
 *   → 첫 매출 수집(최근 30일)을 대기열에 넣고 채널 연결 화면으로 돌아간다.
 *
 * 토큰 표(cafe24_connections) · state 표(cafe24_oauth_states)는 예전 카페24 연동이 만든 것을
 * 그대로 쓴다. 토큰 암호화 키도 그때와 같다(AFFILIATE_PII_KEY 에서 파생, 키 자체는 바꾸지 않는다).
 *
 * 카페24 는 refresh token 을 쓰면 새로 주고 이전 것을 바로 폐기한다. 그래서 갱신은 이 파일의
 * refreshConnection 한 곳에서, 행 잠금(FOR UPDATE) 안에서만 한다.
 *
 * 로그 원칙: 토큰 · 인증코드 · 시크릿 · 카페24 응답 원문 · 주문자 정보는 남기지 않는다.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { getDatabase } from "@picks/netlify-database";

type Db = ReturnType<typeof getDatabase>;

/** 매출만 본다. 주문(read_order) · 상품(read_product) · 상점 정보(read_store). */
export const CAFE24_SCOPES = ["mall.read_order", "mall.read_product", "mall.read_store"];
/** CS: 게시판(상품 Q&A · 1:1 문의) 읽기 + 답변 등록(쓰기). 개발자센터 앱에 게시판 읽기+쓰기 권한이 켜져 있어야 한다. */
export const CAFE24_CS_SCOPE = "mall.read_community";
export const CAFE24_CS_WRITE_SCOPE = "mall.write_community";
const API_VERSION = () => String(process.env.CAFE24_API_VERSION || "2026-09-01").trim();
export const OPS_CONNECT_PATH = "/business-admin?tab=ops-connect";

const STATE_TTL_MS = 10 * 60 * 1000;
const STATE_COOKIE = "pf_ops_cafe24_state";
const ACCESS_TTL_MS = 2 * 60 * 60 * 1000;
const REFRESH_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const REFRESH_AHEAD_MS = 5 * 60 * 1000;

const norm = (raw: unknown) => String(raw || "").trim().toLowerCase().replace(/^biz\//, "");

// ── 설정 · 형식 ─────────────────────────────────────────────

export function cafe24Config() {
  return {
    clientId: String(process.env.CAFE24_CLIENT_ID || "").trim(),
    clientSecret: String(process.env.CAFE24_CLIENT_SECRET || "").trim(),
    // 개발자센터에 등록한 값과 글자 하나까지 같아야 한다.
    redirectUri: String(process.env.CAFE24_REDIRECT_URI || "").trim(),
  };
}
export const cafe24Ready = () => {
  const c = cafe24Config();
  return Boolean(c.clientId && c.clientSecret && c.redirectUri && tokenKey());
};

/** 쇼핑몰 아이디(영문 소문자 · 숫자). API 호스트 이름에 그대로 들어가므로 엄격히 본다. */
export function cleanMallId(raw: unknown): string {
  const v = String(raw || "").trim().toLowerCase();
  return /^[a-z0-9]{2,32}$/.test(v) ? v : "";
}

export const opsConnectUrl = (params: Record<string, string> = {}) => {
  const q = new URLSearchParams(params).toString();
  return q ? `${OPS_CONNECT_PATH}&${q}` : OPS_CONNECT_PATH;
};

export const redirectTo = (location: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store", ...headers } });

// ── 토큰 암호화(예전 카페24 연동과 같은 방식 · 같은 키) ─────────────────

function tokenKey(): Buffer | null {
  const raw = process.env.AFFILIATE_PII_KEY || "";
  if (!raw) return null;
  return createHash("sha256").update(`picksfolio-cafe24-token-v1:${raw}`).digest();
}

function encryptToken(plain: string, mallId: string): string {
  const key = tokenKey();
  if (!key) throw new Error("cafe24 token key missing");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`cafe24:${mallId}`));
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["t1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

function decryptToken(stored: unknown, mallId: string): string {
  const key = tokenKey();
  const [v, iv, tag, enc] = String(stored || "").split(".");
  if (!key || v !== "t1" || !iv || !tag || !enc) return "";
  try {
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    d.setAAD(Buffer.from(`cafe24:${mallId}`));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
  } catch {
    return "";
  }
}

// ── state ───────────────────────────────────────────────────

const sha = (v: string) => createHash("sha256").update(v).digest();
const safeEqual = (a: string, b: string) => timingSafeEqual(sha(a), sha(b)) && a.length === b.length;

function readCookie(req: Request, name: string): string {
  for (const part of String(req.headers.get("cookie") || "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return "";
}

/** 브랜드 · 몰에 묶인 1회용 state(10분). 같은 값을 HttpOnly 쿠키로도 심는다 — 시작한 브라우저만 통과. */
export async function issueState(db: Db, business: string, mallId: string, withCs = true) {
  const state = randomBytes(32).toString("base64url");
  await db.sql`
    INSERT INTO cafe24_oauth_states (state, business_username, mall_id, expires_at, with_cs)
    VALUES (${state}, ${business}, ${mallId}, ${new Date(Date.now() + STATE_TTL_MS).toISOString()}, ${withCs})
  `;
  return { state, cookie: `${STATE_COOKIE}=${state}; Path=/api/; Max-Age=${STATE_TTL_MS / 1000}; HttpOnly; Secure; SameSite=Lax` };
}
export const clearStateCookie = () => `${STATE_COOKIE}=; Path=/api/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
export const stateMatchesBrowser = (req: Request, state: string) => {
  const c = readCookie(req, STATE_COOKIE);
  return !!c && !!state && safeEqual(c, state);
};

/** 미사용 · 미만료 state 면 게시판 권한을 같이 요청하는지 돌려준다. 아니면 null. */
export async function peekState(db: Db, state: string, mallId: string): Promise<{ withCs: boolean } | null> {
  if (!state || state.length > 128) return null;
  const r = (await db.sql`
    SELECT with_cs FROM cafe24_oauth_states
    WHERE state = ${state} AND mall_id = ${mallId} AND used_at IS NULL AND expires_at > NOW()
  `) as Record<string, unknown>[];
  return r[0] ? { withCs: r[0].with_cs === true } : null;
}

export async function consumeState(db: Db, state: string): Promise<{ business: string; mallId: string; withCs: boolean } | null> {
  if (!state || state.length > 128) return null;
  const r = (await db.sql`
    UPDATE cafe24_oauth_states SET used_at = NOW()
    WHERE state = ${state} AND used_at IS NULL AND expires_at > NOW()
    RETURNING business_username, mall_id, with_cs
  `) as Record<string, unknown>[];
  return r[0] ? { business: norm(r[0].business_username), mallId: String(r[0].mall_id), withCs: r[0].with_cs === true } : null;
}

export function authorizeUrl(mallId: string, state: string, withCs = false): string {
  const { clientId, redirectUri } = cafe24Config();
  const scopes = withCs ? [...CAFE24_SCOPES, CAFE24_CS_SCOPE, CAFE24_CS_WRITE_SCOPE] : CAFE24_SCOPES;
  const q = [
    ["response_type", "code"],
    ["client_id", clientId],
    ["state", state],
    ["redirect_uri", redirectUri],
    ["scope", scopes.join(" ")],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return `https://${mallId}.cafe24api.com/api/v2/oauth/authorize?${q}`;
}

// ── 앱 실행(카페24 관리자 → /cafe24/app) ───────────────────────

const LAUNCH_TTL_MS = 10 * 60 * 1000;
const LAUNCH_MAX_AGE_SEC = 2 * 60 * 60;
const LAUNCH_MAX_FUTURE_SEC = 60;
const decodeComponent = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
const decodeForm = (v: string) => decodeComponent(v.replace(/\+/g, "%20"));

/**
 * 카페24 개발자센터 '앱 실행 권한' 문서의 무결성 검증.
 *   hmac 을 뺀 파라미터를 이름순으로 정렬한 query string 을 클라이언트 시크릿으로 HMAC-SHA256 → Base64 해
 *   받은 hmac 과 상수 시간 비교. timestamp 가 2시간 지났거나 60초 넘게 미래면 거부.
 *   받은 인코딩 그대로 정렬한 문자열과, 표준 인코딩으로 다시 만든 문자열을 함께 대조한다.
 */
export function verifyAppLaunch(rawSearch: string, nowMs = Date.now()): { ok: true; mallId: string } | { ok: false; reason: string } {
  const { clientSecret } = cafe24Config();
  if (!clientSecret) return { ok: false, reason: "config" };
  let hmacRaw: string | null = null;
  const rest: { name: string; raw: string; value: string }[] = [];
  for (const p of rawSearch.replace(/^\?/, "").split("&").filter(Boolean)) {
    const eq = p.indexOf("=");
    const name = decodeComponent(eq < 0 ? p : p.slice(0, eq));
    const rawValue = eq < 0 ? "" : p.slice(eq + 1);
    if (name === "hmac") {
      if (hmacRaw !== null) return { ok: false, reason: "duplicate_hmac" };
      hmacRaw = rawValue;
      continue;
    }
    if (rest.some((r) => r.name === name)) return { ok: false, reason: "duplicate_param" };
    rest.push({ name, raw: p, value: decodeForm(rawValue) });
  }
  if (!hmacRaw) return { ok: false, reason: "missing_hmac" };
  const get = (n: string) => rest.find((r) => r.name === n)?.value || "";
  const mallId = cleanMallId(get("mall_id"));
  const timestamp = get("timestamp");
  if (!mallId) return { ok: false, reason: "invalid_mall" };
  if (!/^\d{9,11}$/.test(timestamp)) return { ok: false, reason: "invalid_timestamp" };
  const provided = decodeComponent(hmacRaw).replace(/ /g, "+");
  const sorted = [...rest].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const candidates = new Set<string>([
    sorted.map((r) => r.raw).join("&"),
    sorted.map((r) => `${encodeURIComponent(r.name)}=${encodeURIComponent(r.value)}`).join("&"),
    new URLSearchParams(sorted.map((r) => [r.name, r.value] as [string, string])).toString(),
  ]);
  let matched = false;
  for (const plain of candidates) {
    if (safeEqual(createHmac("sha256", clientSecret).update(plain, "utf8").digest("base64"), provided)) matched = true;
  }
  if (!matched) return { ok: false, reason: "bad_hmac" };
  const age = Math.floor(nowMs / 1000) - Number(timestamp);
  if (age < -LAUNCH_MAX_FUTURE_SEC) return { ok: false, reason: "future_timestamp" };
  if (age >= LAUNCH_MAX_AGE_SEC) return { ok: false, reason: "stale_timestamp" };
  return { ok: true, mallId };
}

const launchKey = () => {
  const { clientSecret } = cafe24Config();
  return clientSecret ? createHmac("sha256", clientSecret).update("picksfolio-ops-cafe24-app-launch-v1").digest() : null;
};

/** 검증된 몰 아이디를 화면으로 넘기는 10분짜리 서명 값. 화면이 로그인 뒤 다시 보내면 그 몰로 연결을 시작한다. */
export function signLaunch(mallId: string): string {
  const key = launchKey();
  if (!key) return "";
  const body = Buffer.from(JSON.stringify({ m: mallId, e: Date.now() + LAUNCH_TTL_MS })).toString("base64url");
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}

export function verifyLaunch(token: string): string {
  const key = launchKey();
  const [body, mac] = String(token || "").split(".");
  if (!key || !body || !mac) return "";
  if (!safeEqual(mac, createHmac("sha256", key).update(body).digest("base64url"))) return "";
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return Number(payload?.e) > Date.now() ? cleanMallId(payload?.m) : "";
  } catch {
    return "";
  }
}

// ── 토큰 엔드포인트 ─────────────────────────────────────────

type OAuthResponse = { status: number; json: any; error: string };

async function postOAuth(mallId: string, endpoint: "token" | "revoke", form: Record<string, string>): Promise<OAuthResponse> {
  const { clientId, clientSecret } = cafe24Config();
  if (!clientId || !clientSecret || !cleanMallId(mallId)) return { status: 0, json: null, error: "config" };
  try {
    const res = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/${endpoint}`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json, error: res.ok ? "" : String(json?.error || "") };
  } catch {
    return { status: 0, json: null, error: "network" };
  }
}

const isGrantFailure = (r: OAuthResponse) =>
  r.error === "invalid_grant" || ((r.status === 400 || r.status === 401) && /grant|token/i.test(r.error));

/** 카페24 시각('2021-03-01T14:00:00.000', 시간대 없음 = 한국 시간). */
function kstTime(raw: unknown): Date | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const t = Date.parse(/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(s) ? s : `${s.replace(" ", "T")}+09:00`);
  return Number.isFinite(t) ? new Date(t) : null;
}

const scopeList = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.map((s) => String(s).trim()).filter(Boolean)
  : typeof raw === "string" ? raw.split(/[\s,]+/).filter(Boolean) : [];

type TokenSet = {
  accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date;
  mallId: string; clientId: string; userId: string; shopNo: string; scopes: string[]; issuedAt: Date | null;
};

function parseTokens(json: any): TokenSet | null {
  const accessToken = String(json?.access_token || "");
  const refreshToken = String(json?.refresh_token || "");
  if (!accessToken || !refreshToken) return null;
  const now = Date.now();
  return {
    accessToken,
    refreshToken,
    accessExpiresAt: kstTime(json?.expires_at) || new Date(now + ACCESS_TTL_MS),
    refreshExpiresAt: kstTime(json?.refresh_token_expires_at) || new Date(now + REFRESH_TTL_MS),
    mallId: String(json?.mall_id || "").trim().toLowerCase(),
    clientId: String(json?.client_id || ""),
    userId: String(json?.user_id || ""),
    shopNo: String(json?.shop_no ?? "1") || "1",
    scopes: scopeList(json?.scopes ?? json?.scope),
    issuedAt: kstTime(json?.issued_at),
  };
}

async function revokeToken(mallId: string, token: string, hint: "access_token" | "refresh_token" = "access_token") {
  if (!token || !cleanMallId(mallId)) return false;
  const r = await postOAuth(mallId, "revoke", { token, token_hint: hint });
  return r.status === 200;
}

/** 인증코드(1분 유효 · 1회용) → 토큰. 응답의 몰이 state 의 몰과 다르면 받지 않는다. */
export async function exchangeCode(mallId: string, code: string): Promise<{ ok: true; tokens: TokenSet } | { ok: false; code: string }> {
  const { redirectUri, clientId } = cafe24Config();
  const r = await postOAuth(mallId, "token", { grant_type: "authorization_code", code, redirect_uri: redirectUri });
  if (r.status !== 200) {
    console.warn(`[ops-cafe24] token exchange → ${r.status || "network"} (mall ${mallId})`);
    return { ok: false, code: isGrantFailure(r) ? "invalid_grant" : "token_failed" };
  }
  const t = parseTokens(r.json);
  if (!t) return { ok: false, code: "token_failed" };
  if (t.mallId !== mallId || (t.clientId && clientId && t.clientId !== clientId)) {
    await revokeToken(t.mallId || mallId, t.accessToken);
    return { ok: false, code: "mall_mismatch" };
  }
  return { ok: true, tokens: t };
}

// ── 연결 저장 · 읽기 ─────────────────────────────────────────

export type Cafe24Conn = {
  mallId: string; business: string; accessToken: string; expiresAt: number | null;
  refreshExpiresAt: number | null; scopes: string[]; active: boolean; shopNo: string;
};

const ms = (raw: unknown) => { const t = raw ? Date.parse(String(raw)) : NaN; return Number.isFinite(t) ? t : null; };

function connFromRow(row: Record<string, any> | null | undefined): Cafe24Conn | null {
  if (!row?.mall_id) return null;
  const mallId = String(row.mall_id).toLowerCase();
  return {
    mallId,
    business: norm(row.business_username),
    accessToken: decryptToken(row.access_token, mallId),
    expiresAt: ms(row.access_token_expires_at),
    refreshExpiresAt: ms(row.refresh_token_expires_at),
    scopes: scopeList(row.scopes),
    active: String(row.status || "active") === "active",
    shopNo: String(row.shop_no || "1"),
  };
}

export async function connectionForBusiness(db: Db, business: string): Promise<Cafe24Conn | null> {
  const r = (await db.sql`
    SELECT to_jsonb(c) AS row FROM cafe24_connections c
    WHERE business_username = ${norm(business)} AND status = 'active'
    ORDER BY updated_at DESC LIMIT 1
  `) as Record<string, any>[];
  return connFromRow(r[0]?.row);
}

/** 다른 브랜드가 쓰고 있는(active) 몰이면 덮어쓰지 않는다. */
export async function mallTakenByOther(db: Db, business: string, mallId: string): Promise<boolean> {
  const r = (await db.sql`
    SELECT business_username FROM cafe24_connections WHERE mall_id = ${mallId} AND status = 'active'
  `) as Record<string, unknown>[];
  return !!r[0] && norm(r[0].business_username) !== norm(business);
}

export async function saveConnection(db: Db, business: string, t: TokenSet): Promise<"ok" | "mall_taken"> {
  const client = await (db as any).pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '20s'");
    const existing = (await client.query(
      "SELECT business_username, status FROM cafe24_connections WHERE mall_id = $1 FOR UPDATE", [t.mallId],
    )).rows[0];
    if (existing && norm(existing.business_username) !== business && existing.status === "active") {
      await client.query("ROLLBACK");
      return "mall_taken";
    }
    await client.query(
      `INSERT INTO cafe24_connections
         (business_username, mall_id, user_id, shop_no, access_token, refresh_token,
          access_token_expires_at, refresh_token_expires_at, scopes, issued_at, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, NOW()), 'active', NOW())
       ON CONFLICT (mall_id) DO UPDATE SET
         business_username = EXCLUDED.business_username, user_id = EXCLUDED.user_id, shop_no = EXCLUDED.shop_no,
         access_token = EXCLUDED.access_token, refresh_token = EXCLUDED.refresh_token,
         access_token_expires_at = EXCLUDED.access_token_expires_at,
         refresh_token_expires_at = EXCLUDED.refresh_token_expires_at,
         scopes = EXCLUDED.scopes, issued_at = EXCLUDED.issued_at, status = 'active', updated_at = NOW()`,
      [
        business, t.mallId, t.userId, t.shopNo,
        encryptToken(t.accessToken, t.mallId), encryptToken(t.refreshToken, t.mallId),
        t.accessExpiresAt.toISOString(), t.refreshExpiresAt.toISOString(), t.scopes,
        t.issuedAt ? t.issuedAt.toISOString() : null,
      ],
    );
    await client.query("COMMIT");
    return "ok";
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** 연결 해제: 토큰 폐기(짝인 refresh token 도 폐기된다) → status='revoked', 토큰 값 삭제. */
export async function disconnectCafe24(db: Db, business: string): Promise<void> {
  const client = await (db as any).pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '20s'");
    const rows = (await client.query(
      `SELECT mall_id, access_token, refresh_token, access_token_expires_at FROM cafe24_connections
       WHERE business_username = $1 AND status <> 'revoked' FOR UPDATE`, [norm(business)],
    )).rows as Record<string, any>[];
    for (const row of rows) {
      const mall = String(row.mall_id);
      const access = decryptToken(row.access_token, mall);
      const alive = access && row.access_token_expires_at && new Date(row.access_token_expires_at).getTime() > Date.now();
      if (alive) await revokeToken(mall, access, "access_token");
      else await revokeToken(mall, decryptToken(row.refresh_token, mall), "refresh_token");
      await client.query(
        "UPDATE cafe24_connections SET status = 'revoked', access_token = '', refresh_token = '', updated_at = NOW() WHERE mall_id = $1",
        [mall],
      );
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// ── 토큰 갱신(이 함수 한 곳에서만) ────────────────────────────

export async function refreshConnection(
  db: Db, mallId: string, needs: (c: Cafe24Conn) => boolean,
): Promise<{ ok: true; conn: Cafe24Conn } | { ok: false; reason: "reconnect" | "unavailable" | "not_connected" }> {
  const client = await (db as any).pool.connect();
  let done = false;
  const end = async (sql: "COMMIT" | "ROLLBACK") => { done = true; await client.query(sql).catch(() => {}); };
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '20s'");
    const row = (await client.query(
      "SELECT to_jsonb(c) AS row, c.refresh_token FROM cafe24_connections c WHERE c.mall_id = $1 FOR UPDATE", [mallId],
    )).rows[0];
    const cur = connFromRow(row?.row);
    if (!cur) { await end("ROLLBACK"); return { ok: false, reason: "not_connected" }; }
    if (!cur.active) { await end("ROLLBACK"); return { ok: false, reason: "reconnect" }; }
    if (!needs(cur)) { await end("COMMIT"); return { ok: true, conn: cur }; }
    if (!tokenKey()) { await end("ROLLBACK"); return { ok: false, reason: "unavailable" }; }

    const expire = async (why: string) => {
      await client.query("UPDATE cafe24_connections SET status = 'expired', updated_at = NOW() WHERE mall_id = $1", [mallId]);
      await end("COMMIT");
      console.warn(`[ops-cafe24] refresh failed (${why}) — mall ${mallId} needs reconnect`);
      return { ok: false as const, reason: "reconnect" as const };
    };
    const refresh = decryptToken(row.refresh_token, mallId);
    if (!refresh) return await expire("no_refresh_token");
    if (cur.refreshExpiresAt && cur.refreshExpiresAt <= Date.now()) return await expire("refresh_expired");

    const r = await postOAuth(mallId, "token", { grant_type: "refresh_token", refresh_token: refresh });
    const t = r.status === 200 ? parseTokens(r.json) : null;
    if (!t || (t.mallId && t.mallId !== mallId)) {
      if (r.status !== 200 && isGrantFailure(r)) return await expire(`status_${r.status}`);
      await end("ROLLBACK");
      return { ok: false, reason: "unavailable" };
    }
    const upd = (await client.query(
      `UPDATE cafe24_connections SET access_token = $2, refresh_token = $3,
         access_token_expires_at = $4, refresh_token_expires_at = $5, scopes = $6,
         issued_at = COALESCE($7, NOW()), status = 'active', updated_at = NOW()
       WHERE mall_id = $1 RETURNING to_jsonb(cafe24_connections) AS row`,
      [
        mallId, encryptToken(t.accessToken, mallId), encryptToken(t.refreshToken, mallId),
        t.accessExpiresAt.toISOString(), t.refreshExpiresAt.toISOString(),
        t.scopes.length ? t.scopes : cur.scopes, t.issuedAt ? t.issuedAt.toISOString() : null,
      ],
    )).rows[0];
    await end("COMMIT");
    const conn = connFromRow(upd?.row);
    return conn ? { ok: true, conn } : { ok: false, reason: "unavailable" };
  } catch (e) {
    if (!done) await client.query("ROLLBACK").catch(() => {});
    console.warn(`[ops-cafe24] refresh error (mall ${mallId}):`, e instanceof Error ? e.name : "error");
    return { ok: false, reason: "unavailable" };
  } finally {
    client.release();
  }
}

export class Cafe24ApiError extends Error {
  constructor(public status: number, public reconnect = false) { super(`cafe24 ${status}`); }
}

async function request(db: Db, conn: Cafe24Conn, path: string, init?: { method: "POST" | "PUT"; body: unknown }): Promise<any> {
  const dueSoon = (c: Cafe24Conn) => !c.accessToken || !c.expiresAt || c.expiresAt - Date.now() <= REFRESH_AHEAD_MS;
  if (dueSoon(conn)) {
    const out = await refreshConnection(db, conn.mallId, dueSoon);
    if (!out.ok) throw new Cafe24ApiError(401, out.reason === "reconnect");
    Object.assign(conn, out.conn);
  }
  let retried401 = false;
  for (let attempt = 0; attempt < 4; ) {
    const token = conn.accessToken;
    const res = await fetch(`https://${conn.mallId}.cafe24api.com/api/v2/admin${path}`, {
      method: init?.method || "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Cafe24-Api-Version": API_VERSION() },
      body: init ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 && !retried401) {
      retried401 = true;
      const out = await refreshConnection(db, conn.mallId, (c) => c.accessToken === token);
      if (out.ok && out.conn.accessToken !== token) { Object.assign(conn, out.conn); continue; }
      throw new Cafe24ApiError(401, true);
    }
    // 쓰기는 같은 답변이 두 번 올라가지 않게 429 에서도 다시 보내지 않는다.
    if (res.status === 429 && attempt < 3 && !init) { await new Promise((r) => setTimeout(r, 800 * 2 ** attempt)); attempt++; continue; }
    if (!res.ok) {
      console.warn(`[ops-cafe24] ${init?.method || "GET"} ${path.split("?")[0]} → ${res.status} (mall ${conn.mallId})`);
      throw new Cafe24ApiError(res.status, res.status === 401 || res.status === 403);
    }
    return await res.json().catch(() => ({}));
  }
  throw new Cafe24ApiError(429);
}

// ── 매출 수집 ───────────────────────────────────────────────

const kstDate = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const won = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : 0; };

type Day = { quantity: number; gross: number; refund: number; name: string };

/**
 * 카페24 주문이 어느 판매 채널에서 왔는지. 마켓플러스를 쓰는 몰은 무신사 · 에이블리 · 지그재그 주문도
 * 카페24 주문 목록에 함께 들어온다(주문 경로 order_place_id · order_place_name · market_id 로 구분).
 * 자사몰(PC · 모바일 · 앱 · 네이버페이 결제)은 cafe24, 알아보지 못한 마켓은 etc 로 묶는다.
 */
export function orderChannel(o: any): "cafe24" | "musinsa" | "ably" | "zigzag" | "etc" {
  const text = `${o?.order_place_id || ""} ${o?.order_place_name || ""} ${o?.market_id || ""}`.toLowerCase();
  if (/musinsa|무신사/.test(text)) return "musinsa";
  if (/ably|에이블리/.test(text)) return "ably";
  if (/zigzag|지그재그|kakaostyle|카카오스타일/.test(text)) return "zigzag";
  const id = String(o?.order_place_id || "").trim();
  if (!id || ["cafe24", "mobile", "mobile_d", "NCHECKOUT"].includes(id)) return "cafe24";
  return "etc";
}

/**
 * 최근 days 일의 주문을 읽어 날짜(주문일, 한국 시간) × 채널 × 상품으로 묶어 ops_sales_daily 에 덮어쓴다.
 *   - 결제된 주문(paid=T)만 센다. 품목 실결제액(payment_amount, 없으면 판매가 × 수량)이 매출.
 *   - 취소 · 반품 품목(status_code C*, R*)은 환불액으로 따로 쌓는다.
 *   - 마켓플러스로 들어온 무신사 · 에이블리 · 지그재그 주문은 그 채널 매출로 나눈다. 그 채널을 직접 API 로
 *     연결해 수집 중이면, 같은 주문이 두 번 잡히지 않게 카페24 쪽에서는 건너뛴다.
 *   - 이 경로로 쓴 줄은 상품 키 앞에 'c24:' 를 붙여, 다시 수집할 때 이 경로가 쓴 줄만 지우고 다시 쓴다.
 *   - 자사몰은 채널 수수료가 없어 fee 는 0 이다(마켓 수수료는 카페24 주문에 없다).
 * 구매자 정보는 꺼내지 않는다. 어떤 주문 경로가 몇 건 들어왔는지(경로 이름 · 건수)만 연결 정보에 남긴다.
 */
export async function collectCafe24Sales(db: Db, business: string, days: number): Promise<{ orders: number; rows: number; places: Record<string, number> }> {
  const owner = norm(business);
  const conn = await connectionForBusiness(db, owner);
  if (!conn) throw new Cafe24ApiError(401, true);
  const end = new Date();
  const start = new Date(end.getTime() - (Math.max(1, days) - 1) * 86_400_000);
  const startDate = kstDate(start);
  const endDate = kstDate(end);

  const direct = new Set(((await db.sql`
    SELECT channel FROM ops_channel_connections
    WHERE business_username = ${owner} AND channel IN ('musinsa', 'ably', 'zigzag')
      AND method <> 'oauth' AND status = 'active' AND last_collected_at IS NOT NULL
  `) as Record<string, unknown>[]).map((r) => String(r.channel)));

  const agg = new Map<string, Day>();
  const places: Record<string, number> = {};
  let orders = 0;
  const LIMIT = 100;
  for (let offset = 0; offset <= 15_000; offset += LIMIT) {
    const q = new URLSearchParams({
      shop_no: conn.shopNo || "1",
      start_date: startDate,
      end_date: endDate,
      date_type: "order_date",
      embed: "items",
      limit: String(LIMIT),
      offset: String(offset),
    });
    const json = await request(db, conn, `/orders?${q.toString()}`);
    const list: any[] = Array.isArray(json?.orders) ? json.orders : [];
    for (const o of list) {
      if (!(o?.paid === "T" || o?.paid === true)) continue;
      const at = kstTime(o.order_date);
      if (!at) continue;
      const channel = orderChannel(o);
      const placeLabel = String(o?.order_place_name || o?.order_place_id || "자사몰").slice(0, 40);
      places[placeLabel] = (places[placeLabel] || 0) + 1;
      if (direct.has(channel)) continue;
      orders++;
      const date = kstDate(at);
      for (const it of Array.isArray(o.items) ? o.items : []) {
        const qty = Math.max(0, Math.trunc(Number(it?.quantity || 0)));
        const paid = it?.payment_amount != null ? won(it.payment_amount) : (won(it?.product_price) + won(it?.option_price)) * qty;
        const key = `c24:${String(it?.product_no || it?.product_code || it?.product_name || "unknown").slice(0, 96)}`;
        const name = String(it?.product_name || "").slice(0, 200);
        const status = String(it?.status_code || "");
        const k = `${date}|${channel}|${key}`;
        const d = agg.get(k) || { quantity: 0, gross: 0, refund: 0, name };
        d.quantity += qty;
        d.gross += Math.max(0, paid);
        if (/^[CR]/.test(status)) d.refund += Math.max(0, paid);
        if (!d.name) d.name = name;
        agg.set(k, d);
      }
    }
    if (list.length < LIMIT) break;
  }

  // 이 경로가 쓴 줄만 기간째로 지우고 다시 쓴다(취소 · 반품으로 바뀐 날도 맞춰진다).
  // 예전 버전이 접두사 없이 'cafe24' 로 쓴 줄도 함께 지운다.
  await db.sql`
    DELETE FROM ops_sales_daily
    WHERE business_username = ${owner} AND sale_date BETWEEN ${startDate} AND ${endDate}
      AND (product_key LIKE 'c24:%' OR channel = 'cafe24')
  `;
  for (const [k, d] of agg) {
    const [date, channel, key] = k.split("|");
    await db.sql`
      INSERT INTO ops_sales_daily (business_username, channel, sale_date, product_key, product_name, quantity, gross_amount, fee_amount, refund_amount)
      VALUES (${owner}, ${channel}, ${date}, ${key}, ${d.name}, ${d.quantity}, ${d.gross}, 0, ${d.refund})
      ON CONFLICT (business_username, channel, sale_date, product_key) DO UPDATE SET
        product_name = EXCLUDED.product_name, quantity = EXCLUDED.quantity,
        gross_amount = EXCLUDED.gross_amount, fee_amount = 0, refund_amount = EXCLUDED.refund_amount
    `;
  }
  await db.sql`
    UPDATE ops_channel_connections SET status = 'active', last_collected_at = NOW(), last_error_code = '',
      meta = ${JSON.stringify({ orderPlaces: places, days, at: new Date().toISOString() })}::jsonb, updated_at = NOW()
    WHERE business_username = ${owner} AND channel = 'cafe24'
  `;
  return { orders, rows: agg.size, places };
}

/** 수집 실패를 연결 상태에 남긴다. */
export async function markCafe24Error(db: Db, business: string, e: unknown) {
  const reconnect = e instanceof Cafe24ApiError && e.reconnect;
  const code = e instanceof Cafe24ApiError ? `CAFE24_${e.status}` : "CAFE24_FAILED";
  await db.sql`
    UPDATE ops_channel_connections SET status = ${reconnect ? "needs_reauth" : "error"}, last_error_code = ${code}, updated_at = NOW()
    WHERE business_username = ${norm(business)} AND channel = 'cafe24'
  `;
}

// ── 상품 ────────────────────────────────────────────────────

const httpsUrl = (raw: unknown) => {
  const v = String(raw || "").trim();
  if (!v) return "";
  const u = v.startsWith("//") ? `https:${v}` : v;
  return /^https:\/\//i.test(u) ? u : "";
};
const stripHtml = (html: unknown) =>
  String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

export type Cafe24ProductSummary = { productNo: string; name: string; price: number; image: string; display: boolean };

/** 자사몰 상품 목록(최근 등록 순). q 가 있으면 상품명으로 찾는다. */
export async function listCafe24Products(db: Db, business: string, q = "", offset = 0): Promise<{ products: Cafe24ProductSummary[]; mallId: string }> {
  const conn = await connectionForBusiness(db, business);
  if (!conn) throw new Cafe24ApiError(401, true);
  const params = new URLSearchParams({
    shop_no: conn.shopNo || "1",
    limit: "50",
    offset: String(Math.max(0, Math.min(5000, offset))),
    fields: "product_no,product_name,price,list_image,detail_image,display",
  });
  if (q.trim()) params.set("product_name", q.trim().slice(0, 50));
  const json = await request(db, conn, `/products?${params.toString()}`);
  const list: any[] = Array.isArray(json?.products) ? json.products : [];
  return {
    mallId: conn.mallId,
    products: list.map((p) => ({
      productNo: String(p.product_no || ""),
      name: String(p.product_name || "").slice(0, 200),
      price: won(p.price),
      image: httpsUrl(p.detail_image) || httpsUrl(p.list_image),
      display: p.display === "T",
    })).filter((p) => p.productNo),
  };
}

/** 상품 하나의 사진 · 설명. 상세 설명은 글자만 남긴다(사이즈 · 소재 답변에 쓴다). */
export async function fetchCafe24Product(db: Db, business: string, productNo: string) {
  const conn = await connectionForBusiness(db, business);
  if (!conn) throw new Cafe24ApiError(401, true);
  const no = String(productNo).replace(/\D/g, "").slice(0, 12);
  if (!no) throw new Cafe24ApiError(404);
  const json = await request(db, conn, `/products/${no}?shop_no=${encodeURIComponent(conn.shopNo || "1")}&embed=images`);
  const p = json?.product || {};
  const extra: string[] = (Array.isArray(p.additional_image) ? p.additional_image : [])
    .map((i: any) => httpsUrl(i?.big || i?.medium || i?.small || i)).filter(Boolean);
  const images = [...new Set([httpsUrl(p.detail_image), httpsUrl(p.list_image), ...extra].filter(Boolean))].slice(0, 8);
  return {
    mallId: conn.mallId,
    productNo: no,
    name: String(p.product_name || "").slice(0, 200),
    price: won(p.price),
    images,
    description: stripHtml(p.description).slice(0, 4000),
    summary: stripHtml(p.summary_description || p.simple_description).slice(0, 500),
  };
}

// ── CS(게시판 문의) ─────────────────────────────────────────

export const hasCsScope = (conn: Cafe24Conn | null) => !!conn && conn.scopes.includes(CAFE24_CS_SCOPE);
export const hasReplyScope = (conn: Cafe24Conn | null) => !!conn && conn.scopes.includes(CAFE24_CS_WRITE_SCOPE);

/**
 * 최근 days 일 동안 문의 게시판(이름에 Q&A · 문의 · 상담이 들어간 게시판)에 올라온 글을 모은다.
 * 작성자 이름 · 연락처는 꺼내지 않는다. 같은 글은 한 번만 들어간다.
 */
export async function collectCafe24Inquiries(db: Db, business: string, days = 7): Promise<number> {
  const conn = await connectionForBusiness(db, business);
  if (!conn || !hasCsScope(conn)) return 0;
  const boardsJson = await request(db, conn, `/boards?shop_no=${encodeURIComponent(conn.shopNo || "1")}`);
  const boards: any[] = (Array.isArray(boardsJson?.boards) ? boardsJson.boards : [])
    .filter((b: any) => /q\s*&\s*a|문의|상담/i.test(String(b?.board_name || "")));
  const end = new Date();
  const start = new Date(end.getTime() - Math.max(1, days) * 86_400_000);
  let added = 0;
  for (const b of boards.slice(0, 6)) {
    const boardNo = String(b.board_no || "").replace(/\D/g, "");
    if (!boardNo) continue;
    const q = new URLSearchParams({
      shop_no: conn.shopNo || "1", start_date: kstDate(start), end_date: kstDate(end), limit: "100",
    });
    let json: any;
    try { json = await request(db, conn, `/boards/${boardNo}/articles?${q.toString()}`); }
    catch (e) { if (e instanceof Cafe24ApiError && e.status === 404) continue; throw e; }
    const list: any[] = Array.isArray(json?.articles) ? json.articles : [];
    for (const a of list) {
      // 운영자가 쓴 답글 · 공지는 건너뛴다.
      if (a?.reply_depth > 0 || Number(a?.depth || 0) > 1 || a?.notice === "T") continue;
      const articleNo = String(a?.article_no || "");
      if (!articleNo) continue;
      const title = String(a?.title || "").slice(0, 200);
      const body = stripHtml(a?.content).slice(0, 2000);
      const at = kstTime(a?.created_date);
      const r = (await db.sql`
        INSERT INTO ops_cs_inquiries (business_username, channel, external_id, product_name, title, body, asked_at, secret)
        VALUES (${norm(business)}, 'cafe24', ${`${boardNo}:${articleNo}`}, ${String(a?.product_name || "").slice(0, 200)},
                ${title}, ${body}, ${at ? at.toISOString() : null}, ${a?.secret === "T"})
        ON CONFLICT (business_username, channel, external_id) DO NOTHING
        RETURNING id
      `) as unknown[];
      added += r.length;
    }
  }
  return added;
}

export type ReplyResult = { ok: true; articleNo: string } | { ok: false; code: "no_scope" | "reconnect" | "bad_ref" | "rejected" | "failed" };

const ipv4 = (v: unknown) => {
  const s = String(v || "").trim();
  return /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(s) ? s : "";
};

/**
 * 카페24 게시판 문의 글에 답글을 단다(POST /boards/{board_no}/articles, reply_article_no).
 * 원글이 비밀글이면 답글도 비밀글로. 고객에게 보이는 글이므로 대표가 버튼을 눌렀을 때만 부른다.
 * 응답 원문은 남기지 않는다.
 */
export async function postCafe24Reply(
  db: Db, business: string, externalId: string,
  r: { title: string; answer: string; secret: boolean; clientIp: string },
): Promise<ReplyResult> {
  const conn = await connectionForBusiness(db, business);
  if (!conn || !hasReplyScope(conn)) return { ok: false, code: "no_scope" };
  const m = /^(\d+):(\d+)$/.exec(externalId);
  if (!m) return { ok: false, code: "bad_ref" };
  const [, boardNo, articleNo] = m;
  const title = `RE: ${r.title || "문의하신 내용"}`.slice(0, 256);
  try {
    const json = await request(db, conn, `/boards/${boardNo}/articles`, {
      method: "POST",
      body: {
        shop_no: Number(conn.shopNo || "1") || 1,
        requests: [{
          writer: "운영자",
          title,
          content: r.answer.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>"),
          client_ip: ipv4(r.clientIp) || "127.0.0.1",
          reply_article_no: Number(articleNo),
          secret: r.secret ? "T" : "F",
        }],
      },
    });
    const made = Array.isArray(json?.articles) ? json.articles[0] : Array.isArray(json) ? json[0] : json?.article;
    return { ok: true, articleNo: String(made?.article_no || "") };
  } catch (e) {
    if (e instanceof Cafe24ApiError) {
      if (e.status === 401) return { ok: false, code: "reconnect" };
      if (e.status === 403) return { ok: false, code: "no_scope" };
      if (e.status === 400 || e.status === 404 || e.status === 422) return { ok: false, code: "rejected" };
    }
    return { ok: false, code: "failed" };
  }
}
