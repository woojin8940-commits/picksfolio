import { getDatabase } from "@picks/netlify-database";
import type { Config, Context } from "@netlify/functions";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { checkRateLimit } from "./_shared/rate-limit.mts";
import { canUseOpsRoom, isOpsChannel, OPS_CHANNELS, type OpsChannel } from "./_shared/ops-room.mts";
import { encryptOpsSecret, maskLogin, OpsCryptoError, opsKeyConfigured } from "./_shared/ops-credentials.mts";

/**
 * 쇼핑몰 운영실(브랜드 대시보드 "운영" 메뉴) API.
 *
 *   GET    /api/business/ops/:username/channels           연결 상태(비밀 값은 돌려주지 않는다)
 *   POST   /api/business/ops/:username/channels           채널 연결 — 로그인 · API 키를 암호화해 저장
 *   DELETE /api/business/ops/:username/channels?channel=  연결 해제 — 저장한 비밀 값을 바로 지운다
 *   GET    /api/business/ops/:username/sales?days=7       기간 매출(채널별 · 상품별 합계)
 *   GET    /api/business/ops/:username/memory             브랜드 기억
 *   PUT    /api/business/ops/:username/memory             브랜드 기억 저장
 *
 * 매출은 이 함수가 아니라 수집 로봇(workers/ops-collector → /api/ops-worker)이 채운다.
 *
 * 규칙: 아이디 · 비밀번호 · API 키 · 암호문을 로그 · 응답에 넣지 않는다.
 */

const norm = (raw: unknown) => String(raw ?? "").trim().toLowerCase().replace(/^biz\//, "");
const clip = (raw: unknown, max: number) => String(raw ?? "").trim().slice(0, max);
const bad = (error: string, status = 400) => Response.json({ error }, { status });

export default async (req: Request, context: Context) => {
  const username = norm(context.params.username);
  const resource = String(context.params.resource || "");
  if (!username) return bad("Missing username");

  const auth = await requireAccountOwner(req, username);
  if (!auth.ok) return auth.response;
  if (!canUseOpsRoom(username)) return bad("아직 열리지 않은 기능이에요.", 403);

  const db = getDatabase();

  if (resource === "channels") {
    if (req.method === "GET") {
      const rows = (await db.sql`
        SELECT channel, method, login_hint, status, consent_at, last_collected_at, last_error_code, updated_at
        FROM ops_channel_connections
        WHERE business_username = ${username}
      `) as Record<string, unknown>[];
      const byChannel = new Map(rows.map((r) => [String(r.channel), r]));
      const channels = (Object.keys(OPS_CHANNELS) as OpsChannel[]).map((key) => {
        const def = OPS_CHANNELS[key];
        const row = byChannel.get(key);
        return {
          channel: key,
          label: def.label,
          method: def.method,
          ready: def.ready,
          connected: !!row && row.status !== "disconnected",
          status: row ? String(row.status) : "none",
          loginHint: row ? String(row.login_hint || "") : "",
          lastCollectedAt: row?.last_collected_at ?? null,
          lastErrorCode: row ? String(row.last_error_code || "") : "",
        };
      });
      return Response.json({ channels });
    }

    if (req.method === "POST") {
      const limited = await checkRateLimit({
        bucket: "ops-channel-connect",
        key: username,
        limit: 10,
        windowSeconds: 600,
        message: "잠시 후 다시 시도해 주세요.",
      });
      if (!limited.ok) return limited.response;
      if (!opsKeyConfigured()) return bad("연결 기능이 아직 준비되지 않았어요. 운영자에게 알려 주세요.", 503);

      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const channel = body.channel;
      if (!isOpsChannel(channel)) return bad("채널을 골라 주세요.");
      const def = OPS_CHANNELS[channel];
      if (!def.ready) return bad(`${def.label} 연결은 준비 중이에요.`);
      if (body.consent !== true) return bad("매출 조회에 동의해 주세요.");

      let secret: string;
      let hint = "";
      if (def.method === "login") {
        const login = clip(body.login, 200);
        const password = String(body.password ?? "").slice(0, 200);
        if (!login || !password) return bad("아이디와 비밀번호를 모두 입력해 주세요.");
        secret = JSON.stringify({ login, password });
        hint = maskLogin(login);
      } else {
        const apiKey = clip(body.apiKey, 500);
        if (!apiKey) return bad("API 키를 입력해 주세요.");
        secret = JSON.stringify({ apiKey });
        hint = "API 키";
      }

      let enc: string;
      try {
        enc = encryptOpsSecret(secret);
      } catch (e) {
        const code = e instanceof OpsCryptoError ? e.code : "ENCRYPT_FAILED";
        console.error(`[ops] encrypt failed code=${code}`);
        return bad("연결 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.", 500);
      }

      await db.sql`
        INSERT INTO ops_channel_connections
          (business_username, channel, method, login_hint, secret_enc, status, consent_at, last_error_code, updated_at)
        VALUES (${username}, ${channel}, ${def.method}, ${hint}, ${enc}, 'pending', NOW(), '', NOW())
        ON CONFLICT (business_username, channel) DO UPDATE SET
          method = EXCLUDED.method,
          login_hint = EXCLUDED.login_hint,
          secret_enc = EXCLUDED.secret_enc,
          status = 'pending',
          consent_at = NOW(),
          last_error_code = '',
          updated_at = NOW()
      `;
      return Response.json({ ok: true, channel, status: "pending" }, { status: 201 });
    }

    if (req.method === "DELETE") {
      const channel = new URL(req.url).searchParams.get("channel");
      if (!isOpsChannel(channel)) return bad("채널을 골라 주세요.");
      await db.sql`
        DELETE FROM ops_channel_connections
        WHERE business_username = ${username} AND channel = ${channel}
      `;
      return Response.json({ ok: true });
    }
    return bad("Method not allowed", 405);
  }

  if (resource === "sales") {
    if (req.method !== "GET") return bad("Method not allowed", 405);
    const daysRaw = Number(new URL(req.url).searchParams.get("days") || 7);
    const days = Number.isFinite(daysRaw) ? Math.min(90, Math.max(1, Math.round(daysRaw))) : 7;

    const byChannel = (await db.sql`
      SELECT channel,
             COALESCE(SUM(gross_amount), 0)::bigint AS gross,
             COALESCE(SUM(fee_amount), 0)::bigint AS fee,
             COALESCE(SUM(refund_amount), 0)::bigint AS refund,
             COALESCE(SUM(quantity), 0)::bigint AS quantity
      FROM ops_sales_daily
      WHERE business_username = ${username}
        AND sale_date >= (CURRENT_DATE - (${days}::int - 1))
      GROUP BY channel
    `) as Record<string, unknown>[];

    const byProduct = (await db.sql`
      SELECT product_name, channel, COALESCE(SUM(quantity), 0)::bigint AS quantity,
             COALESCE(SUM(gross_amount), 0)::bigint AS gross
      FROM ops_sales_daily
      WHERE business_username = ${username}
        AND sale_date >= (CURRENT_DATE - (${days}::int - 1))
      GROUP BY product_name, channel
      ORDER BY gross DESC
      LIMIT 400
    `) as Record<string, unknown>[];

    const connections = (await db.sql`
      SELECT channel, status, last_collected_at
      FROM ops_channel_connections
      WHERE business_username = ${username}
    `) as Record<string, unknown>[];

    const num = (v: unknown) => Number(v ?? 0) || 0;
    const channels = byChannel.map((r) => {
      const gross = num(r.gross);
      const fee = num(r.fee);
      const refund = num(r.refund);
      return { channel: String(r.channel), gross, fee, refund, net: gross - fee - refund, quantity: num(r.quantity) };
    });

    const products = new Map<string, { name: string; total: number; gross: number; perChannel: Record<string, number> }>();
    for (const r of byProduct) {
      const name = String(r.product_name || "(이름 없음)");
      const p = products.get(name) || { name, total: 0, gross: 0, perChannel: {} };
      const q = num(r.quantity);
      p.total += q;
      p.gross += num(r.gross);
      p.perChannel[String(r.channel)] = (p.perChannel[String(r.channel)] || 0) + q;
      products.set(name, p);
    }

    return Response.json({
      days,
      channels,
      products: [...products.values()].sort((a, b) => b.total - a.total).slice(0, 50),
      connections: connections.map((c) => ({
        channel: String(c.channel),
        status: String(c.status),
        lastCollectedAt: c.last_collected_at ?? null,
      })),
    });
  }

  if (resource === "memory") {
    if (req.method === "GET") {
      const rows = (await db.sql`
        SELECT model_rules, tone, policy, banned_words, always_include, updated_at
        FROM ops_brand_memory WHERE business_username = ${username}
      `) as Record<string, unknown>[];
      const r = rows[0];
      return Response.json({
        memory: r
          ? {
              modelRules: String(r.model_rules || ""),
              tone: String(r.tone || ""),
              policy: String(r.policy || ""),
              bannedWords: String(r.banned_words || ""),
              alwaysInclude: String(r.always_include || ""),
              updatedAt: r.updated_at ?? null,
            }
          : null,
      });
    }
    if (req.method === "PUT") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const modelRules = clip(body.modelRules, 2000);
      const tone = clip(body.tone, 1000);
      const policy = clip(body.policy, 2000);
      const bannedWords = clip(body.bannedWords, 1000);
      const alwaysInclude = clip(body.alwaysInclude, 1000);
      await db.sql`
        INSERT INTO ops_brand_memory (business_username, model_rules, tone, policy, banned_words, always_include, updated_at)
        VALUES (${username}, ${modelRules}, ${tone}, ${policy}, ${bannedWords}, ${alwaysInclude}, NOW())
        ON CONFLICT (business_username) DO UPDATE SET
          model_rules = EXCLUDED.model_rules,
          tone = EXCLUDED.tone,
          policy = EXCLUDED.policy,
          banned_words = EXCLUDED.banned_words,
          always_include = EXCLUDED.always_include,
          updated_at = NOW()
      `;
      return Response.json({ ok: true });
    }
    return bad("Method not allowed", 405);
  }

  return bad("Not found", 404);
};

export const config: Config = {
  path: "/api/business/ops/:username/:resource",
};
