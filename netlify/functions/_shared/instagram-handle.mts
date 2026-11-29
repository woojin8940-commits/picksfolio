/**
 * 인스타그램 프로필 링크 → 아이디.
 *
 * 받는 모양: https://www.instagram.com/abc_def/ · instagram.com/abc.def?igsh=… · @abc · abc
 * 게시물 · 릴스 · 스토리 주소(/p/, /reel/, /stories/)는 프로필이 아니므로 받지 않는다.
 * 아이디 규칙(영문 소문자 · 숫자 · 마침표 · 밑줄, 30자 이하)에 맞지 않으면 빈 값.
 */
const RESERVED = new Set(["p", "reel", "reels", "stories", "explore", "accounts", "tv", "direct", "s"]);

export function instagramHandleFrom(raw: unknown): string {
  let text = String(raw ?? "").trim();
  if (!text) return "";
  if (/instagram\.com/i.test(text)) {
    try {
      const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
      if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return "";
      const first = url.pathname.split("/").filter(Boolean)[0] || "";
      if (RESERVED.has(first.toLowerCase())) return "";
      text = first;
    } catch {
      return "";
    }
  }
  const handle = text.replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(handle) && !/^\.|\.$|\.\./.test(handle) ? handle : "";
}

export const instagramProfileUrl = (handle: string) => (handle ? `https://www.instagram.com/${handle}/` : "");

/** 회원이 아닌 인플루언서의 협업 자리 이름. */
export const externalCreatorUsername = (handle: string) => `ig:${handle}`;
export const isExternalCreator = (username: unknown) => String(username || "").startsWith("ig:");
