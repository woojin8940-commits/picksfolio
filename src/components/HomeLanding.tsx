import React from 'react';
import { ArrowRight, BarChart3, CheckCircle2, Link2, Megaphone, Sparkles, Trophy, Users } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * 메인 홈(2026-12 개편).
 *
 * 서비스가 '브랜드가 맞는 인플루언서를 찾고(랭킹 · AI 리스트업) 캠페인을 진행하고 성과를 보는 곳'으로 바뀌어,
 * 브랜드를 먼저 보여 준다. 인플루언서는 아래쪽에서 가입해 캠페인 제안을 받는 흐름으로 안내한다.
 * 오른쪽 미리보기의 인물 · 숫자는 예시(가상)다.
 */

interface Props {
  onBrandSignup: () => void;
  onBrandLogin: () => void;
  onCreatorSignup: () => void;
}

const EXAMPLE_ROWS = [
  { name: '약사 민지', tag: '약사', reason: '약대 출신 약사로 성분을 근거로 설명해요', followers: '3.2만', color: '#7C3AED' },
  { name: '하루약국', tag: '약사', reason: '영양제 · 스킨케어를 실사용 중심으로 리뷰해요', followers: '8.7천', color: '#2563EB' },
  { name: '약사 지우', tag: '약사', reason: '민감성 피부 고민 콘텐츠에 댓글 반응이 높아요', followers: '12만', color: '#0F9D6E' },
];

const HomeLanding: React.FC<Props> = ({ onBrandSignup, onBrandLogin, onCreatorSignup }) => {
  const { language } = useLanguage();
  const en = language === 'en';
  const tx = (ko: string, eng: string) => (en ? eng : ko);

  const steps = [
    {
      icon: Trophy,
      title: tx('인플루언서 랭킹', 'Influencer ranking'),
      desc: tx('분야 · 팔로워 규모별로 평소 반응이 좋은 인플루언서를 매주 순위로 정리해요.', 'Weekly rankings by category and size, based on real engagement.'),
    },
    {
      icon: Sparkles,
      title: tx('AI 인플루언서 리스트업', 'AI list-up'),
      desc: tx('"약사 10명 찾아줘"처럼 적거나 참고 게시물 링크만 넣으면 AI가 딱 맞는 인플루언서를 골라 와요.', 'Describe who you need or paste a post link — AI finds matching creators.'),
    },
    {
      icon: Megaphone,
      title: tx('캠페인 진행', 'Run campaigns'),
      desc: tx('배송 · 기획안 · 초안 영상 · 업로드 · 정산 서류까지 한 화면에서 진행해요.', 'Shipping, drafts, uploads and settlement documents in one place.'),
    },
    {
      icon: BarChart3,
      title: tx('성과 · Meta 광고', 'Results & Meta ads'),
      desc: tx('올라간 콘텐츠의 성과를 모아 보고, 반응 좋은 콘텐츠는 바로 Meta 광고로 돌려요.', 'Track content performance and boost the best posts as Meta ads.'),
    },
  ];

  return (
    <div className="text-[#0B0F1A]">
      {/* ── 히어로 ── */}
      <section className="relative overflow-hidden pt-24 pb-14 md:pt-36 md:pb-24">
        <div aria-hidden className="absolute inset-0 -z-10 home-dotgrid opacity-70" />
        <div
          aria-hidden
          className="absolute -top-24 -right-16 w-[320px] h-[320px] md:w-[560px] md:h-[560px] rounded-full -z-10 blur-[90px]"
          style={{ background: 'radial-gradient(circle, rgba(124,58,237,0.16), transparent 70%)' }}
        />
        <div
          aria-hidden
          className="absolute top-1/3 -left-24 w-[260px] h-[260px] md:w-[420px] md:h-[420px] rounded-full -z-10 blur-[90px]"
          style={{ background: 'radial-gradient(circle, rgba(37,99,235,0.14), transparent 70%)' }}
        />

        <div className="container mx-auto px-4 sm:px-6">
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-14 items-center">
            <div className="min-w-0 text-center lg:text-left">
              <span className="inline-flex items-center gap-2 bg-white border border-[#0B0F1A]/10 text-[#7C3AED] text-[11px] md:text-xs font-black px-3.5 py-1.5 rounded-full shadow-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-[#7C3AED]" />
                {tx('브랜드를 위한 인플루언서 마케팅', 'Influencer marketing for brands')}
              </span>
              <h1 className="mt-5 md:mt-7 text-[1.75rem] leading-[1.22] sm:text-[2.5rem] sm:leading-[1.15] md:text-[3.6rem] md:leading-[1.08] font-black tracking-tighter font-display">
                {en ? (
                  <>Find the right influencers<br />with <span className="text-[#7C3AED]">AI</span>, run it all in one place</>
                ) : (
                  <>우리 브랜드에 딱 맞는<br />인플루언서, <span className="text-[#7C3AED]">AI</span>가 찾아드려요</>
                )}
              </h1>
              <p className="mt-4 md:mt-6 text-sm md:text-lg text-[#4A5273] font-medium leading-relaxed max-w-xl mx-auto lg:mx-0">
                {tx(
                  '팔로워 수가 아니라 평소 반응으로 고른 인플루언서 랭킹, 원하는 조건만 적으면 골라 주는 AI 리스트업, 캠페인 진행과 성과 · Meta 광고까지 한 번에.',
                  'Rankings built on real engagement, AI list-ups from a single sentence, and campaigns, results and Meta ads in one place.',
                )}
              </p>
              <div className="mt-7 md:mt-9 flex flex-col sm:flex-row gap-2.5 justify-center lg:justify-start">
                <button
                  type="button"
                  onClick={onBrandSignup}
                  className="inline-flex items-center justify-center gap-1.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-7 py-3.5 rounded-full text-sm md:text-base font-black shadow-[0_12px_28px_-12px_rgba(124,58,237,0.8)] transition active:scale-[0.97]"
                >
                  {tx('브랜드로 시작하기', 'Start as a brand')}
                  <ArrowRight size={17} strokeWidth={2.8} />
                </button>
                <button
                  type="button"
                  onClick={onBrandLogin}
                  className="inline-flex items-center justify-center bg-white border border-[#0B0F1A]/10 hover:border-[#0B0F1A]/25 px-7 py-3.5 rounded-full text-sm md:text-base font-black shadow-sm"
                >
                  {tx('브랜드 로그인', 'Brand log in')}
                </button>
              </div>
              <div className="mt-8 flex flex-wrap justify-center lg:justify-start gap-2">
                {[tx('한국 · 일본 · 영어권 · 동남아', 'KR · JP · EN · SEA'), tx('인스타그램 · 틱톡', 'Instagram · TikTok'), tx('뷰티 · 패션 · 홈리빙', 'Beauty · Fashion · Living')].map((x) => (
                  <span key={x} className="inline-flex items-center gap-1.5 bg-white/80 border border-[#0B0F1A]/[0.07] text-[#39415C] text-[11px] md:text-xs font-bold px-3 py-1.5 rounded-xl">
                    <CheckCircle2 size={13} className="text-[#7C3AED]" strokeWidth={2.5} />
                    {x}
                  </span>
                ))}
              </div>
            </div>

            {/* 미리보기: AI 리스트업 예시 */}
            <div className="relative mx-auto w-full max-w-[520px]">
              <div className="rounded-[1.75rem] bg-white border border-[#0B0F1A]/[0.08] shadow-[0_40px_80px_-40px_rgba(11,15,26,0.45)] p-4 md:p-6 home-float-lg">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs md:text-sm font-black">
                    <Sparkles size={15} className="text-[#7C3AED]" /> {tx('AI 인플루언서 리스트업', 'AI list-up')}
                  </span>
                  <span className="text-[10px] font-black text-[#A6ADC6] bg-[#F1F3F9] px-1.5 py-0.5 rounded-md">{tx('예시', 'SAMPLE')}</span>
                </div>
                <div className="mt-4 rounded-2xl bg-[#F4F5FA] px-4 py-3 text-sm font-bold text-[#39415C]">
                  {tx('“민감성 피부 앰플을 소개할 약사 인플루언서 10명 찾아줘”', '“Find 10 pharmacist creators for a sensitive-skin ampoule”')}
                </div>
                <div className="mt-3 text-[11px] font-bold text-[#7C3AED]">{tx('직업이 약사로 확인된 인플루언서만 · 반응 좋은 순', 'Verified pharmacists only · by engagement')}</div>
                <ul className="mt-2 divide-y divide-[#0B0F1A]/[0.06]">
                  {EXAMPLE_ROWS.map((r, i) => (
                    <li key={r.name} className="flex items-center gap-3 py-3">
                      <span className="w-6 text-center text-xs font-black text-[#7C3AED]">{i + 1}</span>
                      <span className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-white text-sm font-black" style={{ background: r.color }}>{r.name.slice(-2, -1)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-black">{r.name}</span>
                          <span className="rounded-full bg-[#F3EEFF] px-1.5 py-0.5 text-[10px] font-black text-[#7C3AED]">{r.tag}</span>
                        </div>
                        <p className="truncate text-[11px] md:text-xs font-medium text-[#6B7390]">{r.reason}</p>
                      </div>
                      <span className="shrink-0 text-right">
                        <span className="block text-[10px] text-[#A6ADC6] font-bold">{tx('팔로워', 'Followers')}</span>
                        <span className="block text-sm font-black tabular-nums">{r.followers}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="hidden md:flex absolute -bottom-8 -left-10 items-center gap-2 rounded-2xl bg-white border border-[#0B0F1A]/[0.08] shadow-[0_28px_60px_-30px_rgba(11,15,26,0.5)] px-4 py-3 home-float-slow-lg">
                <Link2 size={15} className="text-[#2563EB]" />
                <span className="text-xs font-black">{tx('참고 게시물 링크로도 찾을 수 있어요', 'Or search with a reference post link')}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 한 번에 ── */}
      <section className="py-14 md:py-24 bg-white">
        <div className="container mx-auto px-4 sm:px-6">
          <p className="text-center text-xs md:text-sm font-black text-[#7C3AED]">{tx('찾기부터 성과까지', 'From discovery to results')}</p>
          <h2 className="mt-2 text-center text-[1.5rem] md:text-[2.6rem] font-black tracking-tighter font-display">
            {tx('인플루언서 마케팅을 한 곳에서', 'All of influencer marketing, in one place')}
          </h2>
          <div className="mt-10 md:mt-14 grid gap-4 md:gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <div key={s.title} className="rounded-3xl bg-[#F7F8FC] border border-[#0B0F1A]/[0.06] p-5 md:p-7">
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white shadow-sm">
                    <s.icon size={20} className="text-[#7C3AED]" strokeWidth={2.4} />
                  </span>
                  <span className="text-2xl font-black text-[#0B0F1A]/10">0{i + 1}</span>
                </div>
                <h3 className="mt-5 text-base md:text-lg font-black">{s.title}</h3>
                <p className="mt-2 text-xs md:text-sm font-medium leading-relaxed text-[#5B6382]">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 랭킹 기준 ── */}
      <section className="py-14 md:py-24">
        <div className="container mx-auto px-4 sm:px-6 grid gap-10 lg:grid-cols-2 items-center">
          <div>
            <p className="text-xs md:text-sm font-black text-[#7C3AED]">{tx('랭킹 기준', 'How we rank')}</p>
            <h2 className="mt-2 text-[1.5rem] md:text-[2.4rem] leading-tight font-black tracking-tighter font-display">
              {tx('팔로워 수가 아니라', 'Not follower counts —')}<br />{tx('평소 반응으로 골라요', 'everyday engagement')}
            </h2>
            <p className="mt-4 text-sm md:text-base font-medium leading-relaxed text-[#4A5273]">
              {tx(
                '최근 게시물의 중앙값으로 보기 때문에 한 번만 크게 터진 계정은 위로 오지 않아요. 이벤트 · 키워드 댓글로 부풀려진 반응은 보정하고, 회사 · 쇼핑몰 · 연예인 · AI 계정은 빼요.',
                'We use medians of recent posts, so one viral post can’t lift an account. Giveaway and keyword comments are corrected; brands, shops, celebrities and AI accounts are excluded.',
              )}
            </p>
          </div>
          <div className="rounded-3xl bg-white border border-[#0B0F1A]/[0.07] p-6 md:p-8 shadow-sm">
            {[
              { label: tx('댓글', 'Comments'), pct: 55, color: '#7C3AED' },
              { label: tx('조회수', 'Views'), pct: 30, color: '#2563EB' },
              { label: tx('좋아요', 'Likes'), pct: 15, color: '#0F9D6E' },
            ].map((x) => (
              <div key={x.label} className="mb-5 last:mb-0">
                <div className="flex justify-between text-sm font-black">
                  <span>{x.label}</span>
                  <span className="tabular-nums" style={{ color: x.color }}>{x.pct}%</span>
                </div>
                <div className="mt-2 h-2.5 rounded-full bg-[#F1F3F9]">
                  <div className="h-full rounded-full" style={{ width: `${x.pct}%`, background: x.color }} />
                </div>
              </div>
            ))}
            <p className="mt-6 text-xs font-bold text-[#8B93AE]">{tx('최근 30일에 2개 이상 올린, 지금 활동 중인 계정만 들어와요.', 'Only active accounts (2+ posts in the last 30 days).')}</p>
          </div>
        </div>
      </section>

      {/* ── 인플루언서 ── */}
      <section className="py-14 md:py-20 bg-white">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="rounded-[2rem] bg-[#0B1221] text-white p-7 md:p-12 grid gap-8 md:grid-cols-[1.3fr_1fr] items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#93C5FD]">
                <Users size={14} /> {tx('인플루언서라면', 'For creators')}
              </span>
              <h2 className="mt-3 text-[1.4rem] md:text-[2.2rem] leading-tight font-black tracking-tighter font-display">
                {tx('브랜드 캠페인 제안을 받고,', 'Get brand campaign offers,')}<br />{tx('진행과 정산은 한 곳에서', 'run and settle them in one place')}
              </h2>
              <ul className="mt-5 space-y-2 text-sm font-medium text-white/75">
                <li>· {tx('카카오로 1분 가입', 'Sign up in a minute with Kakao')}</li>
                <li>· {tx('캠페인 기획안 · 초안 · 업로드를 링크 하나로 진행', 'Drafts and uploads through one link')}</li>
                <li>· {tx('정산 서류와 지급 현황 확인', 'Track settlement and payouts')}</li>
              </ul>
            </div>
            <div className="flex md:justify-end">
              <button
                type="button"
                onClick={onCreatorSignup}
                className="inline-flex w-full md:w-auto items-center justify-center gap-1.5 bg-white text-[#0B1221] px-7 py-3.5 rounded-full text-sm md:text-base font-black hover:bg-blue-50"
              >
                {tx('인플루언서로 가입하기', 'Join as a creator')}
                <ArrowRight size={17} strokeWidth={2.8} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── 마무리 ── */}
      <section className="py-16 md:py-24 text-center">
        <div className="container mx-auto px-4 sm:px-6">
          <h2 className="text-[1.5rem] md:text-[2.6rem] font-black tracking-tighter font-display">
            {tx('지금 우리 브랜드에 맞는 인플루언서를 찾아보세요', 'Find influencers who fit your brand today')}
          </h2>
          <button
            type="button"
            onClick={onBrandSignup}
            className="mt-7 inline-flex items-center gap-1.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-8 py-4 rounded-full text-sm md:text-base font-black shadow-[0_12px_28px_-12px_rgba(124,58,237,0.8)]"
          >
            {tx('브랜드로 시작하기', 'Start as a brand')}
            <ArrowRight size={17} strokeWidth={2.8} />
          </button>
        </div>
      </section>
    </div>
  );
};

export default HomeLanding;
