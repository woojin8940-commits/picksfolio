import React, { useState } from 'react';
import { collabHeaders } from '../../services/apiService';

/**
 * HikerAPI 테스트 — 해시태그 · 키워드 · 비슷한 계정 · 프로필을 몇 번만 불러서
 * 무엇을 얼마나 주는지, 우리 DB에 없는 새 계정이 몇 명인지, 같은 해시태그의 최근 Apify 수집과 비교한다.
 * 한 번 누를 때마다 HikerAPI 가 1~2회 과금된다.
 */

type Action = 'hashtag' | 'keyword' | 'similar' | 'profile' | 'pipeline' | 'fields';
type Account = {
  username: string; fullName?: string; followers?: number; mediaCount?: number; isPrivate?: boolean;
  isBusiness?: boolean; category?: string; known: boolean; posts: number; maxPlays?: number;
};
type Result = {
  action: Action; q: string; requests: number;
  steps: { path: string; ok: boolean; ms: number; error?: string; users: number; medias: number; hasCursor: boolean }[];
  summary: { accounts: number; newAccounts: number; medias: number; mediasWithOwner: number; mediasWithPlays: number; accountsWithFollowers: number };
  apify: { id: number; createdAt: string; status: string; posts: number; owners: number; candidates: number }[];
  accounts: Account[];
};

const ACTIONS: { key: Action; label: string; hint: string; cost: string }[] = [
  { key: 'hashtag', label: '해시태그', hint: '예: 육아템', cost: '1회' },
  { key: 'keyword', label: '키워드 계정 검색', hint: '예: 약사', cost: '1회' },
  { key: 'similar', label: '비슷한 계정', hint: '인스타 아이디', cost: '2회' },
  { key: 'profile', label: '프로필 + 릴스', hint: '인스타 아이디', cost: '2회' },
  { key: 'pipeline', label: '수집 한 바퀴(저장 없음)', hint: '예: 육아템', cost: '약 6회' },
  { key: 'fields', label: '필드 확인', hint: '인스타 아이디', cost: '3회' },
];

const fmt = (n?: number) => (typeof n === 'number' ? n.toLocaleString('ko-KR') : '–');

const AdminHikerProbe: React.FC<{ token: string }> = ({ token }) => {
  const [action, setAction] = useState<Action>('hashtag');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<Result | null>(null);
  const [pipe, setPipe] = useState<any>(null);

  const run = async () => {
    const query = q.trim();
    if (!query) { setError('검색어를 입력해 주세요.'); return; }
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/admin/hikerapi-probe?action=${action}&q=${encodeURIComponent(query)}`, {
        credentials: 'same-origin',
        headers: await collabHeaders(token),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json?.error || '불러오지 못했어요.'); return; }
      if (action === 'pipeline' || action === 'fields') { setPipe(json); setData(null); } else { setPipe(null); setData(json); }
    } finally {
      setBusy(false);
    }
  };

  const current = ACTIONS.find((a) => a.key === action)!;
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {ACTIONS.map((a) => (
            <button key={a.key} type="button" onClick={() => setAction(a.key)}
              className={`whitespace-nowrap h-8 px-3 rounded-lg text-xs font-bold border ${action === a.key ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
              {a.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !busy) run(); }}
            placeholder={current.hint} className="h-9 flex-1 max-w-xs rounded-lg border border-slate-200 px-3 text-sm" />
          <button type="button" disabled={busy} onClick={run}
            className="whitespace-nowrap h-9 px-4 rounded-lg bg-blue-600 text-white text-xs font-black disabled:opacity-40">
            {busy ? '불러오는 중…' : `불러오기 (HikerAPI ${current.cost} 과금)`}
          </button>
        </div>
        {error && <p className="text-xs font-bold text-red-600">{error}</p>}
      </div>

      {pipe && (
        <pre className="rounded-xl border border-slate-200 bg-white p-4 text-[11px] leading-relaxed text-slate-700 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(pipe, null, 2)}</pre>
      )}

      {data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
            {[
              ['찾은 계정', data.summary.accounts],
              ['우리 DB에 없는 계정', data.summary.newAccounts],
              ['게시물', data.summary.medias],
              ['주인 계정 있는 게시물', data.summary.mediasWithOwner],
              ['조회수 있는 게시물', data.summary.mediasWithPlays],
              ['팔로워 수 있는 계정', data.summary.accountsWithFollowers],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[11px] font-bold text-slate-500">{label}</p>
                <p className="text-lg font-black text-slate-900 tabular-nums">{fmt(Number(value))}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-1">
            <p className="font-bold text-slate-800">호출 {data.requests}회</p>
            {data.steps.map((s, i) => (
              <p key={i} className="tabular-nums">
                {s.ok ? '✓' : '✕'} {s.path} · {s.ms}ms · 계정 {s.users} · 게시물 {s.medias}{s.hasCursor ? ' · 다음 페이지 있음' : ''}{s.error ? ` · ${s.error}` : ''}
              </p>
            ))}
            {data.action === 'hashtag' && (
              data.apify.length
                ? data.apify.map((r) => (
                  <p key={r.id} className="tabular-nums">
                    Apify 최근 수집 #{r.id} ({new Date(r.createdAt).toLocaleDateString('ko-KR')}, {r.status}) · 게시물 {fmt(r.posts)} · 작성자 {fmt(r.owners)} · 새 후보 {fmt(r.candidates)}
                  </p>
                ))
                : <p>같은 해시태그로 Apify 가 수집한 기록이 없어요.</p>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-left">계정</th>
                  <th className="px-3 py-2 text-right">팔로워</th>
                  <th className="px-3 py-2 text-right">게시물 수</th>
                  <th className="px-3 py-2 text-right">이번 결과 게시물</th>
                  <th className="px-3 py-2 text-right">최고 조회수</th>
                  <th className="px-3 py-2 text-left">계정 종류</th>
                  <th className="px-3 py-2 text-left">우리 DB</th>
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((a) => (
                  <tr key={a.username} className="border-t border-slate-100">
                    <td className="px-3 py-2">
                      <a href={`https://www.instagram.com/${a.username}/`} target="_blank" rel="noreferrer" className="font-bold text-slate-800 hover:underline">@{a.username}</a>
                      {a.fullName && <span className="ml-1 text-slate-400">{a.fullName}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(a.followers)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(a.mediaCount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.posts || '–'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(a.maxPlays)}</td>
                    <td className="px-3 py-2">{a.isPrivate ? '비공개' : a.isBusiness === true ? '프로페셔널' : a.isBusiness === false ? '개인' : '–'}{a.category ? ` · ${a.category}` : ''}</td>
                    <td className="px-3 py-2">{a.known ? '있음' : <span className="font-bold text-blue-600">새 계정</span>}</td>
                  </tr>
                ))}
                {!data.accounts.length && (
                  <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400">찾은 계정이 없어요.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminHikerProbe;
