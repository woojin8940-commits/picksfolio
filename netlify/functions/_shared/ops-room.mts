/**
 * 쇼핑몰 운영실 공개 여부 · 테스트 계정 · 채널 정의.
 *
 * 서버는 이 파일만 본다. 화면은 src/utils/featureFlags.ts 의 OPS_ROOM_OPEN 을 본다 —
 * 공개 여부를 바꿀 때는 두 곳을 함께 고친다.
 */
export const OPS_ROOM_OPEN = false;

export const OPS_ROOM_TESTERS: ReadonlySet<string> = new Set<string>(["inplace"]);

const norm = (u: string | null | undefined) => String(u || "").trim().toLowerCase().replace(/^biz\//, "");

export const canUseOpsRoom = (username: string | null | undefined) =>
  OPS_ROOM_OPEN || OPS_ROOM_TESTERS.has(norm(username));

export type OpsChannel = "musinsa" | "ably" | "zigzag" | "cafe24";
export type OpsMethod = "login" | "api_key" | "oauth";

/**
 * 채널마다 연결 방식. ready=false 인 채널은 화면에 "준비 중"으로만 보이고 연결을 받지 않는다.
 *   - 무신사 · 에이블리: 판매자 로그인(공개 판매자 API 를 찾지 못했다).
 *   - 지그재그: 파트너센터 → 스토어 정보 관리 → 상품/주문 API 에서 발급한 Access Key.
 *   - 카페24: 픽스폴리오 카페24 앱(OAuth). 쇼핑몰 아이디만 받고 카페24 동의 화면으로 보낸다
 *     (_shared/ops-cafe24.mts). 비밀 값은 이 표가 아니라 cafe24_connections 에 암호화돼 있다.
 */
export const OPS_CHANNELS: Record<OpsChannel, { label: string; method: OpsMethod; ready: boolean }> = {
  musinsa: { label: "무신사", method: "login", ready: true },
  ably: { label: "에이블리", method: "login", ready: true },
  zigzag: { label: "지그재그", method: "api_key", ready: true },
  cafe24: { label: "카페24 자사몰", method: "oauth", ready: true },
};

export const isOpsChannel = (v: unknown): v is OpsChannel =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(OPS_CHANNELS, v);
