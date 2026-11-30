import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { checkRateLimit, clientIp } from "./_shared/rate-limit.mts";
import { displayActor, LINK_STAGE_LABEL, resolveStageLink } from "./_shared/collab-link.mts";

/**
 * 단계별 입력 링크 페이지가 읽는 내용 — GET /api/collab-link?t=<토큰>
 *
 * 링크를 가진 사람(인플루언서 · 브랜드 · 대행사 · 고객사)에게 그 단계에 필요한 것만 보낸다:
 * 캠페인 · 제품 · 가이드, 이 단계의 마감과 상태, 제출 버전들과 피드백, (배송 단계면) 배송 정보,
 * (업로드 단계면) 게시물 링크 · 파트너십 코드. 광고비 · 연락처 · 다른 단계의 내용은 싣지 않는다.
 * 입력은 /api/collab-workflow/:collabId 에 x-collab-link 헤더로 보낸다.
 */

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const obj = (v: unknown): Record<string, any> => {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, any>;
  if (typeof v === "string") {
    try {
      const p = JSON.parse(v);
      return p && typeof p === "object" && !Array.isArray(p) ? p : {};
    } catch {
      return {};
    }
  }
  return {};
};

const files = (raw: unknown): { url: string; name: string }[] => {
  let v = raw;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  return v
    .map((f: any) => ({ url: String(f?.url || ""), name: String(f?.name || "") }))
    .filter((f) => /^https?:\/\//.test(f.url));
};

export default async (req: Request) => {
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const limited = await checkRateLimit({
    bucket: "collab-link",
    key: clientIp(req),
    limit: 120,
    windowSeconds: 600,
    message: "요청이 너무 많아요. 잠시 후 다시 열어 주세요.",
  });
  if (!limited.ok) return limited.response;

  const db = getDatabase();
  const token = String(new URL(req.url).searchParams.get("t") || "");
  try {
    const link = await resolveStageLink(db, token);
    if (!link) return json({ error: "링크가 막혔거나 새로 만들어졌어요. 최근에 받은 링크로 다시 열어 주세요." }, 404);
    if (link.closed) return json({ error: "진행이 종료된 협업이에요.", closed: true }, 410);

    const collabId = link.collabId;
    const [collabRows, stageRows, deliverableRows, feedbackRows, shippingRows] = await Promise.all([
      db.sql`
        SELECT cc.id, cc.status, cc.creator_username, cc.instagram_handle, cc.upload_url, cc.ad_code,
               cc.upload_confirmed_at, cc.campaign_title,
               c.title, c.brand_name, c.product_name, c.product_url, c.thumbnail_url,
               c.guideline_note, c.guideline_url, c.guideline_files, c.video_concept, c.content_format,
               ch.instagram_handle AS channel_handle, ch.profile_image
        FROM campaign_collabs cc
        LEFT JOIN campaigns c ON c.id = cc.campaign_id
        LEFT JOIN creator_channels ch ON ch.username = cc.creator_username
        WHERE cc.id = ${collabId}
      ` as PromiseLike<any[]>,
      db.sql`SELECT stage_key, title, status, due_date, seq FROM collab_stages WHERE collab_id = ${collabId} ORDER BY seq ASC` as PromiseLike<any[]>,
      db.sql`
        SELECT id, version, status, payload, submitted_by, created_at, reviewed_by, reviewed_at
        FROM collab_deliverables
        WHERE collab_id = ${collabId} AND stage_key = ${link.stage}
        ORDER BY version DESC
      ` as PromiseLike<any[]>,
      db.sql`
        SELECT id, deliverable_id, anchor, body, author_type, author_username, status, created_at
        FROM collab_feedbacks
        WHERE collab_id = ${collabId} AND stage_key = ${link.stage} AND visible_to_influencer = TRUE
          AND status IS DISTINCT FROM 'superseded'
        ORDER BY created_at ASC
      ` as PromiseLike<any[]>,
      link.stage === "shipping"
        ? (db.sql`SELECT * FROM collab_shipping WHERE collab_id = ${collabId}` as PromiseLike<any[]>)
        : Promise.resolve([] as any[]),
    ]);
    const c = collabRows[0];
    if (!c) return json({ error: "협업을 찾을 수 없어요." }, 404);

    const stage = stageRows.find((s) => s.stage_key === link.stage) || null;
    // 앞 단계가 아직 끝나지 않았으면 이 단계는 입력을 받지 않는다(서버도 막는다). 무엇을 기다리는지 알려 준다.
    const waitingFor = stage
      ? stageRows.find((s) => s.seq < stage.seq && !["done", "skipped"].includes(String(s.status)))
      : null;
    const handle = String(c.instagram_handle || c.channel_handle || "").replace(/^@/, "") ||
      (String(c.creator_username || "").startsWith("ig:") ? String(c.creator_username).slice(3) : "");

    const ship = shippingRows[0];
    return json({
      stage: link.stage,
      stageLabel: LINK_STAGE_LABEL[link.stage],
      readOnly: link.readOnly,
      collabId,
      campaign: {
        title: String(c.title || c.campaign_title || ""),
        brandName: String(c.brand_name || ""),
        productName: String(c.product_name || ""),
        productUrl: String(c.product_url || ""),
        thumbnailUrl: String(c.thumbnail_url || ""),
        guideNote: String(c.guideline_note || ""),
        guideUrl: String(c.guideline_url || ""),
        guideFiles: files(c.guideline_files),
        concept: String(c.video_concept || ""),
      },
      influencer: { handle, profileImage: String(c.profile_image || "") },
      step: {
        status: String(stage?.status || ""),
        dueDate: String(stage?.due_date || "").slice(0, 10),
        waitingFor: waitingFor ? String(waitingFor.title || "") : "",
        exists: !!stage && stage.status !== "skipped",
      },
      versions: deliverableRows.map((d) => {
        const p = obj(d.payload);
        return {
          id: String(d.id),
          version: Number(d.version || 0),
          status: String(d.status || ""),
          body: String(p.body || ""),
          link: String(p.link || ""),
          fileUrl: String(p.fileUrl || ""),
          fileName: String(p.fileName || ""),
          caption: String(p.caption || ""),
          adCode: String(p.adCode || ""),
          by: displayActor(d.submitted_by, handle ? `@${handle}` : "인플루언서"),
          at: d.created_at,
          reviewedBy: d.reviewed_by ? displayActor(d.reviewed_by, "브랜드") : "",
          reviewedAt: d.reviewed_at || null,
        };
      }),
      feedbacks: feedbackRows.map((f) => ({
        id: String(f.id),
        versionId: String(f.deliverable_id || ""),
        anchor: String(f.anchor || ""),
        body: String(f.body || ""),
        by: displayActor(f.author_username, f.author_type === "influencer" ? "인플루언서" : "브랜드"),
        status: String(f.status || ""),
        at: f.created_at,
      })),
      shipping:
        link.stage === "shipping"
          ? {
              recipient: String(ship?.recipient || ""),
              phone: String(ship?.phone || ""),
              postcode: String(ship?.postcode || ""),
              address1: String(ship?.address1 || ""),
              address2: String(ship?.address2 || ""),
              memo: String(ship?.memo || ""),
              status: String(ship?.status || "pending"),
              courier: String(ship?.courier || ""),
              trackingNumber: String(ship?.tracking_number || ""),
              shippedAt: ship?.shipped_at || null,
              savedBy: ship?.saved_by ? displayActor(ship.saved_by, handle ? `@${handle}` : "인플루언서") : "",
            }
          : null,
      upload:
        link.stage === "upload"
          ? {
              url: String(c.upload_url || ""),
              adCode: String(c.ad_code || ""),
              confirmedAt: c.upload_confirmed_at || null,
            }
          : null,
    });
  } catch (err: any) {
    console.error("[collab-link] 불러오기 실패:", err?.message || err);
    return json({ error: "불러오지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
};

export const config: Config = {
  path: "/api/collab-link",
};
