import type { getDatabase } from "@picks/netlify-database";
/**
 * 픽스폴리오 MCP 도구(1차: 읽기 전용).
 *
 * 모든 도구는 username 을 토큰에서만 받는다. 입력 스키마에 계정 · 브랜드 아이디가 없다.
 * 응답에서 구매자 연락처 · 주소 · 이메일 · 계좌로 보이는 값은 가린다.
 */

type Db = ReturnType<typeof getDatabase>;

const num = (v: unknown) => Number(v ?? 0) || 0;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const intIn = (raw: unknown, min: number, max: number, dflt: number) => {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : dflt;
};

const CHANNEL_LABEL: Record<string, string> = { cafe24: "카페24", musinsa: "무신사", ably: "에이블리", zigzag: "지그재그", etc: "기타 마켓" };
const label = (c: string) => CHANNEL_LABEL[c] || c;

/** 문의 글 속 구매자 개인정보로 보이는 부분을 가린다. */
export function maskPersonal(text: string): string {
  return String(text || "")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[이메일 가림]")
    .replace(/(?:\+?82[-\s.]?)?0\d{1,2}[-\s.)]?\d{3,4}[-\s.]?\d{4}/g, "[연락처 가림]")
    .replace(/\b\d{2,6}-\d{2,6}-\d{2,8}(?:-\d{1,6})?\b/g, "[번호 가림]")
    .replace(/\b\d{10,16}\b/g, "[번호 가림]")
    .replace(
      /(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|충청|전북|전남|전라|경북|경남|경상|제주)[^\n,.]{0,40}?(?:로|길|동|읍|면|리|가)\s?\d+(?:-\d+)?[^\n,.]{0,30}/g,
      "[주소 가림]",
    )
    .replace(/\d{1,4}동\s?\d{1,4}호/g, "[주소 가림]");
}

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (db: Db, username: string, args: Record<string, unknown>) => Promise<unknown>;
}

export const MCP_TOOLS: McpTool[] = [
  {
    name: "get_sales_summary",
    title: "매출 요약",
    description: "연결된 판매 채널(카페24 · 무신사 · 에이블리 · 지그재그)의 기간 매출을 채널별 합계와 많이 팔린 상품으로 보여 줘요. 금액 단위는 원이에요.",
    inputSchema: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 90, default: 7, description: "오늘을 포함한 최근 며칠" } },
      additionalProperties: false,
    },
    async run(db, username, args) {
      const days = intIn(args.days, 1, 90, 7);
      const byChannel = (await db.sql`
        SELECT channel, COALESCE(SUM(gross_amount),0)::bigint AS gross, COALESCE(SUM(fee_amount),0)::bigint AS fee,
               COALESCE(SUM(refund_amount),0)::bigint AS refund, COALESCE(SUM(quantity),0)::bigint AS quantity
        FROM ops_sales_daily
        WHERE business_username = ${username} AND sale_date >= (CURRENT_DATE - (${days}::int - 1))
        GROUP BY channel
      `) as Record<string, unknown>[];
      const top = (await db.sql`
        SELECT product_name, COALESCE(SUM(quantity),0)::bigint AS quantity, COALESCE(SUM(gross_amount),0)::bigint AS gross
        FROM ops_sales_daily
        WHERE business_username = ${username} AND sale_date >= (CURRENT_DATE - (${days}::int - 1))
        GROUP BY product_name ORDER BY gross DESC LIMIT 10
      `) as Record<string, unknown>[];
      const conns = (await db.sql`
        SELECT channel, status, last_collected_at FROM ops_channel_connections WHERE business_username = ${username}
      `) as Record<string, unknown>[];
      const channels = byChannel.map((r) => {
        const gross = num(r.gross), fee = num(r.fee), refund = num(r.refund);
        return { channel: label(String(r.channel)), gross, fee, refund, net: gross - fee - refund, quantity: num(r.quantity) };
      });
      const total = channels.reduce((a, c) => ({ gross: a.gross + c.gross, net: a.net + c.net, quantity: a.quantity + c.quantity }), { gross: 0, net: 0, quantity: 0 });
      return {
        period: { days, until: "오늘" },
        currency: "KRW",
        total,
        channels,
        topProducts: top.map((r) => ({ name: String(r.product_name || "(이름 없음)"), quantity: num(r.quantity), gross: num(r.gross) })),
        connectedChannels: conns
          .filter((c) => c.status !== "disconnected")
          .map((c) => ({ channel: label(String(c.channel)), status: String(c.status), lastCollectedAt: iso(c.last_collected_at) })),
      };
    },
  },
  {
    name: "list_pending_approvals",
    title: "승인 대기 목록",
    description: "픽스폴리오 운영실 승인함에서 대표의 확인을 기다리는 항목(CS 답변 초안, 착장 사진, 모델 후보 등)을 최신순으로 보여 줘요.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
      additionalProperties: false,
    },
    async run(db, username, args) {
      const limit = intIn(args.limit, 1, 50, 20);
      const rows = (await db.sql`
        SELECT id, kind, title, meta, created_at FROM ops_tasks
        WHERE business_username = ${username} AND status = 'pending'
        ORDER BY created_at DESC LIMIT ${limit}
      `) as Record<string, unknown>[];
      const count = (await db.sql`
        SELECT COUNT(*)::int AS n FROM ops_tasks WHERE business_username = ${username} AND status = 'pending'
      `) as Record<string, unknown>[];
      const KIND: Record<string, string> = { cs: "CS 답변", studio_model: "모델 후보", studio_images: "착장 사진", studio_video: "릴스 영상", product: "상품 문구", briefing: "브리핑" };
      return {
        pendingCount: num(count[0]?.n),
        items: rows.map((r) => ({
          id: num(r.id),
          kind: KIND[String(r.kind)] || String(r.kind),
          title: maskPersonal(String(r.title || "")),
          note: maskPersonal(String(r.meta || "")),
          createdAt: iso(r.created_at),
        })),
        approveAt: "픽스폴리오 운영실 홈의 승인함",
      };
    },
  },
  {
    name: "list_cs_inquiries",
    title: "CS 문의",
    description: "모든 판매 채널에서 모은 고객 문의를 최신순으로 보여 줘요. 답변 초안과 대표 확인이 필요한지도 함께 줘요. 구매자 연락처 · 주소는 가려서 보여 줘요.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "all"], default: "open", description: "open: 아직 답하지 않은 문의만" },
        limit: { type: "integer", minimum: 1, maximum: 30, default: 15 },
      },
      additionalProperties: false,
    },
    async run(db, username, args) {
      const limit = intIn(args.limit, 1, 30, 15);
      const all = args.status === "all";
      const rows = (all
        ? await db.sql`
            SELECT id, channel, product_name, title, body, type, draft, needs_owner, status, asked_at, answered_at FROM ops_cs_inquiries
            WHERE business_username = ${username} ORDER BY COALESCE(asked_at, created_at) DESC LIMIT ${limit}`
        : await db.sql`
            SELECT id, channel, product_name, title, body, type, draft, needs_owner, status, asked_at, answered_at FROM ops_cs_inquiries
            WHERE business_username = ${username} AND status <> 'done' ORDER BY COALESCE(asked_at, created_at) DESC LIMIT ${limit}`) as Record<string, unknown>[];
      return {
        filter: all ? "all" : "open",
        items: rows.map((r) => ({
          id: num(r.id),
          channel: label(String(r.channel)),
          product: String(r.product_name || ""),
          title: maskPersonal(String(r.title || "")),
          question: maskPersonal(String(r.body || "")).slice(0, 1200),
          type: String(r.type || ""),
          draftAnswer: maskPersonal(String(r.draft || "")).slice(0, 1200),
          needsOwner: !!r.needs_owner,
          status: r.status === "done" ? "답변 완료" : r.status === "drafted" ? "초안 있음" : "새 문의",
          askedAt: iso(r.asked_at),
          answeredAt: iso(r.answered_at),
        })),
        answerAt: "픽스폴리오 운영실 CS 답변 메뉴",
      };
    },
  },
  {
    name: "get_brand_memory",
    title: "브랜드 기억",
    description: "브랜드가 픽스폴리오에 적어 둔 규칙(말투, 교환 · 배송 정책, 금지 표현, 항상 넣을 것, 고정 모델)을 보여 줘요. 글을 쓰기 전에 읽으면 브랜드 말투를 지킬 수 있어요.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run(db, username) {
      const rows = (await db.sql`
        SELECT model_rules, model_image_url, tone, policy, banned_words, always_include, updated_at
        FROM ops_brand_memory WHERE business_username = ${username}
      `) as Record<string, unknown>[];
      const r = rows[0] || {};
      return {
        tone: String(r.tone || ""),
        policy: String(r.policy || ""),
        bannedWords: String(r.banned_words || ""),
        alwaysInclude: String(r.always_include || ""),
        modelRules: String(r.model_rules || ""),
        hasModelImage: !!r.model_image_url,
        updatedAt: iso(r.updated_at),
      };
    },
  },
];

export const toolByName = (name: string) => MCP_TOOLS.find((t) => t.name === name) || null;
