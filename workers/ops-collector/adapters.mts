/**
 * 채널 어댑터 — 채널마다 "로그인 → 매출 · 정산 화면 → 숫자만 읽기" 를 맡는다.
 *
 * 아직 implemented=false 다. 무신사 파트너스 · 에이블리 셀러스 · 지그재그 파트너센터의 실제
 * 화면 구조(로그인 주소, 매출 표의 칸, 2단계 인증 방식)를 실제 판매자 계정으로 확인한 뒤에
 * 채운다. 확인하지 않은 주소나 선택자를 추측해 넣지 않는다.
 *
 * 채울 때 지킬 것
 *   - 브라우저는 Playwright(헤드리스 Chromium)를 쓴다. 세션(쿠키)은 연결마다 따로 두고 재사용한다.
 *   - 보안문자 · 문자 인증 화면이 보이면 AdapterError("CAPTCHA" | "SMS_AUTH", reauth=true)로 멈춘다.
 *   - 로그인 실패는 AdapterError("LOGIN_FAILED", reauth=true).
 *   - 돌려주는 값은 SalesRow 뿐. 구매자 정보가 들어간 칸은 읽지 않는다.
 */

export type SalesRow = {
  saleDate: string; // YYYY-MM-DD
  productKey: string;
  productName: string;
  quantity: number;
  grossAmount: number;
  feeAmount: number;
  refundAmount: number;
};

export class AdapterError extends Error {
  code: string;
  reauth: boolean;
  constructor(code: string, reauth = false) {
    super(`adapter ${code}`);
    this.code = code;
    this.reauth = reauth;
  }
}

export type Adapter = {
  implemented: boolean;
  collect: (secret: Record<string, string>, opts: { days: number }) => Promise<SalesRow[]>;
};

const notYet: Adapter = {
  implemented: false,
  collect: async () => {
    throw new AdapterError("NOT_IMPLEMENTED");
  },
};

export const adapters: Record<string, Adapter> = {
  musinsa: notYet, // 판매자 로그인
  ably: notYet, // 판매자 로그인
  zigzag: notYet, // 파트너센터 상품/주문 API Access Key
};
