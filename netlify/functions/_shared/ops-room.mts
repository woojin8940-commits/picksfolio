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
export type OpsMethod = "api_key" | "oauth";

/**
 * 채널마다 연결 방식. ready=false 인 채널은 화면에 "준비 중"으로 보이고 연결을 받지 않는다.
 *
 *   - 카페24: 픽스폴리오 카페24 앱(OAuth). 쇼핑몰 아이디만 받고 카페24 동의 화면으로 보낸다
 *     (_shared/ops-cafe24.mts). 마켓플러스를 쓰는 몰은 무신사 · 에이블리 · 지그재그 주문도 여기로 들어온다.
 *   - 무신사: 파트너센터 > 업체정보 > API 연동 정보의 API 인증키. 단 무신사는 몰마다 "API 대행사"를
 *     하나만 지정하게 하므로, 픽스폴리오가 대행사 목록에 올라가야 쓸 수 있다(무신사와 협의 필요).
 *   - 에이블리: 셀러스 > 셀러 정보 > 기본정보 > 계정 정보의 API Token(셀러스 입점 몰만).
 *   - 지그재그: 카카오스타일 파트너센터에서 매장마다 발급하는 Access Key · Secret Key.
 *   세 곳 모두 API 문서를 아직 받지 못해 수집기가 비어 있다(_shared/ops-market-api.mts).
 *   그래도 키는 지금 받아 암호화해 둔다 — 문서를 받아 어댑터를 채우는 날, 대표가 다시 들어오지
 *   않아도 수집이 시작되게. 그전까지 화면은 "연결됨 · 수집 준비 중"으로 솔직하게 보인다.
 *   비밀번호(로그인 대행)는 받지 않는다.
 */
export const OPS_CHANNELS: Record<OpsChannel, { label: string; method: OpsMethod; ready: boolean; secretKey?: boolean }> = {
  cafe24: { label: "카페24 자사몰", method: "oauth", ready: true },
  musinsa: { label: "무신사", method: "api_key", ready: true },
  ably: { label: "에이블리", method: "api_key", ready: true },
  zigzag: { label: "지그재그", method: "api_key", ready: true, secretKey: true },
};

export const isOpsChannel = (v: unknown): v is OpsChannel =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(OPS_CHANNELS, v);
