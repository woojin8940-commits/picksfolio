import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { reportCrash } from '@/services/crashReport';
import { colors, radius, spacing } from '@/theme';

type Props = {
  /** 어느 화면인지(오류 기록에 남는다). */
  where: string;
  children: React.ReactNode;
  /** 이 화면 대신 웹 화면으로 보내는 버튼. 없으면 "다시 시도"만 보인다. */
  onOpenWeb?: () => void;
};

type State = { error: Error | null; attempt: number };

/**
 * 화면 하나가 깨져도 앱 전체가 꺼지지 않게 잡는다. 오류 문구를 화면에 보여 주고
 * (캡처해서 알려줄 수 있게) 서버에도 남긴다.
 */
export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    reportCrash(this.props.where, error, { componentStack: info?.componentStack || '' });
  }

  private retry = () => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));

  render() {
    const { error, attempt } = this.state;
    if (!error) return <React.Fragment key={attempt}>{this.props.children}</React.Fragment>;
    return (
      <View style={styles.wrap}>
        <Text style={styles.title}>화면을 불러오다 문제가 생겼어요</Text>
        <Text style={styles.body}>잠시 후 다시 시도해 주세요. 계속되면 이 화면을 캡처해서 알려 주세요.</Text>
        <Text style={styles.code} numberOfLines={4}>
          {`${this.props.where}: ${String(error?.message || error)}`}
        </Text>
        <View style={styles.row}>
          <Pressable onPress={this.retry} style={[styles.btn, styles.primary]} accessibilityRole="button">
            <Text style={[styles.btnText, { color: colors.onAccent }]}>다시 시도</Text>
          </Pressable>
          {this.props.onOpenWeb ? (
            <Pressable onPress={this.props.onOpenWeb} style={styles.btn} accessibilityRole="button">
              <Text style={styles.btnText}>웹 화면으로 보기</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: spacing.xl, backgroundColor: colors.background, gap: spacing.md },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  body: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  code: { color: colors.textFaint, fontSize: 12, fontFamily: undefined },
  row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  btn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  primary: { backgroundColor: colors.accent, borderColor: colors.accent },
  btnText: { color: colors.text, fontWeight: '700', fontSize: 14 },
});
