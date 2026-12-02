import React, { useState, useEffect } from 'react';
import ErrorBoundary from './ErrorBoundary';
import { isNativeApp } from '../utils/appEnv';
import { apiService, setActiveBusinessAccount } from '../services/apiService';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
// 청크를 못 받은 화면이 "로딩 중" 에서 멈추지 않도록, 크리에이터 대시보드와 같은
// 래퍼(재시도 → 실패 시 오류 경계)를 쓴다.
import { lazyWithRetry, LazyRoute } from '../utils/lazyRoute';
import { rememberTab, resumedTab } from '../utils/resumeTab';

const BusinessEntCalendar = lazyWithRetry(() => import('./BusinessEntCalendar'));
// 인플루언서 랭킹 — 운영자 콘솔과 같은 순위 화면을 브랜드 모드(순위만)로 연다.
const InfluencerRanking = lazyWithRetry(() => import('./admin/AdminInfluencerDiscovery'));
// AI 인플루언서 리스트업 — 요청 글에 맞는 인플루언서를 순위 후보에서 AI 가 골라 준다.
const AiInfluencerListup = lazyWithRetry(() => import('./AiInfluencerListup'));
const MembershipPlan = lazyWithRetry(() => import('./MembershipPlan'));
const BrandTeamManagement = lazyWithRetry(() => import('./BrandTeamManagement'));
const CampaignCollabManagement = lazyWithRetry(() => import('./CampaignCollabManagement'));
const BusinessCampaignHistory = lazyWithRetry(() => import('./BusinessCampaignHistory'));
// 광고 현황 — 이력에서 고른 콘텐츠를 광고로 돌린 결과를 보는 화면. 목록·상태·지표는
// 메타 Marketing API 에서 읽는다.
const BusinessAdStatus = lazyWithRetry(() => import('./BusinessAdStatus'));
import { CAMPAIGN_MENUS_VISIBLE, canSeeAffiliateStore } from '../utils/featureFlags';
// 어필리에이트 스토어(ZVZO 방식) — 입점 신청 → 운영자 승인 → 상품 등록. 공개 여부는 utils/featureFlags.ts 에서 정한다.
const BrandAffiliateStore = lazyWithRetry(() => import('./affiliateStore/BrandAffiliateStore'));

interface BusinessEnterpriseDashboardProps {
  businessUsername: string;
  companyName: string;
  onLogout: () => void;
}

// 링크 관리 · DM 자동화 · 인사이트 · 비즈니스 제안 현황 · 오픈 일정은 브랜드 메뉴에서 뺐다(2026-12).
// 예전에 저장된 탭 · 알림 링크로 들어오면 대시보드로 간다.
type BizSubView = 'dashboard' | 'ranking' | 'ai-listup' | 'calendar' | 'membership' | 'campaign-collab' | 'campaign-history' | 'ad-status' | 'affiliate-store' | 'team';
const BIZ_SUBVIEWS: BizSubView[] = ['dashboard', 'ranking', 'ai-listup', 'calendar', 'membership', 'campaign-collab', 'campaign-history', 'ad-status', 'affiliate-store', 'team'];

const BusinessEnterpriseDashboard: React.FC<BusinessEnterpriseDashboardProps> = ({ businessUsername, companyName, onLogout }) => {
  // 새로고침 · 앱이 페이지를 새로 띄운 경우에는 보던 탭으로 돌아간다(utils/resumeTab).
  const [currentSubView, setCurrentSubView] = useState<BizSubView>(
    () => resumedTab('business', 'picksBizSubView', BIZ_SUBVIEWS) ?? 'dashboard',
  );
  const currentSubViewRef = React.useRef(currentSubView);
  currentSubViewRef.current = currentSubView;
  useEffect(() => {
    rememberTab('business', 'picksBizSubView', currentSubView);
  }, [currentSubView]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  /** 현황 화면에서 "캠페인 진행사항 열기"로 지목한 캠페인. 캠페인 협업 화면이 이것을 펼친다. */
  const [collabCampaignId, setCollabCampaignId] = useState<string | null>(null);
  /**
   * 캠페인 진행사항의 안 읽은 수. 인플루언서가 기획안 · 초안 영상을 올리면 캠페인 메뉴에
   * 빨간 표시가 붙는다. 캠페인 화면에 있는 동안은 묻지 않는다 — 그 화면이 협업을 열 때마다
   * 읽음을 남긴다.
   */
  const [collabUnread, setCollabUnread] = useState(0);

  const cleanUsername = (businessUsername || '').replace(/^biz\//, '').toLowerCase();
  useVisiblePolling(async signal => {
    const { unreadTotal } = await apiService.getCollabUnread('brand', { signal });
    if (!signal.aborted) setCollabUnread(unreadTotal);
  }, 120000, !!cleanUsername && currentSubView !== 'campaign-collab', cleanUsername, 4000);
  const showAffiliateStore = canSeeAffiliateStore(cleanUsername);
  /** 캠페인 이력에서 볼 이력. 캠페인과 어필리에이트가 둘 다 열려 있으면 탭으로 고른다. */
  const [historySource, setHistorySource] = useState<'campaign' | 'affiliate'>(CAMPAIGN_MENUS_VISIBLE ? 'campaign' : 'affiliate');
  // 볼 수 없는 계정이면 예전에 저장된 탭으로도 들어가지 못하게 한다.
  useEffect(() => {
    if (currentSubView === 'affiliate-store' && !showAffiliateStore) setCurrentSubView('dashboard');
    // 캠페인 방식을 숨긴 동안에는 예전에 저장된 탭 · 알림 링크로도 그 화면에 머물지 않는다.
    if (!CAMPAIGN_MENUS_VISIBLE && (currentSubView === 'campaign-collab' || currentSubView === 'team')) {
      setCurrentSubView(showAffiliateStore ? 'affiliate-store' : 'dashboard');
    }
  }, [currentSubView, showAffiliateStore]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const campaignId = params.get('campaign');
    const tabs: Record<string, BizSubView> = {
      dashboard: 'dashboard',
      ranking: 'ranking',
      listup: 'ai-listup',
      calendar: 'calendar',
      membership: 'membership',
      team: 'team',
      campaigns: 'campaign-collab',
      history: 'campaign-history',
      ads: 'ad-status',
      affiliate: 'affiliate-store',
    };
    if (tab && tabs[tab]) setCurrentSubView(tabs[tab]);
    if (tab === 'campaigns' && campaignId) setCollabCampaignId(campaignId);
  }, []);

  function rememberCalendarProposals(proposals: any[]) {
    try {
      const key = `picks_biz_calendar_${cleanUsername}`;
      const raw = localStorage.getItem(key);
      const existing = raw ? JSON.parse(raw) : {};
      const accepted = proposals.filter((p: any) => p.status === 'accepted' || p.status === 'completed');
      localStorage.setItem(key, JSON.stringify({
        proposals: accepted,
        collabs: Array.isArray(existing?.collabs) ? existing.collabs : [],
        savedAt: Date.now(),
      }));
    } catch {}
  }

  /**
   * 이 화면에 있는 동안의 요청은 비즈니스 계정 토큰으로 보낸다.
   *
   * 같은 브라우저에 크리에이터 세션이 남아 있으면 인증 헤더가 그쪽 토큰을 집어
   * 서버에서 "다른 계정의 정보에는 접근할 수 없습니다"로 막혔다(캠페인 등록 실패).
   * 대시보드를 벗어나면 다시 비운다 — 크리에이터 화면은 크리에이터 토큰을 써야 한다.
   *
   * 렌더 중에도 한 번 맞춘다: 자식 화면의 첫 요청이 아래 effect 보다 먼저 나갈 수 있다.
   */
  setActiveBusinessAccount(cleanUsername);
  useEffect(() => {
    setActiveBusinessAccount(cleanUsername);
    return () => setActiveBusinessAccount('');
  }, [cleanUsername]);

  useEffect(() => {
    if (!cleanUsername) return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => {
      timers.push(window.setTimeout(() => {
        const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
        if (document.visibilityState === 'hidden' || currentSubViewRef.current !== 'dashboard' ||
          connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '')) return;
        fn();
      }, ms));
    };

    later(600, () => {
      // 캠페인은 브랜드가 가장 많이 여는 메뉴다. 켜 둔 사이 새 배포가 올라가도 열리도록 먼저 받아 둔다.
      if (CAMPAIGN_MENUS_VISIBLE) import('./CampaignCollabManagement').catch(() => {});
      import('./admin/AdminInfluencerDiscovery').catch(() => {});
      import('./AiInfluencerListup').catch(() => {});
      import('./BusinessEntCalendar').catch(() => {});
    });
    later(1700, () => {
      // 어필리에이트 메뉴를 보이는 계정만 그 화면 코드를 먼저 받아 둔다.
      if (showAffiliateStore) import('./affiliateStore/BrandAffiliateStore').catch(() => {});
      import('./BusinessCampaignHistory').catch(() => {});
      import('./BusinessAdStatus').catch(() => {});
    });
    later(2500, () => {
      apiService.getBusinessProposals(cleanUsername)
        .then((data) => {
          if (!data.error && Array.isArray(data?.proposals)) {
            rememberCalendarProposals(data.proposals);
            try {
              localStorage.setItem(`picks_biz_inbox_${cleanUsername.toLowerCase()}`, JSON.stringify(data.proposals));
            } catch {}
          }
        })
        .catch(() => undefined);
      apiService.getSettlements(cleanUsername, 'business').catch(() => undefined);
    });
    later(3300, () => {
      import('./MembershipPlan').catch(() => {});
      apiService.getSellerVerification(cleanUsername).catch(() => undefined);
    });

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [cleanUsername]);

  /**
   * 홈: 링크 · 트렌드 숫자는 없앴다(2026-12, 브랜드 서비스가 인플루언서 찾기 · 캠페인 · 성과로 바뀜).
   * 홈에서 바로 AI 리스트업을 시작하고, 최근 리스트업 · 이번 주 랭킹 상위를 보여 준다.
   */
  const [homeBrief, setHomeBrief] = useState('');
  const [listupSeed, setListupSeed] = useState<{ brief: string; nonce: number } | null>(null);
  const [recentListups, setRecentListups] = useState<any[]>([]);
  const [rankingTop, setRankingTop] = useState<any[]>([]);
  useVisiblePolling(async (signal) => {
    const [listups, top] = await Promise.all([
      apiService.getAiListup().catch(() => ({})),
      apiService.getInfluencerDiscoveryTop('beauty', 'micro').catch(() => ({})),
    ]);
    if (signal.aborted) return;
    setRecentListups(Array.isArray((listups as any)?.listups) ? (listups as any).listups.slice(0, 5) : []);
    setRankingTop(Array.isArray((top as any)?.profiles) ? (top as any).profiles.slice(0, 5) : []);
  }, 300000, currentSubView === 'dashboard', cleanUsername);
  const startListup = (brief: string) => {
    setListupSeed({ brief, nonce: Date.now() });
    setCurrentSubView('ai-listup');
  };

  /**
   * 메타 광고 계정 연동 콜백 복귀 — 광고 현황으로 되돌린다.
   *
   * 하위 화면은 URL 이 아니라 상태로만 관리되므로, 연동을 마치고 페이지가 새로 뜨면
   * 기본 대시보드에 떨어진다. 그러면 방금 연동을 마친 사람이 결과를 보려고 메뉴에서
   * 광고 현황을 다시 찾아 들어가야 한다. 파라미터를 읽어 배너를 띄우고 URL 을 정리하는
   * 일은 광고 현황(BusinessAdStatus)이 한다 — 여기서는 화면만 열어 준다.
   */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('meta_ads_connected') || params.get('meta_ads_error')) {
      setCurrentSubView('ad-status');
    }
  }, []);

  useEffect(() => {
    const handleNavigateMembership = () => setCurrentSubView('membership');
    /**
     * 현황 화면 → 캠페인 진행사항. 진행사항 보드는 캠페인 협업 화면 안에만 있고,
     * 현황 화면이 보드를 한 벌 더 품으면 같은 협업의 상태가 두 곳에서 갈린다.
     */
    const handleNavigateCampaignCollab = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.campaignId) setCollabCampaignId(String(detail.campaignId));
      setCurrentSubView('campaign-collab');
    };
    window.addEventListener('navigate-membership', handleNavigateMembership);
    window.addEventListener('navigate-campaign-collab', handleNavigateCampaignCollab);
    return () => {
      window.removeEventListener('navigate-membership', handleNavigateMembership);
      window.removeEventListener('navigate-campaign-collab', handleNavigateCampaignCollab);
    };
  }, []);

  const NavItem: React.FC<{ icon: string; label: string; active?: boolean; onClick?: () => void; badge?: number }> = ({ icon, label, active, onClick, badge }) => (
    <button
      onClick={onClick}
      className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl font-black text-sm transition-all text-left relative group ${
        active
          ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-900/40'
          : 'text-slate-400 hover:bg-white/5 hover:text-white'
      }`}
    >
      {active && (
        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-white rounded-r-full"></div>
      )}
      <span className="text-base">{icon}</span>
      <span className="flex-1">{label}</span>
      {badge != null && badge > 0 && (
        <span className="bg-red-500 text-white text-[12px] font-bold min-w-[18px] h-[18px] flex items-center justify-center px-1 rounded-full">{badge > 99 ? '99+' : badge}</span>
      )}
    </button>
  );

  const MobileNavItem = ({ icon, label, active, onClick, badge }: { icon: string; label: string; active: boolean; onClick: () => void; badge?: number }) => (
    <button
      onClick={onClick}
      className={`flex flex-col items-center justify-center p-1 rounded-xl transition-all min-w-[46px] flex-shrink-0 relative ${
        active ? 'text-blue-400' : 'text-slate-500'
      }`}
    >
      <span className="text-base mb-0.5 relative">
        {icon}
        {badge != null && badge > 0 && (
          <span className="absolute -top-1.5 -right-2.5 bg-red-500 text-white text-[10px] font-bold min-w-[14px] h-[14px] flex items-center justify-center px-0.5 rounded-full">{badge > 99 ? '99+' : badge}</span>
        )}
      </span>
      <span className="text-[10px] font-black tracking-tighter whitespace-nowrap">{label}</span>
    </button>
  );

  let subComponent: React.ReactNode = null;
  switch (currentSubView) {
    case 'ranking':
      subComponent = (
        <main className="w-full p-4 md:p-10">
          <LazyRoute><InfluencerRanking token="" mode="brand" /></LazyRoute>
        </main>
      );
      break;
    case 'ai-listup':
      subComponent = (
        <main className="w-full p-4 md:p-10">
          <LazyRoute><AiInfluencerListup key={listupSeed?.nonce || 0} initialBrief={listupSeed?.brief} /></LazyRoute>
        </main>
      );
      break;
    case 'membership':
      subComponent = <LazyRoute><MembershipPlan userName={businessUsername} accountType="brand" onOpenTeam={CAMPAIGN_MENUS_VISIBLE ? () => setCurrentSubView('team') : undefined} /></LazyRoute>;
      break;
    case 'team':
      subComponent = <LazyRoute><BrandTeamManagement onOpenMembership={() => setCurrentSubView('membership')} /></LazyRoute>;
      break;
    case 'calendar':
      subComponent = <LazyRoute><BusinessEntCalendar businessUsername={businessUsername} /></LazyRoute>;
      break;
    case 'campaign-collab':
      subComponent = (
        <LazyRoute>
          <CampaignCollabManagement
            businessUsername={businessUsername}
            companyName={companyName}
            initialCampaignId={collabCampaignId || undefined}
          />
        </LazyRoute>
      );
      break;
    case 'campaign-history':
      subComponent = (
        <LazyRoute>
          {CAMPAIGN_MENUS_VISIBLE && showAffiliateStore && (
            <div className="inline-flex p-1 bg-slate-100 rounded-xl mb-4">
              {([['campaign', '캠페인'], ['affiliate', '어필리에이트']] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHistorySource(key)}
                  className={`px-4 py-2 rounded-lg text-sm font-black transition-all ${historySource === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <BusinessCampaignHistory
            key={historySource}
            businessUsername={businessUsername}
            companyName={companyName}
            source={CAMPAIGN_MENUS_VISIBLE && (historySource === 'campaign' || !showAffiliateStore) ? 'campaign' : 'affiliate'}
            onViewAdStatus={() => setCurrentSubView('ad-status')}
          />
        </LazyRoute>
      );
      break;
    case 'ad-status':
      subComponent = (
        <LazyRoute>
          <BusinessAdStatus businessUsername={businessUsername} companyName={companyName} />
        </LazyRoute>
      );
      break;
    case 'affiliate-store':
      subComponent = !showAffiliateStore ? null : (
        <LazyRoute>
          <BrandAffiliateStore businessUsername={businessUsername} />
        </LazyRoute>
      );
      break;
    default:
      subComponent = null;
  }

  const STATUS: Record<string, string> = { queued: '시작 중', reading: '게시물 읽는 중', searching: '고르는 중', collecting: '새로 찾는 중', finalizing: '정리 중', done: '완료', failed: '실패' };
  const fmt = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}만` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}천` : String(n || 0));

  // 브랜드 홈 — 인플루언서 찾기(AI 리스트업 · 랭킹) → 캠페인 → 성과(캠페인 이력 · 메타 광고).
  const DashboardHome = () => (
    <main className="p-4 md:p-10 w-full max-w-6xl animate-in fade-in duration-500">
      <header className="flex items-center justify-between mb-6 md:mb-8">
        <div>
          <h2 className="text-lg md:text-3xl font-black text-slate-900">
            반가워요, <span className="text-blue-600">{companyName}</span>님
          </h2>
          <p className="mt-1 text-xs md:text-sm font-medium text-slate-500">우리 브랜드에 맞는 인플루언서를 찾고, 캠페인과 성과까지 한곳에서 관리하세요.</p>
        </div>
        <button onClick={() => setIsMobileMenuOpen(true)} className="p-1.5 text-slate-900 md:hidden" aria-label="메뉴">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 6h16M4 12h16m-7 6h7"></path></svg>
        </button>
      </header>

      {/* AI 리스트업 바로 시작 */}
      <section className="rounded-2xl md:rounded-3xl bg-gradient-to-br from-violet-600 to-indigo-700 p-5 md:p-8 text-white shadow-xl mb-6 md:mb-8">
        <p className="text-xs md:text-sm font-bold opacity-80">✨ AI 인플루언서 리스트업</p>
        <h3 className="mt-1 text-base md:text-2xl font-black">어떤 인플루언서를 찾으세요?</h3>
        <form
          onSubmit={(e) => { e.preventDefault(); startListup(homeBrief.trim()); }}
          className="mt-4 flex flex-col gap-2 md:flex-row"
        >
          <input
            value={homeBrief}
            onChange={(e) => setHomeBrief(e.target.value)}
            placeholder="예: 약사 인플루언서 10명 찾아줘"
            className="flex-1 rounded-xl bg-white/95 px-4 py-3 text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400"
          />
          <button type="submit" className="rounded-xl bg-white px-5 py-3 text-sm font-black text-violet-700 hover:bg-violet-50">찾기</button>
        </form>
        <p className="mt-2 text-[11px] md:text-xs opacity-75">참고 게시물 링크로 비슷한 콘텐츠를 올리는 인플루언서도 찾을 수 있어요.</p>
      </section>

      {/* 바로가기 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-6 md:mb-8">
        {[
          { icon: '🏆', title: '인플루언서 랭킹', desc: '분야 · 규모별 반응 좋은 순위', view: 'ranking' as BizSubView, show: true, badge: 0 },
          { icon: '📢', title: '캠페인', desc: '등록 · 진행 · 정산', view: 'campaign-collab' as BizSubView, show: CAMPAIGN_MENUS_VISIBLE, badge: collabUnread },
          { icon: '🏬', title: '어필리에이트', desc: '상품 등록 · 판매 현황', view: 'affiliate-store' as BizSubView, show: showAffiliateStore, badge: 0 },
          { icon: '📊', title: '캠페인 이력', desc: '콘텐츠 성과 · 광고 소재 고르기', view: 'campaign-history' as BizSubView, show: true, badge: 0 },
          { icon: '📣', title: 'Meta 광고현황', desc: '광고로 돌린 콘텐츠 성과', view: 'ad-status' as BizSubView, show: true, badge: 0 },
        ].filter((c) => c.show).map((c) => (
          <button
            key={c.view}
            type="button"
            onClick={() => setCurrentSubView(c.view)}
            className="relative text-left bg-white rounded-2xl border border-slate-100 p-4 md:p-5 shadow-sm hover:border-blue-500 hover:-translate-y-0.5 transition-all"
          >
            {c.badge > 0 && <span className="absolute right-3 top-3 bg-red-500 text-white text-[11px] font-black min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full">{c.badge > 99 ? '99+' : c.badge}</span>}
            <span className="text-xl md:text-2xl">{c.icon}</span>
            <p className="mt-2 text-sm md:text-base font-black text-slate-900">{c.title}</p>
            <p className="mt-0.5 text-[11px] md:text-xs font-medium text-slate-500">{c.desc}</p>
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        {/* 최근 리스트업 */}
        <section className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 md:p-6">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm md:text-lg font-black text-slate-900">최근 리스트업</h4>
            <button type="button" onClick={() => setCurrentSubView('ai-listup')} className="text-xs font-bold text-blue-600">전체 보기</button>
          </div>
          {recentListups.length === 0 ? (
            <p className="py-8 text-center text-xs md:text-sm text-slate-400">아직 요청한 리스트업이 없어요.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentListups.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => { try { localStorage.setItem('picks_ai_listup_last', String(l.id)); } catch { /* 무시 */ } setListupSeed(null); setCurrentSubView('ai-listup'); }} className="flex w-full items-center gap-3 py-2.5 text-left">
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{l.brief || l.postUrl}</span>
                    <span className="shrink-0 text-xs text-slate-400">{l.found}/{l.want}명</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${l.status === 'done' ? 'bg-emerald-50 text-emerald-700' : l.status === 'failed' ? 'bg-red-50 text-red-700' : 'bg-violet-50 text-violet-700'}`}>{STATUS[l.status] || l.status}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 이번 주 랭킹 */}
        <section className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 md:p-6">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm md:text-lg font-black text-slate-900">이번 주 랭킹 <span className="text-xs font-bold text-slate-400">뷰티 · 마이크로</span></h4>
            <button type="button" onClick={() => setCurrentSubView('ranking')} className="text-xs font-bold text-blue-600">전체 보기</button>
          </div>
          {rankingTop.length === 0 ? (
            <p className="py-8 text-center text-xs md:text-sm text-slate-400">랭킹을 불러오는 중이에요.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {rankingTop.map((p) => {
                const handle = String(p.username).replace(/^tt:/, '');
                return (
                  <li key={p.username} className="flex items-center gap-3 py-2.5">
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${p.rank === 1 ? 'bg-amber-400 text-white' : p.rank === 2 ? 'bg-slate-400 text-white' : p.rank === 3 ? 'bg-orange-400 text-white' : 'bg-slate-100 text-slate-600'}`}>{p.rank}</span>
                    <img src={`/api/discovery-avatar?u=${encodeURIComponent(p.username)}`} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-full bg-slate-100 object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                    <a href={`https://www.instagram.com/${handle}/`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm font-bold text-slate-800 hover:text-blue-600">{p.fullName || handle}</a>
                    <span className="shrink-0 text-xs text-slate-400">팔로워 {fmt(p.followers)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );

  return (
    <div className={`flex flex-col md:flex-row min-h-screen bg-[#f8fafc] text-slate-800 md:pb-0 pb-20`}>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 bg-[#0b1221] text-white fixed h-full flex-col p-6 z-50">
        <div
          className="text-xl font-black text-blue-500 tracking-tighter mb-8 cursor-pointer hover:scale-105 transition-transform"
          onClick={() => setCurrentSubView('dashboard')}
        >
          PICKSFOLIO
        </div>

        <nav className="flex-1 space-y-1">
          <NavItem icon="🏠" label="대시보드" active={currentSubView === 'dashboard'} onClick={() => setCurrentSubView('dashboard')} />
          <NavItem icon="🏆" label="인플루언서 랭킹" active={currentSubView === 'ranking'} onClick={() => setCurrentSubView('ranking')} />
          <NavItem icon="✨" label="AI 인플루언서 리스트업" active={currentSubView === 'ai-listup'} onClick={() => setCurrentSubView('ai-listup')} />
          <div className="my-3 border-t border-white/10" />
          {CAMPAIGN_MENUS_VISIBLE && <NavItem icon="📢" label="캠페인" active={currentSubView === 'campaign-collab'} onClick={() => setCurrentSubView('campaign-collab')} badge={collabUnread} />}
          {showAffiliateStore && (
            <NavItem icon="🏬" label="어필리에이트" active={currentSubView === 'affiliate-store'} onClick={() => setCurrentSubView('affiliate-store')} />
          )}
          <NavItem icon="📊" label="캠페인 이력" active={currentSubView === 'campaign-history'} onClick={() => setCurrentSubView('campaign-history')} />
          {/* 광고 현황은 이력에서 고른 콘텐츠의 다음 단계라, 이력 바로 아래에 둔다. */}
          <NavItem icon="📣" label="Meta 광고현황" active={currentSubView === 'ad-status'} onClick={() => setCurrentSubView('ad-status')} />
        </nav>

        <div className="mt-auto pt-6 border-t border-white/5 space-y-2">
          {CAMPAIGN_MENUS_VISIBLE && <NavItem icon="👥" label="팀원 관리" active={currentSubView === 'team'} onClick={() => setCurrentSubView('team')} />}
          {!isNativeApp() && (
            <NavItem icon="💎" label="멤버십 플랜" active={currentSubView === 'membership'} onClick={() => setCurrentSubView('membership')} />
          )}
          <button
            type="button" onClick={onLogout}
            className="w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-slate-400 font-bold hover:bg-white/5 hover:text-white transition-all text-sm cursor-pointer"
          >
            <span>👤</span>
            <span>로그아웃</span>
          </button>
        </div>
      </aside>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 w-full bg-[#0b1221] text-white z-[100] border-t border-white/10 fixed-bottom-nav">
        <div className="flex overflow-x-auto scrollbar-hide px-1 py-2 gap-0.5" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch' }}>
          <MobileNavItem icon="🏠" label="홈" active={currentSubView === 'dashboard'} onClick={() => setCurrentSubView('dashboard')} />
          <MobileNavItem icon="🏆" label="랭킹" active={currentSubView === 'ranking'} onClick={() => setCurrentSubView('ranking')} />
          <MobileNavItem icon="✨" label="AI 리스트업" active={currentSubView === 'ai-listup'} onClick={() => setCurrentSubView('ai-listup')} />
          {CAMPAIGN_MENUS_VISIBLE && <MobileNavItem icon="📢" label="캠페인" active={currentSubView === 'campaign-collab'} onClick={() => setCurrentSubView('campaign-collab')} badge={collabUnread} />}
          {showAffiliateStore && (
            <MobileNavItem icon="🏬" label="어필리에이트" active={currentSubView === 'affiliate-store'} onClick={() => setCurrentSubView('affiliate-store')} />
          )}
          <MobileNavItem icon="📊" label="캠페인이력" active={currentSubView === 'campaign-history'} onClick={() => setCurrentSubView('campaign-history')} />
          <MobileNavItem icon="📣" label="Meta 광고현황" active={currentSubView === 'ad-status'} onClick={() => setCurrentSubView('ad-status')} />
          {CAMPAIGN_MENUS_VISIBLE && <MobileNavItem icon="👥" label="팀원" active={currentSubView === 'team'} onClick={() => setCurrentSubView('team')} />}
          {!isNativeApp() && (
            <MobileNavItem icon="💎" label="멤버십" active={currentSubView === 'membership'} onClick={() => setCurrentSubView('membership')} />
          )}
        </div>
      </nav>

      {/* Mobile Sidebar Drawer */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[200] animate-in fade-in duration-300">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setIsMobileMenuOpen(false)} />
          <aside className="absolute left-0 top-0 w-72 max-w-[85vw] h-full bg-[#0b1221] text-white p-6 flex flex-col animate-in slide-in-from-left duration-300 overflow-y-auto overscroll-contain">
            <div className="text-2xl font-black text-blue-500 tracking-tighter mb-8" onClick={() => { setCurrentSubView('dashboard'); setIsMobileMenuOpen(false); }}>
              PICKSFOLIO
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto">
              <NavItem icon="🏠" label="대시보드" active={currentSubView === 'dashboard'} onClick={() => { setCurrentSubView('dashboard'); setIsMobileMenuOpen(false); }} />
              <NavItem icon="🏆" label="인플루언서 랭킹" active={currentSubView === 'ranking'} onClick={() => { setCurrentSubView('ranking'); setIsMobileMenuOpen(false); }} />
              <NavItem icon="✨" label="AI 인플루언서 리스트업" active={currentSubView === 'ai-listup'} onClick={() => { setCurrentSubView('ai-listup'); setIsMobileMenuOpen(false); }} />
              <div className="my-2 border-t border-white/10" />
              {CAMPAIGN_MENUS_VISIBLE && <NavItem icon="📢" label="캠페인" active={currentSubView === 'campaign-collab'} onClick={() => { setCurrentSubView('campaign-collab'); setIsMobileMenuOpen(false); }} badge={collabUnread} />}
              {showAffiliateStore && (
                <NavItem icon="🏬" label="어필리에이트" active={currentSubView === 'affiliate-store'} onClick={() => { setCurrentSubView('affiliate-store'); setIsMobileMenuOpen(false); }} />
              )}
              <NavItem icon="📊" label="캠페인 이력" active={currentSubView === 'campaign-history'} onClick={() => { setCurrentSubView('campaign-history'); setIsMobileMenuOpen(false); }} />
              <NavItem icon="📣" label="Meta 광고현황" active={currentSubView === 'ad-status'} onClick={() => { setCurrentSubView('ad-status'); setIsMobileMenuOpen(false); }} />
            </nav>
            <div className="mt-auto pt-6 border-t border-white/5 space-y-2">
              {CAMPAIGN_MENUS_VISIBLE && <NavItem icon="👥" label="팀원 관리" active={currentSubView === 'team'} onClick={() => { setCurrentSubView('team'); setIsMobileMenuOpen(false); }} />}
              {!isNativeApp() && (
                <NavItem icon="💎" label="멤버십 플랜" active={currentSubView === 'membership'} onClick={() => { setCurrentSubView('membership'); setIsMobileMenuOpen(false); }} />
              )}
              <button type="button" onClick={onLogout} className="w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-slate-400 font-bold hover:bg-white/5 hover:text-white transition-all text-sm">
                <span>👤</span><span>로그아웃</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className={`flex-1 md:ml-60 w-full min-h-screen`}>
        {subComponent ? (
          /* key 를 메뉴로 둔다. 경계는 한 번 오류를 잡으면 그 상태로 굳으므로, key 가
             없으면 한 메뉴에서 난 오류가 다른 메뉴로 옮겨 가도 계속 오류 화면으로
             보인다. 메뉴가 바뀌면 경계도 새로 만들어져 정상 화면부터 다시 그린다. */
          <ErrorBoundary key={currentSubView}>
            {subComponent}
          </ErrorBoundary>
        ) : (
          /* 함수를 그대로 부른다. DashboardHome 은 이 컴포넌트 안에서 매번 새로
             만들어지므로 <DashboardHome /> 로 두면 기간을 고칠 때마다 홈이 통째로
             다시 마운트되어 날짜 입력칸이 포커스를 잃는다. */
          DashboardHome()
        )}
      </div>
    </div>
  );
};

export default BusinessEnterpriseDashboard;
