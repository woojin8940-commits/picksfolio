import React from 'react';
import { OpsPage, Card, PrimaryButton } from './OpsShell';

/**
 * 상품 등록 — 도매 · 상품 링크를 넣으면 AI 가 상세페이지를 끝까지 읽고 상품명 · 설명 · 사이즈표 ·
 * FAQ 를 만든다. 원본과 다른 정보는 표시한다. 아직 AI 연결 전이라 예시 결과를 보여 준다.
 */
const OpsProduct: React.FC<{ onNext: () => void; onOpenMenu: () => void }> = ({ onNext, onOpenMenu }) => (
  <OpsPage title="상품 등록" onOpenMenu={onOpenMenu} sample>
    <Card className="space-y-3">
      <label htmlFor="ops-plink" className="text-sm font-semibold text-slate-900">도매 · 상품 링크나 사진을 넣어 주세요</label>
      <div className="flex flex-wrap gap-2">
        <input id="ops-plink" type="url" disabled placeholder="https://sinsangmarket.kr/goods/…" className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none" />
        <PrimaryButton disabled>상세페이지 끝까지 읽기</PrimaryButton>
      </div>
      <ol className="flex flex-wrap gap-2 text-xs">
        {['1 링크 넣기', '2 AI가 상세 이미지까지 분석', '3 결과 확인', '4 콘텐츠 스튜디오로 보내기'].map((s, i) => (
          <li key={s} className={`rounded-full px-3 py-1.5 ${i === 2 ? 'bg-slate-900 text-white' : i < 2 ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>{s}</li>
        ))}
      </ol>
    </Card>

    <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card className="space-y-4">
        <div>
          <p className="text-xs text-slate-500">추천 상품명</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900">부드러운 울 혼방 크롭 니트 (아이보리)</p>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {[['소재', '울 30 · 아크릴 70'], ['핏', '크롭 · 여유 있는 품'], ['컬러', '아이보리 · 차콜']].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs text-slate-500">{k}</p>
              <p className="mt-1 text-sm text-slate-900">{v}</p>
            </div>
          ))}
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">설명 문구</p>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700">까슬거림 없이 부드럽게 감기는 울 혼방 니트예요. 짧은 기장이라 하이웨이스트 하의와 잘 맞고, 어깨선이 살짝 내려와 여리여리한 핏이 나와요.</p>
        </div>
        <div className="space-y-1.5 text-sm text-slate-700">
          <p className="font-semibold text-slate-900">자주 묻는 질문 (자동 생성)</p>
          <p>Q. 정사이즈인가요? — 여유 있게 나와 평소 사이즈를 추천해요.</p>
          <p>Q. 비침이 있나요? — 아이보리는 밝은 이너를 추천해요.</p>
        </div>
      </Card>
      <div className="space-y-3">
        <div className="rounded-2xl bg-amber-50 p-5">
          <p className="text-sm font-semibold text-amber-900">원본과 다른 부분 1곳</p>
          <p className="mt-1 text-sm leading-relaxed text-amber-900/80">원본은 총장 50cm인데 문구 초안에 "48cm"로 적혀 있어요. 원본 기준으로 고쳐 둘게요.</p>
        </div>
        <Card className="space-y-3">
          <p className="text-sm text-slate-500">스마트스토어 · 자사몰용 복사본도 같이 만들어요.</p>
          <PrimaryButton className="w-full" onClick={onNext}>승인하고 모델컷 만들기</PrimaryButton>
        </Card>
      </div>
    </div>
  </OpsPage>
);

export default OpsProduct;
