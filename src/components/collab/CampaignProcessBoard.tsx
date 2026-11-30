import React, { useEffect, useMemo, useState } from 'react';
import { apiService } from '../../services/apiService';
import { copyText } from '../../utils/clipboard';
import { openPostcodeSearch } from '../../utils/daumPostcode';
import { formatPhone, formatPhoneInput } from '../../utils/formatters';
import {
  CAPTION_MAX_LENGTH,
  StoryboardScene,
  emptyScene,
  normalizeScenes,
  parseAnchor,
  sceneAnchor,
  sceneIsEmpty,
  scenesToBody,
} from '../../utils/collabScenes';
import SceneTextarea from './SceneTextarea';
import {
  CollabStepTurn,
  collabStepTurns,
  nextCollabAction,
  COLLAB_SETTLEMENT_STEP_ENABLED,
  waitingCollabStep,
} from '../../utils/collabNextAction';

/**
 * 캠페인 진행 프로세스 — 한 화면에 모든 단계.
 *
 *   1. 콘텐츠 가이드   브랜드가 가이드 파일을 올리고, 인플루언서가 확인한다
 *   2. 제품 배송       인플루언서가 주소를 적고, 브랜드가 보낸다
 *   3. 기획안 피드백   인플루언서 기획안 입력칸 "바로 밑"에 브랜드 피드백칸
 *   4. 영상 피드백     초안 영상과 인스타 본문 캡션 "바로 밑"에 브랜드 피드백칸
 *   5. 업로드          게시물 링크 · 업로드 확인 · 광고 파트너십 코드
 *   6. 정산            인플루언서가 신분증 사본 · 계좌를 내고, 담당자가 지급일을 잡는다
 *
 * 여섯 번째 칸은 업로드가 확인된 뒤에만 열린다. 업로드 확인으로 협업은 끝나지만 돈은
 * 그때부터 움직이는데, 그 왕복(서류 제출 → 담당자 확인 → 지급일 통보 → 입금)이
 * 전부 카카오톡·메일에 있었다. 인플루언서는 "언제 들어오나"를 물어봐야 알 수 있었고,
 * 담당자는 어느 협업의 계좌인지 짝을 맞춰야 했다. 협업 한 줄 안으로 옮긴다.
 *
 * 정산 칸에서 브랜드가 보는 것은 두 줄뿐이다 — 이 협업의 정산금과, 픽스폴리오가 자기
 * 입금을 확인했는지. 브랜드는 인플루언서에게 개별 송금을 하지 않고(픽스폴리오에 한 번
 * 보낸다) 서류를 받고 지급일을 잡고 입금하는 것은 담당자의 일이다. 한동안 브랜드에게도
 * "제출 완료 / 지급 예정일"까지 보여 줬는데, 그것은 브랜드가 손댈 수도 확인할 수도 없는
 * 남의 일정을 사람 수만큼 읽게 만들었다. 서버도 브랜드 응답에서는 정산 덩어리를 비우고
 * 입금 접수 여부 하나만 보낸다 — 화면에서 가리는 것만으로는 개발자 도구로 그대로 열린다.
 *
 * 브랜드와 인플루언서가 같은 컴포넌트를 쓴다. 예전에는 양쪽 화면이 따로 있어서 같은
 * 단계를 서로 다른 이름과 다른 순서로 보고 있었다 — 브랜드는 "대본 피드백", 인플루언서는
 * "구성안 제출"이 같은 칸이라는 걸 알 방법이 없었다. 한 파일에서 그리면 그 어긋남이
 * 생길 자리가 없다.
 *
 * 펼침은 한 번에 하나. 다섯 단계를 전부 펼쳐 두면 지금 할 일이 어느 것인지가 다시
 * 사라진다. 기본값은 "지금 단계"다.
 */

type BoardRole = 'influencer' | 'brand' | 'manager';

/** 단계 입력 링크 한 줄 — 링크 주소 · 복사 · 열어 보기. */
const StageLinkRow: React.FC<{ token: string; label: string; onNotify: (m: string, t?: 'success' | 'error') => void }> = ({ token, label, onNotify }) => {
  const url = `${window.location.origin}/w/${token}`;
  return (
    <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50/50 px-3 py-2.5">
      <p className="text-[12.5px] font-black text-blue-700">{`${label} 입력 링크`}</p>
      <p className="text-[12.5px] text-slate-500 font-medium mt-0.5">인플루언서 · 고객사에게 보내면 가입 없이 이 단계를 입력하고 확인할 수 있어요.</p>
      <div className="mt-2 flex items-center gap-1.5">
        <input readOnly value={url} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-slate-600" />
        <button
          type="button"
          onClick={() => {
            void copyText(url).then((ok) => onNotify(ok ? `${label} 링크를 복사했어요.` : '복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.', ok ? 'success' : 'error'));
          }}
          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black whitespace-nowrap"
        >
          복사
        </button>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-600 whitespace-nowrap"
        >
          열기
        </a>
      </div>
    </div>
  );
};

/**
 * 정산 정보(직접 운영 협업) — 링크를 보내 인플루언서에게 정산 서류를 받고, 받은 내용을 연다.
 * 주민등록번호 · 계좌번호 원문과 서류 파일은 누를 때만 서버에서 받아 온다(목록에는 가린 값만).
 */
const PayoutPanel: React.FC<{
  collabId: string;
  token: string;
  docs: any;
  onRefresh: () => Promise<any> | void;
  onNotify: (m: string, t?: 'success' | 'error') => void;
}> = ({ collabId, token, docs, onRefresh, onNotify }) => {
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<{ rrn: string; accountNumber: string } | null>(null);
  useEffect(() => { setRevealed(null); }, [docs?.submittedAt]);
  const url = token ? `${window.location.origin}/pay/${token}` : '';
  const call = async (action: string, payload: Record<string, any> = {}) => {
    setBusy(true);
    const res = await apiService.collabAction(collabId, action, payload, undefined, 'brand');
    setBusy(false);
    if (res.error) onNotify(res.error, 'error');
    return res.error ? null : res;
  };
  const makeLink = async (rotate: boolean) => {
    if (rotate && !window.confirm('새 링크를 만들면 지금 링크는 더 이상 열리지 않아요. 바꿀까요?')) return;
    const res = await call('payout_link', { rotate });
    if (!res) return;
    await onRefresh();
    const next = `${window.location.origin}/pay/${res.token}`;
    const ok = await copyText(next);
    onNotify(ok ? '정산 정보 링크를 복사했어요.' : '링크를 만들었어요.');
  };
  const openFile = async (which: 'doc' | 'bankbook') => {
    const win = window.open('', '_blank');
    const res = await call('payout_doc_file', { which });
    if (!res) { win?.close(); return; }
    const bin = atob(String(res.data || ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: String(res.type || 'application/octet-stream') }));
    if (win) win.location.href = blobUrl;
    else window.location.href = blobUrl;
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  };
  const copy = async (text: string, label: string) => {
    onNotify((await copyText(text)) ? `${label}를 복사했어요.` : '복사하지 못했어요.', 'success');
  };
  const individual = docs?.payeeType === 'individual';
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start gap-3 py-1.5">
      <span className="w-24 shrink-0 text-[12.5px] font-bold text-slate-400">{label}</span>
      <span className="min-w-0 flex-1 text-[13px] font-bold text-slate-800 break-all">{value}</span>
    </div>
  );
  return (
    <div className="border-t border-slate-100 px-4 py-4">
      <div className="flex items-center gap-2">
        <p className="text-sm font-black text-slate-900">정산 정보</p>
        <span className={`px-2 py-0.5 rounded-md text-[12px] font-black ${docs ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
          {docs ? '제출 완료' : '미제출'}
        </span>
      </div>
      <p className="text-[12.5px] text-slate-500 font-medium mt-0.5 break-keep">
        링크를 보내면 인플루언서가 가입 없이 신분증 또는 사업자등록증, 통장 사본과 입금 계좌를 보내요. 입력한 내용은 암호화해 보관해요.
      </p>

      {token ? (
        <div className="mt-2 flex items-center gap-1.5">
          <input readOnly value={url} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-slate-600" />
          <button type="button" onClick={() => void copy(url, '링크')} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black whitespace-nowrap">복사</button>
          <a href={url} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-600 whitespace-nowrap">열기</a>
          <button type="button" disabled={busy} onClick={() => void makeLink(true)} className="px-2.5 py-1.5 rounded-lg text-[12px] font-black text-slate-400 hover:text-slate-700 whitespace-nowrap disabled:opacity-40">새 링크</button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void makeLink(false)}
          className="mt-2 w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-black disabled:opacity-50"
        >
          정산 정보 링크 만들기
        </button>
      )}

      {docs && (
        <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
          {row('구분', individual ? '개인(프리랜서) · 3.3% 원천징수 대상' : '사업자 · 세금계산서 확인')}
          {row(individual ? '이름' : '상호', docs.payeeName)}
          {individual
            ? row('주민등록번호', (
                <span className="inline-flex items-center gap-2">
                  {revealed?.rrn || docs.rrnMasked}
                  {revealed?.rrn && <button type="button" onClick={() => void copy(revealed.rrn, '주민등록번호')} className="text-[12px] font-black text-blue-600">복사</button>}
                </span>
              ))
            : row('사업자등록번호', (
                <span className="inline-flex items-center gap-2">
                  {docs.businessNumber}
                  <button type="button" onClick={() => void copy(docs.businessNumber, '사업자등록번호')} className="text-[12px] font-black text-blue-600">복사</button>
                </span>
              ))}
          {row('입금 계좌', (
            <span className="inline-flex items-center gap-2 flex-wrap">
              {`${docs.bankName} ${revealed?.accountNumber || docs.accountMasked} · ${docs.accountHolder}`}
              {revealed?.accountNumber && <button type="button" onClick={() => void copy(revealed.accountNumber, '계좌번호')} className="text-[12px] font-black text-blue-600">복사</button>}
            </span>
          ))}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {!revealed && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await call('payout_docs_reveal');
                  if (res) setRevealed({ rrn: String(res.rrn || ''), accountNumber: String(res.accountNumber || '') });
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black disabled:opacity-50"
              >
                {individual ? '주민번호 · 계좌번호 보기' : '계좌번호 보기'}
              </button>
            )}
            {docs.hasDoc && (
              <button type="button" disabled={busy} onClick={() => void openFile('doc')} className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-700 disabled:opacity-50">
                {individual ? '신분증 사본' : '사업자등록증'}
              </button>
            )}
            {docs.hasBankbook && (
              <button type="button" disabled={busy} onClick={() => void openFile('bankbook')} className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-black text-slate-700 disabled:opacity-50">
                통장 사본
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm('받은 정산 정보(주민등록번호 · 계좌 · 서류 사본)를 삭제할까요? 되돌릴 수 없어요.')) return;
                if (await call('payout_docs_delete')) {
                  onNotify('정산 정보를 삭제했어요.');
                  await onRefresh();
                }
              }}
              className="ml-auto px-3 py-1.5 rounded-lg text-[12.5px] font-black text-red-500 hover:bg-red-50 disabled:opacity-50"
            >
              삭제
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/** 마감일 바꾸기 한 줄. 날짜를 고르고 '변경'을 누른다. */
const DueChanger: React.FC<{ current: string; busy: boolean; onChange: (nextDue: string) => Promise<boolean> }> = ({ current, busy, onChange }) => {
  const [value, setValue] = React.useState(current.slice(0, 10));
  React.useEffect(() => { setValue(current.slice(0, 10)); }, [current]);
  const changed = /^\d{4}-\d{2}-\d{2}$/.test(value) && value !== current.slice(0, 10);
  return (
    <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
      <span className="text-[12.5px] font-black text-slate-500 whitespace-nowrap">마감일</span>
      <input
        type="date"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-800"
      />
      <button
        type="button"
        disabled={!changed || busy}
        onClick={() => void onChange(value)}
        className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black disabled:opacity-40 whitespace-nowrap"
      >
        변경
      </button>
    </div>
  );
};

type Props = {
  collabId: string;
  role: BoardRole;
  detail: any;
  onRefresh: () => Promise<any> | void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
  /** 이 단계를 펼친 채로 연다. 브랜드가 "제품 배송" 줄에서 들어왔는데 가이드가
   *  펼쳐져 있으면, 보러 온 것을 다시 찾아 눌러야 한다. */
  focusStep?: StepKey | '';
  /**
   * 이 단계 하나만 그린다.
   *
   * 보드의 "기획안" 칸에서 들어왔으면 그 화면에서 할 일은 기획안을 읽고 피드백을 쓰는
   * 것 하나다. 그런데 다섯 줄이 전부 남아 있으면, 펼쳐 둔 한 줄이 나머지 네 줄 사이에
   * 끼어 있어서 "내가 무엇을 보러 들어왔는지"를 화면이 다시 말해 주지 않는다. 보러 온
   * 단계만 남기면 그 줄이 곧 화면의 제목이 된다. 나머지 단계는 아래 "전체 단계 보기"
   * 한 번으로 되돌아온다 — 지난 단계를 되짚을 길까지 막지는 않는다.
   */
  onlyStep?: StepKey | '';
  /**
   * 브랜드가 이 단계의 검토를 끝냈다.
   *
   * 검토 완료를 누르면 이 화면에는 "검토 완료 · 다음 단계로 넘어갔습니다" 한 줄만
   * 남는다. 그 줄을 보러 여기까지 들어온 사람은 없다 — 다음 할 일은 다른 인플루언서의
   * 다른 단계이고, 그것은 진행사항 목록에 있다. 그래서 끝낸 순간 목록으로 돌려보낸다.
   * 부모가 이 콜백을 주지 않으면 예전처럼 이 화면에 남는다(담당자 화면 등).
   */
  onStepComplete?: (step: StepKey) => void;
};

type StepKey = 'guide' | 'shipping' | 'plan' | 'video' | 'upload' | 'settlement';

const STEPS: { key: StepKey; title: string; lead: string }[] = [
  { key: 'guide', title: '콘텐츠 가이드', lead: '브랜드가 올린 가이드를 확인합니다.' },
  { key: 'shipping', title: '제품 배송', lead: '받을 주소를 남기면 브랜드가 발송합니다.' },
  { key: 'plan', title: '기획안 피드백', lead: '기획안을 쓰면 바로 아래에 피드백이 붙습니다.' },
  { key: 'video', title: '영상 피드백', lead: '초안 영상과 본문 캡션에 브랜드가 피드백을 남깁니다.' },
  { key: 'upload', title: '업로드', lead: '게시물 링크와 광고 파트너십 코드를 남깁니다.' },
  { key: 'settlement', title: '정산', lead: '신분증 사본과 계좌를 내면 담당자가 지급일을 잡습니다.' },
];

/** 예전 아홉 단계 협업의 단계 이름까지 같은 칸으로 끌어온다(서버와 같은 표). */
const STAGE_KEYS: Record<StepKey, string[]> = {
  guide: ['guide'],
  shipping: ['shipping'],
  plan: ['plan', 'script', 'script_review'],
  video: ['video', 'content', 'content_review'],
  // 'settlement' 는 예전 아홉 단계 묶음에서 업로드 확인 뒤에 붙던 이름이라 upload
  // 칸이 그대로 이어받는다. 새 정산 칸은 collab_stages 를 보지 않고
  // collab_settlement_info 만 본다 — 여기에 'settlement' 를 또 넣으면 옛 협업의
  // 업로드 칸과 정산 칸이 같은 단계 행을 두고 서로 다른 말을 한다.
  upload: ['upload', 'confirm', 'settlement'],
  settlement: [],
};

/**
 * 파일 선택창에 넘길 형식 목록.
 *
 * `video/*` 같은 와일드카드를 쓰지 않는다. 와일드카드를 주면 안드로이드 WebView 가
 * 카메라·파일앱을 묶은 자기 선택 창(영어)을 띄우는데, 형식을 하나씩 적으면 기기의
 * 파일 선택 화면으로 바로 들어가고 그 화면은 시스템 언어(한국어)로 그려진다.
 * 목록은 서버가 받아 주는 확장자(_shared/upload-media.mts)와 맞춰 둔다.
 */
const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska';
const IMAGE_DOC_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,application/pdf';
const DOC_ACCEPT = `${IMAGE_DOC_ACCEPT},${VIDEO_ACCEPT}`;

/** 서버(`/api/upload-url`)가 막는 크기와 같은 숫자. 안내 문구에만 쓴다. */
const UPLOAD_MAX_MB = 200;

const inputCls =
  'w-full text-xs font-medium border border-slate-200 rounded-lg px-3 py-2.5 bg-white focus:outline-none focus:border-slate-400 transition-colors';

/**
 * 값이 들어간 칸은 눈에 다르게 보여야 한다.
 *
 * 배송 정보를 다 적고 저장한 뒤에도 칸이 전부 흰색이면 "저장이 된 건가, 비어 있는
 * 건가"를 알 수 없다 — 실제로 값이 들어 있는데도 빈칸처럼 읽혔다. 채워진 칸은
 * 옅은 초록 배경과 진한 글씨로 바꾼다.
 */
const fieldCls = (value: string) =>
  String(value || '').trim()
    ? 'w-full text-xs font-bold text-slate-900 border border-emerald-200 bg-emerald-50/60 rounded-lg px-3 py-2.5 focus:outline-none focus:border-emerald-400 transition-colors'
    : inputCls;

/**
 * 장면 칸은 한 단계 작은 글씨로 둔다.
 *
 * 설명은 대여섯 줄이 보통인데, 다른 입력칸(택배사 · 송장번호)과 같은 크기로 두면
 * 모바일에서 장면 하나가 화면을 다 덮어서 앞뒤 장면을 함께 볼 수 없었다. 글씨를
 * 줄이고 좌우 여백을 좁혀, 같은 높이에 설명이 끝까지 들어오게 한다.
 *
 * 다만 휴대폰(≤768px)에서는 index.css 가 모든 입력칸의 글씨를 16px 로 못 박는다 —
 * iOS 사파리가 16px 보다 작은 칸에 커서를 놓으면 화면을 확대해 버리기 때문이다.
 * 그래서 아래 text-[12.5px] 는 데스크톱 값이고, 휴대폰에서 장면 칸이 커 보이는 것은
 * 그 확대 방지 규칙 때문이다. 대신 줄간격(leading-snug)과 위아래 여백을 좁혀
 * 같은 16px 로도 장면 하나가 화면을 덜 차지하게 한다.
 */
const sceneFieldCls = (value: string) =>
  String(value || '').trim()
    ? 'w-full text-[12.5px] md:text-xs font-bold text-slate-900 border border-emerald-200 bg-emerald-50/60 rounded-lg px-2.5 py-2 focus:outline-none focus:border-emerald-400 transition-colors'
    : 'w-full text-[12.5px] md:text-xs font-medium border border-slate-200 rounded-lg px-2.5 py-2 bg-white focus:outline-none focus:border-slate-400 transition-colors';

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block">
    <span className="block text-[12px] font-black text-slate-400 mb-1">{label}</span>
    {children}
  </label>
);

const fmtDate = (value?: string | null) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

const CampaignProcessBoard: React.FC<Props> = ({ collabId, role, detail, onRefresh, onNotify, focusStep, onlyStep, onStepComplete }) => {
  /**
   * 복사 버튼 한 곳. 결과를 보고 알린다.
   *
   * 예전에는 `navigator.clipboard?.writeText(...)` 를 부르고 끝냈다. 클립보드가
   * 없는 모바일 인앱 브라우저에서는 아무 일도 일어나지 않았고(?. 가 조용히
   * 넘어간다), 권한이 거절되면 아무도 받지 않는 거절된 프라미스가 남았다.
   */
  const copyToClipboard = async (text: string, label: string) => {
    if (await copyText(text)) onNotify(`${label}을 복사했습니다.`);
    else onNotify(`${label} 복사에 실패했습니다. 직접 선택해 복사해 주세요.`, 'error');
  };

  const stages = useMemo(() => (Array.isArray(detail?.stages) ? detail.stages : []), [detail]);
  const deliverables = useMemo(() => (Array.isArray(detail?.deliverables) ? detail.deliverables : []), [detail]);
  const feedbacks = useMemo(() => (Array.isArray(detail?.feedbacks) ? detail.feedbacks : []), [detail]);
  const guideline = detail?.guideline || {};
  const guideFiles: any[] = Array.isArray(guideline.files) ? guideline.files : [];
  const shipping = detail?.shipping || {};
  const settlement = detail?.settlement || {};
  /**
   * 브랜드가 픽스폴리오에 보내는 일괄 정산금이 들어왔는가(담당자 응답에만 있다).
   *
   * 인플루언서 지급은 이 입금 뒤에만 할 수 있는 일이다 — 먼저 보내면 픽스폴리오 돈이
   * 나가고, 브랜드가 늦게 보내거나 금액이 어긋나도 회수할 방법이 없다. 서버도 같은
   * 규칙으로 막지만(complete_settlement), 담당자가 눌러 보고 거절 메시지로 배우는
   * 대신 버튼이 처음부터 잠겨 있어야 한다. 입금 확인은 캠페인 정산 탭에서 한다.
   */
  const brandSettlement = detail?.brandSettlement || null;
  const brandPaid = !brandSettlement || Boolean(brandSettlement.received);
  /**
   * 브랜드 응답에도 이 한 가지는 온다 — "내 입금이 접수됐는가". 브랜드 정산 칸의
   * '완료'가 이 값이고, 인플루언서 지급 진행과는 무관하다.
   */
  const brandReceived = Boolean(brandSettlement?.received);
  const collab = detail?.collab || {};
  /** 브랜드가 인스타 링크로 직접 추가 · 운영하는 협업(도구 모드). 마감일을 브랜드가 바로 바꾼다. */
  const selfRun = role === 'brand' && collab.selfManaged === true;
  const isInfluencer = role === 'influencer';
  const isBrandSide = role === 'brand' || role === 'manager';
  /** 정산 지급은 담당자만 한다. 브랜드는 같은 칸을 읽기만 한다. */
  const isManager = role === 'manager';
  /** 확정 보수. 0원(제품 협찬형)이면 정산 칸 자체가 없다. */
  const settlementFee = Number(detail?.terms?.fee ?? settlement.fee ?? 0);
  /**
   * 브랜드가 픽스폴리오에 보낼 광고비(담당자·브랜드 응답에만 있다).
   *
   * 인플루언서 보수와 같은 숫자가 아니다 — 담당자가 명단에 적고 브랜드가 그걸 보고
   * 고른 제시가이며, 보수와의 차액이 픽스폴리오 마진이다. 브랜드 칸에 보수를 그리면
   * 브랜드가 보낼 금액이 보수와 같아져 마진이 사라지고, 담당자가 조건표를 확정하기
   * 전이라 보수가 비어 있을 때는 업로드까지 끝낸 협업에 0원이 찍힌다.
   */
  const brandBillAmount = Number(detail?.billing?.brandAmount ?? 0);
  /** 정산 칸에 적는 금액. 브랜드는 자기가 보낼 광고비, 나머지는 인플루언서 보수. */
  const settlementAmount = role === 'brand' ? brandBillAmount : settlementFee;
  /** 정산 칸을 그릴 수 있는가. 업로드 확인 전에는 무엇에 쓰는 서류인지 알 수 없다. */
  // 정산 단계를 닫아 둔 동안(COLLAB_SETTLEMENT_STEP_ENABLED)에는 어느 역할에게도 그리지 않는다.
  const settlementOpen =
    COLLAB_SETTLEMENT_STEP_ENABLED && settlementAmount > 0 && Boolean(collab.uploadConfirmedAt);
  /**
   * 인플루언서가 열어 볼 가이드가 실제로 있는가.
   *
   * 파일만 세면 안 된다. 가이드는 파일 · 메모 · 링크 세 가지로 오고, 메모만 적어 둔
   * 캠페인에서는 파일이 0개다 — 그러면 인플루언서 쪽에 확인 버튼이 서지 않아 이 단계가
   * 닫히지 않고, 브랜드는 영원히 "가이드를 올려 주세요"를 본다.
   */
  const guideReady =
    guideFiles.length > 0 ||
    Boolean(String(guideline.note || '').trim()) ||
    Boolean(String(guideline.url || '').trim());

  const stageOf = (step: StepKey) =>
    stages.find((s: any) => STAGE_KEYS[step].includes(String(s.stageKey))) || null;

  /** 그 단계의 마지막 제출물. 버전을 쌓으므로 항상 최신 하나만 본다. */
  const workOf = (step: StepKey) => {
    const rows = deliverables.filter(
      (d: any) => STAGE_KEYS[step].includes(String(d.stageKey)) || String(d.kind) === step,
    );
    return rows.length ? rows[rows.length - 1] : null;
  };

  /**
   * 브랜드가 검토할 초안 영상이 실제로 올라와 있는가.
   *
   * 본문 캡션은 영상보다 먼저 저장될 수 있다 — AI 가 써 준 본문을 먼저 반영하거나,
   * 본문 캡션 피드백만 고쳐 다시 내는 경우다(save_step_work 의 captionOnly). 그래서
   * "영상 단계에 제출물이 있다"만으로 제출 완료로 읽으면, 브랜드 화면에는 열어 볼
   * 영상이 없는 검토 요청이 뜬다. 링크로 받던 시절의 제출물도 영상으로 본다.
   */
  const videoFilePresent = (): boolean => {
    const work = workOf('video');
    return Boolean(
      String(work?.payload?.fileUrl || '').trim() || String(work?.payload?.link || '').trim(),
    );
  };

  const feedbacksOf = (step: StepKey) =>
    feedbacks.filter(
      (f: any) => String(f.anchor) === step || STAGE_KEYS[step].includes(String(f.stageKey)),
    );

  const doneOf = (step: StepKey): boolean => {
    const stage = stageOf(step);
    const stageDone = stage ? ['done', 'skipped'].includes(String(stage.status)) : false;
    if (step === 'guide') return stageDone;
    if (step === 'shipping') return stageDone || String(shipping.status) === 'shipped';
    if (step === 'upload') return stageDone || Boolean(collab.uploadConfirmedAt);
    // 정산은 단계 행이 아니라 실제 지급으로 닫힌다. 정산할 것이 없는 협업(0원)은
    // 열리지 않은 칸이므로 완료로 그려도 진행을 잘못 말하지 않는다.
    // 브랜드의 정산 칸은 인플루언서 지급이 아니라 자기 입금의 접수로 닫힌다.
    // 브랜드 응답에는 settlement.paidAt 이 없으므로 그대로 두면 영원히 진행 중이다.
    if (step === 'settlement') {
      if (!settlementOpen) return true;
      if (role === 'brand') return brandReceived;
      return Boolean(settlement.paidAt);
    }
    return stageDone;
  };

  /** 브랜드가 이 단계에 피드백을 남겨 다시 인플루언서 차례가 된 상태. */
  const revisionOf = (step: StepKey): boolean => String(stageOf(step)?.status || '') === 'revision';

  /**
   * 아직 열리지 않은 단계라면, 무엇이 끝나야 열리는지.
   *
   * 단계에는 순서가 있다. 기획안 검토가 끝나기 전에는 영상 초안을 낼 수 없고, 영상
   * 검토가 끝나기 전에는 업로드를 할 수 없다 — 확정되지 않은 기획안으로 찍은 영상은
   * 브랜드가 피드백을 남기는 순간 다시 찍어야 하는 영상이 되기 때문이다. 서버도 같은
   * 판정으로 제출을 막는다(save_step_work).
   *
   * 그런데 예전에는 잠긴 단계에도 입력칸이 그대로 펼쳐져 있었다. 그러면 인플루언서는
   * 순서를 모른 채 영상을 다 올린 뒤에야 거절을 만나고, 그 시점에 이미 촬영은 끝나
   * 있다. 열리지 않은 칸은 입력칸 대신 "무엇이 끝나야 열리는지"를 보여 준다.
   *
   * 잠금은 기획안 · 영상 · 업로드에만 건다. 가이드와 배송은 앞 단계와 무관하게 미리
   * 채워 두는 편이 서로 빠르고(주소를 먼저 남겨 두는 일이 흔하다), 서버도 그 둘은
   * 막지 않는다. 정산은 업로드 확인으로만 열린다(settlementOpen).
   */
  const lockedBy = (step: StepKey): string => {
    if (!['plan', 'video', 'upload'].includes(step)) return '';
    const stage = stageOf(step);
    // 단계 행이 없으면(예전 아홉 단계 묶음 등) 순서를 판정할 근거가 없다 — 막지 않는다.
    if (!stage || String(stage.status) !== 'pending') return '';
    const seq = Number(stage.seq ?? 0);
    const blocker = stages
      .filter((s: any) => Number(s.seq ?? 0) < seq && !['done', 'skipped'].includes(String(s.status)))
      .sort((a: any, b: any) => Number(a.seq ?? 0) - Number(b.seq ?? 0))[0];
    if (!blocker) return '';
    // 화면의 다섯 칸 이름으로 말한다. 단계 행의 title 은 예전 이름일 수 있다.
    const mapped = STEPS.find(st => STAGE_KEYS[st.key].includes(String(blocker.stageKey)));
    return mapped?.title || String(blocker.title || '앞 단계');
  };

  /**
   * 입력을 마쳤고 상대의 차례가 된 단계인가.
   *
   * 완료(done)와는 다르다 — 기획안을 올려도 브랜드가 확인하기 전까지 단계는 닫히지
   * 않는다. 그런데 그 사이를 "진행 전"과 같은 회색으로 두면, 다 적어 놓고도 화면상
   * 아무 일도 일어나지 않은 것처럼 보인다. 채워 넣은 것이 있으면 색이 들어와야 한다.
   */
  const submittedOf = (step: StepKey): boolean => {
    if (doneOf(step) || revisionOf(step)) return false;
    const stageSubmitted = String(stageOf(step)?.status || '') === 'submitted';
    if (step === 'shipping') return Boolean(shipping.filled);
    if (step === 'plan') return Boolean(workOf('plan')) || stageSubmitted;
    if (step === 'video') return videoFilePresent() || stageSubmitted;
    if (step === 'upload') return Boolean(collab.uploadUrl) || stageSubmitted;
    if (step === 'settlement') return Boolean(settlement.submitted);
    return stageSubmitted;
  };

  /**
   * 지금 누가 무엇을 해야 하는가.
   *
   * 단계의 완료 여부와는 다른 값이다. 배송 단계는 "아직 안 끝났다"는 것만으로는 아무
   * 말도 하지 않는다 — 주소를 기다리는 중인지(인플루언서 차례) 발송을 기다리는
   * 중인지(브랜드 차례)에 따라 화면에 떠야 하는 문장이 정반대다. 판정은 목록 카드와
   * 같은 함수(collabNextAction)에서 가져온다. 카드에 "배송 정보 입력 필요"가 떠서
   * 들어왔는데 이 화면이 다른 단계를 펼쳐 두면 다시 찾아 눌러야 한다.
   */
  const actionInput = useMemo(
    () => ({
      steps: {
        guide: { status: String(stageOf('guide')?.status || ''), submitted: Boolean(workOf('guide')) },
        shipping: { status: String(stageOf('shipping')?.status || ''), submitted: Boolean(shipping.filled) },
        plan: { status: String(stageOf('plan')?.status || ''), submitted: Boolean(workOf('plan')) },
        video: { status: String(stageOf('video')?.status || ''), submitted: videoFilePresent() },
        upload: { status: String(stageOf('upload')?.status || ''), submitted: Boolean(collab.uploadUrl) },
      },
      shipping: { filled: Boolean(shipping.filled), status: String(shipping.status || '') },
      uploadUrl: String(collab.uploadUrl || ''),
      uploadConfirmedAt: collab.uploadConfirmedAt || null,
      settlement: {
        submitted: Boolean(settlement.submitted),
        payoutDate: String(settlement.payoutDate || ''),
        paidAt: settlement.paidAt || null,
      },
      fee: settlementFee,
      guideReady,
      collabStatus: String(collab.status || ''),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detail],
  );

  const turns = useMemo(() => collabStepTurns(actionInput, role), [actionInput, role]);
  const myAction = useMemo(() => nextCollabAction(actionInput, role), [actionInput, role]);
  const waitingStep = useMemo(() => waitingCollabStep(actionInput, role), [actionInput, role]);
  const turnOf = (step: StepKey): CollabStepTurn | null => turns[step] || null;

  const states = useMemo(() => {
    const done = STEPS.map(s => doneOf(s.key));
    const currentIndex = done.findIndex(d => !d);
    return STEPS.map((s, i) => ({
      ...s,
      done: done[i],
      submitted: submittedOf(s.key),
      revision: revisionOf(s.key),
      current: i === currentIndex,
      /** 내가 손대야 하는 단계 하나. 색과 배지가 여기에 붙는다. */
      action: myAction?.key === s.key,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, myAction?.key]);

  /**
   * 처음 펼쳐 둘 단계.
   *
   * 예전에는 "완료되지 않은 첫 단계"를 펼쳤다. 그러면 브랜드가 가이드를 올리지 않은
   * 협업에서는 인플루언서가 열 것이 없는 가이드 칸을 보게 되고, 정작 지금 적어야 하는
   * 배송지 칸은 접힌 채 회색으로 남았다. 내 차례인 단계를 펼친다.
   */
  const currentKey = myAction?.key || states.find(s => s.current)?.key || 'upload';
  const [open, setOpen] = useState<StepKey | ''>(focusStep || currentKey);
  useEffect(() => {
    setOpen(currentKey);
  }, [currentKey]);
  // 보러 온 단계가 있으면 그것이 이긴다. 브랜드가 배송 줄에서 열었는데 "지금 단계"가
  // 가이드라서 가이드가 펼쳐지면, 주소를 보려고 한 번 더 눌러야 한다.
  useEffect(() => {
    if (focusStep) setOpen(focusStep);
  }, [focusStep]);

  /**
   * 한 단계만 보고 있는 중인가.
   *
   * 들어온 단계가 바뀌면 다시 그 단계 하나로 돌아간다 — 기획안을 보다가 전체를 펼쳐 둔
   * 뒤 영상 초안 칸에서 다른 사람을 열면, 펼쳐 둔 상태가 따라와서 또 다섯 줄이 된다.
   */
  const [showAllSteps, setShowAllSteps] = useState(false);
  useEffect(() => {
    setShowAllSteps(false);
  }, [onlyStep, collabId]);

  const soloStep = onlyStep && STEPS.some(s => s.key === onlyStep) ? (onlyStep as StepKey) : '';
  const solo = Boolean(soloStep) && !showAllSteps;
  // 정산 칸은 업로드 확인 전에는 아예 그리지 않는다. 촬영도 시작하지 않은 시점에
  // "신분증 사본" 줄이 보이면 무엇에 쓰는 서류인지 알 수 없고, 보수가 없는
  // 협찬형 협업에는 정산할 것이 없다. 브랜드에게도 확인 뒤에는 열리지만, 그 안에는
  // 인플루언서 지급 진행 대신 이 협업의 정산금과 입금 접수 여부만 적힌다.
  // 직접 운영하는 협업은 브랜드가 인플루언서에게 직접 보내고 보드에서 "지급 완료"만 누른다 — 서류 칸이 없다.
  const shownStates = states
    .filter(s => s.key !== 'settlement' || (settlementOpen && collab.selfManaged !== true))
    // 배송 없음으로 건너뛴 배송 단계는 그리지 않는다.
    .filter(s => s.key !== 'shipping' || String(stageOf('shipping')?.status || '') !== 'skipped');
  const visibleStates = solo ? shownStates.filter(s => s.key === soloStep) : shownStates;

  const [busy, setBusy] = useState(false);

  // 방금 피드백을 전달한 단계 — 버튼 자리에 '전달 완료'를 남겨 눌렸는지 헷갈리지 않게 한다.
  const [sentStep, setSentStep] = useState<StepKey | ''>('');
  const act = async (action: string, payload: Record<string, any>, okMessage: string) => {
    setBusy(true);
    const res = await apiService.collabAction(collabId, action, payload, undefined, role);
    setBusy(false);
    if (res.error) {
      onNotify(res.error, 'error');
      return false;
    }
    onNotify(okMessage);
    await onRefresh();
    return true;
  };

  /**
   * 파일 하나를 올린다. 큰 파일은 apiService 가 조각으로 나눠 보낸다.
   *
   * 예전에는 크기와 상관없이 요청 한 번에 담아 보냈고, Netlify Functions 의 본문
   * 한도(약 6MB)를 넘는 초안 영상은 함수에 닿기도 전에 끊겼다 — 그래서 영상 파일은
   * 사실상 한 번도 올라가지 않았고, 화면에는 "파일 업로드에 실패했습니다." 만 떴다.
   * 이제 파일은 우리 함수를 거치지 않고 브라우저에서 스토리지로 곧장 올라간다. 사유는
   * 서버·스토리지가 보낸 문장을 그대로 보여 주고, 몇십 초가 걸리는 업로드는 진행률을
   * 함께 적는다(표시가 없으면 사람은 멈춘 줄 알고 창을 닫는다).
   */
  const putFile = async (file: File): Promise<{ url?: string; error?: string }> => {
    setBusy(true);
    setUploadPct(0);
    const res = await apiService.uploadAttachment(`collab-${collabId}`, file, setUploadPct);
    setUploadPct(-1);
    setBusy(false);
    return res;
  };

  /** 올라가는 중임을 알리는 한 줄. 진행률이 없으면 큰 파일에서 화면이 멈춘 것처럼 보인다. */
  const renderUploadProgress = () =>
    uploadPct < 0 ? null : (
      <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2">
        <p className="text-[12px] font-black text-blue-700">
          파일 올리는 중 · {Math.round(uploadPct * 100)}%
        </p>
        <div className="mt-1.5 h-1.5 rounded-full bg-blue-100 overflow-hidden">
          <div
            className="h-full bg-blue-600 transition-all duration-200"
            style={{ width: `${Math.max(2, Math.round(uploadPct * 100))}%` }}
          />
        </div>
        <p className="text-[12px] font-bold text-blue-600/80 mt-1">
          파일이 저장소로 바로 올라갑니다. 이 화면을 닫지 말아 주세요.
        </p>
      </div>
    );

  // ── 1. 콘텐츠 가이드 ─────────────────────────────────────────────────
  const [guideFile, setGuideFile] = useState<File | null>(null);

  const uploadGuide = async () => {
    if (!guideFile) return;
    const up = await putFile(guideFile);
    if (!up.url) {
      onNotify(up.error || '파일 업로드에 실패했습니다.', 'error');
      return;
    }
    const fileUrl = up.url;
    const ok = await act(
      'add_asset',
      { kind: 'guide', title: guideFile.name, fileUrl, fileName: guideFile.name, mimeType: guideFile.type },
      '가이드 파일을 올렸습니다.',
    );
    if (ok) setGuideFile(null);
  };

  // ── 2. 제품 배송 ────────────────────────────────────────────────────
  const [ship, setShip] = useState({
    recipient: '', phone: '', postcode: '', address1: '', address2: '', memo: '',
  });
  const [tracking, setTracking] = useState({ courier: '', trackingNumber: '' });
  /** 주소 SDK 를 못 받았을 때만 켠다 — 그때는 직접 적어야 한다. */
  const [postcodeFailed, setPostcodeFailed] = useState(false);

  /**
   * 저장된 주소를 칸에 되돌려 놓는다.
   *
   * 예전에는 받는 분·연락처·주소만 의존성으로 걸어 두어서, 상세주소나 요청사항만
   * 바뀐 저장은 화면에 되돌아오지 않았다. 저장한 값 전체를 한 문자열로 묶어 비교하면
   * 그 구멍이 없어지고, 사람이 타자를 치는 중에는(저장값이 그대로이므로) 다시 덮어쓰지도
   * 않는다.
   */
  const shippingKey = [
    shipping.recipient, shipping.phone, shipping.postcode,
    shipping.address1, shipping.address2, shipping.memo,
    shipping.courier, shipping.trackingNumber, shipping.savedAt,
  ].join('|');

  useEffect(() => {
    setShip({
      recipient: shipping.recipient || '',
      phone: shipping.phone || '',
      postcode: shipping.postcode || '',
      address1: shipping.address1 || '',
      address2: shipping.address2 || '',
      memo: shipping.memo || '',
    });
    setTracking({ courier: shipping.courier || '', trackingNumber: shipping.trackingNumber || '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shippingKey]);

  const searchAddress = async () => {
    const ok = await openPostcodeSearch(({ postcode, address }) => {
      setShip(prev => ({ ...prev, postcode, address1: address }));
      setPostcodeFailed(false);
      // 검색으로 받은 주소 뒤에 남는 것은 동·호수뿐이다. 그 칸으로 커서를 옮겨 준다.
      setTimeout(() => document.getElementById(`ship-detail-${collabId}`)?.focus(), 100);
    });
    if (!ok) setPostcodeFailed(true);
  };

  const saveShipping = async () => {
    if (!ship.recipient.trim()) { onNotify('받는 분 이름을 입력해 주세요.', 'error'); return; }
    if (!ship.phone.trim()) { onNotify('연락처를 입력해 주세요.', 'error'); return; }
    if (!ship.address1.trim()) { onNotify('주소를 입력해 주세요.', 'error'); return; }
    const ok = await act('save_shipping', ship, '배송 정보를 저장했습니다. 브랜드가 바로 확인합니다.');
    // 저장이 끝나면 단계를 접는다. 다 적은 칸을 계속 펼쳐 두면 아직 할 일이 남은
    // 것처럼 보인다.
    if (ok) setOpen('');
  };

  // ── 3·4·5. 기획안 · 영상 · 업로드 ────────────────────────────────────
  const planWork = workOf('plan');
  const videoWork = workOf('video');
  /**
   * 기획안은 장면 단위로 받는다.
   *
   * 예전에는 큰 글상자 하나였다. 그렇게 모인 기획안에는 브랜드가 의견을 붙일 자리가
   * 없다 — "두 번째 자막을 바꿔 달라"고 적어도 그 자막이라는 칸 자체가 없어서, 결국
   * 기획안 전체에 대한 한 덩어리 피드백이 되고 인플루언서는 어디를 고쳐야 하는지
   * 다시 물어야 했다. 장면 1의 설명과 자막부터 시작하고, + 를 누르면 장면 2가 생긴다.
   */
  const [scenes, setScenes] = useState<StoryboardScene[]>([emptyScene()]);
  const [planFile, setPlanFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  /**
   * 영상 아래에 들어갈 인스타그램 본문.
   *
   * 초안 영상만 검토받고 본문은 업로드 당일에 처음 쓰이면, 브랜드가 한 번도 보지 못한
   * 문장이 광고 게시물의 본문이 된다 — 필수 문구와 파트너십 표기, 해시태그가 전부
   * 여기에 들어가는데도. 그래서 영상과 같은 칸에서 같이 받고 같이 검토받는다.
   */
  const [caption, setCaption] = useState('');
  const [uploadLink, setUploadLink] = useState('');
  const [adCode, setAdCode] = useState('');
  /**
   * 클린본 영상 파일 — 자막·로고가 얹히지 않은 원본.
   *
   * 브랜드가 이 게시물을 자기 광고로 돌릴 때 파트너십 코드와 함께 필요한 파일이다.
   * 예전에는 받을 칸이 없어서 카카오톡으로 오갔고, 캠페인이 끝난 뒤에는 대화방을
   * 뒤지지 않으면 찾을 수 없었다. 게시물 링크·코드를 남기는 그 자리에서 같이 받는다.
   */
  const [cleanFile, setCleanFile] = useState<File | null>(null);

  // ── 6. 정산 ─────────────────────────────────────────────────────────
  /**
   * 인플루언서가 내는 정산 서류. 신분증 사본은 파일로, 계좌는 세 칸으로 받는다.
   *
   * 예금주명을 따로 받는 이유: 본인 명의가 아닌 계좌를 적어 오는 경우가 있고, 그러면
   * 은행에서 반송된다. 신분증의 이름과 맞춰 보라는 안내를 이 칸 옆에 붙여 둔다.
   */
  const [stl, setStl] = useState({ bankName: '', accountHolder: '', accountNumber: '' });
  const [idCardFile, setIdCardFile] = useState<File | null>(null);
  /** 담당자가 적는 지급일과 메모. */
  const [payout, setPayout] = useState({ date: '', memo: '' });
  const [reply, setReply] = useState<Record<string, string>>({});
  /** 파일이 올라가는 중의 진행률(0~1). 큰 영상은 몇십 초가 걸려서 표시가 없으면 멈춘 줄 안다. */
  const [uploadPct, setUploadPct] = useState(-1);

  /**
   * 아직 저장하지 않은 기획안 피드백. 장면 칸과 전체 칸을 한 배열로 모은다.
   *
   * 저장 버튼이 몇 개를 저장하는지 숫자로 말해 줄 수 있어야 한다 — 다섯 장면에 적고
   * 눌렀는데 아무 말도 없으면, 브랜드는 마지막 칸만 갔는지 다 갔는지 알 수 없다.
   */
  const pendingFeedback = useMemo(() => {
    const items: { anchor: string; body: string }[] = [];
    const shown = normalizeScenes(planWork?.payload?.scenes);
    shown.forEach((_, i) => {
      const anchor = sceneAnchor(i);
      const text = (reply[`plan:${anchor}`] || '').trim();
      if (text) items.push({ anchor, body: text });
    });
    const whole = (reply.plan || '').trim();
    if (whole) items.push({ anchor: '', body: whole });
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reply, planWork?.id]);

  useEffect(() => {
    const saved = normalizeScenes(planWork?.payload?.scenes);
    if (saved.length > 0) {
      setScenes(saved);
    } else {
      // 장면 없이 글상자로 낸 예전 기획안은 그 글을 장면 1의 설명으로 이어받는다.
      const legacy = String(planWork?.payload?.body || '');
      setScenes([{ ...emptyScene(), visual: legacy }]);
    }
    // 캡션은 고쳐 다시 내는 일이 잦다. 저장한 글이 칸에 되돌아와 있지 않으면 브랜드가
    // 지적한 한 줄을 고치려고 본문 전체를 다시 써야 한다.
    setCaption(String(videoWork?.payload?.caption || ''));
    setUploadLink(String(collab.uploadUrl || ''));
    setAdCode(String(collab.adCode || ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planWork?.id, videoWork?.id, collab.uploadUrl, collab.adCode]);

  /**
   * 저장된 정산 값을 칸에 되돌려 놓는다. 배송 칸과 같은 이유로, 저장한 값 전체를 한
   * 문자열로 묶어 비교한다 — 한 칸만 바뀐 저장이 화면에 되돌아오지 않는 구멍이 없다.
   */
  const settlementKey = [
    settlement.bankName, settlement.accountHolder, settlement.accountNumber,
    settlement.payoutDate, settlement.payoutMemo, settlement.submittedAt, settlement.paidAt,
  ].join('|');

  useEffect(() => {
    setStl({
      bankName: settlement.bankName || '',
      accountHolder: settlement.accountHolder || '',
      accountNumber: settlement.accountNumber || '',
    });
    setPayout({ date: settlement.payoutDate || '', memo: settlement.payoutMemo || '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settlementKey]);

  /**
   * 정산 서류 제출. 신분증 사본을 먼저 올리고, 그 URL 과 계좌를 함께 보낸다.
   *
   * 이미 낸 적이 있으면 파일을 다시 고르지 않아도 저장된다(계좌만 고치는 경우).
   * 서버는 서류가 다시 들어오면 담당자 확인을 무효로 되돌린다 — 바뀐 계좌를 확인 없이
   * 지급하면 예전 계좌로 나간다.
   */
  const saveSettlementInfo = async () => {
    if (!stl.bankName.trim()) { onNotify('은행명을 입력해 주세요.', 'error'); return; }
    if (!stl.accountHolder.trim()) { onNotify('예금주명을 입력해 주세요.', 'error'); return; }
    if (stl.accountNumber.replace(/[^0-9]/g, '').length < 6) { onNotify('계좌번호를 확인해 주세요.', 'error'); return; }

    let idCardUrl = String(settlement.idCardUrl || '');
    let idCardName = String(settlement.idCardName || '');
    if (idCardFile) {
      const up = await putFile(idCardFile);
      if (!up.url) {
        onNotify(up.error || '신분증 사본 업로드에 실패했습니다.', 'error');
        return;
      }
      idCardUrl = up.url;
      idCardName = idCardFile.name;
    }
    if (!idCardUrl) { onNotify('신분증 사본 파일을 올려 주세요.', 'error'); return; }

    const ok = await act(
      'save_settlement_info',
      { idCardUrl, idCardName, ...stl },
      '정산 서류를 제출했습니다. 담당자가 확인 후 지급일을 알려 드립니다.',
    );
    if (ok) setIdCardFile(null);
  };

  /** 담당자: 지급일 저장. 이 날짜가 인플루언서 정산금 화면과 협업 현황 캘린더에 그대로 뜬다. */
  const savePayoutDate = async () => {
    if (!payout.date) { onNotify('지급일을 선택해 주세요.', 'error'); return; }
    await act(
      'schedule_settlement',
      { payoutDate: payout.date, payoutMemo: payout.memo },
      '지급일을 저장했습니다. 인플루언서 협업 현황에 일정으로 올라갑니다.',
    );
  };

  const patchScene = (index: number, key: keyof StoryboardScene, value: string) =>
    setScenes(prev => prev.map((s, i) => (i === index ? { ...s, [key]: value } : s)));
  const addScene = () => setScenes(prev => [...prev, emptyScene()]);
  const removeScene = (index: number) =>
    setScenes(prev => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));

  const savePlan = async () => {
    const filled = scenes.filter(s => !sceneIsEmpty(s));
    if (filled.length === 0 && !planFile) {
      onNotify('장면 1의 설명을 적어 주세요.', 'error');
      return;
    }
    const missing = filled.findIndex(s => !s.visual.trim());
    if (missing >= 0) {
      onNotify(`장면 ${missing + 1}의 설명을 적어 주세요.`, 'error');
      return;
    }
    // 장면을 줄글로도 함께 보낸다. 담당자 화면과 알림처럼 글로만 읽는 자리가 있다.
    await saveWork('plan', { scenes: filled, body: scenesToBody(filled) }, planFile);
  };

  /** 저장한 캡션과 지금 칸에 적힌 글이 다른가. 캡션만 고쳐 다시 내는 경우를 위해. */
  const captionDirty = caption.trim() !== String(videoWork?.payload?.caption || '').trim();

  /**
   * 초안 영상 제출 — 영상 파일과 본문 캡션을 한 번에 낸다.
   *
   * 두 번째 제출부터는 파일 없이도 낼 수 있다: 브랜드 피드백이 캡션 한 줄에 대한
   * 것일 때 수백 MB 영상을 다시 올리게 할 이유가 없고, 서버가 이미 올라간 영상을
   * 그대로 이어받는다.
   *
   * 영상이 아직 하나도 없을 때도 본문 캡션만 먼저 저장할 수 있다 — 본문은 영상보다
   * 먼저 나오는 일이 흔하고, 저장해 두지 않으면 그 글을 들고 있을 자리가 없어서
   * 업로드 당일에 다시 쓰게 된다. 그때는 단계가 '제출됨'으로 넘어가지 않으므로
   * 브랜드에게 영상 없는 검토 요청이 가지도 않는다(서버의 captionOnly 규칙).
   * 영상도 본문도 없이 누르는 것만 막는다.
   */
  /**
   * 영상과 본문이 둘 다 있어야 낸다.
   *
   * 한동안 둘 중 하나만으로도 낼 수 있었다. 그러자 본문만 먼저 저장되는 일이 잦았고,
   * 브랜드 화면에는 열어 볼 영상이 없는 검토 요청이 떠서 한 차례가 그냥 흘러갔다.
   * 인스타에 올라가는 것은 영상과 그 아래 본문 한 덩어리이므로 검토도 한 덩어리로
   * 받는다. 이미 영상이 올라간 뒤 본문만 고쳐 다시 내는 것은 그대로 된다 — 그때는
   * 검토할 영상이 이미 있다.
   */
  const submitVideo = async () => {
    const text = caption.trim();
    if (!videoFile && !videoFilePresent()) {
      onNotify('초안 영상 파일을 먼저 선택해 주세요. 본문 캡션만 올릴 수는 없습니다.', 'error');
      return;
    }
    if (!text) {
      onNotify('본문 캡션을 함께 적어 주세요. 영상과 본문을 같이 검토받습니다.', 'error');
      return;
    }
    if (text.length > CAPTION_MAX_LENGTH) {
      onNotify(`본문 캡션이 인스타그램 한도(${CAPTION_MAX_LENGTH.toLocaleString()}자)를 넘었습니다.`, 'error');
      return;
    }
    await saveWork('video', { caption: text }, videoFile);
  };

  const saveWork = async (step: 'plan' | 'video' | 'upload', extra: Record<string, any>, file: File | null) => {
    let fileUrl = '';
    let fileName = '';
    if (file) {
      const up = await putFile(file);
      if (!up.url) {
        onNotify(up.error || '파일 업로드에 실패했습니다.', 'error');
        return;
      }
      fileUrl = up.url;
      fileName = file.name;
    }
    const ok = await act('save_step_work', { stepKey: step, fileUrl, fileName, ...extra }, '등록했습니다. 브랜드가 확인하면 알려 드릴게요.');
    if (ok) {
      if (step === 'plan') setPlanFile(null);
      if (step === 'video') setVideoFile(null);
      if (step === 'upload') setCleanFile(null);
      // 다 적은 칸은 접는다. 펼쳐진 채로 남으면 아직 할 일이 남은 것처럼 보이고,
      // 접힌 줄에 색이 들어오는 것으로 "올라갔다"가 한눈에 읽힌다.
      setOpen('');
    }
  };

  /**
   * 피드백 한 줄. anchor 가 있으면 그 자리(장면 번호)에 붙는다.
   *
   * 자리 없는 피드백은 기획안 전체에 대한 말이 되고, 그러면 "몇 번 장면"인지를
   * 본문에 적어야 한다 — 그 순간 장면으로 나눈 의미가 없어진다.
   */
  const sendFeedback = async (step: StepKey, anchor = '') => {
    const key = anchor ? `${step}:${anchor}` : step;
    const text = (reply[key] || '').trim();
    if (!text) return;
    const ok = await act('step_feedback', { stepKey: step, body: text, anchor }, '피드백을 전달했습니다.');
    if (ok) {
      setReply(prev => ({ ...prev, [key]: '' }));
      setSentStep(step);
    }
  };

  /**
   * 기획안 피드백은 한 번에 저장한다.
   *
   * 예전에는 장면마다 "이 장면에 피드백" 을 눌러 칸을 열고, 한 줄 적고 "보내기" 를
   * 눌렀다. 장면이 다섯이면 그 왕복이 다섯 번이고, 매번 화면이 새로 불러와지면서
   * 방금 읽던 자리를 잃었다. 브랜드가 실제로 하는 일은 "기획안을 처음부터 끝까지
   * 읽으면서 고칠 곳을 적는" 하나의 작업이므로, 칸은 장면마다 늘 열려 있고 저장은
   * 마지막에 한 번이어야 한다.
   *
   * 서버에는 장면별로 따로 저장된다(anchor 가 장면 번호다). 한 덩어리로 합치면
   * 인플루언서 화면에서 그 말이 어느 장면 아래에 붙을지 알 수 없어진다.
   */
  const savePlanFeedback = async () => {
    const items = pendingFeedback;
    if (items.length === 0) return;
    const ok = await act(
      'step_feedback_batch',
      { stepKey: 'plan', items },
      `피드백 ${items.length}개를 저장했습니다. 인플루언서에게 바로 전달됩니다.`,
    );
    if (ok) {
      setReply(prev => {
        const next = { ...prev };
        for (const it of items) delete next[it.anchor ? `plan:${it.anchor}` : 'plan'];
        return next;
      });
      setSentStep('plan');
    }
  };

  // ── 공통 조각 ───────────────────────────────────────────────────────
  // 컴포넌트가 아니라 함수로 둔다. 컴포넌트로 만들면 입력할 때마다 상태가 바뀌면서
  // 새 타입으로 인식돼 통째로 다시 마운트되고, 피드백을 한 글자 칠 때마다 커서가
  // 칸 밖으로 튀어나간다.
  const renderFeedbackThread = (step: StepKey, sceneIndex = -2, only: 'default' | 'caption' = 'default') => {
    // sceneIndex 가 -2 면 그 단계의 "자리 없는" 피드백만, 0 이상이면 그 장면의 것만.
    // only='caption' 이면 본문 캡션에 붙은 것만 — 그리고 기본 묶음에서는 빠진다.
    // 캡션 의견이 영상 전체 피드백 사이에 섞여 있으면, 영상을 다시 편집해야 하는지
    // 글만 고치면 되는지를 인플루언서가 문장으로 판단해야 한다.
    const rows = feedbacksOf(step).filter((f: any) => {
      const parsed = parseAnchor(f.anchor);
      if (only === 'caption') return parsed.kind === 'caption';
      if (parsed.kind === 'caption') return false;
      const at = parsed.kind === 'scene' ? parsed.sceneIndex : -1;
      return sceneIndex === -2 ? at === -1 : at === sceneIndex;
    });
    if (rows.length === 0) return null;
    return (
      <div className="space-y-1.5">
        {rows.map((f: any) => (
          <div key={f.id} className="rounded-lg bg-amber-50/70 border border-amber-100 px-3 py-2">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-[12px] font-black text-amber-700">
                {f.authorType === 'brand' ? '브랜드 피드백' : '담당자 피드백'}
              </span>
              <span className="text-[12px] text-slate-400 font-bold">{fmtDate(f.createdAt)}</span>
              {f.status === 'applied' && <span className="text-[12px] font-black text-emerald-600">반영 완료</span>}
            </div>
            <p className="text-xs text-slate-700 font-medium whitespace-pre-wrap leading-relaxed">{f.body}</p>
            {/*
              반영 여부를 인플루언서가 따로 표시하는 버튼("반영했어요" / "어려워요")은
              두지 않는다. 그 두 버튼은 실제 작업과 어긋나 있었다 — 인플루언서가 하는
              일은 피드백을 읽고 기획안을 고쳐 다시 저장하는 것 하나이고, 고친 뒤에
              버튼을 한 번 더 누르는 일은 그것과 별개의 숙제였다. 그래서 대부분은
              누르지 않았고, 브랜드 화면에는 "반영 표시가 되지 않은 피드백"이 계속
              쌓였다. 이제는 기획안을 다시 저장하는 순간 서버가 그 단계의 피드백을
              반영 완료로 닫는다(save_step_work). 화면에 남는 버튼은 저장 하나다.
            */}
            {f.resolutionNote && String(f.status) === 'wont_apply' && (
              <p className="text-[12px] text-slate-400 font-bold mt-1.5">미반영 사유: {f.resolutionNote}</p>
            )}
          </div>
        ))}
      </div>
    );
  };

  /**
   * 단계 전체에 대한 피드백 칸.
   *
   * `deferred` 면 이 칸에 보내기 버튼을 두지 않는다 — 기획안 단계에서는 장면 칸과
   * 함께 아래의 저장 버튼 하나로 나가기 때문이다. 칸마다 버튼이 있으면 "어느 버튼이
   * 무엇까지 저장하는지"를 눌러 봐야 알게 된다.
   */
  const renderFeedbackBox = (step: StepKey, placeholder: string, deferred = false) => (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <p className="text-[12px] font-black text-slate-500 mb-1.5">
        {deferred ? '기획안 전체에 대한 피드백' : '브랜드 피드백 남기기'}
      </p>
      <AutoGrowTextarea
        value={reply[step] || ''}
        onChange={e => { setReply(prev => ({ ...prev, [step]: e.target.value })); if (sentStep === step) setSentStep(''); }}
        rows={3}
        placeholder={placeholder}
        className={`${inputCls} resize-none`}
      />
      {!deferred && (sentStep === step && !(reply[step] || '').trim() ? (
          <div className="mt-2 w-full px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-black text-center">
            ✓ 피드백 전달 완료
          </div>
        ) : (
          <button
            onClick={() => sendFeedback(step)}
            disabled={busy || !(reply[step] || '').trim()}
            className="mt-2 w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black hover:bg-slate-700 disabled:opacity-40 transition-colors"
          >
            {busy ? '전달 중...' : '피드백 전달하기'}
          </button>
        ))}
    </div>
  );

  /**
   * 적어 둔 기획안 피드백을 한 번에 저장하는 줄.
   *
   * 장면 칸들과 전체 칸 아래에 하나만 선다. 몇 개가 저장될지 숫자로 적어 두는 것이
   * 이 버튼의 핵심이다 — 어느 칸이 비어 있었는지 브랜드가 다시 위로 올라가 확인하지
   * 않아도 되게 한다.
   */
  const renderPlanFeedbackSave = () => (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="text-[12px] font-bold text-slate-400 leading-relaxed">
        장면마다 적은 피드백과 전체 피드백이 한 번에 인플루언서에게 전달되고, 각 피드백은
        적어 둔 장면 아래에 그대로 붙습니다.
      </p>
      {sentStep === 'plan' && pendingFeedback.length === 0 ? (
        <div className="mt-2 w-full px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-black text-center">
          ✓ 피드백 전달 완료
        </div>
      ) : (
        <button
          onClick={savePlanFeedback}
          disabled={busy || pendingFeedback.length === 0}
          className="mt-2 w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black hover:bg-slate-700 disabled:opacity-40 transition-colors"
        >
          {busy ? '전달 중...' : '피드백 전달하기'}
        </button>
      )}
    </div>
  );

  /**
   * 아직 인플루언서가 다시 올리지 않은 피드백.
   *
   * 인플루언서가 그 단계를 다시 저장하면 서버가 이 피드백들을 반영 완료로 닫는다
   * (save_step_work). 그래서 여기 남는 숫자는 "전달했지만 아직 새 버전이 오지 않은
   * 피드백" 이라는 뜻이고, 검토를 닫기 전에 브랜드가 한 번 볼 값이다.
   */
  const openFeedbackCount = (step: StepKey) =>
    feedbacksOf(step).filter((f: any) => ['open', 'relayed'].includes(String(f.status))).length;

  /**
   * 브랜드가 이 단계를 닫는다 — "더 볼 것이 없다".
   *
   * 예전에는 이 동작이 피드백 칸 안에서 "피드백 보내기" 옆에 같은 크기로 붙어 있었다.
   * 그 두 버튼은 정반대의 일을 한다: 하나는 "고쳐 주세요"(공을 되돌려준다)이고, 다른
   * 하나는 "끝났습니다"(다음 단계로 넘긴다)다. 나란히 두면 어느 쪽이 진행이고 어느
   * 쪽이 되돌림인지 눌러 봐야 알고, 실제로 브랜드는 피드백만 남긴 채 단계를 닫지 않아
   * 인플루언서 쪽에는 "브랜드 확인 대기"가 그대로 남았다. 되돌리는 일은 피드백 칸에
   * 두고, 넘기는 일은 그 아래 따로 선다.
   *
   * 아직 새 버전이 오지 않은 피드백이 남아 있어도 막지는 않는다 — 브랜드가 말로
   * 정리하고 넘어가기로 한 경우가 있어서, 막으면 진행이 여기서 멈춘다. 대신 몇 개가
   * 남았는지 세어 보여 주고 한 번 더 묻는다.
   */
  const completeReview = async (step: StepKey, stepName: string, nextNote = '') => {
    const remaining = openFeedbackCount(step);
    const question = remaining > 0
      ? `전달했지만 아직 수정본이 오지 않은 피드백이 ${remaining}개 있습니다.\n\n그래도 ${stepName} 검토를 완료하고 다음 단계로 넘어갈까요?`
      : `${stepName}에 더 수정할 부분이 없다면 검토를 완료합니다.\n\n다음 단계로 넘어갈까요?`;
    // 영상 다음 단계는 업로드다. 즉 이 버튼은 "다음 칸을 연다"가 아니라 "지금 이대로
    // 게시해도 된다"는 허락이고, 누르는 사람이 그 사실을 알고 눌러야 한다.
    if (!window.confirm(nextNote ? `${question}\n\n${nextNote}` : question)) return;
    const ok = await act('confirm_step', { stepKey: step }, `${stepName} 검토를 완료했습니다. 다음 단계로 넘어갑니다.`);
    // 끝낸 단계의 상세를 계속 띄워 둘 이유가 없다. 다음 할 일은 목록에 있다.
    if (ok) onStepComplete?.(step);
  };

  /**
   * 검토 완료 줄. 브랜드·담당자 화면에서 제출물이 올라온 단계에만 선다.
   *
   * `note` 는 "완료하면 무엇이 일어나는지"다. 단계마다 그 결과가 다른데 예전에는 모든
   * 단계가 "다음 단계가 열립니다"라는 같은 문장을 썼다. 영상 단계에서 그것은 사실을
   * 절반만 말한 것이다 — 영상 다음은 업로드이고, 열리는 것이 곧 게시 허락이다.
   * `doneNote` 는 이미 닫힌 뒤에 남는 한 줄이다.
   *
   * `doneLabel` 은 닫힌 뒤의 줄을 통째로 갈아 끼운다. 영상 단계에서 쓴다 — 브랜드가
   * 검토를 닫은 뒤에 브랜드가 할 일은 없고, 남은 일은 인플루언서의 업로드다. 그 자리에
   * "이제 업로드됩니다" 류의 안내를 세워 두면 자기가 눌러야 할 것이 또 있는지 다시
   * 읽게 된다. 끝난 칸은 끝났다고만 적는다.
   */
  const renderReviewComplete = (
    step: StepKey,
    stepName: string,
    note = '',
    doneNote = '',
    doneLabel = '',
  ) => {
    if (!isBrandSide) return null;

    if (doneOf(step)) {
      return (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <svg className="w-4 h-4 text-emerald-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
            </svg>
            <p className="text-[12.5px] font-black text-emerald-700">
              {doneLabel || `${stepName} 검토 완료 · 다음 단계로 넘어갔습니다`}
            </p>
          </div>
          {doneNote && (
            <p className="text-[12px] font-bold text-emerald-700/80 mt-1 leading-relaxed pl-6">{doneNote}</p>
          )}
        </div>
      );
    }

    const remaining = openFeedbackCount(step);
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
        <p className="text-[12.5px] font-black text-emerald-800">더 이상 수정할 부분이 없나요?</p>
        <p className="text-[12px] font-bold text-emerald-700/80 mt-0.5 leading-relaxed">
          {note || '검토를 완료하면 이 단계가 닫히고, 인플루언서에게 다음 단계가 열립니다.'}
        </p>
        {remaining > 0 && (
          <p className="text-[12px] font-black text-amber-700 mt-1.5">
            전달했지만 아직 수정본이 오지 않은 피드백 {remaining}개가 남아 있습니다.
          </p>
        )}
        <button
          onClick={() => completeReview(step, stepName, note)}
          disabled={busy}
          className="mt-2 w-full px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-black hover:bg-emerald-500 disabled:opacity-40 transition-colors"
        >
          {stepName} 검토 완료 · 다음 단계로
        </button>
      </div>
    );
  };

  /**
   * 장면 하나에 붙는 피드백 칸. 늘 열려 있다.
   *
   * 예전에는 "이 장면에 피드백" 버튼을 눌러야 칸이 열렸고, 한 번에 한 장면만 열렸다.
   * 그래서 기획안을 읽어 내려가며 떠오른 말을 적으려면 장면마다 열고 · 적고 · 보내고 ·
   * 다음 장면을 다시 여는 왕복이 필요했다. 칸을 늘 펴 두면 읽는 흐름이 끊기지 않고,
   * 어느 장면에 아직 아무 말도 적지 않았는지도 화면에서 바로 보인다. 저장은 아래
   * 버튼 하나로 한 번에 한다.
   */
  const renderSceneFeedbackBox = (step: StepKey, index: number) => {
    const key = `${step}:${sceneAnchor(index)}`;
    const text = reply[key] || '';
    return (
      <div className="mt-2">
        <AutoGrowTextarea
          value={text}
          onChange={e => setReply(prev => ({ ...prev, [key]: e.target.value }))}
          rows={2}
          placeholder={`장면 ${index + 1}에서 바꿨으면 하는 점 (없으면 비워 두세요)`}
          className={`${text.trim() ? fieldCls(text) : inputCls} resize-none`}
        />
      </div>
    );
  };

  /**
   * 파일을 고르는 칸.
   *
   * 예전에는 `<input type="file">` 을 그대로 화면에 두었다. 그 칸의 버튼 글자와
   * "선택된 파일 없음"은 우리가 쓰는 글자가 아니라 브라우저·WebView 가 그리는
   * 글자라서, 앱 안에서는 기기 언어와 무관하게 영어로 떴다("Choose File" ·
   * "Gallery" · "Choose an option"). 우리 문장으로 바꿀 방법이 없는 자리다.
   *
   * 그래서 입력칸은 숨기고 우리 버튼을 세운다. 고른 파일 이름도 우리가 적는다.
   *
   * `accept` 에 와일드카드(`video/*`)를 쓰지 않는 것도 같은 이유다. 와일드카드를 주면
   * 안드로이드 WebView 가 카메라와 파일앱을 함께 묶은 선택 창을 자기 글자로 띄우는데,
   * 그 창의 제목·항목은 앱 리소스에서 와서 영어로 남는다. 형식을 하나하나 적으면
   * 기기의 파일·갤러리 선택 화면(시스템이 한국어로 그린다)으로 바로 들어간다.
   *
   * 그 자리에서 찍어 올리는 버튼(`capture`)은 두지 않는다. 초안 영상은 편집을 마친
   * 파일을 내는 자리인데, 촬영 버튼이 있으면 카메라 원본을 그대로 올리는 길이 열려
   * 검수에서 되돌아오는 일이 반복됐다. 찍은 영상도 갤러리에서 골라 올린다.
   */
  const renderFilePicker = (opts: {
    id: string;
    accept: string;
    file: File | null;
    onPick: (file: File | null) => void;
    label: string;
    hint?: string;
  }) => (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={opts.id}
          type="file"
          accept={opts.accept}
          onChange={e => opts.onPick(e.target.files?.[0] || null)}
          className="sr-only"
        />
        <label
          htmlFor={opts.id}
          className="cursor-pointer px-3 py-2 rounded-lg border border-slate-300 bg-white text-[12.5px] font-black text-slate-700 hover:border-slate-900 hover:text-slate-900 transition-colors"
        >
          {opts.label}
        </label>
        {opts.file && (
          <button
            type="button"
            onClick={() => opts.onPick(null)}
            className="text-[12.5px] font-black text-slate-400 hover:text-red-500 transition-colors"
          >
            선택 취소
          </button>
        )}
      </div>
      {opts.file ? (
        <p className="text-[12px] font-bold text-emerald-600 break-all">
          선택한 파일 · {opts.file.name} ({(opts.file.size / (1024 * 1024)).toFixed(1)}MB)
        </p>
      ) : (
        opts.hint && <p className="text-[12px] font-bold text-slate-400">{opts.hint}</p>
      )}
    </div>
  );

  /**
   * 저장된 본문 캡션을 읽는 칸.
   *
   * 복사 버튼을 함께 둔다. 인플루언서가 업로드할 때 실제로 하는 일은 이 글을 인스타
   * 본문에 붙여넣는 것이고, 그때 화면에서 손으로 긁어 옮기면 줄바꿈과 해시태그가
   * 깨진다 — 그러면 검토받은 본문과 게시된 본문이 달라진다.
   */
  const renderCaptionView = (text: string, label: string) => (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <p className="text-[12px] font-black text-slate-400">{label}</p>
        <button
          onClick={() => void copyToClipboard(text, '본문 캡션')}
          className="text-[12px] font-black text-blue-600 flex-shrink-0"
        >
          복사
        </button>
      </div>
      <p className="text-xs text-slate-700 font-medium whitespace-pre-wrap leading-relaxed break-words">{text}</p>
    </div>
  );

  const renderFileLink = (url: string, name: string) => (
    <a
      key={url}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:border-slate-900 transition-colors"
    >
      <span className="text-sm">📄</span>
      <span className="min-w-0 flex-1 text-xs font-bold text-slate-800 truncate">{name}</span>
      <span className="text-[12px] font-black text-slate-500 flex-shrink-0">열기</span>
    </a>
  );

  /** 파일 이름이나 주소로 영상인지 가린다. */
  const isVideoFile = (url: string, name: string) =>
    /\.(mp4|mov|m4v|webm|ogv|avi|mkv)(\?|#|$)/i.test(String(name || '')) ||
    /\.(mp4|mov|m4v|webm|ogv|avi|mkv)(\?|#|$)/i.test(String(url || ''));

  /**
   * 저장소 파일을 "내려받기"로 여는 주소.
   *
   * 스토리지는 download 값이 붙은 요청만 첨부파일로 내려보낸다. 그냥 링크에
   * download 속성을 달아도 다른 도메인의 파일에는 듣지 않는다.
   */
  const downloadHref = (url: string, name: string) => {
    if (!/^https?:\/\//i.test(url)) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}download=${encodeURIComponent(name || 'file')}`;
  };

  /**
   * 제출된 영상 한 편.
   *
   * 예전에는 파일 이름 한 줄이었고, 누르면 기기에 따라 곧바로 내려받기가 시작됐다.
   * 검수하는 쪽이 하려는 일은 "보는 것"인데, 휴대폰에서 100MB 영상을 받아 앨범에서
   * 찾아 열어야 했다. 그래서 칸 안에서 바로 재생하고, 받아 두고 싶을 때만 내려받기를
   * 누르게 한다.
   */
  const renderVideoFile = (url: string, name: string) => (
    <div key={url} className="space-y-1.5">
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        className="block mx-auto w-auto max-w-full rounded-lg max-h-[60vh]"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-[12.5px] font-bold text-slate-500 truncate">{name}</span>
        <a
          href={downloadHref(url, name)}
          download={name}
          className="flex-shrink-0 px-2.5 py-1 rounded-lg border border-slate-200 text-[12px] font-black text-slate-600 hover:border-slate-900 hover:text-slate-900 transition-colors"
        >
          다운로드
        </a>
      </div>
    </div>
  );

  /** 영상이면 재생 칸, 나머지(PDF·이미지)는 지금까지처럼 줄 하나. */
  const renderMediaFile = (url: string, name: string) =>
    isVideoFile(url, name) ? renderVideoFile(url, name) : renderFileLink(url, name);

  /**
   * 내려받기 전용 줄 하나. 클린본처럼 "보는 것"이 아니라 "받아서 쓰는" 파일에 쓴다.
   *
   * 초안 영상 칸처럼 재생기를 세우지 않는 이유는, 클린본은 검수 대상이 아니라 광고
   * 소재로 넘길 원본이라서다 — 브랜드가 여기서 하려는 일은 파일을 자기 기기로 받는
   * 것 하나고, 업로드 단계의 작은 칸에 재생기가 또 서면 코드·확인 버튼이 밀려난다.
   */
  const renderDownloadFile = (url: string, name: string) => (
    <a
      key={url}
      href={downloadHref(url, name)}
      download={name}
      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 hover:border-slate-900 transition-colors"
    >
      <span className="text-sm">🎬</span>
      <span className="min-w-0 flex-1 text-xs font-bold text-slate-800 truncate">{name}</span>
      <span className="text-[12px] font-black text-blue-600 flex-shrink-0">다운로드</span>
    </a>
  );

  /**
   * 잠긴 단계의 본문. 입력칸 자리에 "무엇이 끝나야 열리는지" 한 칸이 선다.
   */
  const renderLocked = (step: StepKey, blocker: string) => {
    const title = STEPS.find(s => s.key === step)?.title || '이 단계';
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
        <div className="flex items-center gap-2">
          <svg className="w-4 h-4 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
          <p className="text-[12.5px] font-black text-slate-700">{blocker} 검토가 완료되면 열립니다</p>
        </div>
        <p className="text-[12px] font-bold text-slate-500 mt-1.5 leading-relaxed break-keep">
          단계는 순서대로 진행합니다. {blocker} 단계에서 브랜드가 검토 완료를 누르면 이 칸이 열리고, 그때부터 {title}을(를) 낼 수 있습니다.
          {isInfluencer ? ' 지금은 앞 단계의 피드백을 반영해 다시 저장해 주세요.' : ''}
        </p>
      </div>
    );
  };

  // ── 단계별 본문 ─────────────────────────────────────────────────────
  const renderStep = (step: StepKey) => {
    const blocker = lockedBy(step);
    if (blocker) return renderLocked(step, blocker);
    switch (step) {
      case 'guide':
        return (
          <div className="space-y-3">
            {guideFiles.length === 0 && !String(guideline.note || '').trim() ? (
              <p className="text-xs text-slate-400 font-medium">
                {isBrandSide ? '가이드 파일을 올리면 인플루언서가 바로 확인합니다.' : '브랜드가 가이드를 올리면 여기에 표시됩니다.'}
              </p>
            ) : (
              <>
                {guideFiles.length > 0 && (
                  <div className="space-y-1.5">
                    {guideFiles.map((f: any) => renderFileLink(f.url, f.name || '가이드 파일'))}
                  </div>
                )}
                {String(guideline.note || '').trim() && (
                  <p className="text-xs text-slate-700 font-medium whitespace-pre-wrap leading-relaxed rounded-lg bg-slate-50 p-3">
                    {guideline.note}
                  </p>
                )}
                {String(guideline.url || '').trim() && (
                  <a href={guideline.url} target="_blank" rel="noopener noreferrer" className="inline-block text-xs font-black text-blue-600 hover:underline break-all">
                    가이드 문서 열기
                  </a>
                )}
              </>
            )}

            {isBrandSide && (
              <div className="space-y-2">
                {renderFilePicker({
                  id: `guide-file-${collabId}`,
                  accept: DOC_ACCEPT,
                  file: guideFile,
                  onPick: setGuideFile,
                  label: '가이드 파일 선택',
                  hint: `이미지 · PDF · 영상 파일 · 최대 ${UPLOAD_MAX_MB}MB`,
                })}
                <button
                  onClick={uploadGuide}
                  disabled={busy || !guideFile}
                  className="w-full px-4 py-2 rounded-lg bg-slate-900 text-white text-[12.5px] font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
                >
                  가이드 올리기
                </button>
              </div>
            )}
            {isBrandSide && renderUploadProgress()}

            {isInfluencer && guideReady && !doneOf('guide') && (
              <button
                onClick={() => act('confirm_step', { stepKey: 'guide' }, '가이드 확인을 표시했습니다.')}
                disabled={busy}
                className="w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
              >
                가이드 확인했어요
              </button>
            )}
          </div>
        );

      case 'shipping':
        return isInfluencer ? (
          <div className="space-y-3">
            {String(shipping.status) === 'shipped' ? (
              <div className="rounded-lg bg-emerald-50 border border-emerald-100 px-3 py-2.5">
                <p className="text-xs font-black text-emerald-700">제품이 발송됐습니다</p>
                <p className="text-[12.5px] text-emerald-600 font-bold mt-0.5">
                  {[shipping.courier, shipping.trackingNumber].filter(Boolean).join(' ') || '송장 정보 없음'}
                  {shipping.shippedAt ? ` · ${fmtDate(shipping.shippedAt)}` : ''}
                </p>
              </div>
            ) : shipping.filled ? (
              /* 저장된 주소를 맨 위에 한 번 더 보여 준다. 칸만 채워져 있으면
                 "이게 저장된 값인지 내가 방금 친 값인지"를 알 수 없다. */
              <div className="rounded-lg bg-emerald-50 border border-emerald-100 px-3 py-2.5">
                <p className="text-xs font-black text-emerald-700">배송지 저장 완료 · 브랜드 발송 대기</p>
                <p className="text-[12.5px] text-emerald-700 font-bold mt-0.5 leading-relaxed">
                  {shipping.recipient} · {formatPhone(shipping.phone)}
                  <br />
                  {[shipping.postcode && `(${shipping.postcode})`, shipping.address1, shipping.address2].filter(Boolean).join(' ')}
                </p>
              </div>
            ) : (
              /* 아직 아무것도 저장되지 않은 상태. 이 칸이 회색 안내문 하나였을 때는
                 "지금 여기를 채워야 제품이 온다"는 것이 어디에도 없었다. */
              <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2.5">
                <p className="text-xs font-black text-blue-700">제품을 받을 주소를 입력해 주세요</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Field label="받는 분"><input value={ship.recipient} onChange={e => setShip({ ...ship, recipient: e.target.value })} className={fieldCls(ship.recipient)} /></Field>
              <Field label="연락처"><input value={ship.phone} onChange={e => setShip({ ...ship, phone: formatPhoneInput(e.target.value) })} inputMode="numeric" placeholder="010-0000-0000" className={fieldCls(ship.phone)} /></Field>
            </div>

            {/* 주소는 검색으로 받는다. 손으로 적으면 우편번호가 비거나 도로명과
                지번이 섞여 들어와, 택배를 부치는 쪽이 결국 되묻게 된다. */}
            <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
              <div className="w-[100px] flex-none order-1">
                <Field label="우편번호">
                  <input
                    value={ship.postcode}
                    readOnly={!postcodeFailed}
                    onClick={postcodeFailed ? undefined : searchAddress}
                    onChange={postcodeFailed ? e => setShip({ ...ship, postcode: e.target.value.replace(/\D/g, '').slice(0, 5) }) : undefined}
                    inputMode="numeric"
                    placeholder={postcodeFailed ? '우편번호' : '검색'}
                    className={`${fieldCls(ship.postcode)} ${postcodeFailed ? '' : 'cursor-pointer'}`}
                  />
                </Field>
              </div>
              {/* 버튼 높이를 입력칸(38px)에 맞춰 고정한다. 글씨 크기가 기기마다
                  올라가면 버튼만 자라서 위 칸의 이름표를 덮었다. */}
              <button
                type="button"
                onClick={searchAddress}
                className="order-2 sm:order-3 flex-none h-[38px] px-3.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black hover:bg-slate-700 transition-colors flex items-center justify-center"
              >
                주소 찾기
              </button>
              {/* 고른 주소는 줄을 접어 전부 보여 준다. 한 줄짜리 입력칸에 담으면
                  긴 도로명이 잘리고, 읽기 전용 칸은 손가락으로 밀어 볼 수도 없어
                  "내가 고른 주소가 이게 맞나"를 확인할 방법이 없었다. */}
              <div className="w-full sm:w-auto sm:flex-1 min-w-0 order-3 sm:order-2">
                <Field label="주소">
                  {postcodeFailed ? (
                    <input
                      value={ship.address1}
                      onChange={e => setShip({ ...ship, address1: e.target.value })}
                      placeholder="기본 주소"
                      className={fieldCls(ship.address1)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={searchAddress}
                      className={`${fieldCls(ship.address1)} text-left whitespace-normal break-words leading-snug min-h-[38px]`}
                    >
                      {ship.address1 || <span className="text-slate-400 font-medium">주소 찾기를 눌러 주세요</span>}
                    </button>
                  )}
                </Field>
              </div>
            </div>
            {postcodeFailed && (
              <p className="text-[12px] font-bold text-amber-600">
                주소 검색을 열지 못했습니다. 우편번호와 주소를 직접 입력해 주세요.
              </p>
            )}

            <Field label="상세주소">
              <input
                id={`ship-detail-${collabId}`}
                value={ship.address2}
                onChange={e => setShip({ ...ship, address2: e.target.value })}
                placeholder="동 · 호수"
                className={fieldCls(ship.address2)}
              />
            </Field>
            <Field label="배송 요청사항 (선택)"><input value={ship.memo} onChange={e => setShip({ ...ship, memo: e.target.value })} placeholder="부재 시 문 앞에 놓아주세요" className={fieldCls(ship.memo)} /></Field>
            <button
              onClick={saveShipping}
              disabled={busy}
              className="w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
            >
              {busy ? '저장 중...' : shipping.filled ? '배송 정보 수정 저장' : '배송 정보 저장'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {shipping.filled ? (
              <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-3">
                <p className="text-[12px] font-black text-emerald-700 mb-1">
                  인플루언서가 배송지를 입력했습니다{shipping.savedAt ? ` · ${fmtDate(shipping.savedAt)}` : ''}
                </p>
                <p className="text-xs font-black text-slate-900">
                  {shipping.recipient} · {formatPhone(shipping.phone)}
                </p>
                <p className="text-xs text-slate-600 font-medium mt-1 leading-relaxed">
                  {[shipping.postcode && `(${shipping.postcode})`, shipping.address1, shipping.address2].filter(Boolean).join(' ')}
                </p>
                {shipping.memo && <p className="text-[12.5px] text-slate-400 font-bold mt-1">요청사항: {shipping.memo}</p>}
                <button
                  onClick={() =>
                    void copyToClipboard(
                      `${shipping.recipient} ${formatPhone(shipping.phone)} ${[shipping.postcode && `(${shipping.postcode})`, shipping.address1, shipping.address2].filter(Boolean).join(' ')}`,
                      '배송지',
                    )
                  }
                  className="mt-2 text-[12px] font-black text-blue-600"
                >
                  주소 복사
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-400 font-medium">인플루언서가 주소를 입력하면 여기에 표시됩니다.</p>
            )}

            {shipping.filled && (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
                <Field label="택배사"><input value={tracking.courier} onChange={e => setTracking({ ...tracking, courier: e.target.value })} placeholder="CJ대한통운" className={inputCls} /></Field>
                <Field label="송장번호"><input value={tracking.trackingNumber} onChange={e => setTracking({ ...tracking, trackingNumber: e.target.value })} className={inputCls} /></Field>
                <button
                  onClick={() => act('mark_shipped', tracking, '발송 완료로 표시했습니다.')}
                  disabled={busy}
                  className="px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-black disabled:opacity-40 hover:bg-emerald-500 transition-colors"
                >
                  {String(shipping.status) === 'shipped' ? '송장 수정' : '발송 완료'}
                </button>
              </div>
            )}
          </div>
        );

      case 'plan': {
        /** 브랜드가 보는 것은 제출된 장면. 인플루언서가 보는 것은 지금 쓰고 있는 장면. */
        const savedScenes = normalizeScenes(planWork?.payload?.scenes);
        const shownScenes = isInfluencer ? scenes : savedScenes;
        return (
          <div className="space-y-3">
            {isInfluencer ? (
              <>
                <p className="text-[12.5px] text-slate-400 font-medium">
                  장면 하나에 설명 · 자막 · 나레이션을 적고, 아래 + 로 다음 장면을 추가하세요. 자막과
                  나레이션은 없으면 비워 두셔도 됩니다. 브랜드는 장면마다 피드백을 답니다.
                </p>
                {scenes.map((scene, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 p-2.5 md:p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-black text-slate-900">장면 {i + 1}</span>
                      {scenes.length > 1 && (
                        <button
                          onClick={() => removeScene(i)}
                          className="text-[12px] font-black text-slate-400 hover:text-red-500 transition-colors"
                        >
                          삭제
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Field label="설명">
                        {/* 고정 높이(rows=3)로 두면 넉 줄째부터 칸 안에서 잘렸다. 내용만큼
                            늘려서 적은 글이 한눈에 다 보이게 한다. */}
                        <SceneTextarea
                          value={scene.visual}
                          onChange={e => patchScene(i, 'visual', e.target.value)}
                          rows={3}
                          placeholder="어떤 장면을 찍는지 (예: 제품을 손에 들고 카메라 정면)"
                          className={`${sceneFieldCls(scene.visual)} resize-none overflow-hidden leading-snug`}
                        />
                      </Field>
                      <Field label="자막">
                        {/* 한 줄 <input> 이었을 때는 자막이 칸보다 길어지면 뒷글자가
                            칸 밖으로 밀려 보이지 않았다 — 휴대폰에서는 입력칸 안을
                            좌우로 끌어야 읽히는데, 그 손짓이 페이지 스크롤과 겹쳐
                            사실상 확인할 수 없었다. 설명 · 나레이션과 같은 글상자로
                            바꿔 줄바꿈으로 감싸고 내용만큼 칸을 늘린다. */}
                        <SceneTextarea
                          value={scene.subtitle}
                          onChange={e => patchScene(i, 'subtitle', e.target.value)}
                          rows={2}
                          placeholder="화면에 뜨는 글자"
                          className={`${sceneFieldCls(scene.subtitle)} resize-none overflow-hidden leading-snug`}
                        />
                      </Field>
                      {/* 나레이션은 저장 구조(StoryboardScene)와 검수 화면에는 처음부터
                          있었는데 이 칸만 없었다. 그래서 대사를 쓰려면 설명 칸에 섞어
                          적어야 했고, 브랜드는 검수 화면의 빈 나레이션 칸을 보게 됐다. */}
                      <Field label="나레이션">
                        <SceneTextarea
                          value={scene.narration}
                          onChange={e => patchScene(i, 'narration', e.target.value)}
                          rows={2}
                          placeholder="없으면 비워두세요"
                          className={`${sceneFieldCls(scene.narration)} resize-none overflow-hidden leading-snug`}
                        />
                      </Field>
                    </div>
                    {/* 브랜드가 이 장면에 남긴 말은 이 장면 안에 둔다. */}
                    <div className="mt-2">{renderFeedbackThread('plan', i)}</div>
                  </div>
                ))}
                <button
                  onClick={addScene}
                  className="w-full py-2.5 rounded-lg border border-dashed border-slate-300 text-[12.5px] font-black text-slate-500 hover:border-slate-900 hover:text-slate-900 transition-colors"
                >
                  + 장면 추가
                </button>
                <div className="space-y-2">
                  {renderFilePicker({
                    id: `plan-file-${collabId}`,
                    accept: IMAGE_DOC_ACCEPT,
                    file: planFile,
                    onPick: setPlanFile,
                    label: '참고 파일 선택 (선택)',
                    hint: '이미지 · PDF 파일',
                  })}
                  <button
                    onClick={savePlan}
                    disabled={busy}
                    className="w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
                  >
                    {planWork ? '기획안 수정완료' : '기획안 등록'}
                  </button>
                </div>
                {renderUploadProgress()}
              </>
            ) : planWork ? (
              <>
                {shownScenes.map((scene, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 bg-white p-3">
                    <span className="text-xs font-black text-slate-900">장면 {i + 1}</span>
                    <div className="mt-1.5 space-y-1.5">
                      <div className="flex gap-2">
                        <span className="text-[12px] font-black text-slate-400 w-12 flex-shrink-0 pt-0.5">설명</span>
                        <p className="flex-1 text-xs text-slate-700 font-medium whitespace-pre-wrap leading-relaxed">
                          {scene.visual || <span className="text-slate-300">비어 있음</span>}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-[12px] font-black text-slate-400 w-12 flex-shrink-0 pt-0.5">자막</span>
                        <p className="flex-1 text-xs text-slate-700 font-medium whitespace-pre-wrap leading-relaxed">
                          {scene.subtitle || <span className="text-slate-300">없음</span>}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-[12px] font-black text-slate-400 w-12 flex-shrink-0 pt-0.5">나레이션</span>
                        <p className="flex-1 text-xs text-slate-700 font-medium whitespace-pre-wrap leading-relaxed">
                          {scene.narration || <span className="text-slate-300">없음</span>}
                        </p>
                      </div>
                    </div>
                    {renderFeedbackThread('plan', i)}
                    {isBrandSide && renderSceneFeedbackBox('plan', i)}
                  </div>
                ))}
                {/* 장면 없이 글상자로 낸 예전 기획안. 그대로 열려야 한다. */}
                {shownScenes.length === 0 && String(planWork.payload?.body || '').trim() && (
                  <p className="text-xs text-slate-700 font-medium whitespace-pre-wrap leading-relaxed rounded-lg bg-slate-50 p-3">
                    {planWork.payload.body}
                  </p>
                )}
                {planWork.payload?.fileUrl && renderFileLink(planWork.payload.fileUrl, planWork.payload.fileName || '기획안 파일')}
                <p className="text-[12px] text-slate-400 font-bold">{planWork.version}번째 안 · {fmtDate(planWork.createdAt)}</p>
              </>
            ) : (
              <p className="text-xs text-slate-400 font-medium">인플루언서가 기획안을 올리면 여기에 표시됩니다.</p>
            )}

            {/* 기획안 바로 아래에 피드백, 그 아래에 검토 완료. 이 순서가 이 단계의
                전부다 — 읽고, 고칠 것을 말하고, 없으면 넘긴다. */}
            {renderFeedbackThread('plan')}
            {isBrandSide && planWork && renderFeedbackBox('plan', '장면을 짚기 어려운 의견(전체 길이 · 톤 · 순서 등)을 적어 주세요.', true)}
            {isBrandSide && planWork && renderPlanFeedbackSave()}
            {planWork && renderReviewComplete('plan', '기획안')}
          </div>
        );
      }

      case 'video':
        return (
          <div className="space-y-3">
            {isInfluencer ? (
              <>
                {/* 초안 영상은 파일로만 받는다. 링크 칸을 함께 두었을 때는 대부분
                    링크로 냈고, 권한이 닫힌 드라이브 링크나 나중에 지워진 영상 때문에
                    브랜드·담당자가 검수할 시점에 열리지 않는 일이 반복됐다. */}
                {renderFilePicker({
                  id: `video-file-${collabId}`,
                  accept: VIDEO_ACCEPT,
                  file: videoFile,
                  onPick: setVideoFile,
                  label: '영상 파일 선택',
                  hint: `mp4 · mov · webm 파일 · 최대 ${UPLOAD_MAX_MB}MB`,
                })}
                {/*
                  본문 캡션. 영상 칸 바로 아래에 둔다.
                  인스타에 올릴 때 영상과 본문은 한 게시물이므로, 검토도 한 칸에서
                  같이 받아야 한다 — 따로 두면 영상만 승인된 채 업로드 당일에 본문을
                  처음 쓰게 되고, 그 문장은 아무도 못 본 광고 문구가 된다.
                */}
                <Field label="인스타 본문 캡션">
                  <textarea
                    value={caption}
                    onChange={e => setCaption(e.target.value)}
                    rows={6}
                    placeholder={'영상 아래에 들어갈 본문을 그대로 적어 주세요.\n\n예)\n요즘 아침마다 챙겨 먹는 것 🌿\n· 하루 한 포로 간단하게\n· 물 없이도 먹을 수 있어요\n\n#광고 #브랜드명 #제품명'}
                    className={`${inputCls} resize-none leading-relaxed`}
                  />
                </Field>
                <div className="flex items-center justify-between gap-2 -mt-1">
                  <p className="text-[12px] font-bold text-slate-400 leading-relaxed">
                    해시태그와 광고 표기(#광고 · 유료광고 포함)까지 함께 적어 주세요. 브랜드가 이 글에도
                    피드백을 남깁니다.
                  </p>
                  <p
                    className={`text-[12px] font-black flex-shrink-0 ${
                      caption.length > CAPTION_MAX_LENGTH ? 'text-red-500' : 'text-slate-400'
                    }`}
                  >
                    {caption.length.toLocaleString()} / {CAPTION_MAX_LENGTH.toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={submitVideo}
                  disabled={
                    busy ||
                    (!videoFile && !videoFilePresent()) ||
                    !caption.trim() ||
                    (!videoFile && !captionDirty)
                  }
                  className="w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-[12.5px] font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
                >
                  {!videoFile && !videoFilePresent()
                    ? '초안 영상 파일을 선택해 주세요'
                    : !caption.trim()
                      ? '본문 캡션을 적어 주세요'
                      : videoFile
                        ? videoWork
                          ? '영상 · 본문 다시 올리기'
                          : '초안 영상 · 본문 올리기'
                        : '본문 캡션 다시 저장'}
                </button>
                {renderUploadProgress()}
                {videoWork && (
                  <div className="rounded-lg bg-slate-50 p-3 space-y-1">
                    <p className="text-[12px] font-black text-slate-400">
                      지금 올라간 안 · {videoWork.version}번째 · {fmtDate(videoWork.createdAt)}
                    </p>
                    {videoWork.payload?.fileUrl
                      ? renderMediaFile(videoWork.payload.fileUrl, videoWork.payload.fileName || '초안 영상')
                      : videoWork.payload?.link && (
                          <a href={videoWork.payload.link} target="_blank" rel="noopener noreferrer" className="block text-[12.5px] font-bold text-blue-600 hover:underline break-all">
                            초안 영상 열기
                          </a>
                        )}
                    {videoWork.payload?.caption ? (
                      <p className="text-[12px] font-bold text-slate-400 pt-0.5">
                        본문 캡션 {String(videoWork.payload.caption).length.toLocaleString()}자 함께 제출
                      </p>
                    ) : (
                      <p className="text-[12px] font-black text-amber-600 pt-0.5">
                        본문 캡션이 아직 비어 있습니다 · 위 칸에 적어 저장해 주세요
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : videoWork ? (
              <div className="rounded-lg bg-slate-50 p-3 space-y-2">
                {/* 링크로 받던 시절의 제출물. 새로 낼 수는 없지만 이미 남은 건 열려야 한다. */}
                {videoWork.payload?.link && (
                  <a href={videoWork.payload.link} target="_blank" rel="noopener noreferrer" className="block text-xs font-black text-blue-600 hover:underline break-all">
                    초안 영상 열기
                  </a>
                )}
                {videoWork.payload?.fileUrl && renderMediaFile(videoWork.payload.fileUrl, videoWork.payload.fileName || '초안 영상')}
                {videoWork.payload?.caption ? (
                  renderCaptionView(String(videoWork.payload.caption), '인스타 본문 캡션 · 이 글이 영상 아래에 게시됩니다')
                ) : (
                  <p className="text-[12.5px] font-black text-amber-600">
                    본문 캡션이 비어 있습니다. 아래 칸으로 본문도 함께 요청해 주세요 — 검토하지 않으면 업로드
                    당일에 처음 보게 됩니다.
                  </p>
                )}
                <p className="text-[12px] text-slate-400 font-bold">{videoWork.version}번째 안 · {fmtDate(videoWork.createdAt)}</p>
              </div>
            ) : (
              <p className="text-xs text-slate-400 font-medium">
                인플루언서가 초안 영상과 본문 캡션을 올리면 여기에 표시됩니다.
              </p>
            )}

            {renderFeedbackThread('video')}
            {isBrandSide && videoWork && renderFeedbackBox('video', '영상이나 본문 캡션에서 수정이 필요한 부분과 이유를 입력해 주세요.')}

            {/* 피드백 칸은 영상 · 본문 캡션을 하나로 받는다. 예전에 캡션 자리에 따로 남긴 피드백만 기록으로 보여 준다. */}
            {feedbacksOf('video').some((f: any) => parseAnchor(f.anchor).kind === 'caption') && (
              <div className="rounded-lg border border-slate-100 bg-slate-50/50 p-3 space-y-2">
                <p className="text-[12px] font-black text-slate-500">본문 캡션 피드백</p>
                {renderFeedbackThread('video', -2, 'caption')}
              </div>
            )}

            {/* 검토 완료는 열어 볼 영상이 있을 때만. 본문 캡션만 먼저 올라온 상태에서
                닫으면 브랜드가 한 번도 보지 못한 영상이 그대로 게시된다(서버도 같은
                판정으로 막는다 — confirm_step). */}
            {videoWork && !videoFilePresent() && !doneOf('video') && (
              <p className="text-[12.5px] font-bold text-amber-700 leading-relaxed">
                {isBrandSide
                  ? '본문 캡션이 먼저 올라왔습니다. 초안 영상이 올라오면 영상과 본문을 함께 검토할 수 있어요.'
                  : '본문 캡션은 저장됐습니다. 초안 영상을 올리면 브랜드가 영상과 본문을 함께 검토합니다.'}
              </p>
            )}

            {videoWork && videoFilePresent() && renderReviewComplete(
              'video',
              '영상',
              '검토를 완료하면 이 영상과 본문 캡션이 그대로 게시됩니다. 두 가지를 모두 확인한 뒤 눌러 주세요.',
              '',
              '영상 검토 완료',
            )}

            {/* 인플루언서에게 주는 초록불. 브랜드가 검토를 닫는 순간 다음 할 일은
                "올려도 되는지 물어보기"가 아니라 "올리기"다 — 그 문장이 화면에 없으면
                대부분 카카오톡으로 한 번 더 확인하고 하루가 지나간다. */}
            {isInfluencer && doneOf('video') && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-[12.5px] font-black text-emerald-800">
                  영상 검토 완료 · 담당자와 소통 후 업로드 일정을 정하세요
                </p>
                <p className="text-[12px] font-bold text-emerald-700/80 mt-1 leading-relaxed">
                  검토를 마친 영상과 본문 캡션은 이대로 확정입니다. 언제 올릴지는 담당자와 이야기해
                  정한 뒤 게시해 주세요. 올린 뒤 업로드 단계에 게시물 링크와 광고 파트너십 코드를
                  남기면 끝입니다.
                </p>
                {videoWork?.payload?.caption && (
                  <div className="mt-2">
                    {renderCaptionView(String(videoWork.payload.caption), '검토 완료된 본문 캡션 · 이대로 붙여넣어 주세요')}
                  </div>
                )}
              </div>
            )}
          </div>
        );

      /**
       * 정산. 인플루언서는 서류를 내고, 담당자는 그것을 보고 지급일을 잡는다.
       *
       * 브랜드에게는 입력 칸이 없다. 신분증 사본과 계좌번호는 응답에도 담기지 않고
       * (서버에서 역할별로 걸러 낸다), 지급을 실행하는 것은 담당자다.
       *
       * 브랜드는 인플루언서 지급 진행도 보지 않는다. 돈의 순서가 브랜드 → 픽스폴리오 →
       * 인플루언서이므로 브랜드가 할 일은 픽스폴리오에 보내는 것 하나이고, 그 뒤의
       * 지급일·서류·송금은 픽스폴리오와 인플루언서 사이의 일이다. 예전에는 세 역할이
       * 같은 줄("지급 예정일 ..." / "서류 제출 전")을 봤는데, 브랜드는 자기가 손댈 수도
       * 확인할 수도 없는 남의 진행을 읽으며 자기 몫이 남은 줄로 오해했다. 브랜드에게는
       * 이 협업의 정산금과, 자기 입금이 접수됐는지만 적는다 — 캠페인 전체 청구액은
       * 정산 탭(BrandSettlementSummary)이 맡는다.
       */
      case 'settlement': {
        const paid = Boolean(settlement.paidAt);
        const payoutDate = String(settlement.payoutDate || '');
        const brandOnly = isBrandSide && !isManager;
        return (
          <div className="space-y-3">
            {brandOnly ? (
              <div className={`rounded-lg px-3 py-2.5 ${brandReceived ? 'bg-emerald-50 border border-emerald-100' : 'bg-slate-50'}`}>
                <p className={`text-xs font-black ${brandReceived ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {brandReceived ? '정산 완료' : '픽스폴리오 정산 예정'}
                </p>
                {brandBillAmount > 0 && (
                  <p className="text-[12px] font-bold text-slate-400 mt-1">
                    이 협업 정산금 {brandBillAmount.toLocaleString('ko-KR')}원
                  </p>
                )}
                <p className="text-[12px] font-bold text-slate-400 mt-1 leading-relaxed">
                  {brandReceived
                    ? '픽스폴리오가 입금을 확인했습니다. 인플루언서 지급과 원천징수는 픽스폴리오가 진행합니다.'
                    : '정산은 픽스폴리오에 한 번 보내면 됩니다. 캠페인 정산 탭에서 보낼 금액을 확인해 주세요.'}
                </p>
              </div>
            ) : (
            /* 맨 위 한 줄로 "지금 어디까지 왔는가". 담당자와 인플루언서가 같은 문장을 본다. */
            <div className={`rounded-lg px-3 py-2.5 ${paid ? 'bg-emerald-50 border border-emerald-100' : payoutDate ? 'bg-blue-50 border border-blue-100' : 'bg-slate-50'}`}>
              <p className={`text-xs font-black ${paid ? 'text-emerald-700' : payoutDate ? 'text-blue-700' : 'text-slate-500'}`}>
                {paid
                  ? `지급 완료 · ${fmtDate(settlement.paidAt)}`
                  : payoutDate
                    ? `지급 예정일 ${payoutDate}`
                    : settlement.submitted
                      ? '서류 제출 완료 · 담당자가 지급일을 정하는 중'
                      : '정산 서류 제출 전'}
              </p>
              {settlementFee > 0 && (
                <p className="text-[12px] font-bold text-slate-400 mt-1">
                  정산 금액 {settlementFee.toLocaleString('ko-KR')}원
                </p>
              )}
              {settlement.payoutMemo && (
                <p className="text-[12.5px] font-medium text-slate-500 mt-1">{settlement.payoutMemo}</p>
              )}
            </div>
            )}

            {isInfluencer && !paid && (
              <>
                {/* 신분증 사본. 원천징수 신고에 필요하고, 예금주 확인에도 쓴다. */}
                <div className="space-y-1.5">
                  <p className="text-[12px] font-black text-slate-400">신분증 사본</p>
                  {settlement.idCardUrl && (
                    <a
                      href={settlement.idCardUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-[12.5px] font-bold text-blue-600 hover:underline break-all"
                    >
                      제출한 파일 열기 · {settlement.idCardName || '신분증 사본'}
                    </a>
                  )}
                  {renderFilePicker({
                    id: `idcard-${collabId}`,
                    accept: IMAGE_DOC_ACCEPT,
                    file: idCardFile,
                    onPick: setIdCardFile,
                    label: settlement.idCardUrl ? '다른 파일로 교체' : '신분증 사본 선택',
                    hint: `주민등록증 · 운전면허증 등 · jpg · png · pdf · 최대 ${UPLOAD_MAX_MB}MB`,
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Field label="은행명">
                    <input
                      value={stl.bankName}
                      onChange={e => setStl(p => ({ ...p, bankName: e.target.value }))}
                      placeholder="예: 국민은행"
                      className={fieldCls(stl.bankName)}
                    />
                  </Field>
                  <Field label="예금주명">
                    <input
                      value={stl.accountHolder}
                      onChange={e => setStl(p => ({ ...p, accountHolder: e.target.value }))}
                      placeholder="신분증과 같은 이름"
                      className={fieldCls(stl.accountHolder)}
                    />
                  </Field>
                </div>
                <Field label="계좌번호">
                  <input
                    value={stl.accountNumber}
                    /* 은행 앱에서 복사하면 공백과 문자가 섞여 온다. 서버도 같은
                       규칙으로 다시 거른다. */
                    onChange={e => setStl(p => ({ ...p, accountNumber: e.target.value.replace(/[^0-9-]/g, '') }))}
                    placeholder="- 없이 입력해도 됩니다"
                    inputMode="numeric"
                    className={fieldCls(stl.accountNumber)}
                  />
                </Field>
                <p className="text-[12px] font-bold text-slate-400 leading-relaxed">
                  예금주가 신분증의 이름과 다르면 은행에서 반송됩니다. 제출한 서류는 담당자만 열어 볼 수 있고
                  브랜드에게는 제출 여부만 표시됩니다.
                </p>
                <button
                  onClick={saveSettlementInfo}
                  disabled={busy}
                  className="w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
                >
                  {settlement.submitted ? '정산 서류 다시 제출' : '정산 서류 제출'}
                </button>
                {renderUploadProgress()}
              </>
            )}

            {/* 담당자: 제출물 열어 보기 + 지급일 입력 + 지급 완료 */}
            {isManager && (
              <>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5 space-y-1.5">
                  <p className="text-[12px] font-black text-slate-400">인플루언서 제출 서류</p>
                  {settlement.submitted ? (
                    <>
                      {settlement.idCardUrl ? (
                        <a
                          href={settlement.idCardUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-[12.5px] font-black text-blue-600 hover:underline break-all"
                        >
                          신분증 사본 열기 · {settlement.idCardName || '파일'}
                        </a>
                      ) : (
                        <p className="text-[12.5px] font-bold text-amber-600">신분증 사본이 없습니다.</p>
                      )}
                      <p className="text-xs font-bold text-slate-800">
                        {settlement.bankName} · {settlement.accountHolder}
                      </p>
                      <div className="flex items-center justify-between gap-3">
                        <code className="text-xs font-bold text-slate-800 break-all">{settlement.accountNumber}</code>
                        <button
                          onClick={() => void copyToClipboard(String(settlement.accountNumber || ''), '계좌번호')}
                          className="text-[12px] font-black text-blue-600 flex-shrink-0"
                        >
                          복사
                        </button>
                      </div>
                      <p className="text-[12px] font-bold text-slate-400">
                        제출 {fmtDate(settlement.submittedAt)}
                        {settlement.reviewedAt ? ` · 확인 ${fmtDate(settlement.reviewedAt)}` : ' · 미확인'}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400 font-medium">
                      아직 제출 전입니다. 지급일은 서류 없이도 먼저 정할 수 있습니다.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Field label="지급일">
                    <input
                      type="date"
                      value={payout.date}
                      onChange={e => setPayout(p => ({ ...p, date: e.target.value }))}
                      className={fieldCls(payout.date)}
                    />
                  </Field>
                  <Field label="메모 (선택)">
                    <input
                      value={payout.memo}
                      onChange={e => setPayout(p => ({ ...p, memo: e.target.value }))}
                      placeholder="예: 8월 회차 정산"
                      className={fieldCls(payout.memo)}
                    />
                  </Field>
                </div>
                <p className="text-[12px] font-bold text-slate-400 leading-relaxed">
                  저장하면 인플루언서 정산금 화면의 지급 예정일과 협업 현황 캘린더에 그대로 올라갑니다.
                </p>
                <button
                  onClick={savePayoutDate}
                  disabled={busy || !payout.date}
                  className="w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
                >
                  {payoutDate ? '지급일 다시 저장' : '지급일 저장하고 알리기'}
                </button>
                {!paid && settlement.submitted && (
                  brandPaid ? (
                    <button
                      onClick={() => act('complete_settlement', { paidDate: payout.date }, '지급 완료로 처리했습니다.')}
                      disabled={busy}
                      className="w-full px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-black disabled:opacity-40 hover:bg-emerald-500 transition-colors"
                    >
                      지급 완료 처리
                    </button>
                  ) : (
                    /* 브랜드 입금 전. 버튼을 감추는 대신 잠근 이유를 적어 둔다 —
                       버튼이 사라지면 담당자는 화면이 고장 난 줄로 읽는다. */
                    <div className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2.5">
                      <p className="text-[12.5px] font-black text-amber-700">브랜드 입금 확인 전입니다</p>
                      <p className="text-[12px] font-bold text-amber-600 mt-0.5 leading-relaxed">
                        브랜드가 픽스폴리오에 보낸 일괄 정산금을 캠페인 정산 탭에서 먼저 확인해 주세요. 확인하면
                        지급 완료 처리가 열립니다.
                      </p>
                    </div>
                  )
                )}
              </>
            )}
          </div>
        );
      }

      case 'upload':
      default:
        return (
          <div className="space-y-3">
            <div className={`rounded-lg px-3 py-2.5 ${collab.uploadConfirmedAt ? 'bg-emerald-50 border border-emerald-100' : 'bg-slate-50'}`}>
              <p className={`text-xs font-black ${collab.uploadConfirmedAt ? 'text-emerald-700' : 'text-slate-500'}`}>
                {collab.uploadConfirmedAt
                  ? `업로드 확인 완료 · ${fmtDate(collab.uploadConfirmedAt)}`
                  : collab.uploadUrl
                    ? '게시물 등록됨 · 브랜드 확인 대기'
                    : '아직 업로드 전'}
              </p>
              {collab.uploadUrl && (
                <a href={collab.uploadUrl} target="_blank" rel="noopener noreferrer" className="block text-[12.5px] font-bold text-blue-600 hover:underline break-all mt-1">
                  {collab.uploadUrl}
                </a>
              )}
            </div>

            {/*
              업로드 허락. 영상 검토가 닫혀 있고 아직 게시물이 안 올라온 그 사이에만 선다.
              이 구간이 실제로 가장 오래 멈춰 있던 자리다 — 브랜드는 검토를 끝냈고
              인플루언서는 "올려도 된다"는 말을 기다리고 있었다.
            */}
            {isInfluencer && doneOf('video') && !collab.uploadUrl && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-xs font-black text-emerald-800">
                  브랜드 검토 완료 · 담당자와 소통 후 업로드 일정을 정하세요
                </p>
                <p className="text-[12px] font-bold text-emerald-700/80 mt-1 leading-relaxed">
                  검토를 마친 초안 영상과 본문 캡션을 그대로 올리시면 됩니다. 올리는 날짜는 담당자와
                  맞춰 주세요. 올린 뒤 아래에 게시물 링크와 광고 파트너십 코드, 클린본 영상을 남겨 주세요.
                </p>
                {videoWork?.payload?.caption && (
                  <div className="mt-2">
                    {renderCaptionView(String(videoWork.payload.caption), '검토 완료된 본문 캡션 · 이대로 붙여넣어 주세요')}
                  </div>
                )}
              </div>
            )}

            {isInfluencer ? (
              <>
                <Field label="게시물 링크">
                  <input value={uploadLink} onChange={e => setUploadLink(e.target.value)} placeholder="https://" className={inputCls} />
                </Field>
                <Field label="광고 파트너십 코드">
                  <input value={adCode} onChange={e => setAdCode(e.target.value)} placeholder="브랜디드 콘텐츠 파트너십 코드" className={inputCls} />
                </Field>
                {/*
                  클린본. 코드 칸 바로 아래에 둔다 — 브랜드가 광고로 돌릴 때 코드와
                  클린본을 함께 쓰므로, 한쪽만 받고 나머지를 나중에 요청하면 그 왕복이
                  다시 카카오톡에서 일어난다.
                */}
                <div className="space-y-1.5">
                  <p className="text-[12px] font-black text-slate-400">클린본 영상 (선택)</p>
                  {collab.cleanFileUrl && !cleanFile && (
                    <>
                      {renderDownloadFile(collab.cleanFileUrl, collab.cleanFileName || '클린본 영상')}
                      <p className="text-[12px] font-bold text-emerald-600">
                        올려 둔 클린본이 있습니다. 새 파일을 고르면 이 파일을 대신합니다.
                      </p>
                    </>
                  )}
                  {renderFilePicker({
                    id: `clean-file-${collabId}`,
                    accept: VIDEO_ACCEPT,
                    file: cleanFile,
                    onPick: setCleanFile,
                    label: collab.cleanFileUrl ? '클린본 다시 선택' : '클린본 파일 선택',
                    hint: `자막·로고 없는 원본 영상 · mp4 · mov · webm · 최대 ${UPLOAD_MAX_MB}MB`,
                  })}
                </div>
                <button
                  onClick={() => {
                    // 링크는 서버도 막지만, 여기서 먼저 본다 — 클린본을 먼저 올리고
                    // 나서 "게시물 링크를 입력해 주세요"로 거절되면 수백 MB 를 그냥
                    // 올려보낸 것이 된다(모바일 데이터로는 더 아프다).
                    if (!uploadLink.trim()) {
                      onNotify('게시물 링크를 입력해 주세요.', 'error');
                      return;
                    }
                    void saveWork('upload', { link: uploadLink.trim(), adCode }, cleanFile);
                  }}
                  disabled={busy}
                  className="w-full px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-black disabled:opacity-40 hover:bg-slate-700 transition-colors"
                >
                  업로드 정보 등록
                </button>
                {renderUploadProgress()}
              </>
            ) : (
              <>
                <div className="rounded-lg bg-slate-50 px-3 py-2.5 space-y-2">
                  <div>
                    <p className="text-[12px] font-black text-slate-400 mb-1">광고 파트너십 코드</p>
                    {collab.adCode ? (
                      <div className="flex items-center justify-between gap-3">
                        <code className="text-xs font-bold text-slate-800 break-all">{collab.adCode}</code>
                        <button onClick={() => void copyToClipboard(collab.adCode, '광고 코드')} className="text-[12px] font-black text-blue-600 flex-shrink-0">복사</button>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 font-medium">인플루언서가 코드를 공유하면 여기에 표시됩니다.</p>
                    )}
                  </div>
                  {/* 클린본은 코드와 한 칸에 둔다. 광고로 돌릴 때 두 개를 같이 챙긴다. */}
                  <div className="pt-2 border-t border-slate-200/70">
                    <p className="text-[12px] font-black text-slate-400 mb-1">클린본 영상</p>
                    {collab.cleanFileUrl ? (
                      renderDownloadFile(collab.cleanFileUrl, collab.cleanFileName || '클린본 영상')
                    ) : (
                      <p className="text-xs text-slate-400 font-medium">인플루언서가 클린본을 올리면 여기에서 받을 수 있습니다.</p>
                    )}
                  </div>
                </div>
                {collab.uploadUrl && !collab.uploadConfirmedAt && (
                  <button
                    onClick={async () => {
                      // 마지막 단계까지 확인했으면 이 협업에서 브랜드가 할 일은 끝났다.
                      const ok = await act('confirm_step', { stepKey: 'upload' }, '업로드를 확인했습니다.');
                      if (ok) onStepComplete?.('upload');
                    }}
                    disabled={busy}
                    className="w-full px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-black disabled:opacity-40 hover:bg-emerald-500 transition-colors"
                  >
                    업로드 확인 완료
                  </button>
                )}
              </>
            )}

            {renderFeedbackThread('upload')}
          </div>
        );
    }
  };

  /** 단계 한 줄에 붙는 상태 한 마디. 길면 읽지 않는다. */
  const statusText = (step: StepKey, done: boolean, current: boolean) => {
    if (done) return '완료';
    // 잠긴 줄에는 "진행 전"이 아니라 무엇을 기다리는지 적는다.
    const blocker = lockedBy(step);
    if (blocker) return `${blocker} 검토 후 진행`;
    // 내 차례인 단계에는 상태가 아니라 할 일을 적는다. "진행 중"은 무엇을 해야
    // 하는지 아무것도 말해 주지 않는다 — 배송 줄에서 가장 크게 걸렸던 부분이다.
    const turn = turnOf(step);
    if (turn?.mine) return turn.short;
    if (revisionOf(step)) return isInfluencer ? '피드백 반영이 필요합니다' : '수정 요청 전달됨';
    if (step === 'shipping' && shipping.filled) return isInfluencer ? '입력 완료 · 브랜드 발송 대기' : '발송해 주세요';
    if (step === 'plan' && planWork) return isInfluencer ? '입력 완료 · 브랜드 확인 대기' : '확인해 주세요';
    if (step === 'video' && videoWork) {
      // 본문 캡션만 저장된 상태. 아직 검토받을 영상이 없다는 것을 양쪽에 그대로 적는다.
      if (!videoFilePresent()) return isInfluencer ? '본문 저장됨 · 영상을 올려 주세요' : '영상 대기 중';
      return isInfluencer ? '등록 완료 · 브랜드 확인 대기' : '확인해 주세요';
    }
    if (step === 'upload' && collab.uploadUrl) return isInfluencer ? '등록 완료 · 브랜드 확인 대기' : '확인해 주세요';
    if (step === 'guide' && guideFiles.length === 0) return isBrandSide ? '가이드를 올려 주세요' : '브랜드 준비 중';
    if (step === 'settlement') {
      // 브랜드는 인플루언서 지급 일정이 아니라 자기 입금의 접수 여부를 본다.
      if (role === 'brand') return brandReceived ? '정산 완료' : '픽스폴리오 정산 예정';
      if (settlement.paidAt) return '지급 완료';
      if (settlement.payoutDate) return `지급 예정일 ${settlement.payoutDate}`;
      if (settlement.submitted) return isManager ? '지급일을 정해 주세요' : '담당자 확인 대기';
      return isInfluencer ? '서류를 제출해 주세요' : '인플루언서 서류 대기';
    }
    return current ? '진행 중' : '진행 전';
  };

  /**
   * 보드 맨 위 한 칸 — "지금 할 일".
   *
   * 다섯 줄의 색만으로는 부족했다. 색은 이미 무언가를 말하고 있었지만(완료 · 진행 전),
   * 처음 이 화면을 여는 사람에게 그 색의 뜻을 알려 주는 것은 아무것도 없었다. 그래서
   * 할 일을 문장으로 한 번 적고, 그 단계로 바로 가는 버튼을 붙인다. 할 일이 없으면
   * 무엇을 기다리는 중인지 적는다 — 기다리는 중이라는 것도 정보다.
   */
  const renderActionBanner = () => {
    if (myAction) {
      const amber = myAction.revision;
      return (
        <div
          className={`px-4 py-3.5 border-b ${
            amber ? 'bg-amber-50 border-amber-100' : 'bg-blue-50 border-blue-100'
          }`}
        >
          <div className="flex items-start gap-3">
            <span className="relative flex h-2.5 w-2.5 mt-1 flex-shrink-0">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 ${
                  amber ? 'bg-amber-400' : 'bg-blue-400'
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                  amber ? 'bg-amber-500' : 'bg-blue-600'
                }`}
              />
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-[12.5px] font-black ${amber ? 'text-amber-700' : 'text-blue-700'}`}>
                {amber ? '수정 요청' : '진행 요청'} · {myAction.title}
              </p>
              <p className="text-xs font-bold text-slate-700 mt-0.5 leading-relaxed break-keep">{myAction.todo}</p>
            </div>
            {!solo && open !== myAction.key && (
              <button
                type="button"
                onClick={() => setOpen(myAction.key)}
                className={`px-3 py-2 rounded-lg text-[12.5px] font-black text-white flex-shrink-0 transition-colors ${
                  amber ? 'bg-amber-500 hover:bg-amber-400' : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                바로 가기
              </button>
            )}
          </div>
        </div>
      );
    }

    if (waitingStep) {
      return (
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/80">
          <p className="text-[12.5px] font-black text-slate-500">
            지금은 {waitingStep.owner === 'brand' ? '브랜드' : '인플루언서'}를 기다리는 중입니다 · {waitingStep.title}
          </p>
          <p className="text-[12.5px] font-bold text-slate-400 mt-0.5 break-keep">{waitingStep.waitingNote}</p>
        </div>
      );
    }

    return (
      <div className="px-4 py-3 border-b border-emerald-100 bg-emerald-50/70">
        <p className="text-[12.5px] font-black text-emerald-700">모든 단계가 끝났습니다 · 더 입력할 것이 없습니다</p>
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      {renderActionBanner()}
      {visibleStates.map((s, pos) => {
        /* 번호는 늘 다섯 단계 안에서의 자리다. 기획안만 보고 있다고 해서 그 줄이 1번이
           되면, 브랜드는 이 사람이 첫 단계에 서 있다고 읽는다. */
        const i = STEPS.findIndex(step => step.key === s.key);
        const isOpen = solo || open === s.key;
        const stage = stageOf(s.key);
        return (
          <div key={s.key} className={pos === 0 ? '' : 'border-t border-slate-100'}>
            <button
              type="button"
              onClick={() => { if (!solo) setOpen(isOpen ? '' : s.key); }}
              aria-expanded={solo ? undefined : isOpen}
              className={`w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors ${solo ? 'cursor-default ' : ''}${
                /* 내 차례인 줄은 펼쳐져 있어도 색을 뺏기지 않는다. 펼치면 회색이 되던
                   예전에는, 배너를 보고 눌러 들어간 순간 그 줄이 다른 줄과 같아졌다. */
                s.action
                  ? s.revision
                    ? 'bg-amber-50 hover:bg-amber-100/70'
                    : 'bg-blue-50 hover:bg-blue-100/70'
                  : isOpen
                    ? 'bg-slate-50'
                    : s.done
                      ? 'bg-emerald-50/60 hover:bg-emerald-50'
                      : s.submitted
                        ? 'bg-emerald-50/40 hover:bg-emerald-50'
                        : s.revision
                          ? 'bg-amber-50/50 hover:bg-amber-50'
                          : 'hover:bg-slate-50/60'
              }`}
            >
              {/* 동그라미 색이 이 줄의 상태다. 다 채워 넣었지만 상대의 확인을 기다리는
                  단계는 옅은 초록 — 완료(진한 초록)와 진행 전(회색) 사이의 자리다. */}
              <span className="relative flex-shrink-0">
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-black ${
                    s.action
                      ? s.revision
                        ? 'bg-amber-500 text-white'
                        : 'bg-blue-600 text-white'
                      : s.done
                        ? 'bg-emerald-500 text-white'
                        : s.submitted
                          ? 'bg-emerald-100 text-emerald-600'
                          : s.revision
                            ? 'bg-amber-100 text-amber-700'
                            : s.current
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {s.done || s.submitted ? '✓' : i + 1}
                </span>
                {/* 지금 손대야 하는 줄에만 붙는 점. 접힌 목록에서도 눈이 먼저 간다. */}
                {s.action && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-70 ${
                        s.revision ? 'bg-amber-400' : 'bg-blue-400'
                      }`}
                    />
                    <span
                      className={`relative inline-flex rounded-full h-2 w-2 ring-2 ring-white ${
                        s.revision ? 'bg-amber-500' : 'bg-blue-600'
                      }`}
                    />
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className={`text-sm font-black truncate ${s.action || s.done || s.submitted || s.current || s.revision ? 'text-slate-900' : 'text-slate-400'}`}>
                    {s.title}
                  </span>
                  {/* 진행 요청 배지. 색만으로는 "내 차례"라는 뜻이 전달되지 않는다 —
                      색을 구분하기 어려운 사람에게도 남는 글자가 있어야 한다. */}
                  {s.action && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[11px] font-black flex-shrink-0 ${
                        s.revision ? 'bg-amber-500 text-white' : 'bg-blue-600 text-white'
                      }`}
                    >
                      {s.revision ? '수정 요청' : '진행 요청'}
                    </span>
                  )}
                </span>
                <span
                  className={`block text-[12.5px] font-bold truncate ${
                    s.action
                      ? s.revision
                        ? 'text-amber-700'
                        : 'text-blue-700'
                      : isOpen
                        ? 'text-slate-400'
                        : s.done || s.submitted
                          ? 'text-emerald-600'
                          : s.revision
                            ? 'text-amber-600'
                            : 'text-slate-400'
                  }`}
                >
                  {/* 내 차례인 줄은 펼쳐도 할 일을 그대로 둔다. 펼침 안내문(lead)으로
                      바뀌면 방금 읽은 요청 문장이 사라진다. */}
                  {isOpen && !s.action
                    ? /* 정산 안내문만 역할에 따라 다르다 — 브랜드는 서류를 내지 않는다. */
                      s.key === 'settlement' && role === 'brand'
                      ? '픽스폴리오에 보낼 정산금입니다.'
                      : s.lead
                    : statusText(s.key, s.done, s.current)}
                </span>
              </span>
              {/* 단계마다의 마감은 담당자 화면에만 남긴다.
                  이 날짜는 담당자가 단계를 열 때 하나씩 잡는 값이라, 브랜드와 인플루언서
                  화면에서는 줄마다 다른 기준의 날짜가 서고 단계가 넘어갈 때마다 숫자가
                  바뀌었다 — 어디서 나온 날짜인지 화면이 말해 주지 않는다. 당사자가 지켜야
                  하는 날은 업로드 일정 하나이고, 그것은 목록 카드와 머리줄에 적혀 있다. */}
              {(role === 'manager' || selfRun) && stage?.dueDate && !s.done && !s.submitted && (!isOpen || solo) && (
                <span className="text-[12px] font-black text-slate-400 flex-shrink-0">{fmtDate(stage.dueDate)}까지</span>
              )}
              {/* 한 단계만 보고 있을 때는 접을 것이 없다 — 접으면 화면에 아무것도 안 남는다. */}
              {!solo && (
                <span className={`text-slate-300 flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}>▾</span>
              )}
            </button>
            {/* 펼친 내용은 머리줄에서 살짝 떼어 놓는다.
                내 차례인 단계는 머리줄이 파란 칸이고(bg-blue-50), 그 아래 첫 줄도
                파란 안내 칸인 경우가 많다("제품을 받을 주소를 입력해 주세요").
                여백이 없으면 모바일에서 두 파란 칸이 한 덩어리로 붙어 보여, 안내문이
                머리줄에 눌린 것처럼 읽힌다. */}
            {isOpen && (
              <div className="px-4 pt-2 pb-4">
                {renderStep(s.key)}
                {/* 이 단계의 입력 링크. 인플루언서 · 고객사에게 보내면 가입 없이 이 단계를 채운다. */}
                {selfRun && collab.stageLinks?.[s.key] && !s.done && (
                  <StageLinkRow
                    token={String(collab.stageLinks[s.key])}
                    label={({ shipping: '배송', plan: '기획안', video: '영상 초안', upload: '업로드' } as Record<string, string>)[s.key] || s.title}
                    onNotify={onNotify}
                  />
                )}
                {/* 제품을 보내지 않는 협업: 배송을 건너뛰고 기획안부터. */}
                {selfRun && s.key === 'shipping' && !s.done && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act('skip_shipping', {}, '배송 없이 기획안부터 진행해요.')}
                    className="mt-3 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-black text-slate-600 hover:border-slate-400 disabled:opacity-50"
                  >
                    배송 없음 — 건너뛰고 기획안부터
                  </button>
                )}
                {/* 직접 운영하는 협업은 브랜드가 마감을 바로 바꾼다(횟수 제한 없음). */}
                {selfRun && stage && !s.done && ['plan', 'video', 'upload'].includes(s.key) && (
                  <DueChanger
                    current={String(stage.dueDate || '')}
                    busy={busy}
                    onChange={(nextDue) => act('change_schedule', { stageKey: stage.stageKey, nextDue }, '마감일을 바꿨어요.')}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* 나머지 단계로 가는 문. 지난 단계를 되짚어 보는 일은 자주는 아니지만 분명히
          있고, 한 단계만 남겨 두면 그 길이 화면에서 사라진다. */}
      {soloStep && (
        <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setShowAllSteps(!showAllSteps)}
            className="text-[12.5px] font-black text-slate-500 hover:text-slate-900 transition-colors"
          >
            {showAllSteps ? '이 단계만 보기' : '전체 단계 보기'}
          </button>
        </div>
      )}

      {selfRun && (
        <PayoutPanel
          collabId={collabId}
          token={String(collab.payoutLink || '')}
          docs={collab.payoutDocs || null}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};

/**
 * 적는 만큼 늘어나는 글상자. 처음엔 rows 줄, 글이 길어지면 maxRows 줄까지 늘고 그 뒤로는 스크롤.
 * 피드백이 3~4줄을 넘으면 위 내용이 가려져 다시 읽기 어려웠다.
 */
function AutoGrowTextarea({ maxRows = 12, className = '', ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { maxRows?: number }) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cs = window.getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 || 18;
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    const max = line * maxRows + pad;
    const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    el.style.height = 'auto';
    const full = el.scrollHeight + border;
    el.style.height = `${Math.min(full, max)}px`;
    el.style.overflowY = full > max + 1 ? 'auto' : 'hidden';
  }, [props.value, maxRows]);
  return <textarea ref={ref} {...props} className={`${className} resize-none`} />;
}

export default CampaignProcessBoard;
