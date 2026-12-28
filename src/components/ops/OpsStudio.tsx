import React from 'react';
import { OpsPage, Card, PrimaryButton, GhostButton } from './OpsShell';

/**
 * 콘텐츠 스튜디오 — 고정 AI 모델에게 실제 상품을 입힌 사진을 먼저 보여 주고, 대표가 확정하면
 * 릴스 · 캡션을 만든다(사진 확인 전에는 영상을 만들지 않는다). 아직 연결 전이라 예시 화면이다.
 */
const STEPS = [
  ['1단계', '모델 사진', 'done'],
  ['2단계 · 지금', '대표님 확인', 'now'],
  ['3단계', '릴스 영상', 'next'],
  ['4단계', '캡션 · 업로드', 'next'],
] as const;

const OpsStudio: React.FC<{ onOpenMenu: () => void }> = ({ onOpenMenu }) => (
  <OpsPage title="콘텐츠 스튜디오" onOpenMenu={onOpenMenu} sample>
    <ol className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
      {STEPS.map(([step, name, state]) => (
        <li key={name} className={`rounded-xl p-4 ${state === 'done' ? 'bg-slate-900 text-white' : state === 'now' ? 'bg-blue-50 text-blue-800' : 'border border-slate-200 bg-white text-slate-900'}`}>
          <p className={`text-xs ${state === 'done' ? 'text-slate-300' : state === 'now' ? '' : 'text-slate-500'}`}>{step}</p>
          <p className="mt-0.5 text-sm font-semibold">{name}</p>
        </li>
      ))}
    </ol>

    <Card className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">고정 모델 착장컷 3장</h2>
        <span className="text-xs text-slate-500">손 2개 · 질감 · 실물 일치 검수 통과</span>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {['룩 1 · 크롭 니트 + 청바지', '룩 2 · 크롭 니트 + 롱스커트', '룩 3 · 차콜 + 슬랙스'].map((l, i) => (
          <div key={l} className="space-y-2">
            <div className={`flex aspect-[9/16] items-end rounded-xl p-3 text-xs text-slate-600 ${['bg-slate-200', 'bg-stone-200', 'bg-zinc-200'][i]}`}>{l}</div>
            <p className="text-xs text-slate-700">✓ 실물과 같음</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <span className="text-xs text-slate-500">사진을 확정해야 영상을 만들어요 · 15초 릴스는 크레딧을 많이 써요</span>
        <div className="flex gap-2">
          <GhostButton disabled>수정 요청</GhostButton>
          <PrimaryButton disabled>사진 확정하고 릴스 만들기</PrimaryButton>
        </div>
      </div>
    </Card>

    <Card>
      <h2 className="text-base font-semibold text-slate-900">캡션 초안</h2>
      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">{'#광고 · AI 가상 모델이 착용한 이미지예요\n요즘 제일 많이 입는 크롭 니트, 세 가지로 코디해 봤어요.\n댓글에 "니트" 남겨 주시면 상품 링크 보내 드릴게요.'}</p>
    </Card>
  </OpsPage>
);

export default OpsStudio;
