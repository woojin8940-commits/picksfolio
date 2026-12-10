import React, { useEffect, useState } from 'react';
import { apiService } from '../../services/apiService';

/**
 * 인플루언서 리스트업 요청 — 캠페인 상세의 탭(인플루언서 · 진행사항) 아래 한 줄.
 *
 * 브랜드가 직접 인플루언서를 추가해 운영하더라도, 원하면 픽스폴리오에 리스트업을 맡길 수 있다.
 * 버튼을 누르면 작은 창에서 원하는 조건을 고르고 요청한다. 요청은 운영자 콘솔에 쌓인다.
 */

/** 팔로워 등급. 서버(api-listup-requests)와 짝이다. */
const TIERS: { key: 'nano' | 'micro' | 'macro' | 'mega'; label: string; en: string; range: string }[] = [
  { key: 'nano', label: '나노', en: 'NANO', range: '팔로워 1천~1만' },
  { key: 'micro', label: '마이크로', en: 'MICRO', range: '팔로워 1만~10만' },
  { key: 'macro', label: '매크로', en: 'MACRO', range: '팔로워 10만~50만' },
  { key: 'mega', label: '메가', en: 'MEGA', range: '팔로워 50만 이상' },
];

/** 만 원 단위 숫자를 읽기 쉬운 금액으로. 12000 → "1억 2,000만 원" */
const wonText = (man: number) => {
  if (!man) return '';
  const eok = Math.floor(man / 10000);
  const rest = man % 10000;
  return `${eok ? `${eok.toLocaleString()}억 ` : ''}${rest ? `${rest.toLocaleString()}만 ` : ''}원`.replace(/\s+원$/, ' 원');
};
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
  const [budgetMan, setBudgetMan] = useState('');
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
  const budgetNum = Number(budgetMan) || 0;
  const perHead = budgetNum && total ? Math.floor(budgetNum / total) : 0;
  const setTier = (k: TierKey, v: number) => {
    setTiers((p) => ({ ...p, [k]: Math.max(0, Math.min(100, Math.floor(v) || 0)) }));
    // 인원을 고치면 "한 명 이상 정해 주세요" 같은 지난 안내는 지운다.
    setError('');
  };

  const submit = async () => {
    setError('');
    if (total < 1) return setError('등급별 인원을 한 명 이상 정해 주세요.');
    setSaving(true);
    const res = await apiService.createListupRequest(campaignId, { tiers, budget: wonText(budgetNum), dueDate }, note.trim());
    setSaving(false);
    if (res.error || !res.request) return setError(res.error || '요청하지 못했어요.');
    setRequests((r) => [res.request, ...r]);
    setOpen(false);
    onNotify('리스트업 요청을 보냈어요. 픽스폴리오 담당자가 확인 후 연락드릴게요.');
  };

  const st = latest ? STATUS[latest.status] || STATUS.new : null;

  return (
    <>
      {/* 탭 아래 한 줄 — 담당자에게 리스트업을 맡기는 입구 */}
      <div className="mb-4 relative overflow-hidden rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 via-white to-violet-50 px-4 py-3.5 sm:px-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <span className="w-10 h-10 shrink-0 rounded-xl bg-white shadow-sm ring-1 ring-indigo-100 flex items-center justify-center text-lg">🔎</span>
            <div className="min-w-0">
              <p className="text-[14px] font-black text-slate-900">인플루언서 리스트업 요청</p>
              <p className="text-[12.5px] font-bold text-slate-500 break-keep">픽스폴리오 담당자가 캠페인 조건에 맞는 인플루언서를 찾아 리스트업해 드려요.</p>
              {latest && st && (
                <p className="mt-1 text-[12px] font-bold text-slate-500 flex items-center gap-1.5 flex-wrap">
                  <span className={`px-1.5 py-0.5 rounded-md text-[11.5px] font-black ${st.cls}`}>{st.label}</span>
                  {`${dateText(latest.createdAt)} 요청 · ${latest.criteria?.count || 0}명`}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setError(''); setOpen(true); }}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-black shadow-sm"
          >
            {latest ? '추가 요청하기' : '리스트업 요청하기'}
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4" onClick={() => setOpen(false)}>
          <div
            className="w-full sm:max-w-[520px] max-h-[92vh] flex flex-col bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 머리 */}
            <div className="relative bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 px-6 pt-6 pb-5 text-white">
              <button type="button" onClick={() => setOpen(false)} className="whitespace-nowrap absolute top-4 right-4 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center" aria-label="닫기">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
              <p className="text-[11px] font-black tracking-[0.2em] text-white/60">PICKSFOLIO LISTUP</p>
              <p className="mt-1 text-[19px] font-black">✨ 인플루언서 리스트업 요청</p>
              <p className="mt-1 text-[12.5px] font-bold text-white/80 break-keep">
                예산과 등급별 인원을 알려 주시면 픽스폴리오 담당자가 캠페인에 맞는 인플루언서를 찾아 드려요.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* 1. 예산 */}
              <section>
                <div className="flex items-baseline justify-between">
                  <p className="text-[14px] font-black text-slate-900">💰 총 예산</p>
                  {budgetNum > 0 && <p className="text-[12px] font-black text-indigo-600">{wonText(budgetNum)}</p>}
                </div>
                <div className="mt-2 flex items-center rounded-2xl border-2 border-slate-200 focus-within:border-indigo-500 bg-white px-4 transition-colors">
                  <input
                    value={budgetMan ? Number(budgetMan).toLocaleString() : ''}
                    onChange={(e) => setBudgetMan(e.target.value.replace(/\D/g, '').slice(0, 7))}
                    inputMode="numeric"
                    placeholder="예: 500"
                    className="flex-1 min-w-0 py-3 bg-transparent text-[20px] font-black text-slate-900 placeholder:text-slate-300 outline-none"
                  />
                  <span className="text-[14px] font-black text-slate-400">만 원</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[300, 500, 1000, 2000, 5000].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setBudgetMan(String(v))}
                      className={`px-3 py-1 rounded-full text-[12px] font-black border transition-colors ${budgetNum === v ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'}`}
                    >
                      {wonText(v).replace(' 원', '')}
                    </button>
                  ))}
                </div>
              </section>

              {/* 2. 등급별 인원 */}
              <section>
                <div className="flex items-baseline justify-between">
                  <p className="text-[14px] font-black text-slate-900">👥 등급별 인원 <span className="text-indigo-600">*</span></p>
                  <p className="text-[12px] font-black text-slate-400">{`총 ${total}명`}</p>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {TIERS.map((t) => {
                    const n = tiers[t.key];
                    return (
                      <div
                        key={t.key}
                        className={`rounded-2xl border-2 p-3 transition-colors ${n > 0 ? 'border-indigo-500 bg-indigo-50/60' : 'border-slate-100 bg-slate-50/60'}`}
                      >
                        <p className={`text-[10.5px] font-black tracking-[0.15em] ${n > 0 ? 'text-indigo-500' : 'text-slate-400'}`}>{t.en}</p>
                        <p className="text-[15px] font-black text-slate-900 leading-tight">{t.label}</p>
                        <p className="text-[11.5px] font-bold text-slate-400">{t.range}</p>
                        <div className="mt-2.5 flex items-center justify-between rounded-full bg-white ring-1 ring-slate-200 p-1">
                          <button type="button" onClick={() => setTier(t.key, n - 1)} disabled={n <= 0} className="whitespace-nowrap w-7 h-7 rounded-full text-slate-600 hover:bg-slate-100 font-black disabled:opacity-30" aria-label={`${t.label} 줄이기`}>−</button>
                          <input
                            value={n ? String(n) : ''}
                            onChange={(e) => setTier(t.key, Number(e.target.value.replace(/\D/g, '')))}
                            inputMode="numeric"
                            placeholder="0"
                            className="w-10 bg-transparent text-center text-[15px] font-black text-slate-900 placeholder:text-slate-300 outline-none"
                          />
                          <button type="button" onClick={() => setTier(t.key, n + 1)} className="whitespace-nowrap w-7 h-7 rounded-full bg-slate-900 text-white hover:bg-slate-700 font-black" aria-label={`${t.label} 늘리기`}>+</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 3. 희망일 · 요청사항 */}
              <section className="space-y-3">
                <div>
                  <p className="text-[13px] font-black text-slate-900">리스트업 희망일</p>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-[13px] font-bold outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <p className="text-[13px] font-black text-slate-900">추가 요청사항</p>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value.slice(0, 2000))}
                    rows={3}
                    placeholder="예: 20대 여성 팔로워가 많은 계정, 참고 계정 @example"
                    className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-[13px] font-medium resize-none outline-none focus:border-indigo-500"
                  />
                </div>
              </section>
            </div>

            {/* 요약 · 버튼 */}
            <div className="border-t border-slate-100 bg-slate-50/80 px-6 py-4">
              <div className="flex items-center justify-between text-[12.5px] font-bold text-slate-500">
                <span>{`총 ${total}명${budgetNum ? ` · ${wonText(budgetNum)}` : ''}`}</span>
                {perHead > 0 && <span className="font-black text-slate-700">{`1인 평균 약 ${wonText(perHead)}`}</span>}
              </div>
              {error && <p className="mt-2 text-[13px] font-bold text-red-600">{error}</p>}
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => setOpen(false)} className="px-5 py-3.5 rounded-2xl border border-slate-200 bg-white text-sm font-black text-slate-600 hover:bg-slate-50">
                  취소
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submit()}
                  className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-sm font-black shadow-lg shadow-indigo-600/20 disabled:opacity-50"
                >
                  {saving ? '요청하는 중...' : '리스트업 요청하기'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ListupRequestBar;
