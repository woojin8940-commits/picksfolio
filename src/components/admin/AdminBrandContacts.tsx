import React, { useMemo, useRef, useState } from 'react';
import { collabHeaders } from '../../services/apiService';

/**
 * 브랜드 연락처 수집(운영자).
 *
 * 인스타그램에서 브랜드 계정을 찾고(키워드 · 해시태그 · 비슷한 계정), 프로필에 공개된
 * 이메일과 웹사이트를 모은다. 영업 메일 리스트를 만들 때 쓴다. HikerAPI 가 호출마다 과금된다.
 *
 * 검색어는 한 줄에 하나:  #해시태그 · @비슷한계정 · 그 밖은 키워드 검색.
 */

interface Account { username: string; fullName: string; followers: number | null; isPrivate: boolean | null; isBusiness: boolean | null; category: string }
interface Profile { username: string; fullName?: string; category?: string; followers?: number | null; isPrivate?: boolean; isBusiness?: boolean; email?: string; website?: string[]; error?: string }

const post = async (token: string, body: unknown) => {
  const res = await fetch('/api/admin/brand-contacts', {
    method: 'POST',
    credentials: 'same-origin',
    headers: await collabHeaders(token),
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || '불러오지 못했어요.');
  return json;
};

const AdminBrandContacts: React.FC<{ token: string }> = ({ token }) => {
  const [seeds, setSeeds] = useState('');
  const [minFollowers, setMinFollowers] = useState('3000');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState('');
  const [found, setFound] = useState<Record<string, Account>>({});
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const stopRef = useRef(false);

  const run = async () => {
    const lines = seeds.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length) { setLog('검색어를 한 줄에 하나씩 넣어 주세요.'); return; }
    setBusy(true); stopRef.current = false;
    const acc: Record<string, Account> = { ...found };
    try {
      for (const line of lines) {
        if (stopRef.current) break;
        const mode = line.startsWith('#') ? 'hashtag' : line.startsWith('@') ? 'similar' : 'keyword';
        setLog(`계정 찾는 중: ${line}`);
        try {
          const j = await post(token, { action: 'discover', mode, q: line });
          for (const a of (j.accounts || []) as Account[]) if (!acc[a.username]) acc[a.username] = a;
          setFound({ ...acc });
        } catch (e) { setLog(`${line}: ${(e as Error).message}`); }
      }
      const todo = Object.keys(acc).filter(u => !profiles[u] && acc[u].isPrivate !== true);
      const prof: Record<string, Profile> = { ...profiles };
      for (let i = 0; i < todo.length && !stopRef.current; i += 8) {
        setLog(`프로필 확인 중 ${Math.min(i + 8, todo.length)} / ${todo.length}`);
        try {
          const j = await post(token, { action: 'profiles', usernames: todo.slice(i, i + 8) });
          for (const p of (j.profiles || []) as Profile[]) prof[p.username] = p;
          setProfiles({ ...prof });
        } catch (e) { setLog(`프로필: ${(e as Error).message}`); }
      }
      setLog(stopRef.current ? '멈췄어요.' : '끝났어요.');
    } finally {
      setBusy(false);
    }
  };

  const min = Number(minFollowers) || 0;
  const rows = useMemo(() => Object.values(profiles)
    .filter(p => !p.error && !p.isPrivate && (p.followers ?? 0) >= min && (p.email || (p.website && p.website.length)))
    .sort((a, b) => (b.followers || 0) - (a.followers || 0)), [profiles, min]);
  const emails = Array.from(new Set(rows.map(r => r.email).filter(Boolean))) as string[];
  const dump = rows.map(r => [r.username, r.fullName || '', r.category || '', r.followers ?? '', r.email || '', (r.website || [])[0] || ''].join('\t')).join('\n');

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
      <div className="text-sm font-black text-slate-900">브랜드 연락처 수집</div>
      <textarea
        value={seeds}
        onChange={e => setSeeds(e.target.value)}
        rows={6}
        placeholder={'한 줄에 하나씩\n#여성의류  (해시태그)\n@브랜드계정  (비슷한 계정)\n여성의류 브랜드  (키워드)'}
        className="w-full border border-slate-200 rounded-xl p-3 text-sm"
      />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1">최소 팔로워
          <input value={minFollowers} onChange={e => setMinFollowers(e.target.value.replace(/\D/g, ''))} className="w-20 border border-slate-200 rounded-lg px-2 py-1" />
        </label>
        <button disabled={busy} onClick={run} className="px-3 py-2 rounded-lg bg-slate-900 text-white font-bold disabled:opacity-50">수집 시작</button>
        <button disabled={!busy} onClick={() => { stopRef.current = true; }} className="px-3 py-2 rounded-lg border border-slate-300 font-bold disabled:opacity-50">멈추기</button>
        <button onClick={() => navigator.clipboard?.writeText(emails.join(', '))} className="px-3 py-2 rounded-lg border border-slate-300 font-bold">이메일 {emails.length}개 복사</button>
        <span className="text-slate-500">{log} · 찾은 계정 {Object.keys(found).length} · 프로필 {Object.keys(profiles).length} · 연락처 있음 {rows.length}</span>
      </div>
      <div className="max-h-96 overflow-auto border border-slate-100 rounded-xl">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 sticky top-0"><tr>
            <th className="p-2 text-left">계정</th><th className="p-2 text-left">카테고리</th><th className="p-2 text-right">팔로워</th><th className="p-2 text-left">이메일</th><th className="p-2 text-left">웹사이트</th>
          </tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.username} className="border-t border-slate-100">
                <td className="p-2"><a href={`https://www.instagram.com/${r.username}/`} target="_blank" rel="noopener noreferrer" className="font-bold">@{r.username}</a><div className="text-slate-400">{r.fullName}</div></td>
                <td className="p-2">{r.category}</td>
                <td className="p-2 text-right">{(r.followers ?? 0).toLocaleString()}</td>
                <td className="p-2">{r.email}</td>
                <td className="p-2 break-all">{(r.website || [])[0] || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <pre id="brand-contacts-dump" className="hidden">{dump}</pre>
    </div>
  );
};

export default AdminBrandContacts;
