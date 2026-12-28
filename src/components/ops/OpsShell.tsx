import React from 'react';
import { Menu } from 'lucide-react';

/** 쇼핑몰 운영실 화면 공통 틀 — 위 제목 줄(모바일 메뉴 버튼 포함)과 본문 폭. */
export const OpsPage: React.FC<{
  title: string;
  sub?: string;
  onOpenMenu?: () => void;
  sample?: boolean;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, sub, onOpenMenu, sample, actions, children }) => (
  <main className="w-full animate-in fade-in duration-300">
    <div className="h-14 md:h-16 flex items-center justify-between border-b border-slate-200 bg-white px-4 md:px-10">
      <h1 className="text-[15px] md:text-base font-semibold text-slate-900">{title}</h1>
      <div className="flex items-center gap-2">
        {sample && <SampleBadge />}
        {actions}
        {onOpenMenu && (
          <button onClick={onOpenMenu} className="p-1.5 text-slate-700 md:hidden" aria-label="메뉴">
            <Menu className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
    <div className="w-full max-w-[1280px] px-4 py-6 md:px-8 md:py-8 space-y-5">
      {sub && <p className="text-sm text-slate-500">{sub}</p>}
      {children}
    </div>
  </main>
);

export const SampleBadge: React.FC<{ label?: string }> = ({ label = '예시 화면 · 기능 연결 전' }) => (
  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">{label}</span>
);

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
