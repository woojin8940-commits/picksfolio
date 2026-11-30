import React, { useEffect, useState } from 'react';
import { apiService } from '../../services/apiService';

/**
 * 인플루언서 리스트업 요청 — 캠페인 상세의 탭(인플루언서 · 진행사항) 아래 한 줄.
 *
 * 브랜드가 직접 인플루언서를 추가해 운영하더라도, 원하면 픽스폴리오에 리스트업을 맡길 수 있다.
 * 버튼을 누르면 작은 창에서 원하는 조건을 고르고 요청한다. 요청은 운영자 콘솔에 쌓인다.
 */

const CATEGORIES = ['뷰티', '패션', '푸드', '육아', '리빙', '여행', '운동 · 헬스', '반려동물', '테크 · IT', '기타'];
const FOLLOWERS = ['1천~1만', '1만~5만', '5만~10만', '10만~50만', '50만 이상'];
const GENDER = ['무관', '여성', '남성'];
const AGES = ['10대', '20대', '30대', '40대 이상'];
const FORMAT = ['상관없음', '릴스', '피드'];
const COUNTS = [5, 10, 20, 30];

const STATUS: Record<string, { label: string; cls: string }> = {
  new: { label: '요청 접수', cls: 'bg-blue-50 text-blue-700' },
  working: { label: '리스트업 중', cls: 'bg-amber-50 text-amber-700' },
  done: { label: '전달 완료', cls: 'bg-emerald-50 text-emerald-700' },
  cancelled: { label: '취소', cls: 'bg-slate-100 text-slate-500' },
};

const dateText = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-3 py-1.5 rounded-lg text-[13px] font-black border transition-colors ${
      on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
    }`}
  >
    {children}
  </button>
);

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div>
    <p className="text-[13px] font-black text-slate-800 mb-1.5">
      {label}
      {hint && <span className="ml-1.5 text-[12px] font-bold text-slate-400">{hint}</span>}
    </p>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>
);

const ListupRequestBar: React.FC<{
  campaignId: string;
  onNotify: (m: string, t?: 'success' | 'error') => void;
}> = ({ campaignId, onNotify }) => {
  const [requests, setRequests] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [count, setCount] = useState(10);
  const [countCustom, setCountCustom] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [followers, setFollowers] = useState<string[]>([]);
  const [gender, setGender] = useState('무관');
  const [ages, setAges] = useState<string[]>([]);
  const [format, setFormat] = useState('상관없음');
  const [budget, setBudget] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    let alive = true;
    void apiService.getListupRequests(campaignId).then((res) => {
      if (alive) setRequests(res.requests || []);
    });
    return () => { alive = false; };
  }, [campaignId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const toggle = (list: string[], set: (v: string[]) => void, v: string) =>
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const latest = requests[0];
  const finalCount = countCustom ? Math.floor(Number(countCustom)) : count;

  const submit = async () => {
    setError('');
    if (!finalCount || finalCount < 1) return setError('원하는 인원을 골라 주세요.');
    if (!categories.length) return setError('카테고리를 하나 이상 골라 주세요.');
    if (!followers.length) return setError('팔로워 규모를 하나 이상 골라 주세요.');
    setSaving(true);
    const res = await apiService.createListupRequest(
      campaignId,
      { count: finalCount, categories, followers, gender, ages, format, budget: budget.trim(), dueDate },
      note.trim(),
    );
    setSaving(false);
    if (res.error || !res.request) return setError(res.error || '요청하지 못했어요.');
    setRequests((r) => [res.request, ...r]);
    setOpen(false);
    onNotify('리스트업 요청을 보냈어요. 담당자가 확인 후 연락드릴게요.');
  };

  return (
    <>
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-bold text-indigo-700 break-keep">
            픽스폴리오가 캠페인 조건에 맞는 인플루언서를 찾아 리스트업해 드려요.
          </p>
          {latest && (
            <p className="mt-0.5 text-[12px] font-bold text-slate-500 flex items-center gap-1.5 flex-wrap">
              <span className={`px-1.5 py-0.5 rounded-md text-[11.5px] font-black ${(STATUS[latest.status] || STATUS.new).cls}`}>
                {(STATUS[latest.status] || STATUS.new).label}
              </span>
              {`${dateText(latest.createdAt)} 요청 · ${latest.criteria?.count || 0}명`}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => { setError(''); setOpen(true); }}
          className="shrink-0 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-black"
        >
          {latest ? '추가 리스트업 요청' : '인플루언서 리스트업 요청'}
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/40 p-0 sm:p-4" onClick={() => setOpen(false)}>
          <div
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-white px-5 pt-5 pb-3 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black text-slate-900">인플루언서 리스트업 요청</p>
                <p className="text-[12.5px] font-bold text-slate-500 mt-0.5">원하는 조건을 골라 주시면 픽스폴리오가 맞는 인플루언서를 찾아 드려요.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="p-1 text-slate-400 hover:text-slate-700" aria-label="닫기">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>

            <div className="px-5 py-4 space-y-4">
              <Field label="원하는 인원 *">
                {COUNTS.map((n) => (
                  <Chip key={n} on={!countCustom && count === n} onClick={() => { setCount(n); setCountCustom(''); }}>{`${n}명`}</Chip>
                ))}
                <input
                  value={countCustom}
                  onChange={(e) => setCountCustom(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  inputMode="numeric"
                  placeholder="직접 입력"
                  className="w-24 px-3 py-1.5 rounded-lg border border-slate-200 text-[13px] font-bold"
                />
              </Field>
              <Field label="카테고리 *" hint="여러 개 선택">
                {CATEGORIES.map((v) => <Chip key={v} on={categories.includes(v)} onClick={() => toggle(categories, setCategories, v)}>{v}</Chip>)}
              </Field>
              <Field label="팔로워 규모 *" hint="여러 개 선택">
                {FOLLOWERS.map((v) => <Chip key={v} on={followers.includes(v)} onClick={() => toggle(followers, setFollowers, v)}>{v}</Chip>)}
              </Field>
              <Field label="성별">
                {GENDER.map((v) => <Chip key={v} on={gender === v} onClick={() => setGender(v)}>{v}</Chip>)}
              </Field>
              <Field label="연령대" hint="여러 개 선택 · 선택하지 않으면 무관">
                {AGES.map((v) => <Chip key={v} on={ages.includes(v)} onClick={() => toggle(ages, setAges, v)}>{v}</Chip>)}
              </Field>
              <Field label="콘텐츠 형식">
                {FORMAT.map((v) => <Chip key={v} on={format === v} onClick={() => setFormat(v)}>{v}</Chip>)}
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-[13px] font-black text-slate-800 mb-1.5">1인 희망 단가</p>
                  <input
                    value={budget}
                    onChange={(e) => setBudget(e.target.value.slice(0, 60))}
                    placeholder="예: 30만~50만 원"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[13px] font-bold"
                  />
                </div>
                <div>
                  <p className="text-[13px] font-black text-slate-800 mb-1.5">리스트업 희망일</p>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[13px] font-bold"
                  />
                </div>
              </div>
              <div>
                <p className="text-[13px] font-black text-slate-800 mb-1.5">추가 요청사항</p>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 2000))}
                  rows={3}
                  placeholder="예: 20대 직장인 팔로워가 많은 계정, 참고 계정 @example"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[13px] font-medium resize-none"
                />
              </div>
              {error && <p className="text-[13px] font-bold text-red-600">{error}</p>}
            </div>

            <div className="sticky bottom-0 bg-white px-5 py-4 border-t border-slate-100 flex gap-2">
              <button type="button" onClick={() => setOpen(false)} className="px-5 py-3 rounded-xl border border-slate-200 text-sm font-black text-slate-600">
                취소
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void submit()}
                className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-black disabled:opacity-50"
              >
                {saving ? '요청하는 중...' : '리스트업 요청하기'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ListupRequestBar;
