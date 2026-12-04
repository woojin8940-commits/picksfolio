import { createCollabForApplication, logCollabEvent } from "./collab-workflow.mts";
import { externalCreatorUsername, instagramHandleFrom, instagramProfileUrl } from "./instagram-handle.mts";
import { ensureStageLinks, prepareSelfManagedStages } from "./collab-link.mts";
import { checkInfluencerQuota, recordInfluencerQuota } from "./brand-quota.mts";

/**
 * 도구 모드 협업 만들기 — 브랜드가 직접 운영하는 협업(self_managed) 한 건.
 * 인스타 프로필 링크로 직접 추가할 때(api-campaign-influencers)와, 픽스폴리오 리스트업 후보를
 * 브랜드가 선정할 때(api-campaign-listup · tool_select) 같은 길로 만든다.
 */

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/^biz\//, "");

export type AddResult = { ok: boolean; input: string; handle: string; collabId?: string; error?: string; status?: number };

/** 인플루언서 한 명을 캠페인에 넣는다. 프로필 조회는 하지 않는다(부르는 쪽이 뒤에서). */
export async function addInfluencer(db: any, campaign: any, auth: any, input: any): Promise<AddResult> {
  const raw = String(input?.profileUrl || "").trim();
  const handle = instagramHandleFrom(raw);
  if (!handle) {
    return { ok: false, input: raw, handle: "", status: 400, error: "인스타그램 프로필 링크를 확인해 주세요. 예: https://www.instagram.com/아이디/" };
  }
  const campaignId = String(campaign.id);
  const influencerName = String(input?.name || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 30);
  const fee = Math.max(0, Math.min(1_000_000_000, Math.floor(Number(String(input?.fee ?? 0).replace(/[^0-9]/g, "")) || 0)));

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
    return { ok: false, input: raw, handle, status: 409, error: `@${handle} 님은 이미 이 캠페인에 있어요.` };
  }
  // 멤버십 한도: 이번 결제 주기에 넣을 수 있는 인플루언서 수. 같은 캠페인의 같은 사람은 한 번만 센다.
  const quotaRef = `tool:${campaignId}:${handle}`;
  const company = String(campaign.business_username || "");
  const quota = await checkInfluencerQuota(company, quotaRef);
  if (!quota.ok) return { ok: false, input: raw, handle, status: quota.status, error: quota.error };
  if (existing[0]) {
    // 지웠던 인플루언서를 다시 넣는 경우. 예전 진행 기록 위에서 다시 시작한다.
    await db.sql`
      UPDATE campaign_collabs
      SET status = 'in_progress', cancelled_at = NULL, cancel_reason = '', cancelled_by = '',
          self_managed = TRUE, instagram_handle = ${handle}, instagram_url = ${instagramProfileUrl(handle)},
          influencer_name = ${influencerName}, updated_at = NOW()
      WHERE id = ${existing[0].id}
    `;
    await db.sql`UPDATE collab_terms SET fee = ${fee}, updated_at = NOW() WHERE collab_id = ${existing[0].id}`;
    await prepareSelfManagedStages(db, String(existing[0].id), campaign);
    await ensureStageLinks(db, [String(existing[0].id)], campaignId, auth.username);
    await recordInfluencerQuota(company, quotaRef);
    return { ok: true, input: raw, handle, collabId: String(existing[0].id) };
  }

  // campaign_collabs.application_id 는 지원서(campaign_applications)를 가리키는 NOT NULL 외래키다.
  // 리스트업과 같게 지원서 한 줄을 만들어 두고(source='tool'), 지원자 목록에는 올리지 않는다.
  const applicationId = `app_tool_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const appRows = (await db.sql`
    INSERT INTO campaign_applications (
      id, campaign_id, applicant_username, message, contact, portfolio_url,
      status, source, instagram_url, decided_by, decided_at
    ) VALUES (
      ${applicationId}, ${campaignId}, ${creatorUsername}, ${"브랜드가 직접 추가"}, ${""}, ${""},
      'accepted', 'tool', ${instagramProfileUrl(handle)}, ${auth.username}, NOW()
    )
    ON CONFLICT (campaign_id, applicant_username) DO UPDATE SET status = 'accepted', updated_at = NOW()
    RETURNING id
  `) as any[];

  const collab = await createCollabForApplication({
    db,
    campaignId,
    applicationId: String(appRows[0]?.id || applicationId),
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
        influencer_name = ${influencerName}, manager_username = '', updated_at = NOW()
    WHERE id = ${collab.id}
  `;
  await prepareSelfManagedStages(db, collab.id, campaign);
  await ensureStageLinks(db, [collab.id], campaignId, auth.username);
  await logCollabEvent(db, {
    collabId: collab.id,
    type: "influencer_added",
    actorRole: "brand",
    actorUsername: auth.username,
    summary: `@${handle} 추가`,
    payload: { handle },
  });
  await recordInfluencerQuota(company, quotaRef);
  return { ok: true, input: raw, handle, collabId: collab.id };
}

