import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ErrorBoundary from '@/components/ErrorBoundary';
import { installGlobalCrashReporter } from '@/services/crashReport';
import { colors } from '@/theme';

// 앱이 뜨자마자 오류 기록기를 단다. 렌더 밖에서 난 오류도 서버에 남는다.
installGlobalCrashReporter();

/**
 * Root layout. The entry screen keeps the web app (WebShell) mounted for login,
 * payments and every existing feature, and — for signed-in creators — shows the
 * native 홈 · 상품 · 매니저 · 정산 tabs on top of it (see app/index.tsx).
 */
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary where="root">
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" />
      </Stack>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
