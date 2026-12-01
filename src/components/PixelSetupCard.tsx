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
  { key: 'godomall', label: '고도몰' },
  { key: 'sixshop', label: '식스샵' },
  { key: 'shopify', label: 'Shopify' },
  { key: 'code', label: '그 외 · 직접 만든 사이트' },
] as const;
type PlatformKey = (typeof PLATFORMS)[number]['key'];

const purchaseSnippet = `<script>
  fbq('track', 'Purchase', { value: 결제금액, currency: 'KRW' });
</script>`;

/** 쇼핑몰별 설치 안내. 광고 만들기 창의 데이터 세트 칸에서도 같은 안내를 쓴다. */
export function PixelInstallGuide({
  pixelId,
  platform: fixedPlatform,
  businessName = '',
}: {
  pixelId: string;
  /** 픽셀을 가진 Meta 비즈니스 이름. Meta 로그인으로 연결하는 쇼핑몰에서 "이 비즈니스를 고르세요"로 쓴다. */
  businessName?: string;
  /** 정해 두면 탭 없이 그 쇼핑몰 안내만 보인다(설정 창에서 쇼핑몰을 먼저 고른 경우). */
  platform?: PlatformKey;
}) {
  const [picked, setPicked] = useState<PlatformKey>('cafe24');
  const platform = fixedPlatform || picked;
  const setPlatform = setPicked;
  const step = (n: number, body: ReactNode) => (
    <li className="flex gap-2">
      <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[11px] font-black flex items-center justify-center flex-shrink-0 mt-px">{n}</span>
      <span className="min-w-0 text-[12.5px] font-medium text-slate-600 leading-relaxed break-keep">{body}</span>
    </li>
  );
  const b = (t: string) => <b className="font-black text-slate-800">{t}</b>;
  // Meta 로그인 연결(FBE)은 비즈니스를 먼저 고르고 그 안의 픽셀을 고른다. 비즈니스를 잘못 고르면 이 픽셀이 목록에 없다.
  const pickBiz = businessName ? <>비즈니스는 {b(businessName)}를 고르고, </> : null;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      {!fixedPlatform && <div className="flex gap-1.5 overflow-x-auto pb-0.5">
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
      </div>}

      <ol className={`${fixedPlatform ? '' : 'mt-3 '}space-y-2`}>
        {platform === 'cafe24' && (
          <>
            {step(1, <>카페24 관리자 왼쪽 메뉴에서 {b('판매 채널 → 페이스북 → 픽셀 설정')}으로 들어가요.</>)}
            {step(2, <>사용여부를 {b('사용함')}으로 바꾸고, 페이스북 픽셀ID 칸에 {b(pixelId)}를 붙여 넣어요.</>)}
            {step(3, <>{b('설정')}을 누르면 끝이에요. 상품 보기 · 장바구니 · 구매(결제 금액 포함)가 자동으로 잡혀요.</>)}
            {step(4, <>네이버페이 구매 버튼을 쓰고 있다면 옵션의 {b('네이버페이 구매버튼 성과 측정')}도 체크해 주세요.</>)}
          </>
        )}
        {platform === 'imweb' && (
          <>
            {step(1, <>아임웹 관리자에서 {b('마케팅 관리 → 페이스북 마케팅(FBE)')}으로 들어가 {b('시작하기')}를 눌러요.</>)}
            {step(2, <>Meta 계정으로 로그인하고 안내에 따라 {b('계속')}을 눌러요.</>)}
            {step(3, <>{pickBiz}픽셀(데이터 세트)을 고르는 단계에서 {b(pixelId)}를 골라요. 새로 만들지 않아도 돼요.</>)}
            {step(4, <>연동이 끝나면 구매 · 장바구니 · 결제가 자동으로 잡혀요.</>)}
          </>
        )}
        {platform === 'godomall' && (
          <>
            {step(1, <>고도몰 관리자에서 {b('마케팅 → SNS/바이럴 광고 → 페이스북 광고 설정')}으로 들어가요.</>)}
            {step(2, <>안내에 따라 Meta 계정으로 로그인하고 연결을 진행해요.</>)}
            {step(3, <>{pickBiz}픽셀을 고르는 단계에서 {b(pixelId)}를 골라요. 연결이 끝나면 픽셀이 자동으로 설치돼요.</>)}
            {step(4, <>예전에 픽셀 코드를 직접 넣어 둔 적이 있다면 지워 주세요. 구매가 두 번 잡힐 수 있어요.</>)}
          </>
        )}
        {platform === 'sixshop' && (
          <>
            {step(1, <>식스샵 관리자에서 {b('관리하기 → 애드온')}으로 들어가 {b('페이스북 픽셀')}을 설치해요.</>)}
            {step(2, <>픽셀 ID 칸에 {b(pixelId)}를 붙여 넣고 저장해요.</>)}
          </>
        )}
        {platform === 'shopify' && (
          <>
            {step(1, <>Shopify 관리자에서 {b('Facebook & Instagram')} 앱을 설치해요.</>)}
            {step(2, <>Meta 계정을 연결하고, {pickBiz}픽셀(데이터 세트)을 고르는 단계에서 {b(pixelId)}를 골라요.</>)}
          </>
        )}
        {platform === 'code' && (
          <>
            {step(1, <>쇼핑몰 관리자에 {b('페이스북 픽셀')} 또는 {b('Meta 픽셀')} 메뉴가 있으면, 그 칸에 {b(pixelId)}만 넣으면 돼요. 가장 간단해요.</>)}
            {step(2, <>그런 메뉴가 없으면 아래 {b('기본 코드')}를 모든 페이지의 {b('<head>')} 안에 넣고, 결제 완료 페이지에 {b('구매 코드')}를 더 넣어요. 사이트 제작을 맡긴 곳에 두 코드를 그대로 전달하면 돼요.</>)}
          </>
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
              <span className="text-[12px] font-black text-slate-500">구매 코드 (결제 완료 페이지)</span>
              <CopyButton text={purchaseSnippet} label="코드 복사" />
            </div>
            <pre className="mt-1 overflow-auto rounded-xl bg-slate-900 text-slate-100 text-[12px] leading-relaxed p-3 whitespace-pre-wrap break-all">
              {purchaseSnippet}
            </pre>
          </div>
        </div>
      )}

      <p className="mt-3 text-[12px] font-bold text-slate-400 leading-relaxed break-keep">
        쇼핑몰 화면의 메뉴 이름은 업데이트로 조금 다를 수 있어요.
      </p>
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

const PLATFORM_CARDS: { key: PlatformKey; label: string; sub: string }[] = [
  { key: 'cafe24', label: '카페24', sub: '번호만 붙여 넣기 · 1분' },
  { key: 'imweb', label: '아임웹', sub: 'Meta 로그인으로 연결 · 3분' },
  { key: 'godomall', label: '고도몰', sub: 'Meta 로그인으로 연결 · 3분' },
  { key: 'sixshop', label: '식스샵', sub: '번호만 붙여 넣기 · 1분' },
  { key: 'shopify', label: 'Shopify', sub: '앱으로 연결 · 3분' },
  { key: 'code', label: '그 외 · 직접 만든 사이트', sub: '메뉴가 없으면 코드 넣기' },
];

const platformKey = (username: string) => `picks_pixel_platform_${username}`;
const readPlatform = (username: string): PlatformKey | '' => {
  try {
    const v = localStorage.getItem(platformKey(username)) || '';
    return PLATFORM_CARDS.some((p) => p.key === v) ? (v as PlatformKey) : '';
  } catch {
    return '';
  }
};
const savePlatform = (username: string, v: PlatformKey) => {
  try {
    localStorage.setItem(platformKey(username), v);
  } catch {
    // 고른 쇼핑몰은 편의용 기억이다. 저장하지 못하면 다음에 다시 고르면 된다.
  }
};

type WizardStep = 'intro' | 'create' | 'install' | 'verify';
/** Meta 로그인 → 비즈니스 → 픽셀 순서로 고르는 쇼핑몰(FBE). 번호를 붙여 넣는 쇼핑몰은 소유 비즈니스와 상관없다. */
const LOGIN_PLATFORMS = new Set<string>(['imweb', 'godomall', 'shopify']);
const STEP_ORDER: WizardStep[] = ['intro', 'create', 'install', 'verify'];
const STEP_LABEL: Record<string, string> = { intro: '쇼핑몰 고르기', create: '픽셀 만들기', install: '쇼핑몰에 연결', verify: '연결 확인' };

/**
 * Meta 광고현황의 '구매 추적(픽셀)'.
 *
 * 화면 맨 위에는 한 줄짜리 상태 카드만 둔다(지금 몇 단계인지 + 이어서 하기). 실제 설정은 누르면 뜨는
 * 단계별 창에서 한 번에 한 가지씩 한다 — 판매처 고르기 → 픽셀 만들기 → 쇼핑몰에 연결 → 연결 확인.
 * 한 화면에 모든 안내를 늘어놓았더니 "무엇부터 해야 하는지" 가 보이지 않았다.
 */
export default function PixelSetupCard({
  username,
  adAccountId,
  brandName,
  metaUserName = '',
}: {
  username: string;
  adAccountId: string;
  brandName: string;
  /** 픽스폴리오에 Meta 를 연동한 사람 이름. 쇼핑몰에서 Meta 로그인할 때 같은 계정을 쓰라고 안내한다. */
  metaUserName?: string;
}) {
  const [pixels, setPixels] = useState<MetaPixel[]>([]);
  const [pixelId, setPixelId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [counts, setCounts] = useState<{ pageView: number; purchase: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<WizardStep>('intro');
  const [platform, setPlatformState] = useState<PlatformKey | ''>(() => readPlatform(username));
  const [reload, setReload] = useState(0);

  const choosePlatform = (v: PlatformKey) => {
    setPlatformState(v);
    savePlatform(username, v);
  };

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

  const check = useCallback(async () => {
    if (!pixelId) {
      setCounts(null);
      return;
    }
    setChecking(true);
    const [list, res] = await Promise.all([
      fetchMetaPixels(username, adAccountId),
      fetchMetaPixelStats(username, adAccountId, pixelId, 28),
    ]);
    setChecking(false);
    if (list.ok) setPixels(list.pixels);
    if (!res.ok) {
      setCounts(null);
      return;
    }
    const count = (name: string) => res.events.find((e) => e.event === name)?.count || 0;
    setCounts({ pageView: count('PageView'), purchase: count('Purchase') });
  }, [username, adAccountId, pixelId]);

  useEffect(() => {
    void check();
    // 픽셀이 바뀌거나 처음 열 때만 읽는다. 다시 확인은 버튼으로.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixelId, reload]);

  const selected = pixels.find((p) => p.id === pixelId) || null;
  const visited = !!(counts?.pageView || selected?.lastFiredTime);
  const purchased = !!counts?.purchase;
  const stage: 'none' | 'created' | 'installed' | 'purchase' = !selected
    ? 'none'
    : purchased
      ? 'purchase'
      : visited
        ? 'installed'
        : 'created';

  const openWizard = () => {
    setCreateError('');
    setStep(stage === 'none' ? 'intro' : stage === 'created' ? (platform ? 'install' : 'intro') : 'verify');
    setOpen(true);
  };

  const create = async () => {
    setCreating(true);
    setCreateError('');
    const res = await createMetaPixel(username, adAccountId, `${brandName || username} 픽셀`);
    setCreating(false);
    if (!res.ok) {
      if (res.code === 'pixel_exists') {
        // 계정당 하나라 이미 있다. 목록을 다시 읽어 그 픽셀로 이어 간다.
        setCreateError(res.error);
        setReload((n) => n + 1);
        return;
      }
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
    setStep('install');
  };

  // ------------------------------------------------------------------ 상단 한 줄 카드
  let card: ReactNode;
  if (loading) {
    card = (
      <div className="mb-3 rounded-2xl border border-slate-100 bg-white px-4 py-3 flex items-center gap-2 text-[12.5px] font-bold text-slate-400">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> 구매 추적(픽셀) 상태를 확인하는 중…
      </div>
    );
  } else if (loadError) {
    card = (
      <div className="mb-3 rounded-2xl border border-slate-100 bg-white px-4 py-3 flex items-center justify-between gap-2">
        <p className="text-[12.5px] font-bold text-slate-500 min-w-0">{`픽셀 정보를 불러오지 못했어요. ${loadError}`}</p>
        <button type="button" onClick={() => setReload((n) => n + 1)} className="text-[12.5px] font-black text-blue-600 flex-shrink-0">
          다시 시도
        </button>
      </div>
    );
  } else if (stage === 'purchase') {
    card = (
      <div className="mb-3 rounded-2xl border border-emerald-100 bg-emerald-50/60 px-4 py-2.5 flex items-center justify-between gap-2">
        <p className="text-[12.5px] font-black text-emerald-700 min-w-0 truncate">
          {`구매 추적 연결됨 · 최근 28일 구매 ${counts?.purchase.toLocaleString()}건이 픽셀로 들어왔어요`}
        </p>
        <button type="button" onClick={openWizard} className="text-[12.5px] font-black text-emerald-700 flex-shrink-0">
          자세히
        </button>
      </div>
    );
  } else {
    const done = stage === 'none' ? 0 : stage === 'created' ? 1 : 2;
    card = (
      <div className="mb-3 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-white px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-black text-slate-900">
            {stage === 'none' ? '🛒 구매 · ROAS 를 보려면 픽셀을 연결해 주세요' : `🛒 픽셀 연결 중 · ${done + 1}/3 단계`}
          </p>
          <p className="text-[12.5px] font-medium text-slate-500 mt-0.5 break-keep">
            {stage === 'none'
              ? '픽셀은 쇼핑몰에서 구매가 일어나면 Meta 에 알려 주는 장치예요. 연결하면 광고마다 몇 건이 팔렸는지 여기서 볼 수 있어요. 약 5분이면 돼요.'
              : stage === 'created'
                ? '픽셀은 만들어 뒀어요. 이제 쇼핑몰에 연결하면 돼요.'
                : '쇼핑몰 방문은 잡히고 있어요. 첫 구매가 들어오면 연결이 끝나요.'}
          </p>
        </div>
        <button
          type="button"
          onClick={openWizard}
          className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-black flex-shrink-0"
        >
          {stage === 'none' ? '픽셀 연결하기' : '이어서 하기'}
        </button>
      </div>
    );
  }

  // ------------------------------------------------------------------ 단계별 설정 창
  const stepIndex = STEP_ORDER.indexOf(step);
  const primaryBtn = 'px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-black disabled:opacity-40';
  const ghostBtn = 'px-4 py-2.5 rounded-xl border border-slate-200 text-[13px] font-black text-slate-500 hover:bg-slate-50';

  const wizard = open && (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setOpen(false)}>
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="픽셀 연결하기"
      >
        <div className="sticky top-0 bg-white px-5 pt-5 pb-3 border-b border-slate-100 z-10">
          <div className="flex items-center justify-between">
            <p className="text-[16px] font-black text-slate-900">픽셀 연결하기</p>
            <button type="button" onClick={() => setOpen(false)} className="w-9 h-9 -mr-2 rounded-full text-slate-400 hover:bg-slate-100 text-lg font-black" aria-label="닫기">
              ×
            </button>
          </div>
          {(
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {STEP_ORDER.map((k, i) => (
                <div key={k}>
                  <div className={`h-1.5 rounded-full ${i <= stepIndex ? 'bg-blue-600' : 'bg-slate-100'}`} />
                  <p className={`mt-1 text-[11.5px] font-black ${i === stepIndex ? 'text-blue-600' : 'text-slate-400'}`}>{`${i + 1}. ${STEP_LABEL[k]}`}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-5 space-y-4">
          {step === 'intro' && (
            <>
              <div className="rounded-2xl bg-slate-50 p-4">
                <p className="text-[13px] font-black text-slate-800">픽셀이 하는 일</p>
                <div className="mt-3 grid grid-cols-4 gap-1 text-center">
                  {[
                    ['👀', '광고를 보고'],
                    ['🛒', '쇼핑몰에서 구매'],
                    ['📡', '픽셀이 Meta 에 알림'],
                    ['📊', '여기서 구매 · ROAS 확인'],
                  ].map(([icon, text], i) => (
                    <div key={text} className="relative">
                      <div className="text-2xl">{icon}</div>
                      <p className="mt-1 text-[11.5px] font-bold text-slate-500 leading-snug break-keep">{text}</p>
                      {i < 3 && <span className="absolute top-2 -right-1 text-slate-300 font-black">›</span>}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-[14px] font-black text-slate-900">어떤 쇼핑몰을 쓰고 있나요?</p>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PLATFORM_CARDS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => choosePlatform(p.key)}
                      className={`text-left rounded-xl border-2 px-3.5 py-3 transition-colors ${
                        platform === p.key ? 'border-blue-600 bg-blue-50' : 'border-slate-100 hover:border-slate-200'
                      }`}
                    >
                      <p className="text-[13.5px] font-black text-slate-900">{p.label}</p>
                      <p className="text-[12px] font-bold mt-0.5 text-slate-400">{p.sub}</p>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!platform}
                  onClick={() => setStep(selected ? 'install' : 'create')}
                  className={primaryBtn}
                >
                  다음
                </button>
              </div>
            </>
          )}

          {step === 'create' && (
            <>
              <div>
                <p className="text-[15px] font-black text-slate-900">픽셀을 만들어요</p>
                <p className="mt-1 text-[12.5px] font-medium text-slate-500 leading-relaxed break-keep">
                  버튼을 누르면 지금 연동한 Meta 광고 계정에 픽셀이 생기고 바로 연결돼요. Meta 사이트에 따로 들어갈 필요 없어요.
                </p>
              </div>
              {pixels.length > 0 ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                  <p className="text-[13px] font-black text-emerald-700">이미 만들어 둔 픽셀이 있어요</p>
                  {pixels.length > 1 ? (
                    <div className="relative mt-2">
                      <select
                        value={pixelId}
                        onChange={(e) => setPixelId(e.target.value)}
                        aria-label="픽셀"
                        className="w-full appearance-none pl-3 pr-8 py-2 rounded-lg border border-slate-200 bg-white text-[13px] font-bold text-slate-800"
                      >
                        {pixels.map((p) => (
                          <option key={p.id} value={p.id}>{`${p.name} · ${p.id}`}</option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  ) : (
                    <p className="mt-1 text-[12.5px] font-bold text-slate-600">{`${selected?.name} · ID ${pixelId}`}</p>
                  )}
                  <p className="mt-2 text-[12px] font-bold text-slate-500">이 픽셀로 이어서 연결하면 돼요.</p>
                </div>
              ) : (
                <div className="rounded-2xl border-2 border-dashed border-blue-200 bg-blue-50/50 p-5 text-center">
                  <p className="text-[13px] font-bold text-slate-600">{`"${brandName || username} 픽셀" 이름으로 만들어요`}</p>
                  <button type="button" onClick={() => void create()} disabled={creating} className={`${primaryBtn} mt-3 inline-flex items-center gap-1.5`}>
                    {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                    {creating ? '만드는 중…' : '픽셀 만들기'}
                  </button>
                </div>
              )}
              {createError && <p className="text-[12.5px] font-bold text-rose-600">{createError}</p>}
              <div className="flex justify-between">
                <button type="button" onClick={() => setStep('intro')} className={ghostBtn}>
                  이전
                </button>
                <button type="button" disabled={!selected} onClick={() => setStep('install')} className={primaryBtn}>
                  다음
                </button>
              </div>
            </>
          )}

          {step === 'install' && selected && platform && (
            <>
              <div>
                <p className="text-[15px] font-black text-slate-900">{`${PLATFORM_CARDS.find((p) => p.key === platform)?.label}에 픽셀을 연결해요`}</p>
                <p className="mt-1 text-[12.5px] font-medium text-slate-500 leading-relaxed break-keep">
                  쇼핑몰 관리자 화면을 새 창으로 열어 두고 아래 순서대로 따라 하세요. 번호를 넣거나 고르라고 나오면 이 번호를 쓰면 돼요.
                </p>
              </div>
              <div className="rounded-2xl bg-slate-900 text-white px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11.5px] font-black text-slate-400">내 픽셀 번호</p>
                  <p className="font-mono text-[17px] font-black tracking-wide truncate">{selected.id}</p>
                  <p className="text-[11.5px] font-bold text-slate-400 truncate">{selected.name}</p>
                </div>
                <CopyButton text={selected.id} label="번호 복사" />
              </div>
              {LOGIN_PLATFORMS.has(platform) && (
                selected.ownerBusinessName ? (
                  <div className="rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-3">
                    <p className="text-[13px] font-black text-blue-800">Meta 로그인할 때 이렇게 고르세요</p>
                    <ul className="mt-1.5 space-y-1 text-[12.5px] font-bold text-blue-700/90">
                      {metaUserName && <li>{`· 로그인 계정: ${metaUserName} (픽스폴리오에 연동한 계정)`}</li>}
                      <li>{`· 비즈니스: ${selected.ownerBusinessName}`}</li>
                      <li>{`· 픽셀(데이터 세트): ${selected.name} · ${selected.id}`}</li>
                    </ul>
                    <p className="mt-1.5 text-[12px] font-bold text-blue-600/80 break-keep">
                      다른 계정으로 로그인하거나 다른 비즈니스를 고르면 이 픽셀이 목록에 나오지 않아요.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
                    <p className="text-[13px] font-black text-amber-800">이 픽셀은 쇼핑몰 연결 목록에 안 나올 수 있어요</p>
                    <p className="mt-1 text-[12.5px] font-bold text-amber-700 break-keep">
                      비즈니스에 연결되지 않은 개인 광고 계정의 픽셀이라, Meta 로그인 후 비즈니스를 고르는 쇼핑몰 연결 화면에는 보이지 않을 수
                      있어요. 광고현황 위쪽에서 비즈니스에 연결된 광고 계정을 고른 뒤 그 계정의 픽셀로 연결해 주세요.
                    </p>
                  </div>
                )
              )}
              <PixelInstallGuide pixelId={selected.id} platform={platform} businessName={selected.ownerBusinessName || ''} />
              <div className="flex justify-between">
                <button type="button" onClick={() => setStep(pixels.length ? 'intro' : 'create')} className={ghostBtn}>
                  이전
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep('verify');
                    void check();
                  }}
                  className={primaryBtn}
                >
                  연결했어요 · 확인하기
                </button>
              </div>
            </>
          )}

          {step === 'verify' && selected && (
            <>
              <div>
                <p className="text-[15px] font-black text-slate-900">제대로 연결됐는지 확인해요</p>
                <p className="mt-1 text-[12.5px] font-medium text-slate-500 leading-relaxed break-keep">
                  Meta 에 신호가 들어왔는지 바로 확인해요. 연결 직후에는 반영까지 몇 분에서 길게는 몇십 분 걸릴 수 있어요.
                </p>
              </div>
              {[
                {
                  ok: visited,
                  title: '쇼핑몰 방문 신호',
                  okText: selected.lastFiredTime ? `들어오고 있어요 · 마지막 신호 ${firedLabel(selected.lastFiredTime)}` : '들어오고 있어요',
                  waitText: '쇼핑몰 첫 화면을 새 창에서 한 번 열어 본 뒤 다시 확인해 주세요.',
                },
                {
                  ok: purchased,
                  title: '구매 신호',
                  okText: `최근 28일 ${counts?.purchase.toLocaleString()}건이 들어왔어요`,
                  waitText: '테스트로 주문을 한 번 하거나 첫 실제 주문이 들어오면 확인돼요. 주문은 바로 취소해도 괜찮아요.',
                },
              ].map((row) => (
                <div key={row.title} className={`rounded-2xl border px-4 py-3.5 flex gap-3 ${row.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'}`}>
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${row.ok ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                    {row.ok ? <Check className="w-4 h-4" /> : checking ? <Loader2 className="w-4 h-4 animate-spin" /> : '…'}
                  </span>
                  <div className="min-w-0">
                    <p className={`text-[13.5px] font-black ${row.ok ? 'text-emerald-700' : 'text-slate-800'}`}>{row.title}</p>
                    <p className="text-[12.5px] font-medium text-slate-500 mt-0.5 break-keep">{row.ok ? row.okText : row.waitText}</p>
                  </div>
                </div>
              ))}
              {visited && purchased ? (
                <div className="rounded-2xl bg-emerald-600 text-white px-4 py-3.5 text-center">
                  <p className="text-[14px] font-black">🎉 연결 완료</p>
                  <p className="text-[12.5px] font-bold text-white/90 mt-0.5">이제 광고현황의 구매 · ROAS 칸에 광고별 판매가 잡혀요.</p>
                </div>
              ) : (
                <p className="text-[12px] font-bold text-slate-400 break-keep">
                  창을 닫아도 괜찮아요. 위쪽 카드의 "이어서 하기"로 언제든 다시 확인할 수 있어요.
                </p>
              )}
              <div className="flex flex-wrap justify-between gap-2">
                <div className="flex gap-2">
                  <button type="button" onClick={() => setStep(platform ? 'install' : 'intro')} className={ghostBtn}>
                    연결 방법 다시 보기
                  </button>
                  <a href={eventsManagerUrl(selected.id)} target="_blank" rel="noreferrer" className={`${ghostBtn} inline-flex items-center gap-1`}>
                    Meta 에서 보기 <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <div className="flex gap-2">
                  {!(visited && purchased) && (
                    <button type="button" onClick={() => void check()} disabled={checking} className={`${ghostBtn} inline-flex items-center gap-1`}>
                      <RotateCcw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} /> 다시 확인
                    </button>
                  )}
                  <button type="button" onClick={() => setOpen(false)} className={primaryBtn}>
                    {visited && purchased ? '완료' : '닫기'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {card}
      {wizard}
    </>
  );
}
