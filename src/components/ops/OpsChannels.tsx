import React, { useCallback, useEffect, useState } from 'react';
import { CONNECT_FOCUS_KEY } from './ChannelConnectBar';
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton } from './OpsShell';
import { opsApi, agoLabel, type OpsChannelState, type OpsChannelKey } from '../../services/opsApi';

/**
 * 판매 채널 한 번에 연결 — 네 곳을 한 화면에서 채우고 "저장하고 연결하기"를 한 번 누른다.
 *   - 무신사 · 에이블리 · 지그재그: 판매자센터에서 발급한 키를 붙여 넣는다(암호화해 보관).
 *     API 문서를 받아 수집기를 채우기 전까지는 "연결됨 · 수집 준비 중"으로 보인다. 그날부터는 다시
 *     연결하지 않아도 자동으로 모은다.
 *   - 카페24: 쇼핑몰 아이디만 넣으면, 저장 뒤 카페24 동의 화면으로 넘어간다(마지막 단계).
 *     한 번 동의로 매출과 고객 문의 권한을 같이 받는다.
 * 판매자 아이디 · 비밀번호는 받지 않는다. 저장한 키는 화면에 다시 보여 주지 않는다.
 */

const CAFE24_ERROR: Record<string, string> = {
  denied: '카페24 동의를 취소했어요. 다시 연결하려면 저장하고 연결하기를 눌러 주세요.',
  state_invalid: '연결 시간이 지났거나 다른 브라우저에서 열렸어요. 이 화면에서 다시 연결해 주세요.',
  mall_mismatch: '입력한 쇼핑몰 아이디와 카페24에서 로그인한 쇼핑몰이 달라요. 아이디를 확인해 주세요.',
  mall_taken: '이미 다른 브랜드 계정에 연결된 쇼핑몰이에요.',
  invalid_grant: '카페24 인증이 만료됐어요. 다시 연결해 주세요.',
  invalid_mall: '쇼핑몰 아이디 형식이 맞지 않아요.',
  config: '카페24 연결 설정이 아직 준비되지 않았어요. 운영자에게 알려 주세요.',
  save_failed: '연결 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.',
  token_failed: '카페24 연결을 마치지 못했어요. 잠시 후 다시 시도해 주세요.',
};

const GUIDE: Record<OpsChannelKey, { field: string; where: string; note?: string }> = {
  cafe24: { field: '카페24 쇼핑몰 아이디', where: 'mystore.cafe24.com 이면 mystore 만 적어 주세요. 저장하면 카페24 동의 화면으로 넘어가요.' },
  musinsa: {
    field: 'API 인증키',
    where: '무신사 파트너센터 → My menu → 업체정보 → API 연동 정보 → API 인증키 (무신사가 발급한 마스터 계정으로 로그인)',
    note: '무신사는 API 대행사를 한 곳만 지정할 수 있어요. 이미 다른 프로그램을 지정해 뒀다면 바뀌기 전까지 무신사 직접 수집이 안 될 수 있어요.',
  },
  ably: { field: 'API Token', where: '에이블리 셀러스 → 셀러 정보 → 기본정보 → 계정 정보 → API Token (셀러스 입점만 가능)' },
  zigzag: { field: 'Access Key', where: '카카오스타일 파트너센터에서 매장마다 발급하는 Access Key · Secret Key' },
};

const ORDER: OpsChannelKey[] = ['cafe24', 'musinsa', 'ably', 'zigzag'];

function statusText(c: OpsChannelState): { text: string; tone: 'ok' | 'wait' | 'warn' } {
  if (c.status === 'needs_reauth') return { text: '다시 연결 필요', tone: 'warn' };
  if (c.status === 'error') return { text: '수집 오류', tone: 'warn' };
  if (!c.collecting) return { text: '연결됨 · 수집 준비 중', tone: 'wait' };
  if (!c.lastCollectedAt) return { text: '연결됨 · 첫 수집 중', tone: 'ok' };
  return { text: `연결됨 · ${agoLabel(c.lastCollectedAt)} 수집`, tone: 'ok' };
}

const OpsChannels: React.FC<{ username: string; onOpenMenu: () => void }> = ({ username, onOpenMenu }) => {
  const [channels, setChannels] = useState<OpsChannelState[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  // 카페24 관리자에서 앱을 실행해 들어오면(cafe24_launch) 곧바로 카페24 동의 화면으로 이어 간다.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const launch = params.get('cafe24_launch');
    if (!launch) return;
    params.delete('cafe24_launch');
    const q = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}`);
    setBanner({ tone: 'ok', text: '카페24에서 픽스폴리오를 실행했어요. 카페24 동의 화면으로 이동하는 중이에요…' });
    opsApi.cafe24Launch(username, launch)
      .then((r) => window.location.assign(r.url))
      .catch((e) => setBanner({ tone: 'error', text: e instanceof Error ? e.message : '카페24 연결을 시작하지 못했어요.' }));
  }, [username]);

  // 카페24 동의 화면에서 돌아오면 결과를 보여 주고 주소를 정리한다.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ok = params.get('cafe24');
    const err = params.get('cafe24_error');
    if (!ok && !err) return;
    setBanner(ok === 'connected'
      ? params.get('cs') === 'off'
        ? { tone: 'ok', text: '연결을 마쳤어요. 카페24 매출을 가져오는 중이에요. 카페24 고객 문의는 카페24 쪽 권한 준비가 끝나면 같은 연결로 함께 모여요.' }
        : { tone: 'ok', text: '연결을 마쳤어요. 카페24 최근 30일 매출과 최근 2주 고객 문의를 가져오는 중이에요. 몇 분 뒤 통합 매출 · CS 모아보기에서 확인해 보세요.' }
      : { tone: 'error', text: CAFE24_ERROR[err || ''] || CAFE24_ERROR.token_failed });
    ['cafe24', 'cafe24_error', 'cs', 'tab'].forEach((k) => params.delete(k));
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

  // 통합 매출 · CS 화면의 "연결하기"로 들어오면 그 채널 칸으로 바로 데려가 입력란에 커서를 둔다.
  useEffect(() => {
    if (loading || !channels.length) return;
    let k = '';
    try { k = sessionStorage.getItem(CONNECT_FOCUS_KEY) || ''; sessionStorage.removeItem(CONNECT_FOCUS_KEY); } catch { k = ''; }
    if (!ORDER.includes(k as OpsChannelKey)) return;
    const c = channels.find((x) => x.channel === k);
    if (c?.connected && c.status === 'needs_reauth') {
      setEditing((cur) => ({ ...cur, [k]: true }));
      if (k === 'cafe24') set('cafe24', c.loginHint || '');
    }
    window.setTimeout(() => {
      const sec = document.getElementById(`ch-${k}`)?.closest('section');
      if (!sec) return;
      sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
      sec.querySelector<HTMLInputElement>('input:not([type=checkbox])')?.focus({ preventScroll: true });
    }, 80);
  }, [loading, channels]); // eslint-disable-line react-hooks/exhaustive-deps

  const byKey = (k: OpsChannelKey) => channels.find((c) => c.channel === k);
  const set = (k: string, v: string) => setValues((cur) => ({ ...cur, [k]: v }));
  const open = (k: OpsChannelKey) => { const c = byKey(k); return !c?.connected || !!editing[k]; };

  // 이번에 저장할 채널: 열려 있고 값이 채워진 것.
  const filled = ORDER.filter((k) => {
    if (!open(k)) return false;
    if (k === 'cafe24') return !!values.cafe24?.trim();
    if (!values[k]?.trim()) return false;
    return !byKey(k)?.secretKey || !!values[`${k}_secret`]?.trim();
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    const failed: string[] = [];
    // 키 채널을 먼저 저장하고, 카페24 동의 화면은 마지막에 넘어간다.
    for (const k of filled.filter((x) => x !== 'cafe24')) {
      try {
        await opsApi.connect(username, {
          channel: k,
          apiKey: values[k].trim(),
          secretKey: byKey(k)?.secretKey ? values[`${k}_secret`]?.trim() : undefined,
          consent: true,
        });
        setValues((cur) => ({ ...cur, [k]: '', [`${k}_secret`]: '' }));
        setEditing((cur) => ({ ...cur, [k]: false }));
      } catch (err) {
        failed.push(`${byKey(k)?.label || k}: ${err instanceof Error ? err.message : '저장하지 못했어요.'}`);
      }
    }
    if (filled.includes('cafe24') && !failed.length) {
      try {
        const r = await opsApi.cafe24Connect(username, values.cafe24.trim().toLowerCase());
        window.location.assign(r.url);
        return;
      } catch (err) {
        failed.push(`카페24: ${err instanceof Error ? err.message : '연결을 시작하지 못했어요.'}`);
      }
    }
    setSaving(false);
    if (failed.length) setFormError(failed.join('\n'));
    else setBanner({ tone: 'ok', text: '저장했어요. 연결된 채널은 3시간마다 자동으로 매출과 고객 문의를 모아요.' });
    load();
  };

  const disconnect = async (k: OpsChannelKey) => {
    try { await opsApi.disconnect(username, k); load(); } catch (err) { setError(err instanceof Error ? err.message : '해제하지 못했어요.'); }
  };

  const field = 'w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none placeholder:text-slate-400 focus:border-blue-500';

  return (
    <OpsPage title="판매 채널 연결" onOpenMenu={onOpenMenu} sub="네 곳을 한 번에 연결해 두면, 그다음부터 매출과 고객 문의가 3시간마다 자동으로 모여요.">
      {banner && (
        <div role={banner.tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${banner.tone === 'ok' ? 'bg-blue-50 text-blue-900' : 'bg-red-50 text-red-900'}`}>{banner.text}</div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {loading ? (
        <Card><div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div></Card>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Card className="!p-0">
            {ORDER.map((k, i) => {
              const c = byKey(k);
              if (!c) return null;
              const g = GUIDE[k];
              const st = c.connected ? statusText(c) : null;
              const isOpen = open(k);
              return (
                <section key={k} aria-labelledby={`ch-${k}`} className={`grid gap-3 px-5 py-5 md:grid-cols-[180px_minmax(0,1fr)] md:px-6 ${i ? 'border-t border-slate-100' : ''}`}>
                  <div>
                    <h2 id={`ch-${k}`} className="text-sm font-semibold text-slate-900">{c.label}</h2>
                    {st && (
                      <p className={`mt-1 flex items-center gap-1 text-xs font-medium ${st.tone === 'ok' ? 'text-blue-700' : st.tone === 'warn' ? 'text-amber-700' : 'text-slate-500'}`}>
                        {st.tone === 'ok' && <CheckCircle2 className="h-3.5 w-3.5" />}{st.text}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    {!isOpen ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-slate-600">
                          {k === 'cafe24'
                            ? <>쇼핑몰 {c.loginHint} · 매출 연결됨 · 고객 문의 {c.csOn ? '연결됨' : '권한 준비 중'}</>
                            : c.collecting ? '키 저장됨 · 매출과 고객 문의를 모으는 중' : '키 저장됨 · 수집이 열리면 자동으로 시작해요'}
                        </p>
                        <div className="flex gap-2">
                          {(k !== 'cafe24' || c.status === 'needs_reauth' || !c.csOn) && (
                            <GhostButton type="button" onClick={() => { setEditing((cur) => ({ ...cur, [k]: true })); if (k === 'cafe24') set('cafe24', c.loginHint || ''); }} className="!min-h-[36px] !px-3">
                              {k === 'cafe24' ? '다시 연결' : '키 바꾸기'}
                            </GhostButton>
                          )}
                          <GhostButton type="button" onClick={() => disconnect(k)} className="!min-h-[36px] !px-3">연결 해제</GhostButton>
                        </div>
                      </div>
                    ) : (
                      <>
                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-slate-700">{g.field}</span>
                          <input
                            value={values[k] || ''}
                            onChange={(e) => set(k, e.target.value)}
                            autoComplete="off"
                            placeholder={k === 'cafe24' ? 'mystore' : '붙여 넣기'}
                            className={field}
                          />
                        </label>
                        {c.secretKey && (
                          <label className="block space-y-1.5">
                            <span className="text-xs font-medium text-slate-700">Secret Key</span>
                            <input type="password" value={values[`${k}_secret`] || ''} onChange={(e) => set(`${k}_secret`, e.target.value)} autoComplete="new-password" className={field} />
                          </label>
                        )}
                        <p className="text-xs leading-relaxed text-slate-500">{g.where}</p>
                        {g.note && <p className="text-xs leading-relaxed text-amber-800">{g.note}</p>}
                        {k !== 'cafe24' && !c.collecting && (
                          <p className="text-xs leading-relaxed text-slate-500">지금 저장해 두면, {c.label} 수집이 열리는 날 다시 연결하지 않아도 자동으로 시작해요. 그전에는 카페24 마켓플러스로 들어온 {c.label} 주문이 보여요.</p>
                        )}
                        {editing[k] && (
                          <button type="button" onClick={() => setEditing((cur) => ({ ...cur, [k]: false }))} className="text-xs text-slate-500 underline">취소</button>
                        )}
                      </>
                    )}
                  </div>
                </section>
              );
            })}
          </Card>

          <Card className="space-y-4">
            <label className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-700">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4" />
              연결한 채널의 매출 · 정산 숫자와 고객 문의를 자동으로 조회하는 데 동의해요. 구매자 이름 · 주소 · 연락처는 저장하지 않아요.
            </label>
            {formError && <p className="whitespace-pre-line text-sm text-red-600" role="alert">{formError}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <PrimaryButton type="submit" disabled={saving || !consent || !filled.length}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {filled.includes('cafe24') ? `저장하고 연결하기 (${filled.length}곳 · 카페24 동의로 이어져요)` : `저장하고 연결하기${filled.length ? ` (${filled.length}곳)` : ''}`}
              </PrimaryButton>
              <span className="text-xs text-slate-500">파는 곳만 채우면 돼요. 나머지는 비워 두세요.</span>
            </div>
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              키는 암호화해서 보관하고 화면에 다시 보여 주지 않아요. 연결을 해제하면 바로 지워요. 판매자 아이디 · 비밀번호는 받지 않아요.
            </p>
          </Card>
        </form>
      )}
    </OpsPage>
  );
};

export default OpsChannels;
