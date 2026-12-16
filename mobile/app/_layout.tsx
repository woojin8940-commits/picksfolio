import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors } from '@/theme';

/**
 * Root layout. The entry screen keeps the web app (WebShell) mounted for login,
 * payments and every existing feature, and — for signed-in creators — shows the
 * native 홈 · 상품 · 매니저 · 정산 tabs on top of it (see app/index.tsx).
 */
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" />
      </Stack>
    </SafeAreaProvider>
  );
}
