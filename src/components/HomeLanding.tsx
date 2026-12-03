import React from 'react';
import { ArrowRight, BarChart3, CheckCircle2, Megaphone, Search, Sparkles } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * 메인 홈(2026-12 개편 · 2차).
 *
 * 픽스폴리오 색(파랑 · 남색)으로 담백하게. 브랜드를 먼저: AI 리스트업으로 찾고 → 캠페인 진행 → 성과 · Meta 광고.
 * 인플루언서 랭킹 데이터와 순위 기준은 홈에 노출하지 않는다(가입한 브랜드에게만).
 * 화면 미리보기는 실제 데이터가 아닌 모양만 그린 예시다(이름 · 숫자 없음).
 */

interface Props {
  onBrandSignup: () => void;
  onBrandLogin: () => void;
  onCreatorSignup: () => void;
}

const BLUE = '#2563EB';
const NAVY = '#0F1B33';

/** 이름 · 숫자 없이 모양만: 회색 막대. */
const Bar: React.FC<{ w: string; h?: string; tone?: string }> = ({ w, h = 'h-2', tone = 'bg-slate-200' }) => <span className={`block ${h} ${w} rounded-full ${tone}`} />;

/** 히어로 오른쪽: 대시보드 창 모양(사이드바 + AI 검색 + 결과 줄). */
const DashboardMock: React.FC<{ label: string; query: string }> = ({ label, query }) => (
  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_40px_80px_-40px_rgba(15,27,51,0.45)]">
    <div className="flex items-center gap-1.5 border-b border-slate-100 px-4 py-2.5">
      <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
      <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
      <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
    </div>
    <div className="flex">
      <div className="hidden w-32 shrink-0 space-y-3 p-4 sm:block" style={{ background: NAVY }}>
        <span className="block text-[11px] font-black tracking-tight text-white">PICKSFOLIO<span className="text-blue-400">.</span></span>
        {[70, 85, 60, 75, 55].map((w, i) => (
          <span key={i} className={`block h-2 rounded-full ${i === 1 ? 'bg-blue-400/80' : 'bg-white/15'}`} style={{ width: `${w}%` }} />
        ))}
      </div>
      <div className="min-w-0 flex-1 p-4 md:p-5">
        <div className="rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-3">
          <span className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            <Sparkles className="h-3 w-3" /> {label}
          </span>
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate text-xs font-medium text-slate-700">{query}</span>
          </div>
        </div>
        <ul className="mt-3 divide-y divide-slate-100">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="flex items-center gap-3 py-2.5">
              <span className="w-4 text-center text-xs font-bold text-blue-600">{i + 1}</span>
              <span className="h-8 w-8 shrink-0 rounded-full bg-gradient-to-br from-slate-200 to-slate-100" />
              <span className="min-w-0 flex-1 space-y-1.5">
                <Bar w={['w-24', 'w-20', 'w-28', 'w-16'][i]} tone="bg-slate-300" />
                <Bar w={['w-40', 'w-32', 'w-36', 'w-44'][i]} h="h-1.5" />
              </span>
              <span className="hidden grid-cols-3 gap-3 sm:grid">
                <Bar w="w-8" />
                <Bar w="w-8" />
                <Bar w="w-8" />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  </div>
);

const HomeLanding: React.FC<Props> = ({ onBrandSignup, onBrandLogin, onCreatorSignup }) => {
  const { language } = useLanguage();
  const en = language === 'en';
  const tx = (ko: string, eng: string) => (en ? eng : ko);

  const features = [
    {
      icon: Sparkles,
      title: tx('AI 인플루언서 리스트업', 'AI influencer list-up'),
      desc: tx(
        '원하는 인플루언서를 문장으로 적거나 참고 게시물 링크만 넣으세요. 조건에 정확히 맞는 인플루언서를 평소 반응이 좋은 순서로 골라 드려요.',
        'Describe who you need or paste a reference post. AI picks creators who truly fit, ordered by everyday engagement.',
      ),
      points: [tx('직업 · 분야 · 분위기까지 이해', 'Understands roles, niches and tone'), tx('한국 · 해외 · 틱톡', 'Korea, overseas and TikTok')],
    },
    {
      icon: Megaphone,
      title: tx('캠페인 진행 관리', 'Campaign management'),
      desc: tx(
        '배송 정보, 기획안, 영상 초안, 업로드까지 인플루언서는 링크 하나로 진행하고, 브랜드는 한 화면에서 확인해요.',
        'Creators move through shipping, drafts and uploads with one link; brands track it all on one screen.',
      ),
      points: [tx('단계별 진행 링크 · 일정 관리', 'Step links and schedule tracking'), tx('파트너십 광고 코드 수집', 'Partnership ad codes collected')],
    },
    {
      icon: BarChart3,
      title: tx('성과 · Meta 광고', 'Results & Meta ads'),
      desc: tx(
        '올라간 콘텐츠의 조회 · 도달 · 저장 성과를 모아 보고, 반응 좋은 콘텐츠는 그 자리에서 Meta 광고로 돌려요.',
        'See views, reach and saves for every post, and boost the best ones as Meta ads right away.',
      ),
      points: [tx('캠페인 · 기간별 성과 내보내기', 'Export results by campaign or period'), tx('파트너십 광고 바로 집행', 'Run partnership ads instantly')],
    },
  ];

  return (
    <div className="bg-white text-slate-900">
      {/* ── 히어로 ── */}
      <section className="relative overflow-hidden border-b border-slate-100 pb-16 pt-28 md:pb-24 md:pt-36">
        <div aria-hidden className="absolute inset-x-0 top-0 -z-0 h-[420px] bg-gradient-to-b from-blue-50/70 to-transparent" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-[1.05fr_1fr]">
          <div className="text-center lg:text-left">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-white px-3 py-1 text-xs font-semibold text-blue-600">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600" /> {tx('브랜드를 위한 인플루언서 마케팅', 'Influencer marketing for brands')}
            </span>
            <h1 className="mt-5 text-[2rem] font-bold leading-[1.2] tracking-tight sm:text-[2.6rem] md:text-[3.2rem] md:leading-[1.15]">
              {en ? (
                <>From finding influencers<br />to results, <span style={{ color: BLUE }}>in one place</span></>
              ) : (
                <>인플루언서 찾기부터<br />성과까지, <span style={{ color: BLUE }}>한 곳에서</span></>
              )}
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed text-slate-500 md:text-lg lg:mx-0">
              {tx(
                'AI가 우리 브랜드에 맞는 인플루언서를 골라 드리고, 캠페인 진행과 성과 · Meta 광고까지 픽스폴리오 하나로 관리하세요.',
                'AI finds influencers that fit your brand. Run campaigns, track results and boost with Meta ads, all in Picksfolio.',
              )}
            </p>
            <div className="mt-8 flex flex-col justify-center gap-2.5 sm:flex-row lg:justify-start">
              <button
                type="button"
                onClick={onBrandSignup}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg px-6 py-3.5 text-[15px] font-semibold text-white shadow-sm transition hover:opacity-90"
                style={{ background: BLUE }}
              >
                {tx('브랜드로 시작하기', 'Start as a brand')} <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onBrandLogin}
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-6 py-3.5 text-[15px] font-semibold text-slate-700 hover:border-slate-300"
              >
                {tx('브랜드 로그인', 'Brand log in')}
              </button>
            </div>
            <p className="mt-5 text-xs text-slate-400">{tx('월 결제 · 부가세 포함 · 언제든 해지', 'Monthly billing · VAT included · Cancel anytime')}</p>
          </div>
          <div className="mx-auto w-full max-w-[560px]">
            <DashboardMock label={tx('AI 인플루언서 리스트업', 'AI list-up')} query={tx('30대 직장인 출근룩을 올리는 패션 크리에이터 20명', '20 fashion creators posting office looks')} />
          </div>
        </div>
      </section>

      {/* ── 기능 3가지 ── */}
      <section className="py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="text-center">
            <p className="text-sm font-semibold" style={{ color: BLUE }}>{tx('픽스폴리오로 할 수 있는 일', 'What you can do')}</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight md:text-[2.2rem]">{tx('찾고, 진행하고, 성과를 보는 것까지', 'Find, run and measure')}</h2>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {features.map((f, i) => (
              <div key={f.title} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 md:p-7">
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50">
                    <f.icon className="h-5 w-5" style={{ color: BLUE }} strokeWidth={2} />
                  </span>
                  <span className="text-xs font-semibold text-slate-300">0{i + 1}</span>
                </div>
                <h3 className="mt-5 text-lg font-bold">{f.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-500">{f.desc}</p>
                <ul className="mt-5 space-y-2 border-t border-slate-100 pt-4">
                  {f.points.map((p) => (
                    <li key={p} className="flex items-center gap-2 text-[13px] font-medium text-slate-600">
                      <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: BLUE }} /> {p}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 진행 순서 ── */}
      <section className="border-y border-slate-100 bg-slate-50/70 py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="text-center text-2xl font-bold tracking-tight md:text-[2rem]">{tx('이렇게 진행돼요', 'How it works')}</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [tx('조건 입력', 'Describe'), tx('원하는 인플루언서를 문장이나 참고 게시물로 알려 주세요', 'Tell us who you need in a sentence or a post link')],
              [tx('AI 리스트업', 'AI list-up'), tx('조건에 맞는 인플루언서를 반응 좋은 순서로 받아요', 'Get matching creators ranked by engagement')],
              [tx('캠페인 진행', 'Run'), tx('선택한 인플루언서와 링크 하나로 진행해요', 'Work with selected creators through one link')],
              [tx('성과 확인', 'Measure'), tx('성과를 모아 보고 잘된 콘텐츠는 광고로', 'Track results and boost the winners')],
            ].map(([t, d], i) => (
              <li key={t} className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
                <span className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: BLUE }}>{i + 1}</span>
                <p className="mt-3 text-[15px] font-bold">{t}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── 인플루언서 ── */}
      <section className="py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid items-center gap-8 rounded-2xl p-7 text-white md:grid-cols-[1.4fr_1fr] md:p-12" style={{ background: NAVY }}>
            <div>
              <p className="text-sm font-semibold text-blue-300">{tx('인플루언서라면', 'For creators')}</p>
              <h2 className="mt-2 text-2xl font-bold leading-snug tracking-tight md:text-[2rem]">
                {tx('브랜드 협업 제안을 받고,', 'Get brand offers,')}<br />{tx('진행과 정산까지 한 곳에서', 'run and settle them in one place')}
              </h2>
              <p className="mt-3 text-sm text-white/60">{tx('카카오로 1분 가입 · 진행은 링크 하나로 · 정산 현황 확인', 'Sign up with Kakao · One link to run · Track payouts')}</p>
            </div>
            <div className="flex md:justify-end">
              <button
                type="button"
                onClick={onCreatorSignup}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-white px-6 py-3.5 text-[15px] font-semibold md:w-auto"
                style={{ color: NAVY }}
              >
                {tx('인플루언서로 가입하기', 'Join as a creator')} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── 마무리 ── */}
      <section className="pb-20 pt-4 text-center md:pb-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="text-2xl font-bold tracking-tight md:text-[2.2rem]">{tx('우리 브랜드에 맞는 인플루언서, 지금 찾아보세요', 'Find influencers who fit your brand')}</h2>
          <button
            type="button"
            onClick={onBrandSignup}
            className="mt-7 inline-flex items-center gap-1.5 rounded-lg px-7 py-3.5 text-[15px] font-semibold text-white hover:opacity-90"
            style={{ background: BLUE }}
          >
            {tx('브랜드로 시작하기', 'Start as a brand')} <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
};

export default HomeLanding;
