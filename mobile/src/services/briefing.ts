import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, peek } from '@/services/api';

export type Todo = { kind: string; title: string; detail: string; dueAt: string | null; requestId: string; urgent: boolean };

export type SellingItem = {
  requestId: string;
  productName: string;
  brandName: string;
  image: string;
  salePrice: number;
  commissionRate: number;
  live: boolean;
  linkCode: string;
  clicks: number;
  orders: number;
  commission: number;
};

export type Briefing = {
  username: string;
  todos: Todo[];
  today: { orders: number; commission: number };
  totals: { clicks: number; orders: number; sales: number; commission: number; pending: number; confirmed: number; cancelled: number };
  liveCount: number;
  topProduct: { name: string; brandName: string; orders: number; commission: number } | null;
  payout: {
    available: number;
    pending: number;
    requested: number;
    paid: number;
    minAmount: number;
    nextScheduledDate: string | null;
    hasAccount: boolean;
  } | null;
  selling: SellingItem[];
};

/** 화면에서 쓰는 공통 불러오기 상태. code 가 CREATOR_APPROVAL_REQUIRED 면 승인 전 계정이다. */
export function useLoad<T>(loader: () => Promise<T>, cached?: () => T | undefined) {
  // 미리 받아 둔 내용이 있으면 로딩 없이 바로 보여 주고, 뒤에서 조용히 새로 받는다.
  const [data, setData] = useState<T | null>(() => {
    try {
      return cached?.() ?? null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<{ message: string; code: string } | null>(null);
  const [loading, setLoading] = useState(data === null);
  const [refreshing, setRefreshing] = useState(false);
  const hasData = useRef(data !== null);
  hasData.current = data !== null;

  const run = useCallback(async (asRefresh: boolean) => {
    if (asRefresh) setRefreshing(true);
    else if (!hasData.current) setLoading(true);
    try {
      setData(await loader());
      setError(null);
    } catch (e) {
      const err = e as ApiError;
      setError({ message: err?.message || '불러오지 못했어요.', code: err?.code || '' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void run(false);
  }, [run]);

  return { data, error, loading, refreshing, refresh: () => run(true), reload: () => run(false) };
}

/** 서버 응답에 빠진 칸이 있어도 화면이 깨지지 않게 기본값을 채운다. */
function normalizeBriefing(raw: any): Briefing {
  const b = raw && typeof raw === 'object' ? raw : {};
  const n = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    username: String(b.username || ''),
    todos: Array.isArray(b.todos) ? b.todos : [],
    today: { orders: n(b.today?.orders), commission: n(b.today?.commission) },
    totals: {
      clicks: n(b.totals?.clicks), orders: n(b.totals?.orders), sales: n(b.totals?.sales),
      commission: n(b.totals?.commission), pending: n(b.totals?.pending), confirmed: n(b.totals?.confirmed),
      cancelled: n(b.totals?.cancelled),
    },
    liveCount: n(b.liveCount),
    topProduct: b.topProduct && typeof b.topProduct === 'object' ? b.topProduct : null,
    payout: b.payout && typeof b.payout === 'object' ? b.payout : null,
    selling: Array.isArray(b.selling) ? b.selling : [],
  };
}

export const BRIEFING_PATH = '/api/creator-agent?scope=briefing';
export const loadBriefing = async () => normalizeBriefing(await api<Briefing>(BRIEFING_PATH));
export const cachedBriefing = () => {
  const raw = peek<Briefing>(BRIEFING_PATH);
  return raw ? normalizeBriefing(raw) : undefined;
};
