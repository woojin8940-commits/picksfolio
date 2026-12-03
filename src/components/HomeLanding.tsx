import React from 'react';
import { Check } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * 메인 홈(2026-12, 4차).
 *
 * 구성: 인플루언서 랭킹 · 콘텐츠 랭킹으로 고르고 → 캠페인 진행 현황을 한 화면에서.
 * 흰 바탕 · 남색 글자, 픽스폴리오 파랑은 행동(버튼 · 진행 표시)에만. 화면 예시는 모양뿐이다 —
 * 실제 인플루언서 이름 · 수치 · 순위 기준은 홈에 노출하지 않는다(가입한 브랜드에게만).
 */

interface Props {
  onBrandSignup: () => void;
  onBrandLogin: () => void;
  onCreatorSignup: () => void;
}

const INK = '#0E1A33';
const BLUE = '#2563EB';
const LINE = '#E3E8F1';
const MIST = '#F5F7FB';
const MUTED = '#55617A';
const BAR = '#CBD3E1';
const BAR_SOFT = '#E6EAF1';

const Bar: React.FC<{ w: string; h?: number; c?: string }> = ({ w, h = 8, c = BAR }) => (
  <span className="block rounded-full" style={{ width: w, height: h, background: c }} />
);

/** 탭 모양(선택된 것 하나). */
const Tabs: React.FC<{ items: string[]; on: number; dark?: boolean }> = ({ items, on }) => (
  <span className="inline-flex rounded-lg p-0.5" style={{ background: '#EEF1F6' }}>
    {items.map((t, i) => (
      <span
        key={t}
        className="rounded-md px-2.5 py-1 text-[12px]"
        style={i === on ? { background: '#fff', color: INK, fontWeight: 600, boxShadow: '0 1px 2px rgba(14,26,51,.08)' } : { color: MUTED }}
      >
        {t}
      </span>
    ))}
  </span>
);

/** 인플루언서 랭킹 화면 모양: 정렬 탭 + 순위 줄. */
const InfluencerRankSketch: React.FC<{ sorts: string[]; tiers: string[] }> = ({ sorts, tiers }) => (
  <div className="rounded-[20px] border bg-white" style={{ borderColor: LINE }}>
    <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3.5" style={{ borderColor: LINE }}>
      <Tabs items={tiers} on={1} />
      <span className="ml-auto"><Tabs items={sorts} on={0} /></span>
    </div>
    <ul>
      {[0, 1, 2, 3, 4].map((r) => (
        <li key={r} className="flex items-center gap-4 border-b px-5 py-3.5 last:border-b-0" style={{ borderColor: LINE }}>
          <span className="w-4 text-sm font-semibold tabular-nums" style={{ color: r < 3 ? BLUE : MUTED }}>{r + 1}</span>
          <span className="h-9 w-9 shrink-0 rounded-full" style={{ background: ['#C9D6F2', '#E4DCEF', '#D5E6EA', '#E6ECF8', '#DCE3EF'][r] }} />
          <span className="min-w-0 flex-1 space-y-2">
            <Bar w={['58%', '46%', '52%', '40%', '49%'][r]} />
            <Bar w={['34%', '40%', '30%', '36%', '28%'][r]} h={6} c={BAR_SOFT} />
          </span>
          <span className="hidden w-[150px] grid-cols-3 gap-3 sm:grid">
            {[0, 1, 2].map((k) => <Bar key={k} w="100%" h={6} c={BAR_SOFT} />)}
          </span>
        </li>
      ))}
    </ul>
  </div>
);

/** 콘텐츠 랭킹 화면 모양: 분야 칩 + 9:16 릴스 격자. */
const ContentRankSketch: React.FC<{ cats: string[] }> = ({ cats }) => {
  const tones = ['#C9D6F2', '#E4DCEF', '#D5E6EA', '#DCE3EF', '#E6ECF8', '#D9E3F3', '#E8E2F1', '#CFD9EE'];
  return (
    <div className="rounded-[20px] border bg-white p-5" style={{ borderColor: LINE }}>
      <div className="flex flex-wrap gap-1.5">
        {cats.map((c, i) => (
          <span key={c} className="rounded-full px-3 py-1 text-[12px]" style={i === 0 ? { background: INK, color: '#fff', fontWeight: 600 } : { border: `1px solid ${LINE}`, color: MUTED }}>
            {c}
          </span>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-4 gap-2.5">
        {tones.map((t, i) => (
          <span key={i} className="relative block aspect-[9/16] overflow-hidden rounded-lg" style={{ background: t }}>
            <span
              className="absolute left-1.5 top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded px-1 text-[10px] font-bold"
              style={i < 3 ? { background: BLUE, color: '#fff' } : { background: 'rgba(255,255,255,.92)', color: INK }}
            >
              {i + 1}
            </span>
            <span className="absolute inset-x-1.5 bottom-1.5 flex gap-1">
              <span className="h-1 flex-[3] rounded-full bg-white/85" />
              <span className="h-1 flex-[2] rounded-full bg-white/60" />
              <span className="h-1 flex-[2] rounded-full bg-white/60" />
            </span>
          </span>
        ))}
      </div>
    </div>
  );
};

/** 캠페인 진행 현황 모양: 인플루언서별 단계 진행(4단계). */
const CampaignBoardSketch: React.FC<{ title: string; steps: string[]; summary: string[] }> = ({ title, steps, summary }) => {
  const rows = [4, 3, 3, 2, 1, 0];
  return (
    <div className="overflow-hidden rounded-[20px] bg-white" style={{ color: INK }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-4" style={{ borderColor: LINE }}>
        <span className="text-[15px] font-semibold">{title}</span>
        <span className="flex gap-3 text-[12px]" style={{ color: MUTED }}>
          {summary.map((s) => <span key={s}>{s}</span>)}
        </span>
      </div>
      <div className="hidden grid-cols-[1fr_repeat(4,64px)] gap-2 border-b px-5 py-2.5 text-[11px] sm:grid" style={{ borderColor: LINE, color: MUTED }}>
        <span />
        {steps.map((s) => <span key={s} className="text-center">{s}</span>)}
      </div>
      <ul>
        {rows.map((done, r) => (
          <li key={r} className="grid grid-cols-[1fr_repeat(4,28px)] items-center gap-2 border-b px-5 py-3 last:border-b-0 sm:grid-cols-[1fr_repeat(4,64px)]" style={{ borderColor: LINE }}>
            <span className="flex min-w-0 items-center gap-3">
              <span className="h-8 w-8 shrink-0 rounded-full" style={{ background: ['#C9D6F2', '#E4DCEF', '#D5E6EA', '#E6ECF8', '#DCE3EF', '#E8E2F1'][r] }} />
              <Bar w={['55%', '44%', '50%', '38%', '47%', '42%'][r]} />
            </span>
            {steps.map((s, k) => (
              <span key={s} className="flex justify-center">
                {k < done ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full" style={{ background: BLUE }}>
                    <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} />
                  </span>
                ) : k === done ? (
                  <span className="h-6 w-6 rounded-full" style={{ border: `1.5px solid ${BLUE}` }} />
                ) : (
                  <span className="h-6 w-6 rounded-full" style={{ border: `1.5px solid ${LINE}` }} />
                )}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
};

const HomeLanding: React.FC<Props> = ({ onBrandSignup, onBrandLogin, onCreatorSignup }) => {
  const { language } = useLanguage();
  const en = language === 'en';
  const tx = (ko: string, eng: string) => (en ? eng : ko);

  const steps = en ? ['Shipping', 'Plan', 'Draft', 'Upload'] : ['배송', '기획안', '초안', '업로드'];
  const campaignPoints = [
    tx('인플루언서는 링크 하나로 배송 정보, 기획안, 영상 초안, 업로드 링크를 차례로 보내요.', 'Creators send shipping info, plans, drafts and upload links through one link.'),
    tx('브랜드는 누가 어느 단계에 있는지, 누가 늦어지고 있는지 한 표에서 봐요.', 'See who is at which step, and who is running late, in one table.'),
    tx('업로드된 콘텐츠의 조회 · 도달 · 저장 성과가 캠페인별로 쌓이고, 좋은 콘텐츠는 바로 광고로 돌려요.', 'Views, reach and saves add up per campaign, and your best posts run as ads right away.'),
  ];

  return (
    <div className="bg-white" style={{ color: INK }}>
      {/* 히어로 */}
      <section className="mx-auto max-w-[1180px] px-5 pb-20 pt-28 md:px-8 md:pb-28 md:pt-40">
        <h1 className="max-w-[15ch] text-[2.5rem] font-bold leading-[1.13] tracking-[-0.045em] sm:text-[3.3rem] lg:text-[4.2rem]">
          {tx('반응으로 고르고, 진행은 한 화면에서', 'Pick by real engagement. Run it all on one screen.')}
        </h1>
        <div className="mt-8 flex flex-col gap-9 md:flex-row md:items-end md:justify-between">
          <p className="max-w-[33rem] text-[17px] leading-[1.75]" style={{ color: MUTED }}>
            {tx(
              '지금 반응이 좋은 인플루언서와 콘텐츠를 분야 · 규모별 순위로 보고, 함께하기로 한 인플루언서의 캠페인 진행은 픽스폴리오에서 한 번에 관리하세요.',
              'See which creators and posts are performing now, by niche and size, then manage every campaign step with them in Picksfolio.',
            )}
          </p>
          <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-4">
            <button
              type="button"
              onClick={onBrandSignup}
              className="rounded-xl px-7 py-4 text-[16px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{ background: BLUE, outlineColor: BLUE }}
            >
              {tx('브랜드로 시작하기', 'Start as a brand')}
            </button>
            <button type="button" onClick={onBrandLogin} className="text-[15px] font-medium underline decoration-1 underline-offset-[6px] hover:opacity-70" style={{ textDecorationColor: '#B8C2D6' }}>
              {tx('브랜드 로그인', 'Brand log in')}
            </button>
          </div>
        </div>
        <div className="mt-14 grid items-start gap-5 md:mt-20 lg:grid-cols-[1.15fr_1fr]">
          <InfluencerRankSketch
            sorts={en ? ['Overall', 'Views', 'Comments'] : ['종합', '조회수순', '댓글순']}
            tiers={en ? ['Nano', 'Micro', 'Macro'] : ['나노', '마이크로', '매크로']}
          />
          <ContentRankSketch cats={en ? ['Beauty', 'Fashion', 'Home', 'Daily'] : ['뷰티', '패션', '홈·리빙', '일상']} />
        </div>
      </section>

      {/* 두 가지 랭킹 */}
      <section style={{ background: MIST }}>
        <div className="mx-auto grid max-w-[1180px] gap-14 px-5 py-20 md:grid-cols-2 md:gap-16 md:px-8 md:py-28">
          <div>
            <h2 className="text-[1.75rem] font-bold leading-[1.3] tracking-[-0.035em] md:text-[2.2rem]">{tx('인플루언서 랭킹', 'Influencer ranking')}</h2>
            <p className="mt-4 max-w-[30rem] text-[16px] leading-[1.8]" style={{ color: MUTED }}>
              {tx(
                '팔로워 수가 아니라 평소 반응으로 줄 세워요. 나노부터 매크로까지 규모별로 나눠 보고, 조회수가 많은 순이나 댓글이 많은 순으로도 바꿔 볼 수 있어요. 순위는 매주 새로 업데이트돼요.',
                'Ranked by everyday engagement, not follower count. Browse by size from nano to macro, or sort by views or comments. Updated every week.',
              )}
            </p>
            <p className="mt-4 text-[15px]" style={{ color: INK }}>{tx('한국 인스타그램 · 해외 인스타그램 · 틱톡', 'Korea Instagram, global Instagram, TikTok')}</p>
          </div>
          <div>
            <h2 className="text-[1.75rem] font-bold leading-[1.3] tracking-[-0.035em] md:text-[2.2rem]">{tx('콘텐츠 랭킹', 'Content ranking')}</h2>
            <p className="mt-4 max-w-[30rem] text-[16px] leading-[1.8]" style={{ color: MUTED }}>
              {tx(
                '최근 30일 동안 반응이 좋았던 릴스를 분야별로 모았어요. 마우스를 올리면 바로 재생되고, 조회수 · 좋아요 · 댓글을 같이 보면서 우리 브랜드에 맞는 콘텐츠와 그걸 만든 인플루언서를 찾을 수 있어요.',
                'The best-performing reels of the last 30 days, by niche. Hover to play, compare views, likes and comments, and find the creator behind each one.',
              )}
            </p>
            <p className="mt-4 text-[15px]" style={{ color: INK }}>{tx('뷰티 · 패션 · 홈리빙 · 일상', 'Beauty, fashion, home, daily')}</p>
          </div>
        </div>
      </section>

      {/* 캠페인 진행 현황 */}
      <section style={{ background: INK }} className="text-white">
        <div className="mx-auto grid max-w-[1180px] items-center gap-14 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
          <div>
            <h2 className="max-w-[16ch] text-[1.9rem] font-bold leading-[1.25] tracking-[-0.035em] md:text-[2.6rem]">
              {tx('캠페인이 어디까지 왔는지, 묻지 않아도 보여요', 'See where every campaign stands without asking')}
            </h2>
            <ul className="mt-9 space-y-5">
              {campaignPoints.map((t) => (
                <li key={t} className="flex gap-3.5 text-[16px] leading-[1.7] text-white/75">
                  <Check className="mt-1 h-4 w-4 shrink-0 text-blue-400" strokeWidth={2.6} />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <CampaignBoardSketch
            title={tx('봄 신제품 리뷰 캠페인', 'Spring launch review')}
            steps={steps}
            summary={en ? ['6 creators', '1 completed'] : ['인플루언서 6명', '완료 1명']}
          />
        </div>
      </section>

      {/* 마무리 */}
      <section className="mx-auto max-w-[1180px] px-5 py-24 md:px-8 md:py-32">
        <div className="flex flex-col gap-8 border-t pt-14 md:flex-row md:items-end md:justify-between" style={{ borderColor: LINE }}>
          <h2 className="max-w-[18ch] text-[1.9rem] font-bold leading-[1.25] tracking-[-0.035em] md:text-[2.6rem]">
            {tx('이번 주 반응 좋은 인플루언서부터 확인해 보세요', 'Start with this week’s top-performing creators')}
          </h2>
          <button
            type="button"
            onClick={onBrandSignup}
            className="shrink-0 self-start rounded-xl px-7 py-4 text-[16px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] md:self-auto"
            style={{ background: BLUE }}
          >
            {tx('브랜드로 시작하기', 'Start as a brand')}
          </button>
        </div>
        <p className="mt-10 text-[15px]" style={{ color: MUTED }}>
          {tx('인플루언서이신가요? ', 'Are you a creator? ')}
          <button type="button" onClick={onCreatorSignup} className="font-semibold underline decoration-1 underline-offset-[5px]" style={{ color: INK, textDecorationColor: '#B8C2D6' }}>
            {tx('인플루언서로 시작하기', 'Join as a creator')}
          </button>
        </p>
      </section>
    </div>
  );
};

export default HomeLanding;
