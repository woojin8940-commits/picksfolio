import React, { useState, useEffect, useMemo } from 'react';
import { BarChart3, BookMarked, Building2, Camera, ChevronRight, Clapperboard, Gem, LayoutGrid, Link2, LogOut, Megaphone, Menu, MessageSquare, Plug, Sparkles, Store, TrendingUp, Trophy, Users, Wallet, type LucideIcon } from 'lucide-react';
import ErrorBoundary from './ErrorBoundary';
import { apiService, setActiveBusinessAccount } from '../services/apiService';
import { getBusinessMember } from '../utils/businessTeam';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
// 청크를 못 받은 화면이 "로딩 중" 에서 멈추지 않도록, 크리에이터 대시보드와 같은
// 래퍼(재시도 → 실패 시 오류 경계)를 쓴다.
import { lazyWithRetry, LazyRoute } from '../utils/lazyRoute';
import { rememberTab, resumedTab } from '../utils/resumeTab';

const BusinessEntCalendar = lazyWithRetry(() => import('./BusinessEntCalendar'));
// 인플루언서 랭킹 — 운영자 콘솔과 같은 순위 화면을 브랜드 모드(순위만)로 연다.
import { LockedAvatar, LockedName } from './DiscoveryMedia';
const loadInfluencerRanking = () => import('./admin/AdminInfluencerDiscovery');
const InfluencerRanking = lazyWithRetry(loadInfluencerRanking);
// AI 인플루언서 리스트업 — 요청 글에 맞는 인플루언서를 순위 후보에서 AI 가 골라 준다.
const AiInfluencerListup = lazyWithRetry(() => import('./AiInfluencerListup'));
// 콘텐츠 랭킹 — 한국 인스타 릴스(분야 · 규모별 50편).
const loadContentRanking = () => import('./ContentRanking');
const loadBrandRanking = () => import('./BrandStatus');
const ContentRanking = lazyWithRetry(loadContentRanking);
const BrandStatus = lazyWithRetry(loadBrandRanking);
const MembershipPlan = lazyWithRetry(() => import('./MembershipPlan'));
const BrandTeamManagement = lazyWithRetry(() => import('./BrandTeamManagement'));
const CampaignCollabManagement = lazyWithRetry(() => import('./CampaignCollabManagement'));
const BusinessCampaignHistory = lazyWithRetry(() => import('./BusinessCampaignHistory'));
// 광고 현황 — 이력에서 고른 콘텐츠를 광고로 돌린 결과를 보는 화면. 목록·상태·지표는
// 메타 Marketing API 에서 읽는다.
const BusinessAdStatus = lazyWithRetry(() => import('./BusinessAdStatus'));
import { CAMPAIGN_MENUS_VISIBLE, OPS_ROOM_VISIBLE, cafe24AppAccount, canSeeAffiliateStore, canSeeOpsRoom } from '../utils/featureFlags';
// 쇼핑몰 운영실 — 홈(브리핑 · 승인함) · 통합 매출 · 상품 등록 · 콘텐츠 스튜디오 · CS·리뷰 · 브랜드 기억 · 채널 연결.
// 공개 여부는 utils/featureFlags.ts 의 OPS_ROOM_OPEN(꺼져 있으면 테스트 계정만).
const OpsHome = lazyWithRetry(() => import('./ops/OpsHome'));
const OpsSales = lazyWithRetry(() => import('./ops/OpsSales'));
const OpsStudio = lazyWithRetry(() => import('./ops/OpsStudio'));
const OpsCs = lazyWithRetry(() => import('./ops/OpsCs'));
const OpsMemory = lazyWithRetry(() => import('./ops/OpsMemory'));
const OpsChannels = lazyWithRetry(() => import('./ops/OpsChannels'));
const OpsAiConnect = lazyWithRetry(() => import('./ops/OpsAiConnect'));
// 어필리에이트 스토어(ZVZO 방식) — 입점 신청 → 운영자 승인 → 상품 등록. 공개 여부는 utils/featureFlags.ts 에서 정한다.
const BrandAffiliateStore = lazyWithRetry(() => import('./affiliateStore/BrandAffiliateStore'));

interface BusinessEnterpriseDashboardProps {
  businessUsername: string;
  companyName: string;
  onLogout: () => void;
}

// 링크 관리 · DM 자동화 · 인사이트 · 비즈니스 제안 현황 · 오픈 일정은 브랜드 메뉴에서 뺐다(2026-12).
// 예전에 저장된 탭 · 알림 링크로 들어오면 대시보드로 간다.
type OpsSubView = 'ops-sales' | 'ops-studio' | 'ops-cs' | 'ops-memory' | 'ops-connect' | 'ops-ai';
type BizSubView = 'dashboard' | 'ranking' | 'content-ranking' | 'brand-status' | 'ai-listup' | 'calendar' | 'membership' | 'campaign-collab' | 'campaign-history' | 'ad-status' | 'affiliate-store' | 'team' | OpsSubView;
const OPS_SUBVIEWS: OpsSubView[] = ['ops-sales', 'ops-studio', 'ops-cs', 'ops-memory', 'ops-connect', 'ops-ai'];
const BIZ_SUBVIEWS: BizSubView[] = ['dashboard', 'ranking', 'content-ranking', 'brand-status', 'ai-listup', 'calendar', 'membership', 'campaign-collab', 'campaign-history', 'ad-status', 'affiliate-store', 'team', ...OPS_SUBVIEWS];

const rankEntryLoaders: Partial<Record<BizSubView, (signal: AbortSignal) => Promise<any>>> = {
  ranking: signal => apiService.getInfluencerRankStart(undefined, signal),
  'content-ranking': signal => apiService.getContentRanking('fashion', 'micro', undefined, 'score', signal),
  'brand-status': signal => apiService.getBrandRanking('fashion', 'score', undefined, signal),
};

type RankEntryRequest = {
  view: BizSubView;
  scope: string;
  controller: AbortController;
  result: Promise<any>;
};

const BusinessEnterpriseDashboard: React.FC<BusinessEnterpriseDashboardProps> = ({ businessUsername, companyName, onLogout }) => {
  // 새로고침 · 앱이 페이지를 새로 띄운 경우에는 보던 탭으로 돌아간다(utils/resumeTab).
  const [currentSubView, setSubView] = useState<BizSubView>(
    () => resumedTab('business', 'picksBizSubView', BIZ_SUBVIEWS) ?? 'dashboard',
  );
  const currentSubViewRef = React.useRef(currentSubView);
  currentSubViewRef.current = currentSubView;
  const cleanUsername = (businessUsername || '').replace(/^biz\//, '').toLowerCase();
  const rankingScope = JSON.stringify([cleanUsername, getBusinessMember()?.username || '']);
  const rankEntry = React.useRef<RankEntryRequest | null>(null);
  const setCurrentSubView = React.useCallback((view: BizSubView) => {
    if (view === currentSubViewRef.current) return;
    currentSubViewRef.current = view;
    rankEntry.current?.controller.abort();
    rankEntry.current = null;
    const load = rankEntryLoaders[view];
    if (load) {
      const controller = new AbortController();
      rankEntry.current = { view, scope: rankingScope, controller, result: load(controller.signal) };
    }
    setSubView(view);
  }, [rankingScope]);

  useEffect(() => () => {
    const pending = rankEntry.current;
    if (pending?.scope === rankingScope) {
      pending.controller.abort();
      rankEntry.current = null;
    }
  }, [rankingScope]);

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

  useVisiblePolling(async signal => {
    const { unreadTotal } = await apiService.getCollabUnread('brand', { signal });
    if (!signal.aborted) setCollabUnread(unreadTotal);
  }, 120000, !!cleanUsername && currentSubView !== 'campaign-collab', cleanUsername, 4000);
  // 카페24 앱으로 들어온 브랜드: 운영실만 보여 주고 마케팅 메뉴는 숨긴다.
  // 운영실을 숨긴 동안에는 카페24 앱 브랜드도 일반 브랜드와 같은 메뉴를 본다.
  const fromCafe24App = useMemo(() => OPS_ROOM_VISIBLE && cafe24AppAccount(cleanUsername), [cleanUsername]);
  const showAffiliateStore = canSeeAffiliateStore(cleanUsername) && !fromCafe24App;
  const showOps = OPS_ROOM_VISIBLE && (canSeeOpsRoom(cleanUsername) || fromCafe24App);
  // 데이터 열림 안내 배너는 없앴다(2026-12-11) — 새 가입은 승인 후에만 로그인하고, 승인되면 데이터가 다 열린다.
  /** 캠페인 이력에서 볼 이력. 캠페인과 어필리에이트가 둘 다 열려 있으면 탭으로 고른다. */
  const [historySource, setHistorySource] = useState<'campaign' | 'affiliate'>(CAMPAIGN_MENUS_VISIBLE ? 'campaign' : 'affiliate');
  // 볼 수 없는 계정이면 예전에 저장된 탭으로도 들어가지 못하게 한다.
  useEffect(() => {
    // 팀원 관리는 없앴다(2026-12-10).
    if (currentSubView === 'team') { setCurrentSubView('dashboard'); return; }
    // 멤버십은 없앴다(2026-12-10). 예전에 저장된 탭 · 알림 링크로 들어오면 어필리에이트로 보낸다.
    if (currentSubView === 'membership') { setCurrentSubView(showAffiliateStore ? 'affiliate-store' : 'dashboard'); return; }
    if (currentSubView === 'affiliate-store' && !showAffiliateStore) setCurrentSubView('dashboard');
    if (!showOps && (OPS_SUBVIEWS as BizSubView[]).includes(currentSubView)) { setCurrentSubView('dashboard'); return; }
    // 캠페인 방식을 숨긴 동안에는 예전에 저장된 탭 · 알림 링크로도 그 화면에 머물지 않는다.
    if (!CAMPAIGN_MENUS_VISIBLE && currentSubView === 'campaign-collab') {
      setCurrentSubView(showAffiliateStore ? 'affiliate-store' : 'dashboard');
    }
  }, [currentSubView, showAffiliateStore, showOps]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const campaignId = params.get('campaign');
    const tabs: Record<string, BizSubView> = {
      dashboard: 'dashboard',
      ranking: 'ranking',
      contents: 'content-ranking',
      brands: 'brand-status',
      listup: 'ai-listup',
      'ops-connect': 'ops-connect',
      'ops-ai': 'ops-ai',
      calendar: 'calendar',
      membership: 'membership',
      team: 'team',
      campaigns: 'campaign-collab',
      history: 'campaign-history',
      ads: 'ad-status',
      affiliate: 'affiliate-store',
    };
    if (tab && tabs[tab]) setCurrentSubView(tabs[tab]);
    // AI 비서 승인 요청이 로그인을 거치며 주소에서 빠졌어도 동의 화면으로 데려간다.
    else {
      try { if (sessionStorage.getItem('picks_mcp_request')) setCurrentSubView('ops-ai'); } catch { /* 무시 */ }
    }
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
      loadInfluencerRanking().catch(() => {});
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
  /** 홈 랭킹 미리보기: 한국 패션 매크로 · 마이크로, 틱톡 패션(지역 선택) 각각 5위까지. 뷰티는 뺐다. */
  type Board = { profiles: any[]; total: number };
  const [boards, setBoards] = useState<Record<string, Board>>({});

  const [ttFashionCats, setTtFashionCats] = useState<{ key: string; market: string }[]>([]);
  const [ttRegion, setTtRegion] = useState('');
  const showHomeBoards = currentSubView === 'dashboard';
  const loadBoard = async (id: string, category: string, tier: string, signal: AbortSignal) => {
    const result = await apiService.getInfluencerDiscoveryTop(category, tier, undefined, '', 'week', 'score', { signal, preview: true });
    if (signal.aborted) return;
    const profiles = Array.isArray(result.profiles) ? result.profiles : [];
    setBoards(current => result.error && current[id] ? current : { ...current, [id]: { profiles, total: Number(result.total || profiles.length) } });
  };

  useVisiblePolling(signal => Promise.all([
    loadBoard('krFashion', 'fashion', 'macro', signal),
    loadBoard('krFashionMicro', 'fashion', 'micro', signal),
  ]), 600000, showHomeBoards, cleanUsername);

  useVisiblePolling(async (signal) => {
    const { categories } = await apiService.getDiscoveryCategories(signal);
    if (signal.aborted || !Array.isArray(categories)) return;
    const regions = categories.filter(c => c.platform === 'tiktok' && c.key.endsWith('fashion'));
    setTtFashionCats(regions);
    setTtRegion(current =>
      regions.some(c => c.key === current) ? current : regions.find(c => c.market === 'en')?.key || regions[0]?.key || ''
    );
  }, 600000, showHomeBoards, cleanUsername);

  useVisiblePolling(signal => loadBoard(`tt:${ttRegion}`, ttRegion, 'all', signal),
    600000, showHomeBoards && !!ttRegion, `${cleanUsername}:${ttRegion}`);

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
    const handleNavigateMembership = () => setCurrentSubView('affiliate-store');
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
  const NavItem: React.FC<{ icon: LucideIcon; label: string; active?: boolean; onClick?: () => void; onIntent?: () => void; badge?: number }> = ({ icon: Icon, label, active, onClick, onIntent, badge }) => (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[14px] transition-colors text-left ${
        active ? 'bg-white/10 text-white font-semibold' : 'text-slate-400 font-medium hover:bg-white/5 hover:text-white'
      }`}
    >
      {active && <span aria-hidden className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-blue-400" />}
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.8} />
      <span className="flex-1 truncate">{label}</span>
      {badge != null && badge > 0 && (
        <span className="bg-blue-600 text-white text-[11px] font-semibold min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full">{badge > 99 ? '99+' : badge}</span>
      )}
    </button>
  );

  const MobileNavItem = ({ icon: Icon, label, active, onClick, onIntent, badge }: { icon: LucideIcon; label: string; active: boolean; onClick: () => void; onIntent?: () => void; badge?: number }) => (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={onIntent}
      onFocus={onIntent}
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
  const legacyMenuGroups: { title?: string; items: MenuItem[] }[] = [
    { items: [{ key: 'dashboard', icon: LayoutGrid, label: '대시보드', short: '홈' }] },
    {
      title: '인플루언서 찾기',
      items: [
        { key: 'ranking', icon: Trophy, label: '인플루언서 랭킹', short: '랭킹' },
        { key: 'content-ranking', icon: Clapperboard, label: '콘텐츠 랭킹', short: '콘텐츠' },
        { key: 'brand-status', icon: Building2, label: '광고 레퍼런스', short: '레퍼런스' },
        { key: 'ai-listup', icon: Sparkles, label: 'AI 인플루언서 리스트업', short: 'AI 리스트업' },
      ],
    },
    // 2026-12-10: 어필리에이트가 수익원이자 데이터를 여는 조건이라 캠페인 관리에서 빼 따로 둔다(인플루언서 찾기와 캠페인 관리 사이).
    {
      title: '어필리에이트',
      items: [
        { key: 'affiliate-store', icon: Store, label: '어필리에이트', short: '어필리에이트', show: showAffiliateStore },
      ],
    },
    {
      title: '캠페인 관리',
      items: [
        { key: 'campaign-collab', icon: Megaphone, label: '캠페인', short: '캠페인', badge: collabUnread, show: CAMPAIGN_MENUS_VISIBLE },
        { key: 'campaign-history', icon: BarChart3, label: '캠페인 이력', short: '이력' },
        { key: 'ad-status', icon: TrendingUp, label: 'Meta 광고현황', short: '광고현황' },
      ],
    },
  ];
  // 쇼핑몰 운영실을 쓰는 계정: 홈 · 운영을 위에 두고, 예전 메뉴(인플루언서 찾기 · 어필리에이트 · 캠페인)는 "마케팅" 아래로 묶는다.
  const menuGroups: { title?: string; items: MenuItem[] }[] = showOps
    ? [
        { items: [{ key: 'dashboard', icon: LayoutGrid, label: '홈', short: '홈' }] },
        {
          title: '운영',
          items: [
            { key: 'ops-sales', icon: Wallet, label: '통합 매출', short: '매출' },
            { key: 'ops-studio', icon: Camera, label: '콘텐츠 스튜디오', short: '콘텐츠' },
            { key: 'ops-cs', icon: MessageSquare, label: 'CS 답변', short: 'CS' },
          ],
        },
        ...(fromCafe24App ? [] : [{ title: '마케팅', items: legacyMenuGroups.slice(1).flatMap((g) => g.items) }]),
        {
          title: '설정',
          items: [
            { key: 'ops-memory', icon: BookMarked, label: '브랜드 기억', short: '브랜드 기억' },
            { key: 'ops-connect', icon: Plug, label: '채널 연결', short: '채널 연결' },
            { key: 'ops-ai', icon: Sparkles, label: 'AI 비서 연결', short: 'AI 비서' },
          ],
        },
      ]
    : legacyMenuGroups;
  const footerMenu: MenuItem[] = [
    // 팀원 관리는 없앴다(2026-12-10, 멤버십과 함께).
    { key: 'team', icon: Users, label: '팀원 관리', short: '팀원', show: false },
    // 멤버십은 없앴다(2026-12-10) — 브랜드는 무료, 데이터는 가입 승인으로 열린다(2026-12-11).
    { key: 'membership', icon: Gem, label: '멤버십 플랜', short: '멤버십', show: false },
  ];
  const visible = (m: MenuItem) => m.show !== false;
  // 카페24 앱 계정이 예전에 저장된 마케팅 탭 · 알림 링크로 들어오면 홈으로 보낸다.
  const marketingKeys = legacyMenuGroups.slice(1).flatMap((g) => g.items.map((m) => m.key as string));
  useEffect(() => {
    if (fromCafe24App && marketingKeys.includes(currentSubView)) setCurrentSubView('dashboard');
  }, [fromCafe24App, currentSubView]); // eslint-disable-line react-hooks/exhaustive-deps
  const prefetchRanking = (key: BizSubView) => {
    if (key === currentSubView) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '')) return;
    if (key === 'ranking') void loadInfluencerRanking().catch(() => {});
    if (key === 'content-ranking') void loadContentRanking().catch(() => {});
    if (key === 'brand-status') void loadBrandRanking().catch(() => {});
  };
  const go = (key: BizSubView) => { prefetchRanking(key); setCurrentSubView(key); setIsMobileMenuOpen(false); };

  const pendingRank = rankEntry.current;
  const initialRanking = pendingRank?.view === currentSubView && pendingRank.scope === rankingScope
    ? pendingRank.result
    : undefined;
  let subComponent: React.ReactNode = null;
  switch (currentSubView) {
    case 'ranking':
      subComponent = (
        <main className="w-full p-4 md:p-10">
          <LazyRoute><InfluencerRanking key={rankingScope} token="" mode="brand" initialRanking={initialRanking} onUpgrade={() => setCurrentSubView('affiliate-store')} /></LazyRoute>
        </main>
      );
      break;
    case 'content-ranking':
      subComponent = (
        <main className="w-full p-4 md:p-10">
          <LazyRoute><ContentRanking key={rankingScope} initialRanking={initialRanking} onUpgrade={() => setCurrentSubView('affiliate-store')} /></LazyRoute>
        </main>
      );
      break;
    case 'brand-status':
      subComponent = (
        <main className="w-full p-4 md:p-10">
          <LazyRoute><BrandStatus key={rankingScope} initialRanking={initialRanking} onUpgrade={() => setCurrentSubView('affiliate-store')} /></LazyRoute>
        </main>
      );
      break;
    case 'ai-listup':
      subComponent = (
        <main className="w-full p-4 md:p-10">
          <LazyRoute><AiInfluencerListup key={listupSeed?.nonce || 0} initialBrief={listupSeed?.brief} initialPostUrl={listupSeed?.postUrl} autoStart={Boolean(listupSeed)} onUpgrade={() => setCurrentSubView('affiliate-store')} /></LazyRoute>
        </main>
      );
      break;
    case 'ops-sales':
      subComponent = <LazyRoute><OpsSales username={cleanUsername} onConnect={() => setCurrentSubView('ops-connect')} onOpenMenu={() => setIsMobileMenuOpen(true)} /></LazyRoute>;
      break;
    case 'ops-studio':
      subComponent = <LazyRoute><OpsStudio username={cleanUsername} onGoMemory={() => setCurrentSubView('ops-memory')} onGoConnect={() => setCurrentSubView('ops-connect')} onOpenMenu={() => setIsMobileMenuOpen(true)} /></LazyRoute>;
      break;
    case 'ops-cs':
      subComponent = <LazyRoute><OpsCs username={cleanUsername} onGoConnect={() => setCurrentSubView('ops-connect')} onOpenMenu={() => setIsMobileMenuOpen(true)} /></LazyRoute>;
      break;
    case 'ops-memory':
      subComponent = <LazyRoute><OpsMemory username={cleanUsername} onOpenMenu={() => setIsMobileMenuOpen(true)} /></LazyRoute>;
      break;
    case 'ops-connect':
      subComponent = <LazyRoute><OpsChannels username={cleanUsername} onOpenMenu={() => setIsMobileMenuOpen(true)} /></LazyRoute>;
      break;
    case 'ops-ai':
      subComponent = <LazyRoute><OpsAiConnect username={cleanUsername} onOpenMenu={() => setIsMobileMenuOpen(true)} /></LazyRoute>;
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
            key={`${cleanUsername}:${getBusinessMember()?.username || ""}`}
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
        <>
          <LazyRoute>
            <BrandAffiliateStore businessUsername={businessUsername} />
          </LazyRoute>
        </>
      );
      break;
    default:
      subComponent = null;
  }

  const fmt = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}만` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}천` : String(n || 0));
  const submitHome = () => {
    const brief = homeBrief.trim();
    const link = homeLink.trim();
    if (!brief && !link) return;
    startListup(brief, link);
  };

  // 브랜드 홈 — 가운데 질문 하나로 AI 리스트업을 시작하고, 아래에 바로가기 · 최근 리스트업 · 이번 주 랭킹.
  const REGION_NAME: Record<string, string> = { en: '영어권', sea: '동남아', jp: '일본', kr: '한국' };

  /** 랭킹 카드 하나: 5위까지 + 아래에 '더 있어요' 표시. */
  const RankBoard = ({ title, sub, board, tiktok, tabs }: { title: string; sub: string; board?: { profiles: any[]; total: number }; tiktok?: boolean; tabs?: React.ReactNode }) => (
    <section className="flex flex-col rounded-xl border border-slate-200 bg-white">
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3.5">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-400">{sub}</p>
        </div>
        {tabs}
      </div>
      {!board ? (
        <p className="px-4 py-12 text-center text-sm text-slate-400">불러오는 중…</p>
      ) : board.profiles.length === 0 ? (
        <p className="px-4 py-12 text-center text-sm text-slate-400">아직 랭킹이 준비되지 않았어요.</p>
      ) : (
        <ul className="flex-1">
          {board.profiles.map((p, index) => {
            const handle = String(p.username).replace(/^tt:/, '');
            return (
              <li key={p.username} className="flex items-center gap-3 px-4 py-2.5">
                <span className={`w-5 text-center text-sm tabular-nums ${p.rank <= 3 ? 'font-bold text-blue-600' : 'font-semibold text-slate-400'}`}>{p.rank}</span>
                {p.masked ? (
                  <>
                    <LockedAvatar size={36} mosaic={p.avatarMosaic} eager={index < 2} />
                    <span className="min-w-0 flex-1"><LockedName /></span>
                  </>
                ) : (
                  <>
                    <img src={`/api/discovery-avatar?u=${encodeURIComponent(p.username)}`} alt="" loading={index < 2 ? 'eager' : 'lazy'} decoding="async" className="h-9 w-9 shrink-0 rounded-full bg-slate-100 object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                    <span className="min-w-0 flex-1">
                      <a href={tiktok ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}/`} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium text-slate-900 hover:text-blue-600">{p.fullName || handle}</a>
                      <span className="block truncate text-xs text-slate-400">@{handle}</span>
                    </span>
                  </>
                )}
                <span className="shrink-0 text-right">
                  <span className="block text-[11px] text-slate-400">팔로워</span>
                  <span className="block text-xs font-semibold text-slate-700 tabular-nums">{fmt(p.followers)}{p.rough ? '+' : ''}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {board && board.total > 5 && (
        <div className="relative border-t border-slate-100 px-4 py-3">
          <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-slate-400">
            <span className="flex gap-0.5" aria-hidden>
              <span className="h-1 w-1 rounded-full bg-slate-300" />
              <span className="h-1 w-1 rounded-full bg-slate-300" />
              <span className="h-1 w-1 rounded-full bg-slate-300" />
            </span>
            6위 ~ {board.total}
          </div>
        </div>
      )}
    </section>
  );

  // 브랜드 홈 — 인사 · AI 리스트업 검색 줄, 바로가기, 이번 주 랭킹(한국 패션 매크로 · 마이크로, 틱톡 패션).
  const DashboardHome = () => (
    <main className="w-full animate-in fade-in duration-300">
      <div className="h-14 md:h-16 flex items-center justify-between border-b border-slate-200 bg-white px-4 md:px-10">
        <h1 className="text-[15px] md:text-base font-semibold text-slate-900">대시보드</h1>
        <button onClick={() => setIsMobileMenuOpen(true)} className="p-1.5 text-slate-700 md:hidden" aria-label="메뉴">
          <Menu className="h-5 w-5" />
        </button>
      </div>

      <div className="mx-auto w-full max-w-[1680px] px-4 py-6 md:px-8 md:py-8">
        {/* 인사 + AI 리스트업 검색 줄 */}
        <section className="relative overflow-hidden rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50 via-white to-indigo-50/60 p-5 md:p-6">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-blue-200/30 blur-3xl" />
          <div className="relative flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
            <div>
              <span className="mb-2 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white">
                <Sparkles className="h-3.5 w-3.5" /> AI 인플루언서 리스트업
              </span>
              <p className="text-lg md:text-xl font-semibold text-slate-900">안녕하세요, <span className="text-blue-600">{companyName}</span>님</p>
              <p className="mt-1 text-sm text-slate-500">원하는 인플루언서를 적으면 AI가 조건에 맞는 인플루언서를 골라 드려요.</p>
            </div>
          </div>
          <form
            onSubmit={(e) => { e.preventDefault(); submitHome(); }}
            className="relative mt-5 rounded-xl border border-blue-200 bg-white shadow-[0_6px_20px_-12px_rgba(37,99,235,0.35)] focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100"
          >
            <textarea
              value={homeBrief}
              onChange={(e) => setHomeBrief(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submitHome(); }
              }}
              rows={4}
              placeholder="찾고 싶은 인플루언서를 자세히 적어 주세요. 예: 민감성 피부 앰플을 소개할 약사 인플루언서 10명, 30대 직장인 출근룩을 올리는 패션 크리에이터"
              className="block w-full resize-none rounded-t-xl bg-transparent px-4 pt-4 pb-2 text-[15px] leading-relaxed text-slate-900 outline-none placeholder:text-slate-400"
            />
            {homeLinkOpen && (
              <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3">
                <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  value={homeLink}
                  onChange={(e) => setHomeLink(e.target.value)}
                  placeholder="참고 게시물 링크 — 이 게시물과 비슷한 콘텐츠를 올리는 인플루언서를 찾아요"
                  className="w-full bg-transparent py-2.5 text-sm outline-none"
                />
              </div>
            )}
            <div className="flex items-center justify-between gap-2 rounded-b-xl border-t border-blue-50 bg-blue-50/40 px-3 py-2.5">
              <button
                type="button"
                onClick={() => setHomeLinkOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${homeLinkOpen ? 'bg-blue-50 text-blue-600' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
              >
                <Link2 className="h-4 w-4" /> 참고 게시물 링크
              </button>
              <div className="flex items-center gap-3">
                <span className="hidden text-xs text-slate-400 md:inline">Enter로 보내기 · Shift+Enter 줄바꿈</span>
                <button
                  type="submit"
                  disabled={!homeBrief.trim() && !homeLink.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400"
                >
                  <Sparkles className="h-4 w-4" /> AI 리스트업
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* 바로가기 */}
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {menuGroups.flatMap((g) => g.items).filter((m) => m.key !== 'dashboard' && m.key !== 'ai-listup' && visible(m)).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setCurrentSubView(m.key)}
              className="group relative flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition hover:border-blue-300"
            >
              <m.icon className="h-5 w-5 shrink-0 text-slate-500 group-hover:text-blue-600" strokeWidth={1.8} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{m.label}</span>
              {m.badge ? <span className="bg-blue-600 text-white text-[11px] font-semibold min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full">{m.badge > 99 ? '99+' : m.badge}</span> : <ChevronRight className="h-4 w-4 text-slate-300" />}
            </button>
          ))}
        </div>

        {/* 이번 주 랭킹 */}
        <div className="mt-8 mb-3 flex items-end justify-between">
          <div>
            <h2 className="text-base md:text-lg font-semibold text-slate-900">이번 주 랭킹</h2>
            <p className="mt-0.5 text-xs text-slate-400">평소 반응(댓글 · 조회수 · 좋아요)이 좋은 순서예요</p>
          </div>
          <button type="button" onClick={() => setCurrentSubView('ranking')} className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-slate-900">
            전체 랭킹 <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <RankBoard title="한국 패션 · 매크로" sub="인스타그램 · 팔로워 10만~50만 이상" board={boards.krFashion} />
          <RankBoard title="한국 패션 · 마이크로" sub="인스타그램 · 팔로워 1만~10만" board={boards.krFashionMicro} />
          {ttFashionCats.length > 0 && <RankBoard
            title="틱톡 패션"
            sub={`${REGION_NAME[ttFashionCats.find((c) => c.key === ttRegion)?.market || ''] || '해외'} · 팔로워 1천 이상`}
            board={ttRegion ? boards[`tt:${ttRegion}`] : undefined}
            tiktok
            tabs={ttFashionCats.length > 1 ? (
              <div className="inline-flex shrink-0 rounded-md bg-slate-100 p-0.5">
                {ttFashionCats.map((c) => (
                  <button key={c.key} type="button" onClick={() => setTtRegion(c.key)} className={`rounded px-2 py-1 text-[11px] font-medium ${ttRegion === c.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                    {REGION_NAME[c.market] || c.market}
                  </button>
                ))}
              </div>
            ) : undefined}
          />}
        </div>
      </div>
    </main>
  );

  const SidebarBody = () => (
    <>
      <div className="h-16 flex items-center px-5 border-b border-white/[0.06]">
        <button type="button" onClick={() => go('dashboard')} className="text-[19px] font-black tracking-tight text-white">
          PICKSFOLIO<span className="text-blue-400">.</span>
        </button>
      </div>
      <div className="px-4 pt-4">
        <div className="flex items-center gap-2.5 rounded-lg bg-white/[0.06] px-3 py-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-500 text-xs font-bold text-white">{(companyName || 'B').slice(0, 1)}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{companyName}</span>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {menuGroups.filter((g) => g.items.some(visible)).map((g, gi) => (
          <div key={gi} className={gi ? 'mt-5' : ''}>
            {g.title && <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-slate-500">{g.title}</p>}
            <div className="space-y-0.5">
              {g.items.filter(visible).map((m) => (
                <NavItem key={m.key} icon={m.icon} label={m.label} badge={m.badge} active={currentSubView === m.key} onClick={() => go(m.key)} onIntent={() => prefetchRanking(m.key)} />
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/[0.06] px-3 py-3 space-y-0.5">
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
      <aside className="hidden md:flex w-60 bg-[#0F1B33] fixed h-full flex-col z-50">
        <SidebarBody />
      </aside>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 w-full bg-white z-[100] border-t border-slate-200 fixed-bottom-nav">
        <div className="flex overflow-x-auto scrollbar-hide px-1 py-1.5" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch' }}>
          {[...menuGroups.flatMap((g) => g.items), ...footerMenu].filter(visible).map((m) => (
            <MobileNavItem key={m.key} icon={m.icon} label={m.short} badge={m.badge} active={currentSubView === m.key} onClick={() => setCurrentSubView(m.key)} onIntent={() => prefetchRanking(m.key)} />
          ))}
        </div>
      </nav>

      {/* Mobile Sidebar Drawer */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[200] animate-in fade-in duration-200">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setIsMobileMenuOpen(false)} />
          <aside className="absolute left-0 top-0 w-72 max-w-[85vw] h-full bg-[#0F1B33] flex flex-col animate-in slide-in-from-left duration-200 overflow-y-auto overscroll-contain">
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
          showOps ? (
            <ErrorBoundary key="ops-home">
              <LazyRoute>
                <OpsHome username={cleanUsername} companyName={companyName} onGo={(v) => setCurrentSubView(v)} onOpenMenu={() => setIsMobileMenuOpen(true)} />
              </LazyRoute>
            </ErrorBoundary>
          ) : DashboardHome()
        )}
      </div>
    </div>
  );
};

export default BusinessEnterpriseDashboard;
