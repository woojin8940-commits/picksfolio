import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openPostcodeSearch } from '../../utils/daumPostcode';

/**
 * 단계별 입력 링크 페이지 — /w/<토큰>
 *
 * 브랜드 · 대행사가 직접 운영하는 캠페인(도구 모드)에서, 가입 없이 진행 단계를 채우는 화면이다.
 * 링크 하나가 단계 하나(배송 · 기획안 · 영상 초안 · 업로드)를 연다. 들어오면 버튼 두 개가 보인다 —
 * 인플루언서가 입력하는 쪽과, 브랜드 · 대행사 · 고객사가 확인하는 쪽. 누른 쪽만 펼쳐진다.
 * 누가 했는지는 처음에 적은 이름으로 남는다. 연락처는 이 화면에 없다.
 */

type Version = {
  id: string; version: number; status: string; body: string; link: string;
  fileUrl: string; fileName: string; caption: string; adCode: string;
  by: string; at: string; reviewedBy: string; reviewedAt: string | null;
};
type Feedback = { id: string; versionId: string; anchor?: string; body: string; by: string; status: string; at: string };
type Shipping = {
  recipient: string; phone: string; postcode: string; address1: string; address2: string; memo: string;
  status: string; courier: string; trackingNumber: string; shippedAt: string | null; savedBy: string;
};
type LinkData = {
  stage: 'shipping' | 'plan' | 'video' | 'upload';
  stageLabel: string;
  readOnly: boolean;
  collabId: string;
  campaign: {
    title: string; brandName: string; productName: string; productUrl: string; thumbnailUrl: string;
    guideNote: string; guideUrl: string; guideFiles: { url: string; name: string }[]; concept: string;
  };
  influencer: { handle: string; profileImage: string };
  step: { status: string; dueDate: string; waitingFor: string; exists: boolean };
  versions: Version[];
  feedbacks: Feedback[];
  shipping: Shipping | null;
  upload: { url: string; adCode: string; confirmedAt: string | null } | null;
};

const INPUT = 'w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500';
const LABEL = 'block text-xs font-black text-slate-700 mb-1.5';

const BUTTONS: Record<LinkData['stage'], [string, string]> = {
  shipping: ['배송지 입력', '송장 입력'],
  plan: ['기획안 입력', '기획안 피드백'],
  video: ['초안 업로드', '영상 피드백'],
  upload: ['업로드 링크 입력', '업로드 정보'],
};

const seoulToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dateText = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? `${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : '');
const timeText = (v: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const k = new Date(d.getTime() + 9 * 3600_000);
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
};
const daysLeft = (due: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${seoulToday()}T00:00:00Z`)) / 86_400_000);
};

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: '앞 단계 진행 중', cls: 'bg-slate-100 text-slate-500' },
  active: { label: '입력 대기', cls: 'bg-blue-50 text-blue-600' },
  submitted: { label: '확인 대기', cls: 'bg-amber-50 text-amber-700' },
  revision: { label: '수정 요청됨', cls: 'bg-red-50 text-red-600' },
  done: { label: '완료', cls: 'bg-emerald-50 text-emerald-600' },
};

/** 가입 없이 파일을 올린다. 링크 토큰으로 업로드 자리를 받고 브라우저에서 저장소로 바로 보낸다. */
async function uploadWithLink(token: string, collabId: string, file: File, onProgress: (r: number) => void) {
  const sign = await fetch('/api/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-collab-link': token },
    body: JSON.stringify({ username: `links-${collabId}`, filename: file.name, mimeType: file.type, size: file.size }),
  });
  const s = await sign.json().catch(() => ({}));
  if (!sign.ok) return { error: String(s?.error || '업로드를 시작하지 못했어요.') };
  const uploadUrl = String(s?.uploadUrl || '');
  const publicUrl = String(s?.publicUrl || '');
  if (!uploadUrl || !publicUrl) return { error: '업로드를 시작하지 못했어요.' };
  const sent = await new Promise<{ error?: string }>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('content-type', String(s?.contentType || 'application/octet-stream'));
    xhr.setRequestHeader('cache-control', 'max-age=31536000');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total); };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300 ? {} : { error: `업로드에 실패했어요. (${xhr.status})` });
    xhr.onerror = () => resolve({ error: '업로드 중 연결이 끊겼어요. 다시 시도해 주세요.' });
    xhr.send(file);
  });
  if (sent.error) return { error: sent.error };
  return { url: publicUrl };
}

const CollabStageLinkPage: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<LinkData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [side, setSide] = useState<'' | 'input' | 'review'>('');
  const [postcodeFailed, setPostcodeFailed] = useState(false);
  const [memoCustom, setMemoCustom] = useState(false);
  // 방금 끝낸 입력 — 맨 위에 '완료' 카드로 남겨 눌렸는지 헷갈리지 않게 한다.
  const [doneMsg, setDoneMsg] = useState('');
  const sideTouched = useRef(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  // 입력값
  const [scenes, setScenes] = useState<Scene[]>([emptyScene()]);
  const setScene = (i: number, patch: Partial<Scene>) => setScenes((prev) => prev.map((sc, j) => (j === i ? { ...sc, ...patch } : sc)));
  const [caption, setCaption] = useState('');
  const [postLink, setPostLink] = useState('');
  const [adCode, setAdCode] = useState('');
  const [file, setFile] = useState<{ url: string; name: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [ship, setShip] = useState({ recipient: '', phone: '', postcode: '', address1: '', address2: '', memo: '' });
  const [courier, setCourier] = useState('');
  // 저장된 요청 사항이 목록에 없는 문장이면 직접 입력 칸으로 보여 준다.
  const memoIsPreset = !memoCustom && (ship.memo === '' || MEMO_PRESETS.includes(ship.memo));
  const [tracking, setTracking] = useState('');
  const [comment, setComment] = useState('');
  const [resubmitDue, setResubmitDue] = useState(addDays(seoulToday(), 2));

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/collab-link?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || '링크를 열지 못했어요.');
      setData(json as LinkData);
      setError('');
    } catch (e) {
      setError((e as Error).message || '링크를 열지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // 재제출 기한 기본값: 오늘+2일과 이 단계 마감 중 늦은 날. 마감이 한참 남았는데
  // 기한이 이틀 뒤로 잡혀 있으면 원래 일정보다 인플루언서를 더 재촉하게 된다.
  const stepDue = data?.step?.dueDate || '';
  useEffect(() => {
    const base = addDays(seoulToday(), 2);
    setResubmitDue(/^\d{4}-\d{2}-\d{2}$/.test(stepDue) && stepDue > base ? stepDue : base);
  }, [stepDue]);

  // 이전에 낸 내용이 있으면 고쳐 내기 쉽게 채워 둔다.
  useEffect(() => {
    if (!data) return;
    const last = data.versions[0];
    if (last) {
      setScenes(parseScenes(last.body || ''));
      setCaption(last.caption || '');
      setPostLink(last.link || data.upload?.url || '');
      setAdCode(last.adCode || data.upload?.adCode || '');
    }
    if (data.shipping) {
      const s = data.shipping;
      setShip({ recipient: s.recipient, phone: s.phone, postcode: s.postcode, address1: s.address1, address2: s.address2, memo: s.memo });
      setCourier(s.courier);
      setTracking(s.trackingNumber);
    }
  }, [data]);

  // 배송 링크는 거의 인플루언서가 연다 — 배송지가 아직 없으면 입력 칸을 펼친 채로 보여 준다.
  useEffect(() => {
    if (!data || sideTouched.current || data.readOnly) return;
    if (data.stage === 'shipping' && !data.shipping?.address1 && data.step.status !== 'done') setSide('input');
    // 다른 단계도 아직 낸 것이 없으면 입력 칸부터 펼친다.
    else if (data.stage !== 'shipping' && (data.versions.length === 0 || data.step.status === 'revision') && data.step.status !== 'done' && !data.step.waitingFor) setSide('input');
    // 제출돼 확인을 기다리는 중이면 확인 쪽(수정 요청 내용 칸)을 펼친다.
    else if (data.stage !== 'shipping' && data.step.status === 'submitted') setSide('review');
  }, [data]);

  // 이름은 묻지 않는다 — 입력하는 쪽(인플루언서)은 계정으로, 확인하는 쪽은 브랜드 이름으로 남긴다.
  const influencerActor = data?.influencer.handle ? `@${data.influencer.handle}` : '인플루언서';
  const act = async (action: string, payload: Record<string, unknown>, ok: string, actor = side === 'input' ? influencerActor : (data?.campaign.brandName || '브랜드')) => {
    if (!data || busy) return false;
    if (!actor.trim()) {
      setToast({ text: '이름을 입력해 주세요.', error: true });
      return false;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/collab-workflow/${encodeURIComponent(data.collabId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-collab-link': token },
        body: JSON.stringify({ action, linkName: actor.trim(), ...payload }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ text: json?.error || '저장하지 못했어요.', error: true });
        return false;
      }
      setToast({ text: ok });
      setDoneMsg(ok);
      setSide('');
      sideTouched.current = true;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      await load();
      // 저장 직후 바로 읽으면 상단 상태(입력 대기 · 확인 대기)가 한 박자 늦게 오는 경우가 있었다.
      // 한 번 더 읽어 상태 표시를 맞춘다.
      window.setTimeout(() => void load(), 1500);
      return true;
    } catch {
      setToast({ text: '저장하지 못했어요. 잠시 후 다시 시도해 주세요.', error: true });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async (f: File | undefined) => {
    if (!f || !data) return;
    setProgress(0);
    const res = await uploadWithLink(token, data.collabId, f, setProgress);
    setProgress(null);
    if (res.error || !res.url) {
      setToast({ text: res.error || '업로드에 실패했어요.', error: true });
      return;
    }
    setFile({ url: res.url, name: f.name });
  };

  const latest = data?.versions[0] || null;
  const feedbackByVersion = useMemo(() => {
    const m = new Map<string, Feedback[]>();
    for (const f of data?.feedbacks || []) {
      const list = m.get(f.versionId) || [];
      list.push(f);
      m.set(f.versionId, list);
    }
    return m;
  }, [data]);

  // 마지막 제출본에 달린 피드백. 전체 피드백을 먼저, 그다음 장면 순서대로.
  const latestFeedbacks = (latest ? feedbackByVersion.get(latest.id) || [] : [])
    .slice()
    .sort((a, b) => anchorOrder(a.anchor) - anchorOrder(b.anchor));

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="w-9 h-9 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-6 text-center">
        <div>
          <p className="text-base font-black text-slate-900">링크를 열 수 없어요</p>
          <p className="text-sm text-slate-500 font-medium mt-2">{error}</p>
        </div>
      </div>
    );
  }

  const { campaign, step, stage } = data;
  const status = STATUS[step.status] || STATUS.pending;
  const left = daysLeft(step.dueDate);
  const blocked = !!step.waitingFor;
  const locked = data.readOnly || step.status === 'done';
  const [inputLabel, reviewLabel] = BUTTONS[stage];
  const canReview = stage === 'shipping'
    ? !!data.shipping?.address1 && data.shipping.status !== 'shipped'
    : step.status === 'submitted' || (stage === 'video' && !!latest?.fileUrl && step.status !== 'done');

  const searchAddress = async () => {
    const ok = await openPostcodeSearch(({ postcode, address }) => {
      setShip((prev) => ({ ...prev, postcode, address1: address }));
      setPostcodeFailed(false);
      setTimeout(() => document.getElementById('link-ship-detail')?.focus(), 100);
    });
    if (!ok) setPostcodeFailed(true);
  };

  const submitInput = async () => {
    if (stage === 'shipping') {
      if (!ship.recipient.trim()) { setToast({ text: '받는 분 이름을 입력해 주세요.', error: true }); return; }
      if (!ship.phone.trim()) { setToast({ text: '연락처를 입력해 주세요.', error: true }); return; }
      if (!ship.address1.trim()) { setToast({ text: '주소를 검색해 입력해 주세요.', error: true }); return; }
      // 배송지는 받는 분이 직접 적는다 — 그 이름을 입력한 사람으로 남겨서 이름을 두 번 적지 않게 한다.
      await act('save_shipping', ship, '배송지를 저장했어요.', ship.recipient);
      return;
    }
    if (stage === 'plan') {
      const filled = scenes.filter((sc) => sc.shot.trim() || sc.subtitle.trim() || sc.narration.trim());
      const missingShot = scenes.findIndex((sc) => !sc.shot.trim() && (sc.subtitle.trim() || sc.narration.trim()));
      if (missingShot >= 0) { setToast({ text: `장면 ${missingShot + 1}의 장면 설명을 입력해 주세요.`, error: true }); return; }
      if (filled.length === 0 && !file && !latest?.fileUrl) { setToast({ text: '장면 1의 장면 설명을 입력해 주세요.', error: true }); return; }
      const ok = await act('save_step_work', { stepKey: 'plan', body: formatScenes(filled), ...(file ? { fileUrl: file.url, fileName: file.name } : {}) }, '기획안을 제출했어요.');
      if (ok) setFile(null);
      return;
    }
    if (stage === 'video') {
      if (!file && !latest?.fileUrl) { setToast({ text: '초안 영상 파일을 올려 주세요.', error: true }); return; }
      const ok = await act('save_step_work', { stepKey: 'video', caption, ...(file ? { fileUrl: file.url, fileName: file.name } : {}) }, '영상 초안을 제출했어요.');
      if (ok) setFile(null);
      return;
    }
    if (!postLink.trim()) { setToast({ text: '게시물 링크를 입력해 주세요.', error: true }); return; }
    if (!/^https?:\/\/(www\.)?instagram\.com\/(p|reel|reels|tv)\/[A-Za-z0-9_-]+/i.test(postLink.trim())) {
      setToast({ text: '인스타그램 게시물 링크(https://www.instagram.com/reel/...)를 넣어 주세요.', error: true });
      return;
    }
    if (!adCode.trim()) { setToast({ text: '파트너십 코드를 입력해 주세요.', error: true }); return; }
    await act('save_step_work', { stepKey: 'upload', link: postLink.trim(), adCode: adCode.trim() }, '업로드 정보를 저장했어요.');
  };

  const approve = async () => {
    if (stage === 'shipping') {
      if (!tracking.trim()) { setToast({ text: '송장번호를 입력해 주세요.', error: true }); return; }
      await act('mark_shipped', { courier, trackingNumber: tracking }, '발송 완료 처리했어요.', data?.campaign.brandName || '브랜드');
      return;
    }
    await act('confirm_step', { stepKey: stage }, stage === 'upload' ? '업로드를 확인했어요.' : '승인했어요. 다음 단계가 시작됐어요.');
  };

  const requestRevision = async () => {
    if (!comment.trim()) { setToast({ text: '수정할 내용을 입력해 주세요.', error: true }); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(resubmitDue)) { setToast({ text: '재제출 기한을 선택해 주세요.', error: true }); return; }
    const ok = await act(
      'step_feedback',
      { stepKey: stage, items: [{ anchor: '', body: comment.trim() }], resubmitDue },
      '수정 요청을 전달했어요.',
    );
    if (ok) setComment('');
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-xl mx-auto px-4 py-6 space-y-3">
        {/* 머리 */}
        <div className="bg-white rounded-2xl border border-slate-100 p-4">
          <div className="flex items-center gap-3">
            {campaign.thumbnailUrl ? (
              <img src={campaign.thumbnailUrl} alt="" className="w-12 h-12 rounded-xl object-cover bg-slate-100 shrink-0" />
            ) : (
              <span className="w-12 h-12 rounded-xl bg-slate-100 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-400 truncate">{campaign.brandName}</p>
              <p className="text-base font-black text-slate-900 truncate">{campaign.title || '캠페인'}</p>
              {data.influencer.handle && (
                <p className="text-xs font-bold text-slate-500 truncate">{`@${data.influencer.handle}`}</p>
              )}
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <span className="px-2 py-1 rounded-lg bg-slate-900 text-white text-xs font-black">{data.stageLabel}</span>
            <span className={`px-2 py-1 rounded-lg text-xs font-black ${status.cls}`}>{status.label}</span>
            {step.dueDate && step.status !== 'done' && (
              <span className={`px-2 py-1 rounded-lg text-xs font-black ${left !== null && left < 0 ? 'bg-red-50 text-red-600' : 'bg-slate-100 text-slate-600'}`}>
                {`마감 ${dateText(step.dueDate)}${left === null ? '' : left < 0 ? ` · ${-left}일 지남` : left === 0 ? ' · 오늘' : ` · ${left}일 남음`}`}
              </span>
            )}
          </div>
          {data.readOnly && (
            <p className="mt-3 text-xs font-bold text-slate-500">진행이 끝난 협업이에요. 기록만 볼 수 있어요.</p>
          )}
          {blocked && !data.readOnly && (
            <p className="mt-3 text-xs font-bold text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
              {`앞 단계(${step.waitingFor})가 끝나면 입력할 수 있어요.`}
            </p>
          )}
        </div>

        {doneMsg && (
          <div className="rounded-2xl bg-emerald-600 text-white p-5 text-center shadow-sm">
            <div className="mx-auto w-11 h-11 rounded-full bg-white/20 flex items-center justify-center">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>
            </div>
            <p className="text-base font-black mt-2.5">완료</p>
            <p className="text-sm font-bold text-white/90 mt-0.5">{doneMsg}</p>
          </div>
        )}

        {/* 받은 피드백 — 어느 탭을 열어 두든 가장 먼저 보이도록 링크 맨 위(제품 · 가이드 위)에 둔다. */}
        {!locked && step.status === 'revision' && latestFeedbacks.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
            <p className="text-sm font-black text-amber-900">{`브랜드 피드백 ${latestFeedbacks.length}건`}</p>
            <p className="text-[12.5px] font-bold text-amber-700 mt-0.5">아래 내용을 반영해 수정한 뒤 수정 완료를 눌러 주세요.</p>
            <ul className="mt-2.5 space-y-2">
              {latestFeedbacks.map((f) => (
                <li key={f.id} className="rounded-lg bg-white border border-amber-100 px-3 py-2">
                  <p className="text-[12.5px] font-black text-amber-700">{feedbackLabel(f.anchor)}</p>
                  <p className="text-sm text-slate-800 whitespace-pre-wrap mt-0.5">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 가이드 */}
        <div className="bg-white rounded-2xl border border-slate-100">
          <button type="button" onClick={() => setShowGuide(!showGuide)} className="w-full flex items-center justify-between px-4 py-3">
            <span className="text-sm font-black text-slate-900">제품 · 가이드</span>
            <span className={`text-slate-300 transition-transform ${showGuide ? 'rotate-180' : ''}`}>▾</span>
          </button>
          {showGuide && (
            <div className="px-4 pb-4 space-y-2 text-sm">
              {campaign.productName && <p className="font-bold text-slate-800">{campaign.productName}</p>}
              {campaign.concept && <p className="text-xs text-slate-600 whitespace-pre-wrap">{campaign.concept}</p>}
              {campaign.guideNote && <p className="text-xs text-slate-600 whitespace-pre-wrap">{campaign.guideNote}</p>}
              {(campaign.productUrl || campaign.guideUrl || campaign.guideFiles.length > 0) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {campaign.productUrl && (
                    <a href={campaign.productUrl} target="_blank" rel="noopener noreferrer" className={LINK_CHIP}>제품링크</a>
                  )}
                  {campaign.guideUrl && (
                    <a href={campaign.guideUrl} target="_blank" rel="noopener noreferrer" className={LINK_CHIP}>가이드 링크</a>
                  )}
                  {campaign.guideFiles.map((f) => (
                    <a key={f.url} href={f.url} target="_blank" rel="noopener noreferrer" className={`${LINK_CHIP} max-w-[220px] truncate`}>{`📎 ${f.name || '가이드 파일'}`}</a>
                  ))}
                </div>
              )}
              {!campaign.productName && !campaign.concept && !campaign.guideNote && !campaign.guideUrl && campaign.guideFiles.length === 0 && (
                <p className="text-xs text-slate-400 font-bold">등록된 가이드가 없어요.</p>
              )}
            </div>
          )}
        </div>

        {/* 두 버튼 */}
        {!data.readOnly && (
          <div className="grid grid-cols-2 gap-2">
            {([['input', inputLabel], ['review', reviewLabel]] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { sideTouched.current = true; setDoneMsg(''); setSide(side === key ? '' : key); }}
                className={`py-3 rounded-xl text-sm font-black border transition-colors ${
                  side === key ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* 입력하는 쪽 */}
        {side === 'input' && !data.readOnly && (
          <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-3">
            {locked ? (
              <p className="text-sm font-bold text-emerald-600">이 단계는 완료됐어요.</p>
            ) : blocked ? (
              <p className="text-sm font-bold text-slate-500">앞 단계가 끝나면 입력할 수 있어요.</p>
            ) : stage === 'shipping' ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={LABEL}>받는 분</label>
                    <input value={ship.recipient} onChange={(e) => setShip({ ...ship, recipient: e.target.value.slice(0, 60) })} className={INPUT} />
                  </div>
                  <div>
                    <label className={LABEL}>연락처</label>
                    <input value={ship.phone} inputMode="tel" onChange={(e) => setShip({ ...ship, phone: e.target.value.slice(0, 40) })} className={INPUT} />
                  </div>
                </div>
                <div>
                  <label className={LABEL}>주소</label>
                  <div className="flex gap-2">
                    <input
                      value={ship.postcode}
                      inputMode="numeric"
                      readOnly={!postcodeFailed}
                      onClick={() => { if (!postcodeFailed) void searchAddress(); }}
                      onChange={(e) => setShip({ ...ship, postcode: e.target.value.slice(0, 20) })}
                      placeholder="우편번호"
                      className={`${INPUT} min-w-0 flex-1 ${postcodeFailed ? '' : 'cursor-pointer bg-slate-50'}`}
                    />
                    <button type="button" onClick={() => void searchAddress()} className="shrink-0 px-4 rounded-xl bg-slate-900 text-white text-sm font-black whitespace-nowrap">
                      주소 찾기
                    </button>
                  </div>
                  <input
                    value={ship.address1}
                    readOnly={!postcodeFailed}
                    onClick={() => { if (!postcodeFailed && !ship.address1) void searchAddress(); }}
                    onChange={(e) => setShip({ ...ship, address1: e.target.value.slice(0, 300) })}
                    placeholder={postcodeFailed ? '주소를 직접 입력해 주세요' : '주소 찾기를 눌러 검색해 주세요'}
                    className={`${INPUT} mt-2 ${postcodeFailed ? '' : 'cursor-pointer bg-slate-50'}`}
                  />
                  <input id="link-ship-detail" value={ship.address2} onChange={(e) => setShip({ ...ship, address2: e.target.value.slice(0, 300) })} placeholder="상세 주소 (동 · 호수)" className={`${INPUT} mt-2`} />
                  {postcodeFailed && <p className="text-[12.5px] text-amber-600 font-bold mt-1">주소 검색을 불러오지 못했어요. 직접 입력해 주세요.</p>}
                </div>
                <div>
                  <label className={LABEL}>요청 사항</label>
                  <select
                    value={memoIsPreset ? ship.memo : MEMO_CUSTOM}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === MEMO_CUSTOM) { setMemoCustom(true); setShip({ ...ship, memo: '' }); }
                      else { setMemoCustom(false); setShip({ ...ship, memo: v }); }
                    }}
                    className={`${INPUT} bg-white`}
                  >
                    <option value="">선택 안 함</option>
                    {MEMO_PRESETS.map((m) => <option key={m} value={m}>{m}</option>)}
                    <option value={MEMO_CUSTOM}>직접 입력</option>
                  </select>
                  {!memoIsPreset && (
                    <input
                      value={ship.memo}
                      onChange={(e) => setShip({ ...ship, memo: e.target.value.slice(0, 500) })}
                      placeholder="요청 사항을 입력해 주세요"
                      className={`${INPUT} mt-2`}
                      autoFocus={memoCustom}
                    />
                  )}
                </div>
              </>
            ) : stage === 'plan' ? (
              <>
                {scenes.map((sc, i) => (
                  <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-black text-slate-900">{`장면 ${i + 1}`}</p>
                      {scenes.length > 1 && (
                        <button type="button" onClick={() => setScenes(scenes.filter((_, j) => j !== i))} className="text-[12.5px] font-black text-slate-400 hover:text-red-500">
                          삭제
                        </button>
                      )}
                    </div>
                    <div>
                      <label className={LABEL}>장면 설명 *</label>
                      <textarea value={sc.shot} onChange={(e) => setScene(i, { shot: e.target.value.slice(0, 1000) })} rows={2} className={INPUT} />
                    </div>
                    <div>
                      <label className={LABEL}>자막 (선택)</label>
                      <input value={sc.subtitle} onChange={(e) => setScene(i, { subtitle: e.target.value.slice(0, 500) })} className={INPUT} />
                    </div>
                    <div>
                      <label className={LABEL}>나레이션 (선택)</label>
                      <input value={sc.narration} onChange={(e) => setScene(i, { narration: e.target.value.slice(0, 500) })} className={INPUT} />
                    </div>
                  </div>
                ))}
                {scenes.length < 30 && (
                  <button
                    type="button"
                    onClick={() => setScenes([...scenes, emptyScene()])}
                    className="w-full py-2.5 rounded-xl border border-dashed border-slate-300 text-sm font-black text-slate-500 hover:border-slate-500 hover:text-slate-700"
                  >
                    + 장면 추가
                  </button>
                )}
                <FilePicker file={file} existing={latest?.fileName || ''} progress={progress} accept="image/*,application/pdf,video/*" onPick={pickFile} label="파일 첨부(선택)" />
              </>
            ) : stage === 'video' ? (
              <>
                <FilePicker file={file} existing={latest?.fileName || ''} progress={progress} accept="video/*" onPick={pickFile} label="초안 영상" />
                <div>
                  <label className={LABEL}>본문 캡션</label>
                  <textarea value={caption} onChange={(e) => setCaption(e.target.value.slice(0, 2200))} rows={5} className={INPUT} placeholder="게시물에 쓸 본문 · 해시태그" />
                  <p className="text-[12.5px] text-slate-400 font-bold mt-1 text-right">{`${caption.length} / 2,200`}</p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className={LABEL}>게시물 링크 *</label>
                  <input value={postLink} inputMode="url" onChange={(e) => setPostLink(e.target.value.slice(0, 1000))} placeholder="https://www.instagram.com/reel/..." className={INPUT} />
                </div>
                <div>
                  <label className={LABEL}>파트너십 코드 *</label>
                  <input value={adCode} onChange={(e) => setAdCode(e.target.value.slice(0, 500))} placeholder="게시물 설정 → 파트너십 광고 코드" className={INPUT} />
                  <p className="text-[12.5px] text-slate-400 font-medium mt-1">도달 · 저장 · 공유 성과 집계에 사용돼요. 꼭 입력해 주세요.</p>
                </div>
              </>
            )}
            {!locked && !blocked && (
              <button
                type="button"
                onClick={() => void submitInput()}
                disabled={busy || progress !== null}
                className="w-full py-3 rounded-xl bg-blue-600 text-white text-sm font-black disabled:opacity-50"
              >
                {busy ? '저장 중...' : step.status === 'revision' ? '수정 완료' : stage === 'shipping' ? '배송지 저장' : '제출'}
              </button>
            )}
          </div>
        )}

        {/* 확인하는 쪽 */}
        {side === 'review' && !data.readOnly && (
          <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-3">
            {stage === 'shipping' ? (
              data.shipping?.address1 ? (
                <>
                  <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm">
                    <p className="font-black text-slate-900">{`${data.shipping.recipient} · ${data.shipping.phone}`}</p>
                    <p className="font-bold text-slate-600 mt-0.5 break-words">
                      {`${data.shipping.postcode ? `(${data.shipping.postcode}) ` : ''}${data.shipping.address1} ${data.shipping.address2}`.trim()}
                    </p>
                    {data.shipping.memo && <p className="text-xs text-slate-400 font-bold mt-0.5">{`요청 사항: ${data.shipping.memo}`}</p>}
                  </div>
                  {data.shipping.status === 'shipped' ? (
                    <p className="text-sm font-bold text-emerald-600">
                      {`발송 완료${data.shipping.trackingNumber ? ` · ${data.shipping.courier || '택배'} ${data.shipping.trackingNumber}` : ''}`}
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className={LABEL}>택배사</label>
                          <input value={courier} onChange={(e) => setCourier(e.target.value.slice(0, 60))} className={INPUT} placeholder="CJ대한통운" />
                        </div>
                        <div>
                          <label className={LABEL}>송장번호</label>
                          <input value={tracking} inputMode="numeric" onChange={(e) => setTracking(e.target.value.slice(0, 80))} className={INPUT} />
                        </div>
                      </div>
                      <button type="button" onClick={() => void approve()} disabled={busy} className="w-full py-3 rounded-xl bg-slate-900 text-white text-sm font-black disabled:opacity-50">
                        발송 완료
                      </button>
                    </>
                  )}
                </>
              ) : (
                <p className="text-sm font-bold text-slate-500">아직 배송지가 입력되지 않았어요.</p>
              )
            ) : !latest ? (
              <p className="text-sm font-bold text-slate-500">아직 제출된 내용이 없어요.</p>
            ) : (
              <>
                <VersionCard v={latest} feedbacks={feedbackByVersion.get(latest.id) || []} highlight />
                {/* 업로드는 이미 게시된 글이라 수정 요청 · 확인 버튼 없이 게시물 링크와 파트너십 코드만 보여 준다. */}
                {stage === 'upload' ? null : step.status === 'done' ? (
                  <p className="text-sm font-bold text-emerald-600">
                    {`승인 완료${latest.reviewedBy ? ` · ${latest.reviewedBy}` : ''}${latest.reviewedAt ? ` · ${timeText(latest.reviewedAt)}` : ''}`}
                  </p>
                ) : canReview ? (
                  // 확인하는 쪽은 수정 내용 칸을 처음부터 펼쳐 둔다 — 적으면 수정 요청, 비워 두고 승인도 된다.
                  <div className="space-y-2">
                    <div>
                      <label className={LABEL}>수정 요청 내용</label>
                      <textarea value={comment} onChange={(e) => setComment(e.target.value.slice(0, 4000))} rows={4} className={INPUT} placeholder="수정이 필요한 내용을 입력해 주세요" />
                    </div>
                    <div>
                      <label className={LABEL}>재제출 기한</label>
                      <input type="date" value={resubmitDue} min={seoulToday()} onChange={(e) => setResubmitDue(e.target.value)} className={INPUT} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => void requestRevision()} disabled={busy || !comment.trim()} className="py-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-black disabled:opacity-60 disabled:hover:bg-orange-500">수정 요청 전달</button>
                      <button type="button" onClick={() => void approve()} disabled={busy} className="py-3 rounded-xl bg-emerald-600 text-white text-sm font-black disabled:opacity-50">
                        승인
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm font-bold text-slate-500">
                    {step.status === 'revision' ? '수정 요청을 전달했어요. 재제출되면 이 화면에서 확인할 수 있어요.' : '아직 확인 단계가 아니에요.'}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {/* 지난 버전 */}
        {stage !== 'shipping' && data.versions.length > (side === 'review' ? 1 : 0) && (
          <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-3">
            <p className="text-sm font-black text-slate-900">제출 기록</p>
            {data.versions.slice(side === 'review' ? 1 : 0).map((v) => (
              <VersionCard key={v.id} v={v} feedbacks={feedbackByVersion.get(v.id) || []} />
            ))}
          </div>
        )}

        <p className="text-center text-[12.5px] text-slate-300 font-bold pt-2">Picksfolio</p>
      </div>

      {toast && (
        <div className={`fixed left-1/2 -translate-x-1/2 bottom-6 px-4 py-2.5 rounded-xl text-sm font-black shadow-lg ${toast.error ? 'bg-red-600 text-white' : 'bg-slate-900 text-white'}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
};

const FilePicker: React.FC<{
  file: { url: string; name: string } | null;
  existing: string;
  progress: number | null;
  accept: string;
  label: string;
  onPick: (f: File | undefined) => void;
}> = ({ file, existing, progress, accept, label, onPick }) => (
  <div>
    <label className={LABEL}>{label}</label>
    <label className="flex items-center justify-between gap-2 border border-dashed border-slate-300 rounded-xl px-3.5 py-3 cursor-pointer hover:border-slate-500">
      <span className="text-sm font-bold text-slate-600 truncate">
        {progress !== null
          ? `올리는 중 ${Math.round(progress * 100)}%`
          : file
            ? file.name
            : existing
              ? existing
              : '파일 선택'}
      </span>
      <span className="text-xs font-black text-blue-600 shrink-0">선택</span>
      <input type="file" accept={accept} className="hidden" onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  </div>
);

const anchorOrder = (anchor?: string) => {
  const m = /^scene:(\d+)$/.exec(anchor || '');
  return m ? Number(m[1]) : anchor ? 999 : 0;
};
const feedbackLabel = (anchor?: string) => {
  const m = /^scene:(\d+)$/.exec(anchor || '');
  if (m) return `장면 ${m[1]}`;
  if (anchor === 'caption') return '본문 캡션';
  return '전체';
};

const VersionCard: React.FC<{ v: Version; feedbacks: Feedback[]; highlight?: boolean }> = ({ v, feedbacks, highlight }) => (
  <div className={`rounded-xl border px-3 py-2.5 ${highlight ? 'border-blue-100 bg-blue-50/30' : 'border-slate-100'}`}>
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-black text-slate-900">{`v${v.version} · ${v.by}`}</span>
      <span className="text-[12.5px] font-bold text-slate-400">{timeText(v.at)}</span>
    </div>
    {v.body && <p className="text-sm text-slate-700 whitespace-pre-wrap mt-1.5">{v.body}</p>}
    {v.fileUrl && (
      /\.(mp4|mov|webm|m4v)(\?|$)/i.test(v.fileUrl) ? (
        <video src={v.fileUrl} controls playsInline className="block mx-auto w-auto max-w-full rounded-lg mt-2 max-h-[420px]" />
      ) : (
        <a href={v.fileUrl} target="_blank" rel="noopener noreferrer" className="block text-xs font-black text-blue-600 mt-1.5 truncate">{`📎 ${v.fileName || '첨부 파일'}`}</a>
      )
    )}
    {v.caption && <p className="text-xs text-slate-600 whitespace-pre-wrap mt-1.5 bg-slate-50 rounded-lg px-2.5 py-2">{v.caption}</p>}
    {(v.link || v.adCode) && (
      <div className="mt-2 space-y-2">
        {v.link && (
          <div>
            <p className="text-[12.5px] font-black text-slate-400 mb-1">게시물 링크</p>
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-xs font-bold text-slate-700">{v.link}</span>
              <a href={v.link} target="_blank" rel="noopener noreferrer" className="flex-shrink-0 text-[12.5px] font-black text-blue-600">열기</a>
            </div>
          </div>
        )}
        {v.adCode && (
          <div>
            <p className="text-[12.5px] font-black text-slate-400 mb-1">파트너십 코드</p>
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700">{v.adCode}</span>
              <button
                type="button"
                onClick={() => { void navigator.clipboard?.writeText(v.adCode).catch(() => undefined); }}
                className="flex-shrink-0 text-[12.5px] font-black text-blue-600"
              >
                복사
              </button>
            </div>
          </div>
        )}
      </div>
    )}
    {feedbacks.length > 0 && (
      <ul className="mt-2 space-y-1.5">
        {feedbacks.map((f) => (
          <li key={f.id} className="text-xs bg-red-50/60 rounded-lg px-2.5 py-2">
            <span className="font-black text-red-600">{`수정 요청 · ${f.by}`}</span>
            <p className="text-slate-700 whitespace-pre-wrap mt-0.5">{f.body}</p>
          </li>
        ))}
      </ul>
    )}
  </div>
);

type Scene = { shot: string; subtitle: string; narration: string };
const emptyScene = (): Scene => ({ shot: '', subtitle: '', narration: '' });
const LINK_CHIP = 'inline-flex items-center px-3 py-1.5 rounded-lg bg-blue-50 text-xs font-black text-blue-600 hover:bg-blue-100';

/**
 * 기획안은 장면 목록으로 받되, 저장은 읽기 쉬운 글 한 덩어리로 한다 — 브랜드 쪽 진행 화면과
 * 이전 기록이 글로 보여 주므로 따로 바꿀 것이 없다. 다시 열면 그 글을 장면으로 되돌린다.
 */
const SCENE_FIELDS: [keyof Scene, string][] = [['shot', '장면 설명'], ['subtitle', '자막'], ['narration', '나레이션']];
function formatScenes(scenes: Scene[]): string {
  return scenes
    .map((sc, i) => [`장면 ${i + 1}`, ...SCENE_FIELDS.filter(([k]) => sc[k].trim()).map(([k, label]) => `${label}: ${sc[k].trim()}`)].join('\n'))
    .join('\n\n');
}
function parseScenes(body: string): Scene[] {
  const text = body.trim();
  if (!text) return [emptyScene()];
  if (!/^장면 \d+\s*$/m.test(text)) return [{ ...emptyScene(), shot: text.slice(0, 1000) }];
  const out: Scene[] = [];
  let cur: Scene | null = null;
  let field: keyof Scene = 'shot';
  for (const line of text.split('\n')) {
    if (/^장면 \d+\s*$/.test(line.trim())) { cur = emptyScene(); out.push(cur); field = 'shot'; continue; }
    if (!cur) { cur = emptyScene(); out.push(cur); }
    // 예전에 '촬영 장면:' 으로 저장된 기획안도 읽는다.
    const hit = [...SCENE_FIELDS, ['shot', '촬영 장면'] as [keyof Scene, string]].find(([, label]) => line.startsWith(`${label}:`));
    if (hit) { field = hit[0]; cur[field] = line.slice(hit[1].length + 1).trim(); }
    else if (line.trim()) cur[field] = cur[field] ? `${cur[field]}\n${line}` : line;
  }
  return out.length ? out : [emptyScene()];
}

const MEMO_PRESETS = [
  '문 앞에 놓아 주세요',
  '경비실에 맡겨 주세요',
  '택배함에 넣어 주세요',
  '배송 전에 연락 부탁드려요',
  '부재 시 문 앞에 놓아 주세요',
];
const MEMO_CUSTOM = '__custom__';

export default CollabStageLinkPage;
