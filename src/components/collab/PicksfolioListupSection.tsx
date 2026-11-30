import React, { useCallback, useEffect, useState } from 'react';
import { apiService } from '../../services/apiService';
import { formatCountKo, formatKoreanWon } from '../../utils/formatters';

/**
 * 픽스폴리오 리스트업 — 도구 모드 캠페인의 인플루언서 탭.
 *
 * 브랜드가 "인플루언서 리스트업 요청"을 보내면 픽스폴리오 담당자가 가입한 인플루언서 중에서 골라
 * 이 캠페인 명단(campaign_listups)에 올린다. 브랜드는 여기서 선정하거나 제외한다. 선정하면 바로
 * 직접 운영 협업이 만들어져 진행사항에 다른 인플루언서와 똑같이 나오고, 정산은 픽스폴리오가 받는다.
 */

type Candidate = {
  id: string;
  snapshot: any;
  quotedFee: number;
  quotedSecondUseFee: number;
  managerNote: string;
  brandDecision: string;
  outreachStatus: string;
  collabId: string;
};

const PicksfolioListupSection: React.FC<{
  campaignId: string;
  onNotify: (m: string, t?: 'success' | 'error') => void;
  onSelected: () => void;
  onOpenProgress?: () => void;
}> = ({ campaignId, onNotify, onSelected, onOpenProgress }) => {
  const [items, setItems] = useState<Candidate[]>([]);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const res = await apiService.getCampaignListup(campaignId);
    setItems(Array.isArray(res?.candidates) ? res.candidates : []);
  }, [campaignId]);

  useEffect(() => { void load(); }, [load]);

  const visible = items.filter((c) => c.brandDecision !== 'pass' || c.collabId);
  if (!visible.length) return null;

  const feeOf = (c: Candidate) => Number(c.quotedFee || 0) + Number(c.quotedSecondUseFee || 0);
  const selected = visible.filter((c) => !!c.collabId);
  const selectedTotal = selected.reduce((n, c) => n + feeOf(c), 0);

  const select = async (c: Candidate) => {
    const handle = c.snapshot?.instagramHandle ? `@${c.snapshot.instagramHandle}` : '이 인플루언서';
    if (!window.confirm(`${handle} 님을 선정할까요? 선정하면 진행사항에 추가되고, 정산은 픽스폴리오가 한 번에 진행해요.`)) return;
    setBusy(c.id);
    const res = await apiService.listupAction(c.id, 'tool_select');
    setBusy('');
    if (res?.error) return onNotify(res.error, 'error');
    onNotify(`${handle} 님을 선정했어요. 진행사항에서 이어서 진행해 주세요.`);
    await load();
    onSelected();
  };

  const pass = async (c: Candidate) => {
    setBusy(c.id);
    const res = await apiService.listupAction(c.id, 'brand_decision', { decision: 'pass' });
    setBusy('');
    if (res?.error) return onNotify(res.error, 'error');
    await load();
  };

  return (
    <div className="bg-white rounded-2xl border border-indigo-100 shadow-sm overflow-hidden">
      <div className="px-5 md:px-6 py-4 bg-gradient-to-r from-indigo-50 via-white to-violet-50 border-b border-indigo-100 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-black tracking-[0.18em] text-indigo-500">PICKSFOLIO LISTUP</p>
          <h3 className="text-lg font-black text-slate-900">{`픽스폴리오 리스트업 ${visible.length}명`}</h3>
          <p className="text-[12.5px] font-bold text-slate-500 mt-0.5 break-keep">
            픽스폴리오 담당자가 캠페인에 맞춰 고른 인플루언서예요. 선정하면 진행사항에서 똑같이 진행하고, 정산은 픽스폴리오에 한 번에 해 주시면 돼요.
          </p>
        </div>
        {selected.length > 0 && (
          <div className="text-right">
            <p className="text-[12px] font-bold text-slate-400">{`선정 ${selected.length}명 · 픽스폴리오 정산 예정`}</p>
            <p className="text-base font-black text-indigo-600">{selectedTotal > 0 ? formatKoreanWon(selectedTotal) : '금액 협의'}</p>
          </div>
        )}
      </div>

      <div className="p-4 md:p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
        {visible.map((c) => {
          const snap = c.snapshot || {};
          const reels = (Array.isArray(snap.recentReels) ? snap.recentReels : []).slice(0, 3);
          const done = !!c.collabId;
          const fee = feeOf(c);
          return (
            <div key={c.id} className={`rounded-2xl border p-4 flex flex-col ${done ? 'border-indigo-300 bg-indigo-50/40' : 'border-slate-100 bg-white'}`}>
              <div className="flex items-center gap-2.5">
                {snap.profileImage ? (
                  <img src={snap.profileImage} alt="" loading="lazy" className="w-11 h-11 rounded-full object-cover bg-slate-100 shrink-0" />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-slate-100 shrink-0 flex items-center justify-center text-sm font-black text-slate-300">
                    {String(snap.instagramHandle || '?').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-black text-slate-900 truncate">{snap.instagramHandle ? `@${snap.instagramHandle}` : '인플루언서'}</p>
                  <p className="text-[12px] font-bold text-slate-400 truncate">{snap.categories || snap.category || ''}</p>
                </div>
                {done && <span className="shrink-0 px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[11.5px] font-black">선정</span>}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {[
                  ['팔로워', snap.followers ? formatCountKo(snap.followers) : '—'],
                  ['평균 조회', snap.avgViews ? formatCountKo(snap.avgViews) : '—'],
                  ['광고비', fee > 0 ? formatKoreanWon(fee) : '협의'],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <p className="text-[11px] font-bold text-slate-400">{k}</p>
                    <p className="text-[13px] font-black text-slate-900 truncate">{v}</p>
                  </div>
                ))}
              </div>

              {reels.length > 0 && (
                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  {reels.map((r: any, i: number) => (
                    <a key={r.id || i} href={r.permalink || undefined} target="_blank" rel="noopener noreferrer" className="block aspect-[3/4] rounded-lg overflow-hidden bg-slate-100">
                      {r.thumbnailUrl && <img src={r.thumbnailUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
                    </a>
                  ))}
                </div>
              )}

              {c.managerNote && (
                <p className="mt-2.5 text-[12.5px] font-medium text-slate-600 bg-slate-50 rounded-lg px-2.5 py-2 whitespace-pre-wrap break-keep">
                  <span className="font-black text-indigo-600">담당자 추천 · </span>
                  {c.managerNote}
                </p>
              )}

              <div className="mt-auto pt-3 flex gap-1.5">
                {done ? (
                  <button type="button" onClick={onOpenProgress} className="flex-1 py-2 rounded-xl bg-white border border-indigo-200 text-[12.5px] font-black text-indigo-700 hover:bg-indigo-50">
                    진행사항 보기
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy === c.id}
                      onClick={() => void pass(c)}
                      className="px-3 py-2 rounded-xl border border-slate-200 text-[12.5px] font-black text-slate-500 hover:bg-slate-50 disabled:opacity-50"
                    >
                      제외
                    </button>
                    <button
                      type="button"
                      disabled={busy === c.id}
                      onClick={() => void select(c)}
                      className="flex-1 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[12.5px] font-black disabled:opacity-50"
                    >
                      {busy === c.id ? '선정하는 중...' : '선정하기'}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default PicksfolioListupSection;
