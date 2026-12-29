import { apiService, authHeaders, fetchWithTimeout } from './apiService';

/** 쇼핑몰 운영실 API(netlify/functions/api-business-ops.mts). */

export type OpsChannelKey = 'musinsa' | 'ably' | 'zigzag' | 'cafe24';

export interface OpsChannelState {
  channel: OpsChannelKey;
  label: string;
  method: 'api_key' | 'oauth';
  /** 실제 연결 방식. browser = 사장님 컴퓨터 연결기가 로그인된 판매자센터에서 읽음 */
  via?: '' | 'browser' | 'api_key' | 'oauth' | 'login';
  secretKey?: boolean;
  csOn?: boolean;
  collecting?: boolean;
  orderPlaces?: Record<string, number> | null;
  ready: boolean;
  connected: boolean;
  status: 'none' | 'pending' | 'active' | 'needs_reauth' | 'error' | 'disconnected';
  loginHint: string;
  lastCollectedAt: string | null;
  lastErrorCode: string;
}

export interface OpsSales {
  days: number;
  channels: { channel: OpsChannelKey; gross: number; fee: number; refund: number; net: number; quantity: number }[];
  products: { name: string; total: number; gross: number; perChannel: Record<string, number> }[];
  connections: { channel: OpsChannelKey; status: string; lastCollectedAt: string | null }[];
}

export interface OpsBrandMemory {
  modelImageUrl: string;
  modelRules: string;
  tone: string;
  policy: string;
  bannedWords: string;
  alwaysInclude: string;
  updatedAt?: string | null;
}

const base = (username: string) =>
  `/api/business/ops/${encodeURIComponent(username.replace(/^biz\//, ''))}`;

async function call<T>(username: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' }, { account: `biz/${username.replace(/^biz\//, '')}` });
  const res = await fetchWithTimeout(`${base(username)}${path}`, { credentials: 'same-origin', ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || '요청을 처리하지 못했어요.');
  return data as T;
}

export type OpsJobKind = 'product' | 'cs' | 'briefing' | 'studio_model' | 'studio_images' | 'studio_video' | 'cafe24_collect' | 'cafe24_cs';

export type OpsOutfitSlot = 'top' | 'bottom' | 'outer' | 'dress' | 'shoes' | 'bag' | 'hat' | 'accessory';
export interface OpsOutfitItem { slot: OpsOutfitSlot; url: string; name: string }

export interface OpsJob {
  id: number;
  kind: OpsJobKind;
  status: 'queued' | 'running' | 'done' | 'failed';
  error: string;
  result: Record<string, unknown>;
  createdAt: string | null;
}

export interface OpsProductData {
  name: string;
  origin: 'cafe24' | 'sample' | string;
  price: number;
  material: string;
  fit: string;
  colors: string[];
  sizeTable: { size: string; detail: string }[];
  description: string;
  faq: { q: string; a: string }[];
  keywords: string[];
  mismatches: { field: string; issue: string }[];
  missing: string[];
  images: string[];
  sourceUrl: string;
}

export interface OpsProduct {
  id: number;
  sourceUrl: string;
  name: string;
  data: Partial<OpsProductData>;
  status: 'draft' | 'approved';
  createdAt: string | null;
}

export interface OpsCsDraft { inquiry: string; type: string; answer: string; needsOwner: boolean }

export interface OpsTask {
  id: number;
  kind: 'product' | 'cs' | 'studio_model' | 'studio_images' | 'studio_video';
  title: string;
  meta: string;
  refId: number | null;
  payload: {
    productId?: number;
    drafts?: OpsCsDraft[];
    images?: string[];
    videos?: string[];
    caption?: string;
  };
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string | null;
  decidedAt: string | null;
}

export interface Cafe24ProductSummary { productNo: string; name: string; price: number; image: string; display: boolean }

export type OpsCsChannel = 'cafe24' | 'musinsa' | 'ably' | 'zigzag';

export interface OpsInquiry {
  id: number;
  channel: OpsCsChannel;
  productName: string;
  title: string;
  body: string;
  askedAt: string | null;
  type: string;
  draft: string;
  needsOwner: boolean;
  status: 'new' | 'drafted' | 'done';
  answer?: string;
  answeredAt?: string | null;
}

export const opsApi = {
  channels: (u: string) => call<{ channels: OpsChannelState[] }>(u, '/channels'),
  connect: (u: string, body: { channel: OpsChannelKey; apiKey?: string; secretKey?: string; consent: boolean; method?: 'browser' }) =>
    call<{ ok: true }>(u, '/channels', { method: 'POST', body: JSON.stringify(body) }),
  disconnect: (u: string, channel: OpsChannelKey) =>
    call<{ ok: true }>(u, `/channels?channel=${channel}`, { method: 'DELETE' }),
  cafe24Connect: (u: string, mallId: string) =>
    call<{ url: string }>(u, '/cafe24-connect', { method: 'POST', body: JSON.stringify({ mallId, consent: true }) }),
  cafe24Launch: (u: string, launch: string) =>
    call<{ url: string }>(u, '/cafe24-connect', { method: 'POST', body: JSON.stringify({ launch }) }),
  cafe24Products: (u: string, q = '', offset = 0) =>
    call<{ products: Cafe24ProductSummary[]; mallId?: string; connected?: boolean }>(u, `/cafe24-products?q=${encodeURIComponent(q)}&offset=${offset}`),
  importCafe24Product: (u: string, productNo: string) =>
    call<{ ok: true; id: number }>(u, '/products', { method: 'POST', body: JSON.stringify({ source: 'cafe24', productNo }) }),
  createSample: (u: string, body: { name: string; images: string[]; material?: string; fit?: string; colors?: string; sizes?: string }) =>
    call<{ ok: true; id: number }>(u, '/products', { method: 'POST', body: JSON.stringify({ source: 'sample', ...body }) }),
  uploadImage: async (u: string, file: File) => {
    const url = await apiService.uploadImage(`biz/${u.replace(/^biz\//, '')}`, file, file.name);
    if (!url) throw new Error('사진을 올리지 못했어요. 5MB 이하 JPG · PNG 로 다시 시도해 주세요.');
    return url;
  },
  cs: (u: string, status: 'open' | 'done' = 'open') =>
    call<{ inquiries: OpsInquiry[]; cafe24: { connected: boolean; csOn: boolean; replyOn?: boolean; mallId: string } }>(u, `/cs?status=${status}`),
  csSend: (u: string, id: number, answer: string) =>
    call<{ ok: true }>(u, '/cs', { method: 'POST', body: JSON.stringify({ action: 'send', id, answer }) }),
  csAction: (u: string, action: 'done' | 'reopen' | 'redraft' | 'refresh', id?: number) =>
    call<{ ok: true; jobIds?: number[] }>(u, '/cs', { method: 'POST', body: JSON.stringify({ action, id }) }),
  sales: (u: string, days: number) => call<OpsSales>(u, `/sales?days=${days}`),
  memory: (u: string) => call<{ memory: OpsBrandMemory | null }>(u, '/memory'),
  saveMemory: (u: string, m: OpsBrandMemory) =>
    call<{ ok: true }>(u, '/memory', { method: 'PUT', body: JSON.stringify(m) }),
  startJob: (u: string, body: { kind: 'product'; urls: string[] } | { kind: 'cs'; channel: OpsCsChannel; text: string } | { kind: 'studio_images'; productId?: number; items?: OpsOutfitItem[]; looks?: number; styling?: string }
    | { kind: 'studio_model'; spec: Record<string, string> }) =>
    call<{ ok: true; jobIds: number[] }>(u, '/jobs', { method: 'POST', body: JSON.stringify(body) }),
  job: (u: string, id: number) => call<{ job: OpsJob }>(u, `/jobs?id=${id}`),
  activeJobs: (u: string) => call<{ jobs: OpsJob[] }>(u, '/jobs'),
  tasks: (u: string, status: 'pending' | 'done' = 'pending') => call<{ tasks: OpsTask[] }>(u, `/tasks?status=${status}`),
  decide: (u: string, id: number, decision: 'approve' | 'reject', images?: string[]) =>
    call<{ ok: true; nextJobId: number | null }>(u, '/tasks', { method: 'POST', body: JSON.stringify({ id, decision, images }) }),
  products: (u: string) => call<{ products: OpsProduct[] }>(u, '/products'),
  briefing: (u: string) => call<{ briefing: OpsJob | null }>(u, '/briefing'),
  startBriefing: (u: string) => call<{ ok: true; jobId: number }>(u, '/briefing', { method: 'POST' }),
};

export const JOB_LABEL: Record<OpsJobKind, string> = {
  product: '상품 분석',
  cs: 'CS 답변 초안 쓰기',
  briefing: '아침 브리핑',
  cafe24_collect: '카페24 매출 가져오기',
  cafe24_cs: '카페24 문의 가져오기',
  studio_model: '모델 만들기',
  studio_images: '착장 사진 만들기',
  studio_video: '릴스 생성',
};

export const won = (n: number) => `₩${Math.round(n).toLocaleString('ko-KR')}`;

export const CHANNEL_LABEL: Record<OpsChannelKey, string> = {
  musinsa: '무신사',
  ably: '에이블리',
  zigzag: '지그재그',
  cafe24: '카페24 자사몰',
};

export const SALES_LABEL: Record<string, string> = { ...CHANNEL_LABEL, etc: '기타 마켓' };

export const METHOD_LABEL: Record<OpsChannelState['method'], string> = {
  api_key: '판매자 API 키',
  oauth: '카페24 앱 연결',
};

export function agoLabel(iso: string | null): string {
  if (!iso) return '아직 수집 전';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '아직 수집 전';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.round(h / 24)}일 전`;
}
