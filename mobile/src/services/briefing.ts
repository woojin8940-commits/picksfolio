import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/services/api';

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
export function useLoad<T>(loader: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const run = useCallback(async (asRefresh: boolean) => {
    if (asRefresh) setRefreshing(true);
    else setLoading(true);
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

export const loadBriefing = () => api<Briefing>('/api/creator-agent?scope=briefing');
