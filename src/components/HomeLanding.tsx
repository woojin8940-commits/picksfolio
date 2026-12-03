import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * 메인 홈(2026-12, 3차).
 *
 * 한 가지를 크게: 브랜드가 실제로 적는 요청 한 줄이 그대로 헤드라인이 된다(몇 가지 예시가 한 번씩 타이핑된다).
 * 나머지는 조용하게 — 흰 바탕, 남색 글자, 픽스폴리오 파랑은 행동(버튼 · 진행 표시)에만.
 * 인플루언서 랭킹 데이터 · 순위 기준은 노출하지 않는다. 화면 예시는 이름 · 숫자 없는 모양뿐이다.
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

const REQUESTS_KO = ['약사 인플루언서 10명 찾아줘', '30대 직장인 출근룩 잘 올리는 분', '민감성 피부 진정 앰플, 솔직하게 리뷰해 줄 분'];
const REQUESTS_EN = ['Find 10 pharmacist creators', 'Office-wear creators in their 30s', 'Honest reviewers for a calming serum'];

/** 요청 문장을 한 글자씩 적고, 잠시 뒤 다음 예시로. 움직임을 줄인 환경에서는 첫 문장만 그대로. */
function useTypedRequest(list: string[]) {
  const [i, setI] = useState(0);
  const [n, setN] = useState(0);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (reduced) return;
    const full = list[i];
    const t = window.setTimeout(
      () => {
        if (n < full.length) setN(n + 1);
        else { setI((i + 1) % list.length); setN(0); }
      },
      n < full.length ? 70 : 2600,
    );
    return () => window.clearTimeout(t);
  }, [i, n, list, reduced]);
  return reduced ? list[0] : list[i].slice(0, n);
}

/** 히어로 오른쪽: 리스트업 결과 화면의 모양(이름 · 숫자 없이). 인플루언서마다 최근 게시물 3편. */
const ResultSketch: React.FC<{ title: string; sub: string }> = ({ title, sub }) => {
  const tones = [
    ['#C9D6F2', '#E6ECF8', '#D7DEEC'],
    ['#E4DCEF', '#D9E3F3', '#ECEFF5'],
    ['#D5E6EA', '#E8EDF5', '#CFD9EE'],
  ];
  return (
    <div className="rounded-[20px] border bg-white" style={{ borderColor: LINE }}>
      <div className="flex items-baseline justify-between border-b px-5 py-4" style={{ borderColor: LINE }}>
        <span className="text-[15px] font-semibold" style={{ color: INK }}>{title}</span>
        <span className="text-xs" style={{ color: MUTED }}>{sub}</span>
      </div>
      <ul>
        {tones.map((row, r) => (
          <li key={r} className="flex items-center gap-4 border-b px-5 py-4 last:border-b-0" style={{ borderColor: LINE }}>
            <span className="w-4 text-sm font-semibold tabular-nums" style={{ color: r === 0 ? BLUE : MUTED }}>{r + 1}</span>
            <span className="h-10 w-10 shrink-0 rounded-full" style={{ background: row[0] }} />
            <span className="min-w-0 flex-1 space-y-2">
              <span className="block h-2.5 rounded-full" style={{ width: ['62%', '48%', '56%'][r], background: '#CBD3E1' }} />
              <span className="block h-2 rounded-full" style={{ width: ['80%', '70%', '76%'][r], background: '#E6EAF1' }} />
            </span>
            <span className="hidden gap-1.5 sm:flex">
              {row.map((c, k) => (
                <span key={k} className="relative h-[60px] w-[45px] overflow-hidden rounded-md" style={{ background: c }}>
                  <span className="absolute inset-x-1.5 bottom-1.5 h-1 rounded-full bg-white/80" />
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** 인플루언서 진행 링크의 모양: 단계 체크. */
const PhoneSketch: React.FC<{ steps: string[]; current: number; title: string }> = ({ steps, current, title }) => (
  <div className="mx-auto w-[260px] rounded-[36px] border border-white/15 bg-white/[0.04] p-2.5">
    <div className="rounded-[28px] bg-white px-5 pb-7 pt-6">
      <span className="mx-auto mb-6 block h-1.5 w-14 rounded-full bg-slate-200" />
      <span className="block text-[15px] font-semibold" style={{ color: INK }}>{title}</span>
      <span className="mt-1.5 block h-2 w-28 rounded-full bg-slate-100" />
      <ol className="mt-6 space-y-4">
        {steps.map((s, i) => {
          const done = i < current;
          const now = i === current;
          return (
            <li key={s} className="flex items-center gap-3">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                style={done ? { background: BLUE, color: '#fff' } : now ? { border: `1.5px solid ${BLUE}`, color: BLUE } : { border: `1.5px solid ${LINE}`, color: '#A3ADBF' }}
              >
                {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className="text-sm" style={{ color: done || now ? INK : '#A3ADBF', fontWeight: now ? 600 : 400 }}>{s}</span>
            </li>
          );
        })}
      </ol>
      <span className="mt-7 block rounded-xl py-3 text-center text-sm font-semibold text-white" style={{ background: BLUE }}>
        {steps[current]}
      </span>
    </div>
  </div>
);

const HomeLanding: React.FC<Props> = ({ onBrandSignup, onBrandLogin, onCreatorSignup }) => {
  const { language } = useLanguage();
  const en = language === 'en';
  const tx = (ko: string, eng: string) => (en ? eng : ko);
  const typed = useTypedRequest(en ? REQUESTS_EN : REQUESTS_KO);

  const flow = [
    {
      title: tx('찾기', 'Find'),
      body: tx(
        '원하는 인플루언서를 문장으로 적거나 참고 게시물 링크를 넣으면, 조건에 맞는 사람만 골라 평소 반응이 좋은 순서로 보여 드려요. 최근 게시물과 조회수 · 좋아요 · 댓글도 같이 봐요.',
        'Describe who you need or paste a reference post. We pick only creators who fit and show them by everyday engagement, with recent posts and their numbers.',
      ),
    },
    {
      title: tx('진행', 'Run'),
      body: tx(
        '캠페인을 열면 인플루언서는 링크 하나로 배송 정보, 기획안, 영상 초안, 업로드 링크를 차례로 보내요. 브랜드는 누가 어디까지 왔는지 한 화면에서 확인해요.',
        'Open a campaign and creators send shipping info, plans, drafts and upload links through one link. You see who is where on one screen.',
      ),
    },
    {
      title: tx('성과', 'Measure'),
      body: tx(
        '올라간 콘텐츠의 조회 · 도달 · 저장을 캠페인별로 모아 보고, 반응이 좋은 콘텐츠는 그 자리에서 파트너십 광고로 집행해요.',
        'Views, reach and saves are collected per campaign, and your best posts can run as partnership ads right away.',
      ),
    },
  ];

  return (
    <div className="bg-white" style={{ color: INK }}>
      {/* 히어로: 브랜드가 적는 요청 한 줄 */}
      <section className="mx-auto max-w-[1180px] px-5 pb-20 pt-28 md:px-8 md:pb-28 md:pt-40">
        <div className="grid items-end gap-14 lg:grid-cols-[1.25fr_1fr] lg:gap-16">
          <div>
            <p className="text-[15px] font-medium" style={{ color: MUTED }}>
              {tx('브랜드는 이렇게 한 줄만 적으면 돼요', 'All a brand has to write is one line')}
            </p>
            <h1
              className="mt-5 min-h-[3.3em] text-[2.6rem] font-bold leading-[1.12] tracking-[-0.045em] sm:min-h-[2.3em] sm:text-[3.4rem] lg:text-[4.1rem]"
              aria-label={(en ? REQUESTS_EN : REQUESTS_KO)[0]}
            >
              <span aria-hidden className="mr-[0.04em] font-semibold lg:-ml-[0.45em]" style={{ color: BLUE }}>“</span>
              <span aria-hidden>{typed}</span>
              <span aria-hidden className="ml-1 inline-block h-[0.82em] w-[3px] translate-y-[0.08em] animate-pulse motion-reduce:animate-none" style={{ background: BLUE }} />
            </h1>
            <p className="mt-7 max-w-[34rem] text-[17px] leading-[1.75]" style={{ color: MUTED }}>
              {tx(
                '픽스폴리오가 조건에 맞는 인플루언서를 찾아 드리고, 제안부터 콘텐츠 업로드 · 성과까지 한 흐름으로 이어 드려요.',
                'Picksfolio finds creators who fit, then carries you from the offer through uploads and results in one flow.',
              )}
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4">
              <button
                type="button"
                onClick={onBrandSignup}
                className="rounded-xl px-7 py-4 text-[16px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ background: BLUE, outlineColor: BLUE }}
              >
                {tx('브랜드로 시작하기', 'Start as a brand')}
              </button>
              <button type="button" onClick={onBrandLogin} className="text-[15px] font-medium underline decoration-1 underline-offset-[6px] hover:opacity-70" style={{ color: INK, textDecorationColor: '#B8C2D6' }}>
                {tx('이미 브랜드 계정이 있어요', 'I already have a brand account')}
              </button>
            </div>
          </div>
          <ResultSketch title={tx('추천 인플루언서', 'Recommended')} sub={tx('조건에 맞는 순', 'Best fit first')} />
        </div>
      </section>

      {/* 흐름: 찾기 → 진행 → 성과 (실제 순서라 번호를 쓴다) */}
      <section style={{ background: MIST }}>
        <div className="mx-auto max-w-[1180px] px-5 py-20 md:px-8 md:py-28">
          <h2 className="max-w-[22ch] text-[1.9rem] font-bold leading-[1.25] tracking-[-0.035em] md:text-[2.6rem]">
            {tx('찾는 일부터 성과까지, 한 흐름으로 이어져요', 'From finding to results, in one flow')}
          </h2>
          <ol className="relative mt-14 grid gap-12 md:mt-20 md:grid-cols-3 md:gap-10">
            <span aria-hidden className="absolute left-0 right-0 top-[15px] hidden h-px md:block" style={{ background: '#CBD3E1' }} />
            {flow.map((f, i) => (
              <li key={f.title} className="relative">
                <span className="relative flex h-[31px] w-[31px] items-center justify-center rounded-full text-sm font-semibold text-white" style={{ background: i === 0 ? BLUE : INK }}>
                  {i + 1}
                </span>
                <h3 className="mt-6 text-[1.35rem] font-bold tracking-[-0.03em]">{f.title}</h3>
                <p className="mt-3 max-w-[30rem] text-[15.5px] leading-[1.8]" style={{ color: MUTED }}>{f.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 인플루언서 쪽: 링크 하나로 진행 */}
      <section style={{ background: INK }} className="text-white">
        <div className="mx-auto grid max-w-[1180px] items-center gap-14 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-[1fr_auto] lg:gap-24">
          <div>
            <h2 className="max-w-[18ch] text-[1.9rem] font-bold leading-[1.25] tracking-[-0.035em] md:text-[2.6rem]">
              {tx('인플루언서는 앱 설치 없이 링크 하나로 진행해요', 'Creators follow one link, no app needed')}
            </h2>
            <p className="mt-6 max-w-[32rem] text-[17px] leading-[1.75] text-white/70">
              {tx(
                '해야 할 일이 순서대로 보이니 묻고 답하는 메시지가 줄어요. 단계가 끝날 때마다 브랜드 화면에 바로 반영돼요.',
                'Each step is laid out in order, so fewer back-and-forth messages. Every finished step shows up on the brand side right away.',
              )}
            </p>
            <button
              type="button"
              onClick={onCreatorSignup}
              className="mt-9 rounded-xl border border-white/25 px-6 py-3.5 text-[15px] font-semibold text-white transition-colors hover:bg-white/10"
            >
              {tx('인플루언서로 시작하기', 'Join as a creator')}
            </button>
          </div>
          <PhoneSketch
            title={tx('캠페인 진행', 'Campaign')}
            steps={en ? ['Shipping info', 'Content plan', 'Video draft', 'Upload link'] : ['배송 정보 입력', '기획안 제출', '영상 초안 제출', '업로드 링크 제출']}
            current={2}
          />
        </div>
      </section>

      {/* 마무리 */}
      <section className="mx-auto max-w-[1180px] px-5 py-24 md:px-8 md:py-32">
        <div className="flex flex-col gap-8 border-t pt-14 md:flex-row md:items-end md:justify-between" style={{ borderColor: LINE }}>
          <h2 className="max-w-[20ch] text-[1.9rem] font-bold leading-[1.25] tracking-[-0.035em] md:text-[2.6rem]">
            {tx('이번 캠페인에 맞는 인플루언서, 한 줄로 찾아보세요', 'Find the right creators for your next campaign')}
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
      </section>
    </div>
  );
};

export default HomeLanding;
