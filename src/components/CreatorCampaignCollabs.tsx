import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { apiService, authHeaders } from '../services/apiService';
import { formatKoreanWon } from '../utils/formatters';
import { rewardModeOf } from '../utils/campaignBrief';
import { CollabStepTurn, nextCollabAction } from '../utils/collabNextAction';
import CampaignProcessBoard from './collab/CampaignProcessBoard';
import CampaignAiAssistant from './collab/CampaignAiAssistant';
import Toast from './Toast';
import { useLanguage } from '../contexts/LanguageContext';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import { useCloseOnBack } from '../hooks/useCloseOnBack';
import { openManagerChat } from '../utils/managerChat';
import { uploadSchedule } from '../utils/campaignCollabStatus';

/**
 * 협업 캠페인 — 인플루언서가 자기 캠페인을 진행하는 곳.
 *
 * 브랜드 화면(CampaignCollabManagement)과 같은 모양으로 짠다. 캠페인이 카드로
 * 깔리고, 하나를 누르면 그 캠페인의 상세가 열리고, 상세는 진행사항 · 인사이트 ·
 * 정산 탭으로 나뉜다. 예전에는 인플루언서만 다른 모양이었다 — 캠페인 찾기 목록
 * 위에 '캠페인 현황'이라는 상자가 얹혀 있고, 그 안에서 줄을 펼쳐 단계를 굴렸다.
 * 같은 협업을 브랜드는 캠페인 단위로, 인플루언서는 목록 위 상자로 보다 보니
 * "브랜드가 보는 화면"과 "내가 보는 화면"을 말로 맞춰야 했다.
 *
 * 진행사항 탭은 브랜드가 인플루언서 한 명을 열었을 때와 같은 컴포넌트
 * (CampaignProcessBoard)를 role='influencer' 로 그린다. 같은 단계를 서로 다른
 * 이름으로 볼 일이 없다.
 *
 * 지원해 두고 결과를 기다리는 캠페인도 같은 카드로 깔되 누를 수 없게 둔다. 협업이
 * 아직 없어서 열 진행사항이 없기 때문인데, 목록에서 아예 빼면 "지원한 게 어디
 * 갔는지"를 다른 메뉴에서 다시 찾아야 한다.
 */

interface CreatorCampaignCollabsProps {
  userName: string;
  /**
   * 열자마자 펼쳐 둘 협업.
   *
   * 협업 현황에서 캠페인 협업 한 줄을 눌러 들어올 때 쓴다. 이것이 없으면 방금 본 그
   * 협업을 카드 목록에서 제목으로 다시 찾아야 한다 — 캠페인이 여러 개면 어느 카드였는지
   * 부터 헷갈린다.
   */
  initialCollabId?: string;
}

type DetailTab = 'progress' | 'ai';

/**
 * 목록 탭.
 *
 * 협업은 쌓이기만 하고 지워지지 않는다(기록이니 남아 있어야 한다). 그래서 한 해쯤
 * 지나면 끝난 캠페인이 격자를 가득 채우고, 지금 마감이 걸린 협업을 그 사이에서
 * 찾아야 한다. 진행 중인 것과 끝난 것을 나눠 둔다.
 *
 *   active  진행 중. 지원 결과를 기다리는 캠페인도 여기 함께 둔다 — 아직 끝나지
 *           않은 일이고, 선정되면 이 탭 안에서 카드가 옮겨 간다.
 *   closed  완료 · 취소 · 미선정. 지난 집행을 되짚어 보는 자리다.
 */
type ListTab = 'active' | 'closed';

/** 끝난 협업인지. 완료와 취소는 더 할 일이 없다는 점에서 같은 칸에 둔다. */
const isClosedCollab = (c: any): boolean =>
  c?.status === 'completed' || c?.status === 'cancelled';

const CATEGORY_LABELS: Record<string, string> = {
  beauty: '뷰티', fashion: '패션', food: '식품', lifestyle: '라이프스타일',
  travel: '여행', health: '건강', tech: 'IT/테크', parenting: '육아',
  pet: '반려동물', interior: '인테리어', sports: '스포츠',
  entertainment: '엔터테인먼트', education: '교육', other: '기타',
};

/** 지원했지만 아직 협업이 열리지 않은 캠페인의 상태 한 마디. */
const APPLY_STATUS: Record<string, { label: string; cls: string; note: string }> = {
  pending: {
    label: '검토 중',
    cls: 'bg-amber-500 text-white',
    note: '브랜드와 담당자가 지원 내용을 확인하고 있습니다.',
  },
  accepted: {
    label: '선정 · 진행 준비',
    cls: 'bg-blue-600 text-white',
    note: '담당자가 조건을 정리하면 진행 단계가 열립니다.',
  },
  rejected: {
    label: '미선정',
    cls: 'bg-slate-400 text-white',
    note: '다른 캠페인에서 다시 만나요.',
  },
};

type CreatorCollabCache = {
  collabs: any[];
  applications: any[];
  /** MY 캠페인에서 지운 캠페인. 선정 기록이 "진행 준비"에 다시 뜨지 않게 함께 둔다. */
  hiddenCampaignIds?: string[];
  /**
   * 마지막으로 확인한 인스타그램 연동 여부.
   *
   * 연동이 해제되면 이 화면은 목록 대신 연동 안내를 보여 준다. 그 판정을 서버
   * 응답이 도착한 뒤에만 하면, 보관해 둔 목록을 먼저 그린 화면이 한 박자 뒤에
   * 안내로 바뀐다 — 방금 본 협업이 눈앞에서 사라지는 모양이 된다. 지난번 답을
   * 함께 들고 있으면 첫 화면부터 맞는 쪽을 그릴 수 있다.
   */
  metaLinked?: boolean;
  savedAt: number;
};

const creatorCollabCacheKey = (username: string) => `picks_creator_campaign_collabs_${(username || '').toLowerCase()}`;

const readCreatorCollabCache = (username: string): CreatorCollabCache | null => {
  if (!username) return null;
  try {
    const raw = localStorage.getItem(creatorCollabCacheKey(username));
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return {
      collabs: Array.isArray(parsed.collabs) ? parsed.collabs.filter((item: unknown) => item && typeof item === 'object') : [],
      applications: Array.isArray(parsed.applications) ? parsed.applications.filter((item: unknown) => item && typeof item === 'object') : [],
      metaLinked: typeof parsed.metaLinked === 'boolean' ? parsed.metaLinked : undefined,
      savedAt: Number(parsed.savedAt || 0),
    };
  } catch {
    return null;
  }
};

const writeCreatorCollabCache = (username: string, data: CreatorCollabCache): void => {
  if (!username) return;
  try { localStorage.setItem(creatorCollabCacheKey(username), JSON.stringify(data)); } catch {}
};

/**
 * 업로드 일정 한 줄.
 *
 * 예전에는 "지금 진행 단계의 마감"(dueDate)을 적었다. 그 날짜는 담당자가 단계를 열 때
 * 하나씩 잡는 값이라, 인플루언서는 어디서 나온 날짜인지 모르는 채로 남은 날을 셌고
 * 단계가 넘어갈 때마다 숫자가 튀었다. 단계 일정은 담당자가 굴리는 일이고, 인플루언서가
 * 지켜야 하는 날은 하나다 — 콘텐츠를 올리는 날.
 */
const uploadDueText = (deadline: string, daysLeft: number | null, isEn: boolean) => {
  if (!deadline) return isEn ? 'Upload date TBD' : '업로드 일정 미정';
  if (daysLeft === null || daysLeft === undefined) return deadline;
  if (daysLeft < 0) return isEn ? `${-daysLeft} days overdue` : `${-daysLeft}일 지났어요`;
  if (daysLeft === 0) return isEn ? 'Upload today' : '오늘까지';
  return isEn ? `${daysLeft} days left` : `${daysLeft}일 남음`;
};

/** 'MM월 DD일' 꼴. 기간으로 등록된 캠페인은 '9월 23일 ~ 9월 26일'로 적는다. */
const monthDay = (day: string) => {
  const key = String(day || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return '';
  return `${Number(key.slice(5, 7))}월 ${Number(key.slice(8, 10))}일`;
};

/** 업로드가 이미 올라간 협업인지. 남은 날 대신 '업로드 완료'를 적는 기준이다. */
const uploadedAlready = (c: any) => Boolean(c?.uploadConfirmedAt || c?.uploadUrl);

/**
 * 이 협업에서 인플루언서가 지금 해야 하는 일.
 *
 * 예전에는 협업의 '현재 단계 주인'(currentStageOwner)만 보고 "내 차례" 배지를 붙였다.
 * 그 값은 단계 순서대로만 움직여서, 브랜드가 가이드를 올리지 않아 첫 단계에 걸린
 * 협업에서는 실제로 인플루언서가 적어야 하는 배송지가 있어도 배지가 뜨지 않았다.
 * 진행사항 화면과 같은 함수로 판정해 두 화면이 같은 말을 하게 한다.
 */
const actionOf = (collab: any): CollabStepTurn | null =>
  nextCollabAction(
    {
      steps: collab?.steps || {},
      shipping: collab?.shipping || null,
      uploadUrl: collab?.uploadUrl || '',
      uploadConfirmedAt: collab?.uploadConfirmedAt || null,
      guideReady: Boolean(collab?.guideReady),
      settlement: collab?.settlement || null,
      fee: Number(collab?.fee || 0),
      collabStatus: String(collab?.status || ''),
    },
    'influencer',
  );

/** 카드 왼쪽 위 배지. 브랜드 카드의 모집 상태 자리와 같은 자리다. */
const collabBadge = (c: any): { label: string; cls: string } => {
  if (c.status === 'completed') return { label: '완료', cls: 'bg-emerald-500 text-white' };
  if (c.status === 'cancelled') return { label: '취소', cls: 'bg-slate-400 text-white' };
  return { label: '진행중', cls: 'bg-blue-600 text-white' };
};

const CreatorCampaignCollabs: React.FC<CreatorCampaignCollabsProps> = ({ userName, initialCollabId }) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const initialCache = useMemo(() => readCreatorCollabCache(userName), [userName]);

  const [collabs, setCollabs] = useState<any[]>(() => initialCache?.collabs || []);
  const [applications, setApplications] = useState<any[]>(() => initialCache?.applications || []);
  /** MY 캠페인에서 지운 캠페인(서버가 협업 목록과 함께 보낸다). */
  const [hiddenCampaignIds, setHiddenCampaignIds] = useState<string[]>(() => initialCache?.hiddenCampaignIds || []);
  const [loading, setLoading] = useState(() => !initialCache);
  const [loadError, setLoadError] = useState('');

  /**
   * 인스타그램 연동 여부. null 은 "아직 모른다".
   *
   * 협업 캠페인은 연동된 계정으로 진행하는 일이라, 연동을 끊은 동안에는 목록 대신
   * 연동 안내만 보여 준다. 다시 연동하면 목록이 그대로 돌아온다 — 끊을 때 지우는
   * 것은 없다.
   *
   * 지난번 답(캐시)으로 시작한다. null 로 시작하면 연동을 끊어 둔 사람도 목록을
   * 한 번 본 뒤에 안내로 바뀌고, 연동해 둔 사람은 그 반대를 본다. 둘 다 화면이
   * 한 번 뒤집히는 모양이라, 마지막으로 알던 상태에서 출발하는 편이 낫다.
   */
  const [igLinked, setIgLinked] = useState<boolean | null>(() =>
    typeof initialCache?.metaLinked === 'boolean' ? initialCache.metaLinked : null,
  );
  const [listTab, setListTab] = useState<ListTab>('active');
  const [connecting, setConnecting] = useState(false);
  const [connectNotice, setConnectNotice] = useState('');
  /**
   * igLinked 의 지금 값. 조회가 실패했을 때 "판정을 미룬다"를 하려면 load 안에서
   * 이전 값을 읽어야 하는데, 상태를 의존성에 넣으면 연동 여부가 바뀔 때마다 load
   * 가 새로 만들어지고 그때마다 목록을 다시 끌어온다.
   */
  const igLinkedRef = React.useRef<boolean | null>(igLinked);

  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('progress');
  useCloseOnBack(!!selectedId, () => {
    setSelectedId('');
    setDetail(null);
  });

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => setToast({ message, type }), []);

  const load = useCallback(async () => {
    const cached = readCreatorCollabCache(userName);
    if (cached) {
      setCollabs(cached.collabs || []);
      setApplications(cached.applications || []);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      // 연동 여부를 목록과 같이 받는다. 따로 부르면 목록이 그려진 뒤에 답이 와서,
      // 연동을 끊어 둔 사람의 화면이 한 박자 뒤에 안내로 바뀐다.
      const [collabRes, applyRes, channelRes] = await Promise.all([
        apiService.getCollabs('influencer'),
        authHeaders({}, { account: userName })
          .then(headers => fetch(`/api/campaign-applications?username=${encodeURIComponent(userName)}`, {
            credentials: 'same-origin',
            headers,
          }))
          .then(async r => r.ok ? r.json() : { applications: [] })
          .catch(() => ({ applications: [] })),
        apiService.getCreatorChannel(userName).catch(() => ({ error: 'network' })),
      ]);
      const nextCollabs = collabRes.error && cached ? cached.collabs : collabRes.collabs || [];
      const nextApplications = Array.isArray(applyRes?.applications) ? applyRes.applications : cached?.applications || [];
      // 토큰이 만료된 계정(needsReauth)도 연동된 것으로 본다. 붙여 둔 계정이 있고
      // 다시 동의만 받으면 되는 상태라, 이 화면을 통째로 감추면 진행 중인 협업까지
      // 안 보인다. 조회 자체가 실패하면 판정을 미룬다 — 네트워크가 한 번 흔들린
      // 것으로 협업 목록을 감추면, 사람은 연동이 끊긴 줄 안다.
      const nextLinked =
        typeof channelRes?.error === 'string' && channelRes.error
          ? igLinkedRef.current
          : Boolean(channelRes?.metaLinked || channelRes?.needsReauth);
      // 실패를 "진행 중인 협업이 없음"으로 그리지 않는다. 예전에는 오류를 버려서,
      // 진행이 확정된 협업이 조회에 실패하면 이 화면이 빈 목록으로 보였다 — 인플루언서
      // 입장에서는 확정된 협업이 사라진 것처럼 보이고, 원인을 알 단서가 없었다.
      setLoadError(collabRes.error || '');
      const nextHidden: string[] = Array.isArray((collabRes as any).hiddenCampaignIds)
        ? (collabRes as any).hiddenCampaignIds.map(String)
        : cached?.hiddenCampaignIds || [];
      setCollabs(nextCollabs);
      setApplications(nextApplications);
      setHiddenCampaignIds(nextHidden);
      igLinkedRef.current = nextLinked;
      setIgLinked(nextLinked);
      if (!collabRes.error) {
        writeCreatorCollabCache(userName, {
          collabs: nextCollabs,
          applications: nextApplications,
          hiddenCampaignIds: nextHidden,
          metaLinked: nextLinked === null ? undefined : nextLinked,
          savedAt: Date.now(),
        });
      }
    } finally {
      setLoading(false);
    }
  }, [userName]);

  useEffect(() => {
    if (userName) load();
  }, [userName, load]);

  /**
   * 연동 창에서 돌아온 경우(ig_collabs)만 정리한다.
   *
   * 표식을 남겨 두면 다음 새로고침 때도 이 화면으로 끌려오고, 콜백이 함께 실어
   * 보낸 팔로워·조회수가 주소창에 붙어 다닌다. 이 화면은 그 숫자를 쓰지 않는다.
   * 이름이 같은 파라미터를 쓰는 다른 화면(인사이트, 자동 디엠)의 처리는 건드리지
   * 않는다 — 여기서 시작한 흐름에만 ig_collabs 가 붙는다.
   */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.get('ig_collabs')) return;
    const failed = params.get('ig_error');
    setConnectNotice(
      failed === 'state_browser_mismatch'
        ? isEn
          ? 'The connection was approved in a different browser or app than the one where it started. Please try again from the same place.'
          : '연동하기를 누른 브라우저(또는 앱)와 다른 곳에서 동의가 끝나 연동하지 않았어요. 연동하기를 누른 곳에서 다시 시도해 주세요.'
        : failed === 'not_professional_account'
          ? isEn
            ? "Personal or private Instagram accounts can't be connected. In the Instagram app, go to Settings → Account type and tools, switch to a professional account (Creator or Business), then connect again."
            : '개인 계정이나 비공개 계정은 연동할 수 없어요. 인스타그램 앱의 설정 → 계정 유형 및 도구에서 프로페셔널 계정(크리에이터 또는 비즈니스)으로 전환한 뒤 다시 연동해 주세요.'
        : failed === 'missing_permissions'
          ? isEn
            ? "Some permissions were turned off on Instagram's consent screen, so the account wasn't connected. Please connect again and allow every item, including messages and comments."
            : '인스타그램 동의 화면에서 일부 권한이 꺼진 채로 진행돼 연동하지 않았어요. 다시 연동하면서 메시지·댓글 관리 등 모든 항목을 허용해 주세요.'
        : failed === 'permissions_unverified'
          ? isEn
            ? 'Instagram did not provide a verifiable permission list. Please try connecting again shortly.'
            : '인스타그램에서 허용 권한을 확인하지 못했습니다. 잠시 후 다시 연동해 주세요.'
        : failed
          ? isEn
            ? 'Instagram connection failed. Please try again.'
            : '인스타그램 연동에 실패했습니다. 다시 시도해 주세요.'
          : '',
    );
    [
      'ig_collabs',
      'ig_connected',
      'ig_error',
      'ig_metrics',
      'ig_handle',
      'ig_followers',
      'ig_following',
      'ig_views',
    ].forEach(k => params.delete(k));
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (query ? `?${query}` : '') + window.location.hash,
    );
  }, [isEn]);

  const startConnect = async () => {
    setConnecting(true);
    setConnectNotice('');
    // 연동은 기능을 가리지 않는다. 여기서 계정을 붙이면 자동 디엠 · 인사이트 ·
    // 브랜드 매칭받기가 함께 살아난다(서버가 꺼 둔 기능 표시를 지운다). 돌아올
    // 곳만 이 화면으로 표시해 둔다.
    const returnTo = `${window.location.pathname}?ig_collabs=1`;
    const res = await apiService.instagramConnectUrl(userName, returnTo);
    if (!res.url) {
      setConnecting(false);
      setConnectNotice(res.error || (isEn ? 'Could not start the connection.' : '연동을 시작하지 못했습니다.'));
      return;
    }
    window.location.href = res.url;
  };

  /**
   * 카드의 빨간 배지만 따로 새로 받는다.
   *
   * 목록 전체(load)를 다시 끌어오면 카드 순서와 단계 문구까지 바뀌어, 보고 있던
   * 카드가 눈앞에서 움직인다. 안 본 개수만 세어 오는 가벼운 조회가 따로 있으니
   * 그것만 받아 배지 숫자에 덮어쓴다. 상세를 펼쳐 둔 동안은 쉰다 — 방금 읽은
   * 것으로 지운 배지가 다시 켜지면 안 본 것이 남은 것처럼 보인다.
   */
  useVisiblePolling(
    async signal => {
      const { byCollab } = await apiService.getCollabUnread('influencer', { signal });
      if (signal.aborted) return;
      setCollabs(prev => prev.map(c => ({ ...c, unreadEvents: byCollab[c.id] || 0 })));
    },
    120000,
    !!userName && !selectedId,
    userName,
    3000,
  );

  /**
   * 지목해 들어온 협업을 바로 펼친다. 목록이 온 뒤에 한 번만 — 그 뒤에 사람이 다른
   * 협업으로 옮겨 갔을 때 같은 id 로 다시 끌어오면 화면이 되돌아간다.
   */
  const openedFocusRef = React.useRef('');
  useEffect(() => {
    if (!initialCollabId || collabs.length === 0) return;
    if (openedFocusRef.current === initialCollabId) return;
    if (!collabs.some(c => String(c.id) === initialCollabId)) return;
    openedFocusRef.current = initialCollabId;
    openCollab(initialCollabId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCollabId, collabs]);

  const refreshDetail = async (collabId: string) => {
    const res = await apiService.getCollabDetail(collabId, undefined, 'influencer');
    if (res.error) {
      notify(res.error, 'error');
      return null;
    }
    setDetail(res);
    return res;
  };

  /** MY 캠페인에서 지우는 중인 협업. */
  const [hidingId, setHidingId] = useState('');
  /**
   * MY 캠페인에서 캠페인을 지운다. 협업을 취소하지 않고 내 목록에서만 내린다 — 브랜드 쪽
   * 진행 기록은 그대로 남는다. 진행 · 정산을 브랜드와 직접 조율하므로, 진행하지 않기로 했거나
   * 끝난 캠페인은 인플루언서가 스스로 정리한다.
   */
  const hideCollab = async (collabId: string, title: string) => {
    const label = title || (isEn ? 'this campaign' : '이 캠페인');
    const ok = window.confirm(
      isEn
        ? `Delete "${label}" from My Campaigns?\nIt can't be restored. The brand's records stay as they are.`
        : `'${label}'을(를) MY 캠페인에서 삭제할까요?\n삭제하면 되돌릴 수 없어요. 브랜드 쪽 기록은 그대로 남아요.`,
    );
    if (!ok) return;
    setHidingId(collabId);
    const res = await apiService.collabAction(collabId, 'hide_for_creator', {}, undefined, 'influencer');
    setHidingId('');
    if (res.error) {
      notify(res.error, 'error');
      return;
    }
    const campaignId = String(collabs.find(c => c.id === collabId)?.campaignId || '');
    if (campaignId) setHiddenCampaignIds(prev => (prev.includes(campaignId) ? prev : [...prev, campaignId]));
    setCollabs(prev => prev.filter(c => c.id !== collabId));
    setSelectedId('');
    setDetail(null);
    notify(isEn ? 'Deleted from My Campaigns.' : 'MY 캠페인에서 삭제했어요.');
    void load();
  };

  const openCollab = async (collabId: string) => {
    setSelectedId(collabId);
    setDetail(null);
    setDetailTab('progress');
    setDetailLoading(true);
    window.scrollTo({ top: 0 });
    // 협업을 펼치면 그 안의 새 소식은 읽은 것으로 둔다. 서버 응답을 기다리지 않고
    // 빨간 배지를 먼저 지우는데, 여기서 사람이 알고 싶은 것은 "안 본 게 남았나"
    // 뿐이고 그 답은 이미 화면에 펼쳐졌기 때문이다. 기록이 실패해도 다음 조회에서
    // 다시 뜰 뿐이라 잘못된 상태로 굳지 않는다.
    setCollabs(prev => prev.map(c => (c.id === collabId ? { ...c, unreadEvents: 0 } : c)));
    void apiService.markCollabEventsSeen(collabId, 'influencer');
    await refreshDetail(collabId);
    setDetailLoading(false);
  };

  // 협업이 열린 캠페인은 지원 목록에서 뺀다. 같은 캠페인이 "지원 검토 중"과
  // "3단계 진행 중"으로 두 장 나오면 어느 쪽이 지금인지 알 수 없다.
  // MY 캠페인에는 브랜드에 최종 선정된 캠페인만 둔다. 광고비 지급 캠페인은 공개 지원을
  // 받지 않으므로, 검토 중 · 미선정 기록을 띄우면 인플루언서가 하지도 않은 지원의 결과를
  // 보게 된다. 선정됐지만 아직 진행 단계가 열리지 않은 캠페인만 '진행 준비'로 함께 깐다.
  const waiting = useMemo(() => {
    const started = new Set(collabs.map(c => String(c.campaignId || '')).filter(Boolean));
    // 내가 지운 캠페인은 선정 기록이 남아 있어도 다시 띄우지 않는다.
    for (const id of hiddenCampaignIds) started.add(id);
    return applications.filter(a => String(a.status) === 'accepted' && !started.has(String(a.campaign_id)));
  }, [collabs, applications, hiddenCampaignIds]);

  /**
   * 탭에 따라 보여 줄 것들.
   *
   * 진행중에는 아직 끝나지 않은 협업과, 결과를 기다리는 지원(검토 중 · 선정)이
   * 함께 온다. 마감됨에는 완료 · 취소된 협업과 미선정 지원이 온다. 지원이 협업으로
   * 바뀌거나 협업이 완료되면 카드가 저절로 다른 탭으로 옮겨 간다 — 상태 하나만
   * 보고 나누므로 따로 옮기는 절차가 없다.
   */
  const shownCollabs = useMemo(
    () => collabs.filter(c => (listTab === 'closed' ? isClosedCollab(c) : !isClosedCollab(c))),
    [collabs, listTab],
  );
  const shownWaiting = useMemo(
    () =>
      listTab === 'closed' ? [] : waiting,
    [waiting, listTab],
  );
  // 탭에 붙일 개수. 눌러 보기 전에 마감된 것이 몇 건인지 알 수 있어야, 굳이 넘어가
  // 볼 필요가 있는지 판단할 수 있다.
  const tabCounts = useMemo(() => {
    const closedCollabs = collabs.filter(isClosedCollab).length;
    return {
      active: collabs.length - closedCollabs + waiting.length,
      closed: closedCollabs,
    };
  }, [collabs, waiting]);

  const selected = collabs.find(c => c.id === selectedId) || null;

  const thumbOf = (url: string, title: string, cls: string) =>
    url ? (
      <img src={url} alt={title} className={`${cls} object-cover`} />
    ) : (
      <div className={`${cls} flex items-center justify-center bg-gradient-to-br from-blue-50 to-slate-50`}>
        <svg className="w-8 h-8 text-blue-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      </div>
    );

  const toastEl = (
    <Toast
      message={toast?.message || ''}
      type={toast?.type || 'success'}
      isVisible={!!toast}
      onClose={() => setToast(null)}
    />
  );

  // ---------------------------------------------------------------- 연동 안내
  /**
   * 연동을 끊어 둔 동안에는 목록도 상세도 그리지 않는다.
   *
   * 협업 캠페인은 연동한 계정으로 진행하는 일이다 — 단계마다 릴스 성과를 올려야
   * 하고, 정산도 그 계정 기준으로 맞춘다. 연동이 끊긴 채로 목록을 열어 두면 단계를
   * 눌러도 인사이트가 비어 있는 화면만 보게 된다. 협업 자체는 그대로 보관되어
   * 있으니, 다시 연동하면 목록이 그대로 돌아온다.
   *
   * 아직 모르는 동안(null)에는 감추지 않는다. 확인이 안 됐다는 이유로 진행 중인
   * 협업을 가리는 쪽이 더 나쁘다.
   */
  if (igLinked === false) {
    return (
      <main className="p-4 md:p-10 w-full animate-in fade-in duration-500 max-w-5xl mx-auto">
        <header className="mb-6">
          <h2 className="text-lg md:text-2xl font-black text-slate-900">{isEn ? 'Collab Campaigns' : '협업 캠페인'}</h2>
        </header>
        <div className="bg-white border border-slate-100 rounded-[1.5rem] md:rounded-[2rem] p-6 md:p-10 shadow-sm max-w-2xl">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 flex items-center justify-center text-2xl mb-4">🤝</div>
          <h3 className="text-base md:text-xl font-black text-slate-900 mb-2">
            {isEn ? 'Connect your Instagram account' : '인스타그램 계정을 연동해 주세요'}
          </h3>
          <p className="text-xs md:text-sm text-slate-500 font-medium leading-relaxed mb-6">
            {isEn
              ? 'Collab campaigns run on your connected account. Your campaigns are kept — connect again and they come right back.'
              : '협업 캠페인은 연동한 계정으로 진행합니다. 진행하던 협업은 그대로 보관되어 있어, 다시 연동하면 바로 이어서 볼 수 있어요.'}
          </p>
          <button
            type="button"
            onClick={startConnect}
            disabled={connecting}
            className="rounded-xl bg-slate-900 text-white font-black text-xs md:text-sm px-5 py-3 hover:bg-slate-800 active:scale-[0.98] transition-all disabled:opacity-60"
          >
            {connecting
              ? isEn ? 'Opening…' : '연동 창을 여는 중'
              : isEn ? 'Connect Instagram' : '인스타그램 연동하기'}
          </button>
          {connectNotice && <p className="text-[12.5px] font-bold text-rose-600 mt-3">{connectNotice}</p>}
        </div>
        {toastEl}
      </main>
    );
  }

  // ------------------------------------------------------------------ 상세
  if (selected) {
    const terms = detail?.terms || null;
    const fee = Number(terms?.fee || 0);
    const mode = rewardModeOf(selected.campaignRewardMode);
    const badge = collabBadge(selected);
    /**
     * 이 협업의 업로드 일정.
     *
     * 방금 읽어 온 상세의 조건표를 먼저 본다 — 담당자가 일정을 확정한 직후에는 목록이
     * 아직 갱신되지 않아, 목록 값만 보면 머리말이 낡은 날짜를 적는다. 캠페인 종료일이
     * 마지막 폴백인 이유는 조건이 정리되기 전에 화면에 놓을 수 있는 날짜가 그것뿐이기
     * 때문이다.
     */
    const selectedUpload = uploadSchedule(
      terms
        ? {
            uploadDue: terms.uploadDue,
            uploadFrom: terms.deliverableSpec?.uploadFrom,
            uploadTo: terms.deliverableSpec?.uploadTo,
          }
        : selected,
      selected.campaignEndDate,
    );
    const selectedUploaded = uploadedAlready({
      uploadUrl: detail?.collab?.uploadUrl ?? selected.uploadUrl,
      uploadConfirmedAt: detail?.collab?.uploadConfirmedAt ?? selected.uploadConfirmedAt,
    });
    // 상세에서는 목록 요약이 아니라 방금 읽어 온 상세로 판정한다. 저장 직후 목록이
    // 아직 갱신되지 않았을 때 머리말과 보드가 다른 말을 하지 않도록.
    const action = actionOf({
      ...selected,
      shipping: detail?.shipping || selected.shipping,
      uploadUrl: detail?.collab?.uploadUrl ?? selected.uploadUrl,
      uploadConfirmedAt: detail?.collab?.uploadConfirmedAt ?? selected.uploadConfirmedAt,
      guideReady: detail
        ? Boolean(
            (detail.guideline?.files || []).length > 0 ||
              String(detail.guideline?.note || '').trim() ||
              String(detail.guideline?.url || '').trim(),
          )
        : Boolean(selected.guideReady),
    });

    /**
     * 상세 탭. 정산은 화면에서 정산까지 굴리는 방식(mode.hasWorkroom)에만 붙인다 —
     * 제품 협찬형은 광고비도 판매 수수료도 없어 정산 자체가 만들어지지 않고,
     * 커머스형의 판매 수수료는 담당자가 브랜드·인플루언서와 직접 정리한다. 빈 정산
     * 탭을 남겨 두면 오지 않을 입금을 기다리게 된다. 조건에 보수가 잡혀 있으면
     * 진행 방식과 무관하게 열어 둔다(예전 방식으로 시작된 협업).
     */
    // 인사이트 · 정산 탭은 없앴다. 인사이트는 인플루언서 메뉴의 인사이트에서 보고, 정산은
    // 이제 브랜드와 인플루언서가 직접 조율한다(담당자를 거치지 않는다).
    const TABS: { key: DetailTab; label: string }[] = [
      { key: 'progress', label: isEn ? 'Progress' : '진행사항' },
      { key: 'ai' as const, label: 'AI' },
    ];
    const activeTab = TABS.some(t => t.key === detailTab) ? detailTab : 'progress';

    return (
      <main className="p-4 md:p-10 w-full animate-in fade-in duration-500 max-w-5xl mx-auto">
        <div className="flex items-center justify-between gap-3 mb-6">
          <button
            onClick={() => { setSelectedId(''); setDetail(null); }}
            className="flex items-center gap-2 text-slate-500 hover:text-slate-900 font-black text-sm transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" /></svg>
            {isEn ? 'Campaign list' : '캠페인 목록'}
          </button>
          <button
            type="button"
            disabled={hidingId === selected.id}
            onClick={() => hideCollab(selected.id, selected.campaignTitle)}
            className="px-3 py-1.5 rounded-lg border border-red-200 text-[12.5px] font-black text-red-500 hover:bg-red-50 disabled:opacity-50 transition-colors"
          >
            {hidingId === selected.id ? (isEn ? 'Deleting…' : '삭제 중…') : isEn ? 'Delete campaign' : '캠페인 삭제'}
          </button>
        </div>

        {/* 머리말. 지금 어느 단계이고 언제까지인지, 보수는 얼마인지 — 진행 중에 계속
            확인하는 값만 남긴다. */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 md:p-8 mb-4">
          <div className="flex items-start gap-4">
            {thumbOf(selected.campaignThumbnail, selected.campaignTitle, 'w-20 h-20 md:w-24 md:h-24 rounded-2xl flex-shrink-0')}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <span className={`px-2.5 py-1 rounded-full text-[12.5px] font-black ${badge.cls}`}>{badge.label}</span>
                {action && (
                  <span
                    className={`px-2.5 py-1 rounded-full text-[12.5px] font-black text-white ${
                      action.revision ? 'bg-amber-500' : 'bg-blue-600'
                    }`}
                  >
                    {isEn ? 'Your turn' : action.revision ? '수정 요청' : '진행 요청'}
                  </span>
                )}
                <span className="text-[12.5px] text-slate-400 font-bold">{mode.label}</span>
                {selected.campaignCategory && (
                  <span className="text-[12.5px] text-slate-400 font-bold">
                    · {CATEGORY_LABELS[selected.campaignCategory] || selected.campaignCategory}
                  </span>
                )}
              </div>
              <h2 className="text-xl md:text-2xl font-black text-slate-900 break-keep">{selected.campaignTitle}</h2>
              {selected.companyName && <p className="text-sm text-slate-500 font-bold mt-1">{selected.companyName}</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-5">
            {/* 지금 할 일이 있으면 '현재 단계' 자리에 그것을 적는다. 단계 이름만 있는
                칸은 "그래서 내가 무엇을 해야 하는가"를 말해 주지 않았다. */}
            <div className={`rounded-xl px-4 py-3 ${action ? (action.revision ? 'bg-amber-50' : 'bg-blue-50') : 'bg-slate-50'}`}>
              <p className={`text-[12px] font-black ${action ? (action.revision ? 'text-amber-600' : 'text-blue-600') : 'text-slate-400'}`}>
                {action ? (isEn ? 'Your next step' : '지금 할 일') : isEn ? 'Current step' : '현재 단계'}
              </p>
              <p className="text-sm font-black text-slate-900 mt-0.5 truncate">
                {action
                  ? `${action.title} · ${action.short}`
                  : selected.currentStageTitle ||
                    (selected.status === 'completed' ? (isEn ? 'All done' : '모든 단계 완료') : isEn ? 'Preparing' : '준비 중')}
              </p>
            </div>
            {/* 업로드 일정 한 칸. 단계마다의 마감은 담당자가 잡는 값이라 여기 적지 않는다 —
                인플루언서가 이 화면에서 세는 날은 콘텐츠가 올라가야 하는 날 하나다. */}
            <div className="bg-slate-50 rounded-xl px-4 py-3">
              <p className="text-[12px] font-black text-slate-400">{isEn ? 'Upload by' : '업로드 일정'}</p>
              <p
                className={`text-sm font-black mt-0.5 ${
                  selectedUploaded
                    ? 'text-emerald-600'
                    : (selectedUpload.daysLeft ?? 1) < 0
                      ? 'text-red-500'
                      : 'text-slate-900'
                }`}
              >
                {selectedUploaded
                  ? isEn ? 'Uploaded' : '업로드 완료'
                  : uploadDueText(selectedUpload.deadline, selectedUpload.daysLeft, isEn)}
              </p>
              {/* 브랜드가 기간으로 등록했으면 그 기간을 그대로 적는다. 남은 날만 있으면
                  "며칠 사이에 올려도 되는 일정"인지 그날 하루인지 구별되지 않는다. */}
              {selectedUpload.deadline && !selectedUploaded && (
                <p className="text-[12px] font-bold text-slate-400 mt-0.5">
                  {selectedUpload.to && selectedUpload.to !== selectedUpload.from
                    ? `${monthDay(selectedUpload.from)} ~ ${monthDay(selectedUpload.to)}`
                    : `${monthDay(selectedUpload.deadline)}${isEn ? '' : '까지'}`}
                </p>
              )}
            </div>
            <div className="bg-slate-50 rounded-xl px-4 py-3 col-span-2 md:col-span-1">
              <p className="text-[12px] font-black text-slate-400">{isEn ? 'Payout' : '보수'}</p>
              {/* 확정된 보수 한 값만 적는다. 세금을 뗀 금액을 함께 적던 때에는
                  같은 칸에 두 금액이 서서, 어느 쪽이 내 보수인지 되묻게 만들었다. */}
              <p className="text-sm font-black text-slate-900 mt-0.5 truncate">
                {fee > 0 ? formatKoreanWon(fee) : isEn ? 'In negotiation' : '협의 중'}
              </p>
              {terms && (
                <p className={`text-[12px] font-black mt-0.5 ${terms.lockedAt ? 'text-emerald-600' : 'text-amber-600'}`}>
                  {terms.lockedAt ? (isEn ? 'Confirmed' : '조건 확정') : isEn ? 'Awaiting' : '확정 대기'}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4">
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${selected.status === 'cancelled' ? 'bg-red-400' : 'bg-slate-900'}`}
                style={{ width: `${Math.min(100, Math.max(0, selected.progress || 0))}%` }}
              />
            </div>
          </div>
        </div>

        {/* 탭 */}
        <div className="flex items-center gap-1 border-b border-slate-100 mb-5 overflow-x-auto">
          {TABS.map(t => (
            <button
              key={t.key}
              onClick={() => setDetailTab(t.key)}
              className={`px-4 py-3 text-xs font-black whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 ${
                activeTab === t.key
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-600'
              }`}
            >
              {t.label}
              {/* 다른 탭을 보고 있어도 진행사항에 할 일이 남아 있다는 것은 보여야 한다. */}
              {t.key === 'progress' && action && (
                <span className={`w-1.5 h-1.5 rounded-full ${action.revision ? 'bg-amber-500' : 'bg-blue-600'}`} />
              )}
            </button>
          ))}
        </div>

        {detailLoading ? (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-10 text-center">
            <div className="w-8 h-8 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm text-slate-400 font-bold">{isEn ? 'Loading...' : '불러오는 중...'}</p>
          </div>
        ) : !detail ? (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-10 text-center">
            <p className="text-sm text-slate-500 font-bold">{isEn ? 'Failed to load.' : '정보를 불러오지 못했습니다.'}</p>
            <button
              onClick={() => openCollab(selected.id)}
              className="mt-3 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-700 transition-colors"
            >
              {isEn ? 'Retry' : '다시 시도'}
            </button>
          </div>
        ) : (
          <>
            {/* -------------------------------------------------- 진행사항 */}
            {activeTab === 'progress' && (
              <div className="space-y-3">
                <CampaignProcessBoard
                  collabId={detail.collab.id}
                  role="influencer"
                  detail={detail}
                  onRefresh={async () => {
                    await refreshDetail(detail.collab.id);
                    await load();
                  }}
                  onNotify={notify}
                />
                <div className="flex items-center justify-between gap-3 pt-0.5">
                  <p className="text-[12.5px] text-slate-400 font-bold">
                    {isEn ? 'Questions on terms or schedule?' : '조건 · 일정 문의는 담당자에게 보내 주세요.'}
                  </p>
                  <button
                    onClick={openManagerChat}
                    className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-600 text-[12.5px] font-black hover:border-slate-900 hover:text-slate-900 transition-colors flex-shrink-0"
                  >
                    {isEn ? 'Chat with manager' : '담당자와 대화'}
                  </button>
                </div>
              </div>
            )}

            {/* -------------------------------------------------- AI
                가이드 파일 · 지금 기획안 · 브랜드 피드백은 서버가 로그인한 계정으로
                직접 읽는다. 여기서 넘기는 것은 "어느 캠페인을 열어 두고 있는지"와,
                이미 불러온 상세(초안 반영 버튼을 잠글지 판단하는 값)뿐이다.

                반영은 진행사항 탭의 '등록하기'와 같은 API 로 간다. 그래서 반영 뒤에는
                진행사항 탭과 같은 방식으로 다시 불러와야 새 버전이 화면에 보인다. */}
            {activeTab === 'ai' && (
              <CampaignAiAssistant
                userName={userName}
                collabId={detail.collab.id}
                detail={detail}
                campaignTitle={selected.campaignTitle}
                onNotify={notify}
                onApplied={async () => {
                  await refreshDetail(detail.collab.id);
                  await load();
                }}
                isEn={isEn}
              />
            )}
          </>
        )}
        {toastEl}
      </main>
    );
  }

  // ------------------------------------------------------------------ 목록
  return (
    <main className="p-4 md:p-10 w-full animate-in fade-in duration-500 max-w-5xl mx-auto">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
        <div>
          <h2 className="text-lg md:text-2xl font-black text-slate-900">{isEn ? 'My Campaigns' : 'MY 캠페인'}</h2>
          <p className="text-xs md:text-sm text-slate-500 font-medium mt-1">
            {isEn
              ? 'Campaigns a brand selected you for. Open one to upload your plan, draft video and post at each step.'
              : '브랜드에 최종 선정된 캠페인이에요. 캠페인을 눌러 단계별로 기획안 · 초안 영상 · 업로드 링크를 올려 주세요'}
          </p>
        </div>
        <button
          onClick={load}
          className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-500 text-xs font-black hover:border-slate-900 hover:text-slate-900 transition-colors"
        >
          {isEn ? 'Refresh' : '새로고침'}
        </button>
      </header>

      {/* 진행중 · 마감됨. 끝난 협업은 지워지지 않고 쌓이기만 하므로, 시간이 지나면
          지금 손댈 협업이 지난 기록 사이에 묻힌다. 기본은 진행중이다. */}
      {!loading && (
        <div className="flex items-center gap-1.5 mb-4 p-1 bg-slate-100 rounded-xl w-full md:w-auto md:inline-flex">
          {([
            { key: 'active' as ListTab, label: isEn ? 'In progress' : '진행중', count: tabCounts.active },
            { key: 'closed' as ListTab, label: isEn ? 'Closed' : '마감됨', count: tabCounts.closed },
          ] as { key: ListTab; label: string; count: number | null }[]).map(t => (
            <button
              key={t.key}
              type="button"
              onClick={() => setListTab(t.key)}
              className={`flex-1 md:flex-none px-4 py-2 rounded-lg text-xs font-black transition-colors ${
                listTab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {t.label}
              {t.count !== null && (
                <span className={`ml-1.5 ${listTab === t.key ? 'text-blue-600' : 'text-slate-400'}`}>{t.count}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="text-center py-20">
          <div className="w-10 h-10 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-sm text-slate-400 font-bold">{isEn ? 'Loading campaigns...' : '캠페인 불러오는 중...'}</p>
        </div>
      ) : loadError ? (
        <div className="text-center py-20">
          <h3 className="text-lg font-black text-slate-900 mb-2">
            {isEn ? "Couldn't load your campaigns" : '캠페인을 불러오지 못했습니다'}
          </h3>
          <p className="text-sm text-slate-500 font-medium mb-4">{loadError}</p>
          <button
            onClick={load}
            className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-black hover:bg-slate-700"
          >
            {isEn ? 'Try again' : '다시 시도'}
          </button>
        </div>
      ) : collabs.length === 0 && waiting.length === 0 ? (
        <div className="text-center py-20">
          <div className="w-16 h-16 bg-slate-50 rounded-3xl flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
            </svg>
          </div>
          <h3 className="text-lg font-black text-slate-900 mb-2">
            {isEn ? 'No campaigns yet' : '진행 중인 캠페인이 없습니다'}
          </h3>
          <p className="text-sm text-slate-500 font-medium">
            {isEn
              ? 'When a brand selects you for a campaign, it shows up here.'
              : '브랜드에 최종 선정되면 캠페인이 이곳에 나타납니다'}
          </p>
        </div>
      ) : (
        <>
          {shownCollabs.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-3">
              {shownCollabs.map(c => {
                const badge = collabBadge(c);
                const cardAction = actionOf(c);
                // 카드에 적는 날짜도 업로드 일정 하나다. 단계 마감은 담당자가 잡는 값이라,
                // 카드마다 다른 단계의 마감이 섞여 있으면 목록이 서로 다른 기준의 날짜를
                // 나란히 세운 것이 된다.
                const cardUpload = uploadSchedule(c, c.campaignEndDate);
                const overdue = (cardUpload.daysLeft ?? 1) < 0 && c.status !== 'completed';
                return (
                  <button
                    key={c.id}
                    onClick={() => openCollab(c.id)}
                    className={`text-left bg-white rounded-xl border transition-all cursor-pointer group overflow-hidden hover:shadow-lg ${
                      cardAction
                        ? cardAction.revision
                          ? 'border-amber-300 ring-1 ring-amber-200'
                          : 'border-blue-300 ring-1 ring-blue-200'
                        : 'border-slate-100 hover:border-blue-200'
                    }`}
                  >
                    <div className="w-full aspect-square bg-slate-50 overflow-hidden relative">
                      {thumbOf(c.campaignThumbnail, c.campaignTitle, 'w-full h-full group-hover:scale-105 transition-transform duration-300')}
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-lg text-[12px] font-black shadow-sm ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {cardAction && (
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[12px] font-black text-white shadow-sm ${
                              cardAction.revision ? 'bg-amber-500' : 'bg-blue-600'
                            }`}
                          >
                            {isEn ? 'Your turn' : cardAction.revision ? '수정 요청' : '진행 요청'}
                          </span>
                        )}
                      </div>
                      {c.status !== 'completed' && c.status !== 'cancelled' && cardUpload.deadline && (
                        <span
                          className={`absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-lg text-[12px] font-black shadow-sm text-white ${
                            uploadedAlready(c) ? 'bg-emerald-500' : overdue ? 'bg-rose-500' : 'bg-slate-900/85'
                          }`}
                        >
                          {uploadedAlready(c)
                            ? isEn ? 'Uploaded' : '업로드 완료'
                            : uploadDueText(cardUpload.deadline, cardUpload.daysLeft, isEn)}
                        </span>
                      )}
                      {/* 브랜드가 남긴 새 소식(피드백, 단계 처리) 개수. 협업 타임라인
                          메뉴의 빨간 배지와 같은 모양으로, 어느 협업을 열어야 하는지
                          목록에서 바로 보이게 한다. */}
                      {(c.unreadEvents || 0) > 0 && (
                        <span className="absolute bottom-2.5 right-2.5 bg-red-500 text-white text-[12.5px] font-black min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full shadow-md">
                          {c.unreadEvents > 99 ? '99+' : c.unreadEvents}
                        </span>
                      )}
                    </div>

                    <div className="p-2.5 md:p-3">
                      <div className="flex items-center gap-1.5 mb-1">
                        {c.companyName && (
                          <span className="text-[12px] text-slate-400 font-bold truncate">{c.companyName}</span>
                        )}
                        {c.campaignCategory && (
                          <>
                            <span className="text-slate-200">·</span>
                            <span className="text-[12px] text-slate-400 font-medium truncate">
                              {CATEGORY_LABELS[c.campaignCategory] || c.campaignCategory}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="font-black text-xs md:text-sm text-slate-900 line-clamp-1 group-hover:text-blue-600 transition-colors mb-1.5">
                        {c.campaignTitle}
                      </h3>
                      <p
                        className={`text-[12px] font-bold truncate mb-1.5 ${
                          cardAction ? (cardAction.revision ? 'text-amber-600' : 'text-blue-600') : 'text-slate-500'
                        }`}
                      >
                        {cardAction
                          ? `${cardAction.title} · ${cardAction.short}`
                          : c.currentStageTitle ||
                            (c.status === 'completed' ? (isEn ? 'All done' : '모든 단계 완료') : isEn ? 'Preparing' : '준비 중')}
                      </p>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${c.status === 'cancelled' ? 'bg-red-400' : 'bg-slate-900'}`}
                          style={{ width: `${Math.min(100, Math.max(0, c.progress || 0))}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* 지원해 두고 결과를 기다리는 캠페인. 협업이 아직 없어 열 진행사항이 없으므로
              누를 수 없게 두되, 무엇을 기다리는 중인지는 카드에 적어 둔다. */}
          {shownWaiting.length > 0 && (
            <section className={shownCollabs.length > 0 ? 'mt-8' : ''}>
              <h3 className="text-sm font-black text-slate-900 mb-1">
                {isEn ? 'Selected · getting ready' : '선정 · 진행 준비'}
              </h3>
              <p className="text-[12.5px] text-slate-400 font-medium mb-3">
                {isEn
                  ? 'Once the manager confirms the terms, the campaign moves up and its steps open.'
                  : '담당자가 조건을 확정하면 위 목록으로 옮겨지고 진행 단계가 열립니다.'}
              </p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-3">
                {shownWaiting.map(a => {
                  const status = APPLY_STATUS.accepted;
                  return (
                    <div key={a.id} className="bg-white rounded-xl border border-slate-100 overflow-hidden opacity-90">
                      <div className="w-full aspect-square bg-slate-50 overflow-hidden relative">
                        {thumbOf(a.thumbnail_url, a.campaign_title, 'w-full h-full')}
                        <span className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg text-[12px] font-black shadow-sm ${status.cls}`}>
                          {status.label}
                        </span>
                      </div>
                      <div className="p-2.5 md:p-3">
                        <div className="flex items-center gap-1.5 mb-1">
                          {a.brand_name && (
                            <span className="text-[12px] text-slate-400 font-bold truncate">{a.brand_name}</span>
                          )}
                          {a.category && (
                            <>
                              <span className="text-slate-200">·</span>
                              <span className="text-[12px] text-slate-400 font-medium truncate">
                                {CATEGORY_LABELS[a.category] || a.category}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="font-black text-xs md:text-sm text-slate-900 line-clamp-1 mb-1">
                          {a.campaign_title}
                        </h3>
                        <p className="text-[12px] text-slate-400 font-medium line-clamp-2">{status.note}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 전체가 빈 것과 이 탭만 빈 것은 다른 말이다. 위쪽 안내("지원하면
              나타납니다")를 여기서 또 보여 주면, 마감된 협업이 있는 사람이
              진행중 탭에서 "지원한 적 없다"는 말을 듣는다. */}
          {shownCollabs.length === 0 && shownWaiting.length === 0 && (
            <div className="text-center py-16">
              <p className="text-sm text-slate-400 font-bold">
                {listTab === 'closed'
                  ? isEn ? 'No closed campaigns yet.' : '마감된 캠페인이 아직 없습니다.'
                  : isEn ? 'Nothing in progress right now.' : '진행 중인 캠페인이 없습니다.'}
              </p>
              {listTab === 'active' && tabCounts.closed > 0 && (
                <button
                  type="button"
                  onClick={() => setListTab('closed')}
                  className="mt-3 text-xs font-black text-blue-600 hover:text-blue-700"
                >
                  {isEn ? `See ${tabCounts.closed} closed` : `마감된 캠페인 ${tabCounts.closed}건 보기`}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {toastEl}
    </main>
  );
};

export default CreatorCampaignCollabs;
