import React from 'react';
import { Check, Eye, Heart, Lock, MessageCircle } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * 메인 홈(2026-12, 5차) — 국내 서비스(피처링 · 무디 · 태그바이 · 미디언스) 첫 화면을 참고.
 *
 * 공통점: 브랜드 색을 크게 쓴 첫 화면, 실제 제품 화면처럼 보이는 미리보기, 기능은 줄 단위로 또렷하게.
 * 픽스폴리오는 파랑 · 남색으로, 첫 화면에 랭킹 · 콘텐츠 · 캠페인 화면을 겹쳐 보여 준다.
 * 미리보기의 아이디는 가린 예시(실제 인플루언서 아님), 썸네일은 멤버십 전처럼 흐리게 — 실제 랭킹 데이터는 노출하지 않는다.
 */

interface Props {
  onBrandSignup: () => void;
  onBrandLogin: () => void;
  onCreatorSignup: () => void;
}

const BLUE = '#2563EB';
const NAVY = '#0F1B33';
const INK = '#111A2E';
const MUTED = '#5B6680';
const LINE = '#E5E9F1';
const PANEL = '#F4F6FA';

/** 흐린 썸네일(멤버십 전 화면처럼). */
const Blur: React.FC<{ seed: number; className?: string }> = ({ seed, className = '' }) => {
  const sets = [
    ['#F5C9B8', '#E9A99A', '#FBE6DA'],
    ['#C9D5F0', '#9FB3E3', '#E7ECF8'],
    ['#D9CBEA', '#B9A4D8', '#F0E9F7'],
    ['#C8E2DC', '#94C6BA', '#E6F2EF'],
    ['#F1DDB5', '#E2C07F', '#FAF1DF'],
    ['#E7C5D3', '#D29AB2', '#F6E6ED'],
  ];
  const [a, b, c] = sets[seed % sets.length];
  return (
    <span
      className={`block ${className}`}
      style={{ background: `radial-gradient(60% 50% at 35% 35%, ${c} 0%, transparent 70%), radial-gradient(70% 60% at 70% 75%, ${b} 0%, transparent 70%), ${a}` }}
    />
  );
};

const fmt = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}만` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}천` : String(n));

/** 첫 화면 오른쪽: 인플루언서 랭킹 창. */
const HeroProduct: React.FC<{ en: boolean }> = ({ en }) => {
  const rows = [
    { h: 'ha***_log', tag: en ? 'Skincare' : '스킨케어', f: 84200, v: 126000, c: 412, move: '▲2' },
    { h: 'mi***.daily', tag: en ? 'Makeup' : '메이크업', f: 61500, v: 98000, c: 377, move: 'NEW' },
    { h: 'so***room', tag: en ? 'Skincare' : '스킨케어', f: 92300, v: 87000, c: 301, move: '▲1' },
    { h: 'yu***_beauty', tag: en ? 'Pharmacist' : '약사', f: 47800, v: 71000, c: 288, move: '▼1' },
    { h: 'da***ing', tag: en ? 'Haircare' : '헤어', f: 55100, v: 64000, c: 254, move: '-' },
  ];
  return (
    <div>
      <div className="overflow-hidden rounded-2xl border bg-white text-left shadow-[0_24px_60px_-28px_rgba(15,27,51,0.28)]" style={{ color: INK, borderColor: LINE }}>
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: LINE }}>
          <span className="text-[15px] font-bold">{en ? 'Influencer ranking' : '인플루언서 랭킹'}</span>
          <span className="text-[11px]" style={{ color: MUTED }}>{en ? 'Korea · Beauty · Micro' : '한국 · 뷰티 · 마이크로'}</span>
        </div>
        <div className="flex gap-1 border-b px-5 py-2.5 text-[12px]" style={{ borderColor: LINE }}>
          {(en ? ['Overall', 'Views', 'Comments'] : ['종합', '조회수순', '댓글순']).map((t, i) => (
            <span key={t} className="rounded-md px-2.5 py-1" style={i === 0 ? { background: INK, color: '#fff', fontWeight: 600 } : { color: MUTED }}>{t}</span>
          ))}
        </div>
        <div className="grid grid-cols-[28px_1fr_64px_64px_52px] gap-2 px-5 pb-1 pt-3 text-[11px] sm:grid-cols-[28px_1fr_70px_74px_60px]" style={{ color: MUTED }}>
          <span />
          <span>{en ? 'Creator' : '인플루언서'}</span>
          <span className="text-right">{en ? 'Followers' : '팔로워'}</span>
          <span className="text-right">{en ? 'Avg views' : '평균 조회수'}</span>
          <span className="text-right">{en ? 'Comments' : '평균 댓글'}</span>
        </div>
        <ul>
          {rows.map((r, i) => (
            <li key={r.h} className="grid grid-cols-[28px_1fr_64px_64px_52px] items-center gap-2 border-t px-5 py-2.5 text-[13px] sm:grid-cols-[28px_1fr_70px_74px_60px]" style={{ borderColor: LINE }}>
              <span className="flex flex-col items-center leading-none">
                <span className="font-bold tabular-nums" style={{ color: i < 3 ? BLUE : INK }}>{i + 1}</span>
                <span className="mt-1 text-[9px] font-semibold" style={{ color: r.move === 'NEW' ? '#059669' : r.move.startsWith('▲') ? '#E11D48' : r.move.startsWith('▼') ? BLUE : '#A0A9BB' }}>{r.move}</span>
              </span>
              <span className="flex min-w-0 items-center gap-2.5">
                <Blur seed={i} className="h-8 w-8 shrink-0 rounded-full" />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{r.h}</span>
                  <span className="mt-0.5 inline-block rounded px-1.5 py-px text-[10px] font-semibold" style={{ background: '#EEF2FF', color: BLUE }}>{r.tag}</span>
                </span>
              </span>
              <span className="text-right tabular-nums">{fmt(r.f)}</span>
              <span className="text-right font-semibold tabular-nums">{fmt(r.v)}</span>
              <span className="text-right tabular-nums">{r.c}</span>
            </li>
          ))}
        </ul>
      </div>

    </div>
  );
};

/** 첫 화면 아래: 콘텐츠 랭킹(크게, 여러 편). */
const ContentStrip: React.FC<{ en: boolean }> = ({ en }) => {
  const items = [
    { v: 482000, l: 21000, c: 930, h: 'ha***_log', f: 84200, d: 3 },
    { v: 365000, l: 15800, c: 611, h: 'je***.mood', f: 52400, d: 5 },
    { v: 298000, l: 12400, c: 540, h: 'so***room', f: 92300, d: 2 },
    { v: 251000, l: null, c: 486, h: 'mi***.daily', f: 61500, d: 8 },
    { v: 214000, l: 9800, c: 402, h: 'yu***_beauty', f: 47800, d: 4 },
    { v: 187000, l: 8600, c: 377, h: 'da***ing', f: 55100, d: 6 },
  ];
  return (
    <div className="rounded-2xl border bg-white p-5 shadow-[0_24px_60px_-32px_rgba(15,27,51,0.25)] md:p-6" style={{ borderColor: LINE, color: INK }}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="text-[16px] font-bold">{en ? 'Content ranking' : '콘텐츠 랭킹'}</span>
        <span className="flex flex-wrap gap-1.5">
          {(en ? ['Beauty', 'Fashion', 'Home', 'Daily'] : ['뷰티', '패션', '홈·리빙', '일상']).map((c, i) => (
            <span key={c} className="rounded-full px-3 py-1 text-[12px]" style={i === 0 ? { background: INK, color: '#fff', fontWeight: 600 } : { border: `1px solid ${LINE}`, color: MUTED }}>{c}</span>
          ))}
        </span>
        <span className="ml-auto text-[12px]" style={{ color: MUTED }}>{en ? 'Reels from the last 30 days' : '최근 30일 릴스'}</span>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((x, i) => (
          <div key={x.h} className={i >= 4 ? 'hidden sm:block' : ''}>
            <span className="relative block aspect-[9/16] overflow-hidden rounded-xl">
              <Blur seed={i + 2} className="absolute inset-0" />
              <span className="absolute left-2 top-2 flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 text-[11px] font-bold" style={i < 3 ? { background: BLUE, color: '#fff' } : { background: 'rgba(255,255,255,.95)', color: INK }}>{i + 1}</span>
              <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2.5 pb-2.5 pt-10 text-[12px] font-semibold text-white">
                <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{fmt(x.v)}</span>
                <span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{x.l === null ? (en ? 'Hidden' : '비공개') : fmt(x.l)}</span>
                <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{x.c}</span>
              </span>
            </span>
            <span className="mt-2.5 flex items-center gap-2">
              <Blur seed={i} className="h-7 w-7 shrink-0 rounded-full" />
              <span className="min-w-0">
                <span className="block truncate text-[12.5px] font-semibold">{x.h}</span>
                <span className="block truncate text-[11px]" style={{ color: MUTED }}>{en ? `${fmt(x.f)} followers · ${x.d}d ago` : `팔로워 ${fmt(x.f)} · ${x.d}일 전`}</span>
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

/** 캠페인 진행 현황 미리보기. */
const CampaignPreview: React.FC<{ en: boolean }> = ({ en }) => {
  const S = en
    ? { ship: 'Shipped', plan: 'Plan review', draft: 'Draft review', up: 'Uploaded', late: 'Upload due D-1' }
    : { ship: '배송 완료', plan: '기획안 확인', draft: '초안 확인', up: '업로드 완료', late: '업로드 D-1' };
  const rows = [
    { h: 'ha***_log', s: S.up, tone: 'done', due: '' },
    { h: 'mi***.daily', s: S.up, tone: 'done', due: '' },
    { h: 'so***room', s: S.draft, tone: 'act', due: en ? 'Needs review' : '확인 필요' },
    { h: 'yu***_beauty', s: S.plan, tone: 'act', due: en ? 'Needs review' : '확인 필요' },
    { h: 'da***ing', s: S.ship, tone: 'wait', due: S.late },
  ];
  const pill = (t: string) =>
    t === 'done' ? { background: '#ECFDF5', color: '#047857' } : t === 'act' ? { background: '#EEF2FF', color: BLUE } : { background: '#FFF7ED', color: '#C2410C' };
  return (
    <div className="overflow-hidden rounded-xl border bg-white" style={{ borderColor: LINE }}>
      <div className="flex items-center justify-between px-4 py-3">
        <span className="text-[13px] font-bold">{en ? 'Spring serum review' : '봄 신제품 앰플 리뷰'}</span>
        <span className="text-[11px]" style={{ color: MUTED }}>{en ? '2 of 5 uploaded' : '5명 중 2명 업로드'}</span>
      </div>
      <div className="mx-4 mb-3 h-1.5 overflow-hidden rounded-full" style={{ background: PANEL }}>
        <span className="block h-full rounded-full" style={{ width: '58%', background: BLUE }} />
      </div>
      <ul>
        {rows.map((r, i) => (
          <li key={r.h} className="flex items-center gap-3 border-t px-4 py-2.5 text-[12.5px]" style={{ borderColor: LINE }}>
            <Blur seed={i} className="h-7 w-7 shrink-0 rounded-full" />
            <span className="min-w-0 flex-1 truncate font-semibold">{r.h}</span>
            {r.due && <span className="hidden text-[11px] sm:inline" style={{ color: r.tone === 'wait' ? '#C2410C' : MUTED }}>{r.due}</span>}
            <span className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold" style={pill(r.tone)}>{r.s}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** 성과 미리보기: 합계 + 막대. */
const ResultPreview: React.FC<{ en: boolean }> = ({ en }) => {
  const bars = [38, 52, 46, 70, 64, 88, 76];
  return (
    <div className="rounded-xl border bg-white p-4" style={{ borderColor: LINE }}>
      <div className="grid grid-cols-3 gap-3">
        {[
          [en ? 'Views' : '조회수', '184만'],
          [en ? 'Reach' : '도달', '96만'],
          [en ? 'Saves' : '저장', '1.2만'],
        ].map(([k, v]) => (
          <span key={k}>
            <span className="block text-[11px]" style={{ color: MUTED }}>{k}</span>
            <span className="mt-0.5 block text-[18px] font-bold tracking-tight tabular-nums">{v}</span>
          </span>
        ))}
      </div>
      <div className="mt-5 flex h-24 items-end gap-2">
        {bars.map((h, i) => (
          <span key={i} className="flex-1 rounded-t" style={{ height: `${h}%`, background: i === bars.length - 2 ? BLUE : '#C7D4F4' }} />
        ))}
      </div>
    </div>
  );
};

const HomeLanding: React.FC<Props> = ({ onBrandSignup, onBrandLogin, onCreatorSignup }) => {
  const { language } = useLanguage();
  const en = language === 'en';
  const tx = (ko: string, eng: string) => (en ? eng : ko);

  const features = [
    {
      name: tx('인플루언서 랭킹', 'Influencer ranking'),
      title: tx('팔로워가 아니라 반응으로 줄 세웠어요', 'Ranked by engagement, not followers'),
      body: tx('분야와 규모(나노 · 마이크로 · 매크로)별로 매주 업데이트돼요. 조회수순 · 댓글순으로 바꿔 보고, 직업이나 특징으로 검색할 수 있어요.', 'Updated weekly by niche and size. Sort by views or comments, and search by role or trait.'),
    },
    {
      name: tx('콘텐츠 랭킹', 'Content ranking'),
      title: tx('지금 반응 좋은 릴스를 분야별로 모았어요', 'The best reels right now, by niche'),
      body: tx('최근 30일 릴스를 조회수 · 좋아요 · 댓글과 함께 보여 드려요. 마우스를 올리면 바로 재생되고, 만든 인플루언서까지 이어서 볼 수 있어요.', 'Reels from the last 30 days with views, likes and comments. Hover to play and jump to the creator.'),
    },
    {
      name: tx('캠페인 현황 관리', 'Campaign tracking'),
      title: tx('누가 어디까지 했는지 한 화면에서 봐요', 'See who is where, on one screen'),
      body: tx('인플루언서는 링크 하나로 배송 정보 · 기획안 · 초안 · 업로드를 보내고, 브랜드는 확인할 것과 늦어지는 사람만 골라 보면 돼요.', 'Creators send shipping, plans, drafts and uploads through one link. You only check what needs you.'),
    },
    {
      name: tx('성과 · Meta 광고', 'Results & Meta ads'),
      title: tx('성과는 모이고, 좋은 콘텐츠는 바로 광고로', 'Results add up; top posts become ads'),
      body: tx('올라간 콘텐츠의 조회 · 도달 · 저장이 캠페인별로 쌓이고, 반응 좋은 콘텐츠는 파트너십 광고로 바로 집행해요.', 'Views, reach and saves add up per campaign, and top posts run as partnership ads right away.'),
    },
  ];

  return (
    <div className="bg-white" style={{ color: INK }}>
      {/* 첫 화면: 흰 바탕, 파랑은 버튼 · 순위 같은 포인트에만 */}
      <section className="pt-14 md:pt-[4.5rem]" style={{ background: 'linear-gradient(180deg, #F7F9FC 0%, #FFFFFF 70%)' }}>
        <div className="mx-auto max-w-[1200px] px-5 pb-20 pt-14 md:px-8 md:pb-28 md:pt-20">
          <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.05fr] lg:gap-14">
            <div>
              <h1 className="text-[2.4rem] font-bold leading-[1.18] tracking-[-0.04em] sm:text-[3.1rem] lg:text-[3.5rem]">
                {en ? <>Find the creators<br />that perform,<br />run it in one place</> : <>반응 좋은 인플루언서를<br />찾고, 캠페인까지<br />한 곳에서</>}
              </h1>
              <p className="mt-6 max-w-[30rem] text-[17px] leading-[1.75]" style={{ color: MUTED }}>
                {tx(
                  '인플루언서 랭킹과 콘텐츠 랭킹으로 고르고, 진행 현황과 성과는 픽스폴리오에서 바로 확인하세요.',
                  'Pick from influencer and content rankings, then track progress and results in Picksfolio.',
                )}
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onBrandSignup}
                  className="rounded-xl px-7 py-4 text-[16px] font-bold text-white transition-colors hover:bg-[#1D4ED8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{ background: BLUE, outlineColor: BLUE }}
                >
                  {tx('브랜드로 시작하기', 'Start as a brand')}
                </button>
                <button
                  type="button"
                  onClick={onBrandLogin}
                  className="rounded-xl border bg-white px-7 py-4 text-[16px] font-semibold transition-colors hover:bg-slate-50"
                  style={{ borderColor: '#D5DBE6', color: INK }}
                >
                  {tx('브랜드 로그인', 'Brand log in')}
                </button>
              </div>
            </div>
            <HeroProduct en={en} />
          </div>
          <div className="mt-8 md:mt-10">
            <ContentStrip en={en} />
          </div>
        </div>
      </section>

      {/* 기능: 줄 단위 */}
      <section className="mx-auto max-w-[1200px] px-5 py-20 md:px-8 md:py-28">
        <h2 className="text-[1.9rem] font-bold leading-[1.3] tracking-[-0.035em] md:text-[2.5rem]">
          {tx('인플루언서 마케팅에 필요한 것만 담았어요', 'Only what influencer marketing needs')}
        </h2>
        <ul className="mt-12 border-t" style={{ borderColor: LINE }}>
          {features.map((f) => (
            <li key={f.name} className="grid gap-3 border-b py-8 md:grid-cols-[200px_1fr_1fr] md:gap-10 md:py-10" style={{ borderColor: LINE }}>
              <span className="text-[14px] font-semibold" style={{ color: BLUE }}>{f.name}</span>
              <span className="text-[1.3rem] font-bold leading-[1.45] tracking-[-0.025em] md:text-[1.45rem]">{f.title}</span>
              <span className="text-[15.5px] leading-[1.8]" style={{ color: MUTED }}>{f.body}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* 캠페인 · 성과 화면 */}
      <section style={{ background: PANEL }}>
        <div className="mx-auto max-w-[1200px] px-5 py-20 md:px-8 md:py-28">
          <h2 className="max-w-[20ch] text-[1.9rem] font-bold leading-[1.3] tracking-[-0.035em] md:text-[2.5rem]">
            {tx('진행 상황을 묻지 않아도 되는 캠페인 관리', 'Campaigns you never have to chase')}
          </h2>
          <div className="mt-12 grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl bg-white p-6 md:p-8">
              <h3 className="text-[1.2rem] font-bold tracking-[-0.02em]">{tx('진행 현황', 'Progress')}</h3>
              <p className="mt-2 text-[15px] leading-[1.75]" style={{ color: MUTED }}>
                {tx('확인할 것과 늦어지는 인플루언서가 먼저 보여요.', 'What needs you, and who is late, shows up first.')}
              </p>
              <div className="mt-6"><CampaignPreview en={en} /></div>
            </div>
            <div className="rounded-2xl bg-white p-6 md:p-8">
              <h3 className="text-[1.2rem] font-bold tracking-[-0.02em]">{tx('성과 리포트', 'Results')}</h3>
              <p className="mt-2 text-[15px] leading-[1.75]" style={{ color: MUTED }}>
                {tx('업로드된 콘텐츠의 성과가 캠페인별로 자동으로 쌓여요.', 'Results from every upload add up per campaign automatically.')}
              </p>
              <div className="mt-6"><ResultPreview en={en} /></div>
              <ul className="mt-6 space-y-2.5">
                {[tx('캠페인 · 기간별 성과 내보내기', 'Export by campaign or period'), tx('반응 좋은 콘텐츠는 파트너십 광고로 바로 집행', 'Run top posts as partnership ads')].map((t) => (
                  <li key={t} className="flex items-center gap-2.5 text-[14.5px]">
                    <Check className="h-4 w-4 shrink-0" style={{ color: BLUE }} strokeWidth={2.6} />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 마무리 */}
      <section style={{ background: NAVY }} className="text-white">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-5 py-20 md:flex-row md:items-center md:justify-between md:px-8 md:py-24">
          <div>
            <h2 className="text-[1.8rem] font-bold leading-[1.3] tracking-[-0.035em] md:text-[2.3rem]">
              {tx('이번 주 랭킹부터 확인해 보세요', 'Start with this week’s rankings')}
            </h2>
            <p className="mt-3 flex items-center gap-2 text-[15px] text-white/65">
              <Lock className="h-4 w-4" />
              {tx('가입하면 랭킹 속 인플루언서와 콘텐츠를 바로 볼 수 있어요.', 'Sign up to see who is behind every ranking.')}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <button type="button" onClick={onBrandSignup} className="rounded-xl px-7 py-4 text-[16px] font-bold text-white transition-colors hover:bg-[#1D4ED8]" style={{ background: BLUE }}>
              {tx('브랜드로 시작하기', 'Start as a brand')}
            </button>
            <button type="button" onClick={onCreatorSignup} className="rounded-xl px-6 py-4 text-[15px] font-semibold text-white ring-1 ring-inset ring-white/30 transition-colors hover:bg-white/10">
              {tx('인플루언서로 시작하기', 'Join as a creator')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

export default HomeLanding;
