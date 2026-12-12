import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { logout, getUser } from '@netlify/identity';
import type { BusinessProposal } from '../types';
import { apiService, refreshOperatorToken } from '../services/apiService';
import { affiliateStoreService } from '../services/affiliateStoreService';
import { sessionGet, sessionRemove } from '../utils/accountScope';
import { formatKRW, formatPhone } from '../utils/formatters';
import AdminInfluencersPanel from './admin/AdminInfluencersPanel';
import AdminSettlementConsole from './admin/AdminSettlementConsole';
import AdminGrowthCards from './admin/AdminGrowthCards';
import AdminOperatorOverview from './admin/AdminOperatorOverview';
import AdminCampaignApproval from './admin/AdminCampaignApproval';
import AdminManagerWorkspace from './admin/AdminManagerWorkspace';
import AdminCampaignBoard from './admin/AdminCampaignBoard';
import AdminCollabManagerConsole from './admin/AdminCollabManagerConsole';
import AdminRevenueCards from './admin/AdminRevenueCards';
import AdminCollabDirectory from './admin/AdminCollabDirectory';
import AdminInfluencerDatabase from './admin/AdminInfluencerDatabase';
import AdminManagerAccounts from './admin/AdminManagerAccounts';
import AdminLegacyUsernameTransfer from './admin/AdminLegacyUsernameTransfer';
import AdminDmQueue from './admin/AdminDmQueue';
import AdminInfluencerApplications from './admin/AdminInfluencerApplications';
import AdminBrandDeckRequests from './admin/AdminBrandDeckRequests';
import AdminListupRequests from './admin/AdminListupRequests';
import AdminInfluencerDiscovery from './admin/AdminInfluencerDiscovery';
import ContentRanking from './ContentRanking';
import AdminEnterpriseInquiries from './admin/AdminEnterpriseInquiries';
import AdminBrandMembershipGrant from './admin/AdminBrandMembershipGrant';
import AdminHikerProbe from './admin/AdminHikerProbe';
import AdminAffiliateStoreApplications from './admin/AdminAffiliateStoreApplications';
import AdminAffiliateStoreIssues from './admin/AdminAffiliateStoreIssues';
import AdminAffiliatePayouts from './admin/AdminAffiliatePayouts';
import AdminAffiliateSelections from './admin/AdminAffiliateSelections';
import AdminCreatorApplications from './admin/AdminCreatorApplications';
import AdminSalesLinks from './admin/AdminSalesLinks';
import AdminCommerceCampaigns from './admin/AdminCommerceCampaigns';
import AdminAffiliateTodo from './admin/AdminAffiliateTodo';
import { isTestProposal } from '../utils/testData';
import { AFFILIATE_MENUS_VISIBLE, CAMPAIGN_MENUS_VISIBLE } from '../utils/featureFlags';

/**
 * 운영자 대시보드 — 지금 돌아가는 서비스 중심으로 탭을 묶는다. 2026-11-29부터는 어필리에이트가
 * 주 서비스라 캠페인 탭을 숨긴다(CAMPAIGN_MENUS_VISIBLE). 아래 설명은 캠페인을 켰을 때의 묶음이다.
 *
 *   홈     — 지금 처리할 일(크리에이터 승인) · 가입 현황 · 캠페인 예산 · 진행 퍼널 · 1:1 제안
 *   캠페인 — 캠페인 승인 → 인플루언서 리스트업 → 캠페인 관리 (일이 흐르는 순서)
 *   모집   — 크리에이터 승인, 인플루언서 DB, 브랜드 매칭 지원자, 광고로 들어온 신청자, 영업 링크
 *   운영   — 회원 관리, 담당자 계정, DM 발송
 *
 * 지금 서비스는 브랜드가 캠페인 · 예산을 등록하면 픽스폴리오가 인플루언서를 리스트업하고,
 * 브랜드가 골라 인플루언서와 직접 진행 · 정산한다. 픽스폴리오는 인플루언서마다 마진을
 * 남기지 않으므로 정산·매출(마진) 화면과, 내려간 어필리에이트 · 커머스 메뉴는 숨긴다.
 * 화면 코드는 남겨 두었으므로 HIDDEN_TABS 에서 빼면 그대로 다시 보인다.
 */
// 2026-11-29: 의류 어필리에이트에 집중 — 캠페인 탭을 숨기고 어필리에이트 탭을 다시 연다
// (utils/featureFlags.ts CAMPAIGN_MENUS_VISIBLE 하나로 브랜드 · 인플루언서 화면과 함께 바뀐다).
const CAMPAIGN_MENUS_HIDDEN = !CAMPAIGN_MENUS_VISIBLE;
/** 마진 기반 순수익 카드(멤버십 / 캠페인 마진 / AI). 마진이 없는 동안 숨긴다. */
const REVENUE_CARDS_VISIBLE = false;
// 2026-12-12: 캠페인 · 어필리에이트를 각자 플래그로 숨긴다. 둘 다 켜져 있으면 둘 다 보인다
// (전에는 캠페인을 켜면 어필리에이트 탭이 같이 빠져 브랜드 입점 신청이 보이지 않았다).
const HIDDEN_TABS = new Set<string>([
  'commerce',
  'settlement',
  ...(CAMPAIGN_MENUS_HIDDEN ? ['campaigns', 'listup', 'collabs', 'directory'] : []),
  ...(AFFILIATE_MENUS_VISIBLE ? [] : ['affiliate-store', 'affiliate-selections', 'affiliate-issues', 'affiliate-payouts']),
]);

type OperatorTab =
  | 'overview'
  | 'campaigns'
  | 'listup'
  | 'collabs'
  | 'commerce'
  | 'influencerdb'
  | 'directory'
  | 'applicants'
  | 'brandleads'
  | 'listup-requests'
  | 'discovery'
  | 'content-ranking'
  | 'enterprise'
  | 'brand-membership'
  | 'hikerapi'
  | 'affiliate-store'
  | 'affiliate-issues'
  | 'affiliate-payouts'
  | 'affiliate-selections'
  | 'creator-applications'
  | 'saleslinks'
  | 'users'
  | 'managers'
  | 'dmqueue'
  | 'settlement';

type StatusFilter = 'all' | 'pending' | 'accepted' | 'rejected' | 'completed';

interface AdminStats {
  totalInfluencers: number;
  totalProposals: number;
  pending: number;
  accepted: number;
  completed: number;
  rejected: number;
}

interface SettlementSummary {
  total: number;
  scheduled: number;
  pending: number;
  completed: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
}

interface AdminNotification {
  id: string;
  type: 'proposal_accepted' | 'proposal_rejected';
  influencer_username: string;
  proposal_id: string;
  proposal_title: string;
  company_name: string;
  rejection_reason?: string;
  created_at: string;
  read: boolean;
}

interface OperatorDashboardProps {
  onLogout: () => void;
}

const OperatorDashboard: React.FC<OperatorDashboardProps> = ({ onLogout }) => {
  const [proposals, setProposals] = useState<(BusinessProposal & { _username: string })[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [settlementSummary, setSettlementSummary] = useState<SettlementSummary | null>(null);
  // /api/admin/operator-overview 집계. 전체 현황과 순수익 카드가 같은 응답을 쓴다.
  const [overview, setOverview] = useState<any | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<OperatorTab>('overview');
  // 새로고침을 누를 때마다 바뀌어 홈의 "지금 처리할 일" 건수를 다시 센다.
  const [refreshKey, setRefreshKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Operators work against real accounts by default; seed/QA data is hidden
  // until this toggle is flipped on.
  const [showTestData, setShowTestData] = useState(false);

  // Notifications
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  // Indicates the admin is authenticated and sub-panels can render.
  // The current @netlify/identity SDK does not expose access tokens to the
  // browser — auth is cookie-based via the `nf_jwt` cookie sent automatically
  // with `credentials: 'same-origin'`. Sub-panels and apiService calls work
  // off that cookie, so we only need a flag to know auth is ready.
  const [adminToken, setAdminToken] = useState<string>('');
  const [pendingStoreApplications, setPendingStoreApplications] = useState(0);
  // 커머스 캠페인에서 브랜드가 새로 선정한 지원자 수. 탭 배지로 알린다.
  const [newCommerceSelections, setNewCommerceSelections] = useState(0);
  // 어필리에이트: 브랜드가 새로 선정했는데 운영자가 아직 확인하지 않은 협업 수. 탭 배지로 알린다.
  const [newAffiliateSelections, setNewAffiliateSelections] = useState(0);

  const getToken = useCallback(async () => {
    const user = await getUser();
    const identityToken = (user as any)?.token?.access_token || '';
    if (identityToken) return identityToken;
    return sessionGet('picks_admin_token') || '';
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      let token = '';
      const user = await getUser();
      if (user) {
        token = (user as any).token?.access_token || '';
      } else {
        token = sessionGet('picks_admin_token') || '';
        if (!token) {
          setError('인증이 만료되었습니다. 다시 로그인해주세요.');
          setLoading(false);
          return;
        }
      }
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      let res = await fetch('/api/admin/proposals', {
        credentials: 'same-origin',
        headers
      });
      // 토큰이 만료됐으면 리프레시 토큰으로 한 번 갱신해 다시 시도한다.
      if ((res.status === 401 || res.status === 403) && !user) {
        const renewed = await refreshOperatorToken();
        if (renewed) {
          token = renewed;
          headers['Authorization'] = `Bearer ${renewed}`;
          res = await fetch('/api/admin/proposals', { credentials: 'same-origin', headers });
        }
      }
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setError('관리자 권한이 필요합니다.');
        } else {
          setError('데이터를 불러오는데 실패했습니다.');
        }
        setLoading(false);
        return;
      }
      const data = await res.json();
      setProposals(data.proposals || []);
      setStats(data.stats || null);

      // Mark admin as authenticated so sub-panels render. Use the bearer token
      // when available, otherwise a sentinel so the truthy gate passes — the
      // sub-panels authenticate via the `nf_jwt` cookie either way.
      setAdminToken(token || 'cookie');
      setLoading(false);
      setOverviewLoading(true);
      await Promise.all([
        (async () => {
          // Fetch notifications (server reads cookie when token is empty).
          const notifData = await apiService.getAdminNotifications(token);
          setNotifications(notifData.notifications || []);
          setUnreadCount(notifData.unreadCount || 0);
        })(),
        (async () => {
          // 전체 현황 집계(가입 계정·브랜드 매칭 지원·캠페인 예산/마진·AI 수익).
          const overviewData = await apiService.getAdminOperatorOverview(token);
          setOverview(overviewData && !overviewData.error ? overviewData : null);
          setOverviewLoading(false);
        })(),
        (async () => {
          // 정산 요약은 순수익 카드의 거래 현황과 정산 탭이 함께 쓴다.
          try {
            const settlementData = await apiService.getAdminSettlementsOverview(token);
            setSettlementSummary(settlementData.summary || null);
          } catch {
            setSettlementSummary(null);
          }
        })(),
      ]);
    } catch {
      setError('네트워크 오류가 발생했습니다.');
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  // 운영자 토큰은 1시간이면 만료된다. 40분마다, 그리고 탭으로 돌아올 때 미리 갱신해 화면을 오래 열어
  // 두어도 로그인이 풀리지 않게 한다(아이디 로그인만 해당, 이메일 로그인은 쿠키로 인증된다).
  useEffect(() => {
    let alive = true;
    let lastAt = Date.now();
    const renew = async (force = true) => {
      // 탭으로 돌아올 때는 마지막 갱신 뒤 30분이 지났을 때만 갱신한다.
      if (!force && Date.now() - lastAt < 30 * 60 * 1000) return;
      lastAt = Date.now();
      const next = await refreshOperatorToken();
      if (alive && next) setAdminToken((cur) => (cur && cur !== 'cookie' ? next : cur));
    };
    const timer = window.setInterval(() => void renew(), 40 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void renew(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // 커머스 캠페인 선정 알림. 어느 탭에 있든 배지가 보여야 하므로 화면을 열 때 한 번 세고,
  // 그 뒤로는 하루 한 번 점심(한국 시간 12시)에 다시 센다. 브랜드 선정은 하루에 몇 건이라
  // 자주 물어볼 이유가 없다. 탭을 열면 그 화면이 직접 세어 배지를 맞춘다.
  useEffect(() => {
    if (!adminToken || CAMPAIGN_MENUS_HIDDEN || HIDDEN_TABS.has('commerce')) return;
    let alive = true;
    let timer = 0;
    const load = async () => {
      const res = await apiService.getAdminCommerceCampaigns(adminToken);
      if (alive && !res.error) setNewCommerceSelections(res.newSelectedTotal || 0);
    };
    // 한국은 UTC+9 이고 서머타임이 없다 — 한국 12시는 UTC 03시다.
    const msUntilSeoulNoon = () => {
      const now = new Date();
      const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 0, 0));
      if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
      return next.getTime() - now.getTime();
    };
    const scheduleNoon = () => {
      timer = window.setTimeout(() => {
        void load();
        scheduleNoon();
      }, msUntilSeoulNoon());
    };
    void load();
    scheduleNoon();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [adminToken]);

  // 어필리에이트 새 선정 배지. 담당자가 바로 조율해야 하므로 화면을 열 때 세고 5분마다 다시 센다(숫자만 받는 가벼운 조회).
  useEffect(() => {
    if (!adminToken) return;
    let alive = true;
    const load = async () => {
      const res = await affiliateStoreService.selectionsNewCount(adminToken);
      if (alive && !res.error) setNewAffiliateSelections(res.newCount || 0);
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 5 * 60 * 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [adminToken]);

  // 브랜드 입점 심사 대기 배지. 승인해야 브랜드가 메뉴를 쓸 수 있으므로 화면을 열 때 세고 5분마다 다시 센다.
  useEffect(() => {
    if (!adminToken || HIDDEN_TABS.has('affiliate-store')) return;
    let alive = true;
    const load = async () => {
      const res = await affiliateStoreService.listApplications(adminToken);
      if (alive && !res.error) setPendingStoreApplications((res.applications || []).filter((a) => a.status === 'pending').length);
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 5 * 60 * 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [adminToken, activeTab]);

  const handleLogout = async () => {
    try { await logout(); } catch { /* ignore */ }
    sessionRemove('picks_admin_token');
    sessionRemove('picks_admin_refresh');
    onLogout();
  };

  const handleMarkAllRead = async () => {
    const token = await getToken();
    const saved = await apiService.markNotificationsRead(token, undefined, true);
    if (!saved) return;
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    setUnreadCount(0);
  };

  const filteredProposals = useMemo(() => {
    let filtered = proposals;
    if (!showTestData) {
      filtered = filtered.filter(p => !isTestProposal(p));
    }
    if (statusFilter !== 'all') {
      filtered = filtered.filter(p => p.status === statusFilter);
    }
    return filtered;
  }, [proposals, statusFilter, showTestData]);

  const hiddenTestCount = useMemo(
    () => proposals.filter(p => isTestProposal(p)).length,
    [proposals]
  );

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  };

  const formatFee = (fee: number) => formatKRW(fee);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <span className="px-2 py-0.5 bg-amber-100 text-amber-700 text-[12px] font-black rounded-lg">대기중</span>;
      case 'accepted':
        return <span className="px-2 py-0.5 bg-green-100 text-green-700 text-[12px] font-black rounded-lg">수락됨</span>;
      case 'rejected':
        return <span className="px-2 py-0.5 bg-red-100 text-red-700 text-[12px] font-black rounded-lg">거절됨</span>;
      case 'completed':
        return <span className="px-2 py-0.5 bg-blue-100 text-blue-700 text-[12px] font-black rounded-lg">완료</span>;
      default:
        return null;
    }
  };

  const getDaysLeft = (endDate: string) => {
    if (!endDate) return null;
    const diff = Math.ceil((new Date(endDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (diff < 0) return <span className="text-red-500 font-black text-[12px]">마감됨</span>;
    if (diff === 0) return <span className="text-red-500 font-black text-[12px]">D-Day</span>;
    if (diff <= 3) return <span className="text-orange-500 font-black text-[12px]">D-{diff}</span>;
    return <span className="text-slate-400 font-bold text-[12px]">D-{diff}</span>;
  };

  const formatTimeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return '방금 전';
    if (mins < 60) return `${mins}분 전`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}시간 전`;
    const days = Math.floor(hours / 24);
    return `${days}일 전`;
  };

  // 탭 묶음. 배지는 "지금 손이 필요한 건수"만 붙인다 — 모든 탭에 숫자를 붙이면
  // 급한 것이 무엇인지 다시 알 수 없게 된다.
  const pendingCampaigns = overview?.campaigns?.pendingApproval || 0;
  const pendingDirectory = overview?.directory?.influencer?.pending || 0;
  const allNavGroups: { group: string; tabs: { key: OperatorTab; label: string; badge?: number }[] }[] = [
    { group: '홈', tabs: [{ key: 'overview', label: '홈 · 할 일' }] },
    {
      // 일이 흐르는 순서: 인플루언서 · 브랜드 승인 → 선정되면 담당자 조율 → 주문 사고 처리 → 지급.
      // 어필리에이트를 숨긴 동안에는 이 묶음이 통째로 빠진다(크리에이터 승인은 모집으로 옮겼다).
      group: '어필리에이트',
      tabs: [
        // 어필리에이트가 주 서비스인 동안에는 크리에이터 승인이 이 흐름의 1번이다.
        ...(CAMPAIGN_MENUS_HIDDEN ? [{ key: 'creator-applications' as OperatorTab, label: '1. 크리에이터 명단' }] : []),
        { key: 'affiliate-store', label: '2. 브랜드 입점 신청', badge: pendingStoreApplications },
        { key: 'affiliate-selections', label: '3. 협업 조율', badge: newAffiliateSelections },
        { key: 'affiliate-issues', label: '4. 취소·반품' },
        { key: 'affiliate-payouts', label: '5. 정산 지급' },
      ],
    },
    {
      group: '캠페인',
      tabs: [
        { key: 'campaigns', label: '1. 캠페인 승인', badge: pendingCampaigns },
        { key: 'listup-requests', label: '리스트업 요청' },
        { key: 'listup', label: '2. 인플루언서 리스트업' },
        { key: 'collabs', label: '3. 캠페인 관리' },
        { key: 'commerce', label: '커머스 캠페인', badge: newCommerceSelections },
      ],
    },
    {
      group: '모집',
      tabs: [
        ...(CAMPAIGN_MENUS_HIDDEN ? [] : [{ key: 'creator-applications' as OperatorTab, label: '크리에이터 승인' }]),
        { key: 'discovery', label: '인플루언서 순위' },
        { key: 'content-ranking', label: '콘텐츠 랭킹' },
        { key: 'influencerdb', label: '인플루언서 DB' },
        { key: 'applicants', label: '인플루언서 지원자' },
        { key: 'brandleads', label: '브랜드 신청자' },
        { key: 'enterprise', label: '엔터프라이즈 문의' },
        { key: 'directory', label: '브랜드 매칭 지원자', badge: pendingDirectory },
        { key: 'saleslinks', label: '브랜드 영업 링크' },
      ],
    },
    {
      group: '운영',
      tabs: [
        { key: 'users', label: '회원 관리' },
        { key: 'brand-membership', label: '브랜드 멤버십 부여' },
        { key: 'hikerapi', label: 'HikerAPI 테스트' },
        { key: 'managers', label: '담당자 계정' },
        { key: 'dmqueue', label: 'DM 발송' },
        { key: 'settlement', label: '정산·매출' },
      ],
    },
  ];
  const navGroups = allNavGroups
    .map((g) => ({ ...g, tabs: g.tabs.filter((t) => !HIDDEN_TABS.has(t.key)) }))
    .filter((g) => g.tabs.length > 0);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-3 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-slate-400 font-bold text-sm">데이터를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg border border-red-100 p-8 max-w-md w-full text-center">
          <p className="text-red-500 font-bold mb-4">{error}</p>
          <div className="flex gap-3 justify-center">
            <button onClick={fetchData} className="bg-slate-200 text-slate-900 px-6 py-2.5 rounded-xl font-black text-sm">
              다시 시도
            </button>
            <button onClick={handleLogout} className="bg-slate-900 text-white px-6 py-2.5 rounded-xl font-black text-sm">
              다시 로그인
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-100 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-slate-900 rounded-xl flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </div>
            <div>
              <h1 className="text-lg font-black text-slate-900">PICKS Control Tower</h1>
              <p className="text-[12px] font-bold text-slate-400 uppercase tracking-widest">Business Command Center</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative px-3 py-2 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-all"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-[12px] font-black rounded-full flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {/* Notifications Dropdown */}
              {showNotifications && (
                <div className="absolute right-0 top-12 w-96 bg-white rounded-2xl border border-slate-100 shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                    <h4 className="font-black text-slate-900 text-sm">알림</h4>
                    {unreadCount > 0 && (
                      <button onClick={handleMarkAllRead} className="text-[12px] font-bold text-blue-600 hover:underline">
                        모두 읽음
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-50">
                    {notifications.length === 0 ? (
                      <div className="p-8 text-center">
                        <p className="text-slate-400 text-sm font-bold">알림이 없습니다</p>
                      </div>
                    ) : (
                      notifications.slice(0, 20).map(notif => (
                        <div key={notif.id} className={`p-3 ${!notif.read ? 'bg-blue-50/50' : ''}`}>
                          <div className="flex items-start gap-2">
                            <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${notif.type === 'proposal_accepted' ? 'bg-green-500' : 'bg-red-500'}`} />
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-bold text-slate-700">
                                <span className="font-black text-slate-900">@{notif.influencer_username}</span>
                                {notif.type === 'proposal_accepted' ? '님이 제안을 수락했습니다' : '님이 제안을 거절했습니다'}
                              </p>
                              <p className="text-[12px] font-bold text-slate-400 truncate mt-0.5">
                                {notif.company_name} - {notif.proposal_title}
                              </p>
                              {notif.type === 'proposal_rejected' && notif.rejection_reason && (
                                <p className="text-[12px] font-bold text-red-500 mt-1 bg-red-50 px-2 py-1 rounded-lg">
                                  사유: {notif.rejection_reason}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-300 font-bold mt-1">{formatTimeAgo(notif.created_at)}</p>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => { setRefreshKey((k) => k + 1); fetchData(); }}
              className="px-3 py-2 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-all"
            >
              새로고침
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2 bg-red-50 text-red-500 rounded-xl text-xs font-black hover:bg-red-100 transition-all"
            >
              로그아웃
            </button>
          </div>
        </div>
      </header>

      <div className={`mx-auto px-4 md:px-8 py-6 ${activeTab === 'listup' || activeTab === 'commerce' ? 'max-w-[1560px]' : 'max-w-7xl'}`}>
        {/* Tab Navigation — 일하는 순서대로 묶어 둔다. */}
        <div className="flex items-center gap-3 mb-6 flex-wrap">
          {navGroups.map((group, gi) => (
            <React.Fragment key={group.group}>
              {gi > 0 && <div className="hidden md:block w-px h-8 bg-slate-200" />}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-black text-slate-300 uppercase tracking-widest mr-0.5">{group.group}</span>
                {group.tabs.map(tab => (
                  <button
                    key={tab.key}
                    onClick={() => { setActiveTab(tab.key); setStatusFilter('all'); setExpandedId(null); }}
                    className={`px-3.5 py-2 rounded-xl font-black text-[13px] transition-all flex items-center gap-1.5 ${
                      activeTab === tab.key
                        ? 'bg-slate-900 text-white shadow-lg'
                        : 'bg-white text-slate-400 border border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {tab.label}
                    {!!tab.badge && tab.badge > 0 && (
                      <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-black ${
                        activeTab === tab.key ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-600'
                      }`}>
                        {tab.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </React.Fragment>
          ))}
        </div>

        {/* 전체 현황 */}
        {activeTab === 'dmqueue' && adminToken && <AdminDmQueue token={adminToken} />}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* 지금 처리할 일 — 크리에이터 승인 대기. 누르면 그 탭으로 간다. 어필리에이트 칸은 숨긴다. */}
            {adminToken && (
              <AdminAffiliateTodo
                token={adminToken}
                refreshKey={refreshKey}
                keys={CAMPAIGN_MENUS_HIDDEN ? undefined : ['creator-applications']}
                title={CAMPAIGN_MENUS_HIDDEN ? undefined : '지금 처리할 일'}
                onNavigate={(tab) => setActiveTab(tab)}
              />
            )}

            <AdminOperatorOverview
              data={overview}
              loading={overviewLoading}
              onNavigate={(tab) => setActiveTab(tab as OperatorTab)}
              accountsOnly={CAMPAIGN_MENUS_HIDDEN}
            />

            {/* 순수익 — 멤버십 / 캠페인 마진 / AI (캠페인이 내려간 동안은 숨긴다) */}
            {adminToken && REVENUE_CARDS_VISIBLE && (
              <AdminRevenueCards token={adminToken} settlementSummary={settlementSummary} overview={overview} />
            )}

            {/* 활동 지표 */}
            {adminToken && <AdminGrowthCards token={adminToken} />}

            {/* 1:1 다이렉트 제안 — 광고주가 특정 인플루언서에게 직접 보낸 제안 */}
            <div className="space-y-3">
              <div className="flex items-end justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-sm font-black text-slate-900">1:1 다이렉트 제안</h3>
                  <p className="text-[12px] font-bold text-slate-400 mt-0.5">
                    광고주가 특정 인플루언서에게 직접 보낸 제안입니다.
                  </p>
                </div>
                {hiddenTestCount > 0 && (
                  <button
                    onClick={() => setShowTestData(v => !v)}
                    className={`px-2.5 py-1.5 rounded-lg text-[12px] font-black transition-all ${
                      showTestData ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                    title="testuser, 더미 제안 등 운영과 무관한 데이터를 숨기거나 표시합니다."
                  >
                    {showTestData ? `테스트 데이터 표시중 (${hiddenTestCount})` : `테스트 데이터 ${hiddenTestCount}건 숨김`}
                  </button>
                )}
              </div>

              {stats && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { key: 'all' as StatusFilter, label: '전체', count: stats.totalProposals },
                    { key: 'pending' as StatusFilter, label: '대기중', count: stats.pending },
                    { key: 'accepted' as StatusFilter, label: '수락됨', count: stats.accepted },
                    { key: 'rejected' as StatusFilter, label: '거절됨', count: stats.rejected },
                    { key: 'completed' as StatusFilter, label: '완료', count: stats.completed },
                  ].map(f => (
                    <button
                      key={f.key}
                      onClick={() => setStatusFilter(f.key)}
                      className={`px-3 py-1.5 rounded-lg font-black text-[12.5px] transition-all flex items-center gap-1.5 ${
                        statusFilter === f.key
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-400 border border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {f.label}
                      <span className={`px-1.5 py-0.5 rounded text-[11px] ${
                        statusFilter === f.key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                      }`}>
                        {f.count}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                <div className="hidden md:grid grid-cols-12 gap-2 px-4 py-2.5 border-b border-slate-100 bg-slate-50/50">
                  <div className="col-span-2 text-[11px] font-black text-slate-400 uppercase tracking-widest">광고주</div>
                  <div className="col-span-3 text-[11px] font-black text-slate-400 uppercase tracking-widest">제안 내용</div>
                  <div className="col-span-3 text-[11px] font-black text-slate-400 uppercase tracking-widest">대상 인플루언서</div>
                  <div className="col-span-2 text-[11px] font-black text-slate-400 uppercase tracking-widest">금액 / 기간</div>
                  <div className="col-span-2 text-[11px] font-black text-slate-400 uppercase tracking-widest">상태</div>
                </div>

                <div className="divide-y divide-slate-50">
                  {filteredProposals.length === 0 ? (
                    <div className="p-10 text-center">
                      <p className="text-slate-400 font-bold text-sm">해당 상태의 제안이 없습니다.</p>
                    </div>
                  ) : (
                    filteredProposals.map(proposal => (
                      <div key={proposal.id}>
                        {/* Desktop: 한 줄 */}
                        <div
                          className="hidden md:grid grid-cols-12 gap-2 px-4 py-2.5 items-center hover:bg-slate-50/50 transition-all cursor-pointer"
                          onClick={() => setExpandedId(expandedId === proposal.id ? null : proposal.id)}
                        >
                          <div className="col-span-2 min-w-0">
                            <p className="font-black text-slate-900 text-[12px] truncate">{proposal.company_name}</p>
                            <p className="text-[12px] font-bold text-slate-400 truncate">{proposal.contact_person}</p>
                          </div>
                          <div className="col-span-3 min-w-0">
                            <p className="font-bold text-slate-700 text-[12px] truncate">{proposal.title}</p>
                            <p className="text-[12px] font-bold text-slate-300 truncate">
                              {proposal.category} · {proposal.content?.slice(0, 40)}{(proposal.content?.length || 0) > 40 ? '...' : ''}
                            </p>
                          </div>
                          <div className="col-span-3 min-w-0">
                            <p className="font-black text-blue-600 text-[12.5px] truncate">@{proposal._username}</p>
                            <p className="text-[12px] font-bold text-slate-400 truncate">
                              {proposal.contact_email}{proposal.contact_phone ? ` · ${formatPhone(proposal.contact_phone)}` : ''}
                            </p>
                          </div>
                          <div className="col-span-2">
                            <p className="font-black text-blue-600 text-[12px]">{formatFee(proposal.fee)}</p>
                            <p className="text-[11px] font-bold text-slate-300">
                              {formatDate(proposal.start_date)} ~ {formatDate(proposal.end_date)}
                            </p>
                          </div>
                          <div className="col-span-2 flex items-center gap-2">
                            {getStatusBadge(proposal.status)}
                            {getDaysLeft(proposal.end_date)}
                          </div>
                        </div>

                        {/* Mobile: 카드 */}
                        <div
                          className="md:hidden p-4 hover:bg-slate-50/50 transition-all cursor-pointer"
                          onClick={() => setExpandedId(expandedId === proposal.id ? null : proposal.id)}
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5">
                                {getStatusBadge(proposal.status)}
                                <span className="text-[12px] font-bold text-slate-300">@{proposal._username}</span>
                                {getDaysLeft(proposal.end_date)}
                              </div>
                              <p className="font-bold text-slate-900 text-sm truncate">{proposal.title}</p>
                              <p className="text-[12px] font-bold text-slate-400">{proposal.company_name} · {proposal.contact_person}</p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-black text-blue-600 text-sm">{formatFee(proposal.fee)}</p>
                            </div>
                          </div>
                        </div>

                        {/* 상세 */}
                        {expandedId === proposal.id && (
                          <div className="px-4 pb-4 border-t border-slate-100 pt-3 space-y-3 animate-in fade-in duration-200">
                            <p className="text-[13px] text-slate-600 font-medium whitespace-pre-wrap">{proposal.content}</p>
                            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                              {[
                                { k: '회사명', v: proposal.company_name },
                                { k: '담당자', v: proposal.contact_person },
                                { k: '인플루언서', v: `@${proposal._username}` },
                                { k: '이메일', v: proposal.contact_email },
                                { k: '연락처', v: formatPhone(proposal.contact_phone) || '-' },
                                { k: '카테고리', v: proposal.category },
                                { k: '접수일', v: formatDate(proposal.created_at) },
                              ].map(item => (
                                <div key={item.k} className="bg-slate-50 rounded-lg p-2.5">
                                  <p className="text-[11px] font-black text-slate-400">{item.k}</p>
                                  <p className="text-[12.5px] font-bold text-slate-900 truncate">{item.v}</p>
                                </div>
                              ))}
                            </div>
                            {proposal.revenue_share != null && proposal.revenue_share > 0 && (
                              <p className="text-xs font-bold text-slate-500">수익 배분: {proposal.revenue_share}%</p>
                            )}
                            {proposal.reference_links && proposal.reference_links.length > 0 && (
                              <div>
                                <p className="text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1.5">레퍼런스 링크</p>
                                <div className="space-y-1">
                                  {proposal.reference_links.map((link, idx) => (
                                    <a
                                      key={idx}
                                      href={link}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block text-xs text-blue-600 font-bold hover:underline truncate"
                                    >
                                      {link}
                                    </a>
                                  ))}
                                </div>
                              </div>
                            )}
                            {proposal.attachments && proposal.attachments.length > 0 && (
                              <div>
                                <p className="text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1.5">첨부 파일</p>
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                                  {proposal.attachments.map((url, idx) => {
                                    const ext = url.split('.').pop()?.toLowerCase() || '';
                                    const isImage = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext);
                                    const fileLabel: Record<string, string> = {
                                      pdf: 'PDF', doc: 'DOC', docx: 'DOCX', xls: 'XLS', xlsx: 'XLSX',
                                      ppt: 'PPT', pptx: 'PPTX', txt: 'TXT', zip: 'ZIP',
                                    };
                                    return (
                                      <a key={idx} href={url} target="_blank" rel="noopener noreferrer" className="block">
                                        {isImage ? (
                                          <img
                                            src={url}
                                            alt={`첨부 ${idx + 1}`}
                                            className="w-full h-24 object-cover rounded-lg border border-slate-200 hover:border-blue-400 transition-all"
                                          />
                                        ) : (
                                          <div className="w-full h-24 rounded-lg border border-slate-200 bg-slate-50 hover:border-blue-400 transition-all flex flex-col items-center justify-center gap-1">
                                            <span className="text-lg">
                                              {ext === 'pdf' ? '📄' : ['doc', 'docx'].includes(ext) ? '📝' : ['xls', 'xlsx'].includes(ext) ? '📊' : ['ppt', 'pptx'].includes(ext) ? '📑' : ext === 'zip' ? '📦' : '📎'}
                                            </span>
                                            <span className="text-[12px] font-black text-slate-500">{fileLabel[ext] || ext.toUpperCase()}</span>
                                          </div>
                                        )}
                                      </a>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            {proposal.status === 'rejected' && proposal.rejection_reason && (
                              <div className="bg-red-50 border border-red-100 rounded-xl p-3">
                                <p className="text-[12px] font-black text-red-400 uppercase tracking-widest mb-1">거절 사유</p>
                                <p className="text-[13px] text-red-700 font-medium">{proposal.rejection_reason}</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 1. 캠페인 승인 */}
        {activeTab === 'campaigns' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="캠페인 승인 · 공개 모집형 캠페인 심사"
                  body="광고주가 등록한 공개 모집 캠페인을 노출 전에 승인/거절합니다. 한 줄에 브랜드·단가·예산·모집·기간·담당자가 모두 보이며, 설명과 지원 조건은 '상세'를 눌러 확인합니다."
                />
                <AdminCampaignApproval token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 캠페인 승인 관리가 표시됩니다." />
        )}

        {/* 2. 인플루언서 리스트업 */}
        {activeTab === 'listup' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="인플루언서 배정 · 진행 · 담당자 화면과 같은 작업대"
                  body="담당자 대시보드와 같은 화면입니다. 캠페인을 맡고, 지원자와 등록 인플루언서 풀에서 후보를 명단에 올려 단가를 정하고, 브랜드가 고른 후보에게 제안해 협업을 시작합니다. 시작된 협업의 진행 · 검수 · 인사이트 · 정산도 캠페인 안에서 그대로 처리합니다."
                />
                <AdminManagerWorkspace />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 인플루언서 리스트업이 표시됩니다." />
        )}

        {/* 3. 캠페인 관리 */}
        {activeTab === 'collabs' && (
          adminToken
            ? (
              <div className="space-y-5">
                <TabIntro
                  title="캠페인 관리 · 전체 진행과 담당자 배정"
                  body="모든 캠페인이 어느 단계에서 멈춰 있고 누가 맡고 있는지 한 표로 봅니다. 담당자를 바로 바꿀 수 있고, 아래 협업 콘솔에서는 조건 확정·제출물 검수·정산 예약을 처리합니다."
                />
                <AdminCampaignBoard token={adminToken} />
                <div className="pt-1">
                  <h3 className="text-sm font-black text-slate-900 mb-2">선정 인플루언서 협업 관리</h3>
                  <AdminCollabManagerConsole token={adminToken} />
                </div>
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 캠페인 관리가 표시됩니다." />
        )}

        {/* 커머스 캠페인 — 지원 없이 리스트업만 받는 캠페인을 인플루언서 캠페인 메뉴 모양으로 */}
        {activeTab === 'commerce' && (
          adminToken
            ? <AdminCommerceCampaigns token={adminToken} onNewCountChange={setNewCommerceSelections} />
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 커머스 캠페인이 표시됩니다." />
        )}

        {/* 인플루언서 DB */}
        {activeTab === 'influencerdb' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="인플루언서 DB · 카테고리 · 팔로워 · 인사이트"
                  body="픽스폴리오에 등록된 인플루언서를 한 표로 정리해 둡니다. 인플루언서가 브랜드 매칭 등록에서 직접 고른 분야로 추린 뒤, 팔로워 많은 순과 인사이트 좋은 순으로 나란히 볼 수 있습니다. 인사이트는 조회율·반응률·최근 릴스 동향을 합친 점수로, 팔로워 규모와 무관하게 콘텐츠 성과만 봅니다."
                />
                <AdminInfluencerDatabase token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 인플루언서 DB가 표시됩니다." />
        )}

        {/* 브랜드 매칭 지원자 */}
        {activeTab === 'directory' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="브랜드 매칭 지원자 · 인플루언서 채널 검토"
                  body="브랜드 매칭 받기에 지원한 인플루언서를 지원자가 직접 고른 분야별로, 그리고 팔로워 구간별로 확인합니다. 팔로워 많은 순과 인사이트(조회율·반응률·릴스 동향) 좋은 순으로 정렬을 바꿔 볼 수 있고, 연결된 Instagram Meta 계정에서 팔로워·팔로잉과 최근 릴스 성과를 갱신해 검토할 수 있습니다."
                />
                <AdminCollabDirectory token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 지원자 목록이 표시됩니다." />
        )}

        {/* 브랜드 영업 링크 */}
        {activeTab === 'saleslinks' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="브랜드 영업 링크 · 인플루언서 제안 명단"
                  body="브랜드에게 보낼 인플루언서 명단을 링크로 만듭니다. 브랜드 매칭 등록자를 골라 넣거나, 등록하지 않은 계정도 인스타 프로필 링크만 넣으면 팔로워·팔로잉·최근 릴스 3편을 불러옵니다. 원가에 마진을 붙인 제안 단가만 브랜드에게 보이고, 원가와 메모는 운영자만 봅니다."
                />
                <AdminSalesLinks token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 영업 링크가 표시됩니다." />
        )}

        {/* 인플루언서 지원자 (광고 모집 설문) */}
        {activeTab === 'applicants' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="인플루언서 지원자 · 광고 모집 설문"
                  body="광고로 연결되는 지원 페이지(/influencer-apply)에 남겨진 성함 · 연락처 · 인스타그램 프로필입니다. 직접 연락한 뒤 상태를 '연락함' 또는 '완료'로 바꾸고 통화 메모를 남겨 두면, 아직 연락하지 못한 지원자만 추려 볼 수 있습니다."
                />
                <AdminInfluencerApplications token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 지원자 목록이 표시됩니다." />
        )}

        {/* 브랜드 신청자 (메타 광고 서비스 소개서 신청) */}
        {activeTab === 'affiliate-store' && adminToken && <AdminAffiliateStoreApplications token={adminToken} />}
        {activeTab === 'affiliate-issues' && adminToken && <AdminAffiliateStoreIssues token={adminToken} />}
        {activeTab === 'affiliate-payouts' && adminToken && <AdminAffiliatePayouts token={adminToken} />}
        {activeTab === 'affiliate-selections' && adminToken && <AdminAffiliateSelections token={adminToken} onNewCountChange={setNewAffiliateSelections} />}
        {activeTab === 'creator-applications' && adminToken && <AdminCreatorApplications token={adminToken} />}
        {activeTab === 'listup-requests' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="인플루언서 리스트업 요청"
                  body="브랜드가 캠페인 상세에서 보낸 리스트업 요청입니다. 카드의 '리스트업하기'를 누르면 바로 그 캠페인 작업대가 열리고, 가입한 인플루언서를 검색해 명단에 올리면 브랜드 화면의 '픽스폴리오 리스트업' 칸에 나타납니다."
                />
                <AdminListupRequests token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 요청 목록이 표시됩니다." />
        )}

        {activeTab === 'discovery' && (
          adminToken
            ? (
              <AdminInfluencerDiscovery token={adminToken} />
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 표시됩니다." />
        )}

        {activeTab === 'content-ranking' && (
          adminToken
            ? <ContentRanking token={adminToken} />
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 표시됩니다." />
        )}

        {activeTab === 'brandleads' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="브랜드 신청자 · 서비스 소개서 신청"
                  body="메타 광고로 연결되는 신청 페이지(/brand-deck)에 남겨진 회사명 · 담당자 · 연락처 · 직책 · 이메일입니다. 소개서를 보낸 뒤 상태를 '소개서 발송' 또는 '완료'로 바꾸고 상담 메모를 남겨 두면, 아직 대응하지 못한 브랜드만 추려 볼 수 있습니다."
                />
                <AdminBrandDeckRequests token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 신청자 목록이 표시됩니다." />
        )}

        {activeTab === 'brand-membership' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="브랜드 멤버십 부여"
                  body="결제 없이 스타트 · 브랜드를 켜거나 끄고, 엔터프라이즈로 협의한 별도 한도를 넣습니다. 테스트 계정 · 엔터프라이즈 계약 · 보상에 씁니다."
                />
                <AdminBrandMembershipGrant token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 쓸 수 있어요." />
        )}

        {activeTab === 'hikerapi' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="HikerAPI 테스트"
                  body="해시태그 · 키워드 · 비슷한 계정 · 프로필을 HikerAPI 로 몇 번만 불러서, 무엇을 얼마나 주는지와 우리 DB에 없는 새 계정 수를 봅니다. 해시태그는 같은 해시태그의 최근 Apify 수집과도 비교해요. 누를 때마다 HikerAPI 가 1~2회 과금됩니다."
                />
                <AdminHikerProbe token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 쓸 수 있어요." />
        )}

        {activeTab === 'enterprise' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="엔터프라이즈 문의"
                  body="브랜드 멤버십 화면의 '엔터프라이즈 문의하기'로 남겨진 회사명 · 담당자 · 연락처 · 이메일 · 문의 내용입니다. 연락한 뒤 상태를 '연락함' 또는 '완료'로 바꾸고 상담 메모를 남겨 두면, 아직 연락하지 못한 문의만 추려 볼 수 있습니다."
                />
                <AdminEnterpriseInquiries token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 문의 목록이 표시됩니다." />
        )}

        {/* 회원 관리 */}
        {activeTab === 'users' && (
          adminToken
            ? <><AdminLegacyUsernameTransfer token={adminToken} /><AdminInfluencersPanel token={adminToken} /></>
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 인플루언서 데이터가 표시됩니다." />
        )}

        {/* 담당자 계정 */}
        {activeTab === 'managers' && (
          adminToken
            ? <AdminManagerAccounts token={adminToken} />
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 담당자 목록이 표시됩니다." />
        )}

        {/* 정산·매출 */}
        {activeTab === 'settlement' && (
          adminToken
            ? (
              <div className="space-y-4">
                <TabIntro
                  title="정산·매출 · 세 수익원의 순수익"
                  body="멤버십 구독료, 캠페인 마진(브랜드 제시가 − 인플루언서 단가), AI 사용 순수익을 나눠 봅니다. 아래 정산 콘솔에서 인플루언서 지급 예약과 완료 처리를 합니다."
                />
                <AdminRevenueCards token={adminToken} settlementSummary={settlementSummary} overview={overview} />
                <AdminSettlementConsole token={adminToken} />
              </div>
            )
            : <EmptyTabState message="아직 데이터가 없습니다." subMessage="관리자 인증이 완료되면 정산 데이터가 표시됩니다." />
        )}

      </div>

      {/* Click outside to close notifications */}
      {showNotifications && (
        <div className="fixed inset-0 z-40" onClick={() => setShowNotifications(false)} />
      )}
    </div>
  );
};

const EmptyTabState: React.FC<{ message: string; subMessage?: string }> = ({ message, subMessage }) => (
  <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-12 text-center">
    <p className="text-slate-400 font-bold text-sm">{message}</p>
    {subMessage && <p className="text-slate-300 font-bold text-xs mt-1">{subMessage}</p>}
  </div>
);

// 탭 상단 설명. 겹쳐 보이는 화면(캠페인 승인 vs 리스트업 vs 캠페인 관리)이
// 각각 무엇을 하는 곳인지 한 문장으로 구분해 준다.
const TabIntro: React.FC<{ title: string; body: string; tone?: 'blue' | 'amber' }> = ({ title, body, tone = 'blue' }) => {
  const palette = tone === 'amber'
    ? 'bg-amber-50/70 border-amber-100'
    : 'bg-blue-50/60 border-blue-100';
  return (
    <div className={`${palette} border rounded-2xl px-4 py-3`}>
      <p className="text-xs font-black text-slate-800">{title}</p>
      <p className="text-[12.5px] font-bold text-slate-500 leading-relaxed mt-0.5">{body}</p>
    </div>
  );
};

export default OperatorDashboard;
