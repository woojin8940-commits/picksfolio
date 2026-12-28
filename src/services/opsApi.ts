import { authHeaders, fetchWithTimeout } from './apiService';

/** 쇼핑몰 운영실 API(netlify/functions/api-business-ops.mts). */

export type OpsChannelKey = 'musinsa' | 'ably' | 'zigzag' | 'cafe24';

export interface OpsChannelState {
  channel: OpsChannelKey;
  label: string;
  method: 'login' | 'api_key' | 'oauth';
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

export type OpsJobKind = 'product' | 'cs' | 'briefing' | 'studio_images' | 'studio_video';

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
  kind: 'product' | 'cs' | 'studio_images' | 'studio_video';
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

export const opsApi = {
  channels: (u: string) => call<{ channels: OpsChannelState[] }>(u, '/channels'),
  connect: (u: string, body: { channel: OpsChannelKey; login?: string; password?: string; apiKey?: string; consent: boolean }) =>
    call<{ ok: true }>(u, '/channels', { method: 'POST', body: JSON.stringify(body) }),
  disconnect: (u: string, channel: OpsChannelKey) =>
    call<{ ok: true }>(u, `/channels?channel=${channel}`, { method: 'DELETE' }),
  cafe24Connect: (u: string, mallId: string) =>
    call<{ url: string }>(u, '/cafe24-connect', { method: 'POST', body: JSON.stringify({ mallId, consent: true }) }),
  sales: (u: string, days: number) => call<OpsSales>(u, `/sales?days=${days}`),
  memory: (u: string) => call<{ memory: OpsBrandMemory | null }>(u, '/memory'),
  saveMemory: (u: string, m: OpsBrandMemory) =>
    call<{ ok: true }>(u, '/memory', { method: 'PUT', body: JSON.stringify(m) }),
  startJob: (u: string, body: { kind: 'product'; urls: string[] } | { kind: 'cs'; text: string } | { kind: 'studio_images'; productId: number; looks?: number; styling?: string }) =>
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
  cs: 'CS 답변 초안',
  briefing: '아침 브리핑',
  studio_images: '모델컷 생성',
  studio_video: '릴스 생성',
};

export const won = (n: number) => `₩${Math.round(n).toLocaleString('ko-KR')}`;

export const CHANNEL_LABEL: Record<OpsChannelKey, string> = {
  musinsa: '무신사',
  ably: '에이블리',
  zigzag: '지그재그',
  cafe24: '카페24 자사몰',
};

export const METHOD_LABEL: Record<OpsChannelState['method'], string> = {
  login: '로그인 연결',
  api_key: '공식 API',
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
