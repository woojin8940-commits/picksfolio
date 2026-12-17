import { config } from '@/constants/config';
import { getSession, refreshSession } from '@/services/session';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function send(path: string, init: RequestInit, token: string): Promise<Response> {
  return fetch(`${config.webUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let res = await send(path, init, getSession().accessToken);
  if (res.status === 401) {
    const fresh = await refreshSession();
    res = await send(path, init, fresh.accessToken);
  }
  const body = (await res.json().catch(() => null)) as any;
  if (!res.ok) {
    throw new ApiError(String(body?.error || '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'), res.status, String(body?.code || ''));
  }
  return body as T;
}

/*
 * 화면을 빨리 띄우기 위한 메모리 캐시.
 * - GET 응답을 계정별로 기억해 두고, 화면을 다시 열면 기억한 내용을 바로 보여 준 뒤 뒤에서 새로 받는다.
 * - 같은 GET 을 동시에 여러 번 부르면 한 번만 보낸다(미리 불러오기와 화면이 겹쳐도 요청은 하나).
 * - 저장(POST 등)이 성공하면 같은 주소의 기억은 지운다.
 * 기기 저장소에는 남기지 않는다(앱을 닫으면 사라진다).
 */
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();
const keyOf = (path: string) => `${getSession().username}|${path}`;
const baseOf = (path: string) => path.split('?')[0];

/** 기억해 둔 GET 응답(없으면 undefined). 화면 첫 그림에 쓴다. */
export function peek<T = any>(path: string): T | undefined {
  return cache.get(keyOf(path)) as T | undefined;
}

export function clearApiCache(): void {
  cache.clear();
  inflight.clear();
}

/**
 * 로그인 토큰을 붙여 픽스폴리오 API 를 부른다. 401 이면 웹에서 새 토큰을 받아 한 번 더 부른다.
 */
export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  if (method !== 'GET') {
    const out = await request<T>(path, init);
    const prefix = `${getSession().username}|${baseOf(path)}`;
    for (const k of [...cache.keys()]) if (k === prefix || k.startsWith(`${prefix}?`)) cache.delete(k);
    return out;
  }
  const key = keyOf(path);
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const p = request<T>(path, init)
    .then((data) => {
      cache.set(key, data);
      return data;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, p);
  return p;
}

/** 결과는 버리고 미리 받아 두기만 한다(실패해도 조용히 넘어간다). */
export function prefetch(path: string): Promise<unknown> {
  return api(path).catch(() => null);
}

export const won = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;

export const shopLink = (code: string) => `${config.webUrl}/shop/${code}`;
