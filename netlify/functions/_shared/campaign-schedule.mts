/**
 * 캠페인 진행 일정 — 등록 화면에서 브랜드가 정한 단계별 날짜.
 *
 * 협업이 생길 때 이 날짜가 단계 마감일이 되고, 캘린더 · 미제출 목록이 이 마감일을 읽는다.
 * 날짜가 비어 있는 단계는 예전처럼 "협업 시작 + n일"로 계산한다(collab-workflow.mts).
 */

export type CampaignSchedule = {
  planDue: string;
  videoDue: string;
  uploadFrom: string;
  uploadTo: string;
  /** 업로드 마감. 기간의 끝(upload_to), 없으면 시작일. */
  uploadDue: string;
  settleDue: string;
  planRequired: boolean;
  videoRequired: boolean;
  /** 제품 배송 단계가 있는지. 끄면 배송을 건너뛰고 기획안부터. */
  shippingRequired: boolean;
};

export const dayKey = (raw: unknown): string => {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${raw.getFullYear()}-${pad(raw.getMonth() + 1)}-${pad(raw.getDate())}`;
  }
  const text = String(raw ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
};

/** 캠페인 행(campaigns.*)에서 일정만 꺼낸다. 칸이 없던 예전 행은 기본값으로 읽는다. */
export function scheduleOf(row: any): CampaignSchedule {
  const uploadFrom = dayKey(row?.upload_from);
  const uploadTo = dayKey(row?.upload_to);
  return {
    planDue: dayKey(row?.plan_due),
    videoDue: dayKey(row?.video_due),
    uploadFrom,
    uploadTo,
    uploadDue: uploadTo || uploadFrom,
    settleDue: dayKey(row?.settle_due),
    planRequired: row?.plan_required !== false,
    videoRequired: row?.video_required !== false,
    shippingRequired: row?.shipping_required !== false,
  };
}

/**
 * 요청 본문에서 일정 칸을 읽는다. 보내지 않은 칸은 undefined 로 남겨 수정 때 기존 값을 지킨다.
 * 날짜 순서는 화면이 먼저 막지만, 서버도 "기획안 ≤ 영상 ≤ 업로드 ≤ 정산"을 다시 본다.
 */
export function scheduleFromBody(body: any): {
  values: Partial<Record<"plan_due" | "video_due" | "settle_due", string>> & Partial<Record<"plan_required" | "video_required" | "shipping_required", boolean>>;
  error: string;
} {
  const values: any = {};
  for (const key of ["plan_due", "video_due", "settle_due"] as const) {
    if (body?.[key] === undefined) continue;
    const raw = String(body[key] ?? "");
    if (raw && !dayKey(raw)) return { values: {}, error: "일정 날짜 형식을 확인해 주세요." };
    values[key] = dayKey(raw);
  }
  for (const key of ["plan_required", "video_required", "shipping_required"] as const) {
    if (body?.[key] === undefined) continue;
    values[key] = body[key] !== false;
  }
  return { values, error: "" };
}

/** 단계 순서가 맞는지. 비어 있거나 꺼진 단계는 건너뛰고 본다. */
export function scheduleOrderError(s: CampaignSchedule): string {
  const chain: Array<[string, string]> = [];
  if (s.planRequired && s.planDue) chain.push(["기획안 제출일", s.planDue]);
  if (s.videoRequired && s.videoDue) chain.push(["영상 초안 제출일", s.videoDue]);
  if (s.uploadDue) chain.push(["업로드 마감일", s.uploadDue]);
  if (s.settleDue) chain.push(["정산 예정일", s.settleDue]);
  for (let i = 1; i < chain.length; i += 1) {
    if (chain[i][1] < chain[i - 1][1]) return `${chain[i][0]}은 ${chain[i - 1][0]}보다 빠를 수 없어요.`;
  }
  return "";
}
