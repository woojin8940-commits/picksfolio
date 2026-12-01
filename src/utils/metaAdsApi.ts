import { authHeaders, fetchWithTimeout } from '../services/apiService';
import type { AdCta, AdGender, AdPlacement, AdTargetItem, BidStrategy, BoostObjective } from './adBoosts';

/**
 * 메타 광고 집행·페이지 조회 — 화면에서 부르는 쪽.
 *
 * 서버 함수(netlify/functions/api-meta-ads-*)가 저장해 둔 토큰으로 메타 그래프를 부르고,
 * 여기서는 그 결과를 화면이 쓰는 모양으로 받는다. 화면이 스스로 만드는 값은 없다 —
 * 광고 상태·지표·페이지 목록·게시물 반응 모두 메타가 돌려준 그대로다(응답의 source 가
 * 'meta_graph_api' 이고 fetchedAt 이 조회 시각이다).
 */

const normalize = (username: string) => (username || '').replace(/^biz\//, '').toLowerCase().trim();

export type MetaApiError = { error: string; code?: string; metaErrorCode?: number; status: number };

/** 오류는 던지지 않고 값으로 돌려준다. 화면이 메타 문장을 그대로 보여 준다. */
export type MetaApiResult<T> = ({ ok: true } & T) | ({ ok: false } & MetaApiError);

async function call<T>(
  username: string,
  path: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<MetaApiResult<T>> {
  try {
    const res = await fetchWithTimeout(
      path,
      {
        ...init,
        headers: await authHeaders(
          init.body ? { 'Content-Type': 'application/json' } : {},
          { account: username },
        ),
      },
      timeoutMs,
    );
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok && res.status !== 202) {
      // 단계 실패 응답에는 그때까지 만든 기록(record)이 같이 온다. 그대로 넘긴다.
      return {
        ...data,
        ok: false,
        status: res.status,
        error: String(data?.error || `요청에 실패했습니다. (HTTP ${res.status})`),
        code: data?.code,
        metaErrorCode: data?.metaErrorCode,
      };
    }
    return { ...(data as T), ok: true };
  } catch (e) {
    const aborted = (e as Error)?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      error: aborted ? '응답이 늦어 요청을 멈췄습니다. 다시 시도해 주세요.' : '네트워크 오류로 요청하지 못했습니다.',
    };
  }
}

/** 토큰이 없거나 만료돼 다시 연동해야 하는 오류인지. */
export const needsReconnect = (res: { ok: boolean; code?: string; metaErrorCode?: number }) =>
  !res.ok && ((typeof res.code === 'string' && res.code.startsWith('token_')) || [10, 190, 200].includes(res.metaErrorCode || 0));

/* ---------------------------------------------------------------------------------------- */
/* 페이지                                                                                   */
/* ---------------------------------------------------------------------------------------- */

export type MetaPage = {
  id: string;
  name: string;
  category: string;
  link: string;
  pictureUrl: string;
  followers: number;
  instagramUserId: string;
  instagramUsername: string;
  /** 이 사람이 페이지에서 광고 작업(ADVERTISE) 권한을 가졌는지. */
  canAdvertise: boolean;
};

export const fetchMetaPages = (username: string) =>
  call<{ pages: MetaPage[]; fetchedAt: string; source: string }>(
    username,
    `/api/meta-ads/pages/${encodeURIComponent(normalize(username))}`,
  );

/**
 * 협업 게시물의 실제 이미지. 인플루언서가 업로드 단계에 적은 게시물 주소로 찾는다 —
 * 부스팅 미리보기가 광고로 나갈 그 게시물을 그리게 하기 위해서다.
 */
export const fetchCollabPostImage = (username: string, collabId: string) =>
  call<{ imageUrl: string; uploadUrl: string; source: string }>(
    username,
    `/api/business/post-image/${encodeURIComponent(normalize(username))}?collabId=${encodeURIComponent(collabId)}`,
    {},
    12_000,
  );

export type MetaPagePost = {
  id: string;
  message: string;
  createdTime: string;
  permalinkUrl: string;
  pictureUrl: string;
  reactions: number;
  comments: number;
  shares: number;
  engagement: number;
};

export type MetaPageEngagement = {
  page: { id: string; name: string; link: string; pictureUrl: string; followers: number };
  posts: MetaPagePost[];
  totals: { posts: number; reactions: number; comments: number; shares: number; engagement: number };
  fetchedAt: string;
  source: string;
};

export const fetchPageEngagement = (username: string, pageId: string) =>
  call<MetaPageEngagement>(
    username,
    `/api/meta-ads/pages/${encodeURIComponent(normalize(username))}/${encodeURIComponent(pageId)}/engagement`,
  );

/** 광고 현황과 캠페인 이력이 같은 페이지를 보도록 브라우저에 고른 페이지를 남긴다. */
const pageKey = (username: string) => `picks_meta_ad_page_${normalize(username)}`;
const PAGE_EVENT = 'picks:meta-ad-page-changed';

export const readSelectedPageId = (username: string): string => {
  try {
    return localStorage.getItem(pageKey(username)) || '';
  } catch {
    return '';
  }
};

export const writeSelectedPageId = (username: string, pageId: string) => {
  try {
    localStorage.setItem(pageKey(username), pageId);
  } catch {}
  try {
    window.dispatchEvent(new Event(PAGE_EVENT));
  } catch {}
};

/** 새로 연동·재연동·연동 해제 직후에는 이전에 고른 페이지를 잊고 선택 전 상태로 돌린다. */
export const clearSelectedPageId = (username: string) => {
  try {
    localStorage.removeItem(pageKey(username));
  } catch {}
  try {
    window.dispatchEvent(new Event(PAGE_EVENT));
  } catch {}
};

export const subscribeSelectedPage = (onChange: () => void): (() => void) => {
  window.addEventListener(PAGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(PAGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
};

/* ---------------------------------------------------------------------------------------- */
/* 소재 업로드                                                                              */
/* ---------------------------------------------------------------------------------------- */

const mediaPath = (username: string) => `/api/meta-ads/media/${encodeURIComponent(normalize(username))}`;

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * 광고 이미지로 보낼 크기로 줄인다. 함수 요청 본문 상한(6MB) 안에 들어가야 하고,
 * 메타 피드 광고는 긴 변 1080~1440px 이면 충분하다.
 */
const MAX_AD_EDGE = 1440;

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'));
    img.src = src;
  });

async function imageForUpload(source: Blob | string): Promise<string> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, MAX_AD_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이미지를 줄이지 못했습니다.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9).replace(/^data:[^,]*,/, '');
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
}

/** 이미지 한 장을 광고 계정에 올리고 메타 이미지 해시를 받는다. */
export async function uploadAdImage(
  username: string,
  adAccountId: string,
  source: Blob | string,
): Promise<MetaApiResult<{ hash: string; url: string }>> {
  let bytes: string;
  try {
    bytes = await imageForUpload(source);
  } catch (e) {
    return { ok: false, status: 0, error: (e as Error)?.message || '이미지를 준비하지 못했습니다.' };
  }
  return call(username, mediaPath(username), {
    method: 'POST',
    body: JSON.stringify({ kind: 'image', adAccountId, bytes }),
  }, 60_000);
}

/** 영상 조각 크기. base64 로 늘어나도(×4/3) 함수 본문 상한 안에 들어간다. */
const VIDEO_CHUNK = 3 * 1024 * 1024;

/**
 * 영상을 메타의 분할 업로드로 올린다. 조각마다 진행률을 알려 준다.
 * 메타가 다음 조각의 범위(start/end offset)를 정해 주므로 그 범위대로 자른다.
 */
export async function uploadAdVideo(
  username: string,
  adAccountId: string,
  file: File,
  onProgress?: (ratio: number) => void,
): Promise<MetaApiResult<{ videoId: string }>> {
  const path = mediaPath(username);
  const start = await call<{ sessionId: string; videoId: string; startOffset: number; endOffset: number }>(
    username,
    path,
    { method: 'POST', body: JSON.stringify({ kind: 'video_start', adAccountId, fileSize: file.size }) },
  );
  if (!start.ok) return start;

  const validRange = (from: number, to: number) =>
    Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && from <= to && to <= file.size &&
    (from < to || from === file.size);
  if (!start.sessionId || !start.videoId || !validRange(start.startOffset, start.endOffset)) {
    return { ok: false, status: 502, error: 'Meta에서 영상 업로드 범위를 확인하지 못했습니다.' };
  }
  let startOffset = start.startOffset;
  let endOffset = start.endOffset;
  while (startOffset < endOffset) {
    const end = Math.min(endOffset, startOffset + VIDEO_CHUNK);
    const chunk = await blobToBase64(file.slice(startOffset, end));
    const res = await call<{ startOffset: number; endOffset: number }>(
      username,
      path,
      {
        method: 'POST',
        body: JSON.stringify({ kind: 'video_transfer', adAccountId, sessionId: start.sessionId, startOffset, chunk }),
      },
      120_000,
    );
    if (!res.ok) return res;
    if (!validRange(res.startOffset, res.endOffset) || res.startOffset <= startOffset || res.startOffset > end) {
      return { ok: false, status: 502, error: '영상 업로드가 진행되지 않았습니다. 다시 업로드해 주세요.' };
    }
    startOffset = res.startOffset;
    endOffset = res.endOffset;
    onProgress?.(Math.min(1, startOffset / file.size));
  }
  if (startOffset !== file.size) return { ok: false, status: 502, error: '영상 전송이 완료되지 않았습니다.' };

  const finish = await call<{ ok: boolean }>(username, path, {
    method: 'POST',
    body: JSON.stringify({ kind: 'video_finish', adAccountId, sessionId: start.sessionId, title: file.name }),
  });
  if (!finish.ok) return finish;
  onProgress?.(1);
  return { ok: true, videoId: start.videoId };
}

/* ---------------------------------------------------------------------------------------- */
/* 광고                                                                                     */
/* ---------------------------------------------------------------------------------------- */

export type MetaAdStep = 'campaign' | 'adset' | 'creative' | 'ad' | 'done';

export type MetaAdDisplayStatus = 'draft' | 'review' | 'active' | 'paused' | 'rejected' | 'issue' | 'ended';

/** 서버가 저장한 집행 기록(만든 메타 객체의 ID 와 픽스폴리오 쪽 맥락). */
export type MetaAdRecord = {
  id: string;
  pendingStep?: string;
  pendingName?: string;
  resumeRetryRequired?: boolean;
  createdAt: string;
  updatedAt: string;
  source: 'partnership' | 'own';
  adAccountId: string;
  currency: string;
  step: MetaAdStep;
  error?: string;
  errorCode?: number;
  warnings: string[];
  campaignId?: string;
  adSetId?: string;
  creativeId?: string;
  adId?: string;
  initialStatus: 'ACTIVE' | 'PAUSED';
  objective: BoostObjective;
  metaObjective?: string;
  name: string;
  headline?: string;
  bodyText?: string;
  cta?: AdCta;
  linkUrl?: string;
  pageId: string;
  pageName?: string;
  instagramUserId?: string;
  thumbnailUrl?: string;
  creativeKind?: 'image' | 'video';
  campaignTitle?: string;
  collabId?: string;
  campaignRef?: string;
  creatorHandle?: string;
  partnershipCode?: string;
  budgetKrw: number;
  startDate: string;
  endDate: string;
  ageBands: string[];
  regions: string[];
  placementMode: 'auto' | 'manual';
  placements: AdPlacement[];
} & AdAdvancedSettings;

/**
 * 광고 관리자와 같은 세부 설정. 예전 기록에는 없으므로 모두 선택 값이다 — 없으면 서버가
 * 예전과 같은 기본값(총 예산 · 최고 볼륨 · 성별 전체 · 목표의 기본 성과 목표)으로 만든다.
 */
export type AdAdvancedSettings = {
  budgetType?: 'daily' | 'lifetime';
  bidStrategy?: BidStrategy;
  /** 결과당 비용 목표 · 입찰가 한도의 금액(원). */
  bidAmountKrw?: number;
  optimizationGoal?: string;
  conversionEvent?: string;
  pixelId?: string;
  gender?: AdGender;
  ageMin?: number;
  ageMax?: number;
  interests?: AdTargetItem[];
  audiences?: AdTargetItem[];
  excludedAudiences?: AdTargetItem[];
  advantageAudience?: boolean;
  /** 도달 · 노출 최적화의 빈도 제한(n일에 최대 m회). */
  frequencyCap?: { impressions: number; days: number } | null;
  urlTags?: string;
  campaignName?: string;
  /** 광고 관리자의 광고 세트 이름 · 광고 이름. 비어 있으면 캠페인 이름에서 만든다. */
  adSetName?: string;
  adName?: string;
  /** 표시 링크 — 버튼 옆에 보이는 주소. 실제로 이동하는 주소는 linkUrl 이다. */
  displayLink?: string;
  /** 기존 캠페인에 넣기(없으면 새 캠페인). */
  existingCampaignId?: string;
  /** 기여 설정 — 판매 목표에서만. 7c1v = 클릭 후 7일 · 조회 후 1일. */
  attribution?: '7c1v' | '7c' | '1c' | '1c1v';
  /** 메타 자동 보정(Advantage+ 크리에이티브). 기본 off. */
  creativeEnhancements?: 'off' | 'on';
  /** 크리에이터 오디언스. */
  creatorAudience?: '' | 'include' | 'exclude';
};

export type MetaCampaignOption = { id: string; name: string; objective: string; status: string; campaignBudget: boolean };

/** 기존 캠페인에 넣기 — 광고 계정의 진행 중 · 일시중지 캠페인. */
export const fetchMetaCampaigns = (username: string, adAccountId: string) =>
  call<{ campaigns: MetaCampaignOption[] }>(username, `/api/meta-ads/ads/${encodeURIComponent(normalize(username))}`, {
    method: 'POST',
    body: JSON.stringify({ action: 'campaigns', adAccountId }),
  });

/** 목록 조회 때 메타에서 새로 읽은 값. */
export type MetaAdLive = {
  displayStatus: MetaAdDisplayStatus;
  /** 메타의 effective_status 원문(광고 관리자와 같은 말). */
  effectiveStatus: string;
  configuredStatus?: string;
  campaignStatus?: string;
  reviewFeedback?: string[];
  issues?: string[];
  impressions?: number;
  clicks?: number;
  reach?: number;
  spend?: number;
  conversions?: number;
  conversionValue?: number;
  /** 링크 클릭. clicks 는 프로필·더보기까지 포함한 모든 클릭이다. */
  linkClicks?: number;
  /** 이벤트별 횟수(PURCHASE · ADD_TO_CART · LANDING_PAGE_VIEW · THRUPLAY …). */
  events?: Record<string, number>;
  /** 이벤트별 전환 가치(구매 · 장바구니 · 결제 시작). */
  eventValues?: Record<string, number>;
};

export type MetaAdWithLive = MetaAdRecord & { meta: MetaAdLive };

const adsPath = (username: string) => `/api/meta-ads/ads/${encodeURIComponent(normalize(username))}`;

/** 지표 기간 — 광고 관리자의 날짜 선택과 같은 값(date_preset). */
export const AD_DATE_RANGES = [
  { value: 'today', label: '오늘' },
  { value: 'yesterday', label: '어제' },
  { value: 'last_7d', label: '최근 7일' },
  { value: 'last_30d', label: '최근 30일' },
  { value: 'this_month', label: '이번 달' },
  { value: 'maximum', label: '전체 기간' },
] as const;
export type AdDateRange = (typeof AD_DATE_RANGES)[number]['value'];

export const fetchMetaAds = (username: string, adAccountId?: string, range: AdDateRange = 'maximum') => {
  const query = new URLSearchParams();
  if (adAccountId) query.set('account', adAccountId);
  if (range !== 'maximum') query.set('range', range);
  const qs = query.toString();
  return call<{ ads: MetaAdWithLive[]; errors: string[]; reconnectRequired?: boolean; fetchedAt: string; source: string }>(
    username,
    `${adsPath(username)}${qs ? `?${qs}` : ''}`,
  );
};

/** 집행하기에서 보내는 값. imageHash/videoId 는 업로드를 마친 뒤 채운다. */
export type MetaAdDraft = {
  source: 'partnership' | 'own';
  adAccountId: string;
  pageId: string;
  initialStatus: 'ACTIVE' | 'PAUSED';
  objective?: BoostObjective;
  headline?: string;
  bodyText?: string;
  cta?: AdCta;
  linkUrl?: string;
  imageHash?: string;
  videoId?: string;
  creativeKind?: 'image' | 'video';
  thumbnailUrl?: string;
  campaignTitle?: string;
  collabId?: string;
  campaignRef?: string;
  creatorHandle?: string;
  partnershipCode?: string;
  budgetKrw: number;
  startDate: string;
  endDate: string;
  ageBands: string[];
  regions: string[];
  placementMode: 'auto' | 'manual';
  placements: string[];
} & AdAdvancedSettings;

type StepResult = MetaApiResult<{ record: MetaAdRecord; pending?: boolean; note?: string; retryAfterMs?: number }> & { record?: MetaAdRecord; pendingName?: string };

export const createMetaAd = (username: string, draft: MetaAdDraft, requestId: string, signal?: AbortSignal) =>
  call<{ record: MetaAdRecord }>(username, adsPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'create', draft, requestId }),
    signal,
  }) as Promise<StepResult>;

export const continueMetaAd = (username: string, id: string, signal?: AbortSignal) =>
  call<{ record: MetaAdRecord; pending?: boolean }>(username, adsPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'continue', id }),
    signal,
  }) as Promise<StepResult>;

export const recoverMetaAd = (username: string, record: MetaAdRecord, signal?: AbortSignal, recovery: { objectId?: string; confirmNotCreated?: boolean; pendingName?: string } = {}) =>
  call(username, adsPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'recover', id: record.id, ...recovery }),
    signal,
  }) as Promise<StepResult>;

/**
 * 멈춘 광고를 고친 설정으로 다시 만든다. 서버가 기록에 남은 캠페인을 지우고 캠페인부터
 * 다시 만들어 첫 단계 결과를 돌려준다 — 남은 단계는 runRemainingSteps 로 잇는다.
 * 직접 올린 소재는 파일을 바꾸지 않았으면 imageHash 를 비워 보낸다(기록의 소재를 쓴다).
 */
export const resumeMetaAd = (username: string, id: string, draft: Partial<MetaAdDraft>, requestId: string, signal?: AbortSignal) =>
  call<{ record: MetaAdRecord }>(username, adsPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'resume', id, draft, requestId }),
    signal,
  }) as Promise<StepResult>;

/** 광고 기록을 지운다. removeFromMeta 면 메타 캠페인(아래 세트·광고 포함)도 지운다. */
export const deleteMetaAd = (username: string, id: string, removeFromMeta: boolean) =>
  call<{ ok: boolean }>(username, adsPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'delete', id, removeFromMeta }),
  });

export const setMetaAdStatus = (username: string, id: string, status: 'ACTIVE' | 'PAUSED') =>
  call<{ ok: boolean }>(username, adsPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'status', id, status }),
  });

const ADS_EVENT = 'picks:meta-ads-changed';

/** 광고를 만들거나 상태를 바꾼 뒤, 광고 현황·캠페인 이력이 다시 읽도록 알린다. */
export const notifyMetaAdsChanged = () => {
  try {
    window.dispatchEvent(new Event(ADS_EVENT));
  } catch {}
};

export const subscribeMetaAds = (onChange: () => void): (() => void) => {
  window.addEventListener(ADS_EVENT, onChange);
  return () => window.removeEventListener(ADS_EVENT, onChange);
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 기록이 만들어진 뒤 남은 단계(광고 세트 → 소재 → 광고)를 하나씩 진행한다.
 *
 * 영상 소재는 메타가 처리를 마칠 때까지 소재를 만들 수 없어서(202 pending), 잠시 기다렸다
 * 같은 단계를 다시 부른다. 실패하면 거기서 멈추고 기록을 돌려준다 — 광고 현황에서
 * '이어서 만들기' 로 같은 단계부터 다시 할 수 있다.
 */
export async function runRemainingSteps(
  username: string,
  record: MetaAdRecord,
  onStep: (record: MetaAdRecord, note?: string) => void,
  signal?: AbortSignal,
): Promise<{ record: MetaAdRecord; error?: string }> {
  let current = record;
  let waits = 0;
  while (current.step !== 'done') {
    if (signal?.aborted) return { record: current, error: '요청을 중단했습니다. Meta 광고현황에서 진행 상태를 확인해 주세요.' };
    let res = current.pendingStep || current.resumeRetryRequired
      ? await recoverMetaAd(username, current, signal)
      : await continueMetaAd(username, current.id, signal);
    if (!res.ok && current.pendingStep && ['AD_NOT_FOUND', 'AD_RESULT_UNKNOWN', 'AD_RESULT_AMBIGUOUS'].includes(res.code || '') && !signal?.aborted) {
      const name = res.pendingName || current.pendingName || current.name;
      const objectId = window.prompt(`Meta 광고 관리자에서 '${name}' 생성 여부를 확인해 주세요. 이미 생성됐다면 해당 객체 ID를 입력하세요. 생성되지 않은 것이 확실하면 '미생성'을 입력하세요. 취소하면 재생성하지 않습니다.`);
      if (signal?.aborted) return { record: res.record || current, error: '요청을 중단했습니다.' };
      if (['미생성', 'not created', '未作成'].includes(objectId?.trim() ?? '')) {
        res = await recoverMetaAd(username, current, signal, { confirmNotCreated: true, pendingName: name });
      } else if (objectId?.trim()) {
        res = await recoverMetaAd(username, current, signal, { objectId: objectId.trim() });
      }
    }
    if (signal?.aborted) return { record: res.record || current, error: '요청을 중단했습니다. Meta 광고현황에서 진행 상태를 확인해 주세요.' };
    if (!res.ok) return { record: res.record || current, error: res.error };
    current = res.record;
    if (res.pending) {
      if (++waits > 200) return { record: current, error: 'Meta 처리가 길어지고 있습니다. Meta 광고현황에서 다시 확인해 주세요.' };
      onStep(current, res.note || 'Meta가 영상을 처리하고 있습니다');
      await sleep(Math.max(300, Math.min(5000, res.retryAfterMs || 5000)));
      continue;
    }
    onStep(current);
  }
  return { record: current };
}

/** 단계 이름(화면용). */
export const STEP_LABELS: { step: Exclude<MetaAdStep, 'done'>; label: string; idOf: (r: MetaAdRecord) => string | undefined }[] = [
  { step: 'campaign', label: '캠페인', idOf: (r) => r.campaignId },
  { step: 'adset', label: '광고 세트', idOf: (r) => r.adSetId },
  { step: 'creative', label: '광고 소재', idOf: (r) => r.creativeId },
  { step: 'ad', label: '광고', idOf: (r) => r.adId },
];

/** 메타 광고 관리자에서 이 캠페인을 여는 주소. */
export const adsManagerUrl = (r: Pick<MetaAdRecord, 'adAccountId' | 'campaignId'>) => {
  const act = r.adAccountId.replace(/^act_/, '');
  return `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act}${
    r.campaignId ? `&selected_campaign_ids=${r.campaignId}` : ''
  }`;
};

/* ---------------------------------------------------------------------------------------- */
/* 타겟팅 · 픽셀 · 예상 타겟 규모                                                            */
/* ---------------------------------------------------------------------------------------- */

const targetingPath = (username: string) => `/api/meta-ads/targeting/${encodeURIComponent(normalize(username))}`;

export type MetaInterest = { id: string; name: string; path: string; audienceSize: number };
export type MetaAudience = { id: string; name: string; subtype: string; size: number };
export type MetaPixel = {
  id: string;
  name: string;
  lastFiredTime: string;
  /** 이 픽셀을 가진 Meta 비즈니스. 비즈니스 미연결 광고 계정의 픽셀이면 빈 값. */
  ownerBusinessId?: string;
  ownerBusinessName?: string;
};

/** 상세 타겟팅 검색(관심사 · 행동 · 인구 통계). GET /search?type=adinterest */
export const searchMetaInterests = (username: string, q: string) =>
  call<{ interests: MetaInterest[] }>(username, `${targetingPath(username)}?kind=interests&q=${encodeURIComponent(q)}`);

/** 광고 계정의 맞춤 타겟 · 유사 타겟. */
export const fetchMetaAudiences = (username: string, adAccountId: string) =>
  call<{ audiences: MetaAudience[] }>(
    username,
    `${targetingPath(username)}?kind=audiences&account=${encodeURIComponent(adAccountId)}`,
  );

/** 광고 계정의 Meta 픽셀(데이터 세트). */
export const fetchMetaPixels = (username: string, adAccountId: string) =>
  call<{ pixels: MetaPixel[] }>(username, `${targetingPath(username)}?kind=pixels&account=${encodeURIComponent(adAccountId)}`);

export type MetaPixelStats = {
  pixel: MetaPixel & { unavailable: boolean };
  days: number;
  /** 웹사이트에서 받은 이벤트(광고 유입만이 아니라 사이트 전체). 많은 순. */
  events: { event: string; count: number }[];
};

/** 픽셀이 최근 n일 받은 이벤트 수 — 이벤트 관리자 개요의 숫자. */
export const fetchMetaPixelStats = (username: string, adAccountId: string, pixelId: string, days: 1 | 7 | 28 = 7) =>
  call<MetaPixelStats>(
    username,
    `${targetingPath(username)}?kind=pixelStats&account=${encodeURIComponent(adAccountId)}&pixel=${encodeURIComponent(pixelId)}&days=${days}`,
  );

/** 이벤트 관리자에서 이 픽셀을 여는 주소. */
export const eventsManagerUrl = (pixelId: string) =>
  `https://business.facebook.com/events_manager2/list/pixel/${encodeURIComponent(pixelId)}/overview`;

/** 광고 계정에 새 픽셀(데이터 세트)을 만든다. */
export const createMetaPixel = (username: string, adAccountId: string, name: string) =>
  call<{ pixel: MetaPixel; warning?: string }>(username, targetingPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'createPixel', adAccountId, name }),
  });

/** 지금 타겟으로 잡히는 잠재 고객 규모(광고 관리자 오른쪽의 '타겟 규모'). */
export const estimateMetaAudience = (username: string, adAccountId: string, draft: Partial<MetaAdDraft>) =>
  call<{ lower: number; upper: number }>(username, targetingPath(username), {
    method: 'POST',
    body: JSON.stringify({ action: 'estimate', adAccountId, draft }),
  });

/* ---------------------------------------------------------------------------------------- */
/* 승인된 크리에이터(파트너십 광고)                                                          */
/* ---------------------------------------------------------------------------------------- */

export type ApprovedCreator = {
  id: string;
  username: string;
  profilePictureUrl: string;
  /** 메타가 돌려준 상태(APPROVED, PENDING 등). 없으면 빈 문자열. */
  status: string;
  permissionType: string;
};

type ApprovedCreatorList = { creators: ApprovedCreator[]; fetchedAt: string; source: string };

const creatorsPath = (username: string, igUserId: string) =>
  `/api/meta-ads/creators/${encodeURIComponent(normalize(username))}/${encodeURIComponent(igUserId)}`;

export const fetchApprovedCreators = (username: string, igUserId: string) =>
  call<ApprovedCreatorList>(username, creatorsPath(username, igUserId));

export const changeApprovedCreator = (
  username: string,
  igUserId: string,
  action: 'add' | 'remove',
  creatorUsername: string,
) =>
  call<ApprovedCreatorList>(username, creatorsPath(username, igUserId), {
    method: 'POST',
    body: JSON.stringify({ action, creatorUsername }),
  });
