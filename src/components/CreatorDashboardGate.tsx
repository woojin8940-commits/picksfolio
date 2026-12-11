import React, { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import AuthLoadingScreen from './AuthLoadingScreen';
import CreatorApplicationGate from './CreatorApplicationGate';
import { affiliateStoreService } from '../services/affiliateStoreService';

/**
 * 크리에이터 대시보드 입구.
 *
 * 새로 들어온 크리에이터는 크리에이터 지원서를 내고 운영자 승인을 받은 뒤에 대시보드를
 * 쓸 수 있다(비즈니스 가입 승인과 같은 흐름). 승인 전에는 대시보드 대신 지원서 · 심사 중 ·
 * 반려 화면만 보여 준다. 기존 계정(legacy)은 이미 승인돼 있어 그대로 들어간다.
 *
 * 승인 상태를 못 읽으면(일시적인 오류) 막지 않고 대시보드를 연다. 자동 디엠 ·
 * 어필리에이트는 서버가 따로 승인을 확인하므로 그 기능은 여전히 막혀 있다.
 */

interface Props {
  userName: string;
  onLogout: () => void;
  /** 담당자 계정처럼 승인과 상관없이 들어가야 하는 경우. */
  bypass?: boolean;
  children: React.ReactNode;
}

type GateState = 'loading' | 'approved' | 'blocked';

const CreatorDashboardGate: React.FC<Props> = ({ userName, onLogout, bypass, children }) => {
  const [state, setState] = useState<GateState>(bypass ? 'approved' : 'loading');

  useEffect(() => {
    if (bypass) { setState('approved'); return; }
    let alive = true;
    affiliateStoreService.creatorAccess().then(res => {
      if (!alive) return;
      if (res.error || !res.access) { setState('approved'); return; }
      setState(res.access.approved ? 'approved' : 'blocked');
    });
    return () => { alive = false; };
  }, [userName, bypass]);

  if (state === 'loading') return <AuthLoadingScreen />;
  if (state === 'approved') return <>{children}</>;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between">
          <span className="text-base font-black text-slate-900">픽스폴리오</span>
          <button
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-900"
          >
            <LogOut className="w-4 h-4" /> 로그아웃
          </button>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6 md:py-10">
        <CreatorApplicationGate
          feature="픽스폴리오"
          userName={userName}
          returnView="dashboard"
          onAccess={access => { if (access.approved) setState('approved'); }}
        />
      </main>
    </div>
  );
};

export default CreatorDashboardGate;
