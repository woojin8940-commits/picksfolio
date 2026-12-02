import React, { useState, useEffect } from 'react';
import { ArrowUp, BarChart3, ChevronRight, Gem, LayoutGrid, Link2, LogOut, Megaphone, Menu, Plus, Sparkles, Store, TrendingUp, Trophy, Users, type LucideIcon } from 'lucide-react';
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
  const [homeLink, setHomeLink] = useState('');
  const [homeLinkOpen, setHomeLinkOpen] = useState(false);
  const [listupSeed, setListupSeed] = useState<{ brief: string; postUrl: string; nonce: number } | null>(null);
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
  const startListup = (brief: string, postUrl = '') => {
    setListupSeed({ brief, postUrl, nonce: Date.now() });
    setHomeBrief('');
    setHomeLink('');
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

  /** 메뉴 한 줄. 선 아이콘 · 보통 굵기로 공식 서비스처럼 담백하게. */
  const NavItem: React.FC<{ icon: LucideIcon; label: string; active?: boolean; onClick?: () => void; badge?: number }> = ({ icon: Icon, label, active, onClick, badge }) => (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[14px] transition-colors text-left ${
        active ? 'bg-blue-50 text-blue-600 font-semibold' : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.8} />
      <span className="flex-1 truncate">{label}</span>
      {badge != null && badge > 0 && (
        <span className="bg-blue-600 text-white text-[11px] font-semibold min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full">{badge > 99 ? '99+' : badge}</span>
      )}
    </button>
  );

  const MobileNavItem = ({ icon: Icon, label, active, onClick, badge }: { icon: LucideIcon; label: string; active: boolean; onClick: () => void; badge?: number }) => (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center justify-center gap-0.5 px-1 py-1 min-w-[56px] flex-shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`}
    >
      <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
      {badge != null && badge > 0 && (
        <span className="absolute top-0 right-2 bg-blue-600 text-white text-[10px] font-semibold min-w-[15px] h-[15px] flex items-center justify-center px-0.5 rounded-full">{badge > 99 ? '99+' : badge}</span>
      )}
      <span className={`text-[10px] whitespace-nowrap ${active ? 'font-semibold' : 'font-medium'}`}>{label}</span>
    </button>
  );

  /** 메뉴 구성(사이드바 · 모바일 공용). */
  type MenuItem = { key: BizSubView; icon: LucideIcon; label: string; short: string; badge?: number; show?: boolean };
  const menuGroups: { title?: string; items: MenuItem[] }[] = [
    { items: [{ key: 'dashboard', icon: LayoutGrid, label: '대시보드', short: '홈' }] },
    {
      title: '탐색',
      items: [
        { key: 'ranking', icon: Trophy, label: '인플루언서 랭킹', short: '랭킹' },
        { key: 'ai-listup', icon: Sparkles, label: 'AI 인플루언서 리스트업', short: 'AI 리스트업' },
      ],
    },
    {
      title: '캠페인',
      items: [
        { key: 'campaign-collab', icon: Megaphone, label: '캠페인', short: '캠페인', badge: collabUnread, show: CAMPAIGN_MENUS_VISIBLE },
        { key: 'affiliate-store', icon: Store, label: '어필리에이트', short: '어필리에이트', show: showAffiliateStore },
        { key: 'campaign-history', icon: BarChart3, label: '캠페인 이력', short: '이력' },
        { key: 'ad-status', icon: TrendingUp, label: 'Meta 광고현황', short: '광고현황' },
      ],
    },
  ];
  const footerMenu: MenuItem[] = [
    { key: 'team', icon: Users, label: '팀원 관리', short: '팀원', show: CAMPAIGN_MENUS_VISIBLE },
    { key: 'membership', icon: Gem, label: '멤버십 플랜', short: '멤버십', show: !isNativeApp() },
  ];
  const visible = (m: MenuItem) => m.show !== false;
  const go = (key: BizSubView) => { setCurrentSubView(key); setIsMobileMenuOpen(false); };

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
          <LazyRoute><AiInfluencerListup key={listupSeed?.nonce || 0} initialBrief={listupSeed?.brief} initialPostUrl={listupSeed?.postUrl} autoStart={Boolean(listupSeed)} /></LazyRoute>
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
  const submitHome = () => {
    const brief = homeBrief.trim();
    const link = homeLink.trim();
    if (!brief && !link) return;
    startListup(brief, link);
  };

  // 브랜드 홈 — 가운데 질문 하나로 AI 리스트업을 시작하고, 아래에 바로가기 · 최근 리스트업 · 이번 주 랭킹.
  const DashboardHome = () => (
    <main className="w-full animate-in fade-in duration-300">
      <div className="h-14 md:h-16 flex items-center justify-between border-b border-slate-200 bg-white px-4 md:px-10">
        <h1 className="text-[15px] md:text-base font-semibold text-slate-900">대시보드</h1>
        <button onClick={() => setIsMobileMenuOpen(true)} className="p-1.5 text-slate-700 md:hidden" aria-label="메뉴">
          <Menu className="h-5 w-5" />
        </button>
      </div>

      {/* 가운데 질문 */}
      <section className="relative overflow-hidden px-4 pt-14 pb-12 md:pt-24 md:pb-16">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-10 h-[320px] w-[720px] max-w-[120vw] -translate-x-1/2 rounded-full opacity-70 blur-[80px]" style={{ background: 'radial-gradient(closest-side, rgba(99,102,241,0.22), rgba(59,130,246,0.12), transparent)' }} />
        <div className="relative mx-auto max-w-3xl text-center">
          <p className="text-xl md:text-[28px] font-semibold leading-snug text-slate-900">
            {companyName}님,<br />어떤 인플루언서를 찾고 계세요?
          </p>
          <div className="mt-7 md:mt-9 rounded-2xl border border-blue-300 bg-white text-left shadow-[0_8px_30px_-12px_rgba(37,99,235,0.25)] focus-within:border-blue-500">
            <textarea
              value={homeBrief}
              onChange={(e) => setHomeBrief(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submitHome(); }
              }}
              rows={3}
              placeholder="찾고 싶은 인플루언서를 문장으로 적어 주세요. 예: 약사 인플루언서 10명 찾아줘"
              className="block w-full resize-none rounded-t-2xl bg-transparent px-4 pt-4 text-[15px] text-slate-900 outline-none placeholder:text-slate-400"
            />
            {homeLinkOpen && (
              <div className="mx-3 mb-1 flex items-center gap-2 rounded-lg bg-slate-50 px-3">
                <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  value={homeLink}
                  onChange={(e) => setHomeLink(e.target.value)}
                  placeholder="참고 게시물 링크 (인스타그램 게시물 · 릴스, 틱톡 영상)"
                  className="w-full bg-transparent py-2 text-sm outline-none"
                />
              </div>
            )}
            <div className="flex items-center justify-between px-3 pb-3 pt-1">
              <button
                type="button"
                onClick={() => setHomeLinkOpen((v) => !v)}
                className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${homeLinkOpen ? 'border-blue-200 bg-blue-50 text-blue-600' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}
                title="참고 게시물 링크 넣기"
              >
                <Plus className="h-4 w-4" /> 참고 게시물
              </button>
              <button
                type="button"
                onClick={submitHome}
                disabled={!homeBrief.trim() && !homeLink.trim()}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white transition disabled:bg-slate-200 disabled:text-slate-400"
                aria-label="찾기"
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
              </button>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {['약사 인플루언서 10명 찾아줘', '30대 직장인 출근룩 크리에이터', '육아맘 살림 인플루언서 20명'].map((x) => (
              <button key={x} type="button" onClick={() => setHomeBrief(x)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-slate-300">
                {x}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 pb-16 md:px-10">
        {/* 바로가기 */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {menuGroups.flatMap((g) => g.items).filter((m) => m.key !== 'dashboard' && m.key !== 'ai-listup' && visible(m)).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setCurrentSubView(m.key)}
              className="group relative flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-300 hover:shadow-sm"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-600 group-hover:bg-blue-50 group-hover:text-blue-600">
                <m.icon className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-slate-900">{m.label}</span>
                <span className="block truncate text-xs text-slate-500">
                  {{ ranking: '분야 · 규모별 순위', 'campaign-collab': '등록 · 진행 · 정산', 'affiliate-store': '상품 · 판매 현황', 'campaign-history': '콘텐츠 성과', 'ad-status': '광고 성과' }[m.key as string] || ''}
                </span>
              </span>
              {m.badge ? <span className="absolute right-3 top-3 bg-blue-600 text-white text-[11px] font-semibold min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full">{m.badge > 99 ? '99+' : m.badge}</span> : null}
            </button>
          ))}
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {/* 최근 리스트업 */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base md:text-lg font-semibold text-slate-900">최근 리스트업</h2>
              <button type="button" onClick={() => setCurrentSubView('ai-listup')} className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-slate-900">
                전체 보기 <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white">
              {recentListups.length === 0 ? (
                <p className="px-4 py-12 text-center text-sm text-slate-400">아직 요청한 리스트업이 없어요.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {recentListups.map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => { try { localStorage.setItem('picks_ai_listup_last', String(l.id)); } catch { /* 무시 */ } setListupSeed(null); setCurrentSubView('ai-listup'); }}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                      >
                        <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{l.brief || l.postUrl}</span>
                        <span className="shrink-0 text-xs text-slate-400 tabular-nums">{l.found}/{l.want}명</span>
                        <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium ${l.status === 'done' ? 'bg-emerald-50 text-emerald-700' : l.status === 'failed' ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'}`}>{STATUS[l.status] || l.status}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* 이번 주 랭킹 */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base md:text-lg font-semibold text-slate-900">이번 주 랭킹 <span className="ml-1 text-xs font-normal text-slate-400">뷰티 · 마이크로</span></h2>
              <button type="button" onClick={() => setCurrentSubView('ranking')} className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-slate-900">
                전체 보기 <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white">
              {rankingTop.length === 0 ? (
                <p className="px-4 py-12 text-center text-sm text-slate-400">랭킹을 불러오는 중이에요.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {rankingTop.map((p) => {
                    const handle = String(p.username).replace(/^tt:/, '');
                    return (
                      <li key={p.username} className="flex items-center gap-3 px-4 py-3">
                        <span className="w-5 text-center text-sm font-semibold text-slate-400 tabular-nums">{p.rank}</span>
                        <img src={`/api/discovery-avatar?u=${encodeURIComponent(p.username)}`} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-full bg-slate-100 object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                        <span className="min-w-0 flex-1">
                          <a href={`https://www.instagram.com/${handle}/`} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium text-slate-900 hover:text-blue-600">{p.fullName || handle}</a>
                          <span className="block truncate text-xs text-slate-400">@{handle}</span>
                        </span>
                        <span className="shrink-0 text-xs text-slate-500 tabular-nums">팔로워 {fmt(p.followers)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );

  const SidebarBody = () => (
    <>
      <div className="h-16 flex items-center px-5 border-b border-slate-100">
        <button type="button" onClick={() => go('dashboard')} className="text-[19px] font-black tracking-tight text-blue-600">PICKSFOLIO</button>
      </div>
      <div className="px-4 pt-4">
        <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-xs font-bold text-blue-600">{(companyName || 'B').slice(0, 1)}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{companyName}</span>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {menuGroups.map((g, gi) => (
          <div key={gi} className={gi ? 'mt-5' : ''}>
            {g.title && <p className="mb-1.5 px-3 text-xs font-medium text-slate-400">{g.title}</p>}
            <div className="space-y-0.5">
              {g.items.filter(visible).map((m) => (
                <NavItem key={m.key} icon={m.icon} label={m.label} badge={m.badge} active={currentSubView === m.key} onClick={() => go(m.key)} />
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-slate-100 px-3 py-3 space-y-0.5">
        {footerMenu.filter(visible).map((m) => (
          <NavItem key={m.key} icon={m.icon} label={m.label} active={currentSubView === m.key} onClick={() => go(m.key)} />
        ))}
        <NavItem icon={LogOut} label="로그아웃" onClick={onLogout} />
      </div>
    </>
  );

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-[#F7F8FA] text-slate-800 md:pb-0 pb-16">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 bg-white border-r border-slate-200 fixed h-full flex-col z-50">
        <SidebarBody />
      </aside>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 w-full bg-white z-[100] border-t border-slate-200 fixed-bottom-nav">
        <div className="flex overflow-x-auto scrollbar-hide px-1 py-1.5" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch' }}>
          {[...menuGroups.flatMap((g) => g.items), ...footerMenu].filter(visible).map((m) => (
            <MobileNavItem key={m.key} icon={m.icon} label={m.short} badge={m.badge} active={currentSubView === m.key} onClick={() => setCurrentSubView(m.key)} />
          ))}
        </div>
      </nav>

      {/* Mobile Sidebar Drawer */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[200] animate-in fade-in duration-200">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setIsMobileMenuOpen(false)} />
          <aside className="absolute left-0 top-0 w-72 max-w-[85vw] h-full bg-white flex flex-col animate-in slide-in-from-left duration-200 overflow-y-auto overscroll-contain">
            <SidebarBody />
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
