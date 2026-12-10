import React from 'react';
import { Check, Eye, Heart, Lock, MessageCircle } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * 메인 홈(2026-12, 5차) — 국내 서비스(피처링 · 무디 · 태그바이 · 미디언스) 첫 화면을 참고.
 *
 * 공통점: 브랜드 색을 크게 쓴 첫 화면, 실제 제품 화면처럼 보이는 미리보기, 기능은 줄 단위로 또렷하게.
 * 픽스폴리오는 파랑 · 남색으로, 첫 화면에 랭킹 · 콘텐츠 · 캠페인 화면을 겹쳐 보여 준다.
 * 미리보기의 아이디는 회색 막대로 가리고 수치는 실제와 무관한 예시, 썸네일 · 프로필은 실제 랭킹 콘텐츠를 굵게 모자이크한 이미지 — 실제 랭킹 데이터는 노출하지 않는다.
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

/** 실제 픽스폴리오 랭킹 콘텐츠 · 프로필을 굵게 모자이크한 이미지(public/home). 누구인지 알아볼 수 없게 칸을 크게. */
const Pic: React.FC<{ src: string; className?: string }> = ({ src, className = '' }) => (
  <img src={src} alt="" loading="lazy" decoding="async" className={`block object-cover [image-rendering:pixelated] ${className}`} style={{ background: '#E5E7EB' }} />
);

/** 아이디 자리: 글자 대신 회색 막대(누구인지 유추할 수 없게). */
const Hidden: React.FC<{ w: number; className?: string }> = ({ w, className = '' }) => (
  <span aria-label="비공개" className={`block h-[11px] rounded-full ${className}`} style={{ width: w, background: '#DDE2EA' }} />
);

const fmt = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}만` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}천` : String(n));

/** 첫 화면 오른쪽: 인플루언서 랭킹 창. */
const HeroProduct: React.FC<{ en: boolean }> = ({ en }) => {
  const rows = [
    { h: 'r1', w: 74, tag: en ? 'Skincare' : '스킨케어', f: 73000, v: 152000, c: 468, move: '▲2' },
    { h: 'r2', w: 58, tag: en ? 'Makeup' : '메이크업', f: 58000, v: 104000, c: 391, move: 'NEW' },
    { h: 'r3', w: 66, tag: en ? 'Skincare' : '스킨케어', f: 81000, v: 93000, c: 322, move: '▲1' },
    { h: 'r4', w: 80, tag: en ? 'Pharmacist' : '약사', f: 39000, v: 76000, c: 275, move: '▼1' },
    { h: 'r5', w: 54, tag: en ? 'Haircare' : '헤어', f: 64000, v: 61000, c: 236, move: '-' },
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
                <Pic src={`/home/avatar-${(i + 5) % 10}.jpg`} className="h-8 w-8 shrink-0 rounded-full" />
                <span className="min-w-0">
                  <Hidden w={r.w} className="mb-1" />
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
    { v: 530000, l: 18000, c: 870, h: 'c1', w: 70, d: 3 },
    { v: 410000, l: 14000, c: 640, h: 'c2', w: 56, d: 5 },
    { v: 320000, l: 11000, c: 510, h: 'c3', w: 64, d: 2 },
    { v: 270000, l: null, c: 450, h: 'c4', w: 76, d: 8 },
    { v: 230000, l: 9000, c: 380, h: 'c5', w: 60, d: 4 },
    { v: 190000, l: 7000, c: 340, h: 'c6', w: 68, d: 6 },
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
              <Pic src={`/home/reel-${i}.jpg`} className="absolute inset-0 h-full w-full" />
              <span className="absolute left-2 top-2 flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 text-[11px] font-bold" style={i < 3 ? { background: BLUE, color: '#fff' } : { background: 'rgba(255,255,255,.95)', color: INK }}>{i + 1}</span>
              <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2.5 pb-2.5 pt-10 text-[12px] font-semibold text-white">
                <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{fmt(x.v)}</span>
                <span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{x.l === null ? (en ? 'Hidden' : '비공개') : fmt(x.l)}</span>
                <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{x.c}</span>
              </span>
            </span>
            <span className="mt-2.5 flex items-center gap-2">
              <Pic src={`/home/avatar-${i}.jpg`} className="h-7 w-7 shrink-0 rounded-full" />
              <span className="min-w-0">
                <Hidden w={x.w} />
                <span className="mt-1.5 block h-[8px] w-10 rounded-full" style={{ background: '#EBEEF3' }} />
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
    { h: 'p0', w: 72, s: S.up, tone: 'done', due: '' },
    { h: 'p1', w: 58, s: S.up, tone: 'done', due: '' },
    { h: 'p2', w: 66, s: S.draft, tone: 'act', due: en ? 'Needs review' : '확인 필요' },
    { h: 'p3', w: 80, s: S.plan, tone: 'act', due: en ? 'Needs review' : '확인 필요' },
    { h: 'p4', w: 54, s: S.ship, tone: 'wait', due: S.late },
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
            <Pic src={`/home/avatar-${(i + 6) % 10}.jpg`} className="h-7 w-7 shrink-0 rounded-full" />
            <span className="min-w-0 flex-1"><Hidden w={r.w} /></span>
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

const HomeLanding: React.FC<Props> = ({ onBrandSignup, onCreatorSignup }) => {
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
      name: tx('어필리에이트', 'Affiliate'),
      title: tx('상품을 올리면 인플루언서가 팔아요', 'List a product, creators sell it'),
      body: tx('입점 후 상품을 올리면 인플루언서가 신청해 자기 채널에서 판매해요. 결제 · 정산은 픽스폴리오가 처리하고, 판매된 만큼만 수수료(부가세 별도)가 나가요. 고정 이용료는 없어요.', 'List products and creators apply to sell them on their channels. Picksfolio handles checkout and payouts, and you pay commission (VAT excluded) only on sales. No subscription.'),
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
              <h1 className="text-[2.3rem] font-bold leading-[1.2] tracking-[-0.04em] sm:text-[3rem] lg:text-[3.3rem]">
                {en ? <>Find creators with data,<br />manage campaigns and results,<br />all in one place</> : <>데이터로<br />인플루언서를 찾고,<br />캠페인 관리, 성과까지<br />한 곳에서</>}
              </h1>
              <p className="mt-6 max-w-[30rem] text-[17px] leading-[1.75]" style={{ color: MUTED }}>
                {tx(
                  '인플루언서 랭킹과 콘텐츠 랭킹으로 고르고, 어필리에이트 판매부터 캠페인 진행 · 성과까지 픽스폴리오에서 무료로 관리하세요.',
                  'Pick from influencer and content rankings, then run affiliate sales, campaigns and results in Picksfolio for free.',
                )}
              </p>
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
              {tx('무료로 가입하고 어필리에이트 상품 2개를 등록하면 랭킹 속 인플루언서와 콘텐츠를 모두 볼 수 있어요.', 'Join free and list two affiliate products to see who is behind every ranking.')}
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
