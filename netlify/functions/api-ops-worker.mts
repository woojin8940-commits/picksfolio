import { getDatabase } from "@picks/netlify-database";
import type { Config, Context } from "@netlify/functions";
import { timingSafeEqual } from "node:crypto";
import { isOpsChannel } from "./_shared/ops-room.mts";

/**
 * 쇼핑몰 운영실 — 매출 수집 로봇(workers/ops-collector) 전용 API.
 *
 *   GET  /api/ops-worker/jobs     수집할 연결 목록. 비밀 값은 암호문(secret_enc) 그대로 준다 —
 *                                 복호화는 로봇이 OPS_CHANNEL_KEY 로 한다.
 *   POST /api/ops-worker/report   수집 결과(일별 · 상품별 매출)와 연결 상태를 받는다.
 *
 * 인증: Authorization: Bearer <OPS_WORKER_TOKEN>. 서버 전용 환경변수다(VITE_ 금지).
 * 토큰이 없으면 이 API 는 닫혀 있다.
 *
 * 규칙: 받은 행에는 구매자 정보 칸이 없다. 아는 칸만 골라 저장하고 나머지는 버린다.
 */

const STATUSES = new Set(["active", "needs_reauth", "error"]);

function authorized(req: Request): boolean {
  const expected = String(process.env.OPS_WORKER_TOKEN || "").trim();
  if (!expected) return false;
  const header = req.headers.get("authorization") || "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const int = (v: unknown, max = 1e12) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(-max, Math.min(max, n)) : 0;
};
const clip = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export default async (req: Request, context: Context) => {
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDatabase();
  const action = String(context.params.action || "");

  if (action === "jobs" && req.method === "GET") {
    const rows = (await db.sql`
      SELECT id, business_username, channel, method, secret_enc
      FROM ops_channel_connections
      WHERE status IN ('pending', 'active', 'error')
        AND secret_enc <> ''
        AND method <> 'oauth'
        AND (last_collected_at IS NULL OR last_collected_at < NOW() - INTERVAL '20 hours')
      ORDER BY last_collected_at NULLS FIRST
      LIMIT 50
    `) as Record<string, unknown>[];
    return Response.json({
      jobs: rows.map((r) => ({
        id: Number(r.id),
        businessUsername: String(r.business_username),
        channel: String(r.channel),
        method: String(r.method),
        secretEnc: String(r.secret_enc),
      })),
    });
  }

  if (action === "report" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = int(body.connectionId);
    const status = String(body.status || "");
    if (!id || !STATUSES.has(status)) return Response.json({ error: "Bad report" }, { status: 400 });

    const found = (await db.sql`
      SELECT business_username, channel FROM ops_channel_connections WHERE id = ${id}
    `) as Record<string, unknown>[];
    const conn = found[0];
    if (!conn || !isOpsChannel(conn.channel)) return Response.json({ error: "Unknown connection" }, { status: 404 });
    const owner = String(conn.business_username);
    const channel = String(conn.channel);

    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 2000) : [];
    let saved = 0;
    for (const raw of rows) {
      const r = (raw || {}) as Record<string, unknown>;
      const saleDate = clip(r.saleDate, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) continue;
      const productName = clip(r.productName, 200);
      const productKey = clip(r.productKey, 200) || productName;
      if (!productKey) continue;
      await db.sql`
        INSERT INTO ops_sales_daily
          (business_username, channel, sale_date, product_key, product_name, quantity, gross_amount, fee_amount, refund_amount, collected_at)
        VALUES (${owner}, ${channel}, ${saleDate}::date, ${productKey}, ${productName},
                ${int(r.quantity, 1e7)}, ${int(r.grossAmount)}, ${int(r.feeAmount)}, ${int(r.refundAmount)}, NOW())
        ON CONFLICT (business_username, channel, sale_date, product_key) DO UPDATE SET
          product_name = EXCLUDED.product_name,
          quantity = EXCLUDED.quantity,
          gross_amount = EXCLUDED.gross_amount,
          fee_amount = EXCLUDED.fee_amount,
          refund_amount = EXCLUDED.refund_amount,
          collected_at = NOW()
      `;
      saved += 1;
    }

    const errorCode = clip(body.errorCode, 60).replace(/[^A-Z0-9_]/gi, "");
    if (status === "active") {
      await db.sql`
        UPDATE ops_channel_connections
        SET status = 'active', last_collected_at = NOW(), last_error_code = '', updated_at = NOW()
        WHERE id = ${id}
      `;
    } else {
      await db.sql`
        UPDATE ops_channel_connections
        SET status = ${status}, last_error_code = ${errorCode}, updated_at = NOW()
        WHERE id = ${id}
      `;
    }
    return Response.json({ ok: true, saved });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
};

export const config: Config = {
  path: "/api/ops-worker/:action",
};
