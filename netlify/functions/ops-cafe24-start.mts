import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { authorizeUrl, cafe24Ready, cleanMallId, opsConnectUrl, peekState, redirectTo, stateMatchesBrowser } from "./_shared/ops-cafe24.mts";

/**
 * 카페24 동의 화면으로 보내는 곳. 운영실 채널 연결 화면이 POST cafe24-connect 로 state 를 받고
 * 브라우저를 이 주소로 보낸다. state 가 그 몰의 미사용 · 미만료 값이고 같은 브라우저(쿠키)여야 한다.
 */
export default async (req: Request) => {
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const url = new URL(req.url);
  const mallId = cleanMallId(url.searchParams.get("mall_id"));
  const state = String(url.searchParams.get("state") || "");
  if (!mallId) return redirectTo(opsConnectUrl({ cafe24_error: "invalid_mall" }));
  if (!cafe24Ready()) return redirectTo(opsConnectUrl({ cafe24_error: "config" }));
  const db = getDatabase();
  if (!stateMatchesBrowser(req, state) || !(await peekState(db, state, mallId))) {
    return redirectTo(opsConnectUrl({ cafe24_error: "state_invalid" }));
  }
  return redirectTo(authorizeUrl(mallId, state, url.searchParams.get("cs") === "1"));
};

export const config: Config = { path: "/api/ops-cafe24/start" };
