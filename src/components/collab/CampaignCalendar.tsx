import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { authHeaders } from '../../services/apiService';

/**
 * 캠페인 메뉴의 "캘린더" 탭.
 *
 * 내 캠페인 — 내가 맡은 캠페인의 모든 마감(기획안 · 영상 초안 · 수정본 · 업로드 · 정산).
 * 회사 전체 — 회사 캠페인의 업로드 일정만. 전부 찍으면 너무 어지럽다.
 *
 * 옆(좁은 화면에서는 아래)에는 아직 내지 않은 인플루언서를 지남 · 3일 안 · 그 뒤로 묶어 둔다.
 * 줄마다 진행 보드 열기와 독촉 메시지 복사가 있다. 회사 전체에서는 업로드를 안 낸 줄만 나온다.
 */

type CalEvent = {
  date: string; type: 'plan' | 'video' | 'upload' | 'revision' | 'settle'; label: string; stage: string;
  campaignId: string; campaignTitle: string; collabId: string; handle: string; profileImage: string;
  mine: boolean; done: boolean; submitted: boolean;
};
type Missing = {
  campaignId: string; campaignTitle: string; collabId: string; handle: string; profileImage: string;
  mine: boolean; stage: string; label: string; due: string; revision: boolean; linkToken?: string;
};

interface Props {
  businessUsername: string;
  /** 내가 맡은 캠페인이면 진행 보드를 열고 true. */
  onOpenProgress?: (campaignId: string) => boolean;
  onNotify?: (message: string, type?: 'success' | 'error') => void;
}

const TYPE_STYLE: Record<CalEvent['type'], string> = {
  plan: 'bg-violet-50 text-violet-700',
  video: 'bg-blue-50 text-blue-700',
  revision: 'bg-red-50 text-red-600',
  upload: 'bg-emerald-50 text-emerald-700',
  settle: 'bg-amber-50 text-amber-700',
};
const TYPE_DOT: Record<CalEvent['type'], string> = {
  plan: 'bg-violet-500', video: 'bg-blue-500', revision: 'bg-red-500', upload: 'bg-emerald-500', settle: 'bg-amber-500',
};
const LEGEND: { type: CalEvent['type']; label: string }[] = [
  { type: 'plan', label: '기획안' },
  { type: 'video', label: '영상 초안' },
  { type: 'revision', label: '수정본' },
  { type: 'upload', label: '업로드' },
  { type: 'settle', label: '정산' },
];
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

const seoulToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const ymd = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
const dateText = (v: string) => `${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일`;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

/** 독촉 메시지. 단계 링크가 있으면 끝에 붙인다. */
const reminderText = (m: Missing, today: string) => {
  const left = dayDiff(m.due, today);
  const when = left < 0 ? `${dateText(m.due)}까지였어요` : left === 0 ? '오늘까지예요' : `${dateText(m.due)}까지예요`;
  const lines = [
    `안녕하세요 @${m.handle} 님!`,
    `[${m.campaignTitle}] ${m.label} 제출이 ${when}.`,
    left < 0 ? '확인하시고 최대한 빨리 올려 주세요.' : '일정 맞춰 올려 주시면 감사하겠습니다.',
  ];
  if (m.linkToken) lines.push('', `입력 링크: ${window.location.origin}/w/${m.linkToken}`);
  return lines.join('\n');
};

const CampaignCalendar: React.FC<Props> = ({ businessUsername, onOpenProgress, onNotify }) => {
  const today = seoulToday();
  const [scope, setScope] = useState<'mine' | 'company'>('mine');
  const [month, setMonth] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [missing, setMissing] = useState<Missing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState('');

  const notify = (msg: string, type: 'success' | 'error' = 'success') => onNotify?.(msg, type);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/campaigns?business=${encodeURIComponent(businessUsername)}&view=calendar&scope=${scope}`,
        { headers: await authHeaders({}, { account: businessUsername }), cache: 'no-store' },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || '');
      setEvents(Array.isArray(json.events) ? json.events : []);
      setMissing(Array.isArray(json.missing) ? json.missing : []);
      setError('');
    } catch (e) {
      setError((e as Error)?.message || '일정을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, [businessUsername, scope]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPicked(''); }, [scope, month.y, month.m]);

  const byDate = useMemo(() => {
    const m = new Map<string, CalEvent[]>();
    for (const e of events) {
      const list = m.get(e.date) || [];
      list.push(e);
      m.set(e.date, list);
    }
    return m;
  }, [events]);

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(month.y, month.m, 1)).getUTCDay();
    const days = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
    const out: (string | null)[] = [];
    for (let i = 0; i < first; i++) out.push(null);
    for (let d = 1; d <= days; d++) out.push(ymd(month.y, month.m, d));
    while (out.length % 7) out.push(null);
    return out;
  }, [month]);

  const groups = useMemo(() => {
    const over: Missing[] = [];
    const soon: Missing[] = [];
    const later: Missing[] = [];
    for (const m of missing) {
      const left = dayDiff(m.due, today);
      if (left < 0) over.push(m);
      else if (left <= 3) soon.push(m);
      else later.push(m);
    }
    return [
      { key: 'over', title: '마감 지남', cls: 'text-red-600', rows: over },
      { key: 'soon', title: '3일 안에 마감', cls: 'text-amber-600', rows: soon },
      { key: 'later', title: '그 뒤', cls: 'text-slate-500', rows: later },
    ];
  }, [missing, today]);

  const moveMonth = (n: number) => setMonth(({ y, m }) => {
    const d = new Date(Date.UTC(y, m + n, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });

  const openBoard = (campaignId: string) => {
    if (onOpenProgress && onOpenProgress(campaignId)) return;
    notify('다른 담당자의 캠페인이라 진행 보드를 열 수 없어요.', 'error');
  };

  const copyReminder = async (m: Missing) => {
    const ok = await copyText(reminderText(m, today));
    notify(ok ? `@${m.handle} 님에게 보낼 메시지를 복사했어요.` : '복사하지 못했어요.', ok ? 'success' : 'error');
  };

  const pickedEvents = picked ? byDate.get(picked) || [] : [];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl">
          {([['mine', '내 캠페인'], ['company', '회사 전체']] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setScope(key)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-black transition-all ${scope === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(scope === 'mine' ? LEGEND : LEGEND.filter((l) => l.type === 'upload')).map((l) => (
            <span key={l.type} className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
              <span className={`w-2 h-2 rounded-full ${TYPE_DOT[l.type]}`} />
              {l.label}
            </span>
          ))}
        </div>
      </div>
      {scope === 'company' && (
        <p className="text-[11px] text-slate-400 font-medium">회사 전체는 업로드 일정만 보여요.</p>
      )}

      {error ? (
        <div role="alert" className="py-12 text-center text-sm text-red-600 bg-white rounded-2xl border border-slate-100">
          <p>{error}</p>
          <button type="button" onClick={() => void load()} className="mt-3 font-bold">다시 시도</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-3 items-start">
          {/* 달력 */}
          <div className="bg-white rounded-2xl border border-slate-100 p-3 md:p-4">
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={() => moveMonth(-1)} aria-label="이전 달" className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 font-black">‹</button>
              <div className="flex items-center gap-2">
                <p className="text-base font-black text-slate-900">{`${month.y}년 ${month.m + 1}월`}</p>
                <button
                  type="button"
                  onClick={() => setMonth({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 })}
                  className="px-2 py-0.5 rounded-md border border-slate-200 text-[11px] font-black text-slate-500"
                >
                  오늘
                </button>
              </div>
              <button type="button" onClick={() => moveMonth(1)} aria-label="다음 달" className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 font-black">›</button>
            </div>
            <div className="grid grid-cols-7 gap-px bg-slate-100 rounded-xl overflow-hidden border border-slate-100">
              {WEEK.map((w, i) => (
                <div key={w} className={`bg-slate-50 text-center text-[11px] font-black py-1.5 ${i === 0 ? 'text-red-400' : i === 6 ? 'text-blue-400' : 'text-slate-400'}`}>{w}</div>
              ))}
              {cells.map((d, i) => {
                if (!d) return <div key={`e${i}`} className="bg-white min-h-[56px] md:min-h-[92px]" />;
                const list = byDate.get(d) || [];
                const isToday = d === today;
                const active = picked === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setPicked(active ? '' : d)}
                    className={`bg-white min-h-[56px] md:min-h-[92px] p-1 text-left align-top flex flex-col gap-0.5 hover:bg-slate-50 ${active ? 'ring-2 ring-inset ring-slate-900' : ''}`}
                  >
                    <span className={`text-[11px] font-black w-5 h-5 flex items-center justify-center rounded-full ${isToday ? 'bg-slate-900 text-white' : 'text-slate-500'}`}>
                      {Number(d.slice(8, 10))}
                    </span>
                    {/* 좁은 화면은 점만, 넓은 화면은 이름까지 */}
                    <span className="flex flex-wrap gap-0.5 md:hidden">
                      {list.slice(0, 6).map((e, k) => (
                        <span key={k} className={`w-1.5 h-1.5 rounded-full ${e.done ? 'bg-slate-300' : TYPE_DOT[e.type]}`} />
                      ))}
                    </span>
                    <span className="hidden md:flex flex-col gap-0.5 min-w-0">
                      {list.slice(0, 3).map((e, k) => (
                        <span
                          key={k}
                          className={`block truncate rounded px-1 py-0.5 text-[10px] font-black ${e.done ? 'bg-slate-50 text-slate-300 line-through' : TYPE_STYLE[e.type]}`}
                        >
                          {`${e.label} @${e.handle}`}
                        </span>
                      ))}
                      {list.length > 3 && <span className="text-[10px] font-bold text-slate-400 px-1">{`외 ${list.length - 3}건`}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            {loading && <p className="text-xs text-slate-400 font-bold text-center mt-3">불러오는 중...</p>}

            {picked && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className="text-sm font-black text-slate-900 mb-2">{dateText(picked)}</p>
                {pickedEvents.length === 0 ? (
                  <p className="text-xs text-slate-400 font-bold">이 날은 일정이 없어요.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {pickedEvents.map((e, k) => (
                      <li key={k} className="flex items-center gap-2">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-black shrink-0 ${TYPE_STYLE[e.type]}`}>{e.label}</span>
                        <span className="text-xs font-black text-slate-800 truncate">{`@${e.handle}`}</span>
                        <span className="text-xs text-slate-400 font-bold truncate flex-1 min-w-0">{e.campaignTitle}</span>
                        <span className={`text-[10px] font-black shrink-0 ${e.done ? 'text-emerald-600' : e.submitted ? 'text-amber-600' : 'text-slate-400'}`}>
                          {e.done ? (e.type === 'settle' ? '지급 완료' : '완료') : e.submitted ? '확인 대기' : '대기'}
                        </span>
                        {e.mine && (
                          <button type="button" onClick={() => openBoard(e.campaignId)} className="text-[11px] font-black text-blue-600 shrink-0">열기</button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* 아직 안 낸 인플루언서 */}
          <div className="bg-white rounded-2xl border border-slate-100 p-4">
            <p className="text-sm font-black text-slate-900">{`아직 제출 안 된 인플루언서 ${missing.length}`}</p>
            <p className="text-[11px] text-slate-400 font-medium mt-0.5">
              {scope === 'company' ? '회사 전체 캠페인에서 업로드를 아직 안 한 사람이에요.' : '마감이 있는데 아직 안 낸 단계예요.'}
            </p>
            {missing.length === 0 && !loading ? (
              <p className="text-xs text-slate-400 font-bold text-center py-8">모두 제출했어요</p>
            ) : (
              <div className="mt-3 space-y-4">
                {groups.filter((g) => g.rows.length > 0).map((g) => (
                  <div key={g.key}>
                    <p className={`text-xs font-black mb-1.5 ${g.cls}`}>{`${g.title} ${g.rows.length}`}</p>
                    <ul className="space-y-2">
                      {g.rows.map((m) => {
                        const left = dayDiff(m.due, today);
                        return (
                          <li key={`${m.collabId}:${m.stage}`} className="rounded-xl border border-slate-100 px-3 py-2.5">
                            <div className="flex items-center gap-2 min-w-0">
                              {m.profileImage ? (
                                <img src={m.profileImage} alt="" className="w-7 h-7 rounded-full object-cover bg-slate-100 shrink-0" />
                              ) : (
                                <span className="w-7 h-7 rounded-full bg-slate-100 shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-black text-slate-900 truncate">{`@${m.handle}`}</p>
                                <p className="text-[11px] text-slate-400 font-bold truncate">{m.campaignTitle}</p>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-[11px] font-black text-slate-700">{m.label}</p>
                                <p className={`text-[10px] font-black ${left < 0 ? 'text-red-600' : left <= 3 ? 'text-amber-600' : 'text-slate-400'}`}>
                                  {left < 0 ? `${-left}일 지남` : left === 0 ? '오늘 마감' : `${dateText(m.due)} · ${left}일 남음`}
                                </p>
                              </div>
                            </div>
                            <div className="mt-2 grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => openBoard(m.campaignId)}
                                disabled={!m.mine}
                                className="py-1.5 rounded-lg border border-slate-200 text-[11px] font-black text-slate-600 hover:border-slate-400 disabled:opacity-40"
                              >
                                진행 보드 열기
                              </button>
                              <button
                                type="button"
                                onClick={() => void copyReminder(m)}
                                className="py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-black"
                              >
                                독촉 메시지 복사
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CampaignCalendar;
