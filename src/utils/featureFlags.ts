/**
 * 어필리에이트 스토어(ZVZO 방식 — 입점 신청 → 운영자 승인 → 상품 등록 → 인플루언서 신청).
 *
 * 전체 공개 여부는 두 곳에만 있다: 화면은 이 파일의 AFFILIATE_STORE_OPEN, 서버는
 * netlify/functions/_shared/store-testers.mts 의 STORE_OPEN. 둘을 함께 고친다.
 * 공개를 끄면(false) 아래 테스트 계정에만 메뉴가 보인다.
 */
export const AFFILIATE_STORE_OPEN = true;

export const AFFILIATE_STORE_TESTERS = ['dnwlsdnwls', 'inplace'];

/**
 * 어필리에이트 메뉴를 화면에 보일지.
 *
 * 브랜드 · 인플루언서 대시보드의 어필리에이트 · MY 어필리에이트 메뉴와 홈의 어필리에이트
 * 소개. 서버(store-testers.mts 의 STORE_OPEN)는 이 값과 상관없이 돌아가므로, 꺼도 이미 생긴
 * 주문 · 환불 · 정산과 구매자 주문 내역은 계속 동작한다.
 */
// 2026-11-30: 캠페인 도구에 집중하려고 어필리에이트 메뉴를 다시 숨긴다(브랜드 · 인플루언서 메뉴 · 홈 소개 · 이력의 어필리에이트 탭).
// 주문 · 환불 · 정산 · 구매자 주문 내역은 그대로 동작한다. true 로 바꾸면 돌아온다.
// 2026-12-10: 멤버십을 없애고 브랜드를 무료로 연다. 어필리에이트(픽스폴리오 결제 · 수수료)가 수익원이라 메뉴를 다시 보인다.
export const AFFILIATE_MENUS_VISIBLE = true;

/**
 * 캠페인(리스트업) 메뉴를 화면에 보일지.
 *
 * 2026-11-29: 의류 어필리에이트에 집중하려고 캠페인 방식을 숨긴다 — 브랜드 캠페인 메뉴 ·
 * 대시보드 캠페인 카드 · 팀원 관리, 인플루언서 MY 캠페인, 운영 콘솔 캠페인 탭. 캠페인 이력은
 * 어필리에이트 이력을 보여 준다. 화면 · 서버 코드는 남겨 두었으므로 true 로 바꾸면 그대로 돌아온다.
 *
 * 2026-11-29: 캠페인을 브랜드 · 대행사가 직접 운영하는 도구(CAMPAIGN_TOOL_MODE)로 바꾸고 다시 연다.
 * 어필리에이트 메뉴도 함께 보인다. 캠페인 이력은 캠페인 / 어필리에이트를 탭으로 고른다.
 */
export const CAMPAIGN_MENUS_VISIBLE = true;

/** 구매자 주문 내역 링크(개인 페이지 바닥). 메뉴를 숨겨도 이미 산 사람은 주문을 확인해야 한다. */
export function canSeeAffiliateOrders(username: string | null | undefined): boolean {
  if (AFFILIATE_STORE_OPEN) return true;
  const name = String(username || '').trim().toLowerCase().replace(/^biz\//, '');
  return AFFILIATE_STORE_TESTERS.includes(name);
}

export function canSeeAffiliateStore(username: string | null | undefined): boolean {
  if (!AFFILIATE_MENUS_VISIBLE) return false;
  if (AFFILIATE_STORE_OPEN) return true;
  const name = String(username || '').trim().toLowerCase().replace(/^biz\//, '');
  return AFFILIATE_STORE_TESTERS.includes(name);
}

/**
 * 캠페인 도구 모드(서버는 netlify/functions/_shared/campaign-tool-mode.mts — 함께 바꾼다).
 *
 * 2026-11-29: 캠페인을 브랜드 · 대행사가 직접 운영하는 도구로 바꾼다. 등록하면 운영 승인 없이 바로
 * 진행되고, 인플루언서는 인스타 프로필 링크로 직접 추가한다(엑셀 · 리스트업 · 선정 한도 없음).
 * 일정 변경 · 취소 · 지급 완료도 브랜드가 한다.
 */
export const CAMPAIGN_TOOL_MODE = true;

/**
 * 쇼핑몰 운영실(브랜드 대시보드 홈 · 운영 메뉴 — 통합 매출 · 상품 등록 · 콘텐츠 스튜디오 ·
 * CS·리뷰 · 브랜드 기억 · 채널 연결). 서버는 netlify/functions/_shared/ops-room.mts 의
 * OPS_ROOM_OPEN 을 본다 — 함께 고친다. 꺼져 있으면 아래 테스트 계정에만 보인다.
 */
export const OPS_ROOM_OPEN = false;

/**
 * 쇼핑몰 운영실 화면 전체 스위치(2026-12-29: 어필리에이트 중심으로 되돌림). false 면 테스트 계정 · 카페24 앱 브랜드도
 * 예전 대시보드(홈 · 인플루언서 찾기 · 어필리에이트 · 캠페인)를 본다. 운영실 코드와 데이터는 그대로 두고 화면만 숨긴다.
 */
export const OPS_ROOM_VISIBLE = false;

export const OPS_ROOM_TESTERS = ['inplace'];

export function canSeeOpsRoom(username: string | null | undefined): boolean {
  if (OPS_ROOM_OPEN) return true;
  const name = String(username || '').trim().toLowerCase().replace(/^biz\//, '');
  return OPS_ROOM_TESTERS.includes(name);
}

/**
 * 카페24 앱으로 들어온 브랜드. 카페24 관리자 → /cafe24/app 이 이 세션에 표시를 남기면, 대시보드가
 * 계정별로 기억한다. 이 계정엔 운영실을 열고, 마케팅 메뉴(인플루언서 · 어필리에이트 · 캠페인)는 숨긴다.
 */
export function cafe24AppAccount(username: string | null | undefined): boolean {
  const name = String(username || '').trim().toLowerCase().replace(/^biz\//, '');
  if (!name || typeof window === 'undefined') return false;
  const key = `picks_cafe24_app:${name}`;
  try {
    if (window.sessionStorage.getItem('picks_cafe24_app') === '1') {
      window.localStorage.setItem(key, '1');
      window.sessionStorage.removeItem('picks_cafe24_app');
    }
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
