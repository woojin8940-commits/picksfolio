import { CAMPAIGN_TOOL_MODE } from "./_shared/campaign-tool-mode.mts";
import { skipShippingStage } from "./_shared/collab-link.mts";
import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { isRecruitClosed, todayInSeoul, withCampaignLock } from "./_shared/campaign-recruit.mts";
import { isOpenApplyMode, isRetiredRewardMode, normalizeRewardMode } from "./_shared/reward-mode.mts";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { checkCampaignRegistration, recordCampaignRegistration } from "./_shared/brand-quota.mts";
import { memberNames, ownerLabel, ownsCampaign, seatOf } from "./_shared/campaign-owner.mts";
import { scheduleFromBody, scheduleOf, scheduleOrderError } from "./_shared/campaign-schedule.mts";
import { applyScheduleToCollabs } from "./_shared/collab-workflow.mts";

/**
 * 조회 결과에 모집 마감 여부(recruit_closed)를 붙인다.
 * 브랜드가 직접 마감하지 않았더라도 종료일이 지난 캠페인은 지원을 받을 수 없으므로,
 * 화면에서 "마감"으로 표시할 수 있도록 계산해 준다.
 * (모집 인원이 다 차는 것은 마감 사유가 아니다 — 정원을 넘겨도 계속 지원받는다.)
 */
const withRecruitState = (rows: any[]) => {
  const today = todayInSeoul();
  return rows.map((c) => ({ ...c, recruit_closed: isRecruitClosed(c, today) }));
};

/**
 * 브리프에 들어오는 금액. "150,000원"처럼 사람이 적은 형태로 와도 숫자로 만든다 —
 * 숫자 컬럼에 문자열이 들어가면 저장 자체가 실패해서 캠페인 등록이 통째로 막힌다.
 */
const briefFee = (raw: unknown) => {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  const n = Number(digits);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
};

/**
 * 여러 개를 고르는 항목(연령대, 팔로워 규모, 스타일...)은 쉼표로 이어 한 칸에 넣는다.
 * 화면에서 배열로 보내도 되고 이미 이어진 문자열로 보내도 되게 받아 둔다 — 등록
 * 화면과 수정 화면이 서로 다른 모양으로 보내다가 조건이 통째로 사라지는 일을 막는다.
 */
const csv = (raw: unknown): string => {
  if (Array.isArray(raw)) return raw.map((v) => String(v).trim()).filter(Boolean).join(",");
  return String(raw ?? "").trim();
};

/**
 * 진행 방식·목록 노출 규칙은 _shared/reward-mode.mts 에 모아 두었다. 브랜드 화면의
 * 수락 권한도 같은 규칙을 보기 때문에, 여기서 따로 판단하지 않는다.
 */
const rewardMode = (raw: unknown): string => normalizeRewardMode(raw);

/**
 * 가이드라인 파일 목록. 브랜드가 올린 PDF·이미지의 주소만 모아 둔다.
 *
 * 화면이 보낸 것을 그대로 믿지 않고 필요한 칸만 뽑아 다시 만든다 — 이 값은 협업
 * 상세를 통해 인플루언서 화면까지 그대로 흘러가므로, 임의의 객체가 섞여 들어오면
 * 그쪽에서 무엇이 렌더링될지 알 수 없다.
 */
const guidelineFiles = (raw: unknown): string => {
  let value: any = raw;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return "[]"; }
  }
  if (!Array.isArray(value)) return "[]";
  const cleaned = value
    .filter((f) => f && typeof f === "object" && typeof f.url === "string" && /^https?:\/\//i.test(f.url))
    .slice(0, 20)
    .map((f: any) => ({
      url: String(f.url),
      name: String(f.name || "가이드라인").slice(0, 200),
      mimeType: String(f.mimeType || "").slice(0, 100),
      uploadedAt: String(f.uploadedAt || ""),
      uploadedBy: String(f.uploadedBy || "").slice(0, 100),
    }));
  return JSON.stringify(cleaned);
};

/**
 * 공개 목록에서 빼는 값. 공동구매 판매 수수료는 브랜드가 등록할 때 적어 두는
 * 희망 비율이고, 최종 비율은 담당자가 인플루언서와 이야기하며 정한다. 응답에
 * 남겨 두면 화면에서 지웠어도 값은 계속 내려가므로, 브랜드 자신의 관리 화면이
 * 아닌 조회에서는 응답 단계에서 떼어 낸다.
 */
// 수수료율은 담당자가 조율하던 시절에는 숨겼다. 브랜드가 직접 운영하는 어필리에이트(self_managed)는
// 인플루언서가 이 비율을 보고 지원하므로 그대로 보여 준다.
const stripPrivateFields = (rows: any[]) =>
  rows.map((row) => {
    if (row?.self_managed) return row;
    const { groupbuy_commission_rate: _rate, ...rest } = row;
    return rest;
  });

/**
 * 캠페인 담당자. 등록할 때마다 "이 캠페인에 대해 물어볼 사람"을 받는다.
 *
 * 계정에 적힌 가입자 연락처로는 부족했다. 대행사 계정 하나로 여러 브랜드를 올리거나
 * 가입한 사람이 이미 퇴사한 경우, 담당자가 전화를 걸면 이 캠페인을 모르는 사람이 받는다.
 *
 * 번호는 숫자만 남긴다. 화면에서는 하이픈을 넣어 보여 주지만, 저장 형태가 사람마다
 * 다르면(010-1234-5678 / 01012345678 / +82 10…) 같은 번호인지 비교할 수 없다.
 */
const contactName = (raw: unknown) => String(raw ?? "").trim().slice(0, 60);
const contactPhone = (raw: unknown) => String(raw ?? "").replace(/[^\d]/g, "").slice(0, 11);
const contactEmail = (raw: unknown) => String(raw ?? "").trim().slice(0, 200);

const optionalHttpUrl = (raw: unknown): string | null => {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  try {
    // 선택 항목이라 `coupang.com/...` 처럼 https:// 없이 적어도 받아 준다.
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
};

/**
 * 담당자 칸 검사. 자릿수는 9~11 로 본다 — 휴대폰(10~11)뿐 아니라 02 지역번호(9)로
 * 적는 브랜드가 있어서, 휴대폰만 허용하면 유효한 번호가 반려된다.
 *
 * 이메일도 함께 받는다. 계약서 · 세금계산서 · 정산 안내는 전화로 보낼 수 없는
 * 서류인데, 비워 두면 계정 이메일로 보내게 되고 대행사 계정에서는 이 캠페인을
 * 모르는 사람에게 간다. 주소 모양은 "@ 와 점이 있는가"까지만 본다 — 그 이상은
 * 실제로 보내 봐야 알 수 있고, 지나치게 깐깐한 정규식은 멀쩡한 주소를 반려한다.
 */
const contactError = (person: string, phone: string, email: string): string => {
  if (!person) return "캠페인 담당자 이름을 입력해 주세요.";
  if (!phone) return "캠페인 담당자 연락처를 입력해 주세요.";
  if (phone.length < 9 || phone.length > 11) return "담당자 연락처의 자릿수를 확인해 주세요.";
  if (!email) return "캠페인 담당자 이메일을 입력해 주세요.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "담당자 이메일 주소를 다시 확인해 주세요.";
  return "";
};

/**
 * 담당자 연락처를 응답에서 떼어 낸다.
 *
 * 이 함수의 존재 이유: GET 은 `c.*` 로 캠페인 행을 그대로 내려보내고, 같은 응답을
 * 인플루언서의 캠페인 탐색 화면도 읽는다. 컬럼을 추가한 것만으로 브랜드 담당자의
 * 이름과 휴대폰 번호가 캠페인을 구경하는 모든 사람에게 흘러가게 되므로, 계정 주인으로
 * 확인된 요청이 아니면 무조건 떼어 낸다(담당자는 별도 API 로 본다).
 */
const stripContact = (rows: any[]) =>
  rows.map(({ contact_person: _p, contact_phone: _ph, contact_email: _e, ...rest }) => rest);

/**
 * 요청한 사람이 그 브랜드 계정의 주인인지 확인한다. 조회는 원래 로그인 없이도
 * 되는 곳이라, 토큰이 없거나 남의 계정이면 조용히 false 를 돌려주고 연락처만 가린다
 * (401 로 막으면 로그인 안 한 사람의 캠페인 탐색이 통째로 멈춘다).
 */
/**
 * 회사 전체의 진행 예정 캠페인 요약(캠페인 메뉴의 "회사 전체 진행 예정" 탭 — 관리자 · 직원 모두).
 *
 * 다른 사람이 맡은 캠페인도 일정은 한눈에 봐야 하지만, 상세 · 연락처는 담당자의 일이다. 그래서
 * 캠페인명 · 담당자 · 업로드 기간과, 진행이 확정된 인플루언서(인스타그램 아이디 · 업로드 예정일 ·
 * 업로드 여부 · 단가)만 보낸다. 연락처는 싣지 않는다.
 */
/**
 * 캠페인 캘린더(캠페인 메뉴의 "캘린더" 탭).
 *
 *   mine     내가 맡은 캠페인의 모든 마감 — 기획안 · 영상 초안 · 수정본 · 업로드 · 정산
 *   company  회사 전체 캠페인의 업로드 기간만(캠페인 단위). 사람별 마감 · 미제출 목록은 싣지 않는다.
 *
 * 마감은 협업 단계(collab_stages.due_date)에서 온다. 수정 요청을 받은 단계는 다시 낼 날짜가
 * 그 단계의 마감이라 '수정본'으로 따로 찍는다. 정산은 캠페인 등록 때 정한 정산 예정일이다.
 * 아직 내지 않은 단계는 missing 목록으로 함께 보낸다(화면이 지남 · 3일 안 · 그 뒤로 묶는다).
 */
async function campaignCalendar(db: any, business: string, auth: any, scope: "mine" | "company") {
  const company = String(business || "").trim().toLowerCase().replace(/^biz\//, "");
  const campaignRows = (await db.sql`
    SELECT id, title, brand_name, owner_member, settle_due, status, upload_from, upload_to
    FROM campaigns
    WHERE LOWER(REPLACE(business_username, 'biz/', '')) = ${company}
      AND deleted_at IS NULL
      AND status IN ('active', 'inactive', 'pending_approval')
    ORDER BY created_at DESC
    LIMIT 300
  `) as any[];
  const campaigns = scope === "mine" ? campaignRows.filter((c) => ownsCampaign(auth, c.owner_member)) : campaignRows;
  const ids = campaigns.map((c) => String(c.id));
  if (!ids.length) return { events: [], missing: [] };

  // 회사 전체: 캠페인마다 업로드 기간을 하루씩 찍는다(사람별 일정 · 미제출 목록 없음).
  if (scope === "company") {
    const names = await memberNames(company);
    const day = (v: unknown) => {
      const d = String(v || "").slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "";
    };
    const events: any[] = [];
    for (const c of campaigns) {
      const from = day(c.upload_from);
      const to = day(c.upload_to) || from;
      if (!from) continue;
      const start = Date.parse(`${from}T00:00:00Z`);
      const end = Math.max(start, Date.parse(`${to}T00:00:00Z`));
      for (let t = start, n = 0; t <= end && n < 62; t += 86_400_000, n++) {
        events.push({
          date: new Date(t).toISOString().slice(0, 10),
          type: "upload",
          label: "업로드",
          stage: "upload",
          campaignId: String(c.id),
          campaignTitle: String(c.title || ""),
          ownerName: ownerLabel(c.owner_member, names),
          collabId: "",
          handle: "",
          profileImage: "",
          mine: ownsCampaign(auth, c.owner_member),
          done: false,
          submitted: false,
        });
      }
    }
    events.sort((a, b) => a.date.localeCompare(b.date) || a.campaignTitle.localeCompare(b.campaignTitle));
    return { events, missing: [] };
  }
  const campaignById = new Map(campaigns.map((c) => [String(c.id), c]));
  const mineIds = new Set(campaignRows.filter((c) => ownsCampaign(auth, c.owner_member)).map((c) => String(c.id)));

  const stageKeys = ["plan", "video", "upload"];
  const rows = (await db.sql`
    SELECT cc.id AS collab_id, cc.campaign_id, cc.creator_username, cc.instagram_handle, cc.self_managed,
           cc.paid_at, cc.upload_url, ch.instagram_handle AS channel_handle,
           COALESCE(NULLIF(ch.profile_image, ''), cc.ig_profile_image, '') AS profile_image,
           s.stage_key, s.status AS stage_status, s.due_date, s.title AS stage_title,
           ct.deliverable_spec
    FROM campaign_collabs cc
    JOIN collab_stages s ON s.collab_id = cc.id
    LEFT JOIN collab_terms ct ON ct.collab_id = cc.id
    LEFT JOIN creator_channels ch ON ch.username = LOWER(cc.creator_username)
    WHERE cc.campaign_id = ANY(${ids}::text[])
      AND cc.status <> 'cancelled' AND cc.cancelled_at IS NULL
      AND s.stage_key = ANY(${stageKeys}::text[])
      AND s.status <> 'skipped'
  `) as any[];

  const day = (v: unknown) => {
    const d = String(v || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "";
  };
  const handleOf = (r: any) =>
    String(r.instagram_handle || r.channel_handle || "").replace(/^@/, "") ||
    (String(r.creator_username || "").startsWith("ig:") ? String(r.creator_username).slice(3) : String(r.creator_username || ""));
  const LABEL: Record<string, string> = { plan: "기획안", video: "영상 초안", upload: "업로드", revision: "수정본", settle: "정산" };

  const events: any[] = [];
  const missing: any[] = [];
  const settleSeen = new Set<string>();
  for (const r of rows) {
    const campaign = campaignById.get(String(r.campaign_id));
    if (!campaign) continue;
    const base = {
      campaignId: String(r.campaign_id),
      campaignTitle: String(campaign.title || ""),
      collabId: String(r.collab_id),
      handle: handleOf(r),
      profileImage: String(r.profile_image || ""),
      mine: mineIds.has(String(r.campaign_id)),
    };
    const status = String(r.stage_status || "");
    const done = status === "done";
    const submitted = status === "submitted";
    const due = day(r.due_date);
    const type = status === "revision" ? "revision" : String(r.stage_key);
    if (due) {
      events.push({ ...base, date: due, type, label: LABEL[type] || String(r.stage_title || ""), stage: String(r.stage_key), done, submitted });
    }
    if (!done && !submitted && due) {
      missing.push({
        ...base,
        stage: String(r.stage_key),
        label: status === "revision" ? `${LABEL[String(r.stage_key)] || ""} 수정본` : LABEL[String(r.stage_key)] || "",
        due,
        revision: status === "revision",
      });
    }
    // 정산 예정일은 협업마다 한 번.
    if (!settleSeen.has(String(r.collab_id))) {
      settleSeen.add(String(r.collab_id));
      let spec: any = r.deliverable_spec;
      if (typeof spec === "string") {
        try { spec = JSON.parse(spec); } catch { spec = {}; }
      }
      const settle = day(spec?.settleDue) || day(campaign.settle_due);
      if (settle) {
        events.push({ ...base, date: settle, type: "settle", label: LABEL.settle, stage: "settlement", done: !!r.paid_at, submitted: false });
      }
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.campaignTitle.localeCompare(b.campaignTitle));
  missing.sort((a, b) => a.due.localeCompare(b.due));
  return { events, missing };
}

async function companyUpcoming(db: any, business: string) {
  const company = String(business || "").trim().toLowerCase().replace(/^biz\//, "");
  const today = todayInSeoul();
  const rows = (await db.sql`
    SELECT id, title, status, owner_member, start_date, end_date, upload_from, upload_to, created_at,
           thumbnail_url, brand_name, category, budget_krw
    FROM campaigns
    WHERE LOWER(REPLACE(business_username, 'biz/', '')) = ${company}
      AND deleted_at IS NULL
      AND status IN ('active', 'inactive', 'pending_approval')
    ORDER BY created_at DESC
    LIMIT 200
  `) as any[];
  const ids = rows.map((r) => String(r.id));
  const collabs = ids.length
    ? ((await db.sql`
        SELECT cc.id, cc.campaign_id, cc.creator_username, cc.status, cc.upload_url, cc.cancelled_at,
               ct.upload_due, COALESCE(NULLIF(cc.instagram_handle, ''), ch.instagram_handle) AS instagram_handle, ch.profile_image,
               -- 인플루언서 단가(브랜드가 내는 광고비). 캠페인 이력 · 정산 화면과 같은 규칙이다
               -- (명단에 적힌 광고비 + 2차 활용비, 명단이 없으면 확정 조건의 금액).
               CASE
                 WHEN COALESCE(cl.quoted_fee, 0) + COALESCE(cl.quoted_second_use_fee, 0) > 0
                   THEN COALESCE(cl.quoted_fee, 0) + COALESCE(cl.quoted_second_use_fee, 0)
                 WHEN cl.id IS NOT NULL THEN 0
                 ELSE COALESCE(ct.fee, 0)
               END AS fee
        FROM campaign_collabs cc
        LEFT JOIN collab_terms ct ON ct.collab_id = cc.id
        LEFT JOIN creator_channels ch ON ch.username = LOWER(cc.creator_username)
        LEFT JOIN LATERAL (
          SELECT l.id, l.quoted_fee, l.quoted_second_use_fee
          FROM campaign_listups l
          WHERE l.campaign_id = cc.campaign_id
            AND (l.collab_id = cc.id OR LOWER(l.influencer_username) = LOWER(cc.creator_username))
          ORDER BY (l.collab_id = cc.id) DESC NULLS LAST
          LIMIT 1
        ) cl ON TRUE
        WHERE cc.campaign_id = ANY(${ids})
          AND cc.cancelled_at IS NULL AND cc.status <> 'cancelled'
        ORDER BY cc.created_at ASC
      `) as any[])
    : [];
  const byCampaign = new Map<string, any[]>();
  for (const c of collabs) {
    const key = String(c.campaign_id);
    if (!byCampaign.has(key)) byCampaign.set(key, []);
    byCampaign.get(key)!.push(c);
  }
  const names = await memberNames(company);
  const day = (v: unknown) => String(v || "").split("T")[0];
  const campaigns = rows
    .map((r) => {
      const list = byCampaign.get(String(r.id)) || [];
      const influencers = list.map((c) => ({
        username: String(c.creator_username || ""),
        instagramHandle: String(c.instagram_handle || ""),
        profileImage: String(c.profile_image || ""),
        uploadDue: day(c.upload_due),
        feeKrw: Math.max(0, Math.round(Number(c.fee) || 0)),
        uploaded: Boolean(c.upload_url) || c.status === "completed",
      }));
      return {
        id: String(r.id),
        title: String(r.title || ""),
        status: String(r.status || ""),
        ownerMember: String(r.owner_member || ""),
        ownerName: ownerLabel(r.owner_member, names),
        thumbnailUrl: String(r.thumbnail_url || ""),
        brandName: String(r.brand_name || ""),
        category: String(r.category || ""),
        budgetKrw: Math.max(0, Math.round(Number(r.budget_krw) || 0)),
        uploadFrom: day(r.upload_from),
        uploadTo: day(r.upload_to),
        influencers,
      };
    })
    // 끝난 캠페인(업로드 기간이 지났고 남은 업로드가 없는 것)은 빼고 진행 예정 · 진행 중만 남긴다.
    .filter((c) => {
      const pending = c.influencers.some((i) => !i.uploaded);
      const periodOpen = !c.uploadTo || c.uploadTo >= today;
      return pending || periodOpen;
    })
    .sort((a, b) => {
      const next = (c: typeof a) =>
        c.influencers.filter((i) => !i.uploaded && i.uploadDue).map((i) => i.uploadDue).sort()[0] || c.uploadFrom || "9999-12-31";
      return next(a).localeCompare(next(b));
    });
  return { campaigns };
}


/**
 * 목록 페이지 나누기. 캠페인이 쌓이면 한 번에 다 내려보내는 것이 무의미해진다
 * (화면도 무한 스크롤이 아니라 페이지 버튼을 쓴다).
 *
 * SQL LIMIT/OFFSET 이 아니라 걸러 낸 뒤 자르는 이유: 공개 목록은 아래에서
 * recruit_closed 와 진행 방식으로 한 번 더 거른다. 이 두 조건은 SQL 로 표현되어
 * 있지 않아서, DB 에서 20개를 잘라 오면 그중 절반이 걸러져 페이지마다 개수가
 * 들쭉날쭉해지고 마지막 페이지가 비기도 한다. 총 개수(total)도 걸러 낸 다음
 * 세어야 화면의 "N개"와 페이지 수가 맞는다.
 */
const paginate = <T,>(rows: T[], pageRaw: string, limitRaw: string) => {
  const limit = Math.min(60, Math.max(1, Number(limitRaw) || 0));
  const total = rows.length;
  if (!limitRaw || !Number.isFinite(limit)) {
    return { rows, total, page: 1, limit: total, total_pages: 1 };
  }
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(totalPages, Math.max(1, Number(pageRaw) || 1));
  const start = (page - 1) * limit;
  return { rows: rows.slice(start, start + limit), total, page, limit, total_pages: totalPages };
};

export default async (req: Request) => {
  const db = getDatabase();
  const url = new URL(req.url);

  if (req.method === "GET") {
    try {
      const id = url.searchParams.get("id");

      if (id) {
        const result = await db.sql`
          SELECT c.*, COALESCE(ac.cnt, 0)::int as application_count
          FROM campaigns c
          LEFT JOIN LATERAL (SELECT COUNT(*) as cnt FROM campaign_applications WHERE campaign_id = c.id) ac ON TRUE
          WHERE c.id = ${id}
        `;
        if (result.length === 0) {
          return Response.json({ error: "Campaign not found" }, { status: 404 });
        }
        const one = withRecruitState(result);
        const owner = String((result[0] as any).business_username || "");
        const forOwner = url.searchParams.get("business") === owner;
        // 담당자 연락처는 파라미터가 아니라 토큰으로 확인된 주인에게만 남긴다.
        const ownerAuth = forOwner ? await requireAccountOwner(req, owner) : null;
        // 같은 회사여도 다른 담당자가 맡은 캠페인은 열지 않는다(캠페인 메뉴는 각자 맡은 것만).
        if (ownerAuth?.ok && !ownsCampaign(ownerAuth, (result[0] as any).owner_member)) {
          return Response.json({ error: "다른 담당자가 맡은 캠페인이에요.", code: "CAMPAIGN_NOT_ASSIGNED" }, { status: 403 });
        }
        const verified = !!ownerAuth?.ok;
        const shaped = verified ? one[0] : stripPrivateFields(one)[0];
        // 삭제한 캠페인은 이력으로만 남는다(DELETE 주석 참고). 브랜드 자신은 이력에서
        // 열어 볼 수 있어야 하지만, 남에게는 없는 캠페인이다 — 목록에서 내렸는데
        // 주소를 아는 사람에게 그대로 열리면 지원까지 들어온다.
        if ((result[0] as any).deleted_at && !verified) {
          return Response.json({ error: "Campaign not found" }, { status: 404 });
        }
        // 승인 전 · 반려된 캠페인도 주인 외에는 없는 캠페인이다. 반려 사유 · 담당자 등
        // 운영 정보가 그대로 실려 나간다.
        const unapproved = ["pending_approval", "admin_rejected"].includes(String((result[0] as any).status || ""));
        if (unapproved && !verified) {
          return Response.json({ error: "Campaign not found" }, { status: 404 });
        }
        return Response.json({ campaign: verified ? shaped : stripContact([shaped])[0] });
      }

      const type = url.searchParams.get("type") || "";
      const category = url.searchParams.get("category") || "";
      const business = url.searchParams.get("business") || "";
      const search = url.searchParams.get("search") || "";
      // 브랜드 관리 화면은 승인 대기·마감 등 모든 상태를 봐야 하므로, business 조회에는
      // status 조건을 걸지 않는다(명시로 넘긴 경우는 제외). 공개 목록은 기본 'active'.
      const statusParam = url.searchParams.get("status") || "";
      // 공개 목록에서는 승인을 거친 상태만 고를 수 있다. ?status=pending_approval 처럼
      // 넘기면 승인 전 · 반려된 캠페인(반려 사유 포함)이 누구에게나 열렸다.
      const publicStatus = statusParam === "inactive" ? "inactive" : "active";
      const status = business ? statusParam : publicStatus;
      const pattern = search ? `%${search}%` : "";

      let verifiedBusiness = false;
      let businessAuth: Awaited<ReturnType<typeof requireAccountOwner>> | null = null;
      if (business) {
        const auth = await requireAccountOwner(req, business);
        if (!auth.ok) return auth.response;
        verifiedBusiness = true;
        businessAuth = auth;
      }

      // 캠페인 캘린더. 내 캠페인은 모든 단계 마감, 회사 전체는 업로드 일정만.
      if (business && url.searchParams.get("view") === "calendar") {
        if (!businessAuth?.ok) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
        const scope = url.searchParams.get("scope") === "company" ? "company" : "mine";
        return Response.json(await campaignCalendar(db, business, businessAuth as any, scope), { headers: { "Cache-Control": "no-store" } });
      }

      // 회사 전체의 진행 예정 캠페인 요약(업로드 예정일 · 진행 예정 인플루언서만). 관리자 · 직원 모두 본다.
      if (business && url.searchParams.get("view") === "company_upcoming") {
        if (!businessAuth?.ok) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
        return Response.json(await companyUpcoming(db, business), { headers: { "Cache-Control": "no-store" } });
      }

      // 조건별로 쿼리를 복사하지 않고, 넘어오지 않은 조건은 빈 문자열로 비활성화한다.
      // (조건 조합이 늘어날 때마다 분기를 추가하다 보면 category+type 처럼 빠지는
      //  조합이 생긴다.)
      const result = await db.sql`
        WITH matching_campaigns AS (
          SELECT c.* FROM campaigns c
          WHERE c.deleted_at IS NULL
            AND (${business} = '' OR c.business_username = ${business})
            AND (${status} = '' OR c.status = ${status})
            AND (${type} = '' OR c.type = ${type})
            AND (${category} = '' OR c.category = ${category})
            AND (${pattern} = '' OR c.title ILIKE ${pattern} OR c.brand_name ILIKE ${pattern} OR c.description ILIKE ${pattern})
        ),
        application_counts AS (
          SELECT a.campaign_id, COUNT(*) AS cnt
          FROM campaign_applications a
          JOIN matching_campaigns c ON c.id = a.campaign_id
          GROUP BY a.campaign_id
        )
        SELECT c.*, COALESCE(ac.cnt, 0)::int AS application_count
        FROM matching_campaigns c
        LEFT JOIN application_counts ac ON ac.campaign_id = c.id
        ORDER BY c.created_at DESC
      `;

      // 브랜드 관리 화면은 각자 맡은 캠페인만(관리자는 관리자 담당, 직원은 자기 담당).
      const scoped = businessAuth?.ok
        ? (result as any[]).filter((c) => ownsCampaign(businessAuth as any, c.owner_member))
        : (result as any[]);
      const campaigns = withRecruitState(scoped);
      const pageParam = url.searchParams.get("page") || "";
      const limitParam = url.searchParams.get("limit") || "";

      // 공개 목록(브랜드 자신의 관리 화면이 아닌 경우)에서는 모집이 끝난 캠페인을
      // 제외한다. 브랜드가 "마감"을 누르지 않았더라도 종료일이 지난 캠페인은
      // 지원할 수 없어, 노출해 봐야 막다른 길이기 때문이다.
      // 진행 방식으로도 한 번 더 거른다 — 광고비 지급형은 지원을 받는 캠페인이 아니라
      // 담당자가 후보를 리스트업하는 캠페인이다(_shared/reward-mode.mts 주석 참고).
      // 브랜드 관리 화면(business 파라미터)에서는 마감된 캠페인도, 광고비 지급형도
      // 그대로 보여 준다 — 수정·재개·삭제해야 하므로.
      if (!business) {
        const open = campaigns.filter((c) => !c.recruit_closed && isOpenApplyMode(c.reward_mode) && !isRetiredRewardMode(c.reward_mode));
        const paged = paginate(stripContact(stripPrivateFields(open)), pageParam, limitParam);
        return Response.json({
          campaigns: paged.rows,
          total: paged.total,
          page: paged.page,
          limit: paged.limit,
          total_pages: paged.total_pages,
        }, { headers: { "Cache-Control": "no-store" } });
      }

      // 브랜드 자신의 관리 화면. 로그인이 확인되면 담당자 연락처까지 내려보낸다 —
      // 수정 화면이 이미 적어 둔 담당자를 되읽어야 하기 때문이다.
      const paged = paginate(verifiedBusiness ? campaigns : stripContact(campaigns), pageParam, limitParam);
      return Response.json({
        campaigns: paged.rows,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
        total_pages: paged.total_pages,
      }, { headers: { "Cache-Control": "no-store" } });
    } catch (err: any) {
      return Response.json({ error: err?.message || "서버 오류" }, { status: 500 });
    }
  }

  if (req.method === "POST") {
    try {
      const body = await req.json();
      if (!body.business_username || !body.type || !body.title) {
        return Response.json({ error: "필수 항목을 입력해 주세요." }, { status: 400 });
      }

      // 남의 브랜드 이름으로 캠페인을 올릴 수 없도록 계정 주인인지 확인한다.
      const auth = await requireAccountOwner(req, String(body.business_username));
      if (!auth.ok) return auth.response;

      // 캠페인 등록은 멤버십 회원만(미구독 · 미납 · 이번 달 캠페인 한도 소진이면 막는다).
      const membership = await checkCampaignRegistration(String(body.business_username));
      if (!membership.ok) {
        return Response.json({ error: membership.error, code: membership.code }, { status: membership.status });
      }

      // 제품 협찬형은 새로 받지 않는다. 어필리에이트(groupbuy)는 받는다.
      if (isRetiredRewardMode(body.reward_mode)) {
        return Response.json({ error: "광고 캠페인 또는 어필리에이트로 등록해 주세요." }, { status: 400 });
      }

      // 담당자 이름 · 연락처는 등록할 때마다 받는다. 화면에서도 막지만 서버에서
      // 한 번 더 본다 — 이 값이 비면 담당자는 다시 "누구에게 전화하나"로 돌아간다.
      // 도구 모드에서는 픽스폴리오 담당자가 없으니 연락처 · 상품 링크를 받지 않아도 된다.
      const person = contactName(body.contact_person);
      const phone = contactPhone(body.contact_phone);
      const email = contactEmail(body.contact_email);
      const contactErr = CAMPAIGN_TOOL_MODE ? "" : contactError(person, phone, email);
      if (contactErr) return Response.json({ error: contactErr }, { status: 400 });
      const productUrl = optionalHttpUrl(body.product_url);
      if (productUrl === null) {
        return Response.json({ error: "제품 URL을 확인해 주세요." }, { status: 400 });
      }
      // 새로 등록하는 캠페인은 상품 링크가 필수다. 담당자가 운영 콘솔에서 이 링크로
      // 상품을 확인하고 조건을 조율한다.
      if (!productUrl && !CAMPAIGN_TOOL_MODE) {
        return Response.json({ error: "제품 URL(상품 링크)을 입력해 주세요." }, { status: 400 });
      }

      // 진행 일정(기획안 · 영상 초안 · 정산). 업로드 기간과 함께 순서를 먼저 확인한다.
      const sched = scheduleFromBody(body);
      if (sched.error) return Response.json({ error: sched.error }, { status: 400 });
      const orderError = scheduleOrderError(scheduleOf({ ...sched.values, upload_from: body.upload_from, upload_to: body.upload_to }));
      if (orderError) return Response.json({ error: orderError }, { status: 400 });

      if (CAMPAIGN_TOOL_MODE && normalizeRewardMode(body.reward_mode) === "groupbuy" && guidelineFiles(body.detail_images) === "[]") {
        return Response.json({ error: "상품 상세페이지 이미지를 올려 주세요." }, { status: 400 });
      }

      const id = `camp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      // 광고 목적(ad_objective)은 || 가 아니라 ?? 로 받는다. 지원을 받아 고르는 방식
      // (제품 협찬형·공동구매)에는 광고 목적이 없어서 빈 문자열로 오는데, || 로 접으면
      // 고르지도 않은 '인지도'가 저장되고 담당자 화면에 조건으로 뜬다.
      await db.sql`
        INSERT INTO campaigns (
          id, business_username, type, title, description, brand_name, thumbnail_url, category,
          reward_type, reward_amount, requirements, max_applicants, start_date, end_date, status,
          product_name, product_url, upload_channel, content_format, video_concept,
          guideline_url, guideline_note, guideline_files, second_use_fee, second_use_note, upload_from, upload_to,
          package_tier, reward_mode, tier_counts,
          product_provide, ad_objective, budget_krw, seeding_count, groupbuy_commission_rate,
          groupbuy_product_price, groupbuy_sale_price, fast_track,
          influencer_gender, influencer_ages, sns_category, follower_tiers, min_views,
          influencer_styles, exclude_keywords, target_audience,
          contact_person, contact_phone, contact_email, owner_member, wanted_influencers
        )
        VALUES (
          ${id}, ${body.business_username}, ${body.type}, ${body.title}, ${body.description || ""},
          ${body.brand_name || ""}, ${body.thumbnail_url || ""}, ${body.category || ""},
          ${body.reward_type || ""}, ${body.reward_amount || ""}, ${body.requirements || ""},
          ${body.max_applicants || 0}, ${body.start_date || null}, ${body.end_date || null}, ${CAMPAIGN_TOOL_MODE ? 'active' : 'pending_approval'},
          ${body.product_name || ""}, ${productUrl}, ${body.upload_channel || ""},
          ${body.content_format || ""}, ${body.video_concept || ""},
          ${body.guideline_url || ""}, ${body.guideline_note || ""}, ${guidelineFiles(body.guideline_files)}::jsonb,
          ${briefFee(body.second_use_fee)}, ${body.second_use_note || ""},
          ${body.upload_from || ""}, ${body.upload_to || ""},
          ${body.package_tier || "full"},
          ${rewardMode(body.reward_mode)}, ${body.tier_counts || ""},
          ${body.product_provide || "provide"},
          ${body.ad_objective ?? "awareness"}, ${briefFee(body.budget_krw)},
          ${briefFee(body.seeding_count)}, ${briefFee(body.groupbuy_commission_rate)},
          ${briefFee(body.groupbuy_product_price)}, ${briefFee(body.groupbuy_sale_price)},
          ${Boolean(body.fast_track)},
          ${body.influencer_gender || ""}, ${csv(body.influencer_ages)},
          ${body.sns_category || ""}, ${csv(body.follower_tiers)}, ${briefFee(body.min_views)},
          ${csv(body.influencer_styles)}, ${csv(body.exclude_keywords)},
          ${body.target_audience || ""},
          ${person}, ${phone}, ${email}, ${seatOf(auth)}, ${String(body.wanted_influencers ?? "").trim().slice(0, 1000)}
        )
      `;
      await db.sql`
        UPDATE campaigns SET
          plan_due = ${sched.values.plan_due ?? ""},
          video_due = ${sched.values.video_due ?? ""},
          settle_due = ${sched.values.settle_due ?? ""},
          plan_required = ${sched.values.plan_required ?? true},
          video_required = ${sched.values.video_required ?? true},
          shipping_required = ${sched.values.shipping_required ?? true},
          self_managed = ${CAMPAIGN_TOOL_MODE},
          admin_approved_at = CASE WHEN ${CAMPAIGN_TOOL_MODE} THEN NOW() ELSE admin_approved_at END
        WHERE id = ${id}
      `;
      // 어필리에이트 상세페이지 이미지(도구 모드 어필리에이트는 필수 — 화면에서도 막는다).
      if (body.detail_images !== undefined) {
        await db.sql`UPDATE campaigns SET detail_images = ${guidelineFiles(body.detail_images)}::jsonb WHERE id = ${id}`;
      }
      // 이번 결제 주기의 캠페인 1건을 쓴다(멤버십 한도).
      await recordCampaignRegistration(String(body.business_username), String(id));

      return Response.json({ success: true, id });
    } catch (err: any) {
      return Response.json({ error: err?.message || "캠페인 생성 실패" }, { status: 500 });
    }
  }

  if (req.method === "PATCH") {
    try {
      const body = await req.json();
      const { id, ...updates } = body;
      if (!id) {
        return Response.json({ error: "캠페인 ID가 필요합니다." }, { status: 400 });
      }

      return await withCampaignLock(db, String(id), async (db) => {
      const existing = await db.sql`SELECT * FROM campaigns WHERE id = ${id}`;
      if (existing.length === 0) {
        return Response.json({ error: "캠페인을 찾을 수 없습니다." }, { status: 404 });
      }

      const c = existing[0] as Record<string, any>;
      if (c.deleted_at) return Response.json({ error: "삭제된 캠페인입니다." }, { status: 409 });
      // 이미 그 방식으로 등록된 지난 캠페인을 고치는 것(마감 · 문구 수정)은 막지 않는다 — 다른 방식에서 바꿔 들어가는 것만 막는다.
      const switchingToRetired = updates.reward_mode !== undefined
        && isRetiredRewardMode(updates.reward_mode)
        && normalizeRewardMode(updates.reward_mode) !== normalizeRewardMode(c.reward_mode);
      if (switchingToRetired) {
        return Response.json({ error: "광고 캠페인 또는 어필리에이트로 등록해 주세요." }, { status: 400 });
      }

      // 캠페인 ID 만 알면 남의 캠페인을 고칠 수 있었다. 등록한 브랜드(또는 관리자)만
      // 수정할 수 있도록 확인한다.
      const auth = await requireAccountOwner(req, String(c.business_username || ""));
      if (!auth.ok) return auth.response;

      if (!ownsCampaign(auth, c.owner_member)) {
        return Response.json({ error: "다른 담당자가 맡은 캠페인은 고칠 수 없어요.", code: "CAMPAIGN_NOT_ASSIGNED" }, { status: 403 });
      }
      const productUrl = updates.product_url === undefined
        ? String(c.product_url || "")
        : optionalHttpUrl(updates.product_url);
      if (productUrl === null) {
        return Response.json({ error: "제품 URL을 확인해 주세요." }, { status: 400 });
      }
      // 이미 있는 링크를 지우는 수정은 받지 않는다. 링크 없이 등록된 예전 캠페인은
      // 링크를 보내지 않는 수정(상태 변경 등)이 그대로 통과한다.
      if (updates.product_url !== undefined && !productUrl) {
        return Response.json({ error: "제품 URL(상품 링크)을 입력해 주세요." }, { status: 400 });
      }

      /**
       * 담당자 칸의 수정 규칙.
       *
       * 빈 값이 오면 지우지 않고 기존 값을 유지한다. 이 API 는 마감 토글 · 가이드
       * 파일 저장처럼 몇 칸만 보내는 PATCH 도 받기 때문에, 안 보낸 것을 "지움"으로
       * 읽으면 그 호출들이 담당자 연락처를 조용히 비운다.
       *
       * 대신 값을 적어 보냈는데 번호 자릿수가 안 맞으면 막는다 — 잘못된 번호가
       * 저장되면 담당자는 없는 번호로 전화를 건다.
       */
      const nextPerson = contactName(updates.contact_person) || contactName(c.contact_person);
      const nextPhone = contactPhone(updates.contact_phone) || contactPhone(c.contact_phone);
      const askedPhone = contactPhone(updates.contact_phone);
      if (askedPhone && (askedPhone.length < 9 || askedPhone.length > 11)) {
        return Response.json({ error: "담당자 연락처의 자릿수를 확인해 주세요." }, { status: 400 });
      }

      let newStatus = updates.status ?? c.status;
      if (updates.status !== undefined && (typeof updates.status !== 'string' || !['active', 'inactive'].includes(updates.status))) {
        return Response.json({ error: "잘못된 모집 상태입니다." }, { status: 400 });
      }
      if (!['active', 'inactive', 'pending_approval', 'admin_rejected'].includes(String(c.status))) {
        return Response.json({ error: "캠페인 상태를 확인할 수 없습니다. 관리자에게 문의해 주세요." }, { status: 409 });
      }
      const workflowChanged =
        rewardMode(updates.reward_mode === undefined ? c.reward_mode : updates.reward_mode) !== rewardMode(c.reward_mode) ||
        (updates.type != null && String(updates.type) !== String(c.type || '')) ||
        (updates.reward_type != null && String(updates.reward_type) !== String(c.reward_type || ''));
      if (workflowChanged) {
        const ongoing = await db.sql`
          SELECT 1 FROM campaign_collabs WHERE campaign_id = ${id} AND status <> 'cancelled'
          UNION ALL
          SELECT 1 FROM campaign_applications WHERE campaign_id = ${id} AND status = 'accepted'
          LIMIT 1
        `;
        if (ongoing.length) return Response.json({ error: "선정되거나 진행 중인 협업이 있어 보상·진행 방식을 변경할 수 없습니다." }, { status: 409 });
      }
      const numericFields = new Set(['budget_krw', 'second_use_fee', 'seeding_count', 'groupbuy_commission_rate', 'groupbuy_product_price', 'groupbuy_sale_price', 'min_views']);
      const csvFields = new Set(['influencer_ages', 'follower_tiers', 'influencer_styles', 'exclude_keywords']);
      const materialFields = ['title', 'type', 'description', 'brand_name', 'thumbnail_url', 'category', 'reward_type', 'reward_amount', 'requirements', 'max_applicants', 'product_name', 'product_url', 'upload_channel', 'content_format', 'video_concept', 'second_use_fee', 'second_use_note', 'package_tier', 'reward_mode', 'product_provide', 'ad_objective', 'budget_krw', 'seeding_count', 'groupbuy_commission_rate', 'groupbuy_product_price', 'groupbuy_sale_price', 'fast_track', 'influencer_gender', 'influencer_ages', 'sns_category', 'follower_tiers', 'min_views', 'influencer_styles', 'exclude_keywords', 'target_audience', 'tier_counts', 'upload_from', 'upload_to'];
      for (const key of materialFields) {
        const value = updates[key];
        if (value === undefined || value === null) continue;
        const valid = key === 'fast_track' ? typeof value === 'boolean'
          : key === 'max_applicants' ? ['string', 'number'].includes(typeof value) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 2147483647
          : numericFields.has(key) || key === 'reward_amount' ? ['string', 'number'].includes(typeof value)
          : csvFields.has(key) ? typeof value === 'string' || (Array.isArray(value) && value.every(item => ['string', 'number'].includes(typeof item)))
          : typeof value === 'string';
        if (!valid) return Response.json({ error: "캠페인 입력 형식을 확인해 주세요." }, { status: 400 });
      }
      const materialChanged = materialFields.some(key => {
        if (updates[key] === undefined) return false;
        if (key === 'product_url') return productUrl !== String(c.product_url || '');
        if (key === 'reward_mode') return rewardMode(updates[key]) !== rewardMode(c[key]);
        if (numericFields.has(key)) return briefFee(updates[key]) !== briefFee(c[key]);
        if (key === 'max_applicants') return Number(updates[key] ?? c[key] ?? 0) !== Number(c[key] || 0);
        if (key === 'fast_track') return Boolean(updates[key]) !== Boolean(c[key]);
        if (csvFields.has(key)) return csv(updates[key]) !== csv(c[key]);
        if (key === 'tier_counts') return String(updates[key] || '') !== String(c[key] || '');
        if (updates[key] === null) return false;
        return String(updates[key]) !== String(c[key] ?? '');
      });
      // 도구 모드(브랜드가 직접 운영하는 캠페인)는 고쳐도 다시 승인받지 않는다.
      const requiresApproval = !CAMPAIGN_TOOL_MODE && c.self_managed !== true && (materialChanged || workflowChanged) && ['active', 'inactive', 'admin_rejected'].includes(String(c.status));
      if (requiresApproval) newStatus = 'pending_approval';
      else if (c.status === 'pending_approval' || c.status === 'admin_rejected') newStatus = c.status;
      if (newStatus === 'active' && updates.status === 'active' && isRecruitClosed({ end_date: updates.end_date ?? c.end_date })) {
        return Response.json({ error: "모집 종료일이 지났습니다. 새 모집 종료일을 먼저 설정해 주세요." }, { status: 409 });
      }

      await db.sql`
        UPDATE campaigns
        SET title = ${updates.title ?? c.title},
            type = ${updates.type ?? c.type},
            description = ${updates.description ?? c.description},
            brand_name = ${updates.brand_name ?? c.brand_name},
            thumbnail_url = ${updates.thumbnail_url ?? c.thumbnail_url},
            category = ${updates.category ?? c.category},
            reward_type = ${updates.reward_type ?? c.reward_type},
            reward_amount = ${updates.reward_amount ?? c.reward_amount},
            requirements = ${updates.requirements ?? c.requirements},
            max_applicants = ${updates.max_applicants ?? c.max_applicants},
            start_date = ${updates.start_date ?? c.start_date},
            end_date = ${updates.end_date ?? c.end_date},
            product_name = ${updates.product_name ?? c.product_name ?? ""},
            product_url = ${productUrl},
            upload_channel = ${updates.upload_channel ?? c.upload_channel ?? ""},
            content_format = ${updates.content_format ?? c.content_format ?? ""},
            video_concept = ${updates.video_concept ?? c.video_concept ?? ""},
            guideline_url = ${updates.guideline_url ?? c.guideline_url ?? ""},
            guideline_note = ${updates.guideline_note ?? c.guideline_note ?? ""},
            guideline_files = ${updates.guideline_files === undefined ? (typeof c.guideline_files === "string" ? c.guideline_files : JSON.stringify(c.guideline_files ?? [])) : guidelineFiles(updates.guideline_files)}::jsonb,
            detail_images = ${updates.detail_images === undefined ? (typeof c.detail_images === "string" ? c.detail_images : JSON.stringify(c.detail_images ?? [])) : guidelineFiles(updates.detail_images)}::jsonb,
            second_use_fee = ${updates.second_use_fee === undefined ? Number(c.second_use_fee || 0) : briefFee(updates.second_use_fee)},
            second_use_note = ${updates.second_use_note ?? c.second_use_note ?? ""},
            upload_from = ${updates.upload_from ?? c.upload_from ?? ""},
            upload_to = ${updates.upload_to ?? c.upload_to ?? ""},
            package_tier = ${updates.package_tier ?? c.package_tier ?? "full"},
            reward_mode = ${updates.reward_mode === undefined ? rewardMode(c.reward_mode) : rewardMode(updates.reward_mode)},
            tier_counts = ${updates.tier_counts === undefined ? (c.tier_counts ?? "") : String(updates.tier_counts || "")},
            product_provide = ${updates.product_provide ?? c.product_provide ?? "provide"},
            ad_objective = ${updates.ad_objective ?? c.ad_objective ?? "awareness"},
            budget_krw = ${updates.budget_krw === undefined ? Number(c.budget_krw || 0) : briefFee(updates.budget_krw)},
            seeding_count = ${updates.seeding_count === undefined ? Number(c.seeding_count || 0) : briefFee(updates.seeding_count)},
            groupbuy_commission_rate = ${updates.groupbuy_commission_rate === undefined ? Number(c.groupbuy_commission_rate || 0) : briefFee(updates.groupbuy_commission_rate)},
            groupbuy_product_price = ${updates.groupbuy_product_price === undefined ? Number(c.groupbuy_product_price || 0) : briefFee(updates.groupbuy_product_price)},
            groupbuy_sale_price = ${updates.groupbuy_sale_price === undefined ? Number(c.groupbuy_sale_price || 0) : briefFee(updates.groupbuy_sale_price)},
            fast_track = ${updates.fast_track === undefined ? Boolean(c.fast_track) : Boolean(updates.fast_track)},
            influencer_gender = ${updates.influencer_gender ?? c.influencer_gender ?? ""},
            influencer_ages = ${updates.influencer_ages === undefined ? (c.influencer_ages ?? "") : csv(updates.influencer_ages)},
            sns_category = ${updates.sns_category ?? c.sns_category ?? ""},
            follower_tiers = ${updates.follower_tiers === undefined ? (c.follower_tiers ?? "") : csv(updates.follower_tiers)},
            min_views = ${updates.min_views === undefined ? Number(c.min_views || 0) : briefFee(updates.min_views)},
            influencer_styles = ${updates.influencer_styles === undefined ? (c.influencer_styles ?? "") : csv(updates.influencer_styles)},
            exclude_keywords = ${updates.exclude_keywords === undefined ? (c.exclude_keywords ?? "") : csv(updates.exclude_keywords)},
            target_audience = ${updates.target_audience ?? c.target_audience ?? ""},
            wanted_influencers = ${updates.wanted_influencers === undefined ? (c.wanted_influencers ?? "") : String(updates.wanted_influencers ?? "").trim().slice(0, 1000)},
            contact_person = ${nextPerson},
            contact_phone = ${nextPhone},
            contact_email = ${contactEmail(updates.contact_email) || contactEmail(c.contact_email)},
            status = ${newStatus},
            admin_approved_at = CASE WHEN ${requiresApproval} THEN NULL ELSE admin_approved_at END,
            updated_at = NOW()
        WHERE id = ${id}
      `;

      // 진행 일정. 승인 여부와 상관없는 운영 정보라 본문 수정과 따로 저장한다.
      const sched = scheduleFromBody(updates);
      if (sched.error) return Response.json({ error: sched.error }, { status: 400 });
      if (Object.keys(sched.values).length || updates.upload_from !== undefined || updates.upload_to !== undefined) {
        const before = scheduleOf(c);
        const after = scheduleOf({ ...c, ...sched.values, upload_from: updates.upload_from ?? c.upload_from, upload_to: updates.upload_to ?? c.upload_to });
        const orderError = scheduleOrderError(after);
        if (orderError) return Response.json({ error: orderError }, { status: 400 });
        await db.sql`
          UPDATE campaigns SET
            plan_due = ${after.planDue},
            video_due = ${after.videoDue},
            settle_due = ${after.settleDue},
            plan_required = ${after.planRequired},
            video_required = ${after.videoRequired},
            shipping_required = ${after.shippingRequired},
            updated_at = NOW()
          WHERE id = ${id}
        `;
        await applyScheduleToCollabs(db, String(id), before, after);
        // 배송 없음으로 바꾸면 아직 배송 중인 인플루언서도 배송을 건너뛰고 기획안부터 간다.
        if (before.shippingRequired && !after.shippingRequired) {
          const rows = (await db.sql`
            SELECT id FROM campaign_collabs WHERE campaign_id = ${id} AND status = 'in_progress'
          `) as any[];
          for (const r of rows) await skipShippingStage(db, String(r.id));
        }
      }

      return Response.json({ success: true, status: newStatus, requiresApproval });
      });
    } catch (err: any) {
      return Response.json({ error: err?.message || "캠페인 수정 실패" }, { status: 500 });
    }
  }

  if (req.method === "DELETE") {
    try {
      const id = url.searchParams.get("id");
      if (!id) {
        return Response.json({ error: "캠페인 ID가 필요합니다." }, { status: 400 });
      }

      return await withCampaignLock(db, String(id), async (db) => {
      const existing = await db.sql`SELECT id, business_username, status, end_date, deleted_at, owner_member FROM campaigns WHERE id = ${id}`;
      if (existing.length === 0) {
        return Response.json({ error: "캠페인을 찾을 수 없습니다." }, { status: 404 });
      }

      // 예전에는 business 쿼리 파라미터를 넘겼을 때만 소유자를 확인해서, 파라미터를
      // 빼면 누구나 남의 캠페인을 지울 수 있었다. 이제 토큰으로 확인한다.
      const auth = await requireAccountOwner(req, String((existing[0] as any).business_username || ""));
      if (!auth.ok) return auth.response;
      if (!ownsCampaign(auth, (existing[0] as any).owner_member)) {
        return Response.json({ error: "다른 담당자가 맡은 캠페인은 삭제할 수 없어요.", code: "CAMPAIGN_NOT_ASSIGNED" }, { status: 403 });
      }

      const campaign = existing[0] as any;
      if (!campaign.deleted_at && campaign.status !== 'inactive' && campaign.status !== 'admin_rejected' &&
          !(campaign.status === 'active' && isRecruitClosed(campaign))) {
        return Response.json({ error: "모집을 마감한 뒤 삭제해 주세요." }, { status: 409 });
      }

      /**
       * 삭제는 "목록에서 내린다"까지다. 행은 지우지 않는다.
       *
       * 예전에는 캠페인과 함께 협업(campaign_collabs)·지원서(campaign_applications)를
       * 통째로 지웠다. 그런데 브랜드의 '캠페인 이력' 메뉴는 그 세 표를 읽어 지난
       * 집행과 성과를 보여 주는 화면이다 — 끝난 캠페인을 협업 메뉴에서 정리하면
       * 이력에서도 같이 사라졌고, 이미 쓴 광고비와 올라간 콘텐츠 기록이 없어졌다.
       * 이력은 기록이니 지워지면 안 된다.
       *
       * 그래서 시각 하나만 남긴다. 목록·공개 상세·담당자 화면은 이 값이 있는 행을
       * 건너뛰고(deleted_at IS NULL), 이력 API 는 그대로 읽는다.
       */
      await db.sql`UPDATE campaigns SET deleted_at = NOW(), updated_at = NOW() WHERE id = ${id}`;

      return Response.json({ success: true });
      });
    } catch (err: any) {
      return Response.json({ error: err?.message || "캠페인 삭제 실패" }, { status: 500 });
    }
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: "/api/campaigns",
};
