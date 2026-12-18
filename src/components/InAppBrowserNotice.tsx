import React, { useEffect, useState } from 'react';
import { externalBrowserUrl, isAccountPath, isEscapableInApp, maybeEscapeInAppBrowser } from '../utils/inAppEscape';

/**
 * 인앱 브라우저에서 계정 화면을 열었을 때의 안내.
 *
 * 처음 열렸을 때 바깥 브라우저로 한 번 넘겨 보고(maybeEscapeInAppBrowser), 그래도 여기
 * 남아 있으면(iOS 인스타그램이 넘기기를 막은 경우 등) 위에 "사파리로 열기" 띠를 둔다.
 * 화면 안에서 주소만 바뀌는 이동(pushState)도 따라가도록 주소를 가볍게 지켜본다.
 */
const InAppBrowserNotice: React.FC = () => {
  const [path, setPath] = useState(() => window.location.pathname);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!isEscapableInApp()) return;
    const check = () => {
      if (window.location.pathname !== path) setPath(window.location.pathname);
    };
    const timer = window.setInterval(check, 800);
    window.addEventListener('popstate', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('popstate', check);
    };
  }, [path]);

  // 바깥으로 넘기는 건 처음 열렸을 때만 한다. 화면 안에서 옮겨 다닐 때(로그인 직후
  // 대시보드로 가는 등) 넘기면 이 브라우저에만 있는 로그인이 끊긴다 — 그때는 띠만 보인다.
  useEffect(() => {
    maybeEscapeInAppBrowser();
  }, []);

  if (hidden || !isEscapableInApp() || !isAccountPath(path)) return null;

  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isInstagram = /Instagram/i.test(ua);
  const href = externalBrowserUrl();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      alert('주소를 복사했어요. 사파리(또는 크롬)에 붙여넣어 열어 주세요.');
    } catch {
      prompt('이 주소를 복사해 사파리(또는 크롬)에서 열어 주세요.', window.location.href);
    }
  };

  return (
    <div className="fixed top-0 inset-x-0 z-[2147483000] bg-slate-900 text-white px-4 py-3 pt-[calc(12px+env(safe-area-inset-top,0px))] shadow-lg">
      <p className="text-[13px] font-bold leading-snug">
        앱 안 브라우저에서는 글자 입력이 안 될 수 있어요. {isIos ? '사파리' : '크롬'}에서 열어 주세요.
      </p>
      {isInstagram && (
        <p className="mt-1 text-[12px] text-white/80 leading-snug">
          오른쪽 위 <b className="text-white">···</b> 버튼 → <b className="text-white">외부 브라우저에서 열기</b>를 눌러 주세요.
        </p>
      )}
      <div className="mt-2 flex gap-2">
        {href && (
          <a href={href} className="h-9 px-4 rounded-lg bg-white text-slate-900 text-xs font-black inline-flex items-center">
            {isIos ? '사파리로 열기' : '브라우저로 열기'}
          </a>
        )}
        <button onClick={copy} className="h-9 px-4 rounded-lg bg-white/15 text-white text-xs font-black">
          주소 복사
        </button>
        <button onClick={() => setHidden(true)} className="ml-auto h-9 px-3 text-white/60 text-xs font-bold">
          닫기
        </button>
      </div>
    </div>
  );
};

export default InAppBrowserNotice;
