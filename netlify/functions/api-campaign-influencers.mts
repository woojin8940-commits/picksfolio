import { getDatabase } from "@picks/netlify-database";
import type { Config, Context } from "@netlify/functions";
import { refreshCollabProfile, refreshStaleCollabProfiles } from "./_shared/instagram-discovery.mts";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { ownsCampaign } from "./_shared/campaign-owner.mts";
import { createCollabForApplication, logCollabEvent } from "./_shared/collab-workflow.mts";
import {
  externalCreatorUsername,
  instagramHandleFrom,
  instagramProfileUrl,
  isExternalCreator,
} from "./_shared/instagram-handle.mts";
import { ensureStageLinks, isLinkStage, prepareSelfManagedStages, rotateStageLink } from "./_shared/collab-link.mts";

/**
 * 캠페인 인플루언서 — 브랜드 · 대행사가 인스타 프로필 링크로 직접 추가한다(도구 모드).
 *
 *   GET    /api/campaign-influencers?campaignId=   추가한 인플루언서 목록
 *   POST   /api/campaign-influencers              { campaignId, profileUrl, name, fee }
 *   POST   /api/campaign-influencers              { campaignId, influencers: [{ profileUrl, name, fee }] }  여러 명(최대 50)
 *   POST   /api/campaign-influencers              { action: 'mark_all_paid', campaignId }  업로드 확인된 사람 일괄 지급 완료
 *   POST   /api/campaign-influencers              { action: 'rotate_link', collabId, stage }  링크 다시 만들기
 *   DELETE /api/campaign-influencers?collabId=     협업 취소(진행 기록은 남긴다)
 *
 * 목록에는 단계별 입력 링크(배송 · 기획안 · 영상 초안 · 업로드)의 토큰이 함께 온다.
 *
 * 인플루언서는 가입하지 않아도 된다. 회원이면(연동한 인스타 아이디가 같으면) 회원 계정으로
 * 묶어 MY 캠페인에도 보이게 하고, 아니면 'ig:<아이디>' 자리로 만든다. 협업은 처음부터
 * 브랜드가 운영하는 협업(self_managed)이라 담당자가 없다. 리스트업 · 선정 한도와 무관하다.
 */

const json = (body: unknown, status = 200) => Response.json(body, { status });
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/^biz\//, "");

async function loadOwnedCampaign(req: Request, db: any, campaignId: string, mark?: (name: string) => void) {
  const rows = (await db.sql`
    SELECT * FROM campaigns WHERE id = ${campaignId} AND deleted_at IS NULL LIMIT 1
  `) as any[];
  mark?.("db_campaign");
  const campaign = rows[0];
  if (!campaign) return { error: json({ error: "캠페인을 찾을 수 없어요." }, 404) };
  const auth = await requireAccountOwner(req, String(campaign.business_username || ""));
  if (!auth.ok) return { error: auth.response };
  if (!ownsCampaign(auth, campaign.owner_member)) {
    return { error: json({ error: "다른 담당자가 맡은 캠페인이에요.", code: "CAMPAIGN_NOT_ASSIGNED" }, 403) };
  }
  return { campaign, auth };
}


type AddResult = { ok: boolean; input: string; handle: string; collabId?: string; error?: string; status?: number };

/** 인플루언서 한 명을 캠페인에 넣는다. 프로필 조회는 하지 않는다(부르는 쪽이 뒤에서). */
async function addInfluencer(db: any, campaign: any, auth: any, input: any): Promise<AddResult> {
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
    await ensureStageLinks(db, String(existing[0].id), campaignId, auth.username);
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
  await ensureStageLinks(db, collab.id, campaignId, auth.username);
  await logCollabEvent(db, {
    collabId: collab.id,
    type: "influencer_added",
    actorRole: "brand",
    actorUsername: auth.username,
    summary: `@${handle} 추가`,
    payload: { handle },
  });
  return { ok: true, input: raw, handle, collabId: collab.id };
}

// 따뜻한 인스턴스에서는 DB 클라이언트를 다시 쓴다(요청마다 새 연결을 만들지 않는다).
let cachedDb: any = null;
const database = () => (cachedDb ??= getDatabase());

export default async (req: Request, context?: Context) => {
  const db = database();
  const url = new URL(req.url);

  try {
    if (req.method === "GET") {
      // 어디서 시간이 드는지 브라우저 개발자 도구(Server-Timing)로 볼 수 있게 남긴다.
      const marks: string[] = [];
      let last = Date.now();
      const mark = (name: string) => { const now = Date.now(); marks.push(`${name};dur=${now - last}`); last = now; };
      const campaignId = String(url.searchParams.get("campaignId") || "");
      if (!campaignId) return json({ error: "캠페인을 골라 주세요." }, 400);
      // DB 왕복이 한 번에 150ms 안팎이라 순서대로 기다리지 않는다. 캠페인 · 인플루언서 · 링크를 동시에
      // 묻고, 권한 확인이 끝난 뒤에만 결과를 쓴다(권한이 없으면 버린다).
      const rowsP: Promise<any[]> = Promise.resolve(db.sql`
        SELECT cc.id, cc.creator_username, cc.instagram_handle, cc.instagram_url, cc.status, cc.influencer_name,
               cc.ig_followers, cc.ig_follows, cc.ig_profile_image, cc.ig_lookup_status, cc.ig_recent_media,
               cc.current_stage_key, cc.upload_url, cc.created_at, cc.self_managed,
               COALESCE(ct.fee, 0) AS fee,
               ch.instagram_handle AS channel_handle, ch.profile_image
        FROM campaign_collabs cc
        LEFT JOIN collab_terms ct ON ct.collab_id = cc.id
        LEFT JOIN creator_channels ch ON ch.username = cc.creator_username
        WHERE cc.campaign_id = ${campaignId} AND cc.status <> 'cancelled'
        ORDER BY cc.created_at ASC
      `);
      const readLinks = (): Promise<any[]> => Promise.resolve(db.sql`
        SELECT collab_id, stage, token FROM collab_stage_links
        WHERE campaign_id = ${campaignId} AND revoked_at IS NULL
      `);
      const linksP = readLinks();
      rowsP.catch(() => {});
      linksP.catch(() => {});
      const owned = await loadOwnedCampaign(req, db, campaignId, mark);
      mark("auth");
      if ("error" in owned) return owned.error;
      const [rows, firstLinks] = await Promise.all([rowsP, linksP]);
      // 인스타 공개 프로필은 등록 때 받은 값을 쓴다. 등록 때 못 받은 줄만 뒤에서 다시 시도한다.
      const refresh = refreshStaleCollabProfiles(db, campaignId).catch(() => {});
      if (context?.waitUntil) context.waitUntil(refresh);
      // 링크가 아직 없는 협업(예전에 만든 것)만 채운 뒤 다시 읽는다.
      let linkRows = firstLinks;
      const withLinks = new Set(linkRows.map((l) => String(l.collab_id)));
      const missing = rows.filter((r) => r.self_managed === true && !withLinks.has(String(r.id)));
      for (const r of missing) await ensureStageLinks(db, String(r.id), campaignId, owned.auth.username);
      if (missing.length) linkRows = await readLinks();
      mark("rows_links");
      const linksOf = new Map<string, Record<string, string>>();
      for (const l of linkRows) {
        const m = linksOf.get(String(l.collab_id)) || {};
        m[String(l.stage)] = String(l.token);
        linksOf.set(String(l.collab_id), m);
      }
      return Response.json({
        influencers: rows.map((r) => {
          const handle = String(r.instagram_handle || r.channel_handle || "").replace(/^@/, "");
          return {
            collabId: r.id,
            handle,
            name: String(r.influencer_name || ""),
            profileUrl: r.instagram_url || instagramProfileUrl(handle),
            member: !isExternalCreator(r.creator_username),
            profileImage: String(r.profile_image || r.ig_profile_image || ""),
            followers: r.ig_followers === null || r.ig_followers === undefined ? null : Number(r.ig_followers),
            follows: r.ig_follows === null || r.ig_follows === undefined ? null : Number(r.ig_follows),
            /** ok · not_professional(개인 · 없는 계정) · unavailable · ''(아직 안 봄) */
            lookupStatus: String(r.ig_lookup_status || ""),
            /** 등록 시점의 최근 게시물(최대 3개). */
            recentMedia: (() => {
              let v: any = r.ig_recent_media;
              if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = []; } }
              return Array.isArray(v) ? v.slice(0, 3) : [];
            })(),
            fee: Math.max(0, Number(r.fee || 0)),
            currentStage: String(r.current_stage_key || ""),
            uploaded: !!String(r.upload_url || "").trim(),
            selfManaged: r.self_managed === true,
            links: linksOf.get(String(r.id)) || {},
            addedAt: r.created_at,
          };
        }),
      }, { headers: { "Server-Timing": [...marks, `driver;desc="${String(db.driver || "")}"`].join(", "), "Cache-Control": "no-store" } });
    }

    if (req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as any;

      // 캠페인 일괄 지급 완료 — 업로드 확인까지 끝났고 아직 지급 표시가 없는 사람 전부.
      if (body?.action === "mark_all_paid") {
        const campaignId = String(body?.campaignId || "");
        if (!campaignId) return json({ error: "캠페인을 골라 주세요." }, 400);
        const owned = await loadOwnedCampaign(req, db, campaignId);
        if ("error" in owned) return owned.error;
        const paid = (await db.sql`
          UPDATE campaign_collabs
          SET paid_at = NOW(), paid_by = ${owned.auth.username}, updated_at = NOW()
          WHERE campaign_id = ${campaignId}
            AND self_managed = TRUE
            AND status <> 'cancelled'
            AND upload_confirmed_at IS NOT NULL
            AND paid_at IS NULL
          RETURNING id
        `) as any[];
        for (const r of paid) {
          await logCollabEvent(db, {
            collabId: String(r.id),
            type: "payment_marked",
            actorRole: "brand",
            actorUsername: owned.auth.username,
            stageKey: "settlement",
            summary: "지급 완료(일괄)",
          });
        }
        return json({ success: true, count: paid.length });
      }

      if (body?.action === "rotate_link") {
        const collabId = String(body?.collabId || "");
        const stage = String(body?.stage || "");
        if (!collabId || !isLinkStage(stage)) return json({ error: "다시 만들 링크를 골라 주세요." }, 400);
        const rows = (await db.sql`
          SELECT id, campaign_id, self_managed FROM campaign_collabs WHERE id = ${collabId} LIMIT 1
        `) as any[];
        if (!rows[0]?.campaign_id) return json({ error: "협업을 찾을 수 없어요." }, 404);
        const owned = await loadOwnedCampaign(req, db, String(rows[0].campaign_id));
        if ("error" in owned) return owned.error;
        if (rows[0].self_managed !== true) return json({ error: "직접 추가한 인플루언서만 링크를 만들 수 있어요." }, 403);
        const token = await rotateStageLink(db, collabId, String(rows[0].campaign_id), stage, owned.auth.username);
        return json({ success: true, stage, token });
      }

      const campaignId = String(body?.campaignId || "");
      if (!campaignId) return json({ error: "캠페인을 골라 주세요." }, 400);
      const owned = await loadOwnedCampaign(req, db, campaignId);
      if ("error" in owned) return owned.error;
      const { campaign, auth } = owned;

      // 여러 명을 한 번에: { influencers: [{ profileUrl, name, fee }] }. 한 명이면 예전처럼 본문에 바로.
      const inputs: any[] = Array.isArray(body?.influencers)
        ? body.influencers.slice(0, 50)
        : [{ profileUrl: body?.profileUrl, name: body?.name, fee: body?.fee }];
      if (inputs.length === 0) return json({ error: "추가할 인플루언서를 넣어 주세요." }, 400);

      const results: AddResult[] = [];
      const seen = new Set<string>();
      for (const input of inputs) {
        const handle = instagramHandleFrom(input?.profileUrl);
        if (handle && seen.has(handle)) {
          results.push({ ok: false, input: String(input?.profileUrl || ""), handle, error: `@${handle} 님이 목록에 두 번 들어 있어요.` });
          continue;
        }
        if (handle) seen.add(handle);
        results.push(await addInfluencer(db, campaign, auth, input));
      }

      // 프로필 사진 · 팔로워 · 팔로잉은 응답을 기다리게 하지 않고 뒤에서 받는다(메타 조회 · 사진 복사가 몇 초 걸린다).
      const added = results.filter((r) => r.ok && r.collabId);
      if (added.length) {
        const lookup = (async () => {
          for (const r of added) {
            await refreshCollabProfile(db, String(r.collabId), String(r.handle), String(campaign.business_username || ""));
          }
        })().catch(() => {});
        if (context?.waitUntil) context.waitUntil(lookup);
        else await lookup;
      }

      if (!Array.isArray(body?.influencers)) {
        const r = results[0];
        if (!r.ok) return json({ error: r.error }, r.status || 400);
        return json({ success: true, collabId: r.collabId, handle: r.handle });
      }
      return json({
        success: true,
        added: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
        results: results.map((r) => ({ ok: r.ok, input: r.input, handle: r.handle, error: r.error || "" })),
      });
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
      if (row.self_managed !== true) return json({ error: "직접 추가한 인플루언서만 삭제할 수 있어요." }, 403);
      if (row.status === "cancelled") return json({ success: true });
      await db.sql`
        UPDATE campaign_collabs
        SET status = 'cancelled', cancelled_at = NOW(), cancel_reason = '브랜드가 캠페인에서 삭제',
            cancelled_by = ${owned.auth.username}, updated_at = NOW()
        WHERE id = ${collabId}
      `;
      await logCollabEvent(db, {
        collabId,
        type: "collab_cancelled",
        actorRole: "brand",
        actorUsername: owned.auth.username,
        summary: "캠페인에서 삭제",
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
