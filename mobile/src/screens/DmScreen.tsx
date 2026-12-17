import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Button, Card, Loading, Notice, Pill, Screen, SectionTitle, Stat, styles } from '@/components/ui';
import { api, ApiError, peek } from '@/services/api';
import { getSession } from '@/services/session';
import { colors, radius, spacing } from '@/theme';

/** 웹 편집 화면과 같은 자동화 문서. 켜고 끌 때는 받은 그대로 enabled 만 바꿔 보낸다. */
type Automation = {
  id: string;
  name: string;
  enabled: boolean;
  commentMatch: 'all' | 'keyword';
  keywords: string[];
  replyEnabled: boolean;
  followFilter: 'all' | 'followers' | 'non_followers';
  mediaScope: 'all' | 'selected';
  mediaIds: string[];
  messageType: 'text' | 'carousel';
  message: string;
  sendMode?: 'instant' | 'scheduled';
  scheduledAt?: string;
  [key: string]: unknown;
};

type DmSettings = {
  connected: boolean;
  igUsername?: string;
  automations: Automation[];
  entitled: boolean;
  dmAccess?: { registered: boolean; suspended: boolean; reason: string; allowed: boolean };
};

type Stats = { sentToday: number; sentHour: number; pending: number; scheduled: number };

/** 자동 DM 에 붙인 인스타그램 계정(최대 2개). `name` 이 API 에 넘기는 계정 자리 이름이다. */
type DmAccount = {
  slot: number;
  name: string;
  igUsername: string;
  connected: boolean;
  automationCount: number;
  activeCount: number;
};

const DM_WEB = '/admin?tab=dm';
/** 웹 자동 DM 화면을 그 계정으로 연다. 2번 계정은 주소에 계정 번호를 붙인다. */
const dmWeb = (slot: number) => (slot >= 2 ? `${DM_WEB}&dmAccount=${slot}` : DM_WEB);

function triggerOf(a: Automation): string {
  const words = a.commentMatch === 'keyword' && a.keywords?.length ? `'${a.keywords.slice(0, 3).join("', '")}' 댓글` : '모든 댓글';
  const where = a.mediaScope === 'selected' ? `게시물 ${a.mediaIds?.length || 0}개` : '모든 게시물';
  const who = a.followFilter === 'followers' ? ' · 팔로워만' : a.followFilter === 'non_followers' ? ' · 비팔로워만' : '';
  return `${where} · ${words}${who}`;
}

export const dmPath = (slotName: string) => `/api/dm-automation/${encodeURIComponent(slotName)}`;
export const dmAccountsPath = (base: string) => `/api/dm-accounts/${encodeURIComponent(base)}`;

/** 빠진 칸이 있어도 화면이 깨지지 않게 목록은 늘 배열로 둔다. */
function normalizeDm(raw: DmSettings | null | undefined): DmSettings | null {
  if (!raw) return null;
  return { ...raw, automations: Array.isArray(raw.automations) ? raw.automations : [] } as DmSettings;
}

export default function DmScreen({ openWeb }: { openWeb: (path: string) => void }) {
  const base = getSession().username.toLowerCase();
  // 미리 받아 둔 내용이 있으면 바로 보여 주고 뒤에서 새로 받는다.
  const [data, setData] = useState<DmSettings | null>(() => normalizeDm(peek<DmSettings>(dmPath(base))));
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(() => !peek(dmPath(base)));
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState<string>('');
  const [accounts, setAccounts] = useState<DmAccount[]>(() => {
    const cached = peek<{ accounts: DmAccount[] }>(dmAccountsPath(base));
    return Array.isArray(cached?.accounts) ? cached.accounts : [];
  });
  const [slot, setSlot] = useState(1);

  // 2번 계정은 `<사용자명>~2` 자리로 따로 저장된다. 계정을 바꾸면 아래 내용이 통째로 바뀐다.
  const current = accounts.find((a) => a.slot === slot);
  const slotName = current?.name || base;
  const path = dmPath(slotName);
  const web = dmWeb(slot);
  // 1번 계정을 연동한 뒤에만 두 번째 계정을 붙일 수 있다. 연동은 웹 화면(인스타그램 로그인)에서 한다.
  const canAdd = accounts.length === 1 && Boolean(accounts[0]?.connected);

  const loadAccounts = useCallback(async () => {
    try {
      const res = await api<{ accounts: DmAccount[] }>(dmAccountsPath(base));
      const list = Array.isArray(res.accounts) ? res.accounts : [];
      setAccounts(list);
      // 보고 있던 2번 계정이 없어졌으면(끊고 자동화도 지움) 1번으로 돌아간다.
      setSlot((s) => (list.some((a) => a.slot === s) ? s : 1));
    } catch {
      // 목록을 못 읽으면 1번 계정만 보여 준다(지금까지와 같다).
      setAccounts([]);
      setSlot(1);
    }
  }, [base]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const load = useCallback(async (asRefresh = false) => {
    if (asRefresh) setRefreshing(true);
    else if (!peek(path)) setLoading(true);
    try {
      const settings = normalizeDm(await api<DmSettings>(path)) as DmSettings;
      setData(settings);
      setError('');
      if (settings.connected) {
        const s = await api<Stats>(path, { method: 'POST', body: JSON.stringify({ action: 'sendStats' }) }).catch(() => null);
        setStats(s);
      }
    } catch (e) {
      setError((e as ApiError)?.message || '자동 DM 설정을 불러오지 못했어요.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [path]);

  useEffect(() => {
    // 계정을 바꾸면 이전 계정 내용이 잠깐이라도 남지 않게 바꾸고(받아 둔 게 있으면 그것으로) 새로 받는다.
    setData(normalizeDm(peek<DmSettings>(path)));
    setStats(null);
    void load();
  }, [load]);

  const toggle = useCallback(async (a: Automation, enabled: boolean) => {
    setSaving(a.id);
    // 화면부터 바꾸고, 저장에 실패하면 되돌린다.
    setData((d) => (d ? { ...d, automations: d.automations.map((x) => (x.id === a.id ? { ...x, enabled } : x)) } : d));
    try {
      const res = await api<{ automations: Automation[] }>(path, {
        method: 'POST',
        body: JSON.stringify({ action: 'upsertAutomation', automation: { ...a, enabled } }),
      });
      setData((d) => (d ? { ...d, automations: res.automations || d.automations } : d));
      // 계정 전환 바의 "켜짐" 숫자도 맞춘다.
      if (accounts.length > 1) void loadAccounts();
    } catch (e) {
      setData((d) => (d ? { ...d, automations: d.automations.map((x) => (x.id === a.id ? { ...x, enabled: a.enabled } : x)) } : d));
      Alert.alert('저장하지 못했어요', (e as ApiError)?.message || '잠시 후 다시 시도해 주세요.');
    } finally {
      setSaving('');
    }
  }, [path, accounts.length, loadAccounts]);

  const active = data?.automations.filter((a) => a.enabled).length || 0;

  return (
    <Screen
      title="자동 DM"
      subtitle="댓글이 달리면 링크를 DM으로 바로 보내요."
      refreshing={refreshing}
      onRefresh={() => {
        void loadAccounts();
        void load(true);
      }}
    >
      {accounts.length > 1 || canAdd ? (
        <View style={{ gap: spacing.sm }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
            {accounts.map((a) => {
              const on = a.slot === slot;
              return (
                <Pressable
                  key={a.slot}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setSlot(a.slot)}
                  style={{
                    minWidth: 140,
                    paddingVertical: spacing.sm,
                    paddingHorizontal: spacing.md,
                    borderRadius: radius.md,
                    borderWidth: 1.5,
                    borderColor: on ? colors.accent : colors.border,
                    backgroundColor: on ? colors.accentSoft : colors.surface,
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }} numberOfLines={1}>
                    {`${a.igUsername ? `@${a.igUsername}` : `${a.slot}번 계정`}${on ? ' ✓' : ''}`}
                  </Text>
                  <Text style={{ color: a.connected ? colors.textMuted : colors.danger, fontSize: 12, marginTop: 2 }}>
                    {a.connected ? (a.activeCount > 0 ? `자동화 ${a.activeCount}개 켜짐` : '켜진 자동화 없음') : '연동 끊김'}
                  </Text>
                </Pressable>
              );
            })}
            {canAdd ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => openWeb(dmWeb(2))}
                style={{
                  paddingVertical: spacing.sm,
                  paddingHorizontal: spacing.md,
                  borderRadius: radius.md,
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: colors.border,
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>+ 계정 추가</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>최대 2개</Text>
              </Pressable>
            ) : null}
          </ScrollView>
          {accounts.length > 1 ? (
          <Text style={[styles.muted, { fontSize: 12 }]}>
            {`${current?.igUsername ? `@${current.igUsername}` : `${slot}번 계정`}의 자동 DM이에요. 자동화는 계정마다 따로 운영돼요.`}
          </Text>
          ) : null}
        </View>
      ) : null}

      {loading && !data ? <Loading /> : null}
      {error ? <Notice title="자동 DM 설정을 불러오지 못했어요" body={error} action="다시 시도" onAction={() => load()} /> : null}

      {data && !data.connected ? (
        <Notice
          title="인스타그램 계정을 연동해 주세요"
          body="연동하면 댓글을 남긴 팔로워에게 판매 링크를 자동으로 보내요. 연동은 인스타그램 로그인 화면에서 진행돼요."
          action="연동하러 가기"
          onAction={() => openWeb(web)}
        />
      ) : null}

      {data && data.connected && data.dmAccess?.suspended ? (
        <Notice title="자동 DM이 잠시 멈춰 있어요" body={data.dmAccess.reason || '운영팀에 문의해 주세요.'} />
      ) : null}

      {data && data.connected && !data.entitled && !data.dmAccess?.suspended ? (
        <Notice title="자동 DM을 쓰려면 이용 등록이 필요해요" body="전체 메뉴의 자동 DM 화면에서 안내를 확인해 주세요." action="안내 보기" onAction={() => openWeb(web)} />
      ) : null}

      {data?.connected ? (
        <>
          <Card>
            <View style={[styles.row, { justifyContent: 'space-between', marginBottom: spacing.md }]}>
              <Text style={styles.noticeTitle}>{data.igUsername ? `@${data.igUsername}` : '연동된 계정'}</Text>
              <Pill label="연동됨" tone="success" />
            </View>
            <View style={styles.row}>
              <Stat label="오늘 보낸 DM" value={`${stats?.sentToday ?? 0}건`} accent />
              <Stat label="최근 1시간" value={`${stats?.sentHour ?? 0}건`} />
              <Stat label="보내는 중" value={`${(stats?.pending ?? 0) + (stats?.scheduled ?? 0)}건`} />
            </View>
          </Card>

          <SectionTitle action="새로 만들기" onAction={() => openWeb(web)}>{`자동화 ${data.automations.length}개 · 켜짐 ${active}개`}</SectionTitle>
          {data.automations.length === 0 ? (
            <Card>
              <Text style={styles.muted}>아직 만든 자동화가 없어요. "'정보' 댓글 남기면 링크 보내기"부터 만들어 보세요.</Text>
              <View style={{ marginTop: spacing.md }}>
                <Button label="자동화 만들기" onPress={() => openWeb(web)} />
              </View>
            </Card>
          ) : (
            data.automations.map((a) => (
              <Card key={a.id}>
                <View style={[styles.row, { justifyContent: 'space-between' }]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={styles.noticeTitle} numberOfLines={1}>{a.name || '이름 없는 자동화'}</Text>
                    <Text style={[styles.muted, { fontSize: 12 }]} numberOfLines={2}>{triggerOf(a)}</Text>
                    {a.message ? <Text style={[styles.muted, { fontSize: 12 }]} numberOfLines={1}>{`보낼 메시지: ${a.message}`}</Text> : null}
                    {a.sendMode === 'scheduled' && a.scheduledAt ? (
                      <Text style={{ color: colors.accentSecondary, fontSize: 12 }}>{`예약 발송 ${String(a.scheduledAt).slice(0, 16).replace('T', ' ')}`}</Text>
                    ) : null}
                  </View>
                  <Switch
                    value={a.enabled}
                    disabled={saving === a.id || !data.entitled}
                    onValueChange={(v) => toggle(a, v)}
                    trackColor={{ true: colors.accent, false: colors.surfaceElevated }}
                  />
                </View>
                <Text onPress={() => openWeb(web)} style={{ color: colors.accentSecondary, fontSize: 13, marginTop: spacing.sm, fontWeight: '600' }}>
                  수정하기
                </Text>
              </Card>
            ))
          )}

          <Text style={[styles.muted, { textAlign: 'center', fontSize: 12 }]}>
            자동화 만들기 · 문구 수정 · 자주 묻는 질문 설정은 전체 메뉴의 자동 DM 화면에서 할 수 있어요.
          </Text>
        </>
      ) : null}
    </Screen>
  );
}
