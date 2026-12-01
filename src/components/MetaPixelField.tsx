import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Loader2, Plus, RotateCcw } from 'lucide-react';
import { MetaPixel, createMetaPixel, eventsManagerUrl, fetchMetaPixels } from '../utils/metaAdsApi';
import { inputCls, labelCls, selectCls } from './AdDeliveryFields';

/** 메타 픽셀 기본 코드. 쇼핑몰에 픽셀 메뉴가 없을 때 <head> 에 넣는다. */
export const pixelBaseCode = (id: string) => `<!-- Meta Pixel Code -->
<script>
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${id}');
fbq('track', 'PageView');
</script>
<noscript><img height="1" width="1" style="display:none"
src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1"
/></noscript>
<!-- End Meta Pixel Code -->`;

function CopyBtn({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[12px] font-black text-slate-600 hover:bg-slate-50 flex-shrink-0"
    >
      {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
      {copied ? '복사됨' : label}
    </button>
  );
}

const firedLabel = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/**
 * 광고 관리자의 '데이터 세트' 칸. 광고 계정의 픽셀을 고르고, 없으면 여기서 바로 만든다.
 * 만든 뒤에는 웹사이트에 넣을 설치 코드와 이벤트 수신 여부를 보여 준다.
 *
 * mode 에 따라 이 픽셀이 하는 일이 다르다.
 *   · optimize — 판매 목적. 광고 세트가 이 픽셀의 전환 이벤트로 최적화되고, 같은 픽셀로 측정한다.
 *   · track    — 트래픽 · 인지도 · 참여. 최적화에는 쓰지 않고 광고의 '추적 › 웹사이트 이벤트'로만
 *                붙여, 이 광고를 보고 들어온 사람의 구매 · 장바구니를 성과로 센다. 붙이지 않을 수도 있다.
 *   · view     — 광고 현황. 광고를 만들지 않고 픽셀을 고르고 설치 코드를 본다.
 */
export default function MetaPixelField({
  businessUsername,
  adAccountId,
  pixelId,
  onChange,
  mode = 'optimize',
  inputId = 'boost-pixel',
}: {
  businessUsername: string;
  adAccountId: string;
  pixelId: string;
  onChange: (id: string) => void;
  mode?: 'optimize' | 'track' | 'view';
  inputId?: string;
}) {
  const [pixels, setPixels] = useState<MetaPixel[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [creating, setCreating] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [createError, setCreateError] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [reload, setReload] = useState(0);
  const scope = `${businessUsername}:${adAccountId}`;
  const previousScope = useRef(scope);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const creationRequest = useRef(0);
  useEffect(() => () => { ++creationRequest.current; }, []);

  useEffect(() => {
    if (previousScope.current !== scope) {
      previousScope.current = scope;
      ++creationRequest.current;
      setCreating(false);
      onChange('');
      setPixels([]);
      setCreateOpen(false);
      setShowCode(false);
      setCreateError('');
    }
    if (!adAccountId) { setLoading(false); setLoadError(''); return; }
    let alive = true;
    setLoading(true);
    setLoadError('');
    fetchMetaPixels(businessUsername, adAccountId).then((res) => {
      if (!alive) return;
      setLoading(false);
      if (!res.ok) {
        setLoadError(res.error);
        return;
      }
      setPixels(res.pixels);
      if (!res.pixels.some((p) => p.id === pixelId)) onChange(res.pixels[0]?.id || '');
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessUsername, adAccountId, reload]);

  const create = async () => {
    const request = ++creationRequest.current;
    const requestScope = scope;
    setCreating(true);
    setCreateError('');
    const res = await createMetaPixel(businessUsername, adAccountId, name.trim() || `${businessUsername} 픽셀`);
    if (request !== creationRequest.current || currentScope.current !== requestScope) return;
    setCreating(false);
    if (!res.ok) {
      if (res.code === 'pixel_exists') {
        setCreateError(res.error);
        setReload((n) => n + 1);
        return;
      }
      setCreateError(
        res.metaErrorCode === 200 || res.metaErrorCode === 10
          ? '이 광고 계정에 픽셀을 만들 권한이 없습니다. 메타 비즈니스 관리자에서 광고 계정 관리자 권한을 확인해 주세요.'
          : res.error,
      );
      return;
    }
    setPixels((prev) => [...prev, res.pixel]);
    onChange(res.pixel.id);
    setCreateOpen(false);
    setName('');
    setShowCode(true);
    // 비즈니스에 만들고 광고 계정 공유만 실패한 경우. 픽셀은 생겼으니 안내만 남긴다.
    if (res.warning) setCreateError(res.warning);
  };

  const selected = pixels.find((p) => p.id === pixelId);
  const fired = selected ? firedLabel(selected.lastFiredTime) : '';

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className={labelCls} htmlFor={inputId}>
          {mode === 'track' ? '웹사이트 이벤트 추적(픽셀)' : '데이터 세트(픽셀)'}
        </label>
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          className="inline-flex items-center gap-1 text-[12px] font-black text-slate-400 hover:text-slate-600"
        >
          <RotateCcw className="w-3 h-3" /> 새로고침
        </button>
      </div>

      {loading ? (
        <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> 픽셀을 불러오는 중…
        </p>
      ) : loadError ? (
        <p className="text-[12px] font-bold text-rose-500">{loadError}</p>
      ) : pixels.length > 0 ? (
        <div className="relative">
          <select id={inputId} value={pixelId} onChange={(e) => onChange(e.target.value)} className={selectCls}>
            {mode === 'track' && <option value="">추적 안 함</option>}
            {pixels.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.id})
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      ) : (
        <p className="text-[12px] font-bold text-slate-500 leading-relaxed">
          {mode === 'optimize'
            ? '이 광고 계정에는 아직 픽셀이 없습니다. 만들어서 웹사이트에 설치하면 구매 · 방문을 재고 전환에 맞춰 집행할 수 있어요. 만들지 않아도 광고는 링크 클릭 최적화로 집행됩니다.'
            : '이 광고 계정에는 아직 픽셀이 없습니다. 만들어서 쇼핑몰에 연결하면 광고를 보고 들어온 사람의 구매 · 장바구니를 Meta 가 측정해요.'}
        </p>
      )}

      {mode === 'track' && pixels.length > 0 && (
        <p className="text-[12px] font-bold text-slate-400 leading-relaxed">
          최적화는 고른 성과 목표로 하고, 이 픽셀은 측정에만 씁니다. 광고를 보고 사이트에 들어온 사람의 구매 ·
          장바구니가 Meta 광고현황의 이 광고 성과로 잡힙니다.
        </p>
      )}

      {selected && (
        <p className={`text-[12px] font-bold ${fired ? 'text-emerald-600' : 'text-amber-600'}`}>
          {fired
            ? `이벤트 수신 중 · 마지막 이벤트 ${fired}`
            : '아직 이벤트가 들어오지 않았어요. 쇼핑몰에 픽셀을 연결하면 신호가 들어와요.'}
        </p>
      )}

      {!loading && !loadError && (
        <div className="flex flex-wrap gap-3">
          {!createOpen && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1 text-[12.5px] font-black text-blue-600"
            >
              <Plus className="w-3.5 h-3.5" /> 새 데이터 세트 만들기
            </button>
          )}
          {selected && (
            <button type="button" onClick={() => setShowCode((v) => !v)} className="text-[12.5px] font-black text-slate-600">
              {showCode ? '픽셀 정보 닫기' : '픽셀 ID · 설치 코드'}
            </button>
          )}
        </div>
      )}

      {createOpen && (
        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`${businessUsername} 픽셀`}
            maxLength={100}
            aria-label="새 데이터 세트 이름"
            className={inputCls}
          />
          {createError && <p className="text-[12px] font-bold text-rose-500">{createError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={create}
              disabled={creating}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-blue-600 text-white text-[12.5px] font-black disabled:opacity-50"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />} 만들기
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setCreateError('');
              }}
              className="px-3 py-2 rounded-xl border border-slate-200 text-[12.5px] font-black text-slate-500"
            >
              취소
            </button>
          </div>
        </div>
      )}

      {!createOpen && createError && <p className="text-[12px] font-bold text-amber-600">{createError}</p>}

      {/* Meta 이벤트 관리자처럼 ID 와 기본 코드만 준다. 쇼핑몰 연결은 마케터가 쇼핑몰의 픽셀 메뉴에서 한다. */}
      {selected && showCode && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-bold text-slate-400">픽셀 ID</span>
            <span className="font-mono text-[13px] font-black text-slate-800">{selected.id}</span>
            <CopyBtn text={selected.id} label="ID 복사" />
            <a
              href={eventsManagerUrl(selected.id)}
              target="_blank"
              rel="noreferrer"
              className="ml-auto inline-flex items-center gap-1 text-[12px] font-black text-slate-500 hover:text-slate-700"
            >
              이벤트 관리자 <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <p className="text-[12px] font-bold text-slate-500 leading-relaxed break-keep">
            쇼핑몰(카페24 · 아임웹 등)의 Meta 픽셀 연동 메뉴에 이 ID 를 넣거나 골라 주세요. 픽셀 메뉴가 없는 사이트는 아래 설치 코드를
            모든 페이지의 &lt;head&gt; 에 넣으면 돼요.
          </p>
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-black text-slate-500">설치 코드</span>
              <CopyBtn text={pixelBaseCode(selected.id)} label="코드 복사" />
            </div>
            <pre className="mt-1 max-h-32 overflow-auto rounded-xl bg-slate-900 text-slate-100 text-[12px] leading-relaxed p-3 whitespace-pre-wrap break-all">
              {pixelBaseCode(selected.id)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
