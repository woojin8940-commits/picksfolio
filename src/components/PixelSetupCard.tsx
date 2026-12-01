import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Loader2, RotateCcw } from 'lucide-react';
import {
  MetaPixel,
  createMetaPixel,
  eventsManagerUrl,
  fetchMetaPixelStats,
  fetchMetaPixels,
} from '../utils/metaAdsApi';

/**
 * Meta 광고현황의 '구매 추적(픽셀)' 카드.
 *
 * 구매 · ROAS 는 브랜드 사이트에 심은 픽셀이 Meta 에 보낸 구매 이벤트로만 잡힌다. 그 픽셀을
 * 광고 만들기 창 안쪽(데이터 세트 칸)이나 접힌 심화 분석에서만 만들 수 있어서, 브랜드는 픽셀이
 * 없다는 사실도, 만드는 방법도 모른 채 "구매 0"만 보게 됐다. 이 카드는 광고현황 맨 위에서
 *   1) 픽셀을 한 번에 만들고(광고 계정에 바로 연결된다)
 *   2) 쇼핑몰별로 어디에 넣는지 안내하고
 *   3) 사이트 신호(PageView) · 구매(Purchase)가 실제로 들어오는지 확인해 준다.
 * 모두 끝나면 한 줄로 접힌다.
 */

/** 메타 픽셀 기본 코드. 브랜드 웹사이트의 <head> 에 넣으면 페이지 조회가 들어온다. */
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

type Stage = 'none' | 'created' | 'installed' | 'purchase';

function CopyButton({ text, label = '복사' }: { text: string; label?: string }) {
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

const PLATFORMS = [
  { key: 'cafe24', label: '카페24' },
  { key: 'imweb', label: '아임웹' },
  { key: 'shopify', label: 'Shopify' },
  { key: 'code', label: '직접 만든 사이트' },
  { key: 'naver', label: '스마트스토어' },
] as const;
type PlatformKey = (typeof PLATFORMS)[number]['key'];

const purchaseSnippet = `<script>
  fbq('track', 'Purchase', { value: 결제금액, currency: 'KRW' });
</script>`;

/** 쇼핑몰별 설치 안내. 광고 만들기 창의 데이터 세트 칸에서도 같은 안내를 쓴다. */
export function PixelInstallGuide({ pixelId }: { pixelId: string }) {
  const [platform, setPlatform] = useState<PlatformKey>('cafe24');
  const step = (n: number, body: ReactNode) => (
    <li className="flex gap-2">
      <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[11px] font-black flex items-center justify-center flex-shrink-0 mt-px">{n}</span>
      <span className="min-w-0 text-[12.5px] font-medium text-slate-600 leading-relaxed break-keep">{body}</span>
    </li>
  );
  const b = (t: string) => <b className="font-black text-slate-800">{t}</b>;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
        {PLATFORMS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPlatform(p.key)}
            className={`px-2.5 py-1.5 rounded-lg text-[12.5px] font-black whitespace-nowrap ${
              platform === p.key ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <ol className="mt-3 space-y-2">
        {platform === 'cafe24' && (
          <>
            {step(1, <>카페24 관리자에서 {b('판매 채널 → 페이스북 → 페이스북 채널')}로 들어가 페이스북 채널 앱을 설치하고 실행해요.</>)}
            {step(2, <>{b('시작하기')}를 누르고 Meta 계정으로 로그인한 뒤, 비즈니스 · 페이스북 페이지 · 인스타그램 계정을 차례로 골라요.</>)}
            {step(3, <>데이터 세트(픽셀)를 고르는 단계에서 {b(`ID ${pixelId}`)} 픽셀을 선택해요. 새로 만들지 말고 이 픽셀을 골라야 픽스폴리오에서 성과가 이어져요.</>)}
            {step(4, <>마지막 단계의 {b('자동 고급 매칭')}은 켜 두세요. 구매가 더 정확하게 잡혀요.</>)}
          </>
        )}
        {platform === 'imweb' && (
          <>
            {step(1, <>아임웹 관리자에서 {b('마케팅 관리 → 페이스북 마케팅(FBE)')}으로 들어가 {b('시작하기')}를 눌러요.</>)}
            {step(2, <>Meta 계정으로 로그인하고 요청 권한을 확인한 뒤 계속 진행해요.</>)}
            {step(3, <>데이터 세트(픽셀)를 고르는 단계가 나오면 {b(`ID ${pixelId}`)} 픽셀을 선택해요.</>)}
            {step(4, <>연동이 끝나면 구매 · 장바구니 · 결제 이벤트가 자동으로 보내져요.</>)}
          </>
        )}
        {platform === 'shopify' && (
          <>
            {step(1, <>Shopify 관리자에서 {b('Facebook & Instagram')} 앱(판매 채널)을 설치해요.</>)}
            {step(2, <>Meta 계정을 연결하고, 데이터 공유 설정에서 {b(`ID ${pixelId}`)} 픽셀을 선택해요.</>)}
            {step(3, <>데이터 공유 수준은 {b('최대')}로 두면 구매 이벤트가 서버에서도 함께 보내져요.</>)}
          </>
        )}
        {platform === 'code' && (
          <>
            {step(1, <>아래 {b('기본 코드')}를 사이트 모든 페이지의 {b('<head>')} 안에 붙여 넣어요. 방문(PageView)이 잡히기 시작해요.</>)}
            {step(2, <>결제 완료 페이지에 {b('구매 이벤트')} 코드를 더 넣고, 결제금액 자리에 실제 주문 금액이 들어가게 해 주세요. 금액이 빠지면 구매 수는 잡혀도 ROAS 가 0으로 나와요.</>)}
            {step(3, <>사이트 개발을 맡긴 곳이 있다면 이 두 코드를 그대로 전달하면 돼요.</>)}
          </>
        )}
        {platform === 'naver' && (
          <li className="text-[12.5px] font-medium text-slate-600 leading-relaxed break-keep">
            네이버 스마트스토어에는 Meta 픽셀을 설치할 수 없어요. 스마트스토어 주문은 Meta 광고현황의 구매로 잡히지 않아요.
            자사몰(카페24 · 아임웹 · Shopify 등)로 연결하는 광고에서만 구매와 ROAS 를 볼 수 있어요.
          </li>
        )}
      </ol>

      {platform === 'code' && (
        <div className="mt-3 space-y-2.5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-black text-slate-500">기본 코드</span>
              <CopyButton text={pixelBaseCode(pixelId)} label="코드 복사" />
            </div>
            <pre className="mt-1 max-h-36 overflow-auto rounded-xl bg-slate-900 text-slate-100 text-[12px] leading-relaxed p-3 whitespace-pre-wrap break-all">
              {pixelBaseCode(pixelId)}
            </pre>
          </div>
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-black text-slate-500">구매 이벤트 (결제 완료 페이지)</span>
              <CopyButton text={purchaseSnippet} label="코드 복사" />
            </div>
            <pre className="mt-1 overflow-auto rounded-xl bg-slate-900 text-slate-100 text-[12px] leading-relaxed p-3 whitespace-pre-wrap break-all">
              {purchaseSnippet}
            </pre>
          </div>
        </div>
      )}

      {platform !== 'naver' && (
        <p className="mt-3 text-[12px] font-bold text-slate-400 leading-relaxed break-keep">
          쇼핑몰 화면의 메뉴 이름은 업데이트로 조금 다를 수 있어요. 설치한 뒤 사이트를 한 번 열고, 테스트로 결제까지 해 본 다음 이 카드의
          새로고침을 누르면 설치 상태가 바뀌어요.
        </p>
      )}
    </div>
  );
}

const firedLabel = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export default function PixelSetupCard({
  username,
  adAccountId,
  brandName,
}: {
  username: string;
  adAccountId: string;
  brandName: string;
}) {
  const [pixels, setPixels] = useState<MetaPixel[]>([]);
  const [pixelId, setPixelId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [counts, setCounts] = useState<{ pageView: number; purchase: number } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError('');
    fetchMetaPixels(username, adAccountId).then((res) => {
      if (!alive) return;
      setLoading(false);
      if (!res.ok) {
        setLoadError(res.error);
        return;
      }
      setPixels(res.pixels);
      setPixelId((prev) => (res.pixels.some((p) => p.id === prev) ? prev : res.pixels[0]?.id || ''));
    });
    return () => {
      alive = false;
    };
  }, [username, adAccountId, reload]);

  const loadStats = useCallback(async () => {
    if (!pixelId) {
      setCounts(null);
      return;
    }
    setStatsLoading(true);
    const res = await fetchMetaPixelStats(username, adAccountId, pixelId, 28);
    setStatsLoading(false);
    if (!res.ok) {
      setCounts(null);
      return;
    }
    const count = (name: string) => res.events.find((e) => e.event === name)?.count || 0;
    setCounts({ pageView: count('PageView'), purchase: count('Purchase') });
  }, [username, adAccountId, pixelId]);

  useEffect(() => {
    void loadStats();
  }, [loadStats, reload]);

  const create = async () => {
    setCreating(true);
    setCreateError('');
    const res = await createMetaPixel(username, adAccountId, `${brandName || username} 픽셀`);
    setCreating(false);
    if (!res.ok) {
      setCreateError(
        res.metaErrorCode === 200 || res.metaErrorCode === 10
          ? '이 광고 계정에 픽셀을 만들 권한이 없어요. Meta 비즈니스 설정에서 광고 계정 관리 권한을 확인해 주세요.'
          : res.error,
      );
      return;
    }
    setPixels((prev) => [...prev, res.pixel]);
    setPixelId(res.pixel.id);
    setCounts({ pageView: 0, purchase: 0 });
    setGuideOpen(true);
    setExpanded(true);
  };

  const selected = pixels.find((p) => p.id === pixelId) || null;
  const stage: Stage = !selected
    ? 'none'
    : counts?.purchase
      ? 'purchase'
      : counts?.pageView || selected.lastFiredTime
        ? 'installed'
        : 'created';

  if (loading) {
    return (
      <div className="mb-3 rounded-2xl border border-slate-100 bg-white px-4 py-3 flex items-center gap-2 text-[12.5px] font-bold text-slate-400">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> 구매 추적(픽셀) 상태를 확인하는 중…
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="mb-3 rounded-2xl border border-slate-100 bg-white px-4 py-3 flex items-center justify-between gap-2">
        <p className="text-[12.5px] font-bold text-slate-500 min-w-0">{`픽셀 정보를 불러오지 못했어요. ${loadError}`}</p>
        <button type="button" onClick={() => setReload((n) => n + 1)} className="text-[12.5px] font-black text-blue-600 flex-shrink-0">
          다시 시도
        </button>
      </div>
    );
  }

  // 구매까지 들어오면 한 줄로 접는다. 매번 보는 카드가 아니다.
  if (stage === 'purchase' && !expanded) {
    return (
      <div className="mb-3 rounded-2xl border border-emerald-100 bg-emerald-50/60 px-4 py-2.5 flex items-center justify-between gap-2">
        <p className="text-[12.5px] font-black text-emerald-700 min-w-0 truncate">
          {`구매 추적 정상 · ${selected?.name || '픽셀'} · 최근 28일 구매 이벤트 ${counts?.purchase.toLocaleString()}건`}
        </p>
        <button type="button" onClick={() => setExpanded(true)} className="text-[12.5px] font-black text-emerald-700 flex-shrink-0">
          자세히
        </button>
      </div>
    );
  }

  const steps: { label: string; done: boolean; hint: string }[] = [
    { label: '픽셀 만들기', done: stage !== 'none', hint: stage !== 'none' ? '이 광고 계정에 연결됐어요' : '픽스폴리오에서 바로 만들 수 있어요' },
    {
      label: '쇼핑몰에 설치',
      done: stage === 'installed' || stage === 'purchase',
      hint: selected?.lastFiredTime ? `마지막 신호 ${firedLabel(selected.lastFiredTime)}` : '아직 사이트에서 신호가 없어요',
    },
    {
      label: '구매 이벤트 확인',
      done: stage === 'purchase',
      hint: counts?.purchase ? `최근 28일 ${counts.purchase.toLocaleString()}건` : '결제 완료 시 구매 이벤트가 아직 없어요',
    },
  ];

  return (
    <div className="mb-3 rounded-2xl border border-blue-100 bg-white shadow-sm overflow-hidden">
      <div className="px-4 py-3.5 bg-gradient-to-r from-blue-50 via-white to-white border-b border-blue-50 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[14px] font-black text-slate-900">구매 추적(픽셀)</p>
          <p className="text-[12.5px] font-medium text-slate-500 mt-0.5 leading-relaxed break-keep">
            선택 사항이에요. 자사몰(카페24 · 아임웹 · Shopify 등)에 Meta 픽셀을 연결하면 광고별 구매 · ROAS 를 볼 수 있어요.
            구매가 한 건이라도 잡히면 광고현황에 구매 · ROAS 칸이 자동으로 생겨요.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {selected && (
            <a
              href={eventsManagerUrl(selected.id)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[12px] font-black text-slate-500 hover:text-slate-700"
            >
              이벤트 관리자 <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setReload((n) => n + 1)}
            className="inline-flex items-center gap-1 text-[12px] font-black text-slate-500 hover:text-slate-700"
          >
            <RotateCcw className={`w-3 h-3 ${statsLoading ? 'animate-spin' : ''}`} /> 새로고침
          </button>
          {stage === 'purchase' && (
            <button type="button" onClick={() => setExpanded(false)} className="text-[12px] font-black text-slate-400 hover:text-slate-600">
              접기
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-3">
        {/* 진행 단계 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {steps.map((s, i) => (
            <div key={s.label} className={`rounded-xl border px-3 py-2.5 ${s.done ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'}`}>
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-black flex items-center justify-center ${
                    s.done ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {s.done ? <Check className="w-3 h-3" /> : i + 1}
                </span>
                <span className={`text-[13px] font-black ${s.done ? 'text-emerald-700' : 'text-slate-800'}`}>{s.label}</span>
              </div>
              <p className="text-[12px] font-bold text-slate-400 mt-1">{s.hint}</p>
            </div>
          ))}
        </div>

        {stage === 'none' ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <button
              type="button"
              onClick={() => void create()}
              disabled={creating}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-black disabled:opacity-50"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {creating ? '만드는 중…' : '픽셀 만들기'}
            </button>
            <p className="text-[12px] font-bold text-slate-400 break-keep">
              {`이 광고 계정에 "${brandName || username} 픽셀"을 만들고 바로 연결해요. 만든 뒤 쇼핑몰에 넣는 방법을 안내해 드려요.`}
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {pixels.length > 1 ? (
              <div className="relative">
                <select
                  value={pixelId}
                  onChange={(e) => setPixelId(e.target.value)}
                  aria-label="픽셀"
                  className="appearance-none pl-3 pr-8 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-bold text-slate-800"
                >
                  {pixels.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            ) : (
              <span className="text-[12.5px] font-black text-slate-800">{selected?.name}</span>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[12px] font-bold text-slate-400">픽셀 ID</span>
              <span className="font-mono text-[12.5px] font-black text-slate-800">{pixelId}</span>
            </span>
            <CopyButton text={pixelId} label="ID 복사" />
            <button
              type="button"
              onClick={() => setGuideOpen((v) => !v)}
              className="ml-auto px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black hover:bg-slate-700"
            >
              {guideOpen ? '설치 방법 닫기' : '쇼핑몰에 설치하는 방법'}
            </button>
          </div>
        )}

        {createError && <p className="text-[12.5px] font-bold text-rose-600">{createError}</p>}

        {stage !== 'none' && guideOpen && <PixelInstallGuide pixelId={pixelId} />}

        {stage === 'installed' && !guideOpen && (
          <p className="text-[12.5px] font-bold text-amber-600 break-keep">
            사이트 방문 신호는 들어오고 있어요. 결제 완료 시 구매 이벤트가 아직 없으니, 테스트로 결제를 해 보거나 쇼핑몰 연동 설정에서
            구매 이벤트가 켜져 있는지 확인해 주세요.
          </p>
        )}
      </div>
    </div>
  );
}
