import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Card, GhostButton } from './OpsShell';
import { opsApi, type OpsChannelKey, type OpsChannelState } from '../../services/opsApi';

/**
 * 통합 매출 · CS 화면 위에 붙는 채널 연결 줄. 연결 안 된 채널엔 "연결하기"를 두고,
 * 누르면 판매 채널 연결 화면의 그 채널 칸으로 바로 데려간다.
 */
export const CONNECT_FOCUS_KEY = 'picks_ops_connect_focus';
const ORDER: OpsChannelKey[] = ['cafe24', 'musinsa', 'ably', 'zigzag'];

const ChannelConnectBar: React.FC<{ username: string; onConnect: () => void; what: '매출' | '고객 문의' }> = ({ username, onConnect, what }) => {
  const [channels, setChannels] = useState<OpsChannelState[] | null>(null);
  useEffect(() => {
    let alive = true;
    opsApi.channels(username).then((r) => { if (alive) setChannels(r.channels); }).catch(() => { if (alive) setChannels([]); });
    return () => { alive = false; };
  }, [username]);
  if (!channels || channels.length === 0) return null;

  const go = (k: OpsChannelKey) => {
    try { sessionStorage.setItem(CONNECT_FOCUS_KEY, k); } catch { /* 저장소를 못 쓰면 연결 화면 맨 위로 간다 */ }
    onConnect();
  };
  const list = ORDER.map((k) => channels.find((c) => c.channel === k)).filter((c): c is OpsChannelState => !!c);
  // 연결기 방식으로 담아만 두고 아직 한 번도 못 읽은 곳은 '마저 연결'로 본다.
  const waiting = (c: OpsChannelState) => c.connected && c.via === 'browser' && !c.lastCollectedAt;
  const missing = list.filter((c) => !c.connected || c.status === 'needs_reauth' || waiting(c)).length;

  return (
    <Card className="!py-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <p className="text-sm text-slate-600">
          {missing ? `연결 안 된 채널의 ${what}는 아직 여기 모이지 않아요.` : `네 채널 모두 연결돼 있어요.`}
        </p>
        <ul className="flex flex-wrap gap-2">
          {list.map((c) => {
            const broken = c.connected && c.status === 'needs_reauth';
            const half = waiting(c);
            return (
              <li key={c.channel}>
                {c.connected && !broken && !half ? (
                  <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-blue-50 px-3 text-sm font-medium text-blue-800">
                    <CheckCircle2 className="h-4 w-4" aria-hidden />{c.label}<span className="sr-only"> 연결됨</span>
                  </span>
                ) : (
                  <GhostButton type="button" onClick={() => go(c.channel)} className="!min-h-[36px] !px-3">
                    {c.label} {broken ? '다시 연결' : half ? '마저 연결' : '연결하기'}
                  </GhostButton>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
};

export default ChannelConnectBar;
