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

/**
 * 로그인 토큰을 붙여 픽스폴리오 API 를 부른다. 401 이면 웹에서 새 토큰을 받아 한 번 더 부른다.
 */
export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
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

export const won = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;

export const shopLink = (code: string) => `${config.webUrl}/shop/${code}`;
