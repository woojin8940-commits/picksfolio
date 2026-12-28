/**
 * 쇼핑몰 운영실 — 무신사 · 에이블리 · 지그재그 판매자 API 수집 틀.
 *
 * 세 곳 모두 판매자용 API 가 있다는 것은 연동 솔루션들의 안내로 확인했다.
 *   - 무신사: 파트너센터 > 업체정보 > API 연동 정보 > API 인증키. 몰마다 "API 대행사"를 하나만 지정한다.
 *   - 에이블리: 셀러스 > 셀러 정보 > 기본정보 > 계정 정보 > API Token(셀러스 입점 몰만).
 *   - 지그재그: 카카오스타일 파트너센터에서 매장마다 발급하는 Access Key · Secret Key.
 * 하지만 주소 · 요청 형식 · 응답 필드를 적은 공개 문서는 찾지 못했다. 그래서 아래 어댑터는 모두
 * ready=false 이고, 주소를 지어내지 않는다. 문서를 받으면 어댑터 하나만 채우면 된다 —
 * 저장(매출 · 문의), 중복 방지, 일정 실행은 여기서 이미 한다.
 *
 * 매출 줄은 상품 키 앞에 'api:' 를 붙인다(카페24 마켓플러스 경로는 'c24:'). 직접 수집이 한 번이라도
 * 성공하면 카페24 경로는 그 채널 주문을 건너뛴다(_shared/ops-cafe24.mts collectCafe24Sales).
 *
 * 규칙: 키 · 응답 원문 · 구매자 정보는 로그에 남기지 않고 저장하지도 않는다.
 */
import type { getDatabase } from "@picks/netlify-database";
import { decryptStoredOpsSecret } from "./ops-credentials.mts";

type Db = ReturnType<typeof getDatabase>;
export type MarketChannel = "musinsa" | "ably" | "zigzag";

/** 어댑터가 돌려주는 주문 품목 한 줄(구매자 정보 없음). */
export type MarketOrderLine = {
  orderedAt: Date;
  productKey: string;
  productName: string;
  quantity: number;
  amount: number;      // 실결제액(원)
  fee: number;         // 채널 수수료(원). 모르면 0
  refunded: boolean;   // 취소 · 반품 완료
};

/** 어댑터가 돌려주는 문의 한 건(작성자 정보 없음). */
export type MarketInquiry = {
  externalId: string;
  productName: string;
  title: string;
  body: string;
  askedAt: Date | null;
};

export type MarketSecret = { apiKey: string; secretKey?: string };

export interface MarketAdapter {
  channel: MarketChannel;
  /** 문서를 받아 주소 · 형식을 채운 뒤에만 true. */
  ready: boolean;
  /** 아직 무엇이 필요한지(화면 · 로그용). */
  missing: string;
  fetchOrders(secret: MarketSecret, from: Date, to: Date): Promise<MarketOrderLine[]>;
  fetchInquiries(secret: MarketSecret, from: Date, to: Date): Promise<MarketInquiry[]>;
}

export class MarketApiError extends Error {
  constructor(public code: "NOT_READY" | "AUTH" | "RATE" | "FAILED", message: string = code) { super(message); }
}

const notReady = (channel: MarketChannel, missing: string): MarketAdapter => ({
  channel,
  ready: false,
  missing,
  fetchOrders: async () => { throw new MarketApiError("NOT_READY"); },
  fetchInquiries: async () => { throw new MarketApiError("NOT_READY"); },
});

export const MARKET_ADAPTERS: Record<MarketChannel, MarketAdapter> = {
  musinsa: notReady("musinsa", "무신사 파트너 API 문서와 픽스폴리오의 'API 대행사' 등록"),
  ably: notReady("ably", "에이블리 셀러스 API 문서(주소 · 인증 헤더 · 주문 · 문의 응답 형식)"),
  zigzag: notReady("zigzag", "카카오스타일 파트너센터 API 문서(Access Key · Secret Key 서명 방식)"),
};

const kstDate = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);

/**
 * 연결 하나를 수집한다: 최근 days 일 주문을 날짜 × 상품으로 묶어 덮어쓰고, 새 문의를 넣는다.
 * 반환값은 새로 들어온 문의 수(답변 초안을 맡길지 정하는 데 쓴다).
 */
export async function collectMarketConnection(
  db: Db, conn: { id: number; business: string; channel: MarketChannel; secretEnc: string }, days = 3,
): Promise<{ rows: number; newInquiries: number }> {
  const adapter = MARKET_ADAPTERS[conn.channel];
  if (!adapter?.ready) throw new MarketApiError("NOT_READY");
  let secret: MarketSecret;
  try {
    secret = JSON.parse(decryptStoredOpsSecret(conn.secretEnc)) as MarketSecret;
  } catch {
    throw new MarketApiError("AUTH", "secret unreadable");
  }
  const to = new Date();
  const from = new Date(to.getTime() - (Math.max(1, days) - 1) * 86_400_000);

  const lines = await adapter.fetchOrders(secret, from, to);
  const agg = new Map<string, { name: string; quantity: number; gross: number; fee: number; refund: number }>();
  for (const l of lines) {
    const k = `${kstDate(l.orderedAt)}|api:${clip(l.productKey, 96)}`;
    const d = agg.get(k) || { name: clip(l.productName, 200), quantity: 0, gross: 0, fee: 0, refund: 0 };
    d.quantity += Math.max(0, Math.trunc(l.quantity));
    d.gross += Math.max(0, Math.round(l.amount));
    d.fee += Math.max(0, Math.round(l.fee));
    if (l.refunded) d.refund += Math.max(0, Math.round(l.amount));
    agg.set(k, d);
  }
  await db.sql`
    DELETE FROM ops_sales_daily
    WHERE business_username = ${conn.business} AND channel = ${conn.channel}
      AND product_key LIKE 'api:%' AND sale_date BETWEEN ${kstDate(from)} AND ${kstDate(to)}
  `;
  for (const [k, d] of agg) {
    const [date, key] = k.split("|");
    await db.sql`
      INSERT INTO ops_sales_daily (business_username, channel, sale_date, product_key, product_name, quantity, gross_amount, fee_amount, refund_amount)
      VALUES (${conn.business}, ${conn.channel}, ${date}, ${key}, ${d.name}, ${d.quantity}, ${d.gross}, ${d.fee}, ${d.refund})
      ON CONFLICT (business_username, channel, sale_date, product_key) DO UPDATE SET
        product_name = EXCLUDED.product_name, quantity = EXCLUDED.quantity, gross_amount = EXCLUDED.gross_amount,
        fee_amount = EXCLUDED.fee_amount, refund_amount = EXCLUDED.refund_amount
    `;
  }

  let newInquiries = 0;
  for (const q of await adapter.fetchInquiries(secret, new Date(to.getTime() - 7 * 86_400_000), to)) {
    const r = (await db.sql`
      INSERT INTO ops_cs_inquiries (business_username, channel, external_id, product_name, title, body, asked_at)
      VALUES (${conn.business}, ${conn.channel}, ${`api:${clip(q.externalId, 100)}`}, ${clip(q.productName, 200)},
              ${clip(q.title, 200)}, ${clip(q.body, 2000)}, ${q.askedAt ? q.askedAt.toISOString() : null})
      ON CONFLICT (business_username, channel, external_id) DO NOTHING
      RETURNING id
    `) as unknown[];
    newInquiries += r.length;
  }

  await db.sql`
    UPDATE ops_channel_connections SET status = 'active', last_collected_at = NOW(), last_error_code = '', updated_at = NOW()
    WHERE id = ${conn.id}
  `;
  return { rows: agg.size, newInquiries };
}
