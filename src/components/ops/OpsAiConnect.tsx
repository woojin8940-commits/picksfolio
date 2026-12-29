import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton } from './OpsShell';
import { authHeaders, fetchWithTimeout } from '../../services/apiService';
import { agoLabel } from '../../services/opsApi';

/**
 * AI 비서 연결 — 대표의 개인 AI 비서(뮤즈 · Claude 등)가 픽스폴리오를 읽어 갈 수 있게 MCP 커넥터로 붙인다.
 * AI 비서가 /oauth/authorize 로 보낸 승인 요청(mcp_request)이 있으면 위에 동의 카드를 먼저 보여 준다.
 */

const MCP_URL = 'https://picks-folio.com/mcp';
const MUSE_URL = 'https://muse.ai/';
const CONNECT_TEXT = `픽스폴리오 커스텀 커넥터를 만들어줘. MCP 서버는 ${MCP_URL}, Streamable HTTP, OAuth PKCE로 로그인해줘. 연결되면 도구 목록을 보여줘.`;
const REQUEST_KEY = 'picks_mcp_request';

const TOOL_LABEL: Record<string, string> = {
  get_sales_summary: '매출 요약',
  list_pending_approvals: '승인 대기 목록',
  list_cs_inquiries: 'CS 문의',
  get_brand_memory: '브랜드 기억',
};

const CAN_SEE = ['채널별 매출 요약과 많이 팔린 상품', '승인함에서 기다리는 항목', 'CS 문의와 답변 초안 (연락처 · 주소는 가려서)', '브랜드 기억 (말투 · 정책 · 금지 표현)'];

interface Connection { id: number; name: string; connectedAt: string | null; lastUsedAt: string | null }
interface Activity { tool: string; ok: boolean; at: string | null; name: string }

async function call<T>(username: string, path: string, init: RequestInit = {}): Promise<T> {
  const u = username.replace(/^biz\//, '');
  const headers = await authHeaders({ 'Content-Type': 'application/json' }, { account: `biz/${u}` });
  const res = await fetchWithTimeout(`/api/mcp-account/${encodeURIComponent(u)}${path}`, { credentials: 'same-origin', ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || '요청을 처리하지 못했어요.');
  return data as T;
}

function pendingRequestId(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('mcp_request') || '';
  if (fromUrl) return fromUrl;
  try { return sessionStorage.getItem(REQUEST_KEY) || ''; } catch { return ''; }
}

function clearPendingRequest() {
  try { sessionStorage.removeItem(REQUEST_KEY); } catch { /* 무시 */ }
  const url = new URL(window.location.href);
  if (url.searchParams.has('mcp_request')) {
    url.searchParams.delete('mcp_request');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
}

const ConsentCard: React.FC<{ username: string; requestId: string; onDone: () => void }> = ({ username, requestId, onDone }) => {
  const [info, setInfo] = useState<{ clientName: string; host: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<{ clientName: string; host: string }>(username, `/request?id=${encodeURIComponent(requestId)}`)
      .then(setInfo)
      .catch((e) => { setError(e instanceof Error ? e.message : '요청을 불러오지 못했어요.'); clearPendingRequest(); });
  }, [username, requestId]);

  const decide = async (allow: boolean) => {
    setBusy(true);
    setError('');
    try {
      const r = await call<{ redirect: string }>(username, '/approve', { method: 'POST', body: JSON.stringify({ requestId, allow }) });
      clearPendingRequest();
      window.location.assign(r.redirect);
    } catch (e) {
      setError(e instanceof Error ? e.message : '처리하지 못했어요.');
      setBusy(false);
      clearPendingRequest();
      onDone();
    }
  };

  if (error) return <Card className="border-rose-200 bg-rose-50"><p className="text-sm text-rose-700">{error}</p></Card>;
  if (!info) return <Card><div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 연결 요청을 확인하는 중</div></Card>;

  return (
    <Card className="border-blue-200">
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{info.clientName}이(가) 픽스폴리오에 연결하려고 해요</h2>
          {info.host && <p className="mt-1 text-xs text-slate-500">돌아갈 곳: {info.host}</p>}
        </div>
        <div className="rounded-xl bg-slate-50 p-4">
          <p className="text-sm font-medium text-slate-800">허용하면 이 AI 비서가 볼 수 있어요</p>
          <ul className="mt-2 space-y-1.5">
            {CAN_SEE.map((t) => (
              <li key={t} className="flex items-start gap-2 text-sm text-slate-700"><Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />{t}</li>
            ))}
          </ul>
          <p className="mt-3 flex items-start gap-2 text-xs text-slate-500">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            보기만 해요. 답변 등록 · 승인 · 결제처럼 바꾸거나 보내는 일은 못 해요. 이 화면에서 언제든 연결을 끊을 수 있어요.
          </p>
        </div>
        <div className="flex gap-2">
          <PrimaryButton disabled={busy} onClick={() => decide(true)} className="flex-1">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}허용하기</PrimaryButton>
          <GhostButton disabled={busy} onClick={() => decide(false)}>거절</GhostButton>
        </div>
      </div>
    </Card>
  );
};

const OpsAiConnect: React.FC<{ username: string; onOpenMenu: () => void }> = ({ username, onOpenMenu }) => {
  const [requestId, setRequestId] = useState(pendingRequestId);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState<'' | 'text' | 'url'>('');

  const load = useCallback(() => {
    call<{ connections: Connection[]; activity: Activity[] }>(username, '/connections')
      .then((r) => { setConnections(r.connections || []); setActivity(r.activity || []); })
      .catch((e) => setMessage(e instanceof Error ? e.message : '불러오지 못했어요.'))
      .finally(() => setLoading(false));
  }, [username]);

  useEffect(() => { load(); }, [load]);

  const copy = (text: string, which: 'text' | 'url') => {
    navigator.clipboard?.writeText(text).then(() => { setCopied(which); setTimeout(() => setCopied(''), 2000); }).catch(() => {});
  };

  const connectMuse = () => {
    copy(CONNECT_TEXT, 'text');
    window.open(MUSE_URL, '_blank', 'noopener');
  };

  const disconnect = async (id: number) => {
    setMessage('');
    try {
      await call(username, `/connections?id=${id}`, { method: 'DELETE' });
      setConnections((list) => list.filter((c) => c.id !== id));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '연결을 끊지 못했어요.');
    }
  };

  const latest = connections.reduce<string | null>((a, c) => (c.lastUsedAt && (!a || c.lastUsedAt > a) ? c.lastUsedAt : a), null);

  return (
    <OpsPage title="AI 비서 연결" onOpenMenu={onOpenMenu} sub="내가 쓰는 AI 비서가 픽스폴리오의 매출 · CS · 승인함을 읽어 갈 수 있게 연결해요.">
      {requestId && <ConsentCard username={username} requestId={requestId} onDone={() => setRequestId('')} />}

      <Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">내 뮤즈 연결하기</h2>
              <p className="mt-1 text-sm text-slate-500">버튼을 누르면 연결 문장이 복사되고 뮤즈가 열려요. 뮤즈 채팅에 붙여 넣고, 뜨는 픽스폴리오 화면에서 허용을 누르면 끝이에요.</p>
            </div>
            <PrimaryButton onClick={connectMuse}>
              {copied === 'text' ? <Check className="h-4 w-4" /> : <ExternalLink className="h-4 w-4" />}
              {copied === 'text' ? '복사했어요 · 뮤즈 열림' : '내 뮤즈 연결하기'}
            </PrimaryButton>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">{CONNECT_TEXT}</div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>Claude 같은 다른 AI 비서도 이 주소로 연결돼요:</span>
            <code className="rounded-lg bg-slate-100 px-2 py-1 text-[13px] text-slate-800">{MCP_URL}</code>
            <button onClick={() => copy(MCP_URL, 'url')} className="inline-flex items-center gap-1 text-blue-600 hover:underline">
              {copied === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied === 'url' ? '복사됨' : '주소 복사'}
            </button>
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">연결된 AI 비서</h2>
          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${connections.length ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
            {connections.length ? `연결됨 · 마지막 조회 ${latest ? agoLabel(latest) : '아직 없음'}` : '연결 안 됨'}
          </span>
        </div>
        {loading ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div>
        ) : connections.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">아직 연결한 AI 비서가 없어요. 위 버튼으로 뮤즈를 연결해 보세요.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {connections.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{c.name}</p>
                  <p className="text-xs text-slate-500">연결 {c.connectedAt ? new Date(c.connectedAt).toLocaleDateString('ko-KR') : ''} · 마지막 조회 {c.lastUsedAt ? agoLabel(c.lastUsedAt) : '아직 없음'}</p>
                </div>
                <GhostButton onClick={() => disconnect(c.id)} className="shrink-0">연결 끊기</GhostButton>
              </li>
            ))}
          </ul>
        )}
        {message && <p className="mt-3 text-sm text-rose-600">{message}</p>}
      </Card>

      {activity.length > 0 && (
        <Card>
          <h2 className="text-base font-semibold text-slate-900">최근 조회 기록</h2>
          <p className="mt-1 text-xs text-slate-500">어떤 AI 비서가 무엇을 언제 봤는지만 남겨요. 내용은 저장하지 않아요.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {activity.map((a, i) => (
              <li key={i} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-slate-800">{a.name} · {TOOL_LABEL[a.tool] || a.tool}{a.ok ? '' : ' (실패)'}</span>
                <span className="text-xs text-slate-500">{a.at ? agoLabel(a.at) : ''}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </OpsPage>
  );
};

export default OpsAiConnect;
