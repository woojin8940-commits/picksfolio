
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { getAnalyticsForRange } from '../services/analyticsService';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import { getSiteSettings } from '../services/settingsService';
import { prefetchLinkData } from '../services/prefetchService';
import { apiService } from '../services/apiService';
import { todayInSeoul } from '../utils/formatters';
import { Block } from '../types';
import AITrendAnalysis from './AITrendAnalysis';
import LanguageSwitcher from './LanguageSwitcher';
import { useLanguage } from '../contexts/LanguageContext';

import ErrorBoundary from './ErrorBoundary';
import { useCloseOnBack } from '../hooks/useCloseOnBack';
import AffiliateHomeSummary from './affiliateStore/AffiliateHomeSummary';
import {
  BarChart3, CalendarDays, ChevronRight, ExternalLink, Handshake, Inbox, LayoutGrid, Link2, LogOut,
  Megaphone, Menu, Plus, Send, ShoppingBag, Store, X, type LucideIcon,
} from 'lucide-react';

interface AdminDashboardProps {
  userName: string;
  onLogout: () => void;
  currentSubView: 'dashboard' | 'links' | 'dm-automation' | 'insights' | 'business' | 'calendar' | 'membership' | 'open-schedule' | 'settlement' | 'campaigns' | 'my-collabs' | 'affiliate-store' | 'my-affiliate';
  onNavigateDashboard: () => void;
  onViewMyPage: () => void;
  onNavigateLinks: () => void;
  onNavigateDmAutomation: () => void;
  /** 인플루언서 본인 계정의 릴스 성과 화면. 이 대시보드 자체가 인플루언서용이다. */
  onNavigateInsights: () => void;
  onNavigateBusiness: () => void;
  onNavigateCalendar: () => void;
  onNavigateMembership: () => void;
  onNavigateOpenSchedule: () => void;
  /**
   * 어필리에이트 찾기 화면(브랜드가 올린 어필리에이트 상품을 보고 지원).
   * 광고비 지급형 캠페인은 공개 지원을 받지 않으므로, 이 목록에는 어필리에이트만 올라온다.
   */
  onNavigateCampaigns?: () => void;
  /** MY 캠페인 — 브랜드에 최종 선정된 캠페인의 진행 단계(기획안 · 초안 영상 · 업로드) · 인사이트 · 정산. */
  onNavigateMyCollabs?: () => void;
  /** 어필리에이트 스토어. 볼 수 없는 계정이면 넘어오지 않는다(없으면 메뉴를 숨긴다). */
  onNavigateAffiliateStore?: () => void;
  /** MY 어필리에이트 — 진행 중인 어필리에이트 · 내 신청 · 정산. */
  onNavigateMyAffiliate?: () => void;
  children?: React.ReactNode;
}

const AdminDashboard: React.FC<AdminDashboardProps> = ({
  userName,
  onLogout,
  currentSubView,
  onNavigateDashboard,
  onViewMyPage,
  onNavigateLinks,
  onNavigateDmAutomation,
  onNavigateInsights,
  onNavigateBusiness,
  onNavigateOpenSchedule,
  onNavigateCampaigns,
  onNavigateMyCollabs,
  onNavigateAffiliateStore,
  onNavigateMyAffiliate,
  children
}) => {
  const { t } = useLanguage();
  const [stats, setStats] = useState({ views: 0, visitors: 0, clicks: 0, ctr: 0, engagementRate: 0 });
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [topItemsData, setTopItemsData] = useState<{ id: string; count: number }[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // 서랍은 화면을 가득 덮는다. 덮인 화면에서 뒤로가기를 누르는 것은 자연스러운
  // 반응인데 그게 앱을 떠나는 동작이면 사용자는 서랍에 갇힌다. 뒤로가기로 닫는다.
  useCloseOnBack(isMobileMenuOpen, () => setIsMobileMenuOpen(false));
  /**
   * MY 캠페인 진행사항의 안 읽은 수. 브랜드가 기획안 · 초안에 피드백을 달거나 담당자가
   * 단계를 넘기면 메뉴에 빨간 표시가 붙는다. MY 캠페인 화면에 있는 동안은 묻지 않는다 —
   * 그 화면이 협업을 열 때마다 읽음을 남긴다.
   */
  const [collabUnread, setCollabUnread] = useState(0);
  useVisiblePolling(async signal => {
    if (!userName || !onNavigateMyCollabs) return;
    const { unreadTotal } = await apiService.getCollabUnread('influencer', { signal });
    if (!signal.aborted) setCollabUnread(unreadTotal);
  }, 120000, !!userName && !!onNavigateMyCollabs && currentSubView !== 'my-collabs', userName, 4000);
  /**
   * 아래 막대에서 지금 보고 있는 메뉴를 보이는 자리로 끌어온다.
   *
   * 막대는 한 화면에 다섯 칸쯤만 보이는 가로 줄이다. '오픈일정' 처럼 뒤쪽 메뉴를
   * 열어 두고 화면을 새로 그리면(새로고침, 다른 화면에서 돌아오기) 막대는 맨
   * 왼쪽에서 시작하므로, 켜져 있는 칸이 화면 밖에 있어 지금 어디인지 알 수 없다.
   *
   * scrollIntoView 대신 막대의 scrollLeft 만 직접 옮긴다 — scrollIntoView 는
   * 조건에 따라 페이지까지 함께 움직여서, 메뉴를 누를 때마다 본문이 아래로
   * 끌려가는 일이 생긴다.
   */
  const mobileNavRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = mobileNavRowRef.current;
    if (!row) return;
    const active = row.querySelector<HTMLElement>('[data-nav-active="true"]');
    if (!active) return;
    const centered = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
    const max = Math.max(0, row.scrollWidth - row.clientWidth);
    row.scrollTo({ left: Math.min(Math.max(0, centered), max), behavior: 'smooth' });
  }, [currentSubView]);

  const [startDate, setStartDate] = useState(() => todayInSeoul());
  const [endDate, setEndDate] = useState(() => todayInSeoul());

  // Dashboard data counts
  const [previewBlocks, setPreviewBlocks] = useState<Block[]>([]);
  const [previewSchedule, setPreviewSchedule] = useState<any[]>([]);

  const loadDashboardCounts = useCallback(() => {
    const u = (userName || '').toLowerCase();
    if (!u) return;

    try {
      const savedBlocks = localStorage.getItem(`picks_blocks_${u}`);
      if (savedBlocks) setPreviewBlocks(JSON.parse(savedBlocks));

      const savedSchedule = localStorage.getItem(`picks_schedule_${u}`);
      if (savedSchedule) setPreviewSchedule(JSON.parse(savedSchedule));
    } catch (e) {
      console.error('Error loading dashboard data from localStorage:', e);
    }

    let cancelled = false;
    apiService.getSiteData(u).then(apiData => {
      if (!apiData || cancelled) return;
      if (Array.isArray(apiData.blocks)) {
        setPreviewBlocks(apiData.blocks);
        try { localStorage.setItem(`picks_blocks_${u}`, JSON.stringify(apiData.blocks)); } catch {}
      }
      if (apiData.openSchedule) {
        setPreviewSchedule(apiData.openSchedule);
        try { localStorage.setItem(`picks_schedule_${u}`, JSON.stringify(apiData.openSchedule)); } catch {}
      }
    }).catch(e => {
      console.warn('Error loading dashboard data from API:', e);
    });
    return () => { cancelled = true; };
  }, [userName]);

  useEffect(() => {
    if (currentSubView === 'dashboard') {
      return loadDashboardCounts();
    }
  }, [currentSubView, loadDashboardCounts]);


  const fetchStats = async (signal: AbortSignal) => {
    if (!userName) return;
    try {
      console.log('Fetching stats for:', userName, startDate, endDate);
      const [statsResult, settingsResult] = await Promise.allSettled([
        getAnalyticsForRange(userName, startDate, endDate, signal),
        getSiteSettings(userName),
      ]);
      if (signal.aborted) return;

      if (statsResult.status === 'fulfilled') {
        setStats(statsResult.value.stats);
      }

      // Fetch blocks from site settings (API -> Supabase -> localStorage cascade)
      if (settingsResult.status === 'fulfilled' && settingsResult.value?.blocks && settingsResult.value.blocks.length > 0) {
        setBlocks(Array.isArray(settingsResult.value.blocks) ? settingsResult.value.blocks : []);
      } else {
        setBlocks([]);
      }

      // Fetch real top clicked items for the selected range
      setTopItemsData(
        statsResult.status === 'fulfilled' && Array.isArray(statsResult.value.topItems)
          ? statsResult.value.topItems
          : [],
      );
    } catch (e) {
      console.error('Error fetching stats:', e);
    }
  };

  useVisiblePolling(fetchStats, 3600000, currentSubView === 'dashboard',
    `${userName}:${startDate}:${endDate}`);

  // Map real click counts to blocks for the TOP 3 section
  const topItems = (Array.isArray(topItemsData) ? topItemsData.map((item, idx) => {
    if (!item || !item.id) return null;

    const block = Array.isArray(blocks) ? blocks.find(b => b && String(b.id) === String(item.id)) : null;
    if (block) {
      return {
        rank: idx + 1,
        name: block.title || 'Untitled',
        clicks: item.count || 0,
        image: block.coverMedia,
        products: block.products || []
      };
    }

    return null;
  }).filter(Boolean) : []).slice(0, 3) as any[];

  // If no real clicks yet, show first 3 blocks as placeholders
  const displayTopItems = topItems.length > 0
    ? topItems
    : (Array.isArray(blocks) && blocks.length > 0
        ? blocks.filter(Boolean).slice(0, 3).map((block, idx) => ({
            rank: idx + 1,
            name: block.title || 'Untitled',
            clicks: 0,
            image: block.coverMedia,
            products: block.products || []
          }))
        : []
      );

  /**
   * 메뉴 구성(사이드바 · 서랍 · 아래 막대 공용). 브랜드 대시보드(BusinessEnterpriseDashboard)와
   * 같은 모양 — 남색 사이드바, 선 아이콘, 묶음 제목 — 으로 맞춘다. 메뉴 하나를 고치면
   * 세 자리가 함께 바뀌도록 목록은 여기 한 곳에만 둔다.
   */
  type MenuItem = {
    key: AdminDashboardProps['currentSubView'];
    icon: LucideIcon;
    label: string;
    short: string;
    onClick?: () => void;
    onIntent?: () => void;
    badge?: number;
  };
  const menuGroups: { title?: string; items: MenuItem[] }[] = [
    { items: [{ key: 'dashboard', icon: LayoutGrid, label: t('nav.dashboard', '대시보드', 'Dashboard'), short: t('nav.home', '홈', 'Home'), onClick: onNavigateDashboard }] },
    {
      title: t('nav.groupChannel', '내 채널', 'My Channel'),
      items: [
        { key: 'links', icon: Link2, label: t('nav.links', '링크 관리', 'Links'), short: t('nav.manage', '관리', 'Manage'), onClick: onNavigateLinks, onIntent: () => prefetchLinkData(userName) },
        { key: 'dm-automation', icon: Send, label: t('nav.dmAutomation', 'DM 자동화', 'DM Automation'), short: t('nav.barDm', '자동DM', 'DM'), onClick: onNavigateDmAutomation },
        { key: 'insights', icon: BarChart3, label: t('nav.insights', '인사이트', 'Insights'), short: t('nav.insights', '인사이트', 'Insights'), onClick: onNavigateInsights },
      ],
    },
    {
      title: t('nav.groupWork', '캠페인 · 어필리에이트', 'Campaigns · Affiliate'),
      items: [
        ...(onNavigateMyCollabs ? [{ key: 'my-collabs' as const, icon: Megaphone, label: t('nav.myCampaigns', 'MY 캠페인', 'My Campaigns'), short: t('nav.barMyCampaigns', 'MY캠페인', 'Campaigns'), onClick: onNavigateMyCollabs, badge: collabUnread }] : []),
        ...(onNavigateCampaigns && !onNavigateAffiliateStore ? [{ key: 'campaigns' as const, icon: ShoppingBag, label: t('nav.affiliateBrowse', '어필리에이트', 'Affiliate'), short: t('nav.barAffiliate', '어필리에이트', 'Affiliate'), onClick: onNavigateCampaigns }] : []),
        ...(onNavigateAffiliateStore ? [{ key: 'affiliate-store' as const, icon: Store, label: t('nav.affiliateStore', '어필리에이트', 'Affiliate'), short: t('nav.affiliateStore', '어필리에이트', 'Affiliate'), onClick: onNavigateAffiliateStore }] : []),
        ...(onNavigateMyAffiliate ? [{ key: 'my-affiliate' as const, icon: Handshake, label: t('nav.myAffiliate', 'MY 어필리에이트', 'My Affiliate'), short: t('nav.barMyAffiliate', 'MY어필', 'My Affiliate'), onClick: onNavigateMyAffiliate }] : []),
      ],
    },
    {
      title: t('nav.groupBrand', '브랜드 소통', 'Brands'),
      items: [
        { key: 'business', icon: Inbox, label: t('nav.inbox', '비즈니스 수신함', 'Inbox'), short: t('nav.barInbox', '수신함', 'Inbox'), onClick: onNavigateBusiness },
        { key: 'open-schedule', icon: CalendarDays, label: t('nav.openSchedule', '오픈 일정', 'Open Schedule'), short: t('nav.barSchedule', '오픈일정', 'Schedule'), onClick: onNavigateOpenSchedule },
      ],
    },
  ];
  const allMenu = menuGroups.flatMap((g) => g.items);

  const go = (m: MenuItem) => {
    m.onClick?.();
    setIsMobileMenuOpen(false);
  };

  // 함수로 부른다(<SidebarBody /> 로 두면 매번 새 컴포넌트가 되어 서랍이 깜빡인다).
  const sidebarBody = (inDrawer: boolean) => (
    <>
      <div className={`h-16 shrink-0 flex items-center justify-between px-5 border-b border-white/[0.06] ${inDrawer ? 'pt-[env(safe-area-inset-top,0px)] box-content' : ''}`}>
        <button type="button" onClick={() => go(allMenu[0])} className="text-[19px] font-black tracking-tight text-white">
          PICKSFOLIO<span className="text-blue-400">.</span>
        </button>
        {inDrawer && (
          <button
            type="button"
            aria-label={t('common.close', '닫기', 'Close')}
            onClick={() => setIsMobileMenuOpen(false)}
            className="w-10 h-10 -mr-2 flex items-center justify-center rounded-full text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      <div className="px-4 pt-4">
        <div className="flex items-center gap-2.5 rounded-lg bg-white/[0.06] px-3 py-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-500 text-xs font-bold text-white uppercase">{(userName || 'P').slice(0, 1)}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{userName}</span>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {menuGroups.filter((g) => g.items.length > 0).map((g, gi) => (
          <div key={gi} className={gi ? 'mt-5' : ''}>
            {g.title && <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-slate-500">{g.title}</p>}
            <div className="space-y-0.5">
              {g.items.map((m) => (
                <NavItem key={m.key} icon={m.icon} label={m.label} badge={m.badge} active={currentSubView === m.key} onClick={() => go(m)} onIntent={m.onIntent} />
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/[0.06] px-3 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] space-y-0.5">
        <NavItem icon={LogOut} label={t('nav.logout', '로그아웃', 'Log Out')} onClick={onLogout} />
      </div>
    </>
  );

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-[#F7F8FA] text-slate-800 md:pb-0 pb-16">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 bg-[#0F1B33] fixed h-full flex-col z-50">
        {sidebarBody(false)}
      </aside>

      {/* Mobile Bottom Navigation

          메뉴를 전부 한 줄에 늘어놓고 옆으로 넘겨 보게 한다 — 브랜드 대시보드의 아래 막대와
          같은 모양(흰 바탕 · 선 아이콘 · 켜진 칸은 파란색)이다. 안 읽은 표시는 각자 자기 칸에
          붙는다. 긴 이름과 로그아웃은 홈 머리말의 메뉴 버튼으로 여는 서랍에 있다. */}
      <nav className="md:hidden fixed bottom-0 left-0 w-full bg-white z-[100] border-t border-slate-200 fixed-bottom-nav">
        <div className="relative">
          <div
            ref={mobileNavRowRef}
            className="flex overflow-x-auto scrollbar-hide overscroll-x-contain px-1 py-1.5"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch' }}
          >
            {allMenu.map((m) => (
              <MobileNavItem key={m.key} icon={m.icon} label={m.short} badge={m.badge} active={currentSubView === m.key} onClick={() => go(m)} onIntent={m.onIntent} />
            ))}
          </div>
          {/* 오른쪽 끝을 흐리게 덮어 "여기서 끝이 아니다" 를 보여 준다. */}
          <div className="pointer-events-none absolute top-0 right-0 h-full w-8 bg-gradient-to-l from-white to-transparent" />
        </div>
      </nav>

      {/* Mobile Sidebar Drawer */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[200] animate-in fade-in duration-200">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setIsMobileMenuOpen(false)} />
          <aside className="absolute left-0 top-0 w-72 max-w-[85vw] h-full bg-[#0F1B33] flex flex-col animate-in slide-in-from-left duration-200 overflow-y-auto overscroll-contain">
            {sidebarBody(true)}
          </aside>
        </div>
      )}

      {/* Content Area */}
      <div className="flex-1 md:ml-60 w-full min-h-screen pb-[calc(64px+env(safe-area-inset-bottom,0px))] md:pb-0">
        {children || (
          <ErrorBoundary>
            <main className="w-full animate-in fade-in duration-300">
              {/* 머리줄 — 브랜드 대시보드와 같은 흰 띠. */}
              <div className="h-14 md:h-16 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 md:px-10">
                <h1 className="text-[15px] md:text-base font-semibold text-slate-900">{t('nav.dashboard', '대시보드', 'Dashboard')}</h1>
                <div className="flex items-center gap-2">
                  {/* 흰 머리줄이다. 어두운 배경용 판을 쓰면 고르지 않은 쪽 글씨가 묻힌다. */}
                  <LanguageSwitcher variant="dashboard" />
                  <button onClick={() => setIsMobileMenuOpen(true)} className="p-1.5 text-slate-700 md:hidden" aria-label={t('nav.menu', '메뉴', 'Menu')}>
                    <Menu className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="w-full max-w-[1680px] px-4 py-6 md:px-8 md:py-8">
                {/* 인사 + 기간 · 내 페이지 */}
                <section className="relative overflow-hidden rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50 via-white to-indigo-50/60 p-5 md:p-6">
                  <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-blue-200/30 blur-3xl" />
                  <div className="relative flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                    <div className="min-w-0">
                      <p className="text-lg md:text-xl font-semibold text-slate-900 truncate">
                        {t('dash.welcome', '반가워요,', 'Welcome,')} <span className="text-blue-600">{userName}</span>{t('dash.welcomeSuffix', '님!', '!')}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">{t('dash.welcomeSub', '오늘 내 페이지 반응과 할 일을 한눈에 확인하세요.', "See today's page activity and to-dos at a glance.")}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <span className="hidden md:inline text-xs font-medium text-slate-400">{t('dash.period', '기간', 'Period')}</span>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="bg-transparent border-none text-[12px] md:text-sm font-medium focus:outline-none text-slate-700 w-[116px] md:w-auto"
                        />
                        <span className="text-slate-300 text-xs">~</span>
                        <input
                          type="date"
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="bg-transparent border-none text-[12px] md:text-sm font-medium focus:outline-none text-slate-700 w-[116px] md:w-auto"
                        />
                      </div>
                      <button
                        onClick={onViewMyPage}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-[13px] md:text-sm font-semibold text-white hover:bg-blue-700"
                      >
                        <span className="hidden md:inline">{t('nav.myPage', '내 페이지 보기', 'View My Page')}</span>
                        <span className="md:hidden">{t('nav.myLink', '내 링크', 'My Link')}</span>
                        <ExternalLink className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </section>

                {/* Stats Row */}
                <div className="mt-4 grid grid-cols-2 lg:grid-cols-3 gap-3">
                  <StatCard
                    label={t('dash.visitors', '방문자 수', 'Visitors')}
                    value={stats.visitors.toLocaleString()}
                    trend={startDate === endDate && startDate === todayInSeoul() ? t('dash.realtime', '실시간', 'Real-time') : undefined}
                  />
                  <StatCard
                    label={t('dash.engagementLabel', '참여율', 'Engagement Rate')}
                    value={`${stats.engagementRate}%`}
                    trend={startDate === endDate && startDate === todayInSeoul() ? t('dash.realtime', '실시간', 'Real-time') : undefined}
                  />
                  <div className="rounded-xl border border-slate-200 bg-white p-4 md:p-5 col-span-2 lg:col-span-1">
                    <p className="text-xs md:text-[13px] font-medium text-slate-500 mb-3">{t('dash.top3', '클릭 TOP 3', 'Top 3 Clicks')}</p>
                    {displayTopItems.length === 0 ? (
                      <p className="text-xs text-slate-400">{t('dash.collecting', '데이터 수집 중', 'Collecting data...')}</p>
                    ) : (
                      <div className="space-y-2.5">
                        {displayTopItems.map((item) => (
                          <div key={item.rank} className="flex items-center gap-2.5">
                            <span className={`text-xs font-semibold w-4 ${item.rank === 1 ? 'text-blue-600' : 'text-slate-400'}`}>{item.rank}</span>
                            <p className="text-[13px] font-medium text-slate-800 truncate flex-1">{item.name}</p>
                            <span className="text-xs text-slate-400">{item.clicks}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* CTA */}
                <button
                  onClick={onNavigateLinks}
                  className="mt-4 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-3 md:py-3.5 text-sm md:text-[15px] font-semibold text-white hover:bg-blue-700 active:scale-[0.99] transition"
                >
                  <Plus className="h-4 w-4" /> {t('dash.addPostLinkPlain', '새로운 포스트 & 링크 등록', 'Add New Post & Link')}
                </button>

                {/* 바로가기 — 브랜드 대시보드와 같은 한 줄 카드 */}
                <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {allMenu.filter((m) => m.key !== 'dashboard').map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => go(m)}
                      onPointerEnter={m.onIntent}
                      className="group relative flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition hover:border-blue-300"
                    >
                      <m.icon className="h-5 w-5 shrink-0 text-slate-500 group-hover:text-blue-600" strokeWidth={1.8} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{m.label}</span>
                      {m.badge ? <span className="bg-blue-600 text-white text-[11px] font-semibold min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full">{m.badge > 99 ? '99+' : m.badge}</span> : <ChevronRight className="h-4 w-4 text-slate-300" />}
                    </button>
                  ))}
                </div>

                {/* AI Trend */}
                <section className="mt-8">
                  <AITrendAnalysis userName={userName} embedded />
                </section>

                {/* 어필리에이트 요약 · 할 일 */}
                {(onNavigateAffiliateStore || onNavigateMyAffiliate) && (
                  <div className="mt-6">
                    <AffiliateHomeSummary onBrowse={onNavigateAffiliateStore} onMyAffiliate={onNavigateMyAffiliate} />
                  </div>
                )}

                {/* Data Overview */}
                <div className="mt-8 mb-2">
                  <h2 className="text-base md:text-lg font-semibold text-slate-900 mb-3">{t('dash.dataOverview', '내 데이터 현황', 'My Data Overview')}</h2>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <DataCard icon={Link2} label={t('dash.productBlocks', '상품 블록', 'Product Blocks')} count={previewBlocks.length} onClick={onNavigateLinks} />
                    <DataCard icon={CalendarDays} label={t('nav.openSchedule', '오픈 일정', 'Open Schedule')} count={previewSchedule.filter((s: any) => s.isActive).length} onClick={onNavigateOpenSchedule} />
                  </div>
                </div>
              </div>
            </main>
          </ErrorBoundary>
        )}
      </div>
    </div>
  );
};

/* 아래 막대의 칸 하나 — 브랜드 대시보드와 같은 모양(선 아이콘 · 켜진 칸은 파란색).
   칸은 내용만큼만 넓히고 줄어들지 않게 두고, 이름은 한 줄로 못 박는다.
   data-nav-active 는 막대를 켜진 칸 쪽으로 끌어올 때 그 칸을 찾는 표식이다. */
const MobileNavItem: React.FC<{ icon: LucideIcon; label: string; active?: boolean; onClick?: () => void; onIntent?: () => void; badge?: number }> = ({ icon: Icon, label, active, onClick, onIntent, badge }) => (
  <button
    type="button"
    onClick={onClick}
    onPointerDown={onIntent}
    onFocus={onIntent}
    data-nav-active={active ? 'true' : undefined}
    className={`relative flex flex-col items-center justify-center gap-0.5 px-1 py-1 min-w-[56px] min-h-[44px] flex-shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`}
  >
    <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
    {badge != null && badge > 0 && (
      <span className="absolute top-0 right-2 bg-blue-600 text-white text-[10px] font-semibold min-w-[15px] h-[15px] flex items-center justify-center px-0.5 rounded-full">{badge > 99 ? '99+' : badge}</span>
    )}
    <span className={`text-[10px] whitespace-nowrap ${active ? 'font-semibold' : 'font-medium'}`}>{label}</span>
  </button>
);

/** 사이드바 메뉴 한 줄. 선 아이콘 · 보통 굵기 — 브랜드 대시보드와 같다. */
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

const StatCard: React.FC<{ id?: string; label: string; value: string; trend?: string }> = ({ id, label, value, trend }) => (
  <div id={id} className="rounded-xl border border-slate-200 bg-white p-4 md:p-5">
    <p className="text-xs md:text-[13px] font-medium text-slate-500 mb-2">{label}</p>
    <div className="flex items-end gap-2">
      <span className="text-xl md:text-[28px] leading-none font-bold text-slate-900">{value}</span>
      {trend && <span className="text-[11px] md:text-xs font-semibold text-blue-600 mb-0.5">{trend}</span>}
    </div>
  </div>
);

const DataCard: React.FC<{ icon: LucideIcon; label: string; count: number; onClick?: () => void }> = ({ icon: Icon, label, count, onClick }) => {
  const { t } = useLanguage();
  return (
    <button type="button" onClick={onClick} className="group rounded-xl border border-slate-200 bg-white p-4 md:p-5 text-left transition hover:border-blue-300">
      <Icon className="h-5 w-5 text-slate-500 group-hover:text-blue-600 mb-2" strokeWidth={1.8} />
      <p className="text-xs md:text-[13px] font-medium text-slate-500 mb-0.5">{label}</p>
      <p className="text-lg md:text-xl font-bold text-slate-900">{count}<span className="text-xs font-medium text-slate-400 ml-1">{t('common.items', '개', 'items')}</span></p>
    </button>
  );
};

export default AdminDashboard;
