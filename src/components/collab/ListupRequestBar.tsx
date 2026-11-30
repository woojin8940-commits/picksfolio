import React, { useEffect, useState } from 'react';
import { apiService } from '../../services/apiService';

/**
 * 인플루언서 리스트업 요청 — 캠페인 상세의 탭(인플루언서 · 진행사항) 아래 한 줄.
 *
 * 브랜드가 직접 인플루언서를 추가해 운영하더라도, 원하면 픽스폴리오에 리스트업을 맡길 수 있다.
 * 버튼을 누르면 작은 창에서 원하는 조건을 고르고 요청한다. 요청은 운영자 콘솔에 쌓인다.
 */

/** 팔로워 등급. 서버(api-listup-requests)와 짝이다. */
const TIERS: { key: 'nano' | 'micro' | 'macro' | 'mega'; label: string; range: string }[] = [
  { key: 'nano', label: '나노', range: '팔로워 1천~1만' },
  { key: 'micro', label: '마이크로', range: '팔로워 1만~10만' },
  { key: 'macro', label: '매크로', range: '팔로워 10만~100만' },
  { key: 'mega', label: '메가', range: '팔로워 100만 이상' },
];
type TierKey = (typeof TIERS)[number]['key'];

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

const ListupRequestBar: React.FC<{
  campaignId: string;
  onNotify: (m: string, t?: 'success' | 'error') => void;
}> = ({ campaignId, onNotify }) => {
  const [requests, setRequests] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [tiers, setTiers] = useState<Record<TierKey, number>>({ nano: 0, micro: 0, macro: 0, mega: 0 });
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

  const latest = requests[0];
  const total = TIERS.reduce((n, t) => n + tiers[t.key], 0);
  const setTier = (k: TierKey, v: number) => setTiers((p) => ({ ...p, [k]: Math.max(0, Math.min(100, Math.floor(v) || 0)) }));

  const submit = async () => {
    setError('');
    if (total < 1) return setError('등급별 인원을 한 명 이상 정해 주세요.');
    setSaving(true);
    const res = await apiService.createListupRequest(campaignId, { tiers, budget: budget.trim(), dueDate }, note.trim());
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
              <div>
                <p className="text-[13px] font-black text-slate-800 mb-1.5">
                  등급별 인원 *
                  <span className="ml-1.5 text-[12px] font-bold text-slate-400">{`총 ${total}명`}</span>
                </p>
                <div className="space-y-2">
                  {TIERS.map((t) => (
                    <div key={t.key} className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${tiers[t.key] > 0 ? 'border-indigo-300 bg-indigo-50/50' : 'border-slate-200'}`}>
                      <p className="min-w-0 text-[13px] font-black text-slate-900">
                        {t.label}
                        <span className="ml-2 text-[12px] font-bold text-slate-400">{t.range}</span>
                      </p>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => setTier(t.key, tiers[t.key] - 1)} className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-700 font-black" aria-label={`${t.label} 줄이기`}>−</button>
                        <input
                          value={tiers[t.key] ? String(tiers[t.key]) : ''}
                          onChange={(e) => setTier(t.key, Number(e.target.value.replace(/\D/g, '')))}
                          inputMode="numeric"
                          placeholder="0"
                          className="w-12 h-8 rounded-lg border border-slate-200 bg-white text-slate-900 text-center text-[14px] font-black"
                        />
                        <button type="button" onClick={() => setTier(t.key, tiers[t.key] + 1)} className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-700 font-black" aria-label={`${t.label} 늘리기`}>+</button>
                        <span className="text-[12px] font-bold text-slate-400">명</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-[13px] font-black text-slate-800 mb-1.5">총 예산</p>
                  <input
                    value={budget}
                    onChange={(e) => setBudget(e.target.value.slice(0, 60))}
                    placeholder="예: 500만 원"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-[13px] font-bold"
                  />
                </div>
                <div>
                  <p className="text-[13px] font-black text-slate-800 mb-1.5">리스트업 희망일</p>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-[13px] font-bold"
                  />
                </div>
              </div>
              <div>
                <p className="text-[13px] font-black text-slate-800 mb-1.5">추가 요청사항</p>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 2000))}
                  rows={3}
                  placeholder="예: 20대 여성 팔로워가 많은 계정, 참고 계정 @example"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-[13px] font-medium resize-none"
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
