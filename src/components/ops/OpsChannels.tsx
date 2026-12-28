import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton } from './OpsShell';
import { opsApi, agoLabel, METHOD_LABEL, type OpsChannelState, type OpsChannelKey } from '../../services/opsApi';

const CAFE24_ERROR: Record<string, string> = {
  denied: '카페24 동의를 취소했어요. 다시 연결하려면 연결하기를 눌러 주세요.',
  state_invalid: '연결 시간이 지났거나 다른 브라우저에서 열렸어요. 이 화면에서 다시 연결해 주세요.',
  mall_mismatch: '입력한 쇼핑몰 아이디와 카페24에서 로그인한 쇼핑몰이 달라요. 아이디를 확인해 주세요.',
  mall_taken: '이미 다른 브랜드 계정에 연결된 쇼핑몰이에요.',
  invalid_grant: '카페24 인증이 만료됐어요. 다시 연결해 주세요.',
  invalid_mall: '쇼핑몰 아이디 형식이 맞지 않아요.',
  config: '카페24 연결 설정이 아직 준비되지 않았어요. 운영자에게 알려 주세요.',
  save_failed: '연결 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.',
  token_failed: '카페24 연결을 마치지 못했어요. 잠시 후 다시 시도해 주세요.',
};

const STATUS_TEXT: Record<OpsChannelState['status'], string> = {
  none: '연결 전',
  pending: '연결됨 · 첫 수집 대기',
  active: '연결됨',
  needs_reauth: '다시 연결 필요',
  error: '수집 오류',
  disconnected: '연결 해제됨',
};

/**
 * 채널 연결 — 무신사 · 에이블리는 판매자 로그인, 지그재그는 파트너센터 API 키를 한 번만 받는다.
 * 비밀 값은 서버에서 암호화해 저장하고, 화면은 다시 받지 않는다(가린 아이디만 보인다).
 */
const OpsChannels: React.FC<{ username: string; onOpenMenu: () => void }> = ({ username, onOpenMenu }) => {
  const [channels, setChannels] = useState<OpsChannelState[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<OpsChannelKey | null>(null);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [mallId, setMallId] = useState('');
  const [banner, setBanner] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  // 카페24 동의 화면에서 돌아오면 결과를 보여 주고 주소를 정리한다.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ok = params.get('cafe24');
    const err = params.get('cafe24_error');
    if (!ok && !err) return;
    setBanner(ok === 'connected'
      ? { tone: 'ok', text: '카페24 자사몰을 연결했어요. 최근 30일 매출을 가져오는 중이에요. 몇 분 뒤 통합 매출에서 확인해 보세요.' }
      : { tone: 'error', text: CAFE24_ERROR[err || ''] || CAFE24_ERROR.token_failed });
    ['cafe24', 'cafe24_error', 'tab'].forEach((k) => params.delete(k));
    const q = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}`);
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    opsApi.channels(username)
      .then((r) => { setChannels(r.channels); setError(''); })
      .catch((e) => setError(e instanceof Error ? e.message : '불러오지 못했어요.'))
      .finally(() => setLoading(false));
  }, [username]);
  useEffect(load, [load]);

  const startConnect = (c: OpsChannelKey) => {
    setOpen(c); setLogin(''); setPassword(''); setApiKey(''); setMallId(''); setConsent(false); setFormError('');
  };
  const current = channels.find((c) => c.channel === open);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setSaving(true);
    setFormError('');
    if (current.method === 'oauth') {
      try {
        const r = await opsApi.cafe24Connect(username, mallId.trim().toLowerCase());
        window.location.assign(r.url);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : '연결을 시작하지 못했어요.');
        setSaving(false);
      }
      return;
    }
    try {
      await opsApi.connect(username, current.method === 'login'
        ? { channel: current.channel, login, password, consent }
        : { channel: current.channel, apiKey, consent });
      setPassword(''); setApiKey(''); setOpen(null);
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '연결하지 못했어요.');
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async (c: OpsChannelKey) => {
    try { await opsApi.disconnect(username, c); load(); } catch (err) { setError(err instanceof Error ? err.message : '해제하지 못했어요.'); }
  };

  return (
    <OpsPage title="채널 연결" onOpenMenu={onOpenMenu} sub="처음 한 번만 연결하면, 그다음부터는 매일 새벽 자동으로 매출을 가져와요.">
      {banner && (
        <div role={banner.tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${banner.tone === 'ok' ? 'bg-blue-50 text-blue-900' : 'bg-red-50 text-red-900'}`}>{banner.text}</div>
      )}
      {error && <Card><p className="text-sm text-red-600">{error}</p></Card>}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="!p-0">
          {loading ? (
            <div className="flex items-center gap-2 p-5 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div>
          ) : channels.map((c, i) => (
            <div key={c.channel} className={`flex flex-wrap items-center justify-between gap-3 px-5 py-4 ${i ? 'border-t border-slate-100' : ''}`}>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{c.label}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {METHOD_LABEL[c.method]}
                  {c.connected && c.loginHint ? ` · ${c.loginHint}` : ''}
                  {c.connected ? ` · 마지막 수집 ${agoLabel(c.lastCollectedAt)}` : ''}
                </p>
              </div>
              {!c.ready ? (
                <span className="text-xs font-medium text-slate-400">준비 중</span>
              ) : c.connected ? (
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-semibold ${c.status === 'needs_reauth' || c.status === 'error' ? 'text-amber-700' : 'text-blue-700'}`}>{STATUS_TEXT[c.status]}</span>
                  {(c.status === 'needs_reauth' || c.status === 'error') && <GhostButton onClick={() => startConnect(c.channel)}>다시 연결</GhostButton>}
                  <GhostButton onClick={() => disconnect(c.channel)}>연결 해제</GhostButton>
                </div>
              ) : (
                <PrimaryButton onClick={() => startConnect(c.channel)}>연결하기</PrimaryButton>
              )}
            </div>
          ))}
        </Card>

        {current ? (
          <Card>
            <form onSubmit={submit} className="flex flex-col gap-4">
              <h2 className="text-base font-semibold text-slate-900">{current.label} 연결하기</h2>
              {current.method === 'oauth' ? (
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">
                  카페24 쇼핑몰 아이디
                  <input value={mallId} onChange={(e) => setMallId(e.target.value)} autoComplete="off" placeholder="예: mystore (mystore.cafe24.com 의 앞부분)" className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal outline-none placeholder:text-slate-400 focus:border-blue-500" />
                  <span className="text-xs font-normal text-slate-500">연결하기를 누르면 카페24 로그인 · 동의 화면으로 이동해요. 비밀번호는 픽스폴리오에 남지 않아요.</span>
                </label>
              ) : current.method === 'login' ? (
                <>
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">
                    {current.label} 판매자 아이디
                    <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="off" className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal outline-none focus:border-blue-500" />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">
                    비밀번호
                    <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal outline-none focus:border-blue-500" />
                  </label>
                </>
              ) : (
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-800">
                  파트너센터 API 키 (Access Key)
                  <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal outline-none focus:border-blue-500" />
                  <span className="text-xs font-normal text-slate-500">파트너센터 → 스토어 정보 관리 → 상품/주문 API → 인증키 발급</span>
                </label>
              )}
              <label className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-700">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4" />
                매출 · 정산 숫자만 자동으로 조회하는 데 동의해요. 구매자 이름 · 주소 · 연락처는 가져오지 않아요.
              </label>
              {formError && <p className="text-sm text-red-600">{formError}</p>}
              <div className="flex gap-2">
                <PrimaryButton type="submit" disabled={saving || !consent || (current.method === 'oauth' ? !mallId.trim() : current.method === 'login' ? !login || !password : !apiKey)}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} 연결하기
                </PrimaryButton>
                <GhostButton type="button" onClick={() => setOpen(null)}>취소</GhostButton>
              </div>
              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                입력한 정보는 암호화해서 보관하고, 연결을 해제하면 바로 삭제돼요. 2단계 인증이나 보안문자가 필요하면 수집을 멈추고 다시 연결을 안내해요.
              </p>
            </form>
          </Card>
        ) : (
          <Card>
            <h2 className="text-base font-semibold text-slate-900">어떻게 연결되나요?</h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-600">
              <li><b className="text-slate-900">무신사 · 에이블리</b> — 판매자 아이디와 비밀번호를 한 번 입력해요.</li>
              <li><b className="text-slate-900">지그재그</b> — 파트너센터에서 발급한 API 키를 붙여 넣어요.</li>
              <li><b className="text-slate-900">카페24 자사몰</b> — 쇼핑몰 아이디를 넣고 카페24 화면에서 동의만 하면 돼요. 3시간마다 자동으로 매출을 가져와요.</li>
            </ul>
          </Card>
        )}
      </div>
    </OpsPage>
  );
};

export default OpsChannels;
