import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Card, Loading, Notice, Pill, Screen, styles } from '@/components/ui';
import { api, ApiError, won } from '@/services/api';
import { colors, radius, spacing } from '@/theme';

type Product = {
  id: string;
  brandName?: string;
  name: string;
  category: string;
  subcategory: string;
  imageUrls: string[];
  retailPrice: number;
  salePrice: number;
  commissionRate: number;
};

type StatusRow = { productId: string; status: string; managerStatus: string; shippingStatus: string };

const CATEGORIES = ['전체', '패션', '뷰티', '스킨케어', '라이프스타일'];

function statusLabel(s?: StatusRow): { label: string; tone: 'accent' | 'success' | 'default' | 'danger' } | null {
  if (!s) return null;
  if (s.status === 'pending') return { label: '신청함', tone: 'accent' };
  if (s.status === 'approved') return { label: s.managerStatus === 'done' ? '판매 중' : '선정됨', tone: 'success' };
  if (s.status === 'rejected') return { label: '미선정', tone: 'default' };
  return null;
}

export default function ProductsScreen({ openWeb }: { openWeb: (path: string) => void }) {
  const [category, setCategory] = useState('전체');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [statuses, setStatuses] = useState<Record<string, StatusRow>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);

  const load = useCallback(async (asRefresh = false) => {
    if (asRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const params = new URLSearchParams({ scope: 'creator' });
      if (category !== '전체') params.set('category', category);
      if (query) params.set('q', query);
      const res = await api<{ products: Product[]; total?: number }>(`/api/affiliate-store?${params.toString()}`);
      const list = res.products || [];
      setProducts(list);
      setTotal(res.total ?? list.length);
      setError(null);
      if (list.length) {
        const st = await api<{ requests: StatusRow[] }>(
          `/api/affiliate-store?scope=my-request-status&ids=${encodeURIComponent(list.map((p) => p.id).join(','))}`,
        ).catch(() => ({ requests: [] as StatusRow[] }));
        setStatuses(Object.fromEntries((st.requests || []).map((r) => [r.productId, r])));
      } else {
        setStatuses({});
      }
    } catch (e) {
      const err = e as ApiError;
      setError({ message: err?.message || '불러오지 못했어요.', code: err?.code || '' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [category, query]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen title="판매할 상품" subtitle={`신청할 수 있는 상품 ${total}개`} refreshing={refreshing} onRefresh={() => load(true)}>
      <TextInput
        value={q}
        onChangeText={setQ}
        onSubmitEditing={() => setQuery(q.trim())}
        returnKeyType="search"
        placeholder="상품명 · 브랜드 검색"
        placeholderTextColor={colors.textFaint}
        style={{
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: radius.md,
          color: colors.text,
          paddingHorizontal: spacing.lg,
          paddingVertical: 12,
          fontSize: 15,
        }}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
        {CATEGORIES.map((c) => (
          <Pressable
            key={c}
            onPress={() => setCategory(c)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: radius.pill,
              backgroundColor: c === category ? colors.accent : colors.surface,
              borderWidth: 1,
              borderColor: c === category ? colors.accent : colors.border,
            }}
          >
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>{c}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {loading && !products.length ? <Loading /> : null}
      {error ? (
        error.code === 'CREATOR_APPROVAL_REQUIRED' ? (
          <Notice title="크리에이터 승인 후 상품을 볼 수 있어요" body="지원서는 전체 메뉴에서 확인할 수 있어요." action="전체 메뉴 열기" onAction={() => openWeb('/admin')} />
        ) : (
          <Notice title="상품을 불러오지 못했어요" body={error.message} action="다시 시도" onAction={() => load()} />
        )
      ) : null}
      {!loading && !error && products.length === 0 ? (
        <Card>
          <Text style={styles.muted}>조건에 맞는 상품이 아직 없어요.</Text>
        </Card>
      ) : null}

      {products.map((p) => {
        const st = statusLabel(statuses[p.id]);
        const commission = Math.round((p.salePrice * p.commissionRate) / 100);
        return (
          <Card key={p.id} onPress={() => openWeb('/admin?tab=store')}>
            <View style={styles.row}>
              {p.imageUrls?.[0] ? (
                <Image source={{ uri: p.imageUrls[0] }} style={{ width: 76, height: 76, borderRadius: 12, backgroundColor: colors.surfaceElevated }} />
              ) : (
                <View style={{ width: 76, height: 76, borderRadius: 12, backgroundColor: colors.surfaceElevated }} />
              )}
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.muted} numberOfLines={1}>{`${p.brandName || ''} · ${p.category}${p.subcategory ? ` ${p.subcategory}` : ''}`}</Text>
                <Text style={styles.body} numberOfLines={2}>{p.name}</Text>
                <Text style={[styles.body, { fontWeight: '700' }]}>{won(p.salePrice)}</Text>
                <Text style={{ color: colors.accentSecondary, fontSize: 12, fontWeight: '700' }}>
                  {`수수료 ${p.commissionRate}% · 1개 팔면 약 ${won(commission)}`}
                </Text>
              </View>
            </View>
            {st ? (
              <View style={{ marginTop: spacing.sm }}>
                <Pill label={st.label} tone={st.tone} />
              </View>
            ) : null}
          </Card>
        );
      })}
      {products.length ? (
        <Text style={[styles.muted, { textAlign: 'center', fontSize: 12 }]}>상품을 누르면 상세 정보와 판매 신청 화면이 열려요.</Text>
      ) : null}
    </Screen>
  );
}
