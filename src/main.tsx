
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import SalesLinkPage from './components/SalesLinkPage';
import ErrorBoundary from './components/ErrorBoundary';
import InAppBrowserNotice from './components/InAppBrowserNotice';
import { LanguageProvider } from './contexts/LanguageContext';
import { lazyWithRetry, LazyRoute } from './utils/lazyRoute';
import { completeKakaoSdkLogin, isKakaoSdkCallback } from './utils/kakaoLogin';
import { purgeRemovedLoginSaveKeys } from './utils/loginPersistence';
import { installStaleBuildReload } from './utils/staleBuildReload';

// 없어진 "로그인 저장" 옵션들이 브라우저에 남겨 둔 값을 지운다. 기능이 없는데 값이
// 남아 있으면 안 된다.
purgeRemovedLoginSaveKeys();

// 백그라운드에 오래 있던 휴대폰 탭·앱이 예전 배포를 계속 실행하지 않게 한다.
installStaleBuildReload();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const RootFallback = (
  <div className="min-h-screen flex flex-col items-center justify-center p-8 bg-[#f8fafc] text-center">
    <div className="text-5xl mb-4">⚠️</div>
    <h2 className="text-xl font-black text-slate-900 mb-2">앱을 표시할 수 없습니다.</h2>
    <p className="text-slate-500 text-sm mb-6">잠시 후 다시 시도해주세요. 문제가 계속되면 새로고침을 눌러주세요.</p>
    <button
      onClick={() => window.location.reload()}
      className="bg-blue-600 text-white px-6 py-3 rounded-xl font-black text-sm hover:bg-blue-700 transition-all"
    >
      새로고침
    </button>
  </div>
);

const root = ReactDOM.createRoot(rootElement);

// 브랜드 영업용 링크(/pick/<토큰>)는 로그인·앱 화면과 무관한 공개 페이지라 App 을
// 거치지 않고 바로 그린다.
const salesLinkToken = window.location.pathname.match(/^\/pick\/([A-Za-z0-9_-]{6,64})\/?$/)?.[1];

// 어필리에이트 스토어: 인플루언서 전용 상품 링크(/shop/<코드>)와 구매자 마이페이지(/my/...).
// 대시보드와 무관한 화면이라 App 을 거치지 않는다. 카카오 로그인 콜백이 주소를 원래 경로로
// 되돌린 뒤에 판단해야 하므로 renderApp 안에서 주소를 읽는다.
const AffiliateShopPage = lazyWithRetry(() => import('./components/affiliateStore/AffiliateShopPage'));
const BuyerMyPage = lazyWithRetry(() => import('./components/affiliateStore/BuyerMyPage'));
// 단계별 입력 링크(/w/<토큰>). 가입 없이 진행 단계를 채우는 공개 화면이다.
const CollabStageLinkPage = lazyWithRetry(() => import('./components/collab/CollabStageLinkPage'));
// 정산 정보 링크(/pay/<토큰>). 가입 없이 정산 서류를 보내는 공개 화면이다.
const CollabPayoutLinkPage = lazyWithRetry(() => import('./components/collab/CollabPayoutLinkPage'));

const renderStandalone = (node: React.ReactNode) =>
  root.render(
    <React.StrictMode>
      <ErrorBoundary fallback={RootFallback}>
        <LazyRoute>{node}</LazyRoute>
      </ErrorBoundary>
    </React.StrictMode>
  );

const renderApp = () => {
  const path = window.location.pathname;
  const shopCode = path.match(/^\/shop\/([A-Za-z0-9]{6,32})\/?$/)?.[1];
  if (shopCode) return renderStandalone(<AffiliateShopPage code={shopCode} />);
  if (/^\/my(\/|$)/.test(path)) return renderStandalone(<BuyerMyPage />);
  // 토큰 모양이 어긋나도(잘린 링크 · 오타) 프로필 주소로 넘기지 않는다. 넘기면 "/pay/xxx" 를
  // 사용자 이름으로 읽어 엉뚱한 404 가 뜬다. 각 화면이 서버 답을 보고 "링크를 열 수 없어요" 를 띄운다.
  const stageLinkToken = path.match(/^\/w\/([^/]{1,128})\/?$/)?.[1];
  if (stageLinkToken) return renderStandalone(<CollabStageLinkPage token={stageLinkToken} />);
  const payoutLinkToken = path.match(/^\/pay\/([^/]{1,128})\/?$/)?.[1];
  if (payoutLinkToken) return renderStandalone(<CollabPayoutLinkPage token={payoutLinkToken} />);
  return renderMain();
};

const renderMain = () =>
  salesLinkToken
    ? root.render(
      <React.StrictMode>
        <ErrorBoundary fallback={RootFallback}>
          <SalesLinkPage token={salesLinkToken} />
        </ErrorBoundary>
      </React.StrictMode>
    )
    : root.render(
    <React.StrictMode>
      <ErrorBoundary fallback={RootFallback}>
        <LanguageProvider>
          <App />
          {/* 인스타 · 카카오톡 앱 안에서 가입 · 로그인 화면을 열면 바깥 브라우저로 넘긴다. */}
          <InAppBrowserNotice />
        </LanguageProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );

// 카카오 간편로그인(카카오톡 앱 연동) 콜백은 앱을 그리기 전에 끝낸다. 인가 코드를
// 세션으로 바꾸고 주소를 원래 가려던 경로로 되돌린 다음 앱이 떠야, App.tsx 의 기존
// OAuth 처리(`?code=` → Supabase 코드 교환)가 카카오가 준 코드를 자기 것으로 착각해
// 실패하는 일이 없다. 콜백이 아닌 보통의 방문은 그대로 즉시 그린다.
if (isKakaoSdkCallback()) {
  completeKakaoSdkLogin()
    .catch((err) => {
      console.error('[main] 카카오 간편로그인 콜백 처리 실패', err);
    })
    .finally(renderApp);
} else {
  renderApp();
}
