import React from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Loading, Notice, Pill, Screen, SectionTitle, Stat, styles } from '@/components/ui';
import { api, peek, won } from '@/services/api';
import { useLoad } from '@/services/briefing';
import { colors, spacing } from '@/theme';

type PayoutData = {
  summary: { available: number; pending: number; pendingCount: number; requested: number; requestedNet: number; paid: number };
  preview: { gross?: number; incomeTax?: number; localTax?: number; net?: number } | null;
  minAmount: number;
  nextScheduledDate: string | null;
  account: { submittedAt?: string; bankName?: string; accountMasked?: string } | null;
  requests: { id: string; status: string; grossAmount: number; netAmount: number; scheduledDate: string | null; createdAt?: string }[];
};

type Order = {
  id: string;
  productName: string;
  optionName?: string;
  quantity: number;
  commissionAmount: number;
  commissionStatus: string;
  status: string;
  createdAt: string;
};

const REQUEST_LABEL: Record<string, { label: string; tone: 'accent' | 'success' | 'default' | 'danger' }> = {
  requested: { label: '지급 대기', tone: 'accent' },
  paid: { label: '지급 완료', tone: 'success' },
  rejected: { label: '반려', tone: 'danger' },
  cancelled: { label: '취소', tone: 'default' },
};

const COMMISSION_LABEL: Record<string, string> = {
  pending: '확정 전',
  confirmed: '확정',
  cancelled: '취소',
  paid: '지급됨',
};

const day = (iso?: string | null) => (iso ? String(iso).slice(0, 10).replace(/-/g, '.') : '');

export const PAYOUT_PATH = '/api/affiliate-payouts?as=influencer';
export const ORDERS_PATH = '/api/affiliate-store?scope=my-affiliate-orders';

function shapePayout(payout: any, orders: any) {
  // 빠진 칸이 있어도 화면이 깨지지 않게 기본값을 채운다.
  const pd: any = payout && typeof payout === 'object' ? payout : {};
  const summary = { available: 0, pending: 0, requested: 0, paid: 0, ...(pd.summary || {}) };
  const safePayout = { ...pd, summary, requests: Array.isArray(pd.requests) ? pd.requests : [] } as PayoutData;
  return { payout: safePayout, orders: Array.isArray(orders?.orders) ? (orders.orders as Order[]) : [] };
}

async function loadPayout() {
  const [payout, orders] = await Promise.all([
    api<PayoutData>(PAYOUT_PATH),
    api<{ orders: Order[] }>(ORDERS_PATH).catch(() => ({ orders: [] as Order[] })),
  ]);
  return shapePayout(payout, orders);
}

function cachedPayout() {
  const payout = peek<PayoutData>(PAYOUT_PATH);
  return payout ? shapePayout(payout, peek(ORDERS_PATH)) : undefined;
}

export default function PayoutScreen({ openWeb }: { openWeb: (path: string) => void }) {
  const { data, error, loading, refreshing, refresh } = useLoad(loadPayout, cachedPayout);
  const p = data?.payout;
  const canRequest = !!p && p.summary.available >= (p.minAmount || 0) && p.summary.available > 0;

  return (
    <Screen title="정산" subtitle="어필리에이트 판매 수수료를 확인하고 지급을 신청해요." refreshing={refreshing} onRefresh={refresh}>
      {loading && !data ? <Loading /> : null}
      {error ? <Notice title="정산 정보를 불러오지 못했어요" body={error.message} action="다시 시도" onAction={refresh} /> : null}

      {p ? (
        <>
          <Card>
            <Text style={styles.muted}>지금 지급 신청할 수 있는 금액</Text>
            <Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', marginTop: 6 }}>{won(p.summary.available)}</Text>
            {p.preview?.net !== undefined && p.summary.available > 0 ? (
              <Text style={[styles.muted, { marginTop: 4 }]}>{`3.3% 원천징수 후 약 ${won(p.preview.net)} 입금`}</Text>
            ) : null}
            <View style={[styles.row, { marginTop: spacing.lg }]}>
              <Stat label="확정 전 수수료" value={won(p.summary.pending)} />
              <Stat label="지급 대기" value={won(p.summary.requested)} />
              <Stat label="받은 금액" value={won(p.summary.paid)} />
            </View>
            <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
              {!p.account?.submittedAt ? (
                <Button label="정산 계좌 등록하기" onPress={() => openWeb('/admin?tab=affiliate&aff=payouts')} />
              ) : (
                <Button
                  label={canRequest ? '지급 신청하기' : `${won(p.minAmount)}부터 신청할 수 있어요`}
                  onPress={() => openWeb('/admin?tab=affiliate&aff=payouts')}
                  disabled={!canRequest}
                />
              )}
              <Text style={[styles.muted, { fontSize: 12 }]}>
                {`계좌 등록과 지급 신청은 보안을 위해 웹 화면에서 진행돼요.${p.nextScheduledDate ? ` 지금 신청하면 ${day(p.nextScheduledDate)}에 지급돼요.` : ''}`}
              </Text>
            </View>
          </Card>

          <SectionTitle>지급 신청 내역</SectionTitle>
          {p.requests.length === 0 ? (
            <Card>
              <Text style={styles.muted}>아직 지급 신청 내역이 없어요.</Text>
            </Card>
          ) : (
            p.requests.slice(0, 10).map((r) => {
              const st = REQUEST_LABEL[r.status] || { label: r.status, tone: 'default' as const };
              return (
                <Card key={r.id}>
                  <View style={[styles.row, { justifyContent: 'space-between' }]}>
                    <View style={{ gap: 2 }}>
                      <Text style={styles.body}>{`${won(r.netAmount)} 입금 예정`}</Text>
                      <Text style={[styles.muted, { fontSize: 12 }]}>{`신청 금액 ${won(r.grossAmount)}${r.scheduledDate ? ` · ${day(r.scheduledDate)} 지급일` : ''}`}</Text>
                    </View>
                    <Pill label={st.label} tone={st.tone} />
                  </View>
                </Card>
              );
            })
          )}

          <SectionTitle>최근 판매</SectionTitle>
          {data && data.orders.length === 0 ? (
            <Card>
              <Text style={styles.muted}>아직 판매 내역이 없어요. 판매 링크에 자동 DM을 걸면 판매가 늘어나요.</Text>
            </Card>
          ) : (
            data?.orders.slice(0, 20).map((o) => (
              <Card key={o.id}>
                <View style={[styles.row, { justifyContent: 'space-between' }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.body} numberOfLines={1}>{o.productName}</Text>
                    <Text style={[styles.muted, { fontSize: 12 }]}>{`${day(o.createdAt)} · ${o.quantity}개${o.optionName ? ` · ${o.optionName}` : ''}`}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={[styles.body, { fontWeight: '700', color: o.status === 'cancelled' ? colors.textFaint : colors.text }]}>{won(o.commissionAmount)}</Text>
                    <Text style={[styles.muted, { fontSize: 11 }]}>{o.status === 'cancelled' ? '주문 취소' : COMMISSION_LABEL[o.commissionStatus] || ''}</Text>
                  </View>
                </View>
              </Card>
            ))
          )}
        </>
      ) : null}
    </Screen>
  );
}
