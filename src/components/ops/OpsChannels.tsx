import React, { useCallback, useEffect, useState } from 'react';
import { CONNECT_FOCUS_KEY } from './ChannelConnectBar';
import { Check, CheckCircle2, ExternalLink, Loader2, Plus, ShieldCheck, ShoppingBag } from 'lucide-react';
import { OpsPage, Card, PrimaryButton, GhostButton } from './OpsShell';
import { opsApi, agoLabel, type OpsChannelState, type OpsChannelKey } from '../../services/opsApi';

/**
 * 판매 채널 연결 — 장바구니처럼 쇼핑몰을 담고 "연동하기"를 한 번 누른다.
 *   - 카페24: 쇼핑몰 아이디를 넣어 담으면, 연동하기 때 새 탭에서 카페24 동의 화면이 열린다(공식 API).
 *   - 무신사 · 에이블리 · 지그재그: 새 탭에서 각 판매자센터가 열리고, 사장님이 직접 로그인한다.
 *     사장님 컴퓨터의 '픽스폴리오 연결기'가 로그인된 화면에서 매출 · 문의 숫자만 읽어 보낸다.
 *     우리는 아이디 · 비밀번호 · 키를 받지 않는다.
 * 브라우저는 한 번의 클릭에 탭 하나만 열어 준다. 그래서 첫 탭은 바로 열고, 나머지는 진행 칸에서
 * 하나씩 누르게 한다. 연결기가 설치돼 있으면(페이지에 표시를 남긴다) 연결기가 탭을 한꺼번에 연다.
 */

const CAFE24_ERROR: Record<string, string> = {
  denied: '카페24 동의를 취소했어요. 다시 연결하려면 카페24를 담고 연동하기를 눌러 주세요.',
  state_invalid: '연결 시간이 지났거나 다른 브라우저에서 열렸어요. 이 화면에서 다시 연결해 주세요.',
  mall_mismatch: '입력한 쇼핑몰 아이디와 카페24에서 로그인한 쇼핑몰이 달라요. 아이디를 확인해 주세요.',
  mall_taken: '이미 다른 브랜드 계정에 연결된 쇼핑몰이에요.',
  invalid_grant: '카페24 인증이 만료됐어요. 다시 연결해 주세요.',
  invalid_mall: '쇼핑몰 아이디 형식이 맞지 않아요.',
  config: '카페24 연결 설정이 아직 준비되지 않았어요. 운영자에게 알려 주세요.',
  save_failed: '연결 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.',
  token_failed: '카페24 연결을 마치지 못했어요. 잠시 후 다시 시도해 주세요.',
};

const ORDER: OpsChannelKey[] = ['cafe24', 'musinsa', 'ably', 'zigzag'];
const SELLER_CENTER: Record<Exclude<OpsChannelKey, 'cafe24'>, string> = {
  musinsa: 'https://partner.musinsa.com',
  ably: 'https://my.a-bly.com',
  zigzag: 'https://partners.kakaostyle.com',
};
const BLURB: Record<OpsChannelKey, string> = {
  cafe24: '자사몰 매출 · 상품 Q&A · 1:1 문의 · 답글 등록',
  musinsa: '무신사 파트너센터 매출 · 문의',
  ably: '에이블리 판매자센터 매출 · 문의',
  zigzag: '지그재그 파트너센터 매출 · 문의',
};

/** 연결기가 설치돼 있으면 picks-folio.com 페이지에 이 표시를 남긴다. */
const connectorReady = () => typeof document !== 'undefined' && document.documentElement.dataset.picksConnector === '1';

function statusText(c: OpsChannelState): { text: string; tone: 'ok' | 'wait' | 'warn' } {
  if (c.status === 'needs_reauth') return { text: '다시 연결 필요', tone: 'warn' };
  if (c.status === 'error') return { text: '수집 오류', tone: 'warn' };
  if (c.via === 'browser' && !c.lastCollectedAt) return { text: '로그인 대기 · 연결기에서 수집해요', tone: 'wait' };
  if (!c.collecting && c.via !== 'browser') return { text: '연결됨 · 수집 준비 중', tone: 'wait' };
  if (!c.lastCollectedAt) return { text: '연결됨 · 첫 수집 중', tone: 'ok' };
  return { text: `연결됨 · ${agoLabel(c.lastCollectedAt)} 수집`, tone: 'ok' };
}

type Step = { key: OpsChannelKey; opened: boolean };

const OpsChannels: React.FC<{ username: string; onOpenMenu: () => void }> = ({ username, onOpenMenu }) => {
  const [channels, setChannels] = useState<OpsChannelState[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cart, setCart] = useState<OpsChannelKey[]>([]);
  const [mallId, setMallId] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [formError, setFormError] = useState('');
  const [popupBlocked, setPopupBlocked] = useState(false);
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

  const load = useCallback((quiet = false) => {
    if (!quiet) setLoading(true);
    opsApi.channels(username)
      .then((r) => { setChannels(r.channels); setError(''); })
      .catch((e) => { if (!quiet) setError(e instanceof Error ? e.message : '불러오지 못했어요.'); })
      .finally(() => { if (!quiet) setLoading(false); });
  }, [username]);
  useEffect(() => load(), [load]);
  // 연동 중에는 다른 탭에서 끝난 카페24 연결 · 연결기 수집 상태를 따라 보여 준다.
  useEffect(() => {
    if (!steps) return;
    const t = window.setInterval(() => load(true), 5000);
    return () => window.clearInterval(t);
  }, [steps, load]);

  // 통합 매출 · CS 화면의 "연결하기"로 들어오면 그 쇼핑몰을 장바구니에 담아 둔다.
  useEffect(() => {
    if (loading || !channels.length) return;
    let k = '';
    try { k = sessionStorage.getItem(CONNECT_FOCUS_KEY) || ''; sessionStorage.removeItem(CONNECT_FOCUS_KEY); } catch { k = ''; }
    if (!ORDER.includes(k as OpsChannelKey)) return;
    const key = k as OpsChannelKey;
    setCart((cur) => (cur.includes(key) ? cur : [...cur, key]));
    if (key === 'cafe24') setMallId(channels.find((x) => x.channel === 'cafe24')?.loginHint || '');
    window.setTimeout(() => document.getElementById(`ch-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  }, [loading, channels]);

  const byKey = (k: OpsChannelKey) => channels.find((c) => c.channel === k);
  const inCart = (k: OpsChannelKey) => cart.includes(k);
  const toggle = (k: OpsChannelKey) => {
    setCart((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : ORDER.filter((x) => x === k || cur.includes(x))));
    if (k === 'cafe24' && !mallId) setMallId(byKey('cafe24')?.loginHint || '');
    setFormError('');
  };
  const cafe24Mall = mallId.trim().toLowerCase();
  const cartReady = cart.length > 0 && consent && (!inCart('cafe24') || /^[a-z0-9][a-z0-9-]{2,29}$/.test(cafe24Mall));

  /** 탭 하나 열기. 카페24는 동의 주소를 받아 와야 해서, 빈 탭을 먼저 열고(클릭 안에서) 주소를 넣는다. */
  const openTab = async (k: OpsChannelKey): Promise<boolean> => {
    const w = window.open(k === 'cafe24' ? 'about:blank' : SELLER_CENTER[k], '_blank');
    if (!w) return false;
    if (k === 'cafe24') {
      try {
        const r = await opsApi.cafe24Connect(username, cafe24Mall);
        w.location.href = r.url;
      } catch (e) {
        w.close();
        setFormError(`카페24: ${e instanceof Error ? e.message : '연결을 시작하지 못했어요.'}`);
        return false;
      }
    }
    return true;
  };

  const start = async () => {
    if (!cartReady) return;
    setFormError('');
    const list = [...cart];
    // 마켓 셋은 연결기 방식으로 먼저 저장해 둔다(아이디 · 비밀번호는 받지 않는다).
    const saveMarkets = async () => {
      const failed: string[] = [];
      for (const k of list.filter((x) => x !== 'cafe24')) {
        try { await opsApi.connect(username, { channel: k, method: 'browser', consent: true }); }
        catch (e) { failed.push(`${byKey(k)?.label || k}: ${e instanceof Error ? e.message : '저장하지 못했어요.'}`); }
      }
      if (failed.length) setFormError(failed.join('\n'));
    };

    if (connectorReady()) {
      // 연결기가 있으면 연결기가 탭을 한꺼번에 연다.
      setBusy(true);
      await saveMarkets();
      let cafe24Url = '';
      if (list.includes('cafe24')) {
        try { cafe24Url = (await opsApi.cafe24Connect(username, cafe24Mall)).url; }
        catch (e) { setFormError(`카페24: ${e instanceof Error ? e.message : '연결을 시작하지 못했어요.'}`); }
      }
      const urls = list.map((k) => (k === 'cafe24' ? cafe24Url : SELLER_CENTER[k])).filter(Boolean);
      window.postMessage({ type: 'PICKS_CONNECT_OPEN', urls }, window.location.origin);
      setSteps(list.map((k) => ({ key: k, opened: true })));
      setBusy(false);
      setCart([]);
      load(true);
      return;
    }

    // 연결기 없이: 담은 쇼핑몰 탭을 모두 지금(클릭 안에서) 연다. 브라우저가 팝업을 막으면 첫 탭만 열리고,
    // 막힌 것은 아래 진행 칸의 "탭 열기"로 하나씩 연다. picks-folio.com 팝업을 허용하면 다음부터 한 번에 열린다.
    setPopupBlocked(false);
    const opening = list.map((k) => openTab(k));
    setSteps(list.map((k) => ({ key: k, opened: true })));
    setCart([]);
    setBusy(true);
    const results = await Promise.all(opening);
    const blocked = list.filter((_, i) => !results[i]);
    if (blocked.length) {
      setSteps((cur) => cur && cur.map((s) => (blocked.includes(s.key) ? { ...s, opened: false } : s)));
      setPopupBlocked(true);
    }
    await saveMarkets();
    setBusy(false);
    load(true);
  };

  const openStep = async (k: OpsChannelKey) => {
    const ok = await openTab(k);
    if (ok) setSteps((cur) => cur && cur.map((s) => (s.key === k ? { ...s, opened: true } : s)));
    else if (k !== 'cafe24') setPopupBlocked(true);
  };

  const disconnect = async (k: OpsChannelKey) => {
    try { await opsApi.disconnect(username, k); load(true); } catch (err) { setError(err instanceof Error ? err.message : '해제하지 못했어요.'); }
  };

  const marketSteps = (steps || []).filter((s) => s.key !== 'cafe24');

  return (
    <OpsPage title="판매 채널 연결" onOpenMenu={onOpenMenu} sub="파는 쇼핑몰을 담고 연동하기를 누르면, 쇼핑몰마다 새 탭이 열려요. 로그인만 하면 매출과 고객 문의가 한곳에 모여요.">
      {banner && (
        <div role={banner.tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${banner.tone === 'ok' ? 'bg-blue-50 text-blue-900' : 'bg-red-50 text-red-900'}`}>{banner.text}</div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {steps && (
        <Card className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">연동 진행</h2>
              <p className="mt-0.5 text-sm text-slate-500">열린 탭에서 로그인하거나 동의한 뒤, 이 화면으로 돌아오면 돼요.</p>
            </div>
            <button type="button" onClick={() => setSteps(null)} className="text-sm text-slate-500 hover:text-slate-800">닫기</button>
          </div>
          {popupBlocked && steps.some((s) => !s.opened) && (
            <div role="status" className="rounded-xl bg-blue-50 px-4 py-3 text-sm leading-relaxed text-blue-900">
              브라우저가 한 번에 여러 탭을 여는 걸 막아서 일부만 열렸어요. 아래에서 <strong>탭 열기</strong>를 눌러 나머지를 열어 주세요.
              <br />주소창 오른쪽의 팝업 차단 아이콘을 눌러 picks-folio.com 을 <strong>항상 허용</strong>으로 바꾸면, 다음부터는 연동하기 한 번에 모두 열려요.
            </div>
          )}
          <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {steps.map((s) => {
              const c = byKey(s.key);
              const done = s.key === 'cafe24' ? !!c?.connected && c.status !== 'needs_reauth' : !!c?.lastCollectedAt;
              return (
                <li key={s.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{c?.label || s.key}</p>
                    <p className="text-xs text-slate-500">
                      {done ? '연결됐어요'
                        : s.key === 'cafe24' ? (s.opened ? '새 탭에서 카페24 동의를 마쳐 주세요' : '눌러서 카페24 동의 화면을 열어요')
                        : s.opened ? '새 탭에서 판매자센터에 로그인해 주세요' : '눌러서 판매자센터 로그인 탭을 열어요'}
                    </p>
                  </div>
                  {done ? (
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-blue-700"><CheckCircle2 className="h-4 w-4" aria-hidden />완료</span>
                  ) : (
                    <GhostButton type="button" onClick={() => void openStep(s.key)} className="!min-h-[36px] !px-3">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />{s.opened ? '탭 다시 열기' : '탭 열기'}
                    </GhostButton>
                  )}
                </li>
              );
            })}
          </ol>
          {marketSteps.length > 0 && !connectorReady() && (
            <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
              {marketSteps.map((s) => byKey(s.key)?.label).join(' · ')}는 이 컴퓨터에 <strong>픽스폴리오 연결기</strong>가 있어야 로그인된 화면에서 매출과 문의를 읽어 와요.
              연결기는 곧 열려요. 지금 연결해 두면 연결기를 설치하는 순간부터 따로 설정하지 않아도 모으기 시작해요.
            </div>
          )}
          {busy && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 연결 정보를 저장하는 중</p>}
        </Card>
      )}

      {loading ? (
        <Card><div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div></Card>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {ORDER.map((k) => {
              const c = byKey(k);
              if (!c) return null;
              const st = c.connected ? statusText(c) : null;
              const chosen = inCart(k);
              const showAdd = !c.connected || c.status === 'needs_reauth' || (k === 'cafe24' && !c.csOn);
              return (
                <li key={k}>
                  <section aria-labelledby={`ch-${k}`} className={`flex h-full flex-col gap-3 rounded-2xl border bg-white p-5 ${chosen ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 id={`ch-${k}`} className="text-base font-semibold text-slate-900">{c.label}</h2>
                        <p className="mt-0.5 text-sm text-slate-500">{BLURB[k]}</p>
                      </div>
                      {st && (
                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${st.tone === 'ok' ? 'bg-blue-50 text-blue-800' : st.tone === 'warn' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                          {st.tone === 'ok' && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}{st.text}
                        </span>
                      )}
                    </div>
                    {k === 'cafe24' && c.connected && <p className="text-xs text-slate-500">쇼핑몰 {c.loginHint} · 고객 문의 {c.csOn ? '연결됨' : '권한 준비 중'}</p>}
                    {k === 'cafe24' && chosen && (
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-slate-700">카페24 쇼핑몰 아이디</span>
                        <input value={mallId} onChange={(e) => setMallId(e.target.value)} autoComplete="off" placeholder="mystore" aria-describedby="mall-hint"
                          className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none placeholder:text-slate-400 focus:border-blue-500" />
                        <span id="mall-hint" className="block text-xs text-slate-500">mystore.cafe24.com 이면 mystore 만 적어 주세요.</span>
                      </label>
                    )}
                    <div className="mt-auto flex flex-wrap gap-2">
                      {showAdd && (
                        <button type="button" onClick={() => toggle(k)} aria-pressed={chosen}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold ${chosen ? 'bg-blue-600 text-white hover:bg-blue-700' : 'border border-slate-200 text-slate-800 hover:border-slate-300'}`}>
                          {chosen ? <><Check className="h-4 w-4" aria-hidden />담았어요</> : <><Plus className="h-4 w-4" aria-hidden />{c.connected ? '다시 연결 담기' : '담기'}</>}
                        </button>
                      )}
                      {c.connected && <GhostButton type="button" onClick={() => disconnect(k)} className="!min-h-[40px] !px-3">연결 해제</GhostButton>}
                    </div>
                  </section>
                </li>
              );
            })}
          </ul>

          <Card className="sticky bottom-3 z-10 space-y-3 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-800">
                {cart.length ? <><strong>{cart.length}곳</strong> 담음 · {cart.map((k) => byKey(k)?.label).join(' · ')}</> : '연동할 쇼핑몰을 담아 주세요.'}
              </p>
              <PrimaryButton type="button" onClick={() => void start()} disabled={busy || !cartReady}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingBag className="h-4 w-4" aria-hidden />}
                연동하기{cart.length ? ` (${cart.length})` : ''}
              </PrimaryButton>
            </div>
            <label className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-600">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4" />
              담은 쇼핑몰의 매출 · 정산 숫자와 고객 문의를 자동으로 조회하는 데 동의해요. 구매자 이름 · 주소 · 연락처는 저장하지 않아요.
            </label>
            {formError && <p className="whitespace-pre-line text-sm text-red-600" role="alert">{formError}</p>}
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              판매자센터 아이디 · 비밀번호는 픽스폴리오가 받지 않아요. 열린 탭에서 사장님이 직접 로그인해요.
            </p>
          </Card>
        </>
      )}
    </OpsPage>
  );
};

export default OpsChannels;
