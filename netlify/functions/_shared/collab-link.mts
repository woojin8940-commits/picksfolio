import { randomBytes } from "node:crypto";
import { newId } from "./collab-workflow.mts";
import { withCampaignLock } from "./campaign-recruit.mts";

/**
 * 단계별 입력 링크(도구 모드) — 가입 없이 진행 단계를 채우는 공유 링크.
 *
 * 브랜드가 직접 운영하는 협업(self_managed)에만 만든다. 링크 하나가 단계 하나를 연다:
 *
 *   shipping  배송지 입력(인플루언서) · 송장 입력(브랜드)
 *   plan      기획안 입력(인플루언서) · 기획안 피드백 — 승인 / 수정 요청(브랜드)
 *   video     초안 업로드(인플루언서) · 영상 피드백 — 승인 / 수정 요청(브랜드)
 *   upload    게시물 링크 + 파트너십 코드(인플루언서) · 업로드 확인 / 수정 요청(브랜드)
 *
 * 링크를 받은 사람은 이름만 적는다. 기록에는 'link:<이름>' 으로 남는다. 협업이 취소되거나
 * 캠페인이 지워지면 링크는 닫히고, 협업이 끝나면 읽기만 된다.
 */

export const LINK_STAGES = ["shipping", "plan", "video", "upload"] as const;
export type LinkStage = (typeof LINK_STAGES)[number];

export const LINK_STAGE_LABEL: Record<LinkStage, string> = {
  shipping: "제품 배송",
  plan: "기획안",
  video: "영상 초안",
  upload: "업로드",
};

export const isLinkStage = (v: unknown): v is LinkStage => LINK_STAGES.includes(String(v) as LinkStage);

export const newLinkToken = () => randomBytes(24).toString("base64url");

export const isLinkTokenShape = (v: unknown) => /^[A-Za-z0-9_-]{20,64}$/.test(String(v || ""));

/** 링크 이름. 기록에 남는 사람 이름이다. */
export const linkActorName = (raw: unknown) =>
  String(raw || "")
    .replace(/[\u0000-\u001f<>]/g, "")
    .trim()
    .slice(0, 30);

export const linkActorUsername = (name: string) => `link:${name}`;

/** 기록의 아이디를 화면에 보일 이름으로. 링크로 들어온 사람은 적은 이름 그대로. */
export const displayActor = (username: unknown, fallback: string) => {
  const u = String(username || "");
  if (u.startsWith("link:")) return u.slice(5) || fallback;
  return fallback;
};

export type ResolvedLink = {
  id: string;
  collabId: string;
  campaignId: string;
  stage: LinkStage;
  closed: boolean;
  readOnly: boolean;
  collab: any;
};

/** 토큰으로 링크를 찾는다. 없거나 막힌 링크면 null. */
export async function resolveStageLink(db: any, token: string): Promise<ResolvedLink | null> {
  if (!isLinkTokenShape(token)) return null;
  const rows = (await db.sql`
    SELECT l.id, l.collab_id, l.campaign_id, l.stage, l.revoked_at,
           cc.status AS collab_status, cc.self_managed, c.deleted_at AS campaign_deleted_at
    FROM collab_stage_links l
    JOIN campaign_collabs cc ON cc.id = l.collab_id
    LEFT JOIN campaigns c ON c.id = cc.campaign_id
    WHERE l.token = ${token}
    LIMIT 1
  `) as any[];
  const r = rows[0];
  if (!r || r.revoked_at || !isLinkStage(r.stage) || r.self_managed !== true) return null;
  const closed = r.collab_status === "cancelled" || !!r.campaign_deleted_at;
  return {
    id: String(r.id),
    collabId: String(r.collab_id),
    campaignId: String(r.campaign_id || ""),
    stage: r.stage,
    closed,
    readOnly: closed || r.collab_status === "completed",
    collab: r,
  };
}

/**
 * 링크로 할 수 있는 동작과, 그 동작을 하는 쪽.
 * 링크 단계가 아닌 다른 단계를 건드리는 요청은 null(거절).
 */
export function linkRoleFor(stage: LinkStage, action: string, body: any): "influencer" | "brand" | null {
  const step = String(body?.stepKey || "");
  switch (stage) {
    case "shipping":
      if (action === "save_shipping") return "influencer";
      if (action === "mark_shipped") return "brand";
      return null;
    case "plan":
    case "video":
    case "upload":
      if (step !== stage) return null;
      if (action === "save_step_work") return "influencer";
      if (action === "step_feedback" || action === "step_feedback_batch" || action === "confirm_step") return "brand";
      return null;
  }
  return null;
}

/** 이 협업에 필요한 단계 링크를 만든다(이미 있으면 그대로). 건너뛴 단계는 만들지 않는다. */
export async function ensureStageLinks(db: any, collabIds: string[], campaignId: string, createdBy: string) {
  await withCampaignLock(db, campaignId, async (locked) => {
    const missing = await locked.sql`
      SELECT DISTINCT s.collab_id, s.stage_key
      FROM collab_stages s
      JOIN campaign_collabs cc ON cc.id = s.collab_id
      WHERE s.collab_id = ANY(${collabIds}) AND cc.campaign_id = ${campaignId}
        AND cc.self_managed = TRUE AND cc.status <> 'cancelled'
        AND s.stage_key = ANY(${LINK_STAGES}) AND s.status IS DISTINCT FROM 'skipped'
        AND NOT EXISTS (
          SELECT 1 FROM collab_stage_links l
          WHERE l.collab_id = s.collab_id AND l.stage = s.stage_key AND l.revoked_at IS NULL
        )
    ` as { collab_id: string; stage_key: LinkStage }[];
    if (!missing.length) return;
    const ids = missing.map(() => newId("csl"));
    const tokens = missing.map(() => newLinkToken());
    const collabs = missing.map(row => row.collab_id);
    const stages = missing.map(row => row.stage_key);
    await locked.sql`
      INSERT INTO collab_stage_links (id, token, collab_id, campaign_id, stage, created_by)
      SELECT item.id, item.token, item.collab_id, ${campaignId}, item.stage, ${createdBy}
      FROM unnest(${ids}::text[], ${tokens}::text[], ${collabs}::text[], ${stages}::text[]) AS item(id, token, collab_id, stage)
    `;
  });
}

/** 링크를 다시 만든다. 예전 링크는 바로 막힌다. */
export async function rotateStageLink(db: any, collabId: string, campaignId: string, stage: LinkStage, createdBy: string) {
  return withCampaignLock(db, campaignId, async locked => {
    await locked.sql`
      UPDATE collab_stage_links SET revoked_at = NOW()
      WHERE collab_id = ${collabId} AND stage = ${stage} AND revoked_at IS NULL
    `;
    const token = newLinkToken();
    await locked.sql`
      INSERT INTO collab_stage_links (id, token, collab_id, campaign_id, stage, created_by)
      VALUES (${newId("csl")}, ${token}, ${collabId}, ${campaignId}, ${stage}, ${createdBy})
    `;
    return token;
  });
}

/**
 * 직접 운영하는 협업의 단계 정리.
 *
 * 콘텐츠 가이드는 단계로 세지 않는다 — 가이드는 모든 링크 페이지 위에 늘 보인다. 가이드가 첫
 * 단계로 남아 있으면 아무도 누르지 않는 확인 때문에 배송부터 막힌다. 배송이 없는 캠페인
 * (앱 · 서비스 계정, 현장 방문)은 배송 단계도 건너뛴다.
 */
export async function prepareSelfManagedStages(db: any, collabId: string, campaign: any) {
  await db.sql`
    UPDATE collab_stages SET status = 'done', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW()
    WHERE collab_id = ${collabId} AND stage_key = 'guide' AND status NOT IN ('done', 'skipped')
  `;
  const noShipping =
    campaign?.shipping_required === false || ["app", "visit"].includes(String(campaign?.product_provide || ""));
  if (noShipping) {
    await db.sql`
      UPDATE collab_stages SET status = 'skipped', updated_at = NOW()
      WHERE collab_id = ${collabId} AND stage_key = 'shipping' AND status IN ('pending', 'active')
    `;
  }
  await openFirstPendingStage(db, collabId);
}

/**
 * 배송 없음 — 이 협업의 배송 단계를 건너뛰고 다음 단계(기획안)를 연다. 이미 발송까지 끝난
 * 배송은 건드리지 않는다. 배송 링크는 막는다. 건너뛰었으면 true.
 */
export async function skipShippingStage(db: any, collabId: string): Promise<boolean> {
  const skipped = (await db.sql`
    UPDATE collab_stages SET status = 'skipped', updated_at = NOW()
    WHERE collab_id = ${collabId} AND stage_key = 'shipping' AND status IN ('pending', 'active', 'submitted', 'revision')
    RETURNING id
  `) as any[];
  if (!skipped[0]) return false;
  await db.sql`
    UPDATE collab_stage_links SET revoked_at = NOW()
    WHERE collab_id = ${collabId} AND stage = 'shipping' AND revoked_at IS NULL
  `;
  await openFirstPendingStage(db, collabId);
  return true;
}

/** 열린 단계가 없으면 가장 앞의 대기 단계를 열고, 협업의 현재 단계를 맞춘다. 다 끝났으면 협업 완료. */
async function openFirstPendingStage(db: any, collabId: string) {
  await db.sql`
    UPDATE collab_stages target
    SET status = 'active', started_at = COALESCE(started_at, NOW()), updated_at = NOW()
    WHERE target.id = (
      SELECT id FROM collab_stages
      WHERE collab_id = ${collabId} AND status = 'pending'
      ORDER BY seq ASC LIMIT 1
    )
      AND NOT EXISTS (
        SELECT 1 FROM collab_stages opened
        WHERE opened.collab_id = ${collabId} AND opened.status IN ('active', 'submitted', 'revision')
      )
  `;
  await db.sql`
    UPDATE campaign_collabs cc
    SET current_stage_key = o.stage_key, updated_at = NOW()
    FROM (
      SELECT stage_key FROM collab_stages
      WHERE collab_id = ${collabId} AND status IN ('active', 'submitted', 'revision')
      ORDER BY seq ASC LIMIT 1
    ) o
    WHERE cc.id = ${collabId}
  `;
  await db.sql`
    UPDATE campaign_collabs
    SET status = 'completed', completed_at = COALESCE(completed_at, NOW()), current_stage_key = '', updated_at = NOW()
    WHERE id = ${collabId} AND status = 'in_progress'
      AND NOT EXISTS (SELECT 1 FROM collab_stages WHERE collab_id = ${collabId} AND status NOT IN ('done', 'skipped'))
  `;
}
