/**
 * 인앱 브라우저(인스타그램 · 페이스북 · 카카오톡 등)에서 가입 · 로그인 · 대시보드를
 * 열면 바깥 브라우저(사파리 · 크롬)로 넘긴다.
 *
 * 왜: iOS 26 의 인스타그램 앱 안 브라우저에서 지원서 입력칸에 글자가 들어가지 않는다는
 * 신고가 있었다. 칸은 선택되고 키보드도 뜨는데 입력만 안 된다. 같은 화면이 사파리에서는
 * 된다. 우리 코드로 고칠 수 있는 문제가 아니라서, 계정 화면은 처음부터 바깥 브라우저에서
 * 열리게 한다.
 *
 * 개인페이지(인스타 프로필 링크로 들어오는 곳)와 상품 · 공개 링크는 건드리지 않는다.
 * 방문자를 인스타 밖으로 내보내면 안 되는 화면이다.
 *
 * 넘기는 방법:
 * - 안드로이드: intent:// 로 기본 브라우저를 연다. 실패하면 같은 주소로 돌아온다.
 * - 카카오톡: kakaotalk://web/openExternal 로 바깥 브라우저를 연다.
 * - iOS: x-safari-https:// 로 사파리를 연다. 앱이 막으면 아무 일도 없으므로, 화면 위에
 *   "사파리로 열기" 안내를 따로 띄운다(InAppBrowserNotice).
 *
 * 같은 주소에서 한 번만 시도한다. 넘어가지 못하고 돌아온 경우 계속 튕기지 않게 한다.
 */

const IN_APP_UA = /Instagram|FBAN|FBAV|FB_IAB|KAKAOTALK|NAVER\(inapp|NAVER \(inapp|Line\/|everytimeApp|band_/i;

const ACCOUNT_PATH = /^\/(signup|login|admin|setup-link|operator|operator-login|manager|business[/-](signup|login|admin|join))(\/|$)/i;

export function isEscapableInApp(): boolean {
  if (typeof navigator === 'undefined') return false;
  return IN_APP_UA.test(navigator.userAgent || '');
}

export function isAccountPath(pathname: string): boolean {
  return ACCOUNT_PATH.test(pathname || '/');
}

type Platform = 'ios' | 'android' | 'other';

function platform(): Platform {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/** 바깥 브라우저로 여는 주소. 만들 수 없으면 빈 문자열. */
export function externalBrowserUrl(url: string = window.location.href): string {
  const ua = navigator.userAgent || '';
  if (/KAKAOTALK/i.test(ua)) return `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
  const p = platform();
  if (p === 'android') {
    const noScheme = url.replace(/^https?:\/\//i, '');
    return `intent://${noScheme}#Intent;scheme=https;S.browser_fallback_url=${encodeURIComponent(url)};end`;
  }
  // 인스타그램 iOS 는 x-safari- 주소를 막는다(눌러도 반응 없음, 2026-12 확인).
  // 그때는 빈 값을 줘서 안내 문구로 ··· 메뉴를 쓰게 한다.
  if (p === 'ios') return /Instagram/i.test(ua) ? '' : `x-safari-${url}`;
  return '';
}

/**
 * 지금 화면이 계정 화면이고 인앱 브라우저라면 바깥 브라우저로 넘긴다.
 * 같은 주소에서는 한 번만 시도한다.
 */
export function maybeEscapeInAppBrowser(): void {
  try {
    if (!isEscapableInApp()) return;
    if (!isAccountPath(window.location.pathname)) return;
    // 로그인 · 연동이 돌아오는 중이면 넘기지 않는다. 바깥 브라우저에는 이 세션이 없어서
    // 로그인이 끊긴다.
    if (/[?&](code|state|error|ig_[a-z_]+|from|token)=/i.test(window.location.search)) return;
    if (/access_token|refresh_token|error=/i.test(window.location.hash)) return;
    const key = `pf_inapp_escape:${window.location.pathname}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    const target = externalBrowserUrl();
    if (target) window.location.href = target;
  } catch {
    // 넘기지 못해도 화면은 그대로 쓴다. 안내 배너가 남는다.
  }
}
