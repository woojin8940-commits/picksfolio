import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import {
  cafe24Ready, clearStateCookie, cleanMallId, consumeState, exchangeCode, opsConnectUrl, redirectTo,
  saveConnection, stateMatchesBrowser,
} from "./_shared/ops-cafe24.mts";
import { enqueueJob } from "./_shared/ops-jobs.mts";

/**
 * 카페24 동의 후 돌아오는 곳(개발자센터 Redirect URI: https://picks-folio.com/api/cafe24/callback).
 *
 *   1) state 검증(없음 · 만료 · 이미 사용 · 다른 브라우저면 거부). 통과하면 그 자리에서 사용 처리.
 *   2) 인증코드는 1분 유효 · 1회용이라 곧바로 토큰으로 바꾼다.
 *   3) 토큰을 암호화해 저장하고, 운영실 채널 연결(cafe24)을 활성으로 만든다.
 *   4) 최근 30일 매출 수집을 대기열에 넣고 채널 연결 화면으로 돌아간다.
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
  if (url.searchParams.get("error")) return fail(url.searchParams.get("error") === "access_denied" ? "denied" : "token_failed");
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
  if (ex.tokens.scopes.includes("mall.read_community")) {
    await enqueueJob(db, bound.business, "cafe24_cs", {}).catch(() => undefined);
  }
  console.log(`[cafe24-callback] mall ${bound.mallId} connected to ops room`);
  return redirectTo(opsConnectUrl({ cafe24: "connected" }), { "Set-Cookie": clearStateCookie() });
};

export const config: Config = { path: ["/api/cafe24/callback", "/api/cafe24/callback/"] };
