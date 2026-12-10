import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiService } from '../services/apiService';
import { toAsciiSafeId } from '../utils/formatters';
import { loadPortOne } from '../utils/externalScripts';
import { useLanguage } from '../contexts/LanguageContext';
import { useCloseOnBack } from '../hooks/useCloseOnBack';
import {
  PORTONE_STORE_ID,
  channelKeyFor,
  easyPayParam,
  portoneBillingKeyMethod,
  portoneRedirectUrl,
  savePortOneIntent,
  clearPortOneIntent,
  genPortOneId,
} from '../utils/portonePayments';
import { isNativeApp } from '../utils/appEnv';
import {
  PROMO_CODE_LENGTH,
  TIER_LABEL,
  TIER_PRICE,
  normalizeTier,
  type MembershipTier,
} from '../utils/membershipTiers';
import type { SellerVerification } from '../types';
import { isBusinessTeamMember } from '../utils/businessTeam';
import BrandPlanSection from './BrandPlanSection';

interface MembershipPlanProps {
  userName: string;
  /**
   * 어느 대시보드에서 열렸는지. 지금 판매하는 플랜은 브랜드 전용 정액제 하나뿐이라
   * 인플루언서 화면에는 플랜 카드 대신 "모든 기능 무료" 안내를 보여 준다.
   */
  accountType?: 'brand' | 'influencer';
  /** 브랜드 대시보드의 팀원 관리 화면을 연다(직원 좌석 추가 · 초대). */
  onOpenTeam?: () => void;
}

// PortOne V2 — storeId and channelKey are public identifiers used by the
// browser SDK. The V2 API secret lives server-side only (PORTONE_V2_API_SECRET).
// 멤버십은 월 단위 정기결제(매월 자동결제)이며, 실결제 수단은 신용카드(나이스페이)와
// 카카오페이 두 가지다.
//   • 신용카드(나이스정보통신): PortOne V2 나이스정보통신은 결제창으로 카드 빌링키를 발급할 수
//     없다(결제창 빌링키 발급은 간편결제만 지원). 그래서 카드 정기결제는 카드 정보를 입력받아
//     서버에서 수기(키인) 빌링키를 발급하고, 이후 매월 그 빌링키로 자동결제한다.
//     카드 정보는 발급 요청에만 쓰고 어디에도 저장하지 않는다.
//   • 카카오페이: PortOne V2 브라우저 SDK 로 빌링키를 발급해 매월 자동결제한다.

const MembershipPlan: React.FC<MembershipPlanProps> = ({ userName, accountType = 'influencer', onOpenTeam }) => {
  const isBrand = accountType === 'brand';
  // 회사 계정에 초대받아 들어온 직원은 플랜을 볼 수만 있다 — 결제 · 해지는 회사 관리자 몫이다.
  const isTeamMember = isBrand && isBusinessTeamMember();
  const { language, t } = useLanguage();
  const normalizedUserName = userName.replace(/^biz\//, '');
  const cachedVerification = apiService.getCachedSellerVerification(normalizedUserName);
  const [verification, setVerification] = useState<SellerVerification | null>(() => cachedVerification);
  const [loading, setLoading] = useState(() => !cachedVerification);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 해지 안내 모달 — 해지하면 언제까지 이용할 수 있는지 먼저 안내한 뒤 확정한다.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  // 실제 운영 결제수단은 신용카드(나이스정보통신)와 카카오페이 두 가지다.
  const [payMethod, setPayMethod] = useState<'CARD' | 'KAKAOPAY'>('CARD');
  // 자동결제 등록용 카드 정보. 입력값은 등록 요청에만 쓰고 화면을 닫을 때 비운다
  // (브라우저·서버 어디에도 저장하지 않는다).
  const [cardForm, setCardForm] = useState({ number: '', expiry: '', birth: '', pw2: '' });
  const birthRef = useRef<HTMLInputElement | null>(null);
  const pw2Ref = useRef<HTMLInputElement | null>(null);
  // 출시 혜택 코드(9자리 숫자). 코드를 확인하면 promo 에 "무엇을 주는 코드인지"가 담기고,
  // 결제 버튼은 첫 달 결제 대신 무료로 구독을 시작한다.
  const [promoInput, setPromoInput] = useState('');
  const [, setPromoChecking] = useState(false);
  const [, setPromoError] = useState<string | null>(null);
  const [promo, setPromo] = useState<{
    plan: MembershipTier;
    planLabel: string;
    freeMonths: number;
    freeUntil: string;
    monthlyPriceKrw: number;
  } | null>(null);
  // 결제 대상 플랜 — 멤버십 티어.
  const [selectedTier, setSelectedTier] = useState<MembershipTier>('brand_start');

  const loadVerification = useCallback(async () => {
    const cached = apiService.getCachedSellerVerification(normalizedUserName);
    if (cached) {
      setVerification(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    const data = await apiService.getSellerVerification(normalizedUserName);
    setVerification(data);
    setLoading(false);
  }, [normalizedUserName]);

  useEffect(() => {
    loadVerification();
  }, [loadVerification]);

  /**
   * 브라우저 비밀번호 관리자가 카드 칸에 넣어 둔 값을 되돌린다.
   *
   * 카드 비밀번호 칸이 `type="password"` 라서, 크롬은 바로 앞의 생년월일 칸을
   * 로그인 아이디 칸으로 짐작하고 저장해 둔 아이디와 비밀번호를 두 칸에 채웠다.
   * 리액트가 들고 있는 값은 계속 빈 문자열이라, 화면에는 채워져 보이는데 결제를
   * 누르면 "생년월일 6자리를 입력해 주세요" 가 떴다.
   *
   * autoComplete 힌트만으로는 비밀번호 관리 확장 프로그램까지 막지 못해서,
   * 결제창이 열린 직후 DOM 에 들어온 값을 리액트 값에 맞춰 지운다. 비교 대상이
   * 리액트 값이므로 사용자가 직접 입력한 숫자는 건드리지 않는다.
   */
  useEffect(() => {
    if (!confirmOpen || payMethod !== 'CARD') return;
    const sync = () => {
      if (birthRef.current && birthRef.current.value !== cardForm.birth) birthRef.current.value = cardForm.birth;
      if (pw2Ref.current && pw2Ref.current.value !== cardForm.pw2) pw2Ref.current.value = cardForm.pw2;
    };
    sync();
    // 자동 채우기는 칸이 그려진 뒤에 들어오기도 한다 — 잠깐 동안 몇 번 더 확인한다.
    const timers = [50, 200, 600].map((ms) => window.setTimeout(sync, ms));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [confirmOpen, payMethod, cardForm.birth, cardForm.pw2]);

  const membershipActive = !!verification?.membership_active;

  // 해지 예약 상태. 해지는 즉시 차단이 아니라 결제한 이용 기간이 끝나는 날 종료되므로,
  // 예약이 걸린 동안에도 멤버십은 계속 활성(= 기능 이용 가능)이다.
  const cancelPending = membershipActive && !!verification?.membership_cancel_at_period_end;
  const membershipEndsAt = verification?.membership_ends_at || verification?.next_billing_date || null;

  // 무료 기간이 끝난 뒤 청구될 금액. 저장된 플랜을 현재 티어로 환산해 가격을 찾는다.
  const currentPlanPrice = (plan: unknown): number => {
    const tier = normalizeTier(plan);
    return tier ? TIER_PRICE[tier] : 0;
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(language === 'en' ? 'en-US' : 'ko-KR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };
  const endsAtLabel = formatDate(membershipEndsAt);

  // 출시 혜택으로 무료 이용 중인지. 무료 기간은 별도 상태가 아니라 "첫 청구일이 아직
  // 오지 않은 구독"으로 저장되므로(next_billing_date = 무료 종료일), 코드 등록 흔적과
  // 그 날짜가 아직 지나지 않았는지를 함께 본다.
  const promoFreeUntil = verification?.membership_promo_free_until || null;
  const promoFreeUntilLabel = formatDate(promoFreeUntil);
  const promoActive =
    membershipActive && !!promoFreeUntil && new Date(promoFreeUntil).getTime() > Date.now();
  // 운영자가 결제 없이 부여한 멤버십(결제 수단 없음). 자동결제 안내와 해지 버튼을 보이지 않는다.
  const operatorGranted =
    membershipActive && verification?.membership_source === 'operator_grant' && !verification?.billing_key_registered;
  const promoMonthlyPrice = currentPlanPrice(verification?.membership_plan);
  // 첫 한 달 무료 체험. 한 번도 멤버십을 시작하지 않은 브랜드만(서버 membership-trial.mts 와 같은 기준).
  const TRIAL_DAYS = 30;
  const trialEligible = !membershipActive && !verification?.membership_trial_used && !verification?.membership_started_at;
  const trialUntil = verification?.membership_trial_until || null;
  const trialActive = membershipActive && !!trialUntil && new Date(trialUntil).getTime() > Date.now();
  const trialUntilLabel = formatDate(trialUntil);
  const trialDaysLeft = trialActive ? Math.max(1, Math.ceil((new Date(trialUntil as string).getTime() - Date.now()) / 86_400_000)) : 0;
  const trialPreviewDate = formatDate(new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString());
  const [trialAgree, setTrialAgree] = useState(false);

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg(null), 2500);
  };

  const handleStartSubscribe = (tier: MembershipTier) => {
    setError(null);
    setSelectedTier(tier);
    setConfirmOpen(true);
  };

  // 결제창을 닫을 때 카드 정보와 코드를 함께 비운다 — 둘 다 화면에만 두는 값이다.
  const closeConfirm = () => {
    setConfirmOpen(false);
    setError(null);
    setCardForm({ number: '', expiry: '', birth: '', pw2: '' });
    setPromoInput('');
    setPromo(null);
    setPromoError(null);
  };

  // 휴대폰에서는 이 창들을 뒤로가기로도 닫을 수 있게 한다. 특히 결제 확인 창은
  // 내용이 길어 닫기 버튼이 위로 밀려나 있는 경우가 많아, 뒤로가기가 막혀 있으면
  // 앱을 떠나는 것 말고는 나올 길이 없다.
  useCloseOnBack(confirmOpen, closeConfirm);
  useCloseOnBack(cancelOpen, () => { setCancelOpen(false); setError(null); });

  /**
   * 코드를 확인한다. 여기서 코드가 소진되지는 않고(등록은 결제 요청에서 함께 처리된다),
   * 카드 정보를 넣기 전에 "며칠까지 무료인지"를 먼저 보여주기 위한 조회다.
   * 확인에 성공하면 결제 대상 플랜을 코드의 혜택 플랜으로 맞춘다.
   */
  const verifyPromoCode = async (): Promise<
    { ok: true; code: string } | { ok: false; error: string }
  > => {
    const digits = promoInput.replace(/[^0-9]/g, '');
    if (digits.length !== PROMO_CODE_LENGTH) {
      const message = `코드는 ${PROMO_CODE_LENGTH}자리 숫자입니다.`;
      setPromo(null);
      setPromoError(message);
      return { ok: false, error: message };
    }

    setPromoChecking(true);
    setPromoError(null);
    try {
      const res = await apiService.checkMembershipPromoCode(normalizedUserName, digits);
      if (!res.success || !res.promo) {
        const message = res.error || '사용할 수 없는 코드입니다.';
        setPromo(null);
        setPromoError(message);
        return { ok: false, error: message };
      }
      setPromo(res.promo);
      setPromoError(null);
      // 혜택은 코드에 적힌 플랜으로 제공된다(출시 혜택 = 프로 플랜).
      setSelectedTier(res.promo.plan);
      return { ok: true, code: digits };
    } finally {
      setPromoChecking(false);
    }
  };

  const confirmSubscribe = async () => {
    setError(null);
    if (!promo && trialEligible && !trialAgree) {
      setError('무료 체험 후 자동결제 안내를 확인하고 동의에 체크해 주세요.');
      return;
    }

    const tierLabel = TIER_LABEL[selectedTier];
    const tierAmount = TIER_PRICE[selectedTier];
    const nextBillingOf = (v: SellerVerification | null | undefined) => v?.next_billing_date || null;

    // ── 카드(신용카드) · 매월 자동결제(정기결제) ──
    // 멤버십은 월 구독이므로 카드도 매월 같은 날 자동으로 청구된다. PortOne V2 나이스정보통신은
    // 결제창으로 카드 빌링키를 발급할 수 없어(결제창 빌링키 발급은 간편결제만 지원) 카드 자동결제는
    // 카드 정보를 서버로 보내 수기(키인) 빌링키를 발급받는 방식만 가능하다. 카드 정보는 서버에
    // 저장하지 않고 PortOne 으로만 전달하며, 첫 달 결제까지 성공하면 그 날짜를 기준으로 매월
    // 자동결제된다(이후 청구는 정기결제 스케줄러가 발급된 빌링키로 처리).
    if (payMethod === 'CARD') {
      // 코드를 입력했으면 먼저 확인한다(아직 확인을 누르지 않았을 수도 있다).
      // 쓸 수 없는 코드로 정상 결제가 그냥 진행되면 "무료인 줄 알았는데 결제됐다"가 된다.
      const typedPromo = promoInput.replace(/[^0-9]/g, '');
      let promoCodeToUse = '';
      if (typedPromo) {
        // promo 가 남아 있으면 지금 입력값을 확인한 결과다 — 코드를 고치면 onChange 가 지운다.
        const verified = promo
          ? { ok: true as const, code: typedPromo }
          : await verifyPromoCode();
        if (!verified.ok) {
          setError(verified.error);
          return;
        }
        promoCodeToUse = verified.code;
      }

      const number = cardForm.number.replace(/[^0-9]/g, '');
      const expiry = cardForm.expiry.replace(/[^0-9]/g, '');
      const birth = cardForm.birth.replace(/[^0-9]/g, '');
      const pw2 = cardForm.pw2.replace(/[^0-9]/g, '');
      if (number.length < 14 || number.length > 16) {
        setError('카드번호를 정확히 입력해 주세요.');
        return;
      }
      if (expiry.length !== 4) {
        setError('유효기간을 MM/YY 형식으로 입력해 주세요.');
        return;
      }
      if (Number(expiry.slice(0, 2)) < 1 || Number(expiry.slice(0, 2)) > 12) {
        setError('유효기간의 월(MM)을 확인해 주세요.');
        return;
      }
      if (birth.length !== 6 && birth.length !== 10) {
        setError('생년월일 6자리(개인) 또는 사업자등록번호 10자리를 입력해 주세요.');
        return;
      }
      if (pw2.length !== 2) {
        setError('카드 비밀번호 앞 2자리를 입력해 주세요.');
        return;
      }

      setSaving(true);
      try {
        const res = await apiService.subscribeMembershipCard(
          normalizedUserName,
          {
            number,
            expiryMonth: expiry.slice(0, 2),
            expiryYear: expiry.slice(2, 4),
            birthOrBusinessRegistrationNumber: birth,
            passwordTwoDigits: pw2,
          },
          // 코드를 쓰면 혜택 플랜으로 시작한다(서버도 코드에 적힌 플랜을 기준으로 처리한다).
          promoCodeToUse && promo ? promo.plan : selectedTier,
          promoCodeToUse || undefined,
        );
        if (!res.success) {
          setError(res.error || '카드 등록·결제에 실패했습니다. 카드 정보를 확인해 주세요.');
          return;
        }
        if (res.data) setVerification(res.data);
        const grantedPromo = res.promo;
        const grantedTrial = (res as any).trial as { days: number; until: string } | undefined;
        closeConfirm();
        if (grantedTrial) {
          flashSuccess(`${tierLabel} 무료 체험을 시작했어요. 오늘 결제된 금액은 없고, ${formatDate(grantedTrial.until)}부터 월 ${tierAmount.toLocaleString()}원이 자동결제돼요. 그 전에 해지하면 결제되지 않아요.`);
          return;
        }
        const nextDate = nextBillingOf(res.data)
          ? new Date(nextBillingOf(res.data) as string).toLocaleDateString('ko-KR')
          : null;
        if (grantedPromo) {
          // 무료로 시작한 구독 — 지금 빠져나간 금액이 없다는 점을 먼저 알린다.
          const promoLabel = TIER_LABEL[grantedPromo.plan] || tierLabel;
          flashSuccess(
            `출시 혜택 코드가 등록되어 ${promoLabel}을(를) ${grantedPromo.freeMonths}개월간 무료로 이용합니다. 지금 결제된 금액은 없습니다.`
              + (nextDate
                ? ` ${nextDate}부터 등록한 카드로 월 ${TIER_PRICE[grantedPromo.plan].toLocaleString()}원이 자동결제됩니다.`
                : ''),
          );
        } else {
          flashSuccess(
            `카드로 ${tierAmount.toLocaleString()}원이 결제되어 ${tierLabel}이(가) 활성화되었습니다.`
              + (nextDate
                ? ` 다음 결제일은 ${nextDate}이며, 가입일 기준 매월 자동결제됩니다.`
                : ' 가입일 기준 매월 자동결제됩니다.'),
          );
        }
      } catch (e) {
        console.error('[Membership] card billing key error:', e);
        setError('결제 처리 중 오류가 발생했습니다. 다시 시도해 주세요.');
      } finally {
        setSaving(false);
      }
      return;
    }

    // ── 간편결제(카카오페이): PortOne 빌링키로 정기결제 등록 ──
    const typedPromo = promoInput.replace(/[^0-9]/g, '');
    let promoCodeToUse = '';
    if (typedPromo) {
      const verified = promo ? { ok: true as const, code: typedPromo } : await verifyPromoCode();
      if (!verified.ok) {
        setError(verified.error);
        return;
      }
      promoCodeToUse = verified.code;
    }
    const billingTier = promoCodeToUse && promo ? promo.plan : selectedTier;
    const billingLabel = TIER_LABEL[billingTier];

    // SDK 는 여기서 받는다. 모든 페이지가 미리 받으면 결제를 열지 않는
    // 방문자까지 77KB 를 기다린다.
    try {
      await loadPortOne();
    } catch {
      setError('결제 모듈을 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.');
      return;
    }

    setSaving(true);
    try {
      const safeUserName = toAsciiSafeId(normalizedUserName);
      const ppMethod = payMethod;

      const issueId = genPortOneId('billing', normalizedUserName);
      // 카카오페이는 PortOne V2 빌링키를 발급해 매월 자동결제(정기결제)로 동작한다.

      // 모두 리다이렉트 방식으로 호출한다. redirectUrl 을 넣어 빌링 인증창으로 페이지를 넘기고,
      // 돌아온 /portone/return 페이지가 발급된 billingKey 로 첫 달 결제·멤버십 활성화를
      // 마무리한다. intent 를 미리 저장한다. (PC 팝업으로 promise 가 resolve 되면 아래 인라인
      // 처리도 동작한다.)
      savePortOneIntent({
        type: 'membership',
        username: normalizedUserName,
        payMethod: ppMethod,
        tier: billingTier,
        promoCode: promoCodeToUse || undefined,
        orderName: `픽스폴리오 ${billingLabel} 정기결제`,
        returnPath: '/admin?tab=membership',
      });

      const response = await window.PortOne.requestIssueBillingKey({
        storeId: PORTONE_STORE_ID,
        channelKey: channelKeyFor(ppMethod),
        billingKeyMethod: portoneBillingKeyMethod(ppMethod),
        issueId,
        issueName: `픽스폴리오 ${billingLabel} 정기결제`,
        displayAmount: TIER_PRICE[billingTier],
        currency: 'KRW',
        redirectUrl: portoneRedirectUrl(),
        ...easyPayParam(ppMethod),
        customer: {
          customerId: safeUserName,
        },
      });

      if (!response || response.code) {
        clearPortOneIntent();
        if (response?.code) {
          const detail = response.code === 'PORTONE_ERROR'
            ? '결제 모듈 오류입니다. 채널 설정(결제모듈·PG상점아이디)을 확인해 주세요.'
            : response.message || `빌링키 발급 실패 (${response.code})`;
          setError(detail);
          console.error('[Membership] PortOne billing key error:', response.code, response.message);
        }
        setSaving(false);
        return;
      }

      const billingKey = response.billingKey;
      if (!billingKey) {
        clearPortOneIntent();
        setError('빌링키를 받지 못했습니다. 다시 시도해 주세요.');
        setSaving(false);
        return;
      }

      const verifyRes = await apiService.issueBillingKeyPayment(
        normalizedUserName,
        billingKey,
        billingTier,
        promoCodeToUse || undefined,
      );
      clearPortOneIntent();
      if (!verifyRes.success) {
        setError(verifyRes.error || '빌링 결제에 실패했습니다. 고객센터로 문의해 주세요.');
        setSaving(false);
        return;
      }

      if (verifyRes.data) setVerification(verifyRes.data);
      const grantedPromo = verifyRes.promo;
      const grantedTrial = (verifyRes as any).trial as { days: number; until: string } | undefined;
      closeConfirm();
      if (grantedTrial) {
        flashSuccess(`${tierLabel} 무료 체험을 시작했어요. 오늘 결제된 금액은 없고, ${formatDate(grantedTrial.until)}부터 월 ${tierAmount.toLocaleString()}원이 자동결제돼요. 그 전에 해지하면 결제되지 않아요.`);
        return;
      }
      const methodLabel = payMethod === 'KAKAOPAY' ? '카카오페이로' : '카드로';
      const nextDate = nextBillingOf(verifyRes.data)
        ? new Date(nextBillingOf(verifyRes.data) as string).toLocaleDateString('ko-KR')
        : null;
      if (grantedPromo) {
        const promoLabel = TIER_LABEL[grantedPromo.plan] || tierLabel;
        flashSuccess(
          `출시 혜택 코드가 등록되어 ${promoLabel}을(를) ${grantedPromo.freeMonths}개월간 무료로 이용합니다. 지금 결제된 금액은 없습니다.`
            + (nextDate
              ? ` ${nextDate}부터 등록한 카카오페이로 월 ${TIER_PRICE[grantedPromo.plan].toLocaleString()}원이 자동결제됩니다.`
              : ''),
        );
      } else {
        flashSuccess(
          `${methodLabel} ${tierAmount.toLocaleString()}원이 결제되어 ${tierLabel}이(가) 활성화되었습니다.`
            + (nextDate ? ` 다음 결제일은 ${nextDate}이며, 가입일 기준 매월 자동결제됩니다.` : ' 가입일 기준 매월 자동결제됩니다.'),
        );
      }
    } catch (e) {
      console.error('[Membership] PortOne billing key error:', e);
      setError('결제 처리 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelSubscription = () => {
    setError(null);
    setCancelOpen(true);
  };

  // 해지 확정 — 서버가 "결제한 이용 기간이 끝나는 날 종료"로 예약을 걸고,
  // 그 날짜까지는 membership_active 를 그대로 유지한다(남은 기간 이용).
  const confirmCancelSubscription = async () => {
    setSaving(true);
    const res = await apiService.saveSellerVerification(normalizedUserName, { membership_active: false });
    setSaving(false);
    if (!res.success) {
      setError(res.error || '해지 처리 중 오류가 발생했습니다.');
      return;
    }
    setCancelOpen(false);
    if (res.data) setVerification(res.data);
    const endsAt = res.data?.membership_ends_at || res.data?.next_billing_date;
    if (res.data?.membership_active && endsAt) {
      flashSuccess(
        `해지가 예약되었습니다. ${formatDate(endsAt)}까지 그대로 이용할 수 있고, 다음 결제는 진행되지 않습니다.`,
      );
    } else {
      flashSuccess('멤버십이 해지되었습니다.');
    }
  };

  // 해지 예약 취소(= 구독 계속하기). 아직 이용 기간이 남아 있을 때만 노출된다.
  const resumeSubscription = async () => {
    setError(null);
    setSaving(true);
    const res = await apiService.saveSellerVerification(normalizedUserName, {
      membership_cancel_at_period_end: false,
    });
    setSaving(false);
    if (!res.success) {
      setError(res.error || '해지 취소 처리 중 오류가 발생했습니다.');
      return;
    }
    if (res.data) setVerification(res.data);
    flashSuccess('해지 예약이 취소되었습니다. 멤버십이 계속 유지됩니다.');
  };

  // Legacy installs may carry membership_plan === 'live' from the previous single-tier
  // setup — normalizeTier maps it to the new 'commerce' tier so existing subscribers
  // don't lose access.
  const currentPlan: MembershipTier | null = normalizeTier(verification?.membership_plan);

  // 구독 중인 플랜 카드의 상태 + 해지 버튼. 해지 예약이 걸린 동안에는 남은 이용
  // 기간과 "해지 취소"를 대신 보여준다(세 플랜 카드가 같은 UI 를 쓴다).
  const subscribedActions = (subscribedLabel: string) => (
    <div className="space-y-2">
      <div className="flex flex-col sm:flex-row gap-2">
        <div
          className={`flex-1 py-3 px-4 rounded-xl font-bold text-center border text-sm ${
            cancelPending
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : 'bg-green-50 text-green-700 border-green-200'
          }`}
        >
          {cancelPending
            ? `⏳ ${language === 'en' ? 'Cancellation scheduled' : '해지 예약됨'}`
            : `✓ ${subscribedLabel}`}
        </div>
        <button
          type="button"
          onClick={cancelPending ? resumeSubscription : handleCancelSubscription}
          disabled={saving}
          className={`px-4 py-3 rounded-xl font-bold text-sm border transition-all disabled:opacity-50 ${
            cancelPending
              ? 'text-blue-600 border-blue-200 hover:bg-blue-50'
              : 'text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {cancelPending
            ? language === 'en'
              ? 'Keep subscription'
              : '해지 취소'
            : language === 'en'
              ? 'Cancel'
              : '해지하기'}
        </button>
      </div>
      {cancelPending && (
        <p className="text-[12.5px] font-bold text-amber-700 leading-relaxed">
          {endsAtLabel
            ? language === 'en'
              ? `Available until ${endsAtLabel}. No further payments will be charged.`
              : `${endsAtLabel}까지 그대로 이용할 수 있고, 다음 결제는 진행되지 않습니다.`
            : language === 'en'
              ? 'Your membership ends when the paid period is over.'
              : '결제한 이용 기간이 끝나면 자동으로 해지됩니다.'}
        </p>
      )}
    </div>
  );

  // Inside the native app, membership purchases are not offered
  // — digital goods are sold on the website only. Show a neutral notice instead
  // of any plan/pricing or payment UI (App Store / Play Store digital-goods
  // policy). Web behaviour is unchanged.
  if (isNativeApp()) {
    return (
      <main className="p-3 md:p-14 w-full animate-in fade-in duration-500">
        <div className="max-w-xl mx-auto mt-10 md:mt-16 bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-2xl mx-auto mb-4">💎</div>
          <h2 className="text-lg md:text-xl font-black text-slate-900 mb-2">멤버십 안내</h2>
          <p className="text-slate-500 text-sm font-medium leading-relaxed">
            멤버십 구독과 변경은 PICKS Folio 웹사이트에서 관리할 수 있어요. 웹에서 가입한 멤버십은 앱에서도 그대로 이용됩니다.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="p-3 md:p-14 w-full animate-in fade-in duration-500">
      <header className="mb-8 md:mb-12">
        <h2 className="text-xl md:text-3xl font-black text-slate-900">{t('nav.membership', '멤버십 플랜', 'Membership Plans')}</h2>
        <p className="text-slate-500 mt-2 text-sm md:text-base leading-relaxed max-w-3xl">
          {isBrand
            ? language === 'en'
              ? 'Run campaigns end to end — stage links, shipping, feedback and uploads — and request influencer list-ups from PICKSFOLIO. Campaigns are unlimited — pick Starter, Standard or Pro by how many influencers you run each month; performance tracking and Meta boosting start from Standard.'
              : '랭킹 · AI 리스트업 · 캠페인 진행 관리(단계별 링크) · 성과 집계 · Meta 부스팅까지 모든 기능을 쓸 수 있어요. 함께 쓸 인원에 맞춰 스타트(2명) · 브랜드(5명) 중에 고르세요. 캠페인과 캠페인 인플루언서 수에는 제한이 없어요.'
            : language === 'en'
              ? 'Every feature is free — no membership needed. DM automation unlocks for free once your creator application is approved (existing members: register for brand matching).'
              : '멤버십 없이 모든 기능을 무료로 이용할 수 있어요. 자동 디엠은 크리에이터 승인을 받으면 무료로 열립니다(기존 회원은 브랜드 매칭받기 등록).'}
        </p>
      </header>

      {/* 출시 혜택은 직접 연락한 인플루언서에게만 코드로 안내한다. 광고로 들어온 사용자가
          혜택의 존재를 알 필요는 없으므로 구독 전 화면에는 아무 안내도 두지 않는다. */}

      {successMsg && (
        <div className="mb-6 max-w-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold rounded-xl px-4 py-3">
          ✓ {successMsg}
        </div>
      )}

      {error && !confirmOpen && !cancelOpen && (
        <div className="mb-6 max-w-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      {/* 현재 구독 상태 — 다음 결제일, 그리고 해지를 예약했다면 언제까지 쓸 수 있는지.
          플랜 카드가 없는 예전 커머스 멤버십도 여기서 해지할 수 있다. */}
      {!loading && membershipActive && currentPlan && (
        <section className="mb-10 max-w-3xl">
          <div
            className={`rounded-2xl border p-5 md:p-6 ${
              cancelPending
                ? 'bg-amber-50 border-amber-200'
                : promoActive || trialActive
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-blue-50 border-blue-100'
            }`}
          >
            <div className="sm:flex sm:items-center sm:justify-between gap-4">
              <div>
                <p
                  className={`text-[12.5px] font-black uppercase tracking-widest ${
                    cancelPending ? 'text-amber-600' : promoActive || trialActive ? 'text-emerald-600' : 'text-blue-500'
                  }`}
                >
                  {operatorGranted
                    ? language === 'en'
                      ? 'Provided by Picksfolio'
                      : '픽스폴리오 제공'
                    : cancelPending
                    ? language === 'en'
                      ? 'Cancellation scheduled'
                      : '해지 예약'
                    : trialActive
                      ? language === 'en'
                        ? `Free trial · ${trialDaysLeft} days left`
                        : `무료 체험 중 · ${trialDaysLeft}일 남음`
                    : promoActive
                      ? language === 'en'
                        ? 'Launch benefit · free period'
                        : '출시 혜택 · 무료 이용 중'
                      : language === 'en'
                        ? 'Current subscription'
                        : '현재 구독'}
                </p>
                <h3 className="text-base md:text-lg font-black text-slate-900 mt-0.5">
                  {TIER_LABEL[currentPlan]}
                </h3>
                <p className="text-xs md:text-sm text-slate-600 font-medium mt-1 leading-relaxed">
                  {operatorGranted
                    ? endsAtLabel
                      ? `픽스폴리오가 제공한 멤버십이에요. ${endsAtLabel}까지 결제 없이 이용할 수 있어요.`
                      : '픽스폴리오가 제공한 멤버십이에요. 결제 없이 이용할 수 있어요.'
                    : cancelPending
                    ? endsAtLabel
                      ? language === 'en'
                        ? `You keep full access until ${endsAtLabel}. After that the membership ends and no further payment is charged.`
                        : `이미 결제한 이용 기간인 ${endsAtLabel}까지는 모든 기능을 그대로 이용할 수 있습니다. 그 이후에는 자동으로 해지되며, 다음 달부터 결제되지 않습니다.`
                      : language === 'en'
                        ? 'Your membership ends when the paid period is over.'
                        : '결제한 이용 기간이 끝나면 자동으로 해지됩니다.'
                    : trialActive && trialUntilLabel
                      ? language === 'en'
                        ? `Free until ${trialUntilLabel}. From that date ₩${promoMonthlyPrice.toLocaleString()} is charged monthly to your registered payment method. Cancel before then and nothing is charged.`
                        : `${trialUntilLabel}까지 무료로 이용해요. 그날부터 등록한 결제 수단으로 월 ${promoMonthlyPrice.toLocaleString()}원이 자동결제되고, 그 전에 해지하면 결제되지 않아요.`
                    : promoActive && promoFreeUntilLabel
                      ? language === 'en'
                        ? `Launch benefit — free until ${promoFreeUntilLabel}. From that date ₩${promoMonthlyPrice.toLocaleString()} is charged monthly to your registered card. Cancel before then and nothing is charged.`
                        : `출시 혜택으로 ${promoFreeUntilLabel}까지 무료로 이용합니다. 그 날부터 등록한 카드로 월 ${promoMonthlyPrice.toLocaleString()}원이 자동결제되며, 그 전에 해지하면 결제되지 않습니다.`
                      : endsAtLabel
                        ? language === 'en'
                          ? `Next payment on ${endsAtLabel} · billed monthly on your signup date.`
                          : `다음 결제일은 ${endsAtLabel}이며, 가입일 기준 매월 자동결제됩니다.`
                        : language === 'en'
                          ? 'Billed monthly on your signup date.'
                          : '가입일 기준 매월 자동결제됩니다.'}
                </p>
              </div>
              {!isTeamMember && !operatorGranted && <div className="shrink-0 mt-4 sm:mt-0">
                <button
                  type="button"
                  onClick={cancelPending ? resumeSubscription : handleCancelSubscription}
                  disabled={saving}
                  className={`w-full sm:w-auto px-5 py-3 rounded-xl font-bold text-sm border transition-all disabled:opacity-50 ${
                    cancelPending
                      ? 'bg-white text-blue-600 border-blue-200 hover:bg-blue-50'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cancelPending
                    ? language === 'en'
                      ? 'Keep subscription'
                      : '해지 취소하고 계속 이용'
                    : language === 'en'
                      ? 'Cancel membership'
                      : '멤버십 해지하기'}
                </button>
              </div>}
            </div>
          </div>
        </section>
      )}

      {/* 플랜 — 지금 판매하는 플랜은 브랜드 전용 멤버십(스타트 · 브랜드, 엔터프라이즈는 문의)이다.
          자동 디엠 플랜 · 예전 플랜(스탠다드 · AI 협업 · 프로)은 새로 구독할 수 없고, 구독 중이던
          사람은 다음 결제일까지 그대로 쓴다. */}
      <section className="mb-12">
        {isBrand ? (
          <div className="space-y-3">
            {!loading && trialEligible && !isTeamMember && (
              <div className="py-3.5 px-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-sm font-black text-emerald-700">첫 한 달 무료</p>
                <p className="text-xs font-bold text-emerald-700/80 mt-0.5 leading-relaxed">
                  결제 수단을 등록하면 30일 동안 무료로 모든 기능을 써 볼 수 있어요. 체험 중 해지하면 결제되지 않고, 해지하지 않으면 체험이 끝나는 날부터 매월 자동결제돼요.
                </p>
              </div>
            )}
            {membershipActive && (currentPlan === 'brand_dm' || currentPlan === 'pro') && !isTeamMember && (
              <div className="py-3 px-4 rounded-xl text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 leading-relaxed">
                {language === 'en'
                  ? 'Your current plan is no longer sold and ends on its next billing date without a charge. Every membership includes DM automation.'
                  : '이용 중인 플랜은 판매가 종료되어 다음 결제일에 추가 결제 없이 끝나요. 멤버십에는 자동 디엠이 포함되어 있습니다.'}
              </div>
            )}
            {loading ? (
              <div className="text-slate-400 text-sm font-bold">{t('common.loading', '상태 확인 중...', 'Checking status...')}</div>
            ) : (
              <BrandPlanSection
                onSubscribe={(tier) => handleStartSubscribe(tier)}
                trialEligible={trialEligible}
                subscribedActions={subscribedActions}
                isTeamMember={isTeamMember}
                saving={saving}
                onOpenTeam={onOpenTeam}
                onChanged={loadVerification}
                refreshKey={verification?.membership_plan + String(verification?.next_billing_date || '') + String(verification?.membership_cancel_at_period_end)}
              />
            )}
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 p-6 md:p-8 max-w-xl">
            <h4 className="font-black text-slate-900 text-lg mb-3">
              {language === 'en' ? 'Everything is free' : '모든 기능이 무료예요'}
            </h4>
            <ul className="space-y-2 text-sm text-slate-600">
              <li className="flex items-start gap-2"><span className="text-green-500 font-bold shrink-0">✓</span>영상 업로드 · 콘텐츠 업로드</li>
              <li className="flex items-start gap-2"><span className="text-green-500 font-bold shrink-0">✓</span>캠페인 AI(콘텐츠 기획 AI)</li>
              <li className="flex items-start gap-2"><span className="text-green-500 font-bold shrink-0">✓</span>인사이트 메뉴</li>
              <li className="flex items-start gap-2"><span className="text-green-500 font-bold shrink-0">✓</span><strong>자동 디엠</strong>은 <strong>크리에이터 승인</strong>을 받으면 무료로 열립니다(기존 회원은 브랜드 매칭받기 등록)</li>
            </ul>
          </div>
        )}
      </section>

      <section className="max-w-2xl">
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 md:p-6">
          <h4 className="font-bold text-slate-700 mb-3 flex items-center gap-2">
            <span>ℹ️</span> 안내사항
          </h4>
          <ul className="list-disc pl-5 space-y-2 text-sm text-slate-500 marker:text-slate-400">
            {!isBrand && <li>멤버십으로 잠겨 있던 기능(영상 업로드 · 캠페인 AI · 인사이트)은 모두 무료로 열렸습니다.</li>}
            {!isBrand && <li>새로 가입한 인플루언서의 자동 디엠은 <strong>크리에이터 지원서</strong>를 내고 승인을 받으면 결제 없이 이용할 수 있습니다. 기존 회원은 <strong>브랜드 매칭받기</strong>를 등록하면 바로 이용할 수 있습니다. 담당자가 리스트업한 캠페인 제안을 계속 거절하면 담당자 판단으로 이용이 중단될 수 있고, 유가시딩 캠페인 제안을 수락하면 다시 열립니다.</li>}
            <li>브랜드 멤버십은 스타트(월 189,000원 · 대표 + 팀원 1명) · 브랜드(월 367,000원 · 대표 + 팀원 4명) 두 등급이고, 엔터프라이즈는 따로 문의해 주세요. 표시 금액은 부가세 포함이며, 가입일 기준 매월 자동결제되고 언제든 해지할 수 있습니다.</li>
            <li>모든 기능(랭킹 · AI 리스트업 · 캠페인 진행 관리 · 성과 집계 · Meta 부스팅)을 쓸 수 있고, 캠페인과 캠페인 인플루언서 수에는 제한이 없습니다.</li>
            <li>AI 리스트업은 크레딧으로 이용해요(스타트 월 1,000 · 브랜드 월 2,500). 찾은 인플루언서 1명당 15 크레딧이 차감되고, 결제일마다 새로 채워지며 남은 크레딧은 넘어가지 않습니다.</li>
            <li>등급을 올리면 남은 기간만큼 차액이 바로 결제되고 크레딧이 바로 늘어납니다. 내리면 다음 결제일부터 적용됩니다.</li>
            <li>직원을 내보내면 그 좌석은 비어 추가 비용 없이 다른 직원을 초대할 수 있습니다.</li>
            <li>예전 자동 디엠 플랜(월 5,900원)은 판매를 종료했습니다. 구독 중이던 브랜드는 다음 결제일까지 그대로 이용하고, 그날 추가 결제 없이 종료됩니다.</li>
            <li><strong>해지하면 이미 결제한 이용 기간까지는 그대로 이용</strong>할 수 있고, 그 다음 달부터 자동결제가 중단됩니다. 종료일 전까지는 “해지 취소”로 구독을 계속할 수 있습니다.</li>
            {isBrand && <li>예전 브랜드 멤버십(라이트 · 그로스 · 스타터 · 스탠다드 · 프로)을 이용 중이라면 지금 조건 그대로 계속 이용할 수 있습니다. 새로 가입할 때는 스타트 · 브랜드 중에서 고르시면 됩니다.</li>}
            <li>{isBrand
              ? '예전 멤버십(스탠다드 월 4,900원 · AI 협업 월 6,900원 · 프로 월 18,700원)은 판매를 종료했습니다. 지금의 브랜드 멤버십과는 다른 상품이며, 구독 중이었다면 다음 결제일에 추가 결제 없이 종료됩니다.'
              : '예전 멤버십(스탠다드 · AI 협업 · 프로)을 구독 중이었다면 다음 결제일에 추가 결제 없이 종료됩니다.'}</li>
            <li><strong>표시된 모든 금액은 부가세(VAT 10%)가 포함된 금액</strong>입니다. 결제 시 추가로 청구되는 금액은 없습니다.</li>
            <li>디엠 자동화는 인스타그램 댓글에 반응해 자동으로 DM을 보내고, 키워드별 응답 문구와 발송 이력을 관리할 수 있습니다. 인스타그램 프로페셔널(비즈니스 · 크리에이터) 계정 연동이 필요합니다.</li>
          </ul>
        </div>
      </section>

      {/* 아래 세 창의 닫기(×) 버튼은 32px 이었다. 손끝이 닿는 최소 크기(44px)보다
          작아서 휴대폰에서는 눌렀다고 생각했는데 안 닫히는 일이 생긴다. 창을 닫는
          유일한 버튼이 그러면 사용자는 갇힌 것으로 받아들인다. 휴대폰에서만 44px 로
          키우고(마우스로는 32px 도 충분하니 md 부터는 그대로), 늘어난 12px 은 음수
          마진으로 머리말의 여백(px-5 py-4) 안으로 흘려보낸다 — 그래야 머리말이
          두꺼워져 본문이 볼 높이를 빼앗기지 않는다. */}
      {/* 해지 안내 모달 — 해지해도 결제한 이용 기간은 남는다는 점을 먼저 알린다. */}
      {cancelOpen && (
        <div className="modal-overlay fixed inset-0 z-[210] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center animate-in fade-in duration-200">
          <div className="modal-card bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <p className="text-xs font-black text-amber-500 uppercase tracking-widest">
                  {currentPlan ? TIER_LABEL[currentPlan] : '멤버십'}
                </p>
                <h3 className="text-lg font-black text-slate-900">
                  {language === 'en' ? 'Cancel membership' : '멤버십 해지 안내'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => { setCancelOpen(false); setError(null); }}
                className="whitespace-nowrap shrink-0 w-11 h-11 md:w-8 md:h-8 -my-1.5 -mr-2 md:my-0 md:mr-0 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-400 text-2xl md:text-xl"
                aria-label="닫기"
              >
                ×
              </button>
            </div>
            <div className="modal-body p-5 space-y-4">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              {endsAtLabel ? (
                <>
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                    <p className="text-[12.5px] font-black text-amber-600 uppercase tracking-widest mb-1">
                      {language === 'en' ? 'Available until' : '이용 가능 기간'}
                    </p>
                    <p className="text-2xl font-black text-amber-700">{endsAtLabel}</p>
                    <p className="text-xs font-bold text-amber-600 mt-2">
                      {language === 'en'
                        ? 'Access continues to the end of the period you already paid for.'
                        : '이미 결제한 이용 기간까지는 그대로 이용할 수 있습니다.'}
                    </p>
                  </div>
                  <ul className="space-y-2 text-xs md:text-sm text-slate-600 font-medium">
                    <li className="flex items-start gap-2">
                      <span className="text-amber-500 font-bold shrink-0">•</span>
                      {language === 'en'
                        ? `You keep every membership feature until ${endsAtLabel} — this month's payment is not wasted.`
                        : <span><strong>{endsAtLabel}까지</strong> 멤버십 전용 기능을 모두 그대로 이용할 수 있습니다. 이번 달 결제분은 남은 기간 동안 사용됩니다.</span>}
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-amber-500 font-bold shrink-0">•</span>
                      {language === 'en'
                        ? 'From next month there is no automatic payment — the membership ends by itself.'
                        : <span><strong>다음 달부터 결제되지 않습니다.</strong> 종료일이 지나면 자동결제 없이 멤버십이 해지됩니다.</span>}
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-amber-500 font-bold shrink-0">•</span>
                      {language === 'en'
                        ? 'Already-paid months are not refunded; you use the remaining period instead.'
                        : '이미 결제한 이용료는 환불되지 않고, 남은 기간 이용으로 대체됩니다.'}
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-amber-500 font-bold shrink-0">•</span>
                      {language === 'en'
                        ? 'You can undo this any time before the end date with "Keep subscription".'
                        : '종료일 전까지는 “해지 취소”로 구독을 계속할 수 있습니다.'}
                    </li>
                  </ul>
                </>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs md:text-sm text-slate-600 font-medium leading-relaxed">
                  {language === 'en'
                    ? 'This membership has no remaining paid period, so it ends as soon as you cancel and membership-only features become unavailable.'
                    : '남은 결제 기간이 없는 멤버십이라 해지하면 바로 종료되며, 멤버십 전용 기능을 이용할 수 없습니다.'}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => { setCancelOpen(false); setError(null); }}
                  disabled={saving}
                  className="flex-1 py-3 rounded-xl font-bold text-sm text-slate-600 border border-slate-200 hover:bg-slate-50 transition-all disabled:opacity-50"
                >
                  {language === 'en' ? 'Keep my membership' : '멤버십 유지하기'}
                </button>
                <button
                  type="button"
                  onClick={confirmCancelSubscription}
                  disabled={saving}
                  className="flex-1 py-3 rounded-xl font-bold text-sm text-white bg-slate-800 hover:bg-slate-900 transition-all shadow-md disabled:opacity-50"
                >
                  {saving
                    ? language === 'en'
                      ? 'Processing...'
                      : '처리 중...'
                    : endsAtLabel
                      ? language === 'en'
                        ? 'Cancel at period end'
                        : '남은 기간 후 해지하기'
                      : language === 'en'
                        ? 'Cancel now'
                        : '해지하기'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 결제 확인 창. z-[210] 인 이유가 있다 — 대시보드의 모바일 아래 막대가
          z-[100], 그 서랍이 z-[200] 이라, 예전처럼 z-50 으로 두면 막대가 창의
          아래쪽을 덮어 결제 버튼을 가렸다(문의로 들어온 그 화면이다).
          크기는 .modal-overlay / .modal-card / .modal-body 세 클래스가 잡는다:
          내용이 길어도 본문만 스크롤하고 결제 버튼 줄은 화면 안에 남는다. */}
      {confirmOpen && (
        <div className="modal-overlay fixed inset-0 z-[210] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center animate-in fade-in duration-200">
          <div className="modal-card bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <p className="text-xs font-black text-blue-500 uppercase tracking-widest">{TIER_LABEL[selectedTier]}</p>
                <h3 className="text-lg font-black text-slate-900">구독 결제 확인</h3>
              </div>
              <button
                type="button"
                onClick={closeConfirm}
                className="whitespace-nowrap shrink-0 w-11 h-11 md:w-8 md:h-8 -my-1.5 -mr-2 md:my-0 md:mr-0 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-400 text-2xl md:text-xl"
                aria-label="닫기"
              >
                ×
              </button>
            </div>
            <div className="modal-body p-5 space-y-4">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-lg px-3 py-2">
                  {error}
                </div>
              )}
              {!promo && trialEligible ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                  <p className="text-xs font-black text-emerald-600 mb-1">첫 한 달 무료 · 오늘 결제 금액</p>
                  <p className="text-3xl font-black text-emerald-700">
                    0<span className="text-sm font-bold ml-1">원</span>
                  </p>
                  <p className="text-xs font-bold text-emerald-600 mt-2">
                    {trialPreviewDate}부터 월 {TIER_PRICE[selectedTier].toLocaleString()}원(부가세 포함) 자동결제 · 그 전에 해지하면 결제되지 않아요
                  </p>
                </div>
              ) : promo ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                  <p className="text-xs font-black text-emerald-600 uppercase tracking-widest mb-1">오늘 결제 금액</p>
                  <p className="text-3xl font-black text-emerald-700">
                    0<span className="text-sm font-bold ml-1">원</span>
                  </p>
                </div>
              ) : (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                  <p className="text-xs font-black text-blue-500 uppercase tracking-widest mb-1">월 구독료 (부가세 포함)</p>
                  <p className="text-3xl font-black text-blue-700">{TIER_PRICE[selectedTier].toLocaleString()}<span className="text-sm font-bold ml-1">원 / 월</span></p>
                  <p className="text-xs font-bold text-blue-500 mt-2">
                    지금 첫 달 결제 · 가입일 기준 매월 자동결제 · 언제든 해지 가능
                  </p>
                </div>
              )}

              <div>
                <p className="text-[12.5px] font-black text-slate-500 uppercase tracking-widest mb-2">결제 수단</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethod('CARD')}
                    className={`py-3 px-2 rounded-xl border-2 text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                      payMethod === 'CARD'
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span>💳</span>
                    <span className="whitespace-nowrap">신용카드</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod('KAKAOPAY')}
                    className={`py-3 px-2 rounded-xl border-2 text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                      payMethod === 'KAKAOPAY'
                        ? 'border-yellow-400 bg-yellow-50 text-yellow-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span className="font-black text-yellow-700">pay</span>
                    <span className="whitespace-nowrap">카카오페이</span>
                  </button>
                </div>
                {payMethod === 'CARD' && (
                  <div className="mt-3 space-y-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="cc-number"
                      maxLength={19}
                      value={cardForm.number}
                      onChange={(e) => setCardForm({ ...cardForm, number: e.target.value })}
                      placeholder="카드번호 (숫자만)"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:border-blue-400"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="cc-exp"
                        maxLength={5}
                        value={cardForm.expiry}
                        onChange={(e) => setCardForm({ ...cardForm, expiry: e.target.value })}
                        placeholder="유효기간 MM/YY"
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:border-blue-400"
                      />
                      <input
                        ref={birthRef}
                        type="text"
                        inputMode="numeric"
                        name="cardHolderBirth"
                        autoComplete="off"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        data-form-type="other"
                        maxLength={10}
                        value={cardForm.birth}
                        onChange={(e) => setCardForm({ ...cardForm, birth: e.target.value })}
                        placeholder="생년월일 6자리"
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:border-blue-400"
                      />
                    </div>
                    <input
                      ref={pw2Ref}
                      type="password"
                      inputMode="numeric"
                      name="cardPasswordTwoDigits"
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                      maxLength={2}
                      value={cardForm.pw2}
                      onChange={(e) => setCardForm({ ...cardForm, pw2: e.target.value })}
                      placeholder="카드 비밀번호 앞 2자리"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:border-blue-400"
                    />
                    <p className="text-[12.5px] text-slate-400 font-medium leading-relaxed">
                      {promo
                        ? <>입력한 카드는 <strong className="text-slate-600">무료 기간이 끝난 뒤 자동결제</strong>에 사용됩니다(오늘은 결제되지 않습니다).</>
                        : <>입력한 카드로 <strong className="text-slate-600">매월 같은 날 자동으로 결제</strong>됩니다(첫 달은 지금 결제).</>}
                      {' '}카드 정보는 결제사로만 전달되어 자동결제용 결제키로 바뀌며 픽스폴리오에는 저장되지 않습니다.
                      법인카드는 생년월일 대신 사업자등록번호 10자리를 입력하세요.
                    </p>
                  </div>
                )}
                {payMethod === 'KAKAOPAY' && (
                  <p className="text-[12.5px] text-slate-400 font-medium mt-2 leading-relaxed">
                    카카오톡 앱에서 카카오페이로 간편하게 결제됩니다.
                    {promo
                      ? ' 등록한 카카오페이는 무료 기간이 끝난 뒤 자동결제에 사용됩니다(오늘은 결제되지 않습니다).'
                      : ' 등록하면 가입일 기준 매월 자동결제됩니다(첫 달은 지금 결제).'}
                  </p>
                )}
                {/* 출시 혜택 코드(프로 플랜 무료 기간)는 판매를 종료했다. 코드 입력칸을 두지 않는다. */}
              </div>
              <div className="text-xs text-slate-500 space-y-1">
                <p>✓ 구독 즉시 자동 디엠을 이용할 수 있습니다.</p>
                {promo ? (
                  <p>
                    ✓ {formatDate(promo.freeUntil) ? `${formatDate(promo.freeUntil)}부터 ` : '무료 기간이 끝나면 '}
                    월 {promo.monthlyPriceKrw.toLocaleString()}원이 자동결제되며, 그 전에 해지하면 결제되지 않습니다.
                  </p>
                ) : trialEligible ? (
                  <>
                    <p>✓ 오늘은 결제되지 않고, {trialPreviewDate}부터 월 {TIER_PRICE[selectedTier].toLocaleString()}원이 매월 자동결제됩니다.</p>
                    <p>✓ 체험 중 언제든 멤버십 화면에서 해지할 수 있고, 해지하면 체험이 끝나는 날 종료되어 결제되지 않습니다.</p>
                    <p>✓ 결제일 7일 전과 하루 전에 멤버십 화면에서 다시 알려 드려요. 무료 체험은 계정당 한 번이에요.</p>
                    <label className="flex items-start gap-2 pt-1 text-slate-700 font-bold cursor-pointer">
                      <input type="checkbox" checked={trialAgree} onChange={e => setTrialAgree(e.target.checked)} className="mt-0.5" />
                      <span>무료 체험 후 {trialPreviewDate}부터 월 {TIER_PRICE[selectedTier].toLocaleString()}원이 자동결제되는 것에 동의합니다.</span>
                    </label>
                  </>
                ) : (
                  <p>✓ 가입일 기준 매월 자동결제되며, 해지하면 결제한 기간이 끝나는 날 종료됩니다.</p>
                )}
              </div>
              <p className="text-[12.5px] text-slate-400 leading-relaxed">
                구독을 시작하면 인스타그램 디엠 자동화(댓글 → 자동 DM · 키워드별 응답 · 발송 이력)가 즉시 활성화됩니다.
              </p>
            </div>
            <div className="shrink-0 px-5 py-4 border-t border-slate-100 flex gap-2">
              <button
                type="button"
                onClick={closeConfirm}
                disabled={saving}
                className="px-4 py-2.5 rounded-xl text-sm font-bold border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={confirmSubscribe}
                disabled={saving}
                className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-bold text-white transition-all disabled:opacity-50 ${
                  payMethod === 'KAKAOPAY'
                    ? 'bg-gradient-to-r from-yellow-400 to-amber-400 hover:from-yellow-500 hover:to-amber-500 text-yellow-900'
                    : 'bg-gradient-to-r from-blue-600 to-pink-500 hover:from-blue-700 hover:to-pink-600'
                }`}
              >
                {saving
                  ? '처리 중...'
                  : promo
                    ? '0원으로 구독 시작'
                    : trialEligible
                      ? '한 달 무료로 시작하기'
                    : payMethod === 'CARD'
                      ? `${TIER_PRICE[selectedTier].toLocaleString()}원 결제하고 자동결제 시작`
                      : `${TIER_PRICE[selectedTier].toLocaleString()}원으로 구독 시작`}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

export default MembershipPlan;
