import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import {
  CAFE24_CS_SCOPE, cafe24Ready, clearStateCookie, cleanMallId, consumeState, exchangeCode, issueState, opsConnectUrl,
  redirectTo, saveConnection, stateMatchesBrowser,
} from "./_shared/ops-cafe24.mts";
import { enqueueJob } from "./_shared/ops-jobs.mts";

/**
 * 카페24 동의 후 돌아오는 곳(개발자센터 Redirect URI: https://picks-folio.com/api/cafe24/callback).
 *
 *   1) state 검증(없음 · 만료 · 이미 사용 · 다른 브라우저면 거부). 통과하면 그 자리에서 사용 처리.
 *   2) 인증코드는 1분 유효 · 1회용이라 곧바로 토큰으로 바꾼다.
 *   3) 토큰을 암호화해 저장하고, 운영실 채널 연결(cafe24)을 활성으로 만든다.
 *   4) 최근 30일 매출 수집(게시판 권한을 받았으면 최근 14일 문의 수집까지)을 대기열에 넣고 돌아간다.
 *   게시판 권한까지 요청했다가 카페24 가 거절하면 매출 권한만으로 곧바로 다시 요청한다.
 *
 * 인증코드 · 토큰 · 응답 원문은 로그에 남기지 않는다.
 */
export default async (req: Request) => {
  const db = getDatabase();
  const url = new URL(req.url);
  const fail = (code: string) => redirectTo(opsConnectUrl({ cafe24_error: code }), { "Set-Cookie": clearStateCookie() });

  const state = String(url.searchParams.get("state") || "");
  const code = String(url.searchParams.get("code") || "");
  if (!state || !stateMatchesBrowser(req, state)) return fail("state_invalid");
  const bound = await consumeState(db, state);
  if (!bound) return fail("state_invalid");
  const echoed = url.searchParams.get("mall_id");
  if (echoed && cleanMallId(echoed) !== bound.mallId) return fail("mall_mismatch");
  const denied = String(url.searchParams.get("error") || "").replace(/[^a-z_]/gi, "").slice(0, 40);
  if (denied) {
    console.warn(`[cafe24-callback] authorize refused error=${denied} withCs=${bound.withCs} (mall ${bound.mallId})`);
    if (denied === "access_denied") return fail("denied");
    // 게시판 권한까지 같이 요청했다가 거절됐다면(앱에 그 권한이 꺼져 있는 경우), 매출 권한만으로 곧바로 다시 요청한다.
    if (bound.withCs) {
      const retry = await issueState(db, bound.business, bound.mallId, false);
      return redirectTo(
        `/api/ops-cafe24/start?mall_id=${encodeURIComponent(bound.mallId)}&state=${encodeURIComponent(retry.state)}`,
        { "Set-Cookie": retry.cookie },
      );
    }
    return fail("token_failed");
  }
  if (!code) return fail("token_failed");
  if (!cafe24Ready()) return fail("config");

  const ex = await exchangeCode(bound.mallId, code);
  if (!ex.ok) return fail(ex.code);

  let saved: "ok" | "mall_taken";
  try {
    saved = await saveConnection(db, bound.business, ex.tokens);
  } catch (e) {
    console.error("[cafe24-callback] save failed", e instanceof Error ? e.name : "");
    return fail("save_failed");
  }
  if (saved !== "ok") return fail("mall_taken");

  await db.sql`
    INSERT INTO ops_channel_connections
      (business_username, channel, method, login_hint, secret_enc, status, consent_at, last_error_code, updated_at)
    VALUES (${bound.business}, 'cafe24', 'oauth', ${bound.mallId}, '', 'pending', NOW(), '', NOW())
    ON CONFLICT (business_username, channel) DO UPDATE SET
      method = 'oauth', login_hint = EXCLUDED.login_hint, secret_enc = '', status = 'pending',
      consent_at = NOW(), last_error_code = '', updated_at = NOW()
  `;
  await enqueueJob(db, bound.business, "cafe24_collect", { days: 30 }).catch(() => undefined);
  if (ex.tokens.scopes.includes(CAFE24_CS_SCOPE)) {
    await enqueueJob(db, bound.business, "cafe24_cs", {}).catch(() => undefined);
  }
  console.log(`[cafe24-callback] mall ${bound.mallId} connected to ops room`);
  const csOn = ex.tokens.scopes.includes(CAFE24_CS_SCOPE);
  return redirectTo(opsConnectUrl(csOn ? { cafe24: "connected" } : { cafe24: "connected", cs: "off" }), { "Set-Cookie": clearStateCookie() });
};

export const config: Config = { path: ["/api/cafe24/callback", "/api/cafe24/callback/"] };
