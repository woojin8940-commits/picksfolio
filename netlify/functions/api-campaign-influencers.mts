import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { ownsCampaign } from "./_shared/campaign-owner.mts";
import { createCollabForApplication, logCollabEvent } from "./_shared/collab-workflow.mts";
import {
  externalCreatorUsername,
  instagramHandleFrom,
  instagramProfileUrl,
  isExternalCreator,
} from "./_shared/instagram-handle.mts";

/**
 * 캠페인 인플루언서 — 브랜드 · 대행사가 인스타 프로필 링크로 직접 추가한다(도구 모드).
 *
 *   GET    /api/campaign-influencers?campaignId=   추가한 인플루언서 목록
 *   POST   /api/campaign-influencers              { campaignId, profileUrl, fee }
 *   DELETE /api/campaign-influencers?collabId=     협업 취소(진행 기록은 남긴다)
 *
 * 인플루언서는 가입하지 않아도 된다. 회원이면(연동한 인스타 아이디가 같으면) 회원 계정으로
 * 묶어 MY 캠페인에도 보이게 하고, 아니면 'ig:<아이디>' 자리로 만든다. 협업은 처음부터
 * 브랜드가 운영하는 협업(self_managed)이라 담당자가 없다. 리스트업 · 선정 한도와 무관하다.
 */

const json = (body: unknown, status = 200) => Response.json(body, { status });
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/^biz\//, "");

async function loadOwnedCampaign(req: Request, db: any, campaignId: string) {
  const rows = (await db.sql`
    SELECT * FROM campaigns WHERE id = ${campaignId} AND deleted_at IS NULL LIMIT 1
  `) as any[];
  const campaign = rows[0];
  if (!campaign) return { error: json({ error: "캠페인을 찾을 수 없어요." }, 404) };
  const auth = await requireAccountOwner(req, String(campaign.business_username || ""));
  if (!auth.ok) return { error: auth.response };
  if (!ownsCampaign(auth, campaign.owner_member)) {
    return { error: json({ error: "다른 담당자가 맡은 캠페인이에요.", code: "CAMPAIGN_NOT_ASSIGNED" }, 403) };
  }
  return { campaign, auth };
}

export default async (req: Request) => {
  const db = getDatabase();
  const url = new URL(req.url);

  try {
    if (req.method === "GET") {
      const campaignId = String(url.searchParams.get("campaignId") || "");
      if (!campaignId) return json({ error: "캠페인을 골라 주세요." }, 400);
      const owned = await loadOwnedCampaign(req, db, campaignId);
      if ("error" in owned) return owned.error;
      const rows = (await db.sql`
        SELECT cc.id, cc.creator_username, cc.instagram_handle, cc.instagram_url, cc.status,
               cc.current_stage_key, cc.upload_url, cc.created_at, cc.self_managed,
               COALESCE(ct.fee, 0) AS fee,
               ch.instagram_handle AS channel_handle, ch.profile_image
        FROM campaign_collabs cc
        LEFT JOIN collab_terms ct ON ct.collab_id = cc.id
        LEFT JOIN creator_channels ch ON ch.username = cc.creator_username
        WHERE cc.campaign_id = ${campaignId} AND cc.status <> 'cancelled'
        ORDER BY cc.created_at ASC
      `) as any[];
      return json({
        influencers: rows.map((r) => {
          const handle = String(r.instagram_handle || r.channel_handle || "").replace(/^@/, "");
          return {
            collabId: r.id,
            handle,
            profileUrl: r.instagram_url || instagramProfileUrl(handle),
            member: !isExternalCreator(r.creator_username),
            profileImage: String(r.profile_image || ""),
            fee: Math.max(0, Number(r.fee || 0)),
            currentStage: String(r.current_stage_key || ""),
            uploaded: !!String(r.upload_url || "").trim(),
            selfManaged: r.self_managed === true,
            addedAt: r.created_at,
          };
        }),
      });
    }

    if (req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as any;
      const campaignId = String(body?.campaignId || "");
      if (!campaignId) return json({ error: "캠페인을 골라 주세요." }, 400);
      const handle = instagramHandleFrom(body?.profileUrl);
      if (!handle) {
        return json({ error: "인스타그램 프로필 링크를 확인해 주세요. 예: https://www.instagram.com/아이디/" }, 400);
      }
      const fee = Math.max(0, Math.min(1_000_000_000, Math.floor(Number(String(body?.fee ?? 0).replace(/[^0-9]/g, "")) || 0)));

      const owned = await loadOwnedCampaign(req, db, campaignId);
      if ("error" in owned) return owned.error;
      const { campaign, auth } = owned;

      // 같은 인스타 아이디를 연동한 회원이 있으면 그 계정으로 묶는다.
      const member = (await db.sql`
        SELECT username FROM creator_channels
        WHERE LOWER(REPLACE(instagram_handle, '@', '')) = ${handle}
        ORDER BY connected DESC NULLS LAST, updated_at DESC NULLS LAST
        LIMIT 1
      `) as any[];
      const creatorUsername = member[0]?.username ? norm(member[0].username) : externalCreatorUsername(handle);

      const existing = (await db.sql`
        SELECT id, status FROM campaign_collabs
        WHERE campaign_id = ${campaignId}
          AND (creator_username = ${creatorUsername} OR LOWER(instagram_handle) = ${handle})
        LIMIT 1
      `) as any[];
      if (existing[0] && existing[0].status !== "cancelled") {
        return json({ error: `@${handle} 님은 이미 이 캠페인에 있어요.` }, 409);
      }
      if (existing[0]) {
        // 지웠던 인플루언서를 다시 넣는 경우. 예전 진행 기록 위에서 다시 시작한다.
        await db.sql`
          UPDATE campaign_collabs
          SET status = 'in_progress', cancelled_at = NULL, cancel_reason = '', cancelled_by = '',
              self_managed = TRUE, instagram_handle = ${handle}, instagram_url = ${instagramProfileUrl(handle)},
              updated_at = NOW()
          WHERE id = ${existing[0].id}
        `;
        await db.sql`UPDATE collab_terms SET fee = ${fee}, updated_at = NOW() WHERE collab_id = ${existing[0].id}`;
        return json({ success: true, collabId: existing[0].id, handle, member: !isExternalCreator(creatorUsername) });
      }

      const collab = await createCollabForApplication({
        db,
        campaignId,
        applicationId: "",
        campaignType: campaign.type,
        packageTier: campaign.package_tier,
        rewardMode: campaign.reward_mode,
        campaignTitle: String(campaign.title || ""),
        companyName: String(campaign.brand_name || ""),
        businessUsername: String(campaign.business_username || ""),
        creatorUsername,
        managerUsername: "",
        selectedBy: "brand",
        rewardType: campaign.reward_type,
        fee,
        startDate: null,
        brief: {
          productName: campaign.product_name,
          productUrl: campaign.product_url,
          uploadChannel: campaign.upload_channel,
          contentFormat: campaign.content_format,
          videoConcept: campaign.video_concept,
          guideUrl: campaign.guideline_url,
          guideNote: campaign.guideline_note,
          secondUseFee: campaign.second_use_fee,
          secondUseNote: campaign.second_use_note,
          uploadFrom: campaign.upload_from,
          uploadTo: campaign.upload_to,
        },
      });
      await db.sql`
        UPDATE campaign_collabs
        SET self_managed = TRUE, instagram_handle = ${handle}, instagram_url = ${instagramProfileUrl(handle)},
            manager_username = '', updated_at = NOW()
        WHERE id = ${collab.id}
      `;
      await logCollabEvent(db, {
        collabId: collab.id,
        type: "influencer_added",
        actorRole: "brand",
        actorUsername: auth.username,
        summary: `@${handle} 추가`,
        payload: { handle },
      });
      return json({ success: true, collabId: collab.id, handle, member: !isExternalCreator(creatorUsername) });
    }

    if (req.method === "DELETE") {
      const collabId = String(url.searchParams.get("collabId") || "");
      if (!collabId) return json({ error: "협업을 골라 주세요." }, 400);
      const rows = (await db.sql`
        SELECT cc.id, cc.campaign_id, cc.self_managed, cc.status FROM campaign_collabs cc WHERE cc.id = ${collabId} LIMIT 1
      `) as any[];
      const row = rows[0];
      if (!row?.campaign_id) return json({ error: "협업을 찾을 수 없어요." }, 404);
      const owned = await loadOwnedCampaign(req, db, String(row.campaign_id));
      if ("error" in owned) return owned.error;
      if (row.self_managed !== true) return json({ error: "직접 추가한 인플루언서만 뺄 수 있어요." }, 403);
      if (row.status === "cancelled") return json({ success: true });
      await db.sql`
        UPDATE campaign_collabs
        SET status = 'cancelled', cancelled_at = NOW(), cancel_reason = '브랜드가 캠페인에서 뺌',
            cancelled_by = ${owned.auth.username}, updated_at = NOW()
        WHERE id = ${collabId}
      `;
      await logCollabEvent(db, {
        collabId,
        type: "collab_cancelled",
        actorRole: "brand",
        actorUsername: owned.auth.username,
        summary: "캠페인에서 뺌",
        payload: {},
      });
      return json({ success: true });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (err: any) {
    console.error("[campaign-influencers] 처리 실패:", err?.message || err);
    return json({ error: "처리하지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
};

export const config: Config = {
  path: "/api/campaign-influencers",
};
