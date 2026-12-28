import React from 'react';
import { Menu } from 'lucide-react';

/** 쇼핑몰 운영실 화면 공통 틀 — 위 제목 줄(모바일 메뉴 버튼 포함)과 본문 폭. */
export const OpsPage: React.FC<{
  title: string;
  sub?: string;
  onOpenMenu?: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, sub, onOpenMenu, actions, children }) => (
  <main className="w-full animate-in fade-in duration-300">
    <div className="border-b border-slate-200 bg-white">
    <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center justify-between px-4 md:h-16 md:px-8">
      <h1 className="text-[15px] md:text-base font-semibold text-slate-900">{title}</h1>
      <div className="flex items-center gap-2">
        {actions}
        {onOpenMenu && (
          <button onClick={onOpenMenu} className="p-1.5 text-slate-700 md:hidden" aria-label="메뉴">
            <Menu className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
    </div>
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-8 md:py-8 space-y-5">
      {sub && <p className="text-sm text-slate-500">{sub}</p>}
      {children}
    </div>
  </main>
);

/** 돌고 있는 AI 작업 · 실패한 작업 알림 줄. */
export const JobStrip: React.FC<{
  jobs: { id: number; kind: string; status: string }[];
  failed: { id: number; kind: string; error: string }[];
  labels: Record<string, string>;
  onDismiss: () => void;
}> = ({ jobs, failed, labels, onDismiss }) => {
  if (!jobs.length && !failed.length) return null;
  return (
    <div className="space-y-2">
      {jobs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-900" role="status">
          <span className="h-2 w-2 animate-pulse rounded-full bg-blue-600" aria-hidden />
          <span className="font-semibold">AI가 일하는 중</span>
          <span className="text-blue-800/80">
            {jobs.map((j) => `${labels[j.kind] || j.kind}${j.status === 'queued' ? '(대기)' : ''}`).join(', ')} · 끝나면 승인함에 올라와요
          </span>
        </div>
      )}
      {failed.length > 0 && (
        <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900" role="alert">
          <div className="space-y-0.5">
            {failed.map((f) => <p key={f.id}><span className="font-semibold">{labels[f.kind] || f.kind}</span> · {f.error || '처리하지 못했어요.'}</p>)}
          </div>
          <button onClick={onDismiss} className="text-xs font-medium text-red-800 underline">닫기</button>
        </div>
      )}
    </div>
  );
};

export const Card: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <section className={`rounded-2xl border border-slate-200 bg-white p-5 md:p-6 ${className}`}>{children}</section>
);

export const Stat: React.FC<{ label: string; value: string; note?: string; tone?: 'plain' | 'dark' }> = ({ label, value, note, tone = 'plain' }) => (
  <div className={`flex flex-col gap-1 rounded-xl p-4 ${tone === 'dark' ? 'bg-slate-900 text-white' : 'bg-slate-50'}`}>
    <span className={`text-xs ${tone === 'dark' ? 'text-slate-300' : 'text-slate-500'}`}>{label}</span>
    <strong className="text-xl md:text-2xl font-bold tracking-tight">{value}</strong>
    {note && <span className={`text-xs ${tone === 'dark' ? 'text-slate-300' : 'text-slate-500'}`}>{note}</span>}
  </div>
);

export const PrimaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className = '', ...p }) => (
  <button
    {...p}
    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 ${className}`}
  />
);

export const GhostButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className = '', ...p }) => (
  <button
    {...p}
    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 hover:border-slate-300 disabled:text-slate-400 ${className}`}
  />
);
