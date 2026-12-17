import React from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Card, Loading, Notice, Pill, Screen, SectionTitle, Stat, styles } from '@/components/ui';
import { won } from '@/services/api';
import { cachedBriefing, loadBriefing, useLoad } from '@/services/briefing';
import { colors, spacing } from '@/theme';

type Props = {
  openWeb: (path: string) => void;
  openTab: (tab: 'products' | 'dm' | 'agent' | 'payout') => void;
};

function greeting(): string {
  const h = new Date().getHours();
  if (h < 11) return '좋은 아침이에요';
  if (h < 18) return '좋은 오후예요';
  return '오늘도 수고했어요';
}

export default function HomeScreen({ openWeb, openTab }: Props) {
  const { data, error, loading, refreshing, refresh } = useLoad(loadBriefing, cachedBriefing);

  return (
    <Screen title={greeting()} subtitle={data ? `${data.username}님의 오늘 브리핑이에요.` : '오늘 브리핑을 불러오고 있어요.'} refreshing={refreshing} onRefresh={refresh}>
      {loading && !data ? <Loading /> : null}

      {error ? (
        error.code === 'CREATOR_APPROVAL_REQUIRED' ? (
          <Notice
            title="크리에이터 승인을 기다리고 있어요"
            body="승인되면 판매 상품, AI 매니저, 정산을 앱에서 바로 쓸 수 있어요. 지원서는 전체 메뉴에서 확인할 수 있어요."
            action="지원서 확인하기"
            onAction={() => openWeb('/admin')}
          />
        ) : (
          <Notice title="브리핑을 불러오지 못했어요" body={error.message} action="다시 시도" onAction={refresh} />
        )
      ) : null}

      {data ? (
        <>
          <Card>
            <Text style={[styles.muted, { marginBottom: spacing.md }]}>최근 24시간</Text>
            <View style={styles.row}>
              <Stat label="판매" value={`${data.today.orders}건`} />
              <Stat label="수수료" value={won(data.today.commission)} accent />
              <Stat label="판매 중" value={`${data.liveCount}개`} />
            </View>
          </Card>

          <Pressable onPress={() => openTab('agent')} style={({ pressed }) => [pressed && styles.pressed]}>
            <Card style={{ backgroundColor: colors.accentSoft, borderColor: 'rgba(59,130,246,0.35)' }}>
              <Text style={styles.noticeTitle}>픽스 매니저에게 물어보기</Text>
              <Text style={[styles.muted, { marginTop: 4 }]}>"이번 주에 뭐 팔면 좋을까?", "정산 언제 들어와?"</Text>
            </Card>
          </Pressable>

          <SectionTitle>{`할 일 ${data.todos.length}건`}</SectionTitle>
          {data.todos.length === 0 ? (
            <Card>
              <Text style={styles.muted}>지금 챙길 일이 없어요. 새 상품을 둘러볼까요?</Text>
            </Card>
          ) : (
            data.todos.map((t) => (
              <Card key={`${t.kind}-${t.requestId}`} onPress={() => openWeb('/admin?tab=affiliate')}>
                <View style={[styles.row, { justifyContent: 'space-between' }]}>
                  <Text style={[styles.noticeTitle, { flex: 1 }]} numberOfLines={1}>{t.title}</Text>
                  {t.urgent ? <Pill label="급해요" tone="danger" /> : null}
                </View>
                <Text style={[styles.muted, { marginTop: 4 }]}>{t.detail}</Text>
              </Card>
            ))
          )}

          {data.payout ? (
            <>
              <SectionTitle action="정산 보기" onAction={() => openTab('payout')}>정산</SectionTitle>
              <Card onPress={() => openTab('payout')}>
                <View style={styles.row}>
                  <Stat label="지금 신청 가능" value={won(data.payout.available)} accent />
                  <Stat label="확정 전" value={won(data.payout.pending)} />
                </View>
              </Card>
            </>
          ) : null}

          <SectionTitle action="상품 둘러보기" onAction={() => openTab('products')}>{`판매 중인 상품 ${data.selling.length}개`}</SectionTitle>
          {data.selling.length === 0 ? (
            <Card onPress={() => openTab('products')}>
              <Text style={styles.muted}>아직 판매 중인 상품이 없어요. 상품 탭에서 마음에 드는 상품을 신청해 보세요.</Text>
            </Card>
          ) : (
            data.selling.slice(0, 5).map((s) => (
              <Card key={s.requestId} onPress={() => openWeb('/admin?tab=affiliate')}>
                <View style={styles.row}>
                  {s.image ? <Image source={{ uri: s.image }} style={{ width: 52, height: 52, borderRadius: 10, backgroundColor: colors.surfaceElevated }} /> : null}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.muted} numberOfLines={1}>{s.brandName}</Text>
                    <Text style={styles.body} numberOfLines={1}>{s.productName}</Text>
                    <Text style={[styles.muted, { fontSize: 12 }]}>{`클릭 ${s.clicks} · 판매 ${s.orders}건 · 수수료 ${won(s.commission)}`}</Text>
                  </View>
                  <Pill label={s.live ? '판매중' : '중지'} tone={s.live ? 'success' : 'default'} />
                </View>
              </Card>
            ))
          )}
        </>
      ) : null}
    </Screen>
  );
}
