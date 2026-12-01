import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { requireOperator, resolveIdentities } from "./_shared/manager-auth.mts";
import { checkRateLimit, clientIp } from "./_shared/rate-limit.mts";
import { ownsCampaign } from "./_shared/campaign-owner.mts";
import { norm } from "./_shared/collab-workflow.mts";

/**
 * 인플루언서 리스트업 요청.
 *
 *   POST  { campaignId, criteria, note }   브랜드 — 이 캠페인의 리스트업을 픽스폴리오에 요청
 *   GET   ?campaign_id=..                   브랜드 — 이 캠페인의 요청 내역(상태)
 *   GET                                     운영자 — 전체 요청
 *   PATCH { id, status?, memo? }            운영자 — 진행 상태 · 메모
 */

const STATUSES = ["new", "working", "done", "cancelled"] as const;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, n);

/** 팔로워 등급. 화면(ListupRequestBar)과 짝이다. */
const TIERS = ["nano", "micro", "macro", "mega"] as const;

function cleanCriteria(raw: any) {
  const c = raw && typeof raw === "object" ? raw : {};
  const t = c.tiers && typeof c.tiers === "object" ? c.tiers : {};
  const tiers = Object.fromEntries(TIERS.map((k) => [k, Math.max(0, Math.min(100, Math.floor(Number(t[k]) || 0)))])) as Record<(typeof TIERS)[number], number>;
  const count = TIERS.reduce((n, k) => n + tiers[k], 0);
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(c.dueDate || "")) ? String(c.dueDate) : "";
  return { count, tiers, budget: clip(c.budget, 60), dueDate };
}

const shape = (r: any) => ({
  id: Number(r.id),
  campaignId: String(r.campaign_id || ""),
  campaignTitle: String(r.campaign_title || ""),
  campaignThumbnail: String(r.campaign_thumbnail || ""),
  /** 이 캠페인 명단에 올린 후보 수(운영자 화면 진행 표시). */
  listedCount: Number(r.listed_count || 0),
  /** 그중 브랜드가 선정해 협업이 만들어진 수. */
  selectedCount: Number(r.selected_count || 0),
  brandName: String(r.brand_name || ""),
  businessUsername: String(r.business_username || ""),
  requestedBy: String(r.requested_by || ""),
  criteria: typeof r.criteria === "string" ? JSON.parse(r.criteria || "{}") : r.criteria || {},
  note: String(r.note || ""),
  status: String(r.status || "new"),
  memo: String(r.memo || ""),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** 이 계정이 이 캠페인의 브랜드(담당자)인지. 캠페인 행을 돌려준다. */
async function brandCampaign(db: any, account: any, campaignId: string) {
  const rows = (await db.sql`
    SELECT id, title, brand_name, business_username, COALESCE(owner_member, '') AS owner_member
    FROM campaigns WHERE id = ${campaignId} AND deleted_at IS NULL
  `) as any[];
  const c = rows[0];
  if (!c) return null;
  const owner = String(c.business_username || "").toLowerCase().replace(/^biz\//, "");
  if (!account.isAdmin && owner !== norm(account.username)) return null;
  if (!ownsCampaign(account, c.owner_member)) return null;
  return c;
}

export default async (req: Request) => {
  const db = getDatabase();
  const url = new URL(req.url);
  const campaignId = clip(url.searchParams.get("campaign_id"), 80);

  try {
    // ---------------------------------------------------------- 브랜드
    if (req.method === "POST" || (req.method === "GET" && campaignId)) {
      const { account } = await resolveIdentities(req);
      if (!account) return json({ error: "로그인이 필요합니다." }, 401);

      if (req.method === "GET") {
        const c = await brandCampaign(db, account, campaignId);
        if (!c) return json({ error: "이 캠페인을 볼 수 없어요." }, 403);
        const rows = (await db.sql`
          SELECT * FROM listup_requests WHERE campaign_id = ${campaignId} ORDER BY created_at DESC LIMIT 20
        `) as any[];
        return json({ requests: rows.map(shape) });
      }

      const limited = await checkRateLimit({
        bucket: "listup-request",
        key: account.username || clientIp(req),
        limit: 10,
        windowSeconds: 3600,
        message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
      });
      if (!limited.ok) return limited.response;

      const body = (await req.json().catch(() => ({}))) as any;
      const id = clip(body.campaignId, 80);
      const c = await brandCampaign(db, account, id);
      if (!c) return json({ error: "이 캠페인에는 요청할 수 없어요." }, 403);
      const criteria = cleanCriteria(body.criteria);
      if (!criteria.count) return json({ error: "등급별 인원을 한 명 이상 정해 주세요." }, 400);
      const note = clip(body.note, 2000);
      const by = account.memberUsername ? `${account.username}/${account.memberUsername}` : String(account.username || "");
      const rows = (await db.sql`
        INSERT INTO listup_requests (campaign_id, business_username, requested_by, criteria, note)
        VALUES (${id}, ${String(c.business_username || "")}, ${by}, ${JSON.stringify(criteria)}, ${note})
        RETURNING *
      `) as any[];
      return json({ request: shape(rows[0]) }, 201);
    }

    // ---------------------------------------------------------- 운영자
    const operator = await requireOperator(req);
    if (!operator.ok) return operator.response;

    if (req.method === "GET") {
      const rows = (await db.sql`
        SELECT r.*, c.title AS campaign_title, c.brand_name, c.thumbnail_url AS campaign_thumbnail,
               (SELECT COUNT(*)::int FROM campaign_listups l WHERE l.campaign_id = r.campaign_id) AS listed_count,
               (SELECT COUNT(*)::int FROM campaign_listups l WHERE l.campaign_id = r.campaign_id AND COALESCE(l.collab_id, '') <> '') AS selected_count
        FROM listup_requests r LEFT JOIN campaigns c ON c.id = r.campaign_id
        ORDER BY r.created_at DESC LIMIT 500
      `) as any[];
      return json({ requests: rows.map(shape) });
    }

    if (req.method === "PATCH") {
      const body = (await req.json().catch(() => ({}))) as any;
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: "잘못된 요청입니다." }, 400);
      const status = body.status === undefined ? null : String(body.status);
      if (status !== null && !STATUSES.includes(status as any)) return json({ error: "알 수 없는 상태입니다." }, 400);
      const memo = body.memo === undefined ? null : clip(body.memo, 2000);
      const rows = (await db.sql`
        UPDATE listup_requests
        SET status = COALESCE(${status}, status), memo = COALESCE(${memo}, memo), updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `) as any[];
      if (!rows[0]) return json({ error: "요청을 찾을 수 없습니다." }, 404);
      return json({ request: shape(rows[0]) });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (err: any) {
    console.error("[listup-requests] 실패:", err?.message || err);
    return json({ error: "처리하지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
};

export const config: Config = {
  path: "/api/listup-requests",
};
