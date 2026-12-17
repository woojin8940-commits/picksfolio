import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ErrorBoundary from '@/components/ErrorBoundary';
import WebShell, { type WebShellHandle } from '@/components/WebShell';
import AgentScreen from '@/screens/AgentScreen';
import DmScreen from '@/screens/DmScreen';
import HomeScreen from '@/screens/HomeScreen';
import PayoutScreen from '@/screens/PayoutScreen';
import ProductsScreen from '@/screens/ProductsScreen';
import { clearApiCache } from '@/services/api';
import { prefetchCreatorTabs } from '@/services/prefetch';
import { getSession, isSessionKnown, subscribeSession, type Session } from '@/services/session';
import { colors } from '@/theme';

/**
 * 앱 첫 화면.
 *
 * 로그인 · 결제 · 계정 연동 같은 기존 기능은 웹(WebShell)이 그대로 맡는다. 크리에이터로 로그인하면
 * 자주 쓰는 화면(홈 · 상품 · 자동 DM · AI 매니저 · 정산)을 네이티브로 보여 주고, 나머지는 "전체" 탭의 웹 화면에서 쓴다.
 * 브랜드 계정이나 로그인 전에는 지금처럼 웹 화면만 보인다.
 *
 * WebShell 은 항상 마운트해 둔다. 로그인 세션과 토큰 갱신이 웹에 있어서, 숨겨 둔 채로도 살아 있어야 한다.
 */
type Tab = 'home' | 'products' | 'dm' | 'agent' | 'payout' | 'web';

const TABS: { key: Tab; label: string; icon: keyof typeof Ionicons.glyphMap; active: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'home', label: '홈', icon: 'home-outline', active: 'home' },
  { key: 'products', label: '상품', icon: 'pricetags-outline', active: 'pricetags' },
  { key: 'dm', label: '자동DM', icon: 'paper-plane-outline', active: 'paper-plane' },
  { key: 'agent', label: '매니저', icon: 'chatbubble-ellipses-outline', active: 'chatbubble-ellipses' },
  { key: 'payout', label: '정산', icon: 'wallet-outline', active: 'wallet' },
  { key: 'web', label: '전체', icon: 'grid-outline', active: 'grid' },
];

export default function App() {
  const webRef = useRef<WebShellHandle>(null);
  const insets = useSafeAreaInsets();
  const [session, setSessionState] = useState<Session>(getSession());
  const [known, setKnown] = useState(isSessionKnown());
  const [tab, setTab] = useState<Tab>('home');
  // 계정이 바뀌면 네이티브 화면을 새로 그린다(이전 계정 데이터가 남지 않게).
  const [mountKey, setMountKey] = useState(0);

  const lastUser = useRef(session.username);
  useEffect(
    () =>
      subscribeSession((s, k) => {
        if (lastUser.current !== s.username) {
          lastUser.current = s.username;
          clearApiCache();
          setMountKey((n) => n + 1);
          setTab('home');
        }
        setSessionState(s);
        setKnown(k);
      }),
    [],
  );

  // 2026-12-18: 앱은 웹 화면으로만 보여 준다(네이티브 탭 끔). 다시 켜려면 NATIVE_TABS 를 true 로.
  const NATIVE_TABS = false;
  const native = NATIVE_TABS && known && session.userType === 'influencer' && !!session.username && !!session.accessToken;

  // 로그인하자마자 탭 내용을 미리 받아 둔다. 탭을 눌렀을 때 기다리지 않게.
  useEffect(() => {
    if (native) prefetchCreatorTabs(session.username);
  }, [native, session.username]);

  const openWeb = useCallback((path: string) => {
    webRef.current?.navigateTo(path);
    setTab('web');
  }, []);

  const showWeb = !native || tab === 'web';

  return (
    <View style={styles.root}>
      <WebShell ref={webRef} visible={showWeb} bottomSpace={native ? 56 + Math.max(insets.bottom, 8) : 0} />

      {native ? (
        <>
          <View key={mountKey} style={[styles.screens, showWeb && styles.hidden]} pointerEvents={showWeb ? 'none' : 'auto'}>
            <View style={[styles.fill, tab !== 'home' && styles.gone]}>
              <ErrorBoundary where="home" onOpenWeb={() => setTab('web')}>
                <HomeScreen openWeb={openWeb} openTab={setTab} />
              </ErrorBoundary>
            </View>
            {/* 상품 · 자동 DM · 매니저 · 정산은 처음 열 때 불러오고, 다시 열면 보던 화면을 그대로 둔다. */}
            <Lazy active={tab === 'products'}>
              <ErrorBoundary where="products" onOpenWeb={() => setTab('web')}>
                <ProductsScreen openWeb={openWeb} />
              </ErrorBoundary>
            </Lazy>
            <Lazy active={tab === 'dm'}>
              <ErrorBoundary where="dm" onOpenWeb={() => setTab('web')}>
                <DmScreen openWeb={openWeb} />
              </ErrorBoundary>
            </Lazy>
            <Lazy active={tab === 'agent'}>
              <ErrorBoundary where="agent" onOpenWeb={() => setTab('web')}>
                <AgentScreen />
              </ErrorBoundary>
            </Lazy>
            <Lazy active={tab === 'payout'}>
              <ErrorBoundary where="payout" onOpenWeb={() => setTab('web')}>
                <PayoutScreen openWeb={openWeb} />
              </ErrorBoundary>
            </Lazy>
          </View>

          <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            {TABS.map((t) => {
              const on = tab === t.key;
              return (
                <Pressable key={t.key} onPress={() => setTab(t.key)} style={styles.tabItem} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <Ionicons name={on ? t.active : t.icon} size={22} color={on ? colors.accent : colors.textFaint} />
                  <Text style={[styles.tabLabel, { color: on ? colors.accent : colors.textFaint }]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

function Lazy({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [opened, setOpened] = useState(active);
  useEffect(() => {
    if (active) setOpened(true);
  }, [active]);
  if (!opened) return null;
  return <View style={[styles.fill, !active && styles.gone]}>{children}</View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  screens: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background },
  fill: { ...StyleSheet.absoluteFillObject },
  gone: { display: 'none' },
  hidden: { opacity: 0, zIndex: -1 },
  tabBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel: { fontSize: 11, fontWeight: '600' },
});
