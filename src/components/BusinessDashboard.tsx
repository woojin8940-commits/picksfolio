import React, { useState, useEffect, useMemo } from 'react';
import type { BusinessProposal } from '../types';
import { apiService } from '../services/apiService';
import { formatKRW, formatPhone } from '../utils/formatters';
import { isPastDeadline } from '../utils/campaignRecruit';
import { useLanguage } from '../contexts/LanguageContext';
import { useCloseOnBack } from '../hooks/useCloseOnBack';
import { copyText } from '../utils/clipboard';

interface BusinessDashboardProps {
  userName: string;
}

type SortMode = 'latest' | 'deadline' | 'fee';
type TabCategory = '광고' | '커머스';
type StatusFilter = 'all' | 'pending' | 'accepted' | 'rejected' | 'completed';

const proposalCacheKey = (username: string) => `picks_business_dashboard_${(username || '').toLowerCase()}`;

const readProposalCache = (username: string): BusinessProposal[] => {
  try {
    const raw = localStorage.getItem(proposalCacheKey(username));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(item => item && typeof item === 'object') as BusinessProposal[] : [];
  } catch {
    return [];
  }
};

const writeProposalCache = (username: string, proposals: BusinessProposal[]): void => {
  try { localStorage.setItem(proposalCacheKey(username), JSON.stringify(proposals)); } catch {}
};

// 수락할 때 브랜드에게 넘기는 연락처. 다음 수락 때 다시 쓰지 않도록 이 기기에만
// 기억해 두고, 매번 창에서 확인을 받은 뒤에 보낸다.
const shareContactKey = (username: string) => `picks_share_contact_${(username || '').toLowerCase()}`;

const readShareContact = (username: string): { kakaoId: string; phone: string } => {
  try {
    const parsed = JSON.parse(localStorage.getItem(shareContactKey(username)) || '{}');
    return { kakaoId: String(parsed?.kakaoId || ''), phone: String(parsed?.phone || '') };
  } catch {
    return { kakaoId: '', phone: '' };
  }
};

const isValidPhone = (raw: string) => /^01\d{8,9}$/.test(raw.replace(/\D/g, ''));

const REJECTION_PRESETS_KO = [
  '제안 단가가 낮아요',
  '진행 일정이 맞지 않아요',
  '카테고리가 맞지 않아요',
  '브랜드 컨셉이 맞지 않아요',
  '지금은 일정이 바빠요',
  '경쟁사와 진행 중이에요',
];

const REJECTION_PRESETS_EN = [
  'Proposed fee is too low',
  'Schedule conflict',
  'Category mismatch',
  'Brand concept mismatch',
  'Currently busy schedule',
  'Working with a competitor',
];

const BusinessDashboard: React.FC<BusinessDashboardProps> = ({ userName }) => {
  const { language } = useLanguage();
  const isEn = language === 'en';

  const rejectionPresets = isEn ? REJECTION_PRESETS_EN : REJECTION_PRESETS_KO;
  const cachedProposals = useMemo(() => readProposalCache(userName), [userName]);

  const [proposals, setProposals] = useState<BusinessProposal[]>(() => cachedProposals);
  const [loading, setLoading] = useState(() => cachedProposals.length === 0);
  const [activeTab, setActiveTab] = useState<TabCategory>('광고');
  const [sortMode, setSortMode] = useState<SortMode>('latest');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  // 거절 사유 창도 뒤로가기로 닫힌다.
  useCloseOnBack(!!rejectingId, () => { setRejectingId(null); setRejectionReason(''); });
  const [rejectionReason, setRejectionReason] = useState('');
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [shareKakaoId, setShareKakaoId] = useState('');
  const [sharePhone, setSharePhone] = useState('');
  const [shareConsent, setShareConsent] = useState(false);
  useCloseOnBack(!!acceptingId, () => setAcceptingId(null));

  const fetchProposals = async () => {
    if (proposals.length === 0) setLoading(true);
    const data = await apiService.getProposals(userName);
    setProposals(data);
    writeProposalCache(userName, data);
    setLoading(false);
  };

  useEffect(() => {
    fetchProposals();
  }, [userName]);

  const handleStatusUpdate = async (
    proposalId: string,
    status: 'accepted' | 'rejected',
    rejectionReasonText?: string,
    contact?: { kakaoId: string; phone: string },
  ) => {
    setUpdatingId(proposalId);
    const success = await apiService.updateProposalStatus(userName, proposalId, status, rejectionReasonText, contact);
    if (success) {
      const now = new Date().toISOString();
      setProposals(prev => {
        const next = prev.map(p => p.id === proposalId ? {
          ...p,
          status,
          rejection_reason: rejectionReasonText,
          updated_at: now,
          ...(contact ? { influencer_kakao_id: contact.kakaoId, influencer_phone: contact.phone, contact_shared_at: now } : {}),
        } : p);
        writeProposalCache(userName, next);
        return next;
      });
      if (contact) {
        try { localStorage.setItem(shareContactKey(userName), JSON.stringify(contact)); } catch {}
      }
      setRejectingId(null);
      setRejectionReason('');
      setAcceptingId(null);
    } else {
      alert(isEn ? 'Failed to update status.' : '상태 업데이트에 실패했습니다.');
    }
    setUpdatingId(null);
  };

  const handleAcceptClick = (proposalId: string) => {
    const saved = readShareContact(userName);
    setShareKakaoId(saved.kakaoId);
    setSharePhone(saved.phone);
    setShareConsent(false);
    setAcceptingId(proposalId);
  };

  const canConfirmAccept = !!shareKakaoId.trim() && isValidPhone(sharePhone) && shareConsent;

  const handleAcceptConfirm = () => {
    if (!acceptingId || !canConfirmAccept) return;
    handleStatusUpdate(acceptingId, 'accepted', undefined, {
      kakaoId: shareKakaoId.trim().replace(/^@+/, ''),
      phone: sharePhone.replace(/\D/g, ''),
    });
  };

  const handleRejectClick = (proposalId: string) => {
    setRejectingId(proposalId);
    setRejectionReason('');
  };

  const handleRejectConfirm = () => {
    if (rejectingId) {
      const reason = rejectionReason.trim();
      if (!reason) return;
      handleStatusUpdate(rejectingId, 'rejected', reason);
    }
  };

  const handleDelete = async (proposalId: string) => {
    if (!confirm(isEn ? 'Are you sure you want to delete this proposal?' : '정말 이 제안을 삭제하시겠습니까? 삭제 후 복구할 수 없습니다.')) return;
    setDeletingId(proposalId);
    const success = await apiService.deleteProposal(userName, proposalId);
    if (success) {
      setProposals(prev => {
        const next = prev.filter(p => p.id !== proposalId);
        writeProposalCache(userName, next);
        return next;
      });
      if (expandedId === proposalId) setExpandedId(null);
    } else {
      alert(isEn ? 'Failed to delete.' : '삭제에 실패했습니다.');
    }
    setDeletingId(null);
  };

  /**
   * 목록에서 내리는 제안은 "이제 답할 수 없는" 것 하나다.
   *
   * 예전에는 시작 희망일(end_date)이 지난 제안을 상태와 무관하게 전부 숨겼다. 그런데
   * 이 화면의 제안서는 end_date 를 마감일이 아니라 시작 희망일로 쓴다 — 즉 수락해서
   * 협업이 시작되면 그 날짜는 바로 "지난 날짜"가 된다. 그래서 수락한 제안이 시작
   * 다음 날부터 수신함에서 사라졌고, 수락 개수도 함께 줄었다. 진행 중인 계약의 원문
   * 조건(금액 · 담당자 · 요구사항)을 확인할 자리가 없어진다는 뜻이다.
   *
   * 답을 하지 않은 채(pending) 시작일이 지난 것만 내린다. 수락 · 완료 · 거절은 이미
   * 결론이 난 기록이므로 날짜와 무관하게 남는다.
   */
  const openProposals = useMemo(
    () => proposals.filter(p => p.status !== 'pending' || !isPastDeadline(p.end_date)),
    [proposals]
  );

  const statusScoped = useMemo(
    () => statusFilter === 'rejected'
      ? openProposals.filter(p => p.status === 'rejected')
      : openProposals.filter(p => p.status !== 'rejected'),
    [openProposals, statusFilter]
  );

  const filteredProposals = useMemo(() => {
    let result = openProposals.filter(p => p.category === activeTab);

    if (statusFilter !== 'all') {
      result = result.filter(p => p.status === statusFilter);
    } else {
      result = result.filter(p => p.status !== 'rejected');
    }

    result.sort((a, b) => {
      if (sortMode === 'latest') {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sortMode === 'deadline') {
        const aTime = a.end_date ? new Date(a.end_date).getTime() : Infinity;
        const bTime = b.end_date ? new Date(b.end_date).getTime() : Infinity;
        return aTime - bTime;
      }
      if (sortMode === 'fee') {
        return (b.fee || 0) - (a.fee || 0);
      }
      return 0;
    });

    return result;
  }, [openProposals, activeTab, statusFilter, sortMode]);

  const feeSummary = useMemo(() => {
    const list = statusFilter === 'all' ? statusScoped : filteredProposals;
    const total = list.reduce((sum, p) => sum + (p.fee || 0), 0);
    return { count: list.length, total };
  }, [statusFilter, statusScoped, filteredProposals]);

  const groupedBySchedule = useMemo(() => {
    if (statusFilter === 'all') return null;

    const groups: Record<string, BusinessProposal[]> = {};
    filteredProposals.forEach(p => {
      const d = p.start_date ? new Date(p.start_date) : new Date(p.created_at);
      const key = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(p);
    });

    return Object.entries(groups).sort((a, b) => a[0].localeCompare(b[0]));
  }, [statusFilter, filteredProposals]);

  const adCount = statusScoped.filter(p => p.category === '광고').length;
  const commerceCount = statusScoped.filter(p => p.category === '커머스').length;
  const totalCount = openProposals.filter(p => p.status !== 'rejected').length;
  const pendingCount = openProposals.filter(p => p.status === 'pending').length;
  const acceptedCount = openProposals.filter(p => p.status === 'accepted').length;
  const rejectedCount = openProposals.filter(p => p.status === 'rejected').length;

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  };

  const formatFee = (fee: number) => formatKRW(fee);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <span className="px-2.5 py-1 bg-amber-100 text-amber-700 text-[12px] font-black rounded-lg">{isEn ? 'Pending' : '대기중'}</span>;
      case 'accepted':
        return <span className="px-2.5 py-1 bg-green-100 text-green-700 text-[12px] font-black rounded-lg">{isEn ? 'Accepted' : '수락됨'}</span>;
      case 'rejected':
        return <span className="px-2.5 py-1 bg-red-100 text-red-700 text-[12px] font-black rounded-lg">{isEn ? 'Declined' : '거절됨'}</span>;
      case 'completed':
        return <span className="px-2.5 py-1 bg-blue-100 text-blue-700 text-[12px] font-black rounded-lg">{isEn ? 'Completed' : '완료'}</span>;
      default:
        return null;
    }
  };

  const getDaysLeft = (endDate: string) => {
    if (!endDate) return null;
    const diff = Math.ceil((new Date(endDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (diff < 0) return <span className="text-red-500 font-black text-[12px]">{isEn ? 'Closed' : '마감됨'}</span>;
    if (diff === 0) return <span className="text-red-500 font-black text-[12px]">D-Day</span>;
    if (diff <= 3) return <span className="text-orange-500 font-black text-[12px]">D-{diff}</span>;
    return <span className="text-slate-400 font-bold text-[12px]">D-{diff}</span>;
  };

  const renderProposalCard = (proposal: BusinessProposal) => (
    <div
      key={proposal.id}
      className={`bg-white rounded-2xl border transition-all ${
        expandedId === proposal.id ? 'border-blue-200 shadow-lg shadow-blue-100/50' : 'border-slate-100 shadow-sm hover:border-slate-200'
      }`}
    >
      <div
        className="p-4 md:p-5 flex items-center gap-3 md:gap-4 cursor-pointer"
        onClick={() => setExpandedId(expandedId === proposal.id ? null : proposal.id)}
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            {getStatusBadge(proposal.status)}
            {getDaysLeft(proposal.end_date)}
          </div>
          <h4 className="font-black text-slate-900 text-sm md:text-base truncate">{proposal.title}</h4>
          <p className="text-slate-400 text-[12px] md:text-xs font-bold mt-0.5">
            {proposal.company_name} · {proposal.contact_person}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="font-black text-blue-600 text-sm md:text-base">{formatFee(proposal.fee)}</p>
          {proposal.revenue_share != null && proposal.revenue_share > 0 && (
            <p className="text-[12px] font-bold text-slate-400">+{proposal.revenue_share}% {isEn ? 'Share' : '배분'}</p>
          )}
          <p className="text-[11px] font-bold text-slate-300 mt-0.5">
            {formatDate(proposal.start_date)} ~ {formatDate(proposal.end_date)}
          </p>
        </div>
        <svg
          className={`w-5 h-5 text-slate-300 transition-transform shrink-0 ${expandedId === proposal.id ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
        </svg>
      </div>

      {expandedId === proposal.id && (
        <div className="px-4 md:px-5 pb-5 border-t border-slate-100 pt-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl p-4 border border-blue-100">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-black text-blue-400 uppercase tracking-widest">{isEn ? 'Proposed Fee' : '제안 금액'}</p>
                <p className="text-xl font-black text-blue-700 mt-0.5">{formatFee(proposal.fee)}</p>
              </div>
              {proposal.revenue_share != null && proposal.revenue_share > 0 && (
                <div className="text-right">
                  <p className="text-[11px] font-black text-blue-400 uppercase tracking-widest">{isEn ? 'Revenue Share' : '수익 배분'}</p>
                  <p className="text-xl font-black text-blue-700 mt-0.5">{proposal.revenue_share}%</p>
                </div>
              )}
              <div className="text-right">
                <p className="text-[11px] font-black text-blue-400 uppercase tracking-widest">{isEn ? 'Schedule' : '일정'}</p>
                <p className="text-xs font-bold text-blue-600 mt-0.5">{formatDate(proposal.start_date)} ~ {formatDate(proposal.end_date)}</p>
              </div>
            </div>
          </div>

          <div>
            <p className="text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1.5">{isEn ? 'Details' : '상세 내용'}</p>
            <p className="text-sm text-slate-700 font-medium leading-relaxed whitespace-pre-wrap">{proposal.content}</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-[11px] font-black text-slate-400 uppercase">{isEn ? 'Company' : '회사명'}</p>
              <p className="text-xs font-bold text-slate-900 mt-0.5">{proposal.company_name}</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-[11px] font-black text-slate-400 uppercase">{isEn ? 'Contact Person' : '담당자'}</p>
              <p className="text-xs font-bold text-slate-900 mt-0.5">{proposal.contact_person}</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-[11px] font-black text-slate-400 uppercase">{isEn ? 'Email' : '이메일'}</p>
              <p className="text-xs font-bold text-slate-900 mt-0.5 truncate">{proposal.contact_email}</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-[11px] font-black text-slate-400 uppercase">{isEn ? 'Phone' : '연락처'}</p>
              <p className="text-xs font-bold text-slate-900 mt-0.5">{formatPhone(proposal.contact_phone) || '-'}</p>
            </div>
          </div>

          {proposal.reference_links && proposal.reference_links.length > 0 && (
            <div>
              <p className="text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1.5">{isEn ? 'Reference Links' : '레퍼런스 링크'}</p>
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
              <p className="text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1.5">{isEn ? 'Attachments' : '첨부 파일'}</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {proposal.attachments.map((url, idx) => {
                  const ext = url.split('.').pop()?.toLowerCase() || '';
                  const isImage = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext);
                  const fileLabel: Record<string, string> = {
                    pdf: 'PDF', doc: 'DOC', docx: 'DOCX', xls: 'XLS', xlsx: 'XLSX',
                    ppt: 'PPT', pptx: 'PPTX', txt: 'TXT', zip: 'ZIP',
                    jpg: 'JPG', jpeg: 'JPEG', png: 'PNG', webp: 'WEBP', gif: 'GIF', bmp: 'BMP',
                  };
                  const fileName = url.split('/').pop() || `${isEn ? 'Attachment' : '첨부파일'} ${idx + 1}`;
                  return (
                    <a key={idx} href={url} target="_blank" rel="noopener noreferrer" className="block">
                      <div className="w-full h-24 rounded-lg border border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-blue-50/50 transition-all flex flex-col items-center justify-center gap-1">
                        <span className="text-lg">
                          {isImage ? '🖼️' : ext === 'pdf' ? '📄' : ['doc', 'docx'].includes(ext) ? '📝' : ['xls', 'xlsx'].includes(ext) ? '📊' : ['ppt', 'pptx'].includes(ext) ? '📑' : ext === 'zip' ? '📦' : '📎'}
                        </span>
                        <span className="text-[12px] font-black text-slate-500">{fileLabel[ext] || ext.toUpperCase()}</span>
                        <span className="text-[11px] font-medium text-slate-400 max-w-full px-2 truncate">{fileName}</span>
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-300 font-bold">
            {isEn ? 'Received: ' : '접수일: '}{formatDate(proposal.created_at)}
            {proposal.updated_at && ` · ${isEn ? 'Updated: ' : '업데이트: '}${formatDate(proposal.updated_at)}`}
          </p>

          {proposal.status === 'pending' && (
            <div className="flex gap-3 pt-2">
              <button
                onClick={(e) => { e.stopPropagation(); handleAcceptClick(proposal.id); }}
                disabled={updatingId === proposal.id}
                className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 text-white py-3 rounded-xl font-black text-sm shadow-lg shadow-green-500/30 hover:shadow-green-500/50 transition-all disabled:opacity-60 active:scale-[0.98]"
              >
                {updatingId === proposal.id ? (isEn ? 'Processing...' : '처리 중...') : (isEn ? '✓ Accept' : '✓ 수락하기')}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); handleRejectClick(proposal.id); }}
                disabled={updatingId === proposal.id}
                className="flex-1 bg-white text-red-500 py-3 rounded-xl font-black text-sm border-2 border-red-200 hover:bg-red-50 transition-all disabled:opacity-60 active:scale-[0.98]"
              >
                {updatingId === proposal.id ? (isEn ? 'Processing...' : '처리 중...') : (isEn ? '✗ Decline' : '✗ 거절하기')}
              </button>
            </div>
          )}

          {/* 수락 전 문의는 제안서에 적힌 브랜드 연락처로 한다. 협업 타임라인은 없어졌다. */}
          {proposal.status === 'pending' && (
            <p className="text-[12.5px] text-slate-400 font-bold pt-1">
              {isEn
                ? 'Questions before accepting? Contact the brand using the details above.'
                : '수락 전에 궁금한 점은 위 브랜드 연락처로 문의해 주세요.'}
            </p>
          )}

          {(proposal.status === 'accepted' || proposal.status === 'completed') && proposal.influencer_kakao_id && (
            <div className="px-3 py-2.5 bg-green-50 rounded-xl border border-green-100">
              <p className="text-[12px] font-black text-green-500 uppercase tracking-widest mb-1">{isEn ? 'Contact shared with the brand' : '브랜드에게 전달한 연락처'}</p>
              <p className="text-sm text-green-800 font-bold">
                {isEn ? 'KakaoTalk ID' : '카카오톡 아이디'} {proposal.influencer_kakao_id}
                {proposal.influencer_phone && ` · ${formatPhone(proposal.influencer_phone)}`}
              </p>
            </div>
          )}

          {proposal.status === 'rejected' && proposal.rejection_reason && (
            <div className="pt-2 px-3 py-2.5 bg-red-50 rounded-xl border border-red-100">
              <p className="text-[12px] font-black text-red-400 uppercase tracking-widest mb-1">{isEn ? 'Decline Reason' : '거절 사유'}</p>
              <p className="text-sm text-red-700 font-medium">{proposal.rejection_reason}</p>
            </div>
          )}

          {proposal.status !== 'pending' && (
            <div className="flex justify-end pt-2">
              <button
                onClick={(e) => { e.stopPropagation(); handleDelete(proposal.id); }}
                disabled={deletingId === proposal.id}
                className="px-4 py-2.5 bg-white text-red-500 rounded-xl font-black text-xs border-2 border-red-200 hover:bg-red-50 transition-all disabled:opacity-60 active:scale-[0.98] flex items-center gap-1.5"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                {deletingId === proposal.id ? (isEn ? 'Deleting...' : '삭제 중...') : (isEn ? 'Delete' : '삭제')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="p-3 md:p-14 w-full animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6 md:mb-10">
        <div>
          <h2 className="text-xl md:text-3xl font-black text-slate-900">{isEn ? 'Business Inbox' : '비즈니스 수신함'}</h2>
          <p className="text-slate-400 text-xs md:text-sm font-bold mt-1">
            {isEn ? 'Manage collaboration proposals received from brands' : '브랜드로부터 받은 협업 제안을 관리합니다'}
            {pendingCount > 0 && (
              <span className="ml-2 px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full text-[12px] font-black">
                {pendingCount} {isEn ? 'New' : '새 제안'}
              </span>
            )}
          </p>
          <p className="text-slate-300 text-[12px] md:text-xs font-bold mt-1">
            {isEn
              ? 'Unanswered proposals past their start date are hidden automatically; accepted ones stay here, and declined proposals appear under "Declined".'
              : '답하지 않은 채 시작일이 지난 제안은 자동으로 숨겨지고, 수락한 제안은 계속 남습니다. 거절한 제안은 \'거절됨\'에서만 볼 수 있습니다'}
          </p>
        </div>
        <button
          onClick={async () => {
            const url = `${window.location.origin}/${userName}/proposal`;
            // 복사 결과를 기다린다. 예전에는 프라미스를 버리고 바로 성공을
            // 알려서, 클립보드가 없는 모바일 브라우저에서도 복사됐다고 말했다.
            const ok = await copyText(url);
            if (ok) alert(isEn ? 'Proposal link copied to clipboard!\nShare this link with brands.' : '제안 신청 링크가 복사되었습니다!\n브랜드에게 이 링크를 전달하세요.');
            else alert(isEn ? `Copy failed. Use this link:\n${url}` : `복사에 실패했습니다. 이 링크를 사용해 주세요:\n${url}`);
          }}
          className="bg-slate-900 text-white px-4 py-2.5 rounded-xl font-black text-xs md:text-sm hover:bg-slate-800 transition-all shadow-lg flex items-center gap-2"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
          </svg>
          {isEn ? 'Copy Proposal Link' : '제안 링크 복사'}
        </button>
      </div>

      <div className="grid grid-cols-4 gap-2 md:gap-4 mb-6">
        <button
          onClick={() => setStatusFilter('all')}
          className={`p-3 md:p-5 rounded-2xl border transition-all text-left ${
            statusFilter === 'all'
              ? 'border-blue-300 bg-blue-50 shadow-md shadow-blue-100/50 ring-2 ring-blue-200'
              : 'border-slate-100 bg-white shadow-sm hover:border-slate-200'
          }`}
        >
          <p className="text-[10px] md:text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1">{isEn ? 'All' : '전체'}</p>
          <p className="text-base md:text-2xl font-black text-slate-900">{totalCount}<span className="text-xs md:text-sm font-bold">{isEn ? ' items' : '건'}</span></p>
        </button>
        <button
          onClick={() => setStatusFilter('pending')}
          className={`p-3 md:p-5 rounded-2xl border transition-all text-left ${
            statusFilter === 'pending'
              ? 'border-amber-300 bg-amber-50 shadow-md shadow-amber-100/50 ring-2 ring-amber-200'
              : 'border-slate-100 bg-white shadow-sm hover:border-slate-200'
          }`}
        >
          <p className="text-[10px] md:text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1">{isEn ? 'Pending' : '대기중'}</p>
          <p className="text-base md:text-2xl font-black text-amber-600">{pendingCount}<span className="text-xs md:text-sm font-bold">{isEn ? ' items' : '건'}</span></p>
        </button>
        <button
          onClick={() => setStatusFilter('accepted')}
          className={`p-3 md:p-5 rounded-2xl border transition-all text-left ${
            statusFilter === 'accepted'
              ? 'border-green-300 bg-green-50 shadow-md shadow-green-100/50 ring-2 ring-green-200'
              : 'border-slate-100 bg-white shadow-sm hover:border-slate-200'
          }`}
        >
          <p className="text-[10px] md:text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1">{isEn ? 'Accepted' : '수락됨'}</p>
          <p className="text-base md:text-2xl font-black text-green-600">{acceptedCount}<span className="text-xs md:text-sm font-bold">{isEn ? ' items' : '건'}</span></p>
        </button>
        <button
          onClick={() => setStatusFilter(statusFilter === 'rejected' ? 'all' : 'rejected')}
          className={`p-3 md:p-5 rounded-2xl border transition-all text-left ${
            statusFilter === 'rejected'
              ? 'border-red-300 bg-red-50 shadow-md shadow-red-100/50 ring-2 ring-red-200'
              : 'border-slate-100 bg-white shadow-sm hover:border-slate-200'
          }`}
        >
          <p className="text-[10px] md:text-[12px] font-black text-slate-400 uppercase tracking-widest mb-1">{isEn ? 'Declined' : '거절됨'}</p>
          <p className="text-base md:text-2xl font-black text-red-500">{rejectedCount}<span className="text-xs md:text-sm font-bold">{isEn ? ' items' : '건'}</span></p>
        </button>
      </div>

      {statusFilter !== 'all' && feeSummary.count > 0 && (
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-100 rounded-2xl p-4 mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-blue-100 rounded-xl flex items-center justify-center">
              <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div>
              <p className="text-[12px] font-black text-blue-400 uppercase tracking-widest">
                {statusFilter === 'pending'
                  ? (isEn ? 'Pending Total' : '대기중 총 금액')
                  : statusFilter === 'accepted'
                  ? (isEn ? 'Accepted Total' : '수락됨 총 금액')
                  : statusFilter === 'rejected'
                  ? (isEn ? 'Declined Total' : '거절됨 총 금액')
                  : (isEn ? 'Completed Total' : '완료 총 금액')}
              </p>
              <p className="text-lg md:text-xl font-black text-blue-700">{formatFee(feeSummary.total)}</p>
            </div>
          </div>
          <p className="text-sm font-bold text-blue-400">{feeSummary.count}{isEn ? ' items' : '건'}</p>
        </div>
      )}

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <button
          onClick={() => setActiveTab('광고')}
          className={`px-3 md:px-4 py-2 md:py-2.5 rounded-xl font-black text-xs md:text-sm transition-all ${
            activeTab === '광고'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
              : 'bg-white text-slate-400 border border-slate-200 hover:border-slate-300'
          }`}
        >
          {isEn ? '📢 Ad Proposals' : '📢 광고 제안'} <span className="ml-1 opacity-70">{adCount}</span>
        </button>
        <button
          onClick={() => setActiveTab('커머스')}
          className={`px-3 md:px-4 py-2 md:py-2.5 rounded-xl font-black text-xs md:text-sm transition-all ${
            activeTab === '커머스'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
              : 'bg-white text-slate-400 border border-slate-200 hover:border-slate-300'
          }`}
        >
          {isEn ? '🛒 Commerce Proposals' : '🛒 커머스 제안'} <span className="ml-1 opacity-70">{commerceCount}</span>
        </button>

        <div className="ml-auto">
          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-600 focus:outline-none focus:border-blue-600"
          >
            <option value="latest">{isEn ? 'Latest' : '최신순'}</option>
            <option value="deadline">{isEn ? 'By Deadline' : '일정순 (마감 임박)'}</option>
            <option value="fee">{isEn ? 'By Fee (High to Low)' : '금액순 (높은 순)'}</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-slate-400 font-bold text-sm">{isEn ? 'Loading...' : '로딩 중...'}</p>
        </div>
      ) : filteredProposals.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-100 p-6 md:p-12 text-center">
          <div className="w-12 h-12 md:w-16 md:h-16 bg-slate-50 rounded-xl md:rounded-2xl flex items-center justify-center text-2xl md:text-3xl mx-auto mb-3 md:mb-4">
            {statusFilter !== 'all'
              ? (statusFilter === 'accepted' ? '✓' : statusFilter === 'pending' ? '⏳' : statusFilter === 'rejected' ? '✗' : '✔')
              : (activeTab === '광고' ? '📢' : '🛒')}
          </div>
          <h3 className="font-black text-slate-900 text-base md:text-lg mb-2">
            {statusFilter !== 'all'
              ? (isEn ? `No ${statusFilter} proposals` : `${statusFilter === 'pending' ? '대기중인' : statusFilter === 'accepted' ? '수락된' : statusFilter === 'rejected' ? '거절된' : '완료된'} 제안이 없습니다`)
              : (isEn ? 'No proposals found' : (activeTab === '광고' ? '광고 제안이 없습니다' : '커머스 제안이 없습니다'))}
          </h3>
          <p className="text-slate-400 text-sm font-medium">
            {statusFilter !== 'all'
              ? (isEn ? 'No proposals in this category yet.' : '해당 상태의 제안이 아직 없습니다.')
              : (isEn ? 'Share your proposal link with brands to manage proposals here.' : '브랜드에게 제안 링크를 공유하면 여기서 제안을 관리할 수 있습니다.')}
          </p>
        </div>
      ) : groupedBySchedule ? (
        <div className="space-y-6">
          {groupedBySchedule.map(([monthLabel, monthProposals]) => (
            <div key={monthLabel}>
              <div className="flex items-center gap-3 mb-3">
                <h3 className="text-sm font-black text-slate-700">{monthLabel}</h3>
                <div className="flex-1 h-px bg-slate-100" />
                <span className="text-[12px] font-black text-slate-400">{monthProposals.length}{isEn ? ' items · ' : '건 · '}{formatFee(monthProposals.reduce((s, p) => s + p.fee, 0))}</span>
              </div>
              <div className="space-y-3">
                {monthProposals.map(proposal => renderProposalCard(proposal))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredProposals.map(proposal => renderProposalCard(proposal))}
        </div>
      )}

      {/* 수락 창. 수락하면 이 브랜드에게 카카오톡 아이디와 휴대폰 번호가 넘어가고,
          이후 대화는 카카오톡으로 이어진다. 넘기기 전에 동의를 받는다. */}
      {acceptingId && (
        <div className="modal-overlay fixed inset-0 bg-black/50 z-[210] flex items-start justify-center overflow-y-auto overscroll-contain" onClick={() => setAcceptingId(null)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full my-auto p-5 md:p-6 animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
            <h3 className="font-black text-slate-900 text-lg mb-2">{isEn ? 'Accept and share your contact' : '수락하고 연락처 전달하기'}</h3>
            <p className="text-slate-400 text-sm font-bold mb-4">
              {isEn
                ? 'The brand will reach you on KakaoTalk with the contact below.'
                : '수락하면 아래 연락처로 브랜드가 카카오톡으로 연락드려요.'}
            </p>
            <label className="block text-[12.5px] font-black text-slate-500 mb-1">{isEn ? 'KakaoTalk ID' : '카카오톡 아이디'}</label>
            <input
              value={shareKakaoId}
              onChange={e => setShareKakaoId(e.target.value)}
              placeholder={isEn ? 'Your KakaoTalk ID' : '카카오톡 아이디'}
              maxLength={80}
              autoComplete="off"
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:border-green-500 mb-3"
            />
            <label className="block text-[12.5px] font-black text-slate-500 mb-1">{isEn ? 'Mobile number' : '휴대폰 번호'}</label>
            <input
              value={sharePhone}
              onChange={e => setSharePhone(e.target.value)}
              placeholder="010-0000-0000"
              inputMode="tel"
              autoComplete="tel"
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 focus:outline-none focus:border-green-500 mb-1"
            />
            {sharePhone.trim() && !isValidPhone(sharePhone) && (
              <p className="text-[12.5px] font-bold text-red-500 mb-2">{isEn ? 'Please enter a valid mobile number.' : '휴대폰 번호를 정확히 입력해 주세요.'}</p>
            )}
            <label className="flex items-start gap-2 mt-3 mb-4 cursor-pointer">
              <input
                type="checkbox"
                checked={shareConsent}
                onChange={e => setShareConsent(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-green-600 shrink-0"
              />
              <span className="text-[12px] font-bold text-slate-600 leading-relaxed">
                {isEn
                  ? `I agree to provide my KakaoTalk ID and mobile number to ${proposals.find(p => p.id === acceptingId)?.company_name || 'this brand'} for this collaboration.`
                  : `협업 진행을 위해 카카오톡 아이디와 휴대폰 번호를 ${proposals.find(p => p.id === acceptingId)?.company_name || '이 브랜드'}에 제공하는 데 동의합니다.`}
              </span>
            </label>
            <div className="flex gap-3">
              <button
                onClick={() => setAcceptingId(null)}
                className="flex-1 py-3 rounded-xl font-black text-sm bg-slate-100 text-slate-600 hover:bg-slate-200 transition-all"
              >
                {isEn ? 'Cancel' : '취소'}
              </button>
              <button
                onClick={handleAcceptConfirm}
                disabled={updatingId === acceptingId || !canConfirmAccept}
                className="flex-1 py-3 rounded-xl font-black text-sm bg-green-600 text-white hover:bg-green-700 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {updatingId === acceptingId ? (isEn ? 'Processing...' : '처리 중...') : (isEn ? 'Accept' : '수락하기')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 거절 사유 창. 사유 버튼이 여러 줄로 접히면 휴대폰에서 창이 화면보다
          길어져 '거절하기' 버튼이 밖으로 나갔고, z-50 이라 아래 막대(z-[100])에
          가리기도 했다. 감싼 상자가 스크롤하고 막대 위로 올린다. */}
      {rejectingId && (
        <div className="modal-overlay fixed inset-0 bg-black/50 z-[210] flex items-start justify-center overflow-y-auto overscroll-contain" onClick={() => { setRejectingId(null); setRejectionReason(''); }}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full my-auto p-5 md:p-6 animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
            <h3 className="font-black text-slate-900 text-lg mb-2">{isEn ? 'Enter Decline Reason' : '거절 사유 입력'}</h3>
            <p className="text-slate-400 text-sm font-bold mb-4">
              {isEn ? 'Decline reason helps our manager offer alternatives to the advertiser. Choose below or enter directly.' : '거절 사유는 관리자가 광고주에게 대안을 제시하고 매칭을 개선하는 데 사용됩니다. 아래에서 선택하거나 직접 입력해 주세요.'}
            </p>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {rejectionPresets.map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRejectionReason(preset)}
                  className={`px-2.5 py-1.5 rounded-lg text-[12.5px] font-black transition-all ${
                    rejectionReason === preset
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              value={rejectionReason}
              onChange={e => setRejectionReason(e.target.value)}
              placeholder={isEn ? 'Please enter decline reason' : '거절 사유를 입력해주세요'}
              className="w-full border border-slate-200 rounded-xl p-3 text-sm font-medium text-slate-700 focus:outline-none focus:border-blue-500 resize-none h-28 mb-4"
            />
            <div className="flex gap-3">
              <button
                onClick={() => { setRejectingId(null); setRejectionReason(''); }}
                className="flex-1 py-3 rounded-xl font-black text-sm bg-slate-100 text-slate-600 hover:bg-slate-200 transition-all"
              >
                {isEn ? 'Cancel' : '취소'}
              </button>
              <button
                onClick={handleRejectConfirm}
                disabled={updatingId === rejectingId || !rejectionReason.trim()}
                className="flex-1 py-3 rounded-xl font-black text-sm bg-red-500 text-white hover:bg-red-600 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {updatingId === rejectingId ? (isEn ? 'Processing...' : '처리 중...') : (isEn ? 'Confirm Decline' : '거절 확인')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BusinessDashboard;
