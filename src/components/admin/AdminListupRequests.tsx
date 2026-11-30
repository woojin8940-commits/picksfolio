import React, { useCallback, useEffect, useState } from 'react';
import { apiService } from '../../services/apiService';

/**
 * 인플루언서 리스트업 요청 — 브랜드가 캠페인 상세에서 보낸 요청 목록.
 *
 * 브랜드가 고른 조건(인원 · 카테고리 · 팔로워 · 성별 · 연령 · 형식 · 희망 단가 · 희망일 · 요청사항)을
 * 보고 리스트업한 뒤 상태와 메모를 남긴다. 아직 손대지 않은 요청이 가장 중요해서 기본 필터는 "새 요청"이다.
 */

type Status = 'new' | 'working' | 'done' | 'cancelled';
type Filter = 'all' | Status;

const STATUS_LABEL: Record<Status, string> = { new: '새 요청', working: '리스트업 중', done: '전달 완료', cancelled: '취소' };
const STATUS_STYLE: Record<Status, string> = {
  new: 'bg-blue-50 text-blue-600',
  working: 'bg-amber-50 text-amber-600',
  done: 'bg-emerald-50 text-emerald-600',
  cancelled: 'bg-slate-100 text-slate-500',
};

const TIER_LABEL: [string, string][] = [['nano', '나노'], ['micro', '마이크로'], ['macro', '매크로'], ['mega', '메가']];

const criteriaLines = (c: any): [string, string][] => {
  const tiers = TIER_LABEL.filter(([k]) => Number(c?.tiers?.[k]) > 0).map(([k, l]) => `${l} ${c.tiers[k]}명`).join(' · ');
  return ([
    ['인원', c?.count ? `총 ${c.count}명` : ''],
    ['등급별', tiers],
    ['예산', c?.budget || ''],
    ['희망일', c?.dueDate || ''],
  ] as [string, string][]).filter(([, v]) => v);
};

const AdminListupRequests: React.FC<{ token: string; onOpenCampaign?: (campaignId: string) => void }> = ({ token, onOpenCampaign }) => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('new');
  const [memos, setMemos] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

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
    setBusyId(id);
    const res = await apiService.updateListupRequest(id, patch, token);
    setBusyId(null);
    if (res.error || !res.request) return setError(res.error || '저장하지 못했습니다.');
    setError('');
    setItems((prev) => prev.map((r) => (r.id === id ? { ...r, ...res.request, campaignTitle: r.campaignTitle, brandName: r.brandName } : r)));
    if (patch.memo !== undefined) setMemos((prev) => { const n = { ...prev }; delete n[id]; return n; });
  };

  const counts: Record<Filter, number> = {
    all: items.length,
    new: items.filter((r) => r.status === 'new').length,
    working: items.filter((r) => r.status === 'working').length,
    done: items.filter((r) => r.status === 'done').length,
    cancelled: items.filter((r) => r.status === 'cancelled').length,
  };
  const visible = items.filter((r) => filter === 'all' || r.status === filter);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-black text-slate-900">리스트업 요청</h3>
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[12px] font-black text-blue-600">새 요청 {counts.new}건</span>
          </div>
          <button onClick={() => void load()} disabled={loading} className="px-3 py-1.5 rounded-lg text-[12.5px] font-black text-white bg-slate-900 hover:bg-slate-700 disabled:opacity-40">
            새로고침
          </button>
        </div>
        <div className="flex items-center gap-2 mt-4 flex-wrap">
          {(['new', 'working', 'done', 'cancelled', 'all'] as Filter[]).map((key) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-[12.5px] font-black ${filter === key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
            >
              {key === 'all' ? '전체' : STATUS_LABEL[key]} {counts[key]}
            </button>
          ))}
        </div>
        {error && <p className="mt-3 text-[12.5px] font-bold text-red-500 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {loading ? (
          <p className="text-[12.5px] text-slate-400 font-bold text-center py-10">요청 목록을 불러오는 중...</p>
        ) : visible.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-slate-500 font-black">
            {items.length === 0 ? '아직 들어온 리스트업 요청이 없습니다.' : '조건에 맞는 요청이 없습니다.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {visible.map((r) => {
              const st = (STATUS_LABEL[r.status as Status] ? r.status : 'new') as Status;
              const memoDraft = memos[r.id];
              const memoDirty = memoDraft !== undefined && memoDraft !== r.memo;
              return (
                <div key={r.id} className="px-4 py-3 flex flex-col md:flex-row md:items-start gap-3">
                  <div className="min-w-0 md:w-80 flex-shrink-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[13px] font-black text-slate-900">{r.brandName || r.businessUsername}</p>
                      <span className={`px-1.5 py-0.5 rounded text-[12px] font-black ${STATUS_STYLE[st]}`}>{STATUS_LABEL[st]}</span>
                    </div>
                    <p className="text-[12.5px] font-bold text-slate-700 mt-0.5 break-keep">{r.campaignTitle || r.campaignId}</p>
                    {onOpenCampaign && (
                      <button
                        type="button"
                        onClick={() => {
                          if (st === 'new') void save(r.id, { status: 'working' });
                          onOpenCampaign(r.campaignId);
                        }}
                        className="mt-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-black"
                      >
                        캠페인 열어 리스트업하기 →
                      </button>
                    )}
                    <p className="text-[12px] text-slate-400 font-bold mt-0.5">{`${new Date(r.createdAt).toLocaleString('ko-KR')} · ${r.requestedBy}`}</p>
                    <dl className="mt-2 grid grid-cols-[84px_1fr] gap-x-2 gap-y-0.5 text-[12.5px]">
                      {criteriaLines(r.criteria).map(([k, v]) => (
                        <React.Fragment key={k}>
                          <dt className="font-bold text-slate-400">{k}</dt>
                          <dd className="font-bold text-slate-700 break-keep">{v}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                    {r.note && <p className="mt-2 text-[12.5px] font-medium text-slate-600 whitespace-pre-wrap bg-slate-50 rounded-lg px-2.5 py-2">{r.note}</p>}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-2">
                    <textarea
                      value={memoDraft ?? r.memo}
                      onChange={(e) => setMemos((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="진행 메모 (예: 12/3 후보 10명 전달, 단가 회신 대기)"
                      rows={2}
                      className="w-full text-[12.5px] font-medium text-slate-700 border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:border-blue-400 resize-y"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(['new', 'working', 'done', 'cancelled'] as Status[]).map((s) => (
                        <button
                          key={s}
                          onClick={() => void save(r.id, { status: s })}
                          disabled={busyId === r.id || st === s}
                          className={`px-2.5 py-1 rounded-lg text-[12px] font-black disabled:cursor-default ${st === s ? STATUS_STYLE[s] : 'bg-slate-100 text-slate-500 hover:bg-slate-200'} ${busyId === r.id ? 'opacity-40' : ''}`}
                        >
                          {STATUS_LABEL[s]}
                        </button>
                      ))}
                      {memoDirty && (
                        <button
                          onClick={() => void save(r.id, { memo: memoDraft })}
                          disabled={busyId === r.id}
                          className="ml-auto px-3 py-1 rounded-lg text-[12px] font-black text-white bg-slate-900 hover:bg-slate-700 disabled:opacity-40"
                        >
                          메모 저장
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminListupRequests;
