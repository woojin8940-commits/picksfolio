import React, { useCallback, useEffect, useState } from 'react';
import { apiService } from '../../services/apiService';
import ListupWorkspace from '../collab/ListupWorkspace';

/**
 * 인플루언서 리스트업 요청 — 브랜드가 캠페인 상세에서 보낸 요청(운영자 콘솔).
 *
 * 요청은 카드로 보인다(캠페인 사진 · 브랜드 · 등급별 인원 · 예산 · 희망일 · 요청사항). "리스트업하기"를 누르면
 * 같은 자리에서 그 캠페인의 리스트업 작업대(ListupWorkspace)가 바로 열려, 가입한 인플루언서를 검색해
 * 명단에 올린다. 올린 후보는 브랜드 캠페인 화면의 "픽스폴리오 리스트업" 칸에 나타난다.
 */

type Status = 'new' | 'working' | 'done' | 'cancelled';
type Filter = 'open' | 'done' | 'cancelled' | 'all';

const STATUS_LABEL: Record<Status, string> = { new: '새 요청', working: '리스트업 중', done: '전달 완료', cancelled: '취소' };
const STATUS_STYLE: Record<Status, string> = {
  new: 'bg-blue-600 text-white',
  working: 'bg-amber-500 text-white',
  done: 'bg-emerald-600 text-white',
  cancelled: 'bg-slate-400 text-white',
};

const TIERS: [string, string][] = [['nano', '나노'], ['micro', '마이크로'], ['macro', '매크로'], ['mega', '메가']];

const statusOf = (r: any): Status => (STATUS_LABEL[r.status as Status] ? r.status : 'new');
const dateText = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`;
};
const dueText = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? `${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일까지` : '');

const AdminListupRequests: React.FC<{ token: string }> = ({ token }) => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [openId, setOpenId] = useState<number | null>(null);
  const [memo, setMemo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await apiService.getListupRequests(undefined, token);
    setLoading(false);
    if (res.error) return setError(res.error);
    setError('');
    setItems(res.requests || []);
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  const save = async (id: number, patch: { status?: Status; memo?: string }) => {
    setBusy(true);
    const res = await apiService.updateListupRequest(id, patch, token);
    setBusy(false);
    if (res.error || !res.request) return setError(res.error || '저장하지 못했습니다.');
    setError('');
    // 수정 응답에는 캠페인 사진 · 명단 수가 없다 — 목록에서 읽은 값을 그대로 둔다.
    setItems((prev) => prev.map((r) => (r.id === id ? { ...r, status: res.request.status, memo: res.request.memo, updatedAt: res.request.updatedAt } : r)));
    if (patch.memo !== undefined) setMemo(null);
  };

  const open = items.find((r) => r.id === openId) || null;

  // ---------------------------------------------------------------- 열린 요청: 바로 리스트업
  if (open) {
    const st = statusOf(open);
    const c = open.criteria || {};
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => { setOpenId(null); setMemo(null); void load(); }}
          className="flex items-center gap-1.5 text-sm font-black text-slate-500 hover:text-slate-900"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          리스트업 요청 목록
        </button>

        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="flex flex-col md:flex-row">
            {open.campaignThumbnail ? (
              <img src={open.campaignThumbnail} alt="" className="w-full md:w-48 h-40 md:h-auto object-cover bg-slate-100" />
            ) : (
              <div className="w-full md:w-48 h-24 md:h-auto bg-gradient-to-br from-indigo-100 to-violet-100" />
            )}
            <div className="flex-1 p-5 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2 py-0.5 rounded-md text-[12px] font-black ${STATUS_STYLE[st]}`}>{STATUS_LABEL[st]}</span>
                <span className="text-[12.5px] font-bold text-slate-400">{`${dateText(open.createdAt)} 요청 · ${open.brandName || open.businessUsername}`}</span>
              </div>
              <p className="text-lg font-black text-slate-900">{open.campaignTitle || open.campaignId}</p>
              <div className="flex flex-wrap gap-1.5">
                {TIERS.filter(([k]) => Number(c?.tiers?.[k]) > 0).map(([k, l]) => (
                  <span key={k} className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[12.5px] font-black">{`${l} ${c.tiers[k]}명`}</span>
                ))}
                <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[12.5px] font-black">{`총 ${c.count || 0}명`}</span>
                {c.budget && <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[12.5px] font-black">{`예산 ${c.budget}`}</span>}
                {dueText(c.dueDate) && <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 text-[12.5px] font-black">{dueText(c.dueDate)}</span>}
              </div>
              {open.note && <p className="text-[13px] font-medium text-slate-600 whitespace-pre-wrap bg-slate-50 rounded-xl px-3 py-2">{open.note}</p>}
              <div className="flex flex-col md:flex-row gap-2 md:items-start">
                <textarea
                  value={memo ?? open.memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="진행 메모 (예: 12/3 후보 10명 전달, 단가 회신 대기)"
                  rows={2}
                  className="flex-1 text-[12.5px] font-medium text-slate-700 border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:border-blue-400 resize-y"
                />
                <div className="flex gap-1.5 flex-wrap">
                  {memo !== null && memo !== open.memo && (
                    <button type="button" disabled={busy} onClick={() => void save(open.id, { memo })} className="px-3 py-2 rounded-lg bg-slate-900 text-white text-[12px] font-black disabled:opacity-40">메모 저장</button>
                  )}
                  {(['working', 'done', 'cancelled'] as Status[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy || st === s}
                      onClick={() => void save(open.id, { status: s })}
                      className={`px-3 py-2 rounded-lg text-[12px] font-black disabled:cursor-default ${st === s ? STATUS_STYLE[s] : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                    >
                      {s === 'done' ? '전달 완료로 표시' : STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 px-4 py-3">
          <p className="text-[13px] font-black text-indigo-800">아래에서 가입한 인플루언서를 검색해 명단에 올리고 광고비를 정해 주세요.</p>
          <p className="text-[12.5px] font-bold text-indigo-600/80 mt-0.5">올린 후보는 브랜드 캠페인 화면의 "픽스폴리오 리스트업" 칸에 바로 보이고, 브랜드가 선정하면 진행사항으로 넘어가요.</p>
        </div>

        <ListupWorkspace key={open.campaignId} campaignId={open.campaignId} token={token} onNotify={notify} />

        {toast && (
          <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-5 py-3 rounded-2xl shadow-xl text-xs font-black ${toast.type === 'error' ? 'bg-red-500 text-white' : 'bg-slate-900 text-white'}`}>
            {toast.message}
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- 카드 목록
  const counts: Record<Filter, number> = {
    open: items.filter((r) => ['new', 'working'].includes(statusOf(r))).length,
    done: items.filter((r) => statusOf(r) === 'done').length,
    cancelled: items.filter((r) => statusOf(r) === 'cancelled').length,
    all: items.length,
  };
  const FILTER_LABEL: Record<Filter, string> = { open: '처리할 요청', done: '전달 완료', cancelled: '취소', all: '전체' };
  const visible = items.filter((r) => {
    const st = statusOf(r);
    if (filter === 'open') return st === 'new' || st === 'working';
    if (filter === 'all') return true;
    return st === filter;
  });
  const newCount = items.filter((r) => statusOf(r) === 'new').length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-base font-black text-slate-900">리스트업 요청</h3>
          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[12px] font-black text-blue-600">{`새 요청 ${newCount}건`}</span>
          <div className="flex items-center gap-1.5 ml-1 flex-wrap">
            {(['open', 'done', 'cancelled', 'all'] as Filter[]).map((key) => (
              <button
                key={key}
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-[12.5px] font-black ${filter === key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
              >
                {`${FILTER_LABEL[key]} ${counts[key]}`}
              </button>
            ))}
          </div>
        </div>
        <button onClick={() => void load()} disabled={loading} className="px-3 py-1.5 rounded-lg text-[12.5px] font-black text-white bg-slate-900 hover:bg-slate-700 disabled:opacity-40">
          새로고침
        </button>
        {error && <p className="w-full text-[12.5px] font-bold text-red-500 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      </div>

      {loading ? (
        <p className="text-[12.5px] text-slate-400 font-bold text-center py-10">요청 목록을 불러오는 중...</p>
      ) : visible.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-100 py-14 text-center">
          <p className="text-sm text-slate-500 font-black">{items.length === 0 ? '아직 들어온 리스트업 요청이 없습니다.' : '조건에 맞는 요청이 없습니다.'}</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {visible.map((r) => {
            const st = statusOf(r);
            const c = r.criteria || {};
            return (
              <div key={r.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden flex flex-col hover:shadow-md transition-shadow">
                <div className="relative h-36 bg-slate-100">
                  {r.campaignThumbnail ? (
                    <img src={r.campaignThumbnail} alt="" loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-indigo-100 to-violet-100" />
                  )}
                  <span className={`absolute top-3 left-3 px-2 py-0.5 rounded-md text-[12px] font-black shadow-sm ${STATUS_STYLE[st]}`}>{STATUS_LABEL[st]}</span>
                  {r.listedCount > 0 && (
                    <span className="absolute top-3 right-3 px-2 py-0.5 rounded-md bg-white/90 text-slate-700 text-[12px] font-black shadow-sm">{r.selectedCount > 0 ? `명단 ${r.listedCount}명 · 선정 ${r.selectedCount}명` : `명단 ${r.listedCount}명`}</span>
                  )}
                </div>
                <div className="p-4 flex-1 flex flex-col">
                  <p className="text-[12.5px] font-bold text-slate-400">{`${r.brandName || r.businessUsername} · ${dateText(r.createdAt)} 요청`}</p>
                  <p className="text-[15px] font-black text-slate-900 mt-0.5 line-clamp-2">{r.campaignTitle || r.campaignId}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {TIERS.filter(([k]) => Number(c?.tiers?.[k]) > 0).map(([k, l]) => (
                      <span key={k} className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[12px] font-black">{`${l} ${c.tiers[k]}`}</span>
                    ))}
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-1.5">
                    {[
                      ['인원', `${c.count || 0}명`],
                      ['예산', c.budget || '—'],
                      ['희망일', dueText(c.dueDate).replace('까지', '') || '—'],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-lg bg-slate-50 px-2 py-1.5">
                        <p className="text-[11px] font-bold text-slate-400">{k}</p>
                        <p className="text-[13px] font-black text-slate-900 truncate">{v}</p>
                      </div>
                    ))}
                  </div>
                  {r.note && <p className="mt-2.5 text-[12.5px] font-medium text-slate-500 line-clamp-2">{r.note}</p>}
                  <button
                    type="button"
                    onClick={() => {
                      setOpenId(r.id);
                      setMemo(null);
                      if (st === 'new') void save(r.id, { status: 'working' });
                    }}
                    className="mt-auto pt-3"
                  >
                    <span className="block w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-black">
                      {st === 'done' ? '명단 다시 보기 →' : '리스트업하기 →'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminListupRequests;
