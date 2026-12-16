import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { Button, Card, Loading, Notice, Pill, Screen, SectionTitle, Stat, styles } from '@/components/ui';
import { api, ApiError } from '@/services/api';
import { getSession } from '@/services/session';
import { colors, spacing } from '@/theme';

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

const DM_WEB = '/admin?tab=dm';

function triggerOf(a: Automation): string {
  const words = a.commentMatch === 'keyword' && a.keywords?.length ? `'${a.keywords.slice(0, 3).join("', '")}' 댓글` : '모든 댓글';
  const where = a.mediaScope === 'selected' ? `게시물 ${a.mediaIds?.length || 0}개` : '모든 게시물';
  const who = a.followFilter === 'followers' ? ' · 팔로워만' : a.followFilter === 'non_followers' ? ' · 비팔로워만' : '';
  return `${where} · ${words}${who}`;
}

export default function DmScreen({ openWeb }: { openWeb: (path: string) => void }) {
  const [data, setData] = useState<DmSettings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState<string>('');

  const path = `/api/dm-automation/${encodeURIComponent(getSession().username)}`;

  const load = useCallback(async (asRefresh = false) => {
    if (asRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const settings = await api<DmSettings>(path);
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
    } catch (e) {
      setData((d) => (d ? { ...d, automations: d.automations.map((x) => (x.id === a.id ? { ...x, enabled: a.enabled } : x)) } : d));
      Alert.alert('저장하지 못했어요', (e as ApiError)?.message || '잠시 후 다시 시도해 주세요.');
    } finally {
      setSaving('');
    }
  }, [path]);

  const active = data?.automations.filter((a) => a.enabled).length || 0;

  return (
    <Screen title="자동 DM" subtitle="댓글이 달리면 링크를 DM으로 바로 보내요." refreshing={refreshing} onRefresh={() => load(true)}>
      {loading && !data ? <Loading /> : null}
      {error ? <Notice title="자동 DM 설정을 불러오지 못했어요" body={error} action="다시 시도" onAction={() => load()} /> : null}

      {data && !data.connected ? (
        <Notice
          title="인스타그램 계정을 연동해 주세요"
          body="연동하면 댓글을 남긴 팔로워에게 판매 링크를 자동으로 보내요. 연동은 인스타그램 로그인 화면에서 진행돼요."
          action="연동하러 가기"
          onAction={() => openWeb(DM_WEB)}
        />
      ) : null}

      {data && data.connected && data.dmAccess?.suspended ? (
        <Notice title="자동 DM이 잠시 멈춰 있어요" body={data.dmAccess.reason || '운영팀에 문의해 주세요.'} />
      ) : null}

      {data && data.connected && !data.entitled && !data.dmAccess?.suspended ? (
        <Notice title="자동 DM을 쓰려면 이용 등록이 필요해요" body="전체 메뉴의 자동 DM 화면에서 안내를 확인해 주세요." action="안내 보기" onAction={() => openWeb(DM_WEB)} />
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

          <SectionTitle action="새로 만들기" onAction={() => openWeb(DM_WEB)}>{`자동화 ${data.automations.length}개 · 켜짐 ${active}개`}</SectionTitle>
          {data.automations.length === 0 ? (
            <Card>
              <Text style={styles.muted}>아직 만든 자동화가 없어요. "'정보' 댓글 남기면 링크 보내기"부터 만들어 보세요.</Text>
              <View style={{ marginTop: spacing.md }}>
                <Button label="자동화 만들기" onPress={() => openWeb(DM_WEB)} />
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
                <Text onPress={() => openWeb(DM_WEB)} style={{ color: colors.accentSecondary, fontSize: 13, marginTop: spacing.sm, fontWeight: '600' }}>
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
