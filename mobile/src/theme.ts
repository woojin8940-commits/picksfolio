/**
 * PICKS Folio design tokens — 웹 대시보드(인플루언서 · 브랜드)와 같은 밝은 테마.
 * 연회색 배경(#F7F8FA), 흰 카드, 회색 테두리, 진한 남색 글자, 파란 포인트(#2563EB).
 */
export const colors = {
  background: '#F7F8FA', // 웹 대시보드 배경
  surface: '#FFFFFF', // 카드
  surfaceElevated: '#F1F5F9', // 보조 버튼 · 칩 (slate-100)
  border: '#E5E7EB', // gray-200
  text: '#0F172A', // slate-900
  textMuted: '#64748B', // slate-500
  textFaint: '#94A3B8', // slate-400
  navy: '#0F1B33', // 웹 사이드바 남색
  accent: '#2563EB', // 브랜드 파랑
  accentSecondary: '#2563EB',
  accentSoft: '#EFF6FF', // blue-50
  onAccent: '#FFFFFF', // 파란 바탕 위 글자
  success: '#16A34A',
  danger: '#DC2626',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 14,
  lg: 20,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 28, fontWeight: '700' as const, letterSpacing: -0.5 },
  title: { fontSize: 20, fontWeight: '700' as const, letterSpacing: -0.3 },
  heading: { fontSize: 16, fontWeight: '600' as const },
  body: { fontSize: 14, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '500' as const },
} as const;
