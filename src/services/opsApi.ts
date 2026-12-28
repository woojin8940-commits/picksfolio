import { authHeaders, fetchWithTimeout } from './apiService';

/** 쇼핑몰 운영실 API(netlify/functions/api-business-ops.mts). */

export type OpsChannelKey = 'musinsa' | 'ably' | 'zigzag' | 'cafe24' | 'smartstore';

export interface OpsChannelState {
  channel: OpsChannelKey;
  label: string;
  method: 'login' | 'api_key' | 'private_app';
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

export const opsApi = {
  channels: (u: string) => call<{ channels: OpsChannelState[] }>(u, '/channels'),
  connect: (u: string, body: { channel: OpsChannelKey; login?: string; password?: string; apiKey?: string; consent: boolean }) =>
    call<{ ok: true }>(u, '/channels', { method: 'POST', body: JSON.stringify(body) }),
  disconnect: (u: string, channel: OpsChannelKey) =>
    call<{ ok: true }>(u, `/channels?channel=${channel}`, { method: 'DELETE' }),
  sales: (u: string, days: number) => call<OpsSales>(u, `/sales?days=${days}`),
  memory: (u: string) => call<{ memory: OpsBrandMemory | null }>(u, '/memory'),
  saveMemory: (u: string, m: OpsBrandMemory) =>
    call<{ ok: true }>(u, '/memory', { method: 'PUT', body: JSON.stringify(m) }),
};

export const won = (n: number) => `₩${Math.round(n).toLocaleString('ko-KR')}`;

export const CHANNEL_LABEL: Record<OpsChannelKey, string> = {
  musinsa: '무신사',
  ably: '에이블리',
  zigzag: '지그재그',
  cafe24: '카페24 자사몰',
  smartstore: '스마트스토어',
};

export const METHOD_LABEL: Record<OpsChannelState['method'], string> = {
  login: '로그인 연결',
  api_key: '공식 API',
  private_app: '비공개 앱',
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
