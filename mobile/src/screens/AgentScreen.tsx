import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError } from '@/services/api';
import { colors, radius, spacing, typography } from '@/theme';

type Message = { id: string; role: 'user' | 'assistant'; content: string };

const SUGGESTIONS = [
  '오늘 내가 할 일 정리해 줘',
  '이번 주에 뭐 팔면 좋을까?',
  '정산 언제 얼마 들어와?',
  '판매 늘리는 릴스 팁 알려 줘',
];

const WELCOME: Message = {
  id: 'welcome',
  role: 'assistant',
  content: '안녕하세요, 픽스 매니저예요. 판매 상품, 할 일, 정산을 같이 챙겨 드릴게요. 궁금한 걸 편하게 물어보세요.',
};

export default function AgentScreen() {
  const [messages, setMessages] = useState<Message[]>([WELCOME]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<Message>>(null);

  const send = useCallback(async (raw: string) => {
    const content = raw.trim();
    if (!content || sending) return;
    const mine: Message = { id: `u${Date.now()}`, role: 'user', content };
    const history = [...messages.filter((m) => m.id !== 'welcome'), mine];
    setMessages((prev) => [...prev, mine]);
    setText('');
    setSending(true);
    try {
      const res = await api<{ reply: string }>('/api/creator-agent', {
        method: 'POST',
        body: JSON.stringify({ messages: history.map(({ role, content: c }) => ({ role, content: c })) }),
      });
      setMessages((prev) => [...prev, { id: `a${Date.now()}`, role: 'assistant', content: res.reply }]);
    } catch (e) {
      const err = e as ApiError;
      const msg = err?.code === 'CREATOR_APPROVAL_REQUIRED'
        ? '크리에이터 승인을 받으면 제가 도와드릴 수 있어요. 지원서는 전체 메뉴에서 확인해 주세요.'
        : err?.message || '지금은 답을 드리기 어려워요. 잠시 후 다시 시도해 주세요.';
      setMessages((prev) => [...prev, { id: `e${Date.now()}`, role: 'assistant', content: msg }]);
    } finally {
      setSending(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    }
  }, [messages, sending]);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <Text style={s.title}>픽스 매니저</Text>
        <Text style={s.subtitle}>내 판매 · 할 일 · 정산 데이터를 보고 답해요</Text>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={s.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          renderItem={({ item }) => (
            <View style={[s.bubble, item.role === 'user' ? s.mine : s.theirs]}>
              <Text style={[s.bubbleText, item.role === 'user' && { color: colors.onAccent }]}>{item.content}</Text>
            </View>
          )}
          ListFooterComponent={
            <>
              {sending ? (
                <View style={[s.bubble, s.theirs, { flexDirection: 'row', gap: 8, alignItems: 'center' }]}>
                  <ActivityIndicator size="small" color={colors.textMuted} />
                  <Text style={[s.bubbleText, { color: colors.textMuted }]}>확인하고 있어요…</Text>
                </View>
              ) : null}
              {messages.length <= 1 ? (
                <View style={s.chips}>
                  {SUGGESTIONS.map((q) => (
                    <Pressable key={q} onPress={() => send(q)} style={({ pressed }) => [s.chip, pressed && { opacity: 0.7 }]}>
                      <Text style={s.chipText}>{q}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </>
          }
        />
        <View style={s.inputRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="픽스 매니저에게 물어보세요"
            placeholderTextColor={colors.textFaint}
            style={s.input}
            multiline
            maxLength={1000}
          />
          <Pressable
            onPress={() => send(text)}
            disabled={sending || !text.trim()}
            style={({ pressed }) => [s.send, (pressed || sending || !text.trim()) && { opacity: 0.5 }]}
            accessibilityLabel="보내기"
          >
            <Text style={s.sendText}>↑</Text>
          </Pressable>
        </View>
        <Text style={s.disclaimer}>AI 답변은 틀릴 수 있어요. 신청 · 정산 같은 중요한 일은 화면에서 직접 확인해 주세요.</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { ...typography.title, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted, marginTop: 2 },
  list: { padding: spacing.lg, gap: spacing.sm },
  bubble: { maxWidth: '85%', borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.accent },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surfaceElevated },
  bubbleText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  chips: { gap: spacing.sm, marginTop: spacing.md },
  chip: { alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 9 },
  chipText: { color: colors.text, fontSize: 14 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 15,
  },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: colors.onAccent, fontSize: 20, fontWeight: '800' },
  disclaimer: { color: colors.textFaint, fontSize: 11, textAlign: 'center', paddingHorizontal: spacing.lg, paddingTop: 6, paddingBottom: 84 },
});
