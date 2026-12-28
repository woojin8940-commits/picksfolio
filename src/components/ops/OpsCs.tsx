import React from 'react';
import { OpsPage, Card, PrimaryButton, GhostButton } from './OpsShell';

/**
 * CS · 리뷰 — 반복 문의를 분류해 답변 초안을 쓰고(발송은 승인 후), 불만 리뷰에서 상세페이지 보완점을
 * 찾는다. 한 유형을 수정 없이 계속 승인하면 "규칙으로 정하기"를 제안한다. 아직 연결 전이라 예시다.
 */
const DRAFTS = [
  { tag: '사이즈', warn: false, q: '"크롭 니트 어깨가 몇 cm예요?" · 에이블리', a: '어깨는 52cm예요. 여유 있는 핏이라 평소 사이즈로 입으시면 예뻐요!' },
  { tag: '배송', warn: false, q: '"언제 발송돼요?" · 무신사', a: '내일 오후 출고 예정이에요. 출고되면 송장번호를 바로 알려 드릴게요.' },
  { tag: '교환', warn: true, q: '"사이즈 교환 가능할까요?" · 자사몰', a: '수령 후 7일 안에 교환 가능해요. 마이페이지에서 신청해 주시면 회수 기사님이 방문해요.' },
];

const OpsCs: React.FC<{ onFixProduct: () => void; onOpenMenu: () => void }> = ({ onFixProduct, onOpenMenu }) => (
  <OpsPage title="CS · 리뷰" onOpenMenu={onOpenMenu} sample>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-blue-50 px-5 py-4">
      <p className="min-w-0 flex-1 text-sm text-blue-900">배송 문의 답변을 30건 연속으로 수정 없이 승인하셨어요. 앞으로 배송 문의는 자동으로 답할까요?</p>
      <PrimaryButton disabled>규칙으로 정하기</PrimaryButton>
    </div>

    <Card className="!pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <h2 className="text-base font-semibold text-slate-900">답변 초안 12건</h2>
        <PrimaryButton disabled className="!bg-slate-900">12건 일괄 승인</PrimaryButton>
      </div>
      {DRAFTS.map((d) => (
        <div key={d.q} className="flex flex-wrap gap-3 border-t border-slate-100 py-4">
          <span className={`h-fit rounded-full px-2.5 py-1 text-xs ${d.warn ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{d.tag}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">{d.q}</p>
            <p className="mt-1 text-sm text-slate-700">{d.a}</p>
          </div>
        </div>
      ))}
    </Card>

    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">리뷰에서 찾은 불만: "생각보다 짧아요" 5건</p>
        <p className="mt-1 text-sm text-slate-500">상세페이지에 "키 165 기준 배꼽 위 기장" 문구를 추가할까요?</p>
      </div>
      <GhostButton onClick={onFixProduct}>상세페이지에 추가</GhostButton>
    </Card>
  </OpsPage>
);

export default OpsCs;
