/**
 * 앱 세션. 로그인은 웹(WebView)에서 하고, 웹이 로그인한 계정과 Supabase 토큰을
 * 브리지(PicksFolioNative.setSession)로 넘겨준다. 네이티브 화면은 이 토큰으로 API 를 부른다.
 *
 * 토큰은 메모리에만 둔다(기기 저장소에 남기지 않는다). 앱을 다시 열면 웹이 세션을 복원하면서
 * 다시 넘겨준다.
 */
export type Session = {
  username: string;
  userType: 'influencer' | 'business' | '';
  accessToken: string;
};

const EMPTY: Session = { username: '', userType: '', accessToken: '' };

let current: Session = EMPTY;
/** 웹이 아직 한 번도 세션을 보내지 않았으면 false(로딩 중). */
let known = false;
const listeners = new Set<(s: Session, known: boolean) => void>();
let waiters: ((s: Session) => void)[] = [];
let requester: (() => void) | null = null;

export function getSession(): Session {
  return current;
}

export function isSessionKnown(): boolean {
  return known;
}

export function setSession(next: Session): void {
  current = next;
  known = true;
  listeners.forEach((l) => l(current, known));
  const w = waiters;
  waiters = [];
  w.forEach((resolve) => resolve(current));
}

export function subscribeSession(fn: (s: Session, known: boolean) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** WebView 가 웹에 "세션 다시 보내 줘"를 요청하는 함수를 등록한다. */
export function setSessionRequester(fn: (() => void) | null): void {
  requester = fn;
}

/**
 * 웹에 새 세션(갱신된 토큰)을 요청하고 받을 때까지 기다린다. 웹이 답하지 않으면
 * 지금 가진 세션을 그대로 돌려준다.
 */
export function refreshSession(timeoutMs = 4000): Promise<Session> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiters = waiters.filter((w) => w !== done);
      resolve(current);
    }, timeoutMs);
    const done = (s: Session) => {
      clearTimeout(timer);
      resolve(s);
    };
    waiters.push(done);
    requester?.();
  });
}
