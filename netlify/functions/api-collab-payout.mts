import { getDatabase } from "@picks/netlify-database";
import type { Config } from "@netlify/functions";
import { checkRateLimit, clientIp } from "./_shared/rate-limit.mts";
import { logCollabEvent } from "./_shared/collab-workflow.mts";
import { encryptPii, piiKeyConfigured } from "./_shared/pii-crypto.mts";
import {
  PAYOUT_FILE_TYPES,
  PAYOUT_MAX_FILE,
  deletePayoutFile,
  formatBusinessNumber,
  loadPayoutRow,
  payoutSummary,
  putPayoutFile,
  resolvePayoutLink,
  validBusinessNumber,
  validRrnShape,
} from "./_shared/collab-payout.mts";

/**
 * 정산 정보 링크 — 가입 없이 정산 서류를 내는 공개 API.
 *
 *   GET  /api/collab-payout?t=<토큰>   캠페인 · 브랜드 이름과, 이미 냈으면 가린 요약
 *   POST /api/collab-payout?t=<토큰>   multipart: 유형 · 이름 · 주민번호/사업자번호 · 계좌 · 서류 사본 · 통장 사본
 *
 * 다시 내면 덮어쓴다. 파일을 새로 고르지 않으면 예전 파일을 그대로 둔다.
 * 주민등록번호 · 계좌번호 · 파일은 로그에 남기지 않는다.
 */

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const LINK_GONE = "링크가 막혔거나 새로 만들어졌어요. 최근에 받은 링크로 다시 열어 주세요.";

const text = (v: FormDataEntryValue | null, max: number) =>
  String(typeof v === "string" ? v : "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);

/** 파일 앞머리로 실제 형식을 확인한다(브라우저가 알려 준 형식만 믿지 않는다). */
function sniff(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "application/pdf";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  return "";
}

async function readFile(v: FormDataEntryValue | null): Promise<{ bytes: Uint8Array; type: string; name: string } | { error: string } | null> {
  if (!v || typeof v === "string" || !v.size) return null;
  if (v.size > PAYOUT_MAX_FILE) return { error: "파일은 4MB 이하로 올려 주세요." };
  const bytes = new Uint8Array(await v.arrayBuffer());
  const type = sniff(bytes);
  if (!PAYOUT_FILE_TYPES.includes(type)) return { error: "사진(JPG · PNG) 또는 PDF 파일로 올려 주세요." };
  return { bytes, type, name: text(v.name, 120) || (type === "application/pdf" ? "document.pdf" : "image.jpg") };
}

export default async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const limited = await checkRateLimit({
    bucket: req.method === "GET" ? "collab-payout-read" : "collab-payout-write",
    key: clientIp(req),
    limit: req.method === "GET" ? 60 : 15,
    windowSeconds: 600,
    message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
  });
  if (!limited.ok) return limited.response;

  const db = getDatabase();
  const token = String(new URL(req.url).searchParams.get("t") || "");
  try {
    const link = await resolvePayoutLink(db, token);
    if (!link) return json({ error: LINK_GONE }, 404);
    if (link.closed) return json({ error: "진행이 종료된 협업이에요.", closed: true }, 410);
    const collabId = link.collabId;

    if (req.method === "GET") {
      const [collabRows, row] = await Promise.all([
        db.sql`
          SELECT cc.creator_username, cc.instagram_handle, cc.campaign_title,
                 c.title, c.brand_name, c.thumbnail_url, ch.instagram_handle AS channel_handle
          FROM campaign_collabs cc
          LEFT JOIN campaigns c ON c.id = cc.campaign_id
          LEFT JOIN creator_channels ch ON ch.username = cc.creator_username
          WHERE cc.id = ${collabId}
        ` as PromiseLike<any[]>,
        loadPayoutRow(db, collabId),
      ]);
      const c = collabRows[0] || {};
      const handle = String(c.instagram_handle || c.channel_handle || "").replace(/^@/, "") ||
        (String(c.creator_username || "").startsWith("ig:") ? String(c.creator_username).slice(3) : "");
      return json({
        campaign: {
          title: String(c.title || c.campaign_title || ""),
          brandName: String(c.brand_name || ""),
          thumbnailUrl: String(c.thumbnail_url || ""),
        },
        influencer: { handle },
        submitted: payoutSummary(row),
      });
    }

    // ---------------------------------------------------------------- 제출
    if (!piiKeyConfigured()) {
      console.error("[collab-payout] 암호화 키가 설정되지 않음");
      return json({ error: "지금은 정산 정보를 받을 수 없어요. 브랜드에 알려 주세요." }, 503);
    }
    const form = await req.formData().catch(() => null);
    if (!form) return json({ error: "입력한 내용을 읽지 못했어요. 다시 시도해 주세요." }, 400);

    const payeeType = text(form.get("payeeType"), 20);
    if (payeeType !== "individual" && payeeType !== "business") return json({ error: "개인 · 사업자 중에서 골라 주세요." }, 400);
    const payeeName = text(form.get("payeeName"), 60);
    if (!payeeName) return json({ error: payeeType === "individual" ? "이름을 입력해 주세요." : "상호를 입력해 주세요." }, 400);

    const existing = await loadPayoutRow(db, collabId);

    let rrnEnc = "";
    let businessNumber = "";
    if (payeeType === "individual") {
      const rrn = text(form.get("rrn"), 20).replace(/\D/g, "");
      if (rrn) {
        if (!validRrnShape(rrn)) return json({ error: "주민등록번호 13자리를 확인해 주세요." }, 400);
        rrnEnc = encryptPii(rrn);
      } else if (existing?.payee_type === "individual" && existing?.rrn_enc) {
        rrnEnc = String(existing.rrn_enc);
      } else {
        return json({ error: "주민등록번호를 입력해 주세요." }, 400);
      }
    } else {
      const bn = text(form.get("businessNumber"), 20).replace(/\D/g, "");
      if (!validBusinessNumber(bn)) return json({ error: "사업자등록번호 10자리를 확인해 주세요." }, 400);
      businessNumber = formatBusinessNumber(bn);
    }

    const bankName = text(form.get("bankName"), 40);
    if (!bankName) return json({ error: "은행을 골라 주세요." }, 400);
    const accountHolder = text(form.get("accountHolder"), 60);
    if (!accountHolder) return json({ error: "예금주를 입력해 주세요." }, 400);
    const accountRaw = text(form.get("accountNumber"), 40).replace(/[^0-9-]/g, "");
    let accountEnc = "";
    let accountLast4 = "";
    if (accountRaw) {
      const digits = accountRaw.replace(/-/g, "");
      if (digits.length < 8 || digits.length > 20) return json({ error: "계좌번호를 확인해 주세요." }, 400);
      accountEnc = encryptPii(accountRaw);
      accountLast4 = digits.slice(-4);
    } else if (existing?.account_number_enc) {
      accountEnc = String(existing.account_number_enc);
      accountLast4 = String(existing.account_last4 || "");
    } else {
      return json({ error: "계좌번호를 입력해 주세요." }, 400);
    }

    const doc = await readFile(form.get("doc"));
    if (doc && "error" in doc) return json({ error: doc.error }, 400);
    const bankbook = await readFile(form.get("bankbook"));
    if (bankbook && "error" in bankbook) return json({ error: bankbook.error }, 400);

    // 유형을 바꿨으면 예전 서류(신분증 ↔ 사업자등록증)는 쓸 수 없다.
    const sameType = existing?.payee_type === payeeType;
    const keepDoc = !doc && sameType && existing?.doc_key;
    if (!doc && !keepDoc) {
      return json({ error: payeeType === "individual" ? "신분증 사본을 올려 주세요." : "사업자등록증 사본을 올려 주세요." }, 400);
    }
    if (!bankbook && !existing?.bankbook_key) return json({ error: "통장 사본을 올려 주세요." }, 400);

    const docKey = doc ? await putPayoutFile(collabId, "doc", doc.bytes) : String(existing.doc_key);
    const docType = doc ? doc.type : String(existing.doc_type || "");
    const docName = doc ? doc.name : String(existing.doc_name || "");
    const bankbookKey = bankbook ? await putPayoutFile(collabId, "bankbook", bankbook.bytes) : String(existing.bankbook_key);
    const bankbookType = bankbook ? bankbook.type : String(existing.bankbook_type || "");
    const bankbookName = bankbook ? bankbook.name : String(existing.bankbook_name || "");

    await db.sql`
      INSERT INTO collab_payout_docs (
        collab_id, payee_type, payee_name, rrn_enc, business_number, bank_name, account_holder,
        account_number_enc, account_last4, doc_key, doc_type, doc_name, bankbook_key, bankbook_type, bankbook_name,
        submitted_at, updated_at
      ) VALUES (
        ${collabId}, ${payeeType}, ${payeeName}, ${rrnEnc}, ${businessNumber}, ${bankName}, ${accountHolder},
        ${accountEnc}, ${accountLast4}, ${docKey}, ${docType}, ${docName}, ${bankbookKey}, ${bankbookType}, ${bankbookName},
        NOW(), NOW()
      )
      ON CONFLICT (collab_id) DO UPDATE SET
        payee_type = EXCLUDED.payee_type, payee_name = EXCLUDED.payee_name, rrn_enc = EXCLUDED.rrn_enc,
        business_number = EXCLUDED.business_number, bank_name = EXCLUDED.bank_name,
        account_holder = EXCLUDED.account_holder, account_number_enc = EXCLUDED.account_number_enc,
        account_last4 = EXCLUDED.account_last4, doc_key = EXCLUDED.doc_key, doc_type = EXCLUDED.doc_type,
        doc_name = EXCLUDED.doc_name, bankbook_key = EXCLUDED.bankbook_key, bankbook_type = EXCLUDED.bankbook_type,
        bankbook_name = EXCLUDED.bankbook_name, submitted_at = NOW(), updated_at = NOW()
    `;
    // 바뀐 파일의 예전 사본은 바로 지운다.
    if (doc && existing?.doc_key) await deletePayoutFile(String(existing.doc_key));
    if (bankbook && existing?.bankbook_key) await deletePayoutFile(String(existing.bankbook_key));
    await db.sql`UPDATE collab_stage_links SET last_used_at = NOW() WHERE id = ${link.id}`;

    await logCollabEvent(db, {
      collabId,
      type: "settlement_info_saved",
      actorRole: "influencer",
      actorUsername: "link:정산 정보 링크",
      stageKey: "settlement",
      summary: existing?.submitted_at ? "정산 정보 다시 제출" : "정산 정보 제출",
    });

    return json({ success: true, submitted: payoutSummary(await loadPayoutRow(db, collabId)) });
  } catch (err: any) {
    console.error("[collab-payout] 처리 실패:", err?.code || err?.name || "error");
    return json({ error: "저장하지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
};

export const config: Config = {
  path: "/api/collab-payout",
};
