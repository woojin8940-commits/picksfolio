import { getDatabase } from "@picks/netlify-database";
import type { Config, Context } from "@netlify/functions";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { checkRateLimit } from "./_shared/rate-limit.mts";
import { canUseOpsRoom, isOpsChannel, OPS_CHANNELS, type OpsChannel } from "./_shared/ops-room.mts";
import { encryptOpsSecret, OpsCryptoError, opsKeyConfigured } from "./_shared/ops-credentials.mts";
import { claudeConfigured, higgsfieldConfigured } from "./_shared/ops-ai.mts";
import { enqueueJob, OUTFIT_SLOTS, splitPastedInquiries } from "./_shared/ops-jobs.mts";
import {
  Cafe24ApiError, cafe24Ready, cleanMallId, connectionForBusiness, disconnectCafe24, fetchCafe24Product, hasCsScope, hasReplyScope, postCafe24Reply,
  issueState, listCafe24Products, mallTakenByOther, verifyLaunch,
} from "./_shared/ops-cafe24.mts";
import { createHash } from "node:crypto";
import { MARKET_ADAPTERS, type MarketChannel } from "./_shared/ops-market-api.mts";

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
  const db = getDatabase();
  // 운영실은 테스트 계정, 그리고 카페24 앱으로 들어와 쇼핑몰을 연결한 브랜드에게 열린다.
  // 카페24 앱에서 처음 들어온 브랜드는 아직 연결 전이라, 채널 목록 보기 · 카페24 연결 시작(서명된 실행 정보 필요)만 먼저 허용한다.
  if (!canUseOpsRoom(username)) {
    const firstConnect = (resource === "channels" && req.method === "GET") || resource === "cafe24-connect";
    const linked = await connectionForBusiness(db, username).catch(() => null);
    if (!linked && !firstConnect) return bad("아직 열리지 않은 기능이에요.", 403);
    if (!linked && resource === "cafe24-connect") {
      const peek = (await req.clone().json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof peek.launch !== "string" || !peek.launch) return bad("카페24 관리자에서 픽스폴리오 앱을 실행해 연결해 주세요.", 403);
    }
  }

  if (resource === "channels") {
    if (req.method === "GET") {
      const rows = (await db.sql`
        SELECT channel, method, login_hint, status, consent_at, last_collected_at, last_error_code, meta, updated_at
        FROM ops_channel_connections
        WHERE business_username = ${username}
      `) as Record<string, unknown>[];
      const byChannel = new Map(rows.map((r) => [String(r.channel), r]));
      const c24 = byChannel.has("cafe24") ? await connectionForBusiness(db, username).catch(() => null) : null;
      const channels = (Object.keys(OPS_CHANNELS) as OpsChannel[]).map((key) => {
        const def = OPS_CHANNELS[key];
        const row = byChannel.get(key);
        return {
          channel: key,
          label: def.label,
          method: def.method,
          // 실제로 어떻게 연결했는지: 'browser'(사장님 컴퓨터의 연결기가 로그인된 판매자센터에서 읽음) · 'api_key' · 'oauth'
          via: row ? String(row.method || "") : "",
          ready: def.ready,
          connected: !!row && row.status !== "disconnected",
          status: row ? String(row.status) : "none",
          loginHint: row ? String(row.login_hint || "") : "",
          lastCollectedAt: row?.last_collected_at ?? null,
          lastErrorCode: row ? String(row.last_error_code || "") : "",
          secretKey: !!def.secretKey,
          csOn: key === "cafe24" ? hasCsScope(c24) : false,
          // 실제로 데이터를 가져오는지. 카페24는 지금 가져오고, 세 마켓은 API 문서를 받아 수집기를 채운 뒤부터.
          collecting: key === "cafe24" ? true : !!MARKET_ADAPTERS[key as MarketChannel]?.ready,
          orderPlaces: (row?.meta as { orderPlaces?: Record<string, number> } | undefined)?.orderPlaces || null,
        };
      });
      return Response.json({ channels });
    }

    if (req.method === "POST") {
      const limited = await checkRateLimit({
        bucket: "ops-channel-connect",
        key: username,
        limit: 20,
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
      if (def.method === "oauth") return bad("카페24는 쇼핑몰 아이디를 넣고 카페24 화면에서 연결해 주세요.");
      if (body.consent !== true) return bad("매출 조회에 동의해 주세요.");

      // 연결기 방식: 사장님이 자기 컴퓨터에서 판매자센터에 직접 로그인하고, 연결기가 그 화면에서 숫자만 읽는다.
      // 우리는 아이디 · 비밀번호 · 키를 받지 않는다. 수집은 연결기가 이 계정과 짝지어진 뒤부터 시작한다.
      if (body.method === "browser") {
        await db.sql`
          INSERT INTO ops_channel_connections
            (business_username, channel, method, login_hint, secret_enc, status, consent_at, last_error_code, updated_at)
          VALUES (${username}, ${channel}, 'browser', '내 컴퓨터에서 로그인', '', 'pending', NOW(), '', NOW())
          ON CONFLICT (business_username, channel) DO UPDATE SET
            method = 'browser',
            login_hint = EXCLUDED.login_hint,
            secret_enc = '',
            status = 'pending',
            consent_at = NOW(),
            last_error_code = '',
            updated_at = NOW()
        `;
        return Response.json({ ok: true, channel, status: "pending" }, { status: 201 });
      }

      const apiKey = clip(body.apiKey, 500);
      const secretKey = clip(body.secretKey, 500);
      if (!apiKey) return bad("API 키를 입력해 주세요.");
      if (def.secretKey && !secretKey) return bad("Secret Key 도 입력해 주세요.");
      const secret = JSON.stringify(def.secretKey ? { apiKey, secretKey } : { apiKey });
      const hint = "API 키 저장됨";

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
      if (channel === "cafe24") {
        try {
          await disconnectCafe24(db, username);
        } catch (e) {
          console.error("[ops] cafe24 disconnect failed", e instanceof Error ? e.name : "");
          return bad("카페24 연결을 해제하지 못했어요. 잠시 후 다시 시도해 주세요.", 500);
        }
      }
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
        SELECT model_rules, tone, policy, banned_words, always_include, model_image_url, updated_at
        FROM ops_brand_memory WHERE business_username = ${username}
      `) as Record<string, unknown>[];
      const r = rows[0];
      return Response.json({
        memory: r
          ? {
              modelImageUrl: String(r.model_image_url || ""),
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
      const modelImageUrl = clip(body.modelImageUrl, 1000);
      if (modelImageUrl && !/^https:\/\/[^\s]+$/i.test(modelImageUrl)) return bad("모델 사진 주소는 https:// 로 시작해야 해요.");
      await db.sql`
        INSERT INTO ops_brand_memory (business_username, model_rules, tone, policy, banned_words, always_include, model_image_url, updated_at)
        VALUES (${username}, ${modelRules}, ${tone}, ${policy}, ${bannedWords}, ${alwaysInclude}, ${modelImageUrl}, NOW())
        ON CONFLICT (business_username) DO UPDATE SET
          model_image_url = EXCLUDED.model_image_url,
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

  // ── 카페24 연결 시작 ────────────────────────────────────────
  if (resource === "cafe24-connect") {
    if (req.method !== "POST") return bad("Method not allowed", 405);
    const limited = await checkRateLimit({
      bucket: "ops-cafe24-connect", key: username, limit: 10, windowSeconds: 600, message: "잠시 후 다시 시도해 주세요.",
    });
    if (!limited.ok) return limited.response;
    if (!cafe24Ready()) return bad("카페24 연결 설정이 아직 준비되지 않았어요. 운영자에게 알려 주세요.", 503);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    // 카페24 관리자에서 앱을 실행해 들어온 경우(launch): 몰 아이디는 서명 값에서 꺼낸다(동의는 카페24 화면에서 받는다).
    const fromLaunch = typeof body.launch === "string" && body.launch.length > 0;
    const mallId = fromLaunch
      ? verifyLaunch(String(body.launch))
      : cleanMallId(String(body.mallId || "").replace(/\.cafe24\.com.*$/i, "").replace(/^https?:\/\//i, ""));
    if (!mallId) {
      return bad(fromLaunch ? "카페24에서 앱을 다시 실행해 주세요. (실행 정보가 만료됐어요)" : "쇼핑몰 아이디는 영문 소문자와 숫자로만 입력해 주세요. (예: mystore)");
    }
    if (!fromLaunch && body.consent !== true) return bad("매출 조회에 동의해 주세요.");
    if (await mallTakenByOther(db, username, mallId)) return bad("이미 다른 브랜드 계정에 연결된 쇼핑몰이에요.", 409);
    // 한 번 연결로 매출 + CS 권한을 같이 요청한다(게시판 권한이 거절되면 콜백이 매출 권한만으로 다시 요청).
    const issued = await issueState(db, username, mallId, true);
    const url = `/api/ops-cafe24/start?mall_id=${encodeURIComponent(mallId)}&state=${encodeURIComponent(issued.state)}`;
    return Response.json({ url }, { headers: { "Set-Cookie": issued.cookie, "Cache-Control": "no-store" } });
  }

  // ── AI 작업 ─────────────────────────────────────────────
  if (resource === "jobs") {
    if (req.method === "GET") {
      const id = Number(new URL(req.url).searchParams.get("id"));
      if (Number.isInteger(id) && id > 0) {
        const r = (await db.sql`
          SELECT id, kind, status, error_code, result, created_at, updated_at FROM ops_jobs
          WHERE id = ${id} AND business_username = ${username}
        `) as Record<string, unknown>[];
        if (!r[0]) return bad("Not found", 404);
        return Response.json({ job: jobOut(r[0]) });
      }
      const r = (await db.sql`
        SELECT id, kind, status, error_code, result, created_at, updated_at FROM ops_jobs
        WHERE business_username = ${username} AND status IN ('queued', 'running')
        ORDER BY created_at DESC LIMIT 20
      `) as Record<string, unknown>[];
      return Response.json({ jobs: r.map(jobOut) });
    }
    if (req.method === "POST") {
      const limited = await checkRateLimit({
        bucket: "ops-jobs",
        key: username,
        limit: 40,
        windowSeconds: 3600,
        message: "한 시간에 맡길 수 있는 작업을 다 썼어요. 잠시 후 다시 시도해 주세요.",
      });
      if (!limited.ok) return limited.response;
      if (!claudeConfigured()) return bad("AI 연결이 아직 준비되지 않았어요. 운영자에게 알려 주세요.", 503);
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const kind = String(body.kind || "");

      if (kind === "product") {
        const urls = (Array.isArray(body.urls) ? body.urls : [body.url])
          .map((u) => clip(u, 1000)).filter(Boolean).slice(0, 5);
        if (!urls.length) return bad("상품 링크를 넣어 주세요.");
        if (urls.some((u) => !/^https:\/\/[^\s]+$/i.test(u))) return bad("링크는 https:// 로 시작해야 해요.");
        const ids: number[] = [];
        for (const url of urls) ids.push(await enqueueJob(db, username, "product", { url }));
        return Response.json({ ok: true, jobIds: ids }, { status: 202 });
      }
      if (kind === "cs") {
        const channel = String(body.channel || "");
        if (!["musinsa", "ably", "zigzag", "cafe24"].includes(channel)) return bad("어느 채널 문의인지 골라 주세요.");
        const text = clip(body.text, 8000);
        if (text.length < 5) return bad("고객 문의를 붙여 넣어 주세요.");
        const ids: number[] = [];
        for (const part of splitPastedInquiries(text)) {
          const ext = `paste:${createHash("sha256").update(part).digest("hex").slice(0, 24)}`;
          const r = (await db.sql`
            INSERT INTO ops_cs_inquiries (business_username, channel, external_id, body, asked_at)
            VALUES (${username}, ${channel}, ${ext}, ${part}, NOW())
            ON CONFLICT (business_username, channel, external_id) DO UPDATE SET updated_at = NOW()
            RETURNING id
          `) as Record<string, unknown>[];
          if (r[0]) ids.push(Number(r[0].id));
        }
        const id = await enqueueJob(db, username, "cs", { ids });
        return Response.json({ ok: true, jobIds: [id], count: ids.length }, { status: 202 });
      }
      if (kind === "studio_model") {
        if (!higgsfieldConfigured()) return bad("이미지 생성 연결이 아직 준비되지 않았어요. 운영자에게 알려 주세요.", 503);
        const raw = (body.spec && typeof body.spec === "object" ? body.spec : {}) as Record<string, unknown>;
        const LABELS: [string, string][] = [
          ["gender", "성별"], ["age", "나이대"], ["height", "키"], ["body", "체형"], ["skin", "피부 톤"],
          ["hair", "헤어"], ["face", "얼굴 분위기"], ["mood", "전체 분위기"], ["shot", "촬영 구도"], ["background", "배경"], ["extra", "추가 설명"],
        ];
        const spec: Record<string, string> = {};
        for (const [k] of LABELS) { const v = clip(raw[k], k === "extra" ? 400 : 80); if (v) spec[k] = v; }
        if (!spec.gender) return bad("모델 성별을 골라 주세요.");
        const specText = LABELS.filter(([k]) => spec[k]).map(([k, label]) => `${label}: ${spec[k]}`).join("\n");
        const id = await enqueueJob(db, username, "studio_model", { spec, specText });
        return Response.json({ ok: true, jobIds: [id] }, { status: 202 });
      }
      if (kind === "studio_images") {
        if (!higgsfieldConfigured()) return bad("이미지 생성 연결이 아직 준비되지 않았어요. 운영자에게 알려 주세요.", 503);
        const mem = (await db.sql`
          SELECT model_image_url FROM ops_brand_memory WHERE business_username = ${username}
        `) as Record<string, unknown>[];
        if (!String(mem[0]?.model_image_url || "")) return bad("먼저 1번에서 모델을 만들어 정해 주세요.");
        const looks = Math.min(3, Math.max(1, Number(body.looks) || 3));
        const okUrl = (u: string) => /^https:\/\/[^\s]+$/i.test(u) || /^\/api\/images\/[A-Za-z0-9._\-/]+$/.test(u);
        const items = (Array.isArray(body.items) ? body.items : []).slice(0, 6).map((x) => {
          const o = (x || {}) as Record<string, unknown>;
          return { slot: String(o.slot || ""), url: clip(o.url, 1000), name: clip(o.name, 80) };
        });
        if (items.length) {
          if (items.some((x) => !OUTFIT_SLOTS.includes(x.slot))) return bad("코디 칸(상의 · 하의 등)을 골라 주세요.");
          if (items.some((x) => !okUrl(x.url))) return bad("코디 사진을 다시 올려 주세요.");
          const id = await enqueueJob(db, username, "studio_images", { items, looks, styling: clip(body.styling, 300) });
          return Response.json({ ok: true, jobIds: [id] }, { status: 202 });
        }
        const productId = Number(body.productId);
        if (!Number.isInteger(productId) || productId <= 0) return bad("입힐 옷을 하나 이상 넣어 주세요.");
        const owned = (await db.sql`
          SELECT id FROM ops_products WHERE id = ${productId} AND business_username = ${username}
        `) as Record<string, unknown>[];
        if (!owned[0]) return bad("상품을 찾지 못했어요.", 404);
        const id = await enqueueJob(db, username, "studio_images", { productId, looks, styling: clip(body.styling, 300) });
        return Response.json({ ok: true, jobIds: [id] }, { status: 202 });
      }
      return bad("맡길 일을 골라 주세요.");
    }
    return bad("Method not allowed", 405);
  }

  // ── 승인함 ──────────────────────────────────────────────
  if (resource === "tasks") {
    if (req.method === "GET") {
      const status = new URL(req.url).searchParams.get("status") === "done" ? "done" : "pending";
      const r = (status === "pending"
        ? await db.sql`
            SELECT id, kind, title, meta, ref_id, payload, status, created_at, decided_at FROM ops_tasks
            WHERE business_username = ${username} AND status = 'pending'
            ORDER BY created_at DESC LIMIT 50`
        : await db.sql`
            SELECT id, kind, title, meta, ref_id, payload, status, created_at, decided_at FROM ops_tasks
            WHERE business_username = ${username} AND status <> 'pending'
            ORDER BY decided_at DESC NULLS LAST LIMIT 30`) as Record<string, unknown>[];
      return Response.json({ tasks: r.map(taskOut) });
    }
    if (req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const id = Number(body.id);
      const decision = body.decision === "approve" ? "approved" : body.decision === "reject" ? "rejected" : "";
      if (!Number.isInteger(id) || id <= 0 || !decision) return bad("승인할 카드를 골라 주세요.");
      const r = (await db.sql`
        UPDATE ops_tasks SET status = ${decision}, decided_at = NOW()
        WHERE id = ${id} AND business_username = ${username} AND status = 'pending'
        RETURNING id, kind, ref_id, payload
      `) as Record<string, unknown>[];
      const task = r[0];
      if (!task) return bad("이미 처리된 카드예요.", 409);
      let nextJobId: number | null = null;
      if (decision === "approved") {
        const payload = (task.payload || {}) as Record<string, unknown>;
        if (task.kind === "product" && task.ref_id) {
          await db.sql`
            UPDATE ops_products SET status = 'approved', updated_at = NOW()
            WHERE id = ${Number(task.ref_id)} AND business_username = ${username}
          `;
        }
        if (task.kind === "studio_model") {
          // 고른 후보 한 장을 고정 모델로 정한다. 모델 정보 글은 '고정 모델' 규칙으로 함께 남긴다.
          const all = Array.isArray(payload.images) ? payload.images.map(String) : [];
          const want = Array.isArray(body.images) ? String(body.images[0] || "") : "";
          const chosen = all.includes(want) ? want : all[0] || "";
          if (!chosen.startsWith("https://")) {
            await db.sql`UPDATE ops_tasks SET status = 'pending', decided_at = NULL WHERE id = ${id} AND business_username = ${username}`;
            return bad("고를 사진이 없어요.", 409);
          }
          const rules = clip(payload.specText, 2000);
          await db.sql`
            INSERT INTO ops_brand_memory (business_username, model_image_url, model_rules, updated_at)
            VALUES (${username}, ${chosen}, ${rules}, NOW())
            ON CONFLICT (business_username) DO UPDATE SET
              model_image_url = EXCLUDED.model_image_url,
              model_rules = CASE WHEN EXCLUDED.model_rules <> '' THEN EXCLUDED.model_rules ELSE ops_brand_memory.model_rules END,
              updated_at = NOW()
          `;
        }
        if (task.kind === "studio_images" && higgsfieldConfigured()) {
          // 사진을 승인하면 그 사진으로 릴스를 만든다(사진 먼저, 확인 뒤 영상).
          const picked = Array.isArray(body.images) ? body.images.map(String) : [];
          const all = Array.isArray(payload.images) ? payload.images.map(String) : [];
          const images = (picked.length ? picked.filter((u) => all.includes(u)) : all).slice(0, 3);
          if (images.length) {
            nextJobId = await enqueueJob(db, username, "studio_video", {
              productId: Number(payload.productId) || null,
              images,
              caption: clip(payload.caption, 1200),
            });
          }
        }
      }
      return Response.json({ ok: true, nextJobId });
    }
    return bad("Method not allowed", 405);
  }

  // ── 콘텐츠에 쓸 상품(카페24에서 불러온 상품 · 직접 올린 샘플) ─────────
  if (resource === "products") {
    if (req.method === "GET") {
      const r = (await db.sql`
        SELECT id, source_url, name, data, status, created_at FROM ops_products
        WHERE business_username = ${username} ORDER BY updated_at DESC LIMIT 50
      `) as Record<string, unknown>[];
      return Response.json({
        products: r.map((p) => ({
          id: Number(p.id),
          sourceUrl: String(p.source_url || ""),
          name: String(p.name || ""),
          data: p.data || {},
          status: String(p.status),
          createdAt: p.created_at ?? null,
        })),
      });
    }
    if (req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      let source = "";
      let name = "";
      let data: Record<string, unknown> = {};
      if (body.source === "cafe24") {
        try {
          const p = await fetchCafe24Product(db, username, String(body.productNo || ""));
          if (!p.images.length) return bad("이 상품에는 사진이 없어요. 카페24에 상품 사진을 먼저 올려 주세요.");
          source = `cafe24:${p.mallId}:${p.productNo}`;
          name = p.name;
          data = { name: p.name, price: p.price, images: p.images, description: [p.summary, p.description].filter(Boolean).join("\n").slice(0, 4000), origin: "cafe24" };
        } catch (e) {
          return bad(e instanceof Cafe24ApiError && e.reconnect ? "카페24 연결을 다시 해 주세요." : "카페24 상품을 불러오지 못했어요.", 502);
        }
      } else if (body.source === "sample") {
        name = clip(body.name, 120);
        const images = (Array.isArray(body.images) ? body.images : []).map((u) => clip(u, 600))
          .filter((u) => /^\/api\/images\/[A-Za-z0-9._\-/]+$/.test(u) && !u.includes("..")).slice(0, 3);
        if (!name) return bad("상품 이름을 적어 주세요.");
        if (!images.length) return bad("샘플 사진을 1장 이상 올려 주세요.");
        source = `sample:${Date.now()}`;
        data = {
          name, images, origin: "sample",
          material: clip(body.material, 200), fit: clip(body.fit, 200),
          colors: clip(body.colors, 200).split(/[,·/]/).map((c) => c.trim()).filter(Boolean).slice(0, 12),
          sizeTable: clip(body.sizes, 600).split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 12)
            .map((l) => { const [size, ...rest] = l.split(/[:：]/); return { size: size.trim().slice(0, 30), detail: rest.join(":").trim().slice(0, 200) }; }),
        };
      } else {
        return bad("상품을 골라 주세요.");
      }
      const existing = (await db.sql`
        SELECT id FROM ops_products WHERE business_username = ${username} AND source_url = ${source} LIMIT 1
      `) as Record<string, unknown>[];
      let id: number;
      if (existing[0]) {
        id = Number(existing[0].id);
        await db.sql`
          UPDATE ops_products SET name = ${name}, data = ${JSON.stringify(data)}::jsonb, status = 'approved', updated_at = NOW()
          WHERE id = ${id}
        `;
      } else {
        const ins = (await db.sql`
          INSERT INTO ops_products (business_username, source_url, name, data, status)
          VALUES (${username}, ${source}, ${name}, ${JSON.stringify(data)}::jsonb, 'approved')
          RETURNING id
        `) as Record<string, unknown>[];
        id = Number(ins[0]?.id);
      }
      return Response.json({ ok: true, id });
    }
    return bad("Method not allowed", 405);
  }

  if (resource === "cafe24-products") {
    if (req.method !== "GET") return bad("Method not allowed", 405);
    const sp = new URL(req.url).searchParams;
    try {
      const r = await listCafe24Products(db, username, clip(sp.get("q"), 50), Number(sp.get("offset") || 0) || 0);
      return Response.json(r);
    } catch (e) {
      if (e instanceof Cafe24ApiError && e.reconnect) return Response.json({ products: [], connected: false });
      return bad("카페24 상품을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.", 502);
    }
  }

  // ── CS 모아보기 ──────────────────────────────────────────
  if (resource === "cs") {
    if (req.method === "GET") {
      const sp = new URL(req.url).searchParams;
      const done = sp.get("status") === "done";
      const r = (done
        ? await db.sql`
            SELECT id, channel, product_name, title, body, asked_at, type, draft, needs_owner, status, answer, answered_at FROM ops_cs_inquiries
            WHERE business_username = ${username} AND status = 'done' ORDER BY updated_at DESC LIMIT 50`
        : await db.sql`
            SELECT id, channel, product_name, title, body, asked_at, type, draft, needs_owner, status, answer, answered_at FROM ops_cs_inquiries
            WHERE business_username = ${username} AND status <> 'done'
            ORDER BY needs_owner DESC, asked_at DESC NULLS LAST LIMIT 200`) as Record<string, unknown>[];
      const conn = await connectionForBusiness(db, username).catch(() => null);
      return Response.json({
        inquiries: r.map((x) => ({
          id: Number(x.id), channel: String(x.channel), productName: String(x.product_name || ""),
          title: String(x.title || ""), body: String(x.body || ""), askedAt: x.asked_at ?? null,
          type: String(x.type || ""), draft: String(x.draft || ""), needsOwner: x.needs_owner === true, status: String(x.status),
          answer: String(x.answer || ""), answeredAt: x.answered_at ?? null,
        })),
        cafe24: { connected: !!conn, csOn: hasCsScope(conn), replyOn: hasReplyScope(conn), mallId: conn?.mallId || "" },
      });
    }
    if (req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const id = Number(body.id);
      if (body.action === "refresh") {
        const jobId = await enqueueJob(db, username, "cafe24_cs", {});
        return Response.json({ ok: true, jobIds: [jobId] }, { status: 202 });
      }
      if (!Number.isInteger(id) || id <= 0) return bad("문의를 골라 주세요.");
      if (body.action === "done" || body.action === "reopen") {
        await db.sql`
          UPDATE ops_cs_inquiries SET status = ${body.action === "done" ? "done" : "drafted"}, updated_at = NOW()
          WHERE id = ${id} AND business_username = ${username}
        `;
        return Response.json({ ok: true });
      }
      if (body.action === "send") {
        const answer = String(body.answer ?? "").replace(/\r\n/g, "\n").trim();
        if (!answer) return bad("답변을 적어 주세요.");
        if (answer.length > 4000) return bad("답변은 4,000자까지 쓸 수 있어요.");
        const rows = (await db.sql`
          SELECT channel, external_id, title, secret, answered_at FROM ops_cs_inquiries
          WHERE id = ${id} AND business_username = ${username}
        `) as Record<string, unknown>[];
        const row = rows[0];
        if (!row) return bad("문의를 찾지 못했어요.", 404);
        if (row.answered_at) return bad("이미 답변을 등록한 문의예요.", 409);
        if (row.channel !== "cafe24") {
          return bad("이 채널은 아직 픽스폴리오에서 바로 등록할 수 없어요. 답변을 복사해서 판매자센터에 붙여 넣어 주세요.", 422);
        }
        // 동시에 두 번 눌러도 한 번만 올라가게 먼저 잡아 둔다.
        const lock = (await db.sql`
          UPDATE ops_cs_inquiries SET answered_at = NOW(), answer = ${answer}, updated_at = NOW()
          WHERE id = ${id} AND business_username = ${username} AND answered_at IS NULL
          RETURNING id
        `) as unknown[];
        if (!lock.length) return bad("이미 답변을 등록한 문의예요.", 409);
        const ip = req.headers.get("x-nf-client-connection-ip") || "";
        const out = await postCafe24Reply(db, username, String(row.external_id), {
          title: String(row.title || ""), answer, secret: row.secret === true, clientIp: ip,
        });
        if (!out.ok) {
          // 확실히 거절된 경우만 되돌린다. 응답이 끊긴 경우엔 이미 올라갔을 수 있어 다시 보내지 않게 둔다.
          if (out.code !== "failed") {
            await db.sql`UPDATE ops_cs_inquiries SET answered_at = NULL, updated_at = NOW() WHERE id = ${id} AND business_username = ${username}`;
          }
          const msg = {
            no_scope: "카페24에 답변을 등록할 권한이 없어요. 판매 채널 연결에서 카페24를 다시 연결해 주세요.",
            reconnect: "카페24 연결이 끊겼어요. 판매 채널 연결에서 다시 연결해 주세요.",
            bad_ref: "이 문의는 카페24 글 번호를 찾지 못했어요. 카페24 관리자에서 답변해 주세요.",
            rejected: "카페24가 답변을 받지 않았어요. 원글이 지워졌는지 카페24 관리자에서 확인해 주세요.",
            failed: "카페24에서 답이 오지 않았어요. 두 번 올라가지 않게 다시 보내지 않았어요. 카페24 관리자에서 등록됐는지 확인해 주세요.",
          }[out.code];
          return bad(msg, out.code === "failed" ? 502 : 409);
        }
        await db.sql`
          UPDATE ops_cs_inquiries SET status = 'done', answer_ref = ${out.articleNo || null}, updated_at = NOW()
          WHERE id = ${id} AND business_username = ${username}
        `;
        return Response.json({ ok: true });
      }
      if (body.action === "redraft") {
        if (!claudeConfigured()) return bad("AI 연결이 아직 준비되지 않았어요.", 503);
        const jobId = await enqueueJob(db, username, "cs", { ids: [id] });
        return Response.json({ ok: true, jobIds: [jobId] }, { status: 202 });
      }
      return bad("할 일을 골라 주세요.");
    }
    return bad("Method not allowed", 405);
  }

  // ── 아침 브리핑 ──────────────────────────────────────────
  if (resource === "briefing") {
    const latest = async () =>
      (await db.sql`
        SELECT id, status, result, error_code, created_at FROM ops_jobs
        WHERE business_username = ${username} AND kind = 'briefing' AND created_at >= CURRENT_DATE
        ORDER BY created_at DESC LIMIT 1
      `) as Record<string, unknown>[];
    if (req.method === "GET") {
      const r = await latest();
      return Response.json({ briefing: r[0] ? jobOut(r[0]) : null });
    }
    if (req.method === "POST") {
      if (!claudeConfigured()) return bad("AI 연결이 아직 준비되지 않았어요.", 503);
      const r = await latest();
      if (r[0] && r[0].status !== "failed") return Response.json({ ok: true, jobId: Number(r[0].id) });
      const id = await enqueueJob(db, username, "briefing", {});
      return Response.json({ ok: true, jobId: id }, { status: 202 });
    }
    return bad("Method not allowed", 405);
  }

  return bad("Not found", 404);
};

const ERROR_TEXT: Record<string, string> = {
  PAGE_URL_NOT_ALLOWED: "열 수 없는 주소예요. 상품 상세페이지 링크인지 확인해 주세요.",
  PAGE_URL_INVALID: "링크 형식이 맞지 않아요.",
  NO_MODEL_IMAGE: "브랜드 기억에 모델 사진이 없어요.",
  NO_PRODUCT_IMAGE: "상품 사진을 찾지 못했어요. 다른 링크로 등록해 주세요.",
  AI_OFF: "AI 연결이 아직 준비되지 않았어요.",
  HF_OFF: "이미지 생성 연결이 아직 준비되지 않았어요.",
  HF_NSFW: "생성 서비스가 이 이미지를 거절했어요. 다른 사진으로 시도해 주세요.",
  HF_TIMEOUT: "생성이 오래 걸려 멈췄어요. 다시 시도해 주세요.",
  STALE: "작업이 중간에 끊겼어요. 다시 시도해 주세요.",
};
const errorText = (code: string) =>
  ERROR_TEXT[code] || (code.startsWith("PAGE_HTTP_") ? "상품 페이지를 열지 못했어요(로그인이 필요한 페이지일 수 있어요)." : code ? "처리하지 못했어요. 다시 시도해 주세요." : "");

function jobOut(r: Record<string, unknown>) {
  const code = String(r.error_code || "");
  return {
    id: Number(r.id),
    kind: String(r.kind || "briefing"),
    status: String(r.status),
    error: errorText(code),
    result: r.result || {},
    createdAt: r.created_at ?? null,
  };
}

function taskOut(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    kind: String(r.kind),
    title: String(r.title || ""),
    meta: String(r.meta || ""),
    refId: r.ref_id == null ? null : Number(r.ref_id),
    payload: r.payload || {},
    status: String(r.status),
    createdAt: r.created_at ?? null,
    decidedAt: r.decided_at ?? null,
  };
}

export const config: Config = {
  path: "/api/business/ops/:username/:resource",
};
