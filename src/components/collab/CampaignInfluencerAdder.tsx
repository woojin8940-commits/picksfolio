import React, { useCallback, useEffect, useState } from 'react';
import { apiService, authHeaders } from '../../services/apiService';
import { ReelStats } from '../DiscoveryMedia';
import { digitsOnly, formatCountKo, formatKoreanWon, formatNumberWithCommas } from '../../utils/formatters';

/**
 * 캠페인 인플루언서 추가(도구 모드).
 *
 * 브랜드 · 대행사가 함께할 인플루언서의 인스타그램 프로필 링크를 넣어 바로 추가한다. 인플루언서는
 * 픽스폴리오에 가입하지 않아도 된다 — 진행 단계는 단계별 입력 링크로 받는다. 인스타 프로필 링크 ·
 * 이름 · 단가를 함께 적는다.
 *
 * 리스트업 · 엑셀 업로드 · 선정 한도는 없다. 추가하면 진행사항 탭에 진행 보드가 생긴다.
 */

type Row = {
  collabId: string;
  handle: string;
  name: string;
  profileUrl: string;
  profileImage: string;
  fee: number;
  currentStage: string;
  uploaded: boolean;
  /** 인스타 공개 프로필(메타 Business Discovery). 못 받았으면 null. */
  followers?: number | null;
  follows?: number | null;
  /** ok · not_professional(개인 · 없는 계정) · unavailable · ''(아직) */
  lookupStatus?: string;
  /** 등록 시점의 최근 게시물(최대 3개). */
  recentMedia?: { permalink: string; type: string; imageUrl: string; likes: number | null; comments: number | null; views: number | null }[];
  /** 단계별 입력 링크의 토큰(shipping · plan · video · upload). 건너뛴 단계는 없다. */
  links?: Record<string, string>;
  /** 픽스폴리오 리스트업으로 선정 — 정산은 픽스폴리오가 받는다. */
  viaListup?: boolean;
};

type Entry = { key: string; url: string; name: string; fee: string; error: string };
const blankEntry = (): Entry => ({ key: Math.random().toString(36).slice(2), url: '', name: '', fee: '', error: '' });

const LINK_ORDER: { key: string; label: string }[] = [
  { key: 'shipping', label: '배송' },
  { key: 'plan', label: '기획안' },
  { key: 'video', label: '영상 초안' },
  { key: 'upload', label: '업로드' },
];

/** 단계 링크 주소. ?s= 는 카톡 등 미리보기가 단계 이미지를 바로 고르게 하는 표시다(입력 화면은 쓰지 않는다). */
const linkUrl = (token: string, stage = '') => `${window.location.origin}/w/${token}${stage ? `?s=${stage}` : ''}`;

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

interface Props {
  campaignId: string;
  businessUsername: string;
  onNotify: (message: string, type?: 'success' | 'error') => void;
  onOpenProgress?: () => void;
  /** 인원이 늘거나 줄었을 때. 하단 요약 바의 협업 수를 다시 읽게 한다. */
  onChanged?: () => void;
}

const STAGE_LABEL: Record<string, string> = {
  guide: '가이드 전달',
  shipping: '제품 배송',
  plan: '기획안',
  video: '영상 초안',
  upload: '업로드',
};

const stageText = (row: Row) => {
  if (row.uploaded && !row.currentStage) return '업로드 완료';
  if (!row.currentStage) return '진행 완료';
  return `${STAGE_LABEL[row.currentStage] || '진행'} 단계`;
};

const CampaignInfluencerAdder: React.FC<Props> = ({ campaignId, businessUsername, onNotify, onOpenProgress, onChanged }) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /** 입력 줄. 여러 명을 한 번에 넣는다. error 는 서버가 거절한 줄의 사유. */
  const [entries, setEntries] = useState<Entry[]>([blankEntry()]);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState('');
  const [confirmRemove, setConfirmRemove] = useState('');
  const [openLinks, setOpenLinks] = useState('');
  const [rotating, setRotating] = useState('');

  const headers = useCallback(
    (extra: Record<string, string> = {}) => authHeaders(extra, { account: businessUsername }),
    [businessUsername],
  );

  const pendingLoad = React.useRef(0);
  const active = React.useRef(true);
  const refreshTimers = React.useRef<number[]>([]);
  const load = useCallback(async (silent = false) => {
    if (!active.current) return;
    const request = ++pendingLoad.current;
    if (!silent) setLoading(true);
    try {
      const res = await apiService.getBrandCampaignInfluencers(businessUsername, campaignId);
      const json = await res.json().catch(() => ({}));
      if (request !== pendingLoad.current) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) setRows([]);
        throw new Error(json?.error || '');
      }
      setRows(Array.isArray(json.influencers) ? json.influencers : []);
      setError('');
    } catch (e) {
      if (request === pendingLoad.current) setError((e as Error)?.message || '인플루언서 목록을 불러오지 못했어요.');
    } finally {
      if (request === pendingLoad.current) setLoading(false);
    }
  }, [businessUsername, campaignId]);

  useEffect(() => {
    active.current = true;
    void load();
    return () => {
      active.current = false;
      ++pendingLoad.current;
      refreshTimers.current.forEach(timer => window.clearTimeout(timer));
      refreshTimers.current = [];
    };
  }, [load]);

  const patchEntry = (key: string, patch: Partial<Entry>) =>
    setEntries((prev) => prev.map((e) => (e.key === key ? { ...e, ...patch, error: '' } : e)));

  /**
   * 엑셀 · 구글 시트에서 여러 줄을 복사해 링크 칸에 붙여 넣으면 줄마다 한 명으로 나눈다.
   * 한 줄은 "링크 [탭] 이름 [탭] 단가" 순서다(이름 · 단가는 없어도 된다).
   */
  const pasteInto = (key: string, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2 && !text.includes('\t')) return;
    e.preventDefault();
    const parsed = lines.slice(0, 50).map((line) => {
      const [url = '', nm = '', fe = ''] = line.split('\t').map((c) => c.trim());
      return { ...blankEntry(), url, name: nm.slice(0, 30), fee: formatNumberWithCommas(digitsOnly(fe).slice(0, 10)) };
    });
    setEntries((prev) => {
      const at = prev.findIndex((x) => x.key === key);
      const before = prev.slice(0, at).filter((x) => x.url.trim() || x.name.trim() || x.fee);
      const after = prev.slice(at + 1).filter((x) => x.url.trim() || x.name.trim() || x.fee);
      return [...before, ...parsed, ...after].slice(0, 50);
    });
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adding) return;
    const filled = entries.filter((x) => x.url.trim());
    if (filled.length === 0) {
      onNotify('인스타그램 프로필 링크를 넣어 주세요.', 'error');
      return;
    }
    setAdding(true);
    try {
      const res = await fetch('/api/campaign-influencers', {
        method: 'POST',
        headers: await headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          campaignId,
          influencers: filled.map((x) => ({ profileUrl: x.url.trim(), name: x.name.trim(), fee: Number(digitsOnly(x.fee) || 0) })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json?.error || '추가하지 못했어요.', 'error');
        return;
      }
      const results: { ok: boolean; error: string }[] = Array.isArray(json.results) ? json.results : [];
      // 실패한 줄만 사유와 함께 남기고, 추가된 줄은 비운다.
      const failedRows = filled
        .map((x, idx) => ({ ...x, error: results[idx] && !results[idx].ok ? results[idx].error || '추가하지 못했어요.' : '' }))
        .filter((x) => x.error);
      setEntries(failedRows.length ? failedRows : [blankEntry()]);
      const added = Number(json.added || 0);
      if (added > 0) {
        onNotify(failedRows.length ? `${added}명 추가했어요. ${failedRows.length}명은 확인이 필요해요.` : `${added}명 추가했어요.`);
      } else {
        onNotify('추가하지 못했어요. 줄마다 사유를 확인해 주세요.', 'error');
      }
      await load(true);
      if (!active.current) return;
      if (added > 0) onChanged?.();
      // 프로필 사진 · 팔로워는 뒤에서 받아 온다. 잠시 뒤 한두 번 다시 읽어 채운다.
      if (added > 0) {
        refreshTimers.current.forEach(timer => window.clearTimeout(timer));
        refreshTimers.current = [4000, 12000].map(delay => window.setTimeout(() => void load(true), delay));
      }
    } catch {
      onNotify('추가하지 못했어요. 잠시 후 다시 시도해 주세요.', 'error');
    } finally {
      setAdding(false);
    }
  };

  const remove = async (row: Row) => {
    if (confirmRemove !== row.collabId) {
      setConfirmRemove(row.collabId);
      return;
    }
    setRemoving(row.collabId);
    try {
      const res = await fetch(`/api/campaign-influencers?collabId=${encodeURIComponent(row.collabId)}`, {
        method: 'DELETE',
        headers: await headers(),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json?.error || '삭제하지 못했어요.', 'error');
        return;
      }
      onNotify(`@${row.handle} 님을 삭제했어요.`);
      ++pendingLoad.current;
      setLoading(false);
      setRows((prev) => prev.filter((r) => r.collabId !== row.collabId));
      onChanged?.();
    } catch {
      onNotify('삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', 'error');
    } finally {
      setRemoving('');
      setConfirmRemove('');
    }
  };

  const copyLink = async (row: Row, stage: { key: string; label: string }) => {
    const token = row.links?.[stage.key];
    if (!token) return;
    const ok = await copyText(linkUrl(token, stage.key));
    onNotify(ok ? `@${row.handle} ${stage.label} 링크를 복사했어요.` : '복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.', ok ? 'success' : 'error');
  };

  const rotateLink = async (row: Row, stage: { key: string; label: string }) => {
    const key = `${row.collabId}:${stage.key}`;
    if (rotating) return;
    setRotating(key);
    try {
      const res = await fetch('/api/campaign-influencers', {
        method: 'POST',
        headers: await headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'rotate_link', collabId: row.collabId, stage: stage.key }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.token) {
        onNotify(json?.error || '링크를 새로 만들지 못했어요.', 'error');
        return;
      }
      ++pendingLoad.current;
      setLoading(false);
      setRows((prev) => prev.map((r) => (r.collabId === row.collabId ? { ...r, links: { ...(r.links || {}), [stage.key]: json.token } } : r)));
      onNotify(`${stage.label} 링크를 새로 만들었어요. 예전 링크는 이제 열리지 않아요.`);
    } catch {
      onNotify('링크를 새로 만들지 못했어요.', 'error');
    } finally {
      setRotating('');
    }
  };

  const totalFee = rows.reduce((sum, r) => sum + (r.fee || 0), 0);

  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-5 md:p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-lg font-black text-slate-900">{`인플루언서 ${rows.length}명`}</h3>
          <p className="text-xs text-slate-500 font-medium mt-1">
            인스타그램 프로필 링크 · 이름 · 단가를 넣어 추가해 주세요. 픽스폴리오에 가입하지 않아도 진행할 수 있어요.
          </p>
        </div>
        {totalFee > 0 && (
          <div className="text-right shrink-0">
            <p className="text-[12px] font-black text-slate-400">단가 합계</p>
            <p className="text-sm font-black text-slate-900">{formatKoreanWon(totalFee)}</p>
          </div>
        )}
      </div>

      <form onSubmit={add} className="space-y-2">
        {entries.map((entry, idx) => (
          <div key={entry.key}>
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <input
                type="text"
                inputMode="url"
                value={entry.url}
                onChange={(e) => patchEntry(entry.key, { url: e.target.value.slice(0, 300) })}
                onPaste={(e) => pasteInto(entry.key, e)}
                placeholder="인스타 프로필 링크"
                aria-label="인스타그램 프로필 링크"
                className={`min-w-0 border rounded-xl px-4 py-3 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 ${entry.error ? 'border-red-300' : 'border-slate-200'}`}
              />
              <input
                type="text"
                value={entry.name}
                onChange={(e) => patchEntry(entry.key, { name: e.target.value.slice(0, 30) })}
                placeholder="이름"
                aria-label="이름"
                className="min-w-0 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <div className="relative min-w-0">
                <input
                  type="text"
                  inputMode="numeric"
                  value={entry.fee}
                  onChange={(e) => patchEntry(entry.key, { fee: formatNumberWithCommas(digitsOnly(e.target.value).slice(0, 10)) })}
                  placeholder="단가"
                  aria-label="단가"
                  className="w-full border border-slate-200 rounded-xl pl-4 pr-8 py-3 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">원</span>
              </div>
              <button
                type="button"
                onClick={() => setEntries((prev) => (prev.length > 1 ? prev.filter((x) => x.key !== entry.key) : [blankEntry()]))}
                aria-label={`${idx + 1}번째 줄 지우기`}
                className="whitespace-nowrap w-11 h-11 sm:h-auto rounded-xl border border-slate-200 text-slate-400 hover:text-slate-700 hover:border-slate-400 text-lg font-black justify-self-end sm:justify-self-auto"
              >
                ×
              </button>
            </div>
            {entry.error && <p className="text-[12.5px] font-bold text-red-600 mt-1 pl-1">{entry.error}</p>}
          </div>
        ))}
        <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setEntries((prev) => (prev.length >= 50 ? prev : [...prev, blankEntry()]))}
              className="text-xs font-black text-blue-600 hover:underline whitespace-nowrap"
            >
              + 인원 추가
            </button>

          </div>
          <button
            type="submit"
            disabled={adding}
            className="px-5 py-3 rounded-xl bg-slate-900 text-white text-sm font-black whitespace-nowrap disabled:opacity-50"
          >
            {adding
              ? '추가 중...'
              : entries.filter((x) => x.url.trim()).length > 1
                ? `${entries.filter((x) => x.url.trim()).length}명 추가`
                : '추가'}
          </button>
        </div>
      </form>

      <div className="mt-5">
        {loading ? (
          <p className="text-sm text-slate-400 font-bold text-center py-8">불러오는 중...</p>
        ) : error ? (
          <div role="alert" className="py-6 text-center text-sm text-red-600">
            <p>{error}</p>
            <button type="button" onClick={() => void load()} className="mt-2 font-bold">다시 시도</button>
          </div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-400 font-bold text-center py-8">아직 추가한 인플루언서가 없어요</p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
            {rows.map((row) => {
              const hasStats = typeof row.followers === 'number';
              const linksOpen = openLinks === row.collabId;
              const confirming = confirmRemove === row.collabId;
              return (
                <li key={row.collabId} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col">
                  {/* 머리: 프로필 사진 · 아이디 · 이름 */}
                  <div className="flex items-center gap-3">
                    {row.profileImage ? (
                      <img src={row.profileImage} alt="" className="w-14 h-14 rounded-full object-cover bg-slate-100 shrink-0 ring-2 ring-slate-100" />
                    ) : (
                      <span className="w-14 h-14 rounded-full bg-slate-100 shrink-0 flex items-center justify-center text-lg font-black text-slate-400">
                        {(row.handle || '?').slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <a
                        href={row.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-base font-black text-slate-900 truncate hover:text-blue-600"
                      >
                        {`@${row.handle}`}
                      </a>
                      <p className="text-sm font-bold text-slate-500 truncate">{row.name || '이름 없음'}</p>
                      {row.viaListup && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-600 text-[11px] font-black">픽스폴리오 리스트업 · 픽스폴리오 정산</span>
                      )}
                    </div>
                  </div>

                  {/* 팔로워 · 팔로잉 */}
                  {hasStats ? (
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                        <p className="text-[12.5px] font-bold text-slate-400">팔로워</p>
                        <p className="text-lg font-black text-slate-900 leading-tight mt-0.5">{formatCountKo(row.followers as number)}</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                        <p className="text-[12.5px] font-bold text-slate-400">팔로잉</p>
                        <p className="text-lg font-black text-slate-900 leading-tight mt-0.5">
                          {typeof row.follows === 'number' ? formatCountKo(row.follows) : '-'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="mt-4 rounded-xl bg-slate-50 px-3 min-h-[62px] flex items-center justify-center text-xs font-bold text-slate-400 text-center"
                      title={
                        row.lookupStatus === 'unavailable:no_link' ? '조회용 메타 연동이 없거나 만료됐어요'
                          : row.lookupStatus === 'unavailable:no_ig_account' ? '조회용 연동에 인스타 비즈니스 계정이 연결된 페이지가 없어요'
                          : String(row.lookupStatus || '').startsWith('unavailable') ? '메타 응답 오류' : undefined
                      }
                    >
                      {row.lookupStatus === 'not_professional'
                        ? '개인 계정이라 팔로워를 불러올 수 없어요'
                        : String(row.lookupStatus || '').startsWith('unavailable')
                          ? '프로필을 아직 불러오지 못했어요'
                          : '프로필 불러오는 중'}
                    </div>
                  )}

                  {/* 최근 게시물 3개 썸네일(등록 시점). 누르면 게시물로 간다. */}
                  {(row.recentMedia || []).length > 0 && (
                    <div className="mt-2 grid grid-cols-3 gap-1.5">
                      {(row.recentMedia || []).slice(0, 3).map((m, k) => {
                        return (
                          <a
                            key={m.permalink || k}
                            href={m.permalink || row.profileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="relative block rounded-lg overflow-hidden bg-slate-100 group"
                          >
                            {/* 세 칸 모두 같은 크기(4:5)로 맞추고 가운데를 보여 준다. 원래 비율대로 두면 릴스 · 피드 · 정사각형이 섞여 높이가 들쭉날쭉했다. */}
                            {m.imageUrl ? (
                              <img src={m.imageUrl} alt="" loading="lazy" className="block w-full aspect-[4/5] object-cover group-hover:opacity-90 transition-opacity" />
                            ) : (
                              <span className="w-full aspect-[4/5] flex items-center justify-center text-slate-300 text-lg">{m.type === 'VIDEO' ? '▶' : '▣'}</span>
                            )}
                            {/* 반응 수치(콘텐츠 랭킹과 같은 자리 · 모양). 받지 못한 값은 빼고 그린다. */}
                            {(m.views != null || m.likes != null || m.comments != null) && (
                              <ReelStats size="sm" views={m.views} likes={m.likes} likesHidden={m.likes == null} comments={m.comments} />
                            )}
                          </a>
                        );
                      })}
                    </div>
                  )}

                  {/* 진행 단계 · 단가 */}
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-black whitespace-nowrap">{stageText(row)}</span>
                    <span className="text-sm font-black text-slate-900 whitespace-nowrap">
                      {row.fee > 0 ? formatKoreanWon(row.fee) : <span className="text-slate-400 font-bold">단가 미정</span>}
                    </span>
                  </div>

                  {/* 단계별 입력 링크. 인플루언서 · 고객사에게 그대로 보내면 가입 없이 그 단계를 채운다. */}
                  {linksOpen && row.links && (
                    <div className="mt-3 space-y-1.5">
                      {LINK_ORDER.filter((st) => row.links?.[st.key]).map((st) => (
                        <div key={st.key} className="flex items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50/60 px-2.5 py-1.5">
                          <span className="text-xs font-black text-slate-700 flex-1 min-w-0 truncate">{`${st.label} 링크`}</span>
                          <button
                            type="button"
                            onClick={() => void copyLink(row, st)}
                            className="px-2 py-1 rounded-md bg-slate-900 text-white text-[12.5px] font-black"
                          >
                            복사
                          </button>
                          <button
                            type="button"
                            onClick={() => void rotateLink(row, st)}
                            disabled={rotating === `${row.collabId}:${st.key}`}
                            title="예전 링크를 막고 새 링크를 만들어요"
                            className="px-1.5 py-1 rounded-md text-[12.5px] font-black text-slate-400 hover:text-slate-700 disabled:opacity-50"
                          >
                            새로 만들기
                          </button>
                        </div>
                      ))}
                      <p className="text-[12.5px] text-slate-400 font-medium leading-relaxed">
                        링크를 받은 사람은 가입 없이 바로 입력 · 피드백 · 승인을 할 수 있어요. 잘못 보냈다면 새로 만들기를 눌러 예전 링크를 막아 주세요.
                      </p>
                    </div>
                  )}

                  {/* 버튼 */}
                  <div className="mt-auto pt-4 grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOpenLinks(linksOpen ? '' : row.collabId)}
                      disabled={!row.links || Object.keys(row.links).length === 0}
                      className={`py-2 rounded-lg text-xs font-black border transition-colors disabled:opacity-40 ${
                        linksOpen ? 'bg-slate-900 border-slate-900 text-white' : 'border-slate-200 text-slate-600 hover:border-slate-400'
                      }`}
                    >
                      단계별 링크
                    </button>
                    <button
                      type="button"
                      onClick={onOpenProgress}
                      disabled={!onOpenProgress}
                      className="py-2 rounded-lg border border-slate-200 text-xs font-black text-slate-600 hover:border-slate-400 disabled:opacity-40"
                    >
                      진행 보기
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(row)}
                      onBlur={() => setConfirmRemove((v) => (v === row.collabId ? '' : v))}
                      disabled={removing === row.collabId}
                      className={`py-2 rounded-lg text-xs font-black border transition-colors disabled:opacity-50 ${
                        confirming ? 'bg-red-600 border-red-600 text-white' : 'border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200'
                      }`}
                    >
                      {confirming ? '한 번 더 누르면 삭제' : '삭제'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export default CampaignInfluencerAdder;
