import { getStore } from "@netlify/blobs";
import { newId } from "./collab-workflow.mts";
import { isLinkTokenShape, newLinkToken } from "./collab-link.mts";
import { decryptPii, decryptPiiBytes, encryptPii, encryptPiiBytes, formatRrn, maskAccount, maskRrn } from "./pii-crypto.mts";

/**
 * 정산 정보 링크(/pay/<토큰>) — 직접 운영 협업에서 브랜드가 인플루언서에게 정산금을 보내기 전에
 * 받는 서류를 모은다. 단계 링크와 같은 표(collab_stage_links)에 stage = 'payout' 으로 둔다.
 * 진행 단계가 아니므로 협업이 끝나도(completed) 입력을 받는다. 취소 · 캠페인 삭제면 막힌다.
 *
 * 개인정보 규칙: 주민등록번호 · 계좌번호 · 서류 파일은 암호화해 저장하고 로그에 남기지 않는다.
 * 링크 쪽에는 가린 값만 돌려준다.
 */

export const PAYOUT_STAGE = "payout";
export const PAYOUT_STORE = "payout-docs";
export const PAYOUT_MAX_FILE = 4 * 1024 * 1024;
export const PAYOUT_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export const payoutStore = () => getStore({ name: PAYOUT_STORE, consistency: "strong" });

export type PayoutLink = { id: string; collabId: string; campaignId: string; closed: boolean; collab: any };

export async function resolvePayoutLink(db: any, token: string): Promise<PayoutLink | null> {
  if (!isLinkTokenShape(token)) return null;
  const rows = (await db.sql`
    SELECT l.id, l.collab_id, l.campaign_id, l.revoked_at,
           cc.status AS collab_status, cc.self_managed, c.deleted_at AS campaign_deleted_at
    FROM collab_stage_links l
    JOIN campaign_collabs cc ON cc.id = l.collab_id
    LEFT JOIN campaigns c ON c.id = cc.campaign_id
    WHERE l.token = ${token} AND l.stage = ${PAYOUT_STAGE}
    LIMIT 1
  `) as any[];
  const r = rows[0];
  if (!r || r.revoked_at || r.self_managed !== true) return null;
  return {
    id: String(r.id),
    collabId: String(r.collab_id),
    campaignId: String(r.campaign_id || ""),
    closed: r.collab_status === "cancelled" || !!r.campaign_deleted_at,
    collab: r,
  };
}

/** 정산 정보 링크 토큰. 없으면 만든다. rotate 면 예전 링크를 막고 새로 만든다. */
export async function ensurePayoutLink(db: any, collabId: string, campaignId: string, createdBy: string, rotate = false) {
  if (rotate) {
    await db.sql`
      UPDATE collab_stage_links SET revoked_at = NOW()
      WHERE collab_id = ${collabId} AND stage = ${PAYOUT_STAGE} AND revoked_at IS NULL
    `;
  } else {
    const rows = (await db.sql`
      SELECT token FROM collab_stage_links
      WHERE collab_id = ${collabId} AND stage = ${PAYOUT_STAGE} AND revoked_at IS NULL
      ORDER BY created_at DESC LIMIT 1
    `) as any[];
    if (rows[0]?.token) return String(rows[0].token);
  }
  const token = newLinkToken();
  await db.sql`
    INSERT INTO collab_stage_links (id, token, collab_id, campaign_id, stage, created_by)
    VALUES (${newId("csl")}, ${token}, ${collabId}, ${campaignId}, ${PAYOUT_STAGE}, ${createdBy})
  `;
  return token;
}

export async function payoutLinkToken(db: any, collabId: string): Promise<string> {
  const rows = (await db.sql`
    SELECT token FROM collab_stage_links
    WHERE collab_id = ${collabId} AND stage = ${PAYOUT_STAGE} AND revoked_at IS NULL
    ORDER BY created_at DESC LIMIT 1
  `) as any[];
  return rows[0]?.token ? String(rows[0].token) : "";
}

export async function loadPayoutRow(db: any, collabId: string): Promise<any | null> {
  const rows = (await db.sql`SELECT * FROM collab_payout_docs WHERE collab_id = ${collabId}`) as any[];
  return rows[0] || null;
}

const safeMaskRrn = (enc: string) => {
  if (!enc) return "";
  try {
    return maskRrn(decryptPii(enc));
  } catch {
    return "******-*******";
  }
};

/** 가린 요약 — 링크 화면 · 브랜드 목록에 쓴다. 원문은 담지 않는다. */
export function payoutSummary(row: any) {
  if (!row || !row.submitted_at) return null;
  return {
    payeeType: String(row.payee_type || "") as "individual" | "business",
    payeeName: String(row.payee_name || ""),
    rrnMasked: row.payee_type === "individual" ? safeMaskRrn(String(row.rrn_enc || "")) : "",
    businessNumber: String(row.business_number || ""),
    bankName: String(row.bank_name || ""),
    accountHolder: String(row.account_holder || ""),
    accountMasked: maskAccount(String(row.account_last4 || "")),
    docName: String(row.doc_name || ""),
    bankbookName: String(row.bankbook_name || ""),
    hasDoc: !!row.doc_key,
    hasBankbook: !!row.bankbook_key,
    submittedAt: row.submitted_at,
  };
}

/** 원문 열람(브랜드 · 담당자). */
export function payoutReveal(row: any) {
  const rrnEnc = String(row?.rrn_enc || "");
  const accEnc = String(row?.account_number_enc || "");
  return {
    rrn: rrnEnc ? formatRrn(decryptPii(rrnEnc)) : "",
    accountNumber: accEnc ? decryptPii(accEnc) : "",
  };
}

/** 사업자등록번호 검증(국세청 검증 숫자). */
export function validBusinessNumber(d: string) {
  if (!/^\d{10}$/.test(d)) return false;
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(d[i]) * w[i];
  sum += Math.floor((Number(d[8]) * 5) / 10);
  return (10 - (sum % 10)) % 10 === Number(d[9]);
}

export const formatBusinessNumber = (d: string) => `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;

/** 주민등록번호 모양 확인(앞 6자리 날짜 · 7번째 자리 1~8). */
export function validRrnShape(d: string) {
  if (!/^\d{13}$/.test(d)) return false;
  const mm = Number(d.slice(2, 4));
  const dd = Number(d.slice(4, 6));
  return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 && /[1-8]/.test(d[6]);
}

export async function putPayoutFile(collabId: string, which: "doc" | "bankbook", bytes: Uint8Array) {
  const key = `${collabId}/${which}-${newLinkToken().slice(0, 16)}`;
  const enc = encryptPiiBytes(bytes);
  await payoutStore().set(key, enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength) as ArrayBuffer);
  return key;
}

export async function readPayoutFile(key: string): Promise<Uint8Array | null> {
  if (!key) return null;
  const data = (await payoutStore().get(key, { type: "arrayBuffer" })) as ArrayBuffer | null;
  if (!data) return null;
  return decryptPiiBytes(new Uint8Array(data));
}

export async function deletePayoutFile(key: string) {
  if (!key) return;
  try {
    await payoutStore().delete(key);
  } catch {
    /* 이미 없다 */
  }
}

/** 서류를 통째로 지운다(파기). */
export async function purgePayoutDocs(db: any, collabId: string) {
  const row = await loadPayoutRow(db, collabId);
  if (!row) return;
  await deletePayoutFile(String(row.doc_key || ""));
  await deletePayoutFile(String(row.bankbook_key || ""));
  await db.sql`DELETE FROM collab_payout_docs WHERE collab_id = ${collabId}`;
}

export { encryptPii };
