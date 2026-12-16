
import React, { useState, useEffect, useRef, useCallback } from 'react';
import SiteHeader from './components/SiteHeader';
import HomeLanding from './components/HomeLanding';
import ErrorBoundary from './components/ErrorBoundary';
import AuthLoadingScreen from './components/AuthLoadingScreen';
import CreatorDashboardGate from './components/CreatorDashboardGate';
import Footer from './components/Footer';
import { supabase, withTimeout, safeFetchProfile } from './services/supabase';
// 탭마다 계정 슬롯을 나눠, 일반 유저 · 비즈니스 · 운영자를 동시에 열어 두고 써도
// 새로고침에서 서로의 로그인이 풀리지 않게 한다. 자세한 이유는 모듈 주석에 있다.
import {
  sessionGet,
  sessionSet,
  sessionRemove,
  scopedKey,
  getAccountScope,
  setAccountScope,
  ownPicksKeys,
  ownSupabaseKeys,
  hasOwnSupabaseSession,
  clearTabStateKeepScope,
} from './utils/accountScope';
// 실패한 dynamic import() 를 재시도하고, 그래도 안 되면 오류를 던져 오류 경계가
// 안내하게 하는 래퍼. 구현과 이유는 utils/lazyRoute.tsx 에 있다.
import { lazyWithRetry, LazyRoute } from './utils/lazyRoute';
import { isKakaoSdkSignedIn } from './utils/kakaoLogin';

const UserPage = lazyWithRetry(() => import('./components/UserPage'));
const CampaignShowcase = lazyWithRetry(() => import('./components/CampaignShowcase'));
// Auth and the logged-in dashboard are not needed for the public homepage, so
// they are code-split out of the initial bundle for a faster first paint.
const LoginPage = lazyWithRetry(() => import('./components/LoginPage'));
const AdminDashboard = lazyWithRetry(() => import('./components/AdminDashboard'));
const LinkManagement = lazyWithRetry(() => import('./components/LinkManagement'));
const DmAutomation = lazyWithRetry(() => import('./components/DmAutomation'));
const CreatorInsights = lazyWithRetry(() => import('./components/CreatorInsights'));
const BusinessProposalForm = lazyWithRetry(() => import('./components/BusinessProposalForm'));
const BusinessDashboard = lazyWithRetry(() => import('./components/BusinessDashboard'));
const BusinessCalendar = lazyWithRetry(() => import('./components/BusinessCalendar'));
const OpenScheduleManagement = lazyWithRetry(() => import('./components/OpenScheduleManagement'));
const UserCampaignBrowse = lazyWithRetry(() => import('./components/UserCampaignBrowse'));
const CreatorCampaignCollabs = lazyWithRetry(() => import('./components/CreatorCampaignCollabs'));
// 어필리에이트 스토어(ZVZO 방식) 인플루언서 화면. 공개 여부는 utils/featureFlags.ts 에서 정한다.
import { AFFILIATE_MENUS_VISIBLE, CAMPAIGN_MENUS_VISIBLE, canSeeAffiliateStore } from './utils/featureFlags';
const CreatorAffiliateStore = lazyWithRetry(() => import('./components/affiliateStore/CreatorAffiliateStore'));
const MembershipPlan = lazyWithRetry(() => import('./components/MembershipPlan'));
const OperatorLogin = lazyWithRetry(() => import('./components/OperatorLogin'));
const OperatorDashboard = lazyWithRetry(() => import('./components/OperatorDashboard'));
const SetupLink = lazyWithRetry(() => import('./components/SetupLink'));
const TermsOfService = lazyWithRetry(() => import('./components/TermsOfService'));
const PrivacyPolicy = lazyWithRetry(() => import('./components/PrivacyPolicy'));
const BusinessSignupPage = lazyWithRetry(() => import('./components/BusinessSignupPage'));
const BusinessLoginPage = lazyWithRetry(() => import('./components/BusinessLoginPage'));
const BusinessJoinPage = lazyWithRetry(() => import('./components/BusinessJoinPage'));
const BusinessEnterpriseDashboard = lazyWithRetry(() => import('./components/BusinessEnterpriseDashboard'));
const UserSettlement = lazyWithRetry(() => import('./components/UserSettlement'));
// 담당자 대시보드. 운영자가 배정한 일반 계정만 들어온다.
const ManagerDashboard = lazyWithRetry(() => import('./components/manager/ManagerDashboard'));
import { openExternalUrl } from './utils/externalLink';
import { isNativeApp, isPersistentLoginEnv } from './utils/appEnv';
import { rememberTab, resumedTab } from './utils/resumeTab';

/**
 * 화면 코드(청크)를 받아오는 동안 띄우는 로딩 화면. 로그인 · 가입 계열은 모두
 * 이 하나만 쓴다 — 홈과 같은 종이색 · 같은 PICKS 표시라, 홈에서 버튼을 누른
 * 순간부터 대시보드가 열릴 때까지 화면이 한 장으로 이어진다. 문구만 기본값
 * ("로그인 중입니다")과 다르게 두는데, 아직 아무것도 누르지 않은 사람에게
 * 로그인 중이라고 말할 수는 없기 때문이다.
 */
const ROUTE_LOADING_SCREEN = <AuthLoadingScreen message="화면을 불러오는 중입니다" />;

/**
 * Suspense 경계 안에서 자식이 실제로 화면에 붙은 순간을 한 번 알려 주는 빈 조각.
 *
 * 청크가 도착하기 전에는 이 자리 전체가 fallback 이라 effect 도 돌지 않는다.
 * 그래서 "기다림이 끝났다"를 정확히 그 시점에 알 수 있다 — 시간(타이머)으로
 * 어림하면 청크가 늦게 오는 회선에서 로딩 화면이 중간에 다른 표시로 바뀐다.
 */
const MountedSignal: React.FC<{ onMounted: () => void }> = ({ onMounted }) => {
  useEffect(() => {
    onMounted();
  }, [onMounted]);
  return null;
};

type ApiService = typeof import('./services/apiService').apiService;

let apiServicePromise: Promise<ApiService> | null = null;

const getApiService = () => {
  if (!apiServicePromise) {
    apiServicePromise = import('./services/apiService').then(module => module.apiService);
  }
  return apiServicePromise;
};

const clearAllLinkCacheLazy = () => {
  import('./services/prefetchService')
    .then(module => module.clearAllLinkCache())
    .catch(error => console.warn('[Prefetch] Failed to clear cache:', error));
};

type View = 'home' | 'signup' | 'login' | 'admin' | 'user-page' | 'setup-link' | 'proposal' | 'operator' | 'operator-login' | 'terms' | 'privacy' | 'business-signup' | 'business-login' | 'business-admin' | 'business-join' | 'manager';
type SubView = 'dashboard' | 'links' | 'dm-automation' | 'insights' | 'business' | 'calendar' | 'membership' | 'open-schedule' | 'settlement' | 'campaigns' | 'my-collabs' | 'affiliate-store' | 'my-affiliate';

/** 다시 뜬 페이지가 되살려도 되는 탭(utils/resumeTab). */
// 캠페인 찾기(campaigns)는 인플루언서 메뉴에 없다 — 광고비 지급 캠페인은 공개 지원을 받지 않는다.
// MY 캠페인(my-collabs)은 메뉴에 있으니 새로고침해도 그 화면으로 돌아간다.
const SUBVIEWS: SubView[] = ['dashboard', 'links', 'dm-automation', 'insights', 'business', 'calendar', 'membership', 'open-schedule', 'settlement', 'campaigns', 'my-collabs', 'affiliate-store', 'my-affiliate'];

const QUERY_TAB_TO_SUBVIEW: Record<string, SubView> = {
  dashboard: 'dashboard',
  links: 'links',
  dm: 'dm-automation',
  insights: 'insights',
  inbox: 'business',
  proposals: 'business',
  calendar: 'calendar',
  membership: 'membership',
  schedule: 'open-schedule',
  settlement: 'settlement',
  // 협업 타임라인은 없어졌다. 예전 알림톡·푸시에 남은 ?tab=timeline 링크는 제안함으로
  // 받는다 — 수락한 제안의 연락처(카카오톡 아이디 · 휴대폰)가 거기 있다.
  timeline: 'business',
  campaigns: 'campaigns',
  collab: 'my-collabs',
  // 어필리에이트 선정 · 협찬 발송 푸시가 여는 화면(내 신청 · 진행 중인 어필리에이트가 있는 MY 어필리에이트).
  affiliate: 'my-affiliate',
  store: 'affiliate-store',
};

/** 주소 첫 칸이 그대로 화면 이름이 되는 경로. */
const TOP_LEVEL_VIEWS: View[] = ['signup', 'login', 'admin', 'operator', 'operator-login', 'terms', 'privacy', 'business-signup', 'business-login', 'business-admin', 'business-join', 'manager'];

/** 같은 화면을 가리키는 슬래시 표기(sitemap.xml · 외부 링크가 쓰는 형태). */
const SLASH_ALIASES: Record<string, View> = {
  'business/login': 'business-login',
  'business/signup': 'business-signup',
  'business/admin': 'business-admin',
  // 회사 관리자가 보낸 직원 좌석 초대 링크(/business/join?invite=…).
  'business/join': 'business-join',
};

/**
 * 크리에이터 아이디로 해석하면 안 되는 주소.
 *
 * 라우터의 마지막 갈래는 "그 밖의 모든 것 = 크리에이터 아이디" 다. 그래서 결제 복귀
 * 주소나 아직 화면이 없는 주소가 전부 "없는 크리에이터의 빈 페이지" 로 보였다.
 * 여기에 적힌 이름은 홈으로 보낸다. og-image 엣지 함수의 예약어 목록과 같은 뜻이다.
 */
const RESERVED_PATHS = new Set([
  'settings', 'checkout', 'success', 'fail', 'profile', 'business',
  'api', 'assets', 'toss', 'portone', 'shop', 'my', 'index.html', 'favicon.ico', 'pay', 'w',
]);

function initialPublicProfileUsername(): string {
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (!path || path.includes('/') || path === 'membership') return '';
  if (TOP_LEVEL_VIEWS.includes(path as View) || SLASH_ALIASES[path] || RESERVED_PATHS.has(path)) return '';
  return path;
}

// 지연 로딩 화면은 모두 utils/lazyRoute 의 LazyRoute 로 감싼다 — 로딩 표시와
// 오류 경계가 항상 함께 붙어야, 청크를 못 받은 화면이 로딩 표시에서 멈춘 것처럼
// 보이지 않는다.

// Records that the user asked for the homepage on purpose (header "홈"), so that
// reloading — pull-to-refresh is always on in the native shell — doesn't bounce
// them into the dashboard as if the app had just been launched. Deliberately
// short-lived so a later cold start still lands on the dashboard even if the
// WebView happened to keep sessionStorage around.
const HOME_INTENT_KEY = 'picks_home_intent';
const HOME_INTENT_TTL = 5 * 60 * 1000;
const USER_IDENTITY_KEY = 'picks_user_id';

/**
 * 비즈니스 로그인이 쓰는 키. 크리에이터 · 운영자 쪽 정리 로직은 이 키들을 절대
 * 지우지 않는다 — 같은 브라우저의 다른 탭에서 비즈니스 계정이 켜져 있을 수 있고,
 * 지우면 그 탭이 새로고침하는 순간 로그아웃된다.
 */
const BUSINESS_SESSION_KEYS = [
  'picks_business_session',
  'picks_business_company',
  'picks_business_access_token',
  'picks_business_refresh_token',
  'picks_business_last_activity',
  'picks_business_team_role',
  'picks_business_member',
];

function markHomeIntent(): void {
  try { sessionStorage.setItem(HOME_INTENT_KEY, Date.now().toString()); } catch {}
}

/**
 * "담당자가 지금은 자기 크리에이터 대시보드를 보겠다"는 의사 표시.
 *
 * 배정된 담당자는 담당자 대시보드로만 들어가야 한다(운영자가 배정한 뜻이 그렇다).
 * 그래서 담당자 계정이 크리에이터 대시보드에 있으면 담당자 화면으로 되돌린다.
 * 다만 담당자도 자기 링크 페이지를 고쳐야 할 때가 있으므로, 담당자 대시보드에서
 * "크리에이터 대시보드" 버튼으로 나온 경우에는 되돌리지 않는다. 새로고침해도
 * 그 뜻이 살아 있어야 해서 탭 저장소에 남긴다 — 로그아웃 시 함께 지워진다.
 */
const CREATOR_INTENT_KEY = 'picks_manager_creator_intent';

function markCreatorIntent(): void {
  try { sessionStorage.setItem(CREATOR_INTENT_KEY, '1'); } catch {}
}

function clearCreatorIntent(): void {
  try { sessionStorage.removeItem(CREATOR_INTENT_KEY); } catch {}
}

function hasCreatorIntent(): boolean {
  try { return sessionStorage.getItem(CREATOR_INTENT_KEY) === '1'; } catch { return false; }
}

function hasRecentHomeIntent(): boolean {
  try {
    const stamp = sessionStorage.getItem(HOME_INTENT_KEY);
    if (!stamp) return false;
    return Date.now() - parseInt(stamp, 10) < HOME_INTENT_TTL;
  } catch {
    return false;
  }
}

/**
 * Which view a native-app launch should open directly, or null for the normal
 * "start on the homepage" behaviour.
 *
 * The native shell always loads the site root, so a signed-in user used to land
 * on the public marketing homepage and tap through to their dashboard on every
 * single launch. When there is a cached session we open the dashboard as the
 * very first render instead — `isLoggedIn`/`userName`/`profileChecked` are all
 * seeded from that same cache, so the dashboard paints immediately with no
 * homepage flash, and Supabase confirms (or invalidates) the session in the
 * background exactly as before.
 *
 * Deliberately conservative: only the native app, only the bare root url, never
 * during an OAuth callback (the login flow owns that redirect), never a push
 * deep link, and never right after the user asked for the homepage themselves.
 * And only when there is a real auth token to go with the cached username — a
 * user who has to log in must see the homepage, not a dashboard that bounces.
 */
function launchDashboardView(): View | null {
  if (!isNativeApp()) return null;
  try {
    if (window.location.pathname.replace(/^\//, '')) return null;
    if (window.location.hash.includes('access_token')) return null;
    if (window.location.hash.includes('invite_token=')) return null;
    if (new URLSearchParams(window.location.search).get('code')) return null;
    if (hasRecentHomeIntent()) return null;
    // A creator (Kakao) session wins over a business one when both are cached.
    if (sessionGet('picks_user_session') && hasStoredSupabaseSession()) return 'admin';
    if (
      localStorage.getItem('picks_business_session') &&
      localStorage.getItem('picks_business_access_token')
    ) {
      return 'business-admin';
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * True when Supabase has a persisted session in localStorage (`sb-<ref>-auth-token`).
 * Its access token may well be expired — Supabase refreshes it on start-up — but
 * if the entry is gone entirely then the user is signed out and needs to log in.
 *
 * 이 탭의 계정 슬롯에 저장된 세션만 본다. 다른 탭에 열려 있는 운영자 세션을
 * 자기 것으로 착각하면 안 된다.
 */
function hasStoredSupabaseSession(): boolean {
  return hasOwnSupabaseSession();
}

function localGet(key: string): string {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

const App: React.FC = () => {
  // Native-app launch shortcut, resolved once per page load before the first
  // render so the dashboard can be the initial view (see launchDashboardView).
  const launchViewRef = useRef<View | null>(launchDashboardView());
  // Same decision, kept for the whole page load: if the cached session turns out
  // to be dead, an app launch falls back to the homepage (where the user can log
  // in) instead of dropping them straight onto the login form.
  const launchedIntoDashboardRef = useRef<boolean>(launchViewRef.current !== null);
  const initialPublicUserRef = useRef<string>(launchViewRef.current ? '' : initialPublicProfileUsername());
  const [view, setView] = useState<View>(() => launchViewRef.current ?? (initialPublicUserRef.current ? 'user-page' : 'home'));
  // 새로고침 · 앱이 페이지를 새로 띄운 경우에는 보던 탭으로 돌아간다(utils/resumeTab).
  /** 어필리에이트 ↔ MY 어필리에이트로 넘어갈 때 열 탭(예: 상품 상세의 "내 신청 보기"). */
  const [affiliateTab, setAffiliateTab] = useState<'' | 'products' | 'brands' | 'my' | 'mine' | 'payouts'>('');
  const [subView, setSubViewState] = useState<SubView>(() => resumedTab('creator', 'picksSubView', SUBVIEWS) ?? 'dashboard');
  const subViewRef = useRef(subView);
  subViewRef.current = subView;

  /**
   * 대시보드 탭을 히스토리에 남기면서 옮긴다.
   *
   * 예전에는 탭이 그냥 상태였다. 주소는 내내 /admin 이라 탭을 옮겨도 히스토리에
   * 아무것도 쌓이지 않았고, 그래서 휴대폰에서 뒤로가기를 누르면 "이전 탭" 이
   * 아니라 /admin 이전으로 — 즉 앱 밖으로 — 나갔다. 멤버십이나 인사이트처럼
   * 아래 막대에 없는 탭(서랍으로만 들어가는 탭)에 들어가면 돌아올 길이 뒤로가기
   * 뿐인데 그게 앱을 떠나는 동작이었으니, 사용자는 갇힌 것처럼 느낀다.
   *
   * 주소는 그대로 두고 히스토리 항목만 쌓는다(pushState 의 첫 인자인 state 에
   * 탭 이름을 적는다). 주소 체계를 건드리지 않으므로 netlify.toml 의 리다이렉트,
   * sitemap, 아이디 기반 개인페이지 경로 해석에 영향이 없다. 되돌아올 때는
   * 아래 popstate 가 state 에서 탭 이름을 읽어 복원한다.
   */
  const setSubView = useCallback((next: SubView) => {
    if (subViewRef.current === next) return;
    subViewRef.current = next;
    // 이전 항목의 내용을 물려받지 않는다. 덮인 창이 열린 채로 탭이 바뀌면
    // (창 안에서 다른 화면으로 보내는 버튼을 누르면) 창 표시까지 새 항목에
    // 따라와, useCloseOnBack 이 이미 지나간 창의 항목으로 착각한다.
    window.history.pushState(
      { picksSubView: next },
      '',
      window.location.pathname + window.location.search + window.location.hash,
    );
    setSubViewState(next);
  }, []);

  /**
   * 히스토리를 쌓지 않고 탭만 맞춘다.
   *
   * navigate() 가 이미 항목을 하나 쌓는 자리(로그인 직후 첫 화면 지정 등)와,
   * 주소를 읽어 화면을 맞추는 라우터·시작 처리에서 쓴다. 거기서 위의 setSubView
   * 를 쓰면 한 번의 이동에 항목이 두 개 쌓여 뒤로가기를 두 번 눌러야 한다.
   */
  const applySubView = useCallback((next: SubView) => {
    subViewRef.current = next;
    setSubViewState(next);
  }, []);
  // 어필리에이트 메뉴를 숨긴 동안에는 예전에 저장된 탭 · 알림 링크로도 그 화면에 머물지 않는다.
  useEffect(() => {
    if ((subView === 'affiliate-store' || subView === 'my-affiliate') && !canSeeAffiliateStore(userNameRef.current)) {
      applySubView('dashboard');
    }
    // 캠페인 방식을 숨긴 동안에는 MY 캠페인 · 캠페인 화면에도 머물지 않는다.
    if (!CAMPAIGN_MENUS_VISIBLE && (subView === 'my-collabs' || subView === 'campaigns')) {
      applySubView(canSeeAffiliateStore(userNameRef.current) ? 'my-affiliate' : 'dashboard');
    }
  }, [subView, applySubView]);
  /** 협업 현황에서 눌러 들어온 캠페인 협업 id. 캠페인 협업 화면이 이것을 펼친다. */
  const [collabFocusId, setCollabFocusId] = useState<string | null>(null);
  const [targetUser, setTargetUser] = useState(initialPublicUserRef.current);
  const [userName, setUserName] = useState(() => sessionGet('picks_user_session') || '');
  const [isLoggedIn, setIsLoggedIn] = useState(() => !!sessionGet('picks_user_session'));

  // Business account state
  const [businessUsername, setBusinessUsername] = useState(() => localGet('picks_business_session'));
  const [businessCompanyName, setBusinessCompanyName] = useState(() => localGet('picks_business_company'));
  const [isBusinessLoggedIn, setIsBusinessLoggedIn] = useState(() => !!localGet('picks_business_session'));
  const viewRef = useRef<View>(view);
  const userNameRef = useRef<string>(userName);
  const loginNavigationHandledRef = useRef<boolean>(false);

  // Track whether this page load involves a fresh OAuth callback (code or access_token in URL).
  // Used to prevent stale sessions from auto-redirecting to setup-link on the login page.
  // 카카오 간편로그인은 앱을 그리기 전에 세션을 만들고 주소를 `?kakao_login=1` 로
  // 되돌리므로(main.tsx) URL 에 `code` 가 남아 있지 않다. 그것도 방금 끝난 OAuth
  // 콜백으로 함께 세어야, 처음 가입한 카카오 사용자가 링크네임 설정 화면으로
  // 넘어간다.
  const isOAuthCallbackRef = useRef<boolean>(
    !!new URLSearchParams(window.location.search).get('code')
      || window.location.hash.includes('access_token')
      || isKakaoSdkSignedIn()
  );

  // profileChecked: true once we've verified the user's profile from Supabase.
  // While false, protected views show a loading spinner.
  // For returning users with a cached session (not an OAuth callback), skip the
  // blocking check — the profile will be verified in the background.
  const [profileChecked, setProfileChecked] = useState(() => {
    const hasCache = !!sessionGet('picks_user_session');
    const params = new URLSearchParams(window.location.search);
    const isOAuthCallback = !!params.get('code')
      || window.location.hash.includes('access_token')
      || isKakaoSdkSignedIn();
    return hasCache && !isOAuthCallback;
  });

  // Track the user's role from the Supabase profile (e.g. 'user', 'admin')
  const [, setProfileRole] = useState<string>('');

  // 청크 회복 기록은 앱이 떴다고 지우지 않는다. 새로고침 직후에도 앱은 항상 뜨기
  // 때문에, 여기서 지우면 "한 번만 새로고침" 이 지켜지지 않아 실패한 청크가 있을 때
  // 새로고침이 반복될 수 있다. 대신 utils/chunkReload.ts 가 시각 기반 쿨다운으로
  // 다음 배포에서의 재회복을 허용한다.

  // loginTransitioning: true during the brief period between login success and admin dashboard ready.
  // Shows a smooth loading screen instead of a blank/flickering dashboard.
  const [loginTransitioning, setLoginTransitioning] = useState(false);

  // dashboardEntering: 로그인이 끝난 뒤 대시보드의 첫 화면이 실제로 붙을 때까지.
  // 대시보드 껍데기(AdminDashboard)와 그 안의 첫 화면(가입 직후라면 링크 관리)은
  // 서로 다른 청크라 차례로 기다린다. 안쪽 기다림에 기본 로딩 표시가 붙으면
  // 방금까지 보던 로그인 화면이 다른 로딩 표시로 한 번 바뀌어, 로그인 한 번에
  // 로딩창이 둘로 보였다. 이 구간에는 두 기다림이 같은 화면 하나를 쓴다.
  const [dashboardEntering, setDashboardEntering] = useState(false);
  const leaveDashboardEntry = useCallback(() => setDashboardEntering(false), []);


  // oauthProcessing: true while an OAuth callback (e.g. Kakao) is being processed.
  // Shows a loading screen on the login page instead of the form.
  const [oauthProcessing, setOauthProcessing] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const hasCode = !!params.get('code');
    const hasHashToken = window.location.hash.includes('access_token');
    // 카카오 간편로그인은 앱을 그리기 전에 세션까지 만들고 주소를 되돌린다
    // (main.tsx → completeKakaoSdkLogin). 그때 남겨 둔 표시를 보고, 대시보드로
    // 넘어가기 전에 로그인 폼이 한 번 번쩍이지 않도록 로딩 화면을 유지한다.
    return hasCode || hasHashToken || isKakaoSdkSignedIn();
  });

  // 담당자 여부. 운영자가 배정한 일반 계정은 관리자가 아니면서 담당자 대시보드를
  // 받는다. profiles.role 로는 알 수 없어서 로그인 직후 한 번 물어본다. ref 로도
  // 들고 있는 이유는 isViewValidForRole 이 role 문자열만 받기 때문이다.
  const [isPlatformManager, setIsPlatformManager] = useState(false);
  const [managerDisplayName, setManagerDisplayName] = useState('');
  const isPlatformManagerRef = useRef(false);
  // 배정 여부를 실제로 확인했는지. isPlatformManager 는 false 로 시작하므로 이 값이
  // 없으면 "아직 모름"과 "담당자 아님"을 구분할 수 없다. 그 구분이 없으면 담당자가
  // /manager 를 새로고침할 때마다 크리에이터 대시보드로 튕겨 나간다.
  const [managerChecked, setManagerChecked] = useState(false);
  const managerCheckedRef = useRef(false);

  // Keep refs in sync
  useEffect(() => { viewRef.current = view; }, [view]);
  useEffect(() => { userNameRef.current = userName; }, [userName]);
  useEffect(() => { isPlatformManagerRef.current = isPlatformManager; }, [isPlatformManager]);
  useEffect(() => { managerCheckedRef.current = managerChecked; }, [managerChecked]);

  // 홈과 로그인 화면이 종이색 라이트 테마다. 대시보드·개인페이지는 그대로
  // 다크를 쓴다. 로그인이 여기 들어오는 이유는 홈에서 곧바로 넘어오는 화면이라서다
  // — 예전에는 종이색 홈에서 로그인 버튼을 누르면 화면이 검게 바뀌었다. 로그인을
  // 기다리는 화면(AuthLoadingScreen)과 대시보드도 밝으므로 이제 로그인 한 번에
  // 밝기가 뒤집히는 구간이 없다. body 에도 색을 걸어야 iOS 의 overscroll 되돌림
  // 구간과 데스크톱 zoom(0.75) 이 남기는 바깥 여백이 검게 비치지 않는다.
  useEffect(() => {
    const isPaper =
      view === 'home' ||
      view === 'login' ||
      view === 'signup' ||
      // 카카오로 처음 들어온 사람이 링크를 정하는 화면. 로그인 → 로딩 →
      // 이 화면 → 대시보드가 모두 같은 밝기라야 마지막 한 장만 검게 내려앉지
      // 않는다(SetupLink 는 바깥 틀 밖에서 그려져 스스로 종이색을 깐다).
      view === 'setup-link' ||
      view === 'business-login' ||
      view === 'business-signup' ||
      view === 'business-join';
    document.body.classList.toggle('home-paper', isPaper);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    themeMeta?.setAttribute('content', isPaper ? '#F4F5FA' : '#2563EB');
    return () => {
      document.body.classList.remove('home-paper');
    };
  }, [view]);

  // `?kakao_login=1` 은 첫 렌더에 "방금 간편로그인으로 들어왔다"를 알리기 위한
  // 표시일 뿐이다(main.tsx 가 붙인다). 위 초기 상태들이 이미 읽었으니 주소에서
  // 지운다 — 남겨 두면 사용자가 새로고침할 때마다 로그인 직후처럼 취급된다.
  useEffect(() => {
    if (!isKakaoSdkSignedIn()) return;
    const params = new URLSearchParams(window.location.search);
    params.delete('kakao_login');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (query ? `?${query}` : '') + window.location.hash
    );
  }, []);

  /**
   * 담당자 배정 여부를 서버에 물어 화면 상태에 반영한다.
   *
   * 로그인 경로가 하나가 아니라서(카카오 OAuth · 아이디+비밀번호 · 세션 복원) 한
   * 곳에서만 물으면 어떤 경로로 들어온 담당자는 계속 일반 사용자로 취급된다. 실제로
   * 아이디 로그인은 인증 이벤트 처리를 건너뛰는 경로여서, 운영자가 담당자로 배정해도
   * 그 계정은 크리에이터 대시보드만 보고 담당자 대시보드에 들어갈 문(플로팅 버튼)조차
   * 뜨지 않았다. 그래서 판정을 이 함수 하나로 모았다.
   *
   * 관리자는 담당자로 보지 않는다 — 관리자의 자리는 운영 콘솔이고, 여기서 담당자로
   * 치면 로그인 직후 운영 콘솔이 아니라 담당자 대시보드로 가게 된다.
   */
  const refreshManagerStatus = useCallback(async (): Promise<boolean> => {
    const service = await getApiService();
    const status = await service.getMyManagerStatus();
    // 확인하지 못했으면 아무것도 바꾸지 않는다. 로그인 직후에는 세션이 막 심어지는
    // 중이라 토큰이 아직 안 붙는 순간이 있는데, 그때의 실패를 확정으로 받으면
    // 배정된 담당자가 일반 대시보드로 떨어진다("가끔" 그랬던 이유다).
    if (!status.checked) return isPlatformManagerRef.current;
    const assigned = !!status.isManager && !status.isAdmin;
    setIsPlatformManager(assigned);
    isPlatformManagerRef.current = assigned;
    setManagerChecked(true);
    managerCheckedRef.current = true;
    setManagerDisplayName(assigned ? status.displayName || '' : '');
    return assigned;
  }, []);

  // Views that are considered "settled" — user should NOT be kicked out of these
  const settledViews: View[] = ['admin', 'operator', 'operator-login', 'user-page', 'setup-link', 'business-admin', 'manager'];

  // Determine if the current view is appropriate for the user's role.
  // Returns true if the user should stay on the current view (no redirect needed).
  const isViewValidForRole = (currentView: View, role: string): boolean => {
    // Operator/admin views: only valid for admin role
    if (currentView === 'operator' || currentView === 'operator-login') {
      return role === 'admin';
    }
    // Admin dashboard: valid for any logged-in user
    if (currentView === 'admin') return true;
    // 담당자 화면은 배정된 계정만. 배정 여부를 아직 못 물었으면 열지 않는다 —
    // 열어 두고 나중에 닫으면 권한 없는 사람이 잠깐이라도 명부를 본다.
    if (currentView === 'manager') return isPlatformManagerRef.current;
    // Setup-link: valid for users without a username (handled separately)
    if (currentView === 'setup-link') return true;
    // User-page: always valid (public)
    if (currentView === 'user-page') return true;
    // Proposal: always valid (public)
    if (currentView === 'proposal') return true;
    return false;
  };

  // Supabase Auth Listener
  useEffect(() => {
    if (!supabase) {
      console.warn('[App] Supabase 클라이언트가 null입니다. 환경 변수가 설정되지 않아 데모 모드로 실행합니다.');
      setProfileChecked(true);
      return;
    }

    // Flag to prevent double-processing between initAuth and onAuthStateChange
    let sessionProcessed = false;
    // Flag to track if OAuth callback has completed (to prevent processUserSession
    // from running before provider_token is captured)
    let oauthCallbackComplete = false;
    // Capture provider_token from exchangeCodeForSession — the onAuthStateChange callback
    // and getSession() may NOT include it, but the server needs it to call the Kakao API
    // directly (Supabase GoTrue doesn't forward phone_number/name to user_metadata).
    // Store in both a local variable AND sessionStorage so it survives async race conditions.
    let capturedProviderToken: string | null = sessionStorage.getItem('kakao_provider_token');

    // Handle PKCE OAuth callback: explicitly exchange the code for a session
    // OR detect implicit grant hash fragment (#access_token) from Supabase
    const handleOAuthCallback = async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const hashFragment = window.location.hash;
      const hasHashToken = hashFragment.includes('access_token');

      // === URL 파라미터 점검 ===
      if (code) console.log('[Auth] OAuth code 파라미터 감지');
      if (hasHashToken) console.log('[Auth] Hash fragment access_token 감지');

      // If #access_token is in the URL, Supabase has already completed the OAuth flow
      // via implicit grant. detectSessionInUrl: true will parse the hash automatically.
      // We just need to wait for Supabase to process it — do NOT try to exchange a code.
      if (hasHashToken) {
        console.log('[Auth] Hash fragment에 access_token 감지 — Supabase가 세션을 자동 파싱하도록 대기합니다.');
        // Give Supabase time to parse the hash fragment and establish the session
        await new Promise(r => setTimeout(r, 1500));
        // Clean the hash from the URL after Supabase has had time to read it
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        console.log('[Auth] Hash fragment 대기 완료, URL 정리됨.');
        oauthCallbackComplete = true;
        return;
      }

      if (code) {
        try {
          const { data: exchangeData, error } = await supabase!.auth.exchangeCodeForSession(code);
          if (exchangeData?.session) {
            // Capture provider_token for server-side Kakao API calls
            if (exchangeData.session.provider_token) {
              capturedProviderToken = exchangeData.session.provider_token;
              sessionStorage.setItem('kakao_provider_token', capturedProviderToken);
            }

            // === OIDC: id_token에서 사용자 정보 추출 ===
            // openid 스코프를 요청하면 Supabase가 카카오에서 id_token(JWT)을 받아옴.
            // id_token의 payload에 phone_number, name 등의 클레임이 포함됨.
            // 이 방식은 카카오 API를 직접 호출할 필요 없이 표준 OIDC로 사용자 정보를 얻음.
            const userMeta = exchangeData.session.user?.user_metadata || {};
            const identities = exchangeData.session.user?.identities || [];
            const kakaoIdentity = identities.find((i: any) => i.provider === 'kakao');
            const identityData = kakaoIdentity?.identity_data || {};

            // OIDC id_token 클레임은 user_metadata 및 identity_data에 반영됨
            // Supabase GoTrue가 id_token을 파싱하여 user_metadata에 저장함
            const oidcPhone = userMeta.phone_number || identityData.phone_number
              || userMeta.kakao_account?.phone_number || identityData.kakao_account?.phone_number || '';
            const oidcName = userMeta.name || identityData.name
              || userMeta.kakao_account?.name || identityData.kakao_account?.name
              || userMeta.full_name || identityData.full_name || '';

            if (oidcPhone) {
              sessionStorage.setItem('kakao_client_phone', oidcPhone);
            }
            if (oidcName) {
              sessionStorage.setItem('kakao_client_name', oidcName);
            }

            if (!oidcPhone) {
              // 서버 kakao-profile-setup에서 카카오 API 폴백 예정
            }
          }
          console.log('[Auth] === OAuth 코드 교환 결과 끝 ===');
          if (error) {
            console.error('[Auth] OAuth code exchange failed:', error.message);
            alert('카카오 로그인 처리 중 오류가 발생했습니다. 다시 시도해 주세요.');
            setOauthProcessing(false);
          }
        } catch (e) {
          console.error('[Auth] OAuth callback error:', e);
          alert('카카오 로그인 중 오류가 발생했습니다. 다시 시도해 주세요.');
          setOauthProcessing(false);
        } finally {
          // Always clean up the URL (remove ?code=... from address bar)
          const cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState(null, '', cleanUrl);
        }
      }
      oauthCallbackComplete = true;
    };

    // Process a signed-in user session (shared logic for all auth events).
    // IMPORTANT: This function ALWAYS checks the Supabase profile before deciding
    // whether to show setup-link or admin. It sets profileChecked=true when done,
    // which unblocks the setup-link render gate.
    const processUserSession = async (event: string, session: any) => {
      if (!session?.user || !supabase) return;
      if (sessionProcessed) return;
      sessionProcessed = true;

      const isKakaoUser = session.user.app_metadata?.provider === 'kakao'
        || session.user.identities?.some((i: any) => i.provider === 'kakao');
      if (isKakaoUser && !capturedProviderToken) {
        capturedProviderToken = sessionStorage.getItem('kakao_provider_token');
      }

      const uid = session.user.id;
      const cachedUsername = sessionGet('picks_user_session') || '';
      const cachedUserId = sessionGet(USER_IDENTITY_KEY) || '';
      const cachedIdentityMatches = !!cachedUsername && cachedUserId === uid;
      // 새로고침할 때마다 "프로필 확인 중" 스피너가 몇 초씩 뜨던 원인.
      // 캐시된 사용자 이름이 이미 있으면 화면을 막지 않고 그대로 대시보드를
      // 보여주고, 프로필 검증은 아래에서 그대로 이어서 한다(끝나면 최신 값으로
      // 덮어쓴다). 캐시가 없는 첫 로그인에서는 예전처럼 확인이 끝날 때까지
      // 기다려야 하므로 그때만 게이트를 닫는다.
      const hasCachedIdentity = cachedIdentityMatches;
      if (!hasCachedIdentity) setProfileChecked(false);

      // NON-BLOCKING profile fetch: Use safeFetchProfile with 5s timeout.
      // If the fetch fails or times out, immediately proceed with a fallback
      // (localStorage username or 'Anonymous') so the dashboard is never
      // delayed. A background retry will update the profile later.
      const fallbackUsername = cachedIdentityMatches ? cachedUsername : '';
      const fallbackRefUsername = cachedIdentityMatches ? userNameRef.current : '';
      // 프로필 조회가 실패하거나 행이 아직 없을 때 기댈 마지막 줄. 세션에는 가입 때 넣어 둔
      // user_metadata.username 이 남아 있고, 없으면 picks.me 메일의 앞부분이 곧 아이디다.
      const emailUsername = session.user.email?.endsWith('@picks.me')
        ? session.user.email.replace('@picks.me', '')
        : '';
      const sessionUsername = String(session.user.user_metadata?.username || emailUsername).trim();
      const hasKakaoHandoff = !!(session.provider_token || capturedProviderToken
        || sessionStorage.getItem('kakao_provider_token')
        || sessionStorage.getItem('kakao_client_phone')
        || sessionStorage.getItem('kakao_client_name'));
      const shouldUseKakaoSetupFirst = isKakaoUser && !!fallbackUsername
        && (event === 'SIGNED_IN' || hasKakaoHandoff || isOAuthCallbackRef.current);
      let profileData: any = null;
      if (!shouldUseKakaoSetupFirst) {
        profileData = await safeFetchProfile(uid, {
          timeoutMs: isKakaoUser ? 2000 : 5000,
          defaultValue: null,
          onSuccess: (latestProfile: any) => {
            // Background retry succeeded — update UI state with fresh profile data
            console.log('[Auth] Background profile retry succeeded:', latestProfile?.username);
            if (latestProfile?.username) {
              setUserName(latestProfile.username);
              sessionSet('picks_user_session', latestProfile.username);
              sessionSet(USER_IDENTITY_KEY, uid);
            }
            if (latestProfile?.role === 'admin') {
              setProfileRole('admin');
            }
          },
          maxRetries: 3,
          retryDelayMs: 3000,
        });
      }

      // If initial fetch returned null, use fallback immediately without blocking
      if (!profileData && fallbackUsername) {
        console.log('[Auth] Profile fetch returned null, using localStorage fallback immediately:', fallbackUsername);
        profileData = { username: fallbackUsername, _fallback: true };
      }
      if (!profileData && sessionUsername) {
        profileData = { username: sessionUsername, role: 'user', _fallback: true };
      }

      console.log('[Debug] Profile fetch result (non-blocking):', { profileData, fallback: !!profileData?._fallback });

      // Use server-side function to create/update Kakao profile.
      // OIDC 방식: id_token에서 추출된 클레임이 user_metadata에 포함되어 있으므로
      // 서버에서는 metadata + 클라이언트 캐시(sessionStorage)에서 정보를 추출함.
      // 카카오 프로필 보정은 "아직 프로필이 채워지지 않은 경우"에만 필요하다.
      // 이미 username 이 있는 계정이 단순 새로고침한 것이라면, 이 호출은 새로
      // 가져올 정보가 없는데도(provider_token 은 OAuth 콜백에서만 생긴다)
      // 최대 15초까지 기다리게 만들어 대시보드 진입을 늦춘다. 그래서 새 정보가
      // 실제로 있을 때(로그인 직후 또는 프로필 미완성)만 호출한다.
      const kakaoProfileUsername = String(profileData?.username || '').trim();
      const hasCompleteKakaoProfile = !!kakaoProfileUsername
        && !kakaoProfileUsername.startsWith('_kakao_')
        && !kakaoProfileUsername.startsWith('_kk_');
      // 링크는 있는데 카카오 전화번호·카카오 아이디가 비어 있는 계정도 방금 카카오로
      // 로그인해 토큰이 있을 때 한 번 더 보정한다. 프로필 생성이 실패하던 시기에 가입한
      // 사람은 링크만 저장되고 번호가 빠져 있어서, 다시 로그인해도 채워지지 않았다.
      const kakaoProfileMissingInfo = !profileData?._fallback
        && (!String(profileData?.phone || '').trim() || !String(profileData?.kakao_id || '').trim());
      const needsKakaoProfileSetup = !hasCompleteKakaoProfile || profileData?._fallback === true
        || (hasKakaoHandoff && kakaoProfileMissingInfo);

      if (isKakaoUser && !needsKakaoProfileSetup) {
        sessionStorage.removeItem('kakao_provider_token');
        sessionStorage.removeItem('kakao_client_phone');
        sessionStorage.removeItem('kakao_client_name');
      }

      if (isKakaoUser && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && needsKakaoProfileSetup) {
        const effectiveProviderToken = session.provider_token || capturedProviderToken || sessionStorage.getItem('kakao_provider_token') || '';
        const clientKakaoPhone = sessionStorage.getItem('kakao_client_phone') || '';
        const clientKakaoName = sessionStorage.getItem('kakao_client_name') || '';
        console.log('[Debug] Kakao user detected, calling server-side profile setup...');

        const runKakaoProfileSetup = async () => {
          const setupController = new AbortController();
          const setupTimeout = setTimeout(() => setupController.abort(), 15000);
          try {
            const setupResponse = await fetch('/.netlify/functions/kakao-profile-setup', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({
                user_id: uid,
                user_metadata: session.user.user_metadata || {},
                identities: session.user.identities || [],
                email: session.user.email || '',
                provider_token: effectiveProviderToken,
                client_kakao_phone: clientKakaoPhone,
                client_kakao_name: clientKakaoName,
              }),
              signal: setupController.signal,
            });
            return await setupResponse.json();
          } finally {
            clearTimeout(setupTimeout);
          }
        };

        const applyKakaoProfile = (setupResult: any) => {
          if (setupResult.success && setupResult.profile) {
            const nextProfile = {
              username: setupResult.profile.username || '',
              role: setupResult.profile.role || 'user',
              phone: setupResult.profile.phone || '',
              kakao_id: setupResult.profile.kakao_id || '',
              full_name: setupResult.profile.full_name || '',
              email: setupResult.profile.email || '',
              avatar_url: setupResult.profile.avatar_url || '',
            };
            profileData = nextProfile;
            if (setupResult.profile.username) {
              sessionSet('picks_user_session', setupResult.profile.username);
              sessionSet(USER_IDENTITY_KEY, uid);
              console.log('[Auth] Kakao profile username persisted to localStorage:', setupResult.profile.username);
            }
            sessionStorage.removeItem('kakao_provider_token');
            sessionStorage.removeItem('kakao_client_phone');
            sessionStorage.removeItem('kakao_client_name');
            return nextProfile;
          }
          return null;
        };

        const handleKakaoSetupFailure = (setupResult: any) => {
          console.error('[Debug] Server-side profile setup failed:', setupResult?.error);
          const savedUsername = fallbackUsername;
          if (savedUsername) {
            profileData = { username: savedUsername, role: 'user' };
            console.log('[Auth] Using saved username from localStorage as fallback:', savedUsername);
          }
          console.log('[Auth] 서버 함수 실패 응답 — 5초 후 세션 강제 갱신 예약됨');
          setTimeout(async () => {
            try {
              console.log('[Auth] 5초 타임아웃: 서버 실패 후 세션 강제 갱신 시작...');
              const { data: refreshData } = await supabase!.auth.refreshSession();
              if (refreshData?.session) {
                setIsLoggedIn(true);
                setProfileChecked(true);
                setOauthProcessing(false);
                console.log('[Auth] 세션 강제 갱신 완료 — 로그인 상태 복원됨');
              }
            } catch (refreshErr) {
              console.error('[Auth] 세션 강제 갱신 실패:', refreshErr);
              setOauthProcessing(false);
              setProfileChecked(true);
            }
          }, 5000);
        };

        const handleKakaoSetupError = async (serverErr: unknown) => {
          console.error('[Debug] Server-side profile setup call failed:', serverErr);
          const savedUsernameOnErr = fallbackUsername;
          if (savedUsernameOnErr && !profileData) {
            profileData = { username: savedUsernameOnErr, role: 'user' };
            console.log('[Auth] Using saved username from localStorage after server error:', savedUsernameOnErr);
          }
          console.log('[Auth] 서버 함수 에러 — 5초 후 세션 강제 갱신 예약됨');
          setTimeout(async () => {
            try {
              console.log('[Auth] 5초 타임아웃: 세션 강제 갱신 시작...');
              const { data: refreshData, error: refreshError } = await supabase!.auth.refreshSession();
              console.log('[Auth] 세션 강제 갱신 결과:', {
                success: !refreshError,
                hasSession: !!refreshData?.session,
                error: refreshError?.message,
              });
              if (refreshData?.session) {
                setIsLoggedIn(true);
                setProfileChecked(true);
                setOauthProcessing(false);
                const savedName = fallbackUsername;
                if (savedName) {
                  setUserName(savedName);
                }
                console.log('[Auth] 세션 강제 갱신 완료 — 로그인 상태 복원됨');
              }
            } catch (refreshErr) {
              console.error('[Auth] 세션 강제 갱신 실패:', refreshErr);
              setOauthProcessing(false);
              setProfileChecked(true);
            }
          }, 5000);
          if (!profileData) {
            console.log('[Debug] Falling back to client-side profile creation...');
            const meta = session.user.user_metadata || {};
            const kakaoIdentityForFallback = session.user.identities?.find((i: any) => i.provider === 'kakao');
            const idData = kakaoIdentityForFallback?.identity_data || {};
            const kakaoId = meta.provider_id || meta.sub || idData.sub || '';
            const finalKakaoId = kakaoId || kakaoIdentityForFallback?.id || '';
            const kakaoPhone = idData.kakao_account?.phone_number || idData.phone_number
              || meta.phone_number || meta.kakao_account?.phone_number || meta.phone || '';
            const normalizedPhone = kakaoPhone
              ? kakaoPhone.replace(/[^0-9+]/g, '').replace(/^\+82/, '0')
              : '';
            const rawNameFb = idData.kakao_account?.name || idData.name || idData.full_name
              || meta.full_name || meta.name || '';
            const sanitizedNameFb = (rawNameFb && rawNameFb.trim() !== '.' && rawNameFb.trim() !== '') ? rawNameFb.trim() : '';
            const profilePayload: Record<string, any> = {
              id: uid,
              // NULL: profiles.username 의 고유 제약은 '' 를 한 행에만 허용한다.
              username: null,
              email: session.user.email || '',
              full_name: sanitizedNameFb,
              avatar_url: meta.avatar_url || meta.picture || idData.avatar_url || '',
              kakao_id: finalKakaoId,
              phone: normalizedPhone || '',
            };
            try {
              const { error: insertError } = await supabase!.from('profiles').insert(profilePayload);
              if (!insertError) {
                profileData = { username: '', role: 'user' };
              } else if (insertError.code === '23505') {
                const { data: refetchedProfile } = await supabase!
                  .from('profiles')
                  .select('*')
                  .eq('id', uid)
                  .maybeSingle();
                if (refetchedProfile) profileData = refetchedProfile;
              }
            } catch (e) {
              console.error('[Debug] Client-side fallback also failed:', e);
            }
          }
        };

        if (hasCompleteKakaoProfile) {
          // 이미 링크가 있으면 대시보드를 막지 않고 뒤에서 보정한다.
          runKakaoProfileSetup()
            .then((setupResult) => {
              const nextProfile = applyKakaoProfile(setupResult);
              if (nextProfile) {
                const nextName = String(nextProfile.username || '').trim();
                if (nextName) {
                  setUserName(nextName);
                  setIsLoggedIn(true);
                }
                if (nextProfile.role) {
                  setProfileRole(nextProfile.role);
                }
              } else if (setupResult?.error) {
                console.error('[Debug] Server-side profile setup failed:', setupResult.error);
              }
            })
            .catch((serverErr) => {
              console.error('[Debug] Server-side profile setup call failed:', serverErr);
            });
        } else {
          try {
            const setupResult = await runKakaoProfileSetup();
            if (!applyKakaoProfile(setupResult)) {
              handleKakaoSetupFailure(setupResult);
            }
          } catch (serverErr) {
            await handleKakaoSetupError(serverErr);
          }
        }
      } else if (!profileData && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
        // Non-Kakao OAuth user with no profile — retry fetch and create if needed
        console.log('[Debug] No profile found, retrying once before auto-create...');
        await new Promise(r => setTimeout(r, 500));
        try {
          const { data: retryData } = await withTimeout(
            supabase
              .from('profiles')
              .select('*')
              .eq('id', uid)
              .maybeSingle(),
            5000,
            'processUserSession auto-create 전 재확인'
          );
          if (retryData) {
            profileData = retryData;
          } else {
            const profilePayload: Record<string, any> = {
              id: uid,
              // NULL: profiles.username 의 고유 제약은 '' 를 한 행에만 허용한다.
              username: null,
              email: session.user.email || '',
            };
            const { error: insertError } = await supabase.from('profiles').insert(profilePayload);
            if (!insertError) {
              profileData = { username: '', role: 'user' };
            } else if (insertError.code === '23505') {
              const { data: refetchedProfile } = await supabase
                .from('profiles')
                .select('*')
                .eq('id', uid)
                .maybeSingle();
              if (refetchedProfile) profileData = refetchedProfile;
            }
          }
        } catch (retryErr) {
          console.error('[Debug] Auto-create retry failed:', retryErr);
        }
      }

      // Determine username: check profile first, then fallback sources
      const profileUsername = (profileData?.username || '').trim();
      const existingUsername = profileUsername || fallbackUsername || fallbackRefUsername || sessionUsername || '';

      console.log('[Debug] Username resolution:', { profileUsername, localStorage: sessionGet('picks_user_session'), ref: userNameRef.current, emailUsername, final: existingUsername });

      // KEY CHECK: If the user has ANY username (even 1 character), they are an existing user.
      // Only redirect to admin if user is on a non-settled page (login, signup, home).
      // Otherwise, preserve the current path.
      if (existingUsername) {
        const userRole = (profileData?.role || 'user').trim();
        console.log('[Debug] Existing user detected with username:', existingUsername, 'role:', userRole);
        // Clear stale localStorage data from previous user session.
        // 이 탭 슬롯이 가진 키만, 그리고 비즈니스 로그인 키는 남기고 지운다 —
        // 다른 탭에 띄워 둔 비즈니스 · 운영자 계정까지 끊어 버리면 안 된다.
        const prevSessionUser = sessionGet('picks_user_session');
        if (prevSessionUser && prevSessionUser !== existingUsername) {
          const staleKeys = ownPicksKeys(['picks_user_session', ...BUSINESS_SESSION_KEYS]);
          staleKeys.forEach(key => localStorage.removeItem(key));
          console.log('[Auth] Cleared stale localStorage from previous user:', prevSessionUser);
        }
        setUserName(existingUsername);
        setIsLoggedIn(true);
        setProfileRole(userRole);
        sessionSet('picks_user_session', existingUsername);
        sessionSet(USER_IDENTITY_KEY, uid);
        setProfileChecked(true);
        // Supabase confirmed a live session, so the optimistic launch was right.
        // From here on, losing the session means a real logout — which belongs on
        // the login page, not the homepage.
        launchedIntoDashboardRef.current = false;

        const managerAssigned = userRole !== 'admin' && managerCheckedRef.current && isPlatformManagerRef.current;
        if (userRole !== 'admin' && !managerCheckedRef.current) {
          refreshManagerStatus().catch((e) => console.error('[Auth] 담당자 확인 실패:', e));
        }

        const currentView = viewRef.current;
        // Native app cold start: the shell always loads the site root, so a
        // signed-in user would land on the public marketing homepage and have to
        // tap through to their dashboard every single launch. Treat that first
        // restored session like a login and drop them straight into the
        // dashboard instead. Only the initial page load qualifies
        // (INITIAL_SESSION), so tapping "홈" inside the app still works — and a
        // reload right after doing so is honored via the home-intent marker set
        // by navigate().
        const isAppLaunchOnHome =
          currentView === 'home' &&
          event === 'INITIAL_SESSION' &&
          isNativeApp() &&
          !hasRecentHomeIntent();
        // Only redirect away from the "login" entry page; preserve settled/valid pages.
        // On the web the home page is intentionally NOT auto-redirected: a logged-in
        // user who visits the main homepage stays there and must press a button (e.g.
        // the header "dashboard" link) to move to the dashboard. This prevents the
        // homepage from jumping to the dashboard on its own after a restored session.
        // Exclude 'signup' and 'business-signup' — users who explicitly navigated there should stay
        if (currentView === 'login' || isAppLaunchOnHome) {
          // Redirect logged-in users to dashboard from the login page (and, in the
          // native app, from the launch homepage).
          // This covers fresh logins (OAuth callback) and restored sessions that
          // land on the login page.
          // Set loginTransitioning BEFORE clearing oauthProcessing to prevent
          // a brief flash of the login page between the two state updates.
          setLoginTransitioning(true);
          setDashboardEntering(true);
          // 새 로그인이므로 이전 세션의 "크리에이터 대시보드를 보겠다"는 표시는 지운다.
          clearCreatorIntent();
          if (userRole === 'admin') {
            navigate('operator');
          } else if (managerAssigned) {
            // 담당자로 배정된 계정은 담당자 대시보드로. 링크 데이터 유무는
            // 여기서 따지지 않는다 — 담당자에게 필요한 첫 화면은 캠페인이다.
            navigate('manager');
          } else {
            try {
              const rawBlocks = localGet(`picks_blocks_${existingUsername.toLowerCase()}`);
              const cachedBlocks = rawBlocks ? JSON.parse(rawBlocks) : null;
              if (Array.isArray(cachedBlocks) && cachedBlocks.length === 0) {
                applySubView('links');
              } else {
                applySubView('dashboard');
              }
            } catch (e) {
              applySubView('dashboard');
            }
            navigate('admin');
          }
          setOauthProcessing(false);
        } else if (currentView === 'setup-link') {
          // User already has username, redirect away from setup
          console.log('[Auth] Redirecting to /admin because user already has username but was on /setup-link');
          setLoginTransitioning(true);
          setDashboardEntering(true);
          setOauthProcessing(false);
          navigate('admin');
        } else if ((currentView === 'operator' || currentView === 'operator-login') && userRole !== 'admin') {
          // 운영자 화면은 관리자만 쓴다. 일반 계정이 이 주소에 남아 있는 탭은
          // (아이디만 보고 운영자로 판정하던 시절에 여기로 끌려온 탭이 그렇다)
          // 새로고침해도 "관리자 권한이 필요합니다." 만 반복해서 보게 되므로,
          // 자기 대시보드로 돌려보낸다.
          console.log(`[Auth] Leaving /${currentView} — role "${userRole}" is not an operator`);
          setOauthProcessing(false);
          applySubView('dashboard');
          navigate('admin');
        } else if (settledViews.includes(currentView) && isViewValidForRole(currentView, userRole)) {
          setOauthProcessing(false);
          console.log(`[Auth] Staying on /${currentView} — valid for role "${userRole}"`);
        } else {
          setOauthProcessing(false);
          console.log(`[Auth] Staying on /${currentView} — no redirect needed`);
        }
        return;
      }

      // No username found — profile confirmed empty. Now safe to show setup-link.
      // Only for SIGNED_IN/INITIAL_SESSION events, and only if login handler didn't already navigate.
      setProfileChecked(true);
      setOauthProcessing(false);
      const currentViewForSetup = viewRef.current;
      console.log('[Debug] No username found. profileData:', profileData, 'event:', event, 'currentView:', currentViewForSetup, 'loginNavHandled:', loginNavigationHandledRef.current);
      // Redirect to setup-link for new OAuth users (profileData may be null if auto-create failed,
      // but we still need to navigate so the user isn't stuck on the login page)
      // For INITIAL_SESSION: only redirect if this page load is from an OAuth callback,
      // to prevent stale sessions from auto-redirecting users who are just visiting /login.
      const isNewOAuthUser = (event === 'SIGNED_IN' || (event === 'INITIAL_SESSION' && isOAuthCallbackRef.current))
          && currentViewForSetup !== 'admin'
          && !loginNavigationHandledRef.current;
      if (isNewOAuthUser && (currentViewForSetup === 'login' || currentViewForSetup === 'home')) {
        console.log('[Debug] Redirecting to setup-link because username is empty/null (profileData:', !!profileData, ')');
        setIsLoggedIn(true);
        setView('setup-link');
        window.history.pushState(null, '', '/setup-link');
      } else {
        console.log('[Debug] Not redirecting to setup-link. Conditions not met or user already on admin.');
      }
    };

    const initAuth = async () => {
      // Track if this is a hash-token flow for better error handling
      const hadHashToken = window.location.hash.includes('access_token');

      // Step 1: Exchange OAuth code if present, or wait for hash token parsing
      await handleOAuthCallback();

      // Step 2: Check existing session
      try {
        const { data: { session } } = await supabase!.auth.getSession();
        if (sessionProcessed) {
          // processUserSession from onAuthStateChange is already handling this session.
          // Safety: if oauthProcessing is still true after a delay, force-clear it
          // to prevent the user from being stuck on the spinner forever.
          setTimeout(() => {
            setOauthProcessing((prev) => {
              if (prev) {
                console.warn('[Auth] Safety timeout: oauthProcessing still true after 10s, force-clearing');
                return false;
              }
              return prev;
            });
            setProfileChecked(true);
          }, 10000);
          return;
        }
        if (session?.user) {
          // Delegate to processUserSession which handles ALL cases consistently,
          // including auto-creating profiles for new Kakao OAuth users.
          // Previously this had inline logic that missed profile auto-creation,
          // causing new Kakao users to get stuck on the login page.
          console.log('[Debug] initAuth: delegating to processUserSession');
          await processUserSession('INITIAL_SESSION', session);
        } else if (hadHashToken) {
          // Hash token was present but getSession() returned null — Supabase may need
          // a bit more time. Retry once after a short delay.
          console.log('[Auth] Hash token이 있었지만 getSession()이 null 반환 — 1초 후 재시도합니다.');
          await new Promise(r => setTimeout(r, 1000));
          const { data: { session: retrySession } } = await supabase!.auth.getSession();
          if (retrySession?.user) {
            console.log('[Auth] Hash token 재시도 성공 — 세션 발견됨');
            await processUserSession('INITIAL_SESSION', retrySession);
          } else {
            console.warn('[Auth] Hash token 재시도 후에도 세션 없음. onAuthStateChange에서 처리 대기.');
            // Don't show error — onAuthStateChange will pick up the session
            setOauthProcessing(false);
            setProfileChecked(true);
          }
        } else {
          // No session — clear stale local login state if present.
          // 다만 운영자 슬롯은 Netlify Identity 로만 로그인하는 경로가 있어서
          // Supabase 세션이 아예 없을 수 있다. 운영자 토큰이 남아 있으면 이 탭은
          // 정상적으로 로그인된 운영자이므로 건드리지 않는다.
          const operatorStillSignedIn =
            getAccountScope() === 'operator' && !!sessionGet('picks_admin_token');
          if (!operatorStillSignedIn && sessionGet('picks_user_session')) {
            sessionRemove('picks_user_session');
            sessionRemove('picks_last_activity');
            setIsLoggedIn(false);
            setUserName('');
          }
          setOauthProcessing(false);
          setProfileChecked(true);
        }
      } catch (e) {
        console.error('[Debug] Error initializing session:', e);
        setOauthProcessing(false);
        setProfileChecked(true);
      }
    };
    initAuth();

    // Step 3: Listen for ongoing auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user) {
        if (isOAuthCallbackRef.current && !oauthCallbackComplete) {
          return;
        }
        // If login flow already handled navigation (ID/password login),
        // just sync the auth state without any view changes
        if (loginNavigationHandledRef.current) {
          const savedUsername = sessionGet('picks_user_session') || userNameRef.current;
          if (savedUsername) {
            setUserName(savedUsername);
            setIsLoggedIn(true);
          }
          // 아이디 로그인은 이 분기로 들어와 processUserSession 을 건너뛴다. 그래서
          // 담당자 배정 여부를 여기서도 물어야 한다 — 묻지 않으면 배정된 계정이
          // 크리에이터 대시보드만 보고, 담당자 대시보드로 가는 버튼도 뜨지 않는다.
          //
          // 세션이 막 만들어진 직후(로그인 처리에서 setSession 을 부른 결과)라서
          // 여기가 배정 여부를 물을 수 있는 첫 시점이다. 화면 이동은 하지 않는다 —
          // 예전에는 여기서 viewRef.current 를 보고 옮겼는데, viewRef 는 렌더가 끝난
          // 뒤의 효과에서 채워지므로 확인이 빨리 끝나면 아직 'login' 이었고 이동이
          // 조용히 버려졌다. 담당자 라우팅은 아래의 선언적 효과 한 곳에서만 한다.
          refreshManagerStatus().catch((e) => console.error('[Auth] 담당자 확인 실패:', e));
          return;
        }
        // Skip re-processing for TOKEN_REFRESHED if user is already settled on a page
        // This prevents unwanted navigation when Supabase refreshes tokens in the background
        if (event === 'TOKEN_REFRESHED') {
          const currentView = viewRef.current;
          if (currentView === 'admin' || currentView === 'user-page' || currentView === 'operator' || currentView === 'setup-link' || currentView === 'signup' || currentView === 'login') {
            console.log('[Auth] TOKEN_REFRESHED ignored — user already on', currentView);
            return;
          }
        }
        try {
          await processUserSession(event, session);
        } catch (err) {
          console.error('[Auth] processUserSession threw unexpectedly:', err);
          // Safety: ensure oauthProcessing is cleared so the user isn't stuck on spinner
          setOauthProcessing(false);
          setProfileChecked(true);
        }
      } else if (event === 'SIGNED_OUT') {
        // Only act on SIGNED_OUT if the local session was already cleared
        // (i.e., this was an intentional logout via handleLogout).
        // Supabase may fire SIGNED_OUT on token refresh failures — ignore those
        // so users don't get unexpectedly kicked out of admin/personal pages.
        const hasLocalSession = sessionGet('picks_user_session');
        if (!hasLocalSession) {
          setIsLoggedIn(false);
          setUserName('');
          if (viewRef.current === 'admin') {
            navigate('home');
          }
        } else {
          console.log('[Auth] SIGNED_OUT event ignored — local session still active (likely token refresh issue)');
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []); // Only run once on mount

  // 이 페이지에서 로그아웃 상태를 거쳤는지. 거친 뒤 로그인 상태가 되면 새 로그인이다.
  const userSawLoggedOutRef = useRef(false);
  const businessSawLoggedOutRef = useRef(false);

  // Persistent auto-logout after 2 hours of inactivity — desktop only, with no
  // opt-out: the login screen offers no "stay signed in" option, so this applies
  // to Kakao and ID/password logins alike (see utils/loginPersistence).
  // On mobile (native shell or mobile web) the login is meant to last: see
  // isPersistentLoginEnv(). There the effect exits immediately and drops the
  // stored timestamp, so a session that predates this behaviour can't be
  // logged out by a stale value either.
  // On desktop the check runs on mount BEFORE seeding picks_last_activity so a
  // stale timestamp (e.g. browser closed for 3 hours, or the computer was
  // asleep) is honored and logs the user out instead of being overwritten with
  // "now". The timer is refreshed by real user interaction (mousemove/keydown/
  // scroll/touchstart/click), so passively sitting on any view — public or
  // protected — counts as inactivity once those events stop firing.
  //
  // 방금 로그인했으면 남아 있는 타임스탬프를 믿지 않는다. 로그아웃 상태에서 다시
  // 로그인하면, 앞 세션이 지우지 못하고 남긴 몇 시간 전 값을 그대로 읽어 로그인하자마자
  // "2시간 동안 활동이 없어 자동 로그아웃됩니다"가 뜨고 한 번 더 로그인해야 했다.
  // 새 로그인은 두 가지로 알아본다 — 이 페이지에서 로그아웃 상태였다가 로그인으로
  // 바뀌었거나(아이디·운영자 로그인, 링크 설정 완료), 이번 페이지가 카카오 로그인
  // 콜백으로 열렸거나. 저장된 세션을 이어 쓰는 새로고침은 여기에 해당하지 않으므로
  // 컴퓨터를 오래 비워 둔 경우의 자동 로그아웃은 그대로 남는다.
  useEffect(() => {
    if (!isLoggedIn) {
      userSawLoggedOutRef.current = true;
      return;
    }
    // 운영자 탭은 혼자 쓰는 관리 화면이라 화면을 오래 열어 둬도 로그인을 유지한다(토큰은 따로 갱신한다).
    if (isPersistentLoginEnv() || getAccountScope() === 'operator') {
      sessionRemove('picks_last_activity');
      return;
    }

    const INACTIVITY_LIMIT = 2 * 60 * 60 * 1000;
    let loggedOut = false;

    const updateActivity = () => {
      sessionSet('picks_last_activity', Date.now().toString());
    };

    if (userSawLoggedOutRef.current || isOAuthCallbackRef.current) {
      userSawLoggedOutRef.current = false;
      updateActivity();
    }

    const publicViews: View[] = ['home', 'signup', 'user-page', 'proposal', 'terms', 'privacy', 'business-signup', 'business-login', 'business-join'];

    const silentLogout = async () => {
      setIsLoggedIn(false);
      setUserName('');
      setProfileChecked(false);
      loginNavigationHandledRef.current = false;
      isPlatformManagerRef.current = false;
      setIsPlatformManager(false);
      managerCheckedRef.current = false;
      setManagerChecked(false);
      clearCreatorIntent();
      setManagerDisplayName('');
      // 이 탭 슬롯의 키만 지운다(다른 탭의 계정은 그대로 살아 있어야 한다).
      ownPicksKeys(BUSINESS_SESSION_KEYS).forEach(key => localStorage.removeItem(key));
      ownSupabaseKeys().forEach(key => localStorage.removeItem(key));
      clearTabStateKeepScope();
      clearAllLinkCacheLazy();
      // 이 기기의 세션만 끝낸다. 기본값(global)은 같은 계정의 다른 기기 세션까지 모두
      // 끊어, PC 를 두 시간 비워 둔 것만으로 휴대폰 앱에서 편집하던 사람이 로그아웃됐다.
      if (supabase) { try { await supabase.auth.signOut({ scope: 'local' }); } catch {} }
    };

    const checkInactivity = () => {
      if (loggedOut) return;
      const lastActivity = sessionGet('picks_last_activity');
      if (!lastActivity) return;
      const elapsed = Date.now() - parseInt(lastActivity, 10);
      if (elapsed > INACTIVITY_LIMIT) {
        loggedOut = true;
        console.log(`[Auth] Auto-logout: ${Math.round(elapsed / 60000)}분간 활동 없음 — 세션 종료`);
        if (publicViews.includes(viewRef.current)) {
          silentLogout();
        } else {
          try {
            window.alert('2시간 동안 활동이 없어 자동 로그아웃됩니다.\n보안을 위해 다시 로그인해 주세요.');
          } catch {}
          handleLogout();
        }
      }
    };

    // On mount: honor the stored timestamp BEFORE refreshing it. If the user
    // was idle past the 2-hour window (laptop slept, computer powered off,
    // browser closed), this triggers the logout immediately regardless of
    // which view they land on.
    const stored = sessionGet('picks_last_activity');
    if (stored) {
      const elapsed = Date.now() - parseInt(stored, 10);
      if (elapsed > INACTIVITY_LIMIT) {
        loggedOut = true;
        console.log(`[Auth] Auto-logout on mount: ${Math.round(elapsed / 60000)}분간 활동 없음 — 세션 종료`);
        if (publicViews.includes(viewRef.current)) {
          silentLogout();
        } else {
          try {
            window.alert('2시간 동안 활동이 없어 자동 로그아웃됩니다.\n보안을 위해 다시 로그인해 주세요.');
          } catch {}
          handleLogout();
        }
        return;
      }
    } else {
      // First-ever load — seed the timestamp so the timer starts now.
      updateActivity();
    }

    // Cross-tab sync: activity in another tab should keep this tab alive too.
    // Without this, opening the app in two tabs and using only one would log
    // the idle tab out mid-session.
    const onStorage = (e: StorageEvent) => {
      if (e.key === scopedKey('picks_last_activity')) {
        // Storage events already reflect the new value; no action needed beyond
        // re-reading on the next check tick, which reads directly from storage.
      }
    };

    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    activityEvents.forEach(event => window.addEventListener(event, updateActivity));
    window.addEventListener('storage', onStorage);

    // When the tab becomes visible again after being hidden (laptop sleep,
    // tab switch, etc.), re-check inactivity *before* counting the return as
    // activity. Otherwise visibilitychange would refresh the timestamp and
    // mask the fact that the user was idle past the 2-hour limit while away.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkInactivity();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Check every 30s so the logout happens within 30s of the 2-hour mark,
    // rather than drifting up to a full minute past it.
    const interval = setInterval(checkInactivity, 30000);

    return () => {
      activityEvents.forEach(event => window.removeEventListener(event, updateActivity));
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(interval);
    };
  }, [isLoggedIn]);

  // Business account inactivity timer (separate from regular user timer).
  // Same rule as above: desktop only, mobile logins stay signed in.
  // 방금 로그인한 경우 남은 타임스탬프를 버리는 것도 위와 같다.
  useEffect(() => {
    if (!isBusinessLoggedIn) {
      businessSawLoggedOutRef.current = true;
      return;
    }
    if (isPersistentLoginEnv()) {
      localStorage.removeItem('picks_business_last_activity');
      return;
    }

    const INACTIVITY_LIMIT = 2 * 60 * 60 * 1000;
    let loggedOut = false;

    const updateActivity = () => {
      localStorage.setItem('picks_business_last_activity', Date.now().toString());
    };

    if (businessSawLoggedOutRef.current) {
      businessSawLoggedOutRef.current = false;
      updateActivity();
    }

    const silentBusinessLogout = () => {
      setIsBusinessLoggedIn(false);
      setBusinessUsername('');
      setBusinessCompanyName('');
      BUSINESS_SESSION_KEYS.forEach(key => localStorage.removeItem(key));
    };

    const businessPublicViews: View[] = ['home', 'signup', 'user-page', 'proposal', 'terms', 'privacy', 'business-signup', 'business-join', 'login'];

    const checkInactivity = () => {
      if (loggedOut) return;
      const lastActivity = localGet('picks_business_last_activity');
      if (!lastActivity) return;
      const elapsed = Date.now() - parseInt(lastActivity, 10);
      if (elapsed > INACTIVITY_LIMIT) {
        loggedOut = true;
        if (businessPublicViews.includes(viewRef.current)) {
          silentBusinessLogout();
        } else {
          try {
            window.alert('2시간 동안 활동이 없어 자동 로그아웃됩니다.\n보안을 위해 다시 로그인해 주세요.');
          } catch {}
          handleBusinessLogout();
        }
      }
    };

    const stored = localGet('picks_business_last_activity');
    if (stored) {
      const elapsed = Date.now() - parseInt(stored, 10);
      if (elapsed > INACTIVITY_LIMIT) {
        loggedOut = true;
        if (businessPublicViews.includes(viewRef.current)) {
          silentBusinessLogout();
        } else {
          try {
            window.alert('2시간 동안 활동이 없어 자동 로그아웃됩니다.\n보안을 위해 다시 로그인해 주세요.');
          } catch {}
          handleBusinessLogout();
        }
        return;
      }
    } else {
      updateActivity();
    }

    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    activityEvents.forEach(event => window.addEventListener(event, updateActivity));

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkInactivity();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const interval = setInterval(checkInactivity, 30000);

    return () => {
      activityEvents.forEach(event => window.removeEventListener(event, updateActivity));
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(interval);
    };
  }, [isBusinessLoggedIn]);

  // Register the device for native push notifications once a user is signed in.
  // Only the WebView shell exposes PicksFolioNative.registerPush; on the web it
  // is a no-op. This lets the app deliver immediate alerts for new proposals and
  // collaboration events even when the app is closed.
  useEffect(() => {
    const native = (window as unknown as {
      PicksFolioNative?: { registerPush?: (username: string, userType: string, accessToken: string) => void };
    }).PicksFolioNative;
    if (!native || typeof native.registerPush !== 'function') return;
    let cancelled = false;
    void (async () => {
      const account = isBusinessLoggedIn ? businessUsername : userName;
      const userType = isBusinessLoggedIn ? 'business' : 'influencer';
      if (!account || (!isBusinessLoggedIn && !isLoggedIn)) return;
      const accessToken = isBusinessLoggedIn
        ? localGet('picks_business_access_token')
        : (await supabase?.auth.getSession())?.data.session?.access_token || '';
      if (!cancelled && accessToken) {
        native.registerPush!(account.replace(/^biz\//, ''), userType, accessToken);
      }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [isLoggedIn, userName, isBusinessLoggedIn, businessUsername]);

  // 앱(네이티브 셸)의 크리에이터 화면(홈 · 상품 · AI 매니저 · 정산)은 웹의 로그인 세션으로 API 를 부른다.
  // 로그인 · 로그아웃 · 토큰 갱신 때마다 지금 세션을 앱에 넘기고, 앱이 새 토큰을 달라고 하면
  // (window.PicksFolioWeb.postSession) 다시 넘긴다. 웹 브라우저에서는 setSession 이 없어 아무 일도 하지 않는다.
  useEffect(() => {
    const native = (window as unknown as {
      PicksFolioNative?: { setSession?: (username: string, userType: string, accessToken: string) => void };
    }).PicksFolioNative;
    if (!native || typeof native.setSession !== 'function') return;
    const post = async () => {
      if (isBusinessLoggedIn) {
        native.setSession!(businessUsername.replace(/^biz\//, ''), 'business', '');
        return;
      }
      if (!isLoggedIn || !userName) {
        native.setSession!('', '', '');
        return;
      }
      const accessToken = (await supabase?.auth.getSession())?.data.session?.access_token || '';
      native.setSession!(userName, 'influencer', accessToken);
    };
    (window as unknown as { PicksFolioWeb?: { postSession: () => void } }).PicksFolioWeb = {
      postSession: () => { void post().catch(() => {}); },
    };
    void post().catch(() => {});
    const sub = supabase?.auth.onAuthStateChange((event) => {
      if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') void post().catch(() => {});
    });
    return () => { sub?.data.subscription.unsubscribe(); };
  }, [isLoggedIn, userName, isBusinessLoggedIn, businessUsername]);

  /**
   * 담당자 라우팅 — 배정된 계정은 담당자 대시보드로만 들어간다.
   *
   * 예전에는 로그인 경로마다(세션 복원 · 인증 이벤트 · 아이디 로그인 안전장치)
   * `viewRef.current === 'admin'` 을 확인하고 navigate 를 불렀다. viewRef 는 렌더가
   * 끝난 뒤의 효과에서 채워지므로, 배정 확인이 빨리 끝나면 그 값이 아직 'login'
   * 이었고 이동이 조용히 버려졌다 — 같은 계정이 어떤 때는 담당자 대시보드로, 어떤
   * 때는 일반 대시보드로 들어가던 이유다. 판정이 끝난 상태를 보고 옮기는 효과 하나로
   * 합쳐서 그 경합을 없앤다.
   *
   * 담당자가 "크리에이터 대시보드" 버튼으로 직접 나온 경우에는 되돌리지 않는다.
   */
  useEffect(() => {
    if (!isLoggedIn || !managerChecked || !isPlatformManager) return;
    if (view !== 'admin') return;
    if (hasCreatorIntent()) return;
    navigate('manager');
  }, [isLoggedIn, managerChecked, isPlatformManager, view]);

  /**
   * /manager 를 직접 열었거나 새로고침한 경우의 배정 확인.
   *
   * 로그인 경로를 거치지 않고 이 주소로 들어오면 아무도 배정 여부를 묻지 않는다.
   * 묻지 않으면 화면은 "권한 확인 중" 에서 멈춘다.
   */
  useEffect(() => {
    if (view !== 'manager' || !isLoggedIn || managerChecked) return;
    refreshManagerStatus().catch((e) => console.error('[Auth] 담당자 확인 실패:', e));
  }, [view, isLoggedIn, managerChecked, refreshManagerStatus]);

  // Clear login transition after a brief delay to allow state to settle
  useEffect(() => {
    // 담당자 대시보드도 로그인 직후 도착지가 될 수 있다. 여기에 'manager' 가 빠져
    // 있으면 그 화면에서는 전환 표시가 8초 안전장치로만 풀려서, 그 사이에 크리에이터
    // 대시보드로 넘어가면 뜬금없는 스피너를 보게 된다.
    if (loginTransitioning && (view === 'admin' || view === 'operator' || view === 'manager') && userName && isLoggedIn) {
      const timer = setTimeout(() => {
        setLoginTransitioning(false);
      }, 400);
      return () => clearTimeout(timer);
    }
    // Safety: force-clear loginTransitioning after 8 seconds to prevent infinite spinner
    if (loginTransitioning) {
      const safetyTimer = setTimeout(() => {
        console.warn('[Auth] Safety timeout: loginTransitioning still true after 8s, force-clearing');
        setLoginTransitioning(false);
      }, 8000);
      return () => clearTimeout(safetyTimer);
    }
  }, [loginTransitioning, view, userName, isLoggedIn]);

  // 대시보드 첫 화면의 기다림을 로그인 화면으로 이어 주는 표시를 내려놓는 자리.
  // 첫 화면이 붙는 순간은 아래 MountedSignal 이 알려 주지만, (1) 첫 화면이
  // 대시보드 홈이면 받아올 하위 청크가 없어 신호를 받을 자리가 없고(홈은
  // children 이 비어 있을 때만 그려진다), (2) 크리에이터 대시보드가 아닌 곳으로
  // 들어갔으면 쓸 자리가 아예 없다. (3) 청크를 못 받아 오류 화면으로 빠진
  // 경우에도 신호는 오지 않으므로 시간으로 끊는다 — 그대로 두면 그 뒤 메뉴를
  // 옮길 때마다 대시보드가 전체 화면 로딩으로 덮인다.
  useEffect(() => {
    if (!dashboardEntering) return;
    if (!loginTransitioning && (view !== 'admin' || subView === 'dashboard')) {
      setDashboardEntering(false);
      return;
    }
    const timer = setTimeout(() => setDashboardEntering(false), 10000);
    return () => clearTimeout(timer);
  }, [dashboardEntering, loginTransitioning, view, subView]);

  const wasLoggedInRef = useRef(false);
  useEffect(() => {
    if (isLoggedIn && userName) {
      wasLoggedInRef.current = true;
      sessionSet('picks_user_session', userName);
    } else if (!isLoggedIn && wasLoggedInRef.current) {
      sessionRemove('picks_user_session');
      sessionRemove('picks_last_activity');
    }
  }, [isLoggedIn, userName]);

  useEffect(() => {
    if (!isLoggedIn || view !== 'admin' || !userName) return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => {
      timers.push(window.setTimeout(() => {
        const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
        if (document.visibilityState === 'hidden' || subViewRef.current !== 'dashboard' ||
          connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '')) return;
        fn();
      }, ms));
    };

    later(400, () => import('./components/LinkManagement').catch(() => {}));
    later(700, () => import('./components/DmAutomation').catch(() => {}));
    later(1000, () => import('./components/CreatorInsights').catch(() => {}));
    later(1300, () => import('./components/BusinessCalendar').catch(() => {}));
    later(1600, () => import('./components/affiliateStore/CreatorAffiliateStore').catch(() => {}));
    later(2500, () => import('./components/UserSettlement').catch(() => {}));
    later(2800, () => import('./components/BusinessDashboard').catch(() => {}));
    later(1200, () => {
      getApiService()
        .then((api) => {
          api.getDmAutomation(userName)
            .then((settings) => {
              if (settings.connected) api.getInstagramMedia(userName, { limit: 24 }).catch(() => undefined);
            })
            .catch(() => undefined);
        })
        .catch(() => undefined);
    });
    later(3200, () => {
      getApiService()
        .then(async (api) => {
          await api.getProposals(userName).catch(() => undefined);
          await api.getCollabRecords(userName).catch(() => undefined);
          await api.getSettlements(userName).catch(() => undefined);
          await api.getCollabs('influencer').catch(() => undefined);
          await api.getCreatorInsights(userName).catch(() => undefined);
          await api.getCreatorFollowerSeries(userName, 7).catch(() => undefined);
        })
        .catch(() => undefined);
    });
    later(3100, () => import('./components/MembershipPlan').catch(() => {}));
    later(3400, () => import('./components/OpenScheduleManagement').catch(() => {}));
    later(3600, () => {
      getApiService()
        .then(async (api) => {
          await api.getSellerVerification(userName).catch(() => undefined);
        })
        .catch(() => undefined);
    });

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [isLoggedIn, userName, view]);

  // Route invite tokens to operator-login
  useEffect(() => {
    const hash = window.location.hash;
    if (hash && hash.includes('invite_token=')) {
      setView('operator-login');
      window.history.replaceState(null, '', '/operator-login' + hash);
    }
  }, []);

  // 인스타그램 DM 연동 콜백 복귀 — DM 자동화 화면으로 이동한다.
  // (DmAutomation 컴포넌트가 ?ig_connected/?ig_error 를 읽어 배너 표시 후 URL 을 정리한다.)
  //
  // 브랜드 매칭 등록(?collab_match)에서 시작한 연동은 캠페인 화면으로 돌려보낸다.
  // subView 는 URL 이 아니라 상태로만 관리되므로 연동 후 페이지가 새로 뜨면 기본
  // 대시보드로 돌아간다. 그러면 작성 중이던 등록서를 되살릴 화면 자체가 뜨지 않는다.
  // (등록서 복원과 안내 배너는 CollabMatchRegister 가 같은 파라미터를 읽어 처리한다.)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedSubView = QUERY_TAB_TO_SUBVIEW[params.get('tab') || ''];
    if (requestedSubView) {
      const collabId = params.get('collab');
      if (requestedSubView === 'my-collabs' && collabId) setCollabFocusId(collabId);
      // 앱의 네이티브 화면이 어필리에이트 안의 탭(정산 등)으로 바로 보낼 때 쓴다(?tab=affiliate&aff=payouts).
      const aff = params.get('aff');
      if (aff === 'products' || aff === 'brands' || aff === 'my' || aff === 'mine' || aff === 'payouts') setAffiliateTab(aff);
      applySubView(requestedSubView);
      return;
    }
    if (params.get('collab_match')) {
      // 자동 디엠 화면에서 매칭 등록을 하다 연동하러 나갔다면 그 화면으로 돌아간다.
      applySubView(params.get('from') === 'dm-automation' ? 'dm-automation' : 'campaigns');
      return;
    }
    // 크리에이터 지원서에서 시작한 연동(?creator_apply)은 지원서가 있던 화면으로 되돌린다.
    // 작성 중이던 지원서는 CreatorApplicationGate 가 되살린다. ig_connected 분기보다 먼저 본다.
    if (params.get('creator_apply')) {
      const from = params.get('from');
      // 대시보드 입구(승인 전 지원서)에서 시작한 연동은 대시보드 첫 화면으로 돌아간다.
      applySubView(from === 'affiliate-store' ? 'affiliate-store' : from === 'dashboard' ? 'dashboard' : 'dm-automation');
      return;
    }
    // 어필리에이트 지원하기에서 시작한 연동(?ig_affiliate)은 그 화면으로 되돌린다.
    // 보던 상품의 지원하기 창은 CreatorAffiliateStore 가 되살린다.
    if (params.get('ig_affiliate')) {
      applySubView('affiliate-store');
      return;
    }
    // 인사이트 화면에서 시작한 연동(?ig_insights)은 그 화면으로 되돌린다. 아래
    // ig_connected 분기보다 먼저 봐야 한다 — 연동 성공 시 두 파라미터가 함께 붙는다.
    if (params.get('ig_insights')) {
      applySubView('insights');
      return;
    }
    // 협업 캠페인 화면에서 시작한 연동(?ig_collabs)도 마찬가지다. 연동이 끊긴
    // 동안 그 화면은 목록 대신 연동 안내만 보여 주는데, 연동을 마치고 대시보드로
    // 떨어지면 방금 되살린 협업 목록을 메뉴에서 다시 찾아 들어가야 한다.
    if (params.get('ig_collabs')) {
      applySubView('my-collabs');
      return;
    }
    if (params.get('ig_connected') || params.get('ig_error')) {
      applySubView('dm-automation');
    }
  }, []);

  /**
   * 협업 현황에서 "캠페인 진행사항 열기"로 지목한 협업.
   *
   * 진행사항 보드는 캠페인 협업(my-collabs) 화면 안에만 있다. 협업 현황이 보드를 한
   * 벌 더 품으면 같은 협업의 상태가 두 화면에서 갈리므로, 이동만 알리고 그리는 일은
   * 원래 자리에 맡긴다.
   */
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.collabId) setCollabFocusId(String(detail.collabId));
      setSubView('my-collabs');
    };
    window.addEventListener('navigate-campaign-collab', handler);
    return () => window.removeEventListener('navigate-campaign-collab', handler);
  }, []);

  // 자동 디엠 화면의 "브랜드 매칭받기 등록하기" — 등록 카드가 있는 캠페인 목록으로 보낸다.
  useEffect(() => {
    const handler = () => setSubView('campaigns');
    window.addEventListener('navigate-campaigns', handler);
    return () => window.removeEventListener('navigate-campaigns', handler);
  }, []);

  // Listen for navigate-membership custom events (e.g. AI assistant upsell)
  useEffect(() => {
    const handler = () => setSubView('membership');
    window.addEventListener('navigate-membership', handler);
    return () => window.removeEventListener('navigate-membership', handler);
  }, []);

  /**
   * 뒤로/앞으로 갈 때 대시보드 탭을 히스토리 항목에 적힌 값으로 되돌린다.
   *
   * 아래 handleLocationChange 도 같은 popstate 를 듣지만 저쪽은 주소만 본다.
   * 탭 이동은 주소를 바꾸지 않으므로(위 setSubView 참고) 저쪽에서는 /admin 을
   * 다시 열라는 같은 결론이 나올 뿐이고, 탭은 여기서 맞춘다. 두 처리가 겹쳐도
   * 서로의 결과를 덮지 않는다.
   */
  useEffect(() => {
    const restore = (e: PopStateEvent) => {
      const next = (e.state as { picksSubView?: SubView } | null)?.picksSubView;
      // 기록이 없는 항목(대시보드에 들어오기 전에 쌓인 항목)이면 건드리지 않는다.
      // 그 항목의 주인은 대시보드가 아니므로 탭을 바꿀 이유가 없고, 아래 표시
      // 효과가 대시보드에서 쌓인 항목에는 늘 값을 남겨 둔다.
      if (!next || next === subViewRef.current) return;
      subViewRef.current = next;
      setSubViewState(next);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  /**
   * 지금 히스토리 항목에 "이 항목은 이 탭이었다" 를 적어 둔다.
   *
   * 탭 이동은 위 setSubView 가 값을 직접 담아 쌓지만, 대시보드에 처음 들어오는
   * 항목은 navigate() 가 쌓는다(로그인 직후, /membership 진입, 내 페이지에서
   * 돌아오기). 그 항목에는 탭 정보가 없어서, 탭을 몇 번 옮긴 뒤 뒤로가기로
   * 돌아오면 "들어올 때 보던 탭" 이 아니라 아무 탭도 복원되지 않는다. 항목이
   * 정해진 다음에 한 번 덮어써서 그 구멍을 막는다. 페이지가 다시 떴을 때 보던 탭으로
   * 돌아가는 데에도 같은 기록을 쓴다.
   */
  useEffect(() => {
    rememberTab('creator', 'picksSubView', subView);
  }, [subView]);

  useEffect(() => {
    const handleLocationChange = () => {
      const path = window.location.pathname.replace(/^\//, '');
      if (!path && window.location.hash.includes('invite_token=')) {
        setView('operator-login');
        return;
      }
      if (!path) {
        // First run of a native-app launch that opened the dashboard directly:
        // keep it and align the url with it, instead of resetting to the
        // homepage. Consumed once, so a later Back/popstate to "/" still lands
        // on the homepage as usual.
        const launchView = launchViewRef.current;
        launchViewRef.current = null;
        if (launchView) {
          window.history.replaceState(null, '', `/${launchView}`);
          setView(launchView);
          return;
        }
        setView('home');
      }
      else if (path === 'setup-link') {
        const savedUser = sessionGet('picks_user_session');
        if (savedUser && isLoggedIn) {
          setView('admin');
          window.history.replaceState(null, '', '/admin');
        } else {
          setView('setup-link');
        }
      }
      else if (TOP_LEVEL_VIEWS.includes(path as View)) setView(path as View);
      // sitemap.xml 은 /business/login · /business/signup 을 검색엔진에 제출하는데
      // 화면 이름은 하이픈 표기(business-login)뿐이었다. 슬래시 표기는 아래 else 로
      // 떨어져 "business/login" 을 크리에이터 아이디로 취급했으므로, 검색으로 들어온
      // 업체는 로그인 화면 대신 빈 페이지를 봤다. 두 표기를 같은 화면으로 모은다.
      else if (SLASH_ALIASES[path]) setView(SLASH_ALIASES[path]);
      // /membership 은 netlify.toml 에 리다이렉트까지 있는데(=열리도록 의도한 주소)
      // 화면 이름은 아니다. 멤버십은 대시보드 안의 탭이므로 그 탭을 열어 준다.
      else if (path === 'membership') {
        applySubView('membership');
        setView('admin');
      }
      else if (path.endsWith('/proposal')) {
        // /:username/proposal route
        setTargetUser(path.replace('/proposal', ''));
        setView('proposal');
      }
      // 예약어는 크리에이터 아이디가 될 수 없다. 이 갈래가 없으면 /settings 나
      // /checkout 같은 주소가 "그 이름의 크리에이터" 로 해석돼, 없는 사람의 빈
      // 페이지가 뜬다. 사용자에게는 서비스가 깨진 것으로 보인다.
      else if (RESERVED_PATHS.has(path)) {
        setView('home');
        window.history.replaceState(null, '', '/');
      }
      else {
        setTargetUser(path);
        setView('user-page');
      }
    };
    window.addEventListener('popstate', handleLocationChange);
    handleLocationChange();
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  const navigate = (newView: View, param?: string) => {
    let path = '/';
    if (newView === 'user-page' && param) {
      path = `/${param}`;
      setTargetUser(param);
    } else if (newView !== 'home') {
      path = `/${newView}`;
    }
    // Remember/forget a deliberate visit to the homepage so the native app's
    // launch redirect can tell "just opened the app" from "tapped 홈".
    if (newView === 'home') markHomeIntent();
    setView(newView);
    window.history.pushState(null, '', path);
    window.scrollTo(0, 0);
  };

  /**
   * 로그아웃이 진행 중인지.
   *
   * "로그아웃되었습니다" 가 두 번 뜨던 원인이 여기에 있었다. 로그아웃은 한 번
   * 눌리면 되돌릴 수 없는 동작인데, 이 함수는 몇 번 불려도 그때마다 처음부터 다시
   * 실행됐다. 안내창은 Supabase 세션 정리(최대 3초)를 기다린 뒤에 뜨기 때문에,
   * 그 사이에 로그아웃이 한 번 더 들어오면(같은 버튼을 다시 누르거나, 세션이
   * 끊겼다는 신호 · 자동 로그아웃 같은 다른 경로가 겹치거나) 같은 안내창이 두 장
   * 쌓였다.
   *
   * 그래서 "이미 로그아웃하는 중"을 표시로 남기고 두 번째부터는 그냥 돌아간다.
   * 어느 경로가 겹쳐도 정리는 한 번만, 안내창도 한 번만 뜬다. ref 로 두는 것은
   * 상태 갱신이 반영되기를 기다리지 않고 같은 tick 안에서 곧바로 막아야 하기
   * 때문이다(state 는 화면을 덮는 데만 쓴다). 표시를 되돌리지 않는 것도 의도다 —
   * 이 함수는 항상 페이지 이동으로 끝난다.
   */
  const loggingOutRef = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (loggingOutRef.current) {
      console.log('Logout already in progress — ignoring duplicate request');
      return;
    }
    loggingOutRef.current = true;
    setLoggingOut(true);
    console.log('Logout process started...');

    // 1. Immediate local cleanup — clear this tab's own picks_ keys but PRESERVE
    //    business session keys, and never touch another slot's keys: 다른 탭에
    //    띄워 둔 비즈니스 · 운영자 로그인은 이 로그아웃과 상관이 없다.
    loginNavigationHandledRef.current = false;
    // 다음 사람이 같은 브라우저로 로그인할 때 앞사람의 담당자 권한이 남아 있으면
    // 안 된다. 서버에 다시 물어 정해질 값이므로 여기서는 비워만 둔다.
    isPlatformManagerRef.current = false;
    setIsPlatformManager(false);
    managerCheckedRef.current = false;
    setManagerChecked(false);
    clearCreatorIntent();
    setManagerDisplayName('');
    setProfileChecked(false);
    setIsLoggedIn(false);
    setUserName('');
    ownPicksKeys(BUSINESS_SESSION_KEYS).forEach(key => localStorage.removeItem(key));
    clearTabStateKeepScope();
    clearAllLinkCacheLazy();
    console.log('User picks_ localStorage keys cleared (business keys preserved)');

    // 2. Await Supabase signout so its session tokens (sb-*-auth-token) are fully
    //    cleared from storage BEFORE the hard redirect. If we don't wait, the stored
    //    session can survive into the next page load, causing Supabase to re-emit
    //    INITIAL_SESSION and auto-log the user back in on /login.
    if (supabase) {
      try {
        await Promise.race([
          // 이 기기만 로그아웃한다(위 자동 로그아웃과 같은 이유).
          supabase.auth.signOut({ scope: 'local' }),
          new Promise((resolve) => setTimeout(resolve, 3000)),
        ]);
        console.log('Supabase signout completed (or timed out safely)');
      } catch (err) {
        console.warn('Supabase signout failed (ignoring):', err);
      }
    }

    // 3. Belt-and-suspenders: strip any remaining sb-* auth keys in case signOut
    //    didn't finish wiping them. Prevents Supabase from rehydrating a session.
    //    이 탭 슬롯의 키만 — 다른 계정의 세션까지 지우면 안 된다.
    ownSupabaseKeys().forEach((key) => localStorage.removeItem(key));

    // 4. Immediate feedback
    alert('정상적으로 로그아웃되었습니다.');

    // 5. Force hard redirect using absolute URL
    const loginUrl = window.location.origin + '/login';
    console.log('Redirecting to:', loginUrl);
    window.location.href = loginUrl;
  };

  const handleBusinessLogout = () => {
    // 크리에이터 로그아웃과 같은 이유로 한 번만 실행한다(위 loggingOutRef 설명).
    if (loggingOutRef.current) {
      console.log('Logout already in progress — ignoring duplicate request');
      return;
    }
    loggingOutRef.current = true;
    setLoggingOut(true);
    // 비즈니스 로그아웃은 비즈니스 키만 건드린다 — 다른 탭의 크리에이터 · 운영자
    // 로그인은 그대로 살아 있어야 한다.
    BUSINESS_SESSION_KEYS.forEach(key => localStorage.removeItem(key));
    setBusinessUsername('');
    setBusinessCompanyName('');
    setIsBusinessLoggedIn(false);
    alert('정상적으로 로그아웃되었습니다.');
    window.location.href = window.location.origin + '/business-login';
  };

  /**
   * 되살릴 수 없는 세션을 만났을 때.
   *
   * `picks_user_session` 만 보고 로그인 상태를 그리기 때문에, Supabase 세션이
   * 끊겨도 화면은 그대로 대시보드다. 그 상태에서는 메뉴마다 서버가 401 을 돌려주고
   * 사용자는 "캠페인 목록이 로그인을 하라고 한다", "DM 자동화를 못 불러온다" 만
   * 보게 된다 — 무엇을 해야 하는지 알 수 없는 화면이다.
   *
   * apiService 가 토큰을 되살리는 데까지 다 실패했을 때만 이 신호가 온다. 그때는
   * 로그인해 있는 척하지 말고 재로그인을 안내한다. 비즈니스 · 운영자 화면은 다른
   * 토큰을 쓰므로 건드리지 않는다.
   */
  useEffect(() => {
    const onAuthLost = () => {
      if (!isLoggedIn) return;
      if (getAccountScope() === 'operator') return;
      const currentView = viewRef.current;
      if (currentView !== 'admin' && currentView !== 'setup-link') return;
      try {
        window.alert('로그인이 만료되었습니다.\n다시 로그인해 주세요.');
      } catch {}
      handleLogout();
    };
    window.addEventListener('picks:auth-lost', onAuthLost);
    return () => window.removeEventListener('picks:auth-lost', onAuthLost);
  }, [isLoggedIn]);

  // 로그아웃하는 동안에는 화면 전체를 로딩 화면으로 덮는다. 대시보드가 그대로
  // 남아 있으면 로그아웃 버튼도 그대로 남아, 정리가 끝나기를 기다리는 사이에 한 번
  // 더 눌릴 수 있다. 위의 ref 가 두 번째 실행을 막아 주지만, 아예 누를 것이 없는
  // 편이 낫다 — 눌러도 아무 반응이 없는 버튼은 고장으로 보인다.
  if (loggingOut) {
    return <AuthLoadingScreen message="로그아웃 중입니다" />;
  }

  const handleOperatorLoginSuccess = (info?: { username: string; token: string; refreshToken?: string }) => {
    // 이 탭은 운영자 슬롯이 된다 — 같은 브라우저의 일반 유저 탭과 로그인이
    // 섞이지 않도록 아래 저장은 모두 운영자 슬롯 키로 들어간다.
    const slotChanged = setAccountScope('operator');
    if (info?.username && info?.token) {
      sessionSet('picks_user_session', info.username);
      sessionSet('picks_admin_token', info.token);
      if (info.refreshToken) sessionSet('picks_admin_refresh', info.refreshToken);
      setUserName(info.username);
      setIsLoggedIn(true);
      setProfileChecked(true);
    }
    if (slotChanged && info?.username && info?.token) {
      // 슬롯이 바뀐 탭은 한 번 새로 열어야 Supabase 클라이언트도 이 슬롯으로
      // 다시 만들어진다. 저장은 이미 끝났으므로 그대로 운영 콘솔로 들어간다.
      window.location.href = window.location.origin + '/operator';
      return;
    }
    navigate('operator');
  };

  // Business views
  if (view === 'business-signup') {
    return (
      <LazyRoute fallback={ROUTE_LOADING_SCREEN}>
        <BusinessSignupPage
          onNavigateHome={() => navigate('home')}
          onNavigateLogin={() => navigate('business-login')}
          onSignupSuccess={() => navigate('business-login')}
        />
      </LazyRoute>
    );
  }
  if (view === 'business-login') {
    return (
      <LazyRoute fallback={ROUTE_LOADING_SCREEN}>
        <BusinessLoginPage
          onNavigateHome={() => navigate('home')}
          onNavigateBusinessSignup={() => navigate('business-signup')}
          onLoginSuccess={(bizUsername, compName) => {
            setBusinessUsername(bizUsername);
            setBusinessCompanyName(compName);
            setIsBusinessLoggedIn(true);
            localStorage.setItem('picks_business_session', bizUsername);
            localStorage.setItem('picks_business_company', compName);
            const redirectPath = sessionStorage.getItem('picks_business_redirect');
            if (redirectPath) {
              sessionStorage.removeItem('picks_business_redirect');
              window.history.pushState(null, '', redirectPath);
              window.dispatchEvent(new PopStateEvent('popstate'));
            } else {
              navigate('business-admin');
            }
          }}
          onAdminLoginSuccess={handleOperatorLoginSuccess}
        />
      </LazyRoute>
    );
  }
  if (view === 'business-join') {
    return (
      <LazyRoute fallback={ROUTE_LOADING_SCREEN}>
        <BusinessJoinPage
          onNavigateHome={() => navigate('home')}
          onNavigateLogin={() => navigate('business-login')}
          onJoined={(bizUsername, compName) => {
            setBusinessUsername(bizUsername);
            setBusinessCompanyName(compName);
            setIsBusinessLoggedIn(true);
            navigate('business-admin');
          }}
        />
      </LazyRoute>
    );
  }
  if (view === 'business-admin') {
    if (!isBusinessLoggedIn || !businessUsername) {
      // Redirect to business login — or back to the homepage when this was an
      // app launch on a session that turned out to be dead.
      const fallback: View = launchedIntoDashboardRef.current ? 'home' : 'business-login';
      launchedIntoDashboardRef.current = false;
      setTimeout(() => navigate(fallback), 0);
      return null;
    }
    return (
      <LazyRoute fallback={<AuthLoadingScreen />}>
        <BusinessEnterpriseDashboard
          businessUsername={businessUsername}
          companyName={businessCompanyName}
          onLogout={handleBusinessLogout}
        />
      </LazyRoute>
    );
  }

  if (view === 'operator-login') return <LazyRoute fallback={ROUTE_LOADING_SCREEN}><OperatorLogin onLoginSuccess={handleOperatorLoginSuccess} /></LazyRoute>;
  if (view === 'operator') {
    if (!isLoggedIn) {
      setTimeout(() => navigate('operator-login'), 0);
      return null;
    }
    if (!profileChecked && supabase) {
      return <AuthLoadingScreen />;
    }
    return <LazyRoute fallback={<AuthLoadingScreen />}><OperatorDashboard onLogout={() => navigate('operator-login')} /></LazyRoute>;
  }
  if (view === 'manager') {
    if (!isLoggedIn) {
      setTimeout(() => navigate('login'), 0);
      return null;
    }
    // 배정 확인이 끝나기 전에는 아무것도 렌더하지 않는다. 담당자 여부를 모르는
    // 동안 화면을 열면 배정되지 않은 계정에게 명부가 잠깐 보인다.
    //
    // 여는 쪽으로도, 닫는 쪽으로도 서두르지 않는다. isPlatformManager 는 false 로
    // 시작하므로 판정 전에 "담당자 아님"으로 읽으면 새로고침한 담당자가 매번
    // 크리에이터 대시보드로 튕겨 나간다 — 그래서 판정(managerChecked)이 끝날
    // 때까지는 스피너를 둔다.
    if ((!profileChecked || !managerChecked) && supabase) {
      return <AuthLoadingScreen />;
    }
    if (!isPlatformManager) {
      setTimeout(() => navigate('admin'), 0);
      return null;
    }
    return (
      <LazyRoute fallback={<AuthLoadingScreen />}>
        <ManagerDashboard
          username={userName}
          displayName={managerDisplayName}
          onLogout={handleLogout}
          onNavigateCreator={() => {
            // 담당자가 직접 나온 것이므로 담당자 라우팅 효과가 되돌리지 않는다.
            markCreatorIntent();
            navigate('admin');
          }}
        />
      </LazyRoute>
    );
  }
  if (view === 'terms') return <LazyRoute><TermsOfService onNavigateHome={() => navigate('home')} /></LazyRoute>;
  if (view === 'privacy') return <LazyRoute><PrivacyPolicy onNavigateHome={() => navigate('home')} /></LazyRoute>;
  if (view === 'proposal') return (
    <LazyRoute>
      <BusinessProposalForm
        username={targetUser}
        onBack={() => targetUser ? navigate('user-page', targetUser) : navigate('home')}
      />
    </LazyRoute>
  );
  if (view === 'user-page') return (
    <LazyRoute>
      <UserPage
        key={targetUser.toLowerCase()}
        username={targetUser}
        // '대시보드로 돌아가기' 버튼은 앱에서만 띄운다. 웹에서는 내 페이지가 새 창으로
        // 열리므로(위 onViewMyPage) 돌아갈 곳이 없고, 방문자에게 보이는 페이지 위에
        // 운영용 버튼이 얹히지 않아야 한다.
        onBackToDashboard={isNativeApp() && isLoggedIn && targetUser.toLowerCase() === userName.toLowerCase()
          ? () => {
              applySubView('dashboard');
              navigate('admin');
            }
          : undefined}
      />
    </LazyRoute>
  );
  if (view === 'setup-link') {
    // If user already has a username (existing user), skip setup and go to admin dashboard
    const savedUser = (userName || sessionGet('picks_user_session') || '').trim();
    if (savedUser) {
      console.log('[Auth] Redirecting to /admin because user already has username on setup-link render gate:', savedUser);
      // Use setTimeout to avoid state update during render
      setTimeout(() => {
        setUserName(savedUser);
        setIsLoggedIn(true);
        navigate('admin');
      }, 0);
      return null;
    }
    console.log('[Debug] setup-link render gate: no username found. profileChecked:', profileChecked, 'userName state:', userName);
    // While the profile has NOT been definitively checked from Supabase,
    // show a loading spinner instead of the SetupLink form.
    // This prevents existing users from ever seeing the link creation screen.
    if (!profileChecked) {
      return <AuthLoadingScreen />;
    }
    return (
      <LazyRoute fallback={<AuthLoadingScreen />}>
        <SetupLink
          onSetupComplete={(newUsername) => {
            loginNavigationHandledRef.current = true;
            setLoginTransitioning(true);
            setDashboardEntering(true);
            setUserName(newUsername);
            setIsLoggedIn(true);
            navigate('admin');
          }}
        />
      </LazyRoute>
    );
  }
  if (view === 'admin') {
    if (!isLoggedIn || !userName) {
      const fallback: View = launchedIntoDashboardRef.current ? 'home' : 'login';
      launchedIntoDashboardRef.current = false;
      setTimeout(() => navigate(fallback), 0);
      return null;
    }
    if (!profileChecked && supabase) {
      return <AuthLoadingScreen />;
    }
    // 로그인이 마무리되는 동안. 앞의 프로필 확인과 같은 화면이라 색도 글자도 바뀌지 않는다.
    if (loginTransitioning) {
      return <AuthLoadingScreen />;
    }

    // 로그인 직후 첫 화면까지는 "로그인 중" 화면을 그대로 유지하고, 그 뒤 메뉴를
    // 오갈 때는 대시보드를 덮지 않는 제자리 표시(LazyRoute 기본값)를 쓴다.
    const entryFallback = dashboardEntering ? <AuthLoadingScreen /> : undefined;

    // 아래 화면들은 각자 청크로 갈라져 있어 여는 순간 한 번 기다린다. 기다림을
    // 감싸는 일은 한 곳(아래 LazyRoute)에서만 하므로 여기서는 화면만 고른다.
    let subComponent: React.ReactNode = null;

    switch (subView) {
      case 'links':
        subComponent = <LinkManagement userName={userName} onNavigateMembership={() => setSubView('membership')} />;
        break;
      case 'dm-automation':
        subComponent = <DmAutomation userName={userName} />;
        break;
      case 'insights':
        subComponent = <CreatorInsights userName={userName} />;
        break;
      case 'business':
        subComponent = <BusinessDashboard userName={userName} />;
        break;
      case 'calendar':
        subComponent = <BusinessCalendar userName={userName} />;
        break;
      case 'open-schedule':
        subComponent = <OpenScheduleManagement userName={userName} />;
        break;
      case 'settlement':
        subComponent = <UserSettlement userName={userName} />;
        break;
      case 'membership':
        subComponent = <MembershipPlan userName={userName} />;
        break;
      case 'campaigns':
        subComponent = <UserCampaignBrowse userName={userName} />;
        break;
      // 캠페인 협업. 선정된 캠페인을 브랜드 화면과 같은 모양으로 — 캠페인 카드가
      // 깔리고, 하나를 누르면 진행사항 · 인사이트 · 정산 탭이 열린다. 캠페인 찾기
      // (UserCampaignBrowse)에는 이 상자를 얹지 않는다. 새 캠페인을 찾는 자리와
      // 이미 시작한 캠페인을 굴리는 자리는 하는 일이 다르다.
      case 'my-collabs':
        subComponent = <CreatorCampaignCollabs userName={userName} initialCollabId={collabFocusId || undefined} />;
        break;
      // 어필리에이트(브랜드들이 올린 상품 · 브랜드)와 MY 어필리에이트(진행 중인 어필리에이트 · 내 신청 · 정산).
      // 캠페인 · 협업 캠페인 메뉴 자리를 이 둘이 대신한다.
      case 'affiliate-store':
      case 'my-affiliate':
        subComponent = canSeeAffiliateStore(userName) ? (
          <CreatorAffiliateStore
            userName={userName}
            mode={subView === 'my-affiliate' ? 'my' : 'store'}
            initialTab={affiliateTab || undefined}
            onNavigate={(mode, tab) => { setAffiliateTab(tab); setSubView(mode === 'my' ? 'my-affiliate' : 'affiliate-store'); }}
          />
        ) : null;
        break;
      default:
        subComponent = null; // AdminDashboard will show default dashboard if children is null
    }

    return (
      <>
        {/* 담당자로 배정된 계정은 자기 크리에이터 대시보드도 그대로 쓴다. 두 화면을
            오갈 길이 없으면 로그인 직후에만 담당자 화면에 갈 수 있게 되므로,
            여기에 들어가는 문을 하나 둔다. */}
        {isPlatformManager && (
          <button
            onClick={() => {
              clearCreatorIntent();
              navigate('manager');
            }}
            className="fixed bottom-[calc(80px+env(safe-area-inset-bottom,0px))] md:bottom-5 right-5 z-[120] px-4 py-3 bg-slate-900 text-white rounded-2xl shadow-xl text-xs font-black hover:bg-slate-700"
          >
            담당자 대시보드
          </button>
        )}
        {/* 대시보드 화면 코드를 받아오는 동안에도 같은 로딩 화면을 유지한다. 기본
            fallback(RouteFallback)은 배경이 없어서, 여기서만 body 색인 검정이 한 번
            비쳤다 — 로그인 한 번에 화면이 검정·흰색으로 깜빡이던 마지막 단계다. */}
        {/* 새 크리에이터는 운영자 승인 뒤에 대시보드를 쓴다. 승인 전에는 지원서 화면만 보인다. */}
        <CreatorDashboardGate userName={userName} onLogout={handleLogout} bypass={isPlatformManager}>
        <LazyRoute fallback={<AuthLoadingScreen />}>
        <AdminDashboard
        userName={userName}
        onLogout={handleLogout}
        currentSubView={subView}
        onNavigateDashboard={() => setSubView('dashboard')}
        onViewMyPage={() => {
          // 웹에서는 내 페이지를 새 창(탭)으로 띄운다 — 대시보드는 그대로 남아 있고,
          // 링크를 그대로 공유해 볼 수 있다. 앱(WebView)에서는 새 창을 열면 외부
          // 브라우저로 튕겨 나가므로 앱 안에서 이동하고(아래 user-page 화면의
          // '대시보드' 버튼으로 돌아온다) 새 창을 쓰지 않는다.
          if (isNativeApp()) {
            navigate('user-page', userName);
            return;
          }
          openExternalUrl(`/${userName}`);
        }}
        onNavigateLinks={() => setSubView('links')}
        onNavigateDmAutomation={() => setSubView('dm-automation')}
        onNavigateInsights={() => setSubView('insights')}
        onNavigateBusiness={() => setSubView('business')}
        onNavigateCalendar={() => setSubView('calendar')}
        onNavigateOpenSchedule={() => setSubView('open-schedule')}
        onNavigateMembership={() => setSubView('membership')}
        onNavigateCampaigns={CAMPAIGN_MENUS_VISIBLE ? () => setSubView('campaigns') : undefined}
        onNavigateMyCollabs={CAMPAIGN_MENUS_VISIBLE ? () => setSubView('my-collabs') : undefined}
        onNavigateAffiliateStore={canSeeAffiliateStore(userName) ? () => { setAffiliateTab(''); setSubView('affiliate-store'); } : undefined}
        onNavigateMyAffiliate={canSeeAffiliateStore(userName) ? () => { setAffiliateTab(''); setSubView('my-affiliate'); } : undefined}
      >
        {subComponent ? (
          <ErrorBoundary key={subView}>
            <LazyRoute fallback={entryFallback}>
              {subComponent}
              {/* 첫 화면이 실제로 붙는 순간을 알려 준다 — 그때부터는 로그인
                  화면을 붙잡아 둘 이유가 없다. */}
              {dashboardEntering && <MountedSignal onMounted={leaveDashboardEntry} />}
            </LazyRoute>
          </ErrorBoundary>
        ) : null}
      </AdminDashboard>
        </LazyRoute>
        </CreatorDashboardGate>
      </>
    );
  }

  // 로그인 처리 중에는 헤더도 그리지 않는다. 예전에는 로딩 표시가 SiteHeader 아래
  // <main> 안에 들어가 있어서, 대시보드로 넘어가는 순간 헤더가 사라지며 화면이 한 번
  // 더 바뀌었다. 위의 대시보드 게이트들과 같은 화면 하나로 끝낸다.
  if (view !== 'home' && view !== 'signup' && (oauthProcessing || loginTransitioning)) {
    return <AuthLoadingScreen />;
  }

  // 종이색(라이트)로 그리는 화면. 헤더도 같이 밝은 판으로 바뀐다. 비즈니스
  // 로그인·가입은 이 아래까지 오지 않고 위에서 따로 그려지므로(자기 화면 안에서
  // paper-page 를 쓴다) 여기서는 홈 · 로그인 · 가입만 본다.
  const isPaperView = view === 'home' || view === 'login' || view === 'signup';

  return (
    <div
      className={`min-h-screen selection:bg-blue-primary/30 flex flex-col ${
        isPaperView ? 'bg-[#F4F5FA] text-[#0B0F1A]' : 'bg-background'
      }`}
    >
      <SiteHeader
        variant={isPaperView ? 'light' : 'dark'}
        onNavigateHome={() => navigate('home')}
        onNavigateSignup={() => navigate('signup')}
        onNavigateLogin={() => navigate('login')}
        onNavigateDashboard={() => navigate('admin')}
        onLogout={handleLogout}
        isLoggedIn={isLoggedIn}
      />
      <main className="flex-1">
        {view === 'home' ? (
          <>
            {/* 메인 홈(2026-12): 브랜드 먼저 — 인플루언서 랭킹 · AI 리스트업 · 캠페인 · 성과. 인플루언서 가입은 아래쪽. */}
            <HomeLanding
              onBrandSignup={() => navigate('business-signup')}
              onBrandLogin={() => navigate('business-login')}
              onCreatorSignup={() => navigate('signup')}
            />
            {/* 어필리에이트 소개. 어필리에이트 메뉴를 숨긴 동안에는 함께 숨긴다. */}
            {AFFILIATE_MENUS_VISIBLE && (
              <LazyRoute fallback={null}>
                <CampaignShowcase onSignup={() => navigate('signup')} />
              </LazyRoute>
            )}
          </>
        ) : (
          // 'signup' 도 같은 화면이다 — 인플루언서 가입은 카카오 간편로그인으로만 한다.
          <LazyRoute fallback={ROUTE_LOADING_SCREEN}>
          <LoginPage
            onNavigateHome={() => navigate('home')}
            onNavigateSignup={() => navigate('signup')}
            onLoginSuccess={(id, hasSiteData, _phone) => {
              loginNavigationHandledRef.current = true;
              setProfileChecked(true);
              setLoginTransitioning(true);
              setDashboardEntering(true);
              // 담당자로 배정된 계정이면 첫 화면은 담당자 대시보드다. 다만 이 시점에는
              // Supabase 세션이 아직 없어서(로그인 화면이 이 콜백 뒤에 setSession 을
              // 부른다) 배정 여부를 물을 수 없다. 그래서 여기서는 예전처럼 크리에이터
              // 대시보드로 가 두고, 세션이 생긴 뒤 확인이 끝나면 담당자 라우팅 효과가
              // 담당자 화면으로 옮긴다. 새 로그인이므로 앞 세션이 남긴 "크리에이터
              // 대시보드를 보겠다"는 표시는 지운다 — 그 표시가 남아 있으면 담당자가
              // 로그인해도 담당자 화면으로 가지 못한다.
              clearCreatorIntent();
              // Clear any previous user's cached data before setting new user.
              // 지우는 범위는 이 탭 슬롯 · 비즈니스 키 제외로 제한한다.
              const prevUser = sessionGet('picks_user_session');
              if (prevUser && prevUser !== id) {
                const staleKeys = ownPicksKeys(['picks_user_session', ...BUSINESS_SESSION_KEYS]);
                staleKeys.forEach(key => localStorage.removeItem(key));
                console.log('[Auth] Cleared previous user localStorage data, switching from', prevUser, 'to', id);
              }
              setUserName(id);
              setIsLoggedIn(true);
              // 인증 이벤트가 오지 않는 경우(세션 심기가 실패했거나 토큰이 비어서
              // 왔을 때)를 위한 안전장치. 아직 판정하지 못했으면 한 번 더 묻는다.
              window.setTimeout(() => {
                if (managerCheckedRef.current) return;
                refreshManagerStatus().catch((e) => console.error('[Auth] 담당자 확인 실패:', e));
              }, 1500);
              if (hasSiteData) {
                navigate('admin');
              } else {
                // No link data — show link management page
                applySubView('links');
                navigate('admin');
              }
            }}
            onAdminLoginSuccess={(info) => {
              // 운영자로 들어온 탭은 운영자 슬롯을 쓴다(로그인 화면에서 이미
              // 표시해 두지만, Netlify Identity 경로로 들어온 경우도 있어 여기서
              // 한 번 더 못 박는다).
              setAccountScope('operator');
              if (info?.username && info?.token) {
                sessionSet('picks_user_session', info.username);
                sessionSet('picks_admin_token', info.token);
                setUserName(info.username);
                setIsLoggedIn(true);
                setProfileChecked(true);
              }
              navigate('operator');
            }}
          />
          </LazyRoute>
        )}
      </main>
      {view === 'home' && (
        <Footer
          onNavigateTerms={() => navigate('terms')}
          onNavigatePrivacy={() => navigate('privacy')}
          onNavigateSignup={() => navigate('signup')}
        />
      )}
    </div>
  );
};

export default App;
