import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { randomUUID } from "node:crypto";
import {
  chargeMembershipBillingKey,
  addOneMonth,
  normalizeTier,
  issueNiceCardBillingKey,
  TIER_PRICE_KRW,
  TIER_LABEL,
  TIER_RANK,
  isBrandPlanTier,
  isNewSaleTier,
  readMembershipCharge,
  verifyMembershipBillingKey,
  type MembershipChargePending,
  type MembershipBillingEntry,
} from "./_shared/membership-billing.mts";
import {
  checkPromoCode,
  normalizePromoCode,
  redeemPromoCode,
  releasePromoRedemption,
} from "./_shared/membership-promo.mts";
import { findProfileByUsername, requireAccountOwner } from "./_shared/user-auth.mts";
import { checkRateLimit, clientIp } from "./_shared/rate-limit.mts";
import { mutateBlobJSON } from "./_shared/blob-write.mts";
import { redactSellerRecord } from "./_shared/seller-record.mts";
import { migrateSellerMembership } from "./_shared/seller-membership-store.mts";
import { addTrialIndex, notifyTrialAdmin, trialEligible, trialEndsAt, TRIAL_DAYS } from "./_shared/membership-trial.mts";

const STORE = "seller-verification";

export default async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const body = await req.json();
    const { username, tier } = body;

    if (!username || !tier) {
      return Response.json(
        { success: false, error: "username, tier는 필수입니다." },
        { status: 400 },
      );
    }

    // 남의 아이디로 호출하면 그 사람의 빌링키가 내 것으로 덮어써진다
    // (= 이후 자동결제가 내 카드로 나간다).
    const auth = await requireAccountOwner(req, String(username));
    if (!auth.ok) return auth.response;
    // 회사 계정에 초대받아 들어온 직원은 결제 수단을 바꾸거나 구독할 수 없다 — 결제는
    // 회사 관리자 계정만 한다.
    if (auth.teamRole && auth.teamRole !== "owner") {
      return Response.json(
        { success: false, error: "결제와 구독은 회사 관리자 계정에서만 할 수 있어요." },
        { status: 403 },
      );
    }

    const normalizedTier = normalizeTier(tier);
    if (!normalizedTier) {
      return Response.json(
        { success: false, error: "유효하지 않은 멤버십 플랜입니다." },
        { status: 400 },
      );
    }

    // 지금 새로 구독할 수 있는 플랜은 브랜드 전용 멤버십(라이트 · 그로스)뿐이다. 자동 디엠은
    // 멤버십에 포함되고, 인플루언서의 자동 디엠은 결제가 아니라 크리에이터 승인(기존 회원은
    // 브랜드 매칭받기 등록)으로 열린다 — 인플루언서가 결제할 일은 없다.
    // 새 구독은 스타터 · 스탠다드 · 프로만 받는다(예전 라이트 · 그로스는 갱신만).
    if (!isNewSaleTier(normalizedTier)) {
      return Response.json(
        { success: false, error: "판매가 종료된 플랜입니다. 스타터 · 스탠다드 · 프로 중에서 골라 주세요." },
        { status: 400 },
      );
    }
    // 출시 혜택 코드(프로 플랜 무료 기간)는 판매를 종료한 플랜에 걸린 혜택이다.
    if (normalizePromoCode(body?.promoCode)) {
      return Response.json(
        { success: false, error: "출시 혜택 코드는 종료되었습니다. 코드 없이 구독해 주세요." },
        { status: 400 },
      );
    }
    const profile = await findProfileByUsername(String(username));
    const role = String(profile?.role || "").toLowerCase();
    if (!profile?.found || (role !== "operator" && role !== "admin")) {
      return Response.json(
        {
          success: false,
          error: "멤버십은 브랜드 계정 전용이에요. 인플루언서는 크리에이터 승인(기존 회원은 브랜드 매칭받기 등록)을 받으면 자동 디엠을 무료로 쓸 수 있습니다.",
        },
        { status: 403 },
      );
    }

    const key = `seller_${username.toLowerCase()}`;
    await migrateSellerMembership(getStore({ name: STORE, consistency: "strong" }), String(username));

    // ── 출시 혜택 코드(선택) ──
    // 코드를 함께 보내면 첫 달 결제를 건너뛰고 첫 청구일을 무료 기간만큼 뒤로 미룬다.
    // 카드(빌링키) 등록은 그대로 진행한다 — 무료 기간이 끝나는 날 정기결제 스케줄러가
    // 평소처럼 청구해야 하므로 결제수단이 없으면 혜택이 끝나는 순간 구독이 끊긴다.
    // 청구 금액·플랜은 코드에 적힌 값(출시 혜택 = 프로 플랜)을 따른다.
    const promoCode = normalizePromoCode(body?.promoCode);
    if (promoCode) {
      // 9자리 숫자 코드는 훑어서 맞힐 수 있는 크기다. 코드를 넣은 요청만 횟수를 제한해
      // 정상 구독 경로는 건드리지 않는다(계정 · IP 양쪽으로 센다).
      for (const limit of [
        { bucket: "promo-redeem-user", key: auth.username || String(username).toLowerCase() },
        { bucket: "promo-redeem-ip", key: clientIp(req) },
      ]) {
        const limited = await checkRateLimit({
          ...limit,
          limit: 10,
          windowSeconds: 3600,
          message: "코드 확인을 너무 많이 시도했습니다. 잠시 후 다시 시도해 주세요.",
        });
        if (!limited.ok) return limited.response;
      }

      // 카드 등록 전에 먼저 걸러낸다 — 쓸 수 없는 코드인데 카드까지 등록해 두면
      // 사용자는 무료로 시작한 줄 알고 결제창을 닫는다. 실제 플랜·기간은 등록 시점에
      // 코드에 적힌 값을 그대로 쓴다(요청의 tier 는 따르지 않는다).
      const check = await checkPromoCode(promoCode, username);
      if (!check.ok) {
        return Response.json({ success: false, error: check.error }, { status: 400 });
      }
    }

    // ── 빌링키(정기결제) 발급 경로 ──
    // 멤버십은 모두 정기결제(매월 자동결제)로 동작한다. 결제수단별로 빌링키를 확보한다:
    //   • 카드(나이스정보통신) — 멤버십 카드 결제의 기본 경로: 브라우저 SDK 로는 카드 빌링키를
    //     발급할 수 없어(NICE V2 는 결제창 빌링키 발급을 간편결제만 지원) 카드 정보를 받아
    //     서버에서 수기(키인) `POST /billing-keys` 로 빌링키를 발급한다. 카드 정보는 저장하지
    //     않고 PortOne 으로만 전달하며, 이후 매월 청구는 발급된 빌링키로만 한다.
    //   • 카카오페이: 브라우저 SDK(결제창)가 발급한 billingKey 를 그대로 받는다.
    let billingKey = String(body?.billingKey || "").trim();
    const cardCredential =
      !billingKey && body?.card && typeof body.card === "object" ? body.card : null;

    if (cardCredential) {
      /**
       * 카드 번호를 받아 PG 에 확인을 요청하는 자리다. 횟수를 묶지 않으면 남의 카드 번호가
       * 유효한지 하나씩 맞춰 보는 창구로 쓰일 수 있다(카드사·PG 의 가맹점 제재 위험).
       * 정상 구독은 몇 번 안에 끝나므로 계정 · IP 양쪽으로 넉넉하게 센다.
       */
      for (const limit of [
        { bucket: "billing-card-user", key: auth.userId, limit: 6 },
        { bucket: "billing-card-ip", key: clientIp(req), limit: 20 },
      ]) {
        const limited = await checkRateLimit({
          ...limit,
          windowSeconds: 3600,
          message: "카드 등록을 너무 많이 시도했습니다. 1시간 뒤에 다시 시도해 주세요.",
        });
        if (!limited.ok) return limited.response;
      }

      // 이 요청이 실제로 구독을 시작할 수 있을 때만 카드를 PG 에 보낸다. 이미 같은 플랜
      // 이상을 쓰는 중이거나 첫 결제가 진행 중이면 아래에서 어차피 거절된다.
      const before = await mutateBlobJSON<Record<string, any>>(STORE, key, () => null);
      const activeTier = normalizeTier(before?.membership_plan);
      if (before?.membership_active && activeTier && TIER_RANK[activeTier] >= TIER_RANK[normalizedTier]) {
        return Response.json({ success: false, error: "이미 이용 중인 멤버십입니다." }, { status: 409 });
      }
      // 라이트 ↔ 그로스는 새 구독이 아니라 등급 변경이다(남은 기간 차액 일할, 내리기는 다음 결제일).
      if (before?.membership_active && isBrandPlanTier(activeTier) && isBrandPlanTier(normalizedTier)) {
        return Response.json(
          { success: false, error: "이미 멤버십을 이용 중이에요. 등급 변경은 멤버십 화면의 업그레이드를 이용해 주세요." },
          { status: 409 },
        );
      }
      const pendingCharge = before?.membership_charge_pending as MembershipChargePending | null | undefined;
      if (pendingCharge && Date.now() - Date.parse(pendingCharge.startedAt) < 60_000) {
        return Response.json(
          { success: false, error: "결제 처리 중입니다. 잠시 후 다시 시도해 주세요." },
          { status: 409 },
        );
      }

      const issued = await issueNiceCardBillingKey(username, {
        number: String(cardCredential.number || "").replace(/[\s-]/g, ""),
        expiryYear: String(cardCredential.expiryYear || "").trim(),
        expiryMonth: String(cardCredential.expiryMonth || "").trim(),
        birthOrBusinessRegistrationNumber: String(
          cardCredential.birthOrBusinessRegistrationNumber || "",
        ).trim(),
        passwordTwoDigits: String(cardCredential.passwordTwoDigits || "").trim(),
      });
      if (!issued.ok) {
        return Response.json({ success: false, error: issued.error }, { status: 402 });
      }
      billingKey = issued.billingKey;
    }

    if (!billingKey) {
      return Response.json(
        { success: false, error: "billingKey는 필수입니다." },
        { status: 400 },
      );
    }

    const keyVerified = await verifyMembershipBillingKey(String(username), billingKey);
    if (keyVerified !== true) {
      return Response.json(
        { success: false, error: keyVerified === null
          ? "결제 수단 확인이 지연되고 있습니다. 잠시 후 다시 시도해 주세요."
          : "결제 수단의 계정 정보가 일치하지 않습니다." },
        { status: keyVerified === null ? 503 : 403 },
      );
    }

    const now = new Date().toISOString();
    const paymentMethod: "card" | "easypay" = cardCredential ? "card" : "easypay";

    const activateInitialCharge = async (pending: MembershipChargePending, amountKrw: number) => {
      const at = new Date().toISOString();
      const entry: MembershipBillingEntry = {
        at,
        tier: pending.tier,
        amountKrw,
        kind: "initial",
        success: true,
        paymentId: pending.paymentId,
      };
      let recorded = false;
      // 같은 레코드를 정기결제 스케줄러도 고친다. 통째로 덮어쓰면 그 사이 기록된
      // 다음 결제일·결제 이력이 사라질 수 있어 조건부 쓰기로 반영한다.
      const saved = (await mutateBlobJSON<Record<string, any>>(STORE, key, (current) => {
        recorded = false;
        if (current?.membership_charge_pending?.paymentId !== pending.paymentId) return null;
        const history = Array.isArray(current?.billing_history) ? current!.billing_history : [];
        recorded = true;

        return {
          ...(current || {}),
          membership_active: true,
          membership_plan: pending.tier,
          membership_started_at: current?.membership_started_at || at,
          membership_amount_krw: amountKrw,
          // 정액제는 관리자 좌석만 들어 있는 상태로 시작한다. 직원 좌석은 팀원 관리에서 따로
          // 결제해 늘린다 — 예전 구독에 남아 있던 좌석 수를 이어받지 않는다.
          ...(isBrandPlanTier(pending.tier)
            ? { membership_extra_seats: 0, membership_extra_seats_scheduled: null, membership_plan_scheduled: null }
            : {}),
          // 어떤 수단으로 등록한 정기결제인지(화면 안내용).
          // card = 카드 수기(키인) 빌링키, easypay = 간편결제(카카오페이) 빌링키.
          membership_payment_method: pending.method || paymentMethod,
          // 해지 예약이 걸린 상태에서 다시 구독(또는 업그레이드)하면 예약을 풀어
          // 정기결제를 되살린다 — 아니면 다음 결제일에 방금 산 구독이 종료된다.
          membership_cancel_at_period_end: false,
          membership_canceled_at: null,
          membership_ends_at: null,
          membership_ended_at: null,
          last_billing_at: at,
          next_billing_date: addOneMonth(at),
          billing_failures: 0,
          billing_key: pending.billingKey,
          // 빌링키를 발급한 PG — 결제는 모두 포트원을 거친다(카드 = 나이스정보통신, 간편결제 =
          // 카카오페이). 정기결제 스케줄러가 이 값을 보고 청구한다.
          billing_provider: "portone",
          billing_key_issued_at: at,
          billing_history: [entry, ...history].slice(0, 50),
          membership_charge_pending: null,
          updated_at: at,
        };
      })) as Record<string, any>;
      return { recorded, saved };
    };

    const snapshot = await mutateBlobJSON<Record<string, any>>(STORE, key, () => null);
    const stale = snapshot?.membership_charge_pending as MembershipChargePending | null | undefined;
    if (stale && stale.kind === "initial" && Date.now() - Date.parse(stale.startedAt) >= 60_000) {
      const settled = await readMembershipCharge(stale, String(username));
      if (settled === "paid") {
        const { recorded, saved } = await activateInitialCharge(stale, TIER_PRICE_KRW[stale.tier]);
        if (recorded) return Response.json({ success: true, data: redactSellerRecord(saved) });
      } else if (settled === "failed" || settled === "missing") {
        await mutateBlobJSON<Record<string, any>>(STORE, key, (current) =>
          current?.membership_charge_pending?.paymentId === stale.paymentId
            ? { ...current, membership_charge_pending: null }
            : null,
        );
      }
    }

    // ── 첫 한 달 무료 체험 ──
    // 처음 구독하는 브랜드는 오늘 결제하지 않고 첫 청구일을 30일 뒤로 둔다. 그 전에 해지하면
    // 결제 없이 끝나고, 해지하지 않으면 그날부터 매월 자동결제된다(membership-trial.mts).
    if (!promoCode && isBrandPlanTier(normalizedTier)) {
      let trialStarted = false;
      let trialBusy = false;
      const at = new Date().toISOString();
      const until = trialEndsAt(new Date(at));
      const updated = (await mutateBlobJSON<Record<string, any>>(STORE, key, (current) => {
        trialStarted = false;
        trialBusy = Boolean(current?.membership_charge_pending);
        if (trialBusy || !trialEligible(current)) return null;
        trialStarted = true;
        const history = Array.isArray(current?.billing_history) ? current!.billing_history : [];
        const entry: MembershipBillingEntry = { at, tier: normalizedTier, amountKrw: 0, kind: "promo", success: true };
        return {
          ...(current || {}),
          membership_active: true,
          membership_plan: normalizedTier,
          membership_plan_scheduled: null,
          membership_source: "trial",
          membership_started_at: at,
          membership_amount_krw: TIER_PRICE_KRW[normalizedTier],
          membership_payment_method: cardCredential ? "card" : "easypay",
          membership_cancel_at_period_end: false,
          membership_canceled_at: null,
          membership_ends_at: null,
          membership_ended_at: null,
          membership_trial_used: true,
          membership_trial_started_at: at,
          membership_trial_until: until,
          next_billing_date: until,
          last_billing_at: null,
          billing_failures: 0,
          billing_key: billingKey,
          billing_provider: "portone",
          billing_key_issued_at: at,
          billing_history: [entry, ...history].slice(0, 50),
          updated_at: at,
        };
      })) as Record<string, any> | null;
      if (trialStarted && updated) {
        await addTrialIndex(STORE, String(username).toLowerCase()).catch(() => {});
        await notifyTrialAdmin(
          `trial_start_${String(username).toLowerCase()}`,
          `${String(username).toLowerCase()} 브랜드가 ${TIER_LABEL[normalizedTier] || normalizedTier} 한 달 무료 체험을 시작했어요. ${until.slice(0, 10)}부터 월 ${TIER_PRICE_KRW[normalizedTier].toLocaleString()}원 자동결제 예정.`,
        );
        return Response.json({ success: true, trial: { days: TRIAL_DAYS, until }, data: redactSellerRecord(updated) });
      }
    }

    // ── 출시 혜택으로 시작하는 구독 ──
    // 코드를 소진시키는 것은 빌링키를 확보한 뒤다. 순서를 반대로 두면 카드 등록이
    // 실패했을 때 계정당 한 번인 혜택이 그냥 사라진다.
    if (promoCode) {
      const redeemed = await redeemPromoCode({
        code: promoCode,
        username: String(username),
        authUserId: auth.userId,
      });
      if (!redeemed.ok) {
        return Response.json({ success: false, error: redeemed.error }, { status: 400 });
      }

      const { freeUntil, freeMonths, plan } = redeemed.redemption;
      // 청구가 없었던 첫 기록. 금액 0 으로 남겨 두면 무료로 시작한 구독임이 이력에 남는다.
      const promoEntry: MembershipBillingEntry = {
        at: now,
        tier: plan,
        amountKrw: 0,
        kind: "promo",
        success: true,
      };

      let promoBusy = false;
      try {
        const updated = (await mutateBlobJSON<Record<string, any>>(STORE, key, (current) => {
          promoBusy = Boolean(current?.membership_charge_pending);
          if (promoBusy) return null;
          const history = Array.isArray(current?.billing_history) ? current!.billing_history : [];

          return {
            ...(current || {}),
            membership_active: true,
            membership_plan: plan,
            membership_started_at: current?.membership_started_at || now,
            // 무료 기간이 끝난 뒤 실제로 청구될 금액.
            membership_amount_krw: TIER_PRICE_KRW[plan],
            membership_payment_method: cardCredential ? "card" : "easypay",
            membership_cancel_at_period_end: false,
            membership_canceled_at: null,
            membership_ends_at: null,
            membership_ended_at: null,
            // 출시 혜택 흔적 — 화면에서 "언제까지 무료인지" 안내하는 데 쓴다.
            membership_promo_code: promoCode,
            membership_promo_free_months: freeMonths,
            membership_promo_free_until: freeUntil,
            membership_promo_redeemed_at: now,
            // 첫 청구일만 무료 기간만큼 미룬다. 정기결제 스케줄러가 이 날짜를 보고
            // 그날 처음 청구하고, 이후에는 한 달씩 갱신한다 — 별도 만료 처리가 없다.
            next_billing_date: freeUntil,
            last_billing_at: null,
            billing_failures: 0,
            billing_key: billingKey,
            billing_provider: "portone",
            billing_key_issued_at: now,
            billing_history: [promoEntry, ...history].slice(0, 50),
            updated_at: now,
          };
        })) as Record<string, any>;

        if (promoBusy) {
          await releasePromoRedemption(String(username)).catch(() => {});
          return Response.json(
            { success: false, error: "결제 처리 중입니다. 잠시 후 다시 시도해 주세요." },
            { status: 409 },
          );
        }

        return Response.json({
          success: true,
          promo: { code: promoCode, freeMonths, freeUntil, plan },
          data: redactSellerRecord(updated),
        });
      } catch (writeErr) {
        // 구독을 켜지 못했으면 혜택도 쓰지 않은 것으로 되돌린다.
        await releasePromoRedemption(String(username)).catch(() => {});
        throw writeErr;
      }
    }

    // Charge the first month immediately against the freshly issued billing key.
    // This anchors the anniversary billing day — every subsequent monthly charge
    // is scheduled relative to this first successful payment. If the first charge
    // fails the subscription is NOT activated; the member is asked to retry.
    const claim: { state: "claimed" | "busy" | "active"; pending: MembershipChargePending | null } = {
      state: "busy",
      pending: null,
    };
    const claimed = await mutateBlobJSON<Record<string, any>>(STORE, key, (current) => {
      claim.state = "busy";
      claim.pending = null;
      const previous = normalizeTier(current?.membership_plan);
      if (current?.membership_active && previous && TIER_RANK[previous] >= TIER_RANK[normalizedTier]) {
        claim.state = "active";
        return null;
      }
      const existing = current?.membership_charge_pending as MembershipChargePending | null;
      if (existing) {
        if (existing.kind !== "initial" || existing.billingKey !== billingKey ||
          existing.tier !== normalizedTier || Date.now() - Date.parse(existing.startedAt) < 60_000) return null;
        claim.state = "claimed";
        claim.pending = { ...existing, startedAt: new Date().toISOString() };
        return { ...current, membership_charge_pending: claim.pending };
      }
      const next: MembershipChargePending = {
        paymentId: `membership-${randomUUID()}`,
        billingKey,
        tier: normalizedTier,
        kind: "initial",
        startedAt: new Date().toISOString(),
        method: paymentMethod,
      };
      claim.state = "claimed";
      claim.pending = next;
      return { ...(current || {}), membership_charge_pending: next };
    });
    if (claim.state === "active") {
      if (claimed?.billing_key === billingKey && normalizeTier(claimed.membership_plan) === normalizedTier) {
        return Response.json({ success: true, data: redactSellerRecord(claimed) });
      }
      return Response.json({ success: false, error: "이미 이용 중인 멤버십입니다." }, { status: 409 });
    }
    if (claim.state !== "claimed" || !claim.pending) {
      return Response.json(
        {
          success: false,
          error: "결제 처리 중입니다. 잠시 후 다시 시도해 주세요. 같은 안내가 계속 보이면 고객센터에 문의해 주세요.",
        },
        { status: 409 },
      );
    }
    const charge = await chargeMembershipBillingKey(String(username), billingKey, normalizedTier, claim.pending.paymentId);
    if (!charge.success) {
      if (!charge.uncertain) {
        await mutateBlobJSON<Record<string, any>>(STORE, key, (current) =>
          current?.membership_charge_pending?.paymentId === charge.paymentId
            ? { ...current, membership_charge_pending: null }
            : null,
        );
      }
      return Response.json(
        { success: false, error: charge.uncertain
          ? "결제 결과를 확인 중입니다. 다시 결제하지 마시고 고객센터에 문의해 주세요."
          : charge.error || "첫 결제에 실패했습니다. 카드 정보를 확인해 주세요." },
        { status: charge.uncertain ? 503 : 402 },
      );
    }

    const { recorded, saved } = await activateInitialCharge(claim.pending, charge.amountKrw || 0);
    if (!recorded) {
      return Response.json({ success: false, error: "결제는 완료됐지만 구독 반영을 확인해야 합니다. 다시 결제하지 말고 고객센터에 문의해 주세요." }, { status: 503 });
    }

    return Response.json({ success: true, data: redactSellerRecord(saved) });
  } catch (err: any) {
    return Response.json(
      { success: false, error: err?.message || "빌링 발급 실패" },
      { status: 500 },
    );
  }
};

export const config: Config = {
  path: "/api/billing-issue",
};
