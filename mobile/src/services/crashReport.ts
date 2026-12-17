import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { config } from '@/constants/config';
import { getSession } from '@/services/session';

/**
 * 앱 화면 오류를 서버(/api/app-crash)에 남긴다. 오류 문구와 위치만 보낸다 — 토큰 · 개인정보는
 * 보내지 않는다(서버도 한 번 더 지운다). 보내기에 실패해도 앱 동작에는 영향이 없다.
 */
export function reportCrash(where: string, error: unknown, extra: { componentStack?: string; fatal?: boolean } = {}) {
  try {
    const e = error as Error;
    const body = {
      where,
      message: String(e?.message || error || '').slice(0, 600),
      stack: String(e?.stack || '').slice(0, 2500),
      componentStack: String(extra.componentStack || '').slice(0, 800),
      fatal: Boolean(extra.fatal),
      platform: Platform.OS,
      appVersion: String(Constants.expoConfig?.version || ''),
      build: String(Constants.expoConfig?.ios?.buildNumber || Constants.expoConfig?.android?.versionCode || ''),
      signedIn: Boolean(getSession().username),
    };
    void fetch(`${config.webUrl}/api/app-crash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {});
  } catch {
    // 보고 자체가 실패해도 조용히 넘어간다.
  }
}

let installed = false;

/**
 * 렌더 밖(이벤트 · 타이머)에서 난 오류도 서버에 남긴다. 원래 처리기는 그대로 부른다.
 * 앱이 시작하자마자 한 번만 설치한다.
 */
export function installGlobalCrashReporter() {
  if (installed) return;
  installed = true;
  try {
    const g = globalThis as any;
    const EU = g.ErrorUtils;
    if (!EU?.getGlobalHandler || !EU?.setGlobalHandler) return;
    const prev = EU.getGlobalHandler();
    EU.setGlobalHandler((error: unknown, isFatal?: boolean) => {
      reportCrash('global', error, { fatal: isFatal });
      prev?.(error, isFatal);
    });
  } catch {
    // 설치 못 해도 앱은 그대로 돈다.
  }
}
