import type { Config } from "@netlify/functions";
import { requireSignedInUser } from "./_shared/user-auth.mts";
import { CREATOR_APPROVAL_REQUIRED_MESSAGE, readCreatorAccess } from "./_shared/creator-access.mts";
import { aiConfigured, DISCOVERY_AI_MODEL } from "./_shared/influencer-discovery-ai.mts";

/**
 * 크리에이터 AI 매니저(앱의 홈 · 비서 탭).
 *
 *   GET  /api/creator-agent?scope=briefing   오늘의 브리핑: 할 일 · 판매 숫자 · 정산 가능 금액
 *   POST /api/creator-agent { messages }      비서와 대화(Claude). 답은 크리에이터 본인 데이터로만 만든다.
 *
 * 데이터는 이미 있는 크리에이터 API(어필리에이트 스토어 · 정산)를 같은 로그인 토큰으로 다시 불러서 쓴다.
 * 승인 · 오픈 여부 같은 규칙이 그쪽에 모여 있어서, 여기서 SQL 을 따로 쓰면 두 화면의 숫자가 어긋날 수 있다.
 *
 * 규칙: 대화 내용 · 토큰 · 구매자 정보는 로그에 남기지 않는다. 비서는 신청 · 지급 신청 · 메시지 발송 같은
 * 행동을 스스로 하지 않고, 크리에이터가 앱 화면에서 누르도록 안내만 한다.
 */

const err = (message: string, status = 400, extra: Record<string, unknown> = {}) =>
  Response.json({ error: message, ...extra }, { status });

const DAY_MS = 24 * 60 * 60 * 1000;
const AGENT_MODEL = process.env.CREATOR_AGENT_MODEL || DISCOVERY_AI_MODEL;

type Todo = { kind: string; title: string; detail: string; dueAt: string | null; requestId: string; urgent: boolean };

async function callApi(origin: string, auth: string, path: string): Promise<any> {
  const res = await fetch(`${origin}${path}`, {
    headers: { authorization: auth },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) return null;
  return body;
}

const won = (n: number) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;

function daysLeft(iso: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.ceil((t - Date.now()) / DAY_MS);
}

/** 진행 중인 협업에서 크리에이터가 지금 해야 할 일을 뽑는다. */
function todosOf(mine: any): Todo[] {
  const out: Todo[] = [];
  for (const r of [...(mine?.preparing || []), ...(mine?.items || [])]) {
    if (r?.hiddenAt) continue;
    const name = String(r?.productName || "상품");
    const brand = r?.brandName ? `${r.brandName} · ` : "";
    if (r?.shippingStatus === "awaiting_info") {
      out.push({ kind: "shipping_info", title: `${name} 배송정보 입력`, detail: `${brand}배송정보를 넣어야 협찬 상품이 발송돼요.`, dueAt: null, requestId: r.id, urgent: true });
      continue;
    }
    if (r?.shippingStatus === "info_submitted") {
      out.push({ kind: "waiting_ship", title: `${name} 발송 대기`, detail: `${brand}브랜드가 상품을 보내면 알려 드릴게요.`, dueAt: null, requestId: r.id, urgent: false });
      continue;
    }
    if (r?.shippingStatus === "shipped" && !r?.deliveredAt) {
      out.push({ kind: "confirm_received", title: `${name} 수령 확인`, detail: `${brand}상품을 받으셨으면 수령 확인을 눌러 주세요.`, dueAt: null, requestId: r.id, urgent: false });
      continue;
    }
    if (r?.deliveredAt && !r?.contentSubmittedAt) {
      const left = daysLeft(r.uploadDeadline || null);
      const when = left === null ? "" : left < 0 ? ` 마감이 ${-left}일 지났어요.` : left === 0 ? " 오늘이 마감이에요." : ` 마감까지 ${left}일 남았어요.`;
      out.push({ kind: "upload", title: `${name} 콘텐츠 업로드`, detail: `${brand}콘텐츠를 올리고 링크를 등록해 주세요.${when}`, dueAt: r.uploadDeadline || null, requestId: r.id, urgent: left !== null && left <= 2 });
    }
  }
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || String(a.dueAt || "9").localeCompare(String(b.dueAt || "9")));
}

async function buildBriefing(origin: string, auth: string) {
  const [mine, orders, payouts] = await Promise.all([
    callApi(origin, auth, "/api/affiliate-store?scope=my-affiliate"),
    callApi(origin, auth, "/api/affiliate-store?scope=my-affiliate-orders"),
    callApi(origin, auth, "/api/affiliate-payouts?as=influencer"),
  ]);
  const since = Date.now() - DAY_MS;
  const recent = (orders?.orders || []).filter((o: any) => Date.parse(o?.createdAt) >= since && o?.status !== "cancelled");
  const items = (mine?.items || []).filter((i: any) => !i?.hiddenAt);
  const top = [...items].sort((a: any, b: any) => (b?.stats?.orders || 0) - (a?.stats?.orders || 0))[0];
  return {
    todos: todosOf(mine),
    today: {
      orders: recent.length,
      commission: recent.reduce((s: number, o: any) => s + (Number(o?.commissionAmount) || 0), 0),
    },
    totals: mine?.totals || { clicks: 0, orders: 0, sales: 0, commission: 0, pending: 0, confirmed: 0, cancelled: 0 },
    liveCount: items.filter((i: any) => i?.live).length,
    topProduct: top && (top?.stats?.orders || 0) > 0
      ? { name: top.productName || "", brandName: top.brandName || "", orders: top.stats.orders, commission: top.stats.commission }
      : null,
    payout: payouts?.summary
      ? {
        available: Number(payouts.summary.available) || 0,
        pending: Number(payouts.summary.pending) || 0,
        requested: Number(payouts.summary.requested) || 0,
        paid: Number(payouts.summary.paid) || 0,
        minAmount: Number(payouts.minAmount) || 0,
        nextScheduledDate: payouts.nextScheduledDate || null,
        hasAccount: !!payouts.account?.submittedAt,
      }
      : null,
    selling: items.slice(0, 20).map((i: any) => ({
      requestId: i.id,
      productName: i.productName || "",
      brandName: i.brandName || "",
      image: i.productImage || "",
      salePrice: i.salePrice || 0,
      commissionRate: i.commissionRate || 0,
      live: !!i.live,
      linkCode: i.linkCode || "",
      clicks: i.clickCount || 0,
      orders: i?.stats?.orders || 0,
      commission: i?.stats?.commission || 0,
    })),
  };
}

const SYSTEM_PROMPT = `너는 픽스폴리오의 크리에이터 AI 매니저 "픽스 매니저"야. 인스타그램 패션·뷰티 크리에이터가 어필리에이트(판매 링크) 협업으로 돈을 잘 벌도록 돕는 비서야.

말투와 형식
- 한국어로, 친한 매니저처럼 짧고 자연스럽게 말해. 존댓말("~해요")을 써.
- 3~6문장 안쪽으로 답해. 목록이 필요하면 "· "로 시작하는 짧은 줄을 써. 마크다운 굵게(**)나 제목(#)은 쓰지 마.

데이터 규칙
- 아래 [내 데이터]에 있는 숫자와 상품만 근거로 말해. 없는 숫자, 단가, 브랜드, 판매 결과를 지어내지 마.
- 모르는 건 모른다고 하고, 앱의 어느 화면에서 확인하면 되는지 알려 줘.
- 금액은 "12,300원"처럼 원 단위로 말해.

행동 규칙
- 너는 신청, 지급 신청, 배송정보 입력, 메시지 발송 같은 행동을 직접 하지 못해. "해 드렸어요"라고 하지 말고, 크리에이터가 앱의 홈 · 상품 · 정산 탭이나 전체 메뉴에서 누르도록 안내해.
- 상품을 추천할 땐 [판매 중인 상품]에서 수수료율, 가격, 카테고리를 근거로 2~3개만 골라 이유를 한 줄씩 붙여.
- 판매를 늘리는 조언은 구체적으로 해: 첫 1~2초 후킹 자막, 전신 핏 보여주기, "'정보' 댓글 남기면 링크 보내 드려요" 같은 댓글 유도 + 자동 DM, 스토리 재홍보 타이밍.
- 정산은 픽스폴리오에서 판매된 건만 해당되고, 지급 신청 금액에서 3.3%가 원천징수된다는 점을 필요할 때 알려 줘.
- 세금, 법률, 계약 분쟁처럼 전문가 판단이 필요한 건 일반적인 안내만 하고 전문가 확인을 권해.`;

function contextOf(briefing: any, catalog: any): string {
  const lines: string[] = [];
  lines.push(`[내 데이터] (지금 시각 ${new Date().toISOString()})`);
  lines.push(`· 최근 24시간 판매 ${briefing.today.orders}건, 수수료 ${won(briefing.today.commission)}`);
  const t = briefing.totals || {};
  lines.push(`· 누적: 링크 클릭 ${t.clicks || 0}회, 판매 ${t.orders || 0}건, 판매액 ${won(t.sales)}, 수수료 ${won(t.commission)} (정산 대기 ${won(t.pending)}, 확정 ${won(t.confirmed)})`);
  if (briefing.payout) {
    const p = briefing.payout;
    lines.push(`· 정산: 지금 지급 신청 가능 ${won(p.available)}, 확정 전 ${won(p.pending)}, 신청 중 ${won(p.requested)}, 받은 금액 ${won(p.paid)}, 최소 신청 금액 ${won(p.minAmount)}, 다음 지급 예정일 ${p.nextScheduledDate || "미정"}, 정산 계좌 ${p.hasAccount ? "등록됨" : "미등록"}`);
  }
  lines.push(`· 할 일 ${briefing.todos.length}건`);
  for (const d of briefing.todos.slice(0, 10)) lines.push(`  - ${d.title}: ${d.detail}`);
  lines.push(`· 진행 중인 판매 상품 ${briefing.selling.length}개`);
  for (const s of briefing.selling.slice(0, 15)) {
    lines.push(`  - ${s.brandName} ${s.productName} / ${won(s.salePrice)} / 수수료 ${s.commissionRate}% / ${s.live ? "판매중" : "판매 안 함"} / 클릭 ${s.clicks} / 판매 ${s.orders}건 / 수수료 ${won(s.commission)}`);
  }
  const products = (catalog?.products || []).slice(0, 25);
  lines.push(`[판매 중인 상품] 신청할 수 있는 상품 ${catalog?.total ?? products.length}개 중 최신 ${products.length}개`);
  for (const p of products) {
    lines.push(`  - ${p.brandName || ""} ${p.name} / ${p.category}${p.subcategory ? `>${p.subcategory}` : ""} / ${won(p.salePrice)} / 수수료 ${p.commissionRate}%`);
  }
  return lines.join("\n");
}

const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);

async function askClaude(system: string, messages: { role: "user" | "assistant"; content: string }[]): Promise<string> {
  const base = String(process.env.ANTHROPIC_BASE_URL || "").replace(/\/+$/, "");
  const url = /\/v1$/.test(base) ? `${base}/messages` : `${base}/v1/messages`;
  const models = [...new Set([AGENT_MODEL, "claude-haiku-4-5"])];
  let lastStatus = 0;
  for (const model of models) {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(40_000),
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": String(process.env.ANTHROPIC_API_KEY || ""),
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model, max_tokens: 900, system, messages }),
    });
    const body = (await res.json().catch(() => null)) as any;
    if (res.ok) {
      const text = (body?.content || []).filter((c: any) => c?.type === "text").map((c: any) => c.text).join("").trim();
      if (text) return text;
    }
    lastStatus = res.status;
    if (res.status !== 404 && res.status !== 400) break;
  }
  throw new Error(`creator agent AI request failed (${lastStatus})`);
}

export default async (req: Request) => {
  const caller = await requireSignedInUser(req);
  if (!caller.ok) return caller.response;
  if (!caller.username) return err("로그인이 필요합니다.", 401);

  if (!caller.isAdmin) {
    const creator = await readCreatorAccess(caller.username);
    if (!creator) return err("크리에이터 승인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.", 503);
    if (!creator.approved) {
      return err(CREATOR_APPROVAL_REQUIRED_MESSAGE, 403, { code: "CREATOR_APPROVAL_REQUIRED", creatorStatus: creator.status });
    }
  }

  const origin = new URL(req.url).origin;
  const auth = req.headers.get("authorization") || "";

  try {
    if (req.method === "GET") {
      const scope = new URL(req.url).searchParams.get("scope");
      if (scope !== "briefing") return err("알 수 없는 요청입니다.");
      return Response.json({ username: caller.username, ...(await buildBriefing(origin, auth)) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (req.method !== "POST") return err("Method not allowed", 405);

    if (!aiConfigured()) return err("AI 비서를 준비 중이에요. 잠시 후 다시 시도해 주세요.", 503);
    const body = (await req.json().catch(() => ({}))) as any;
    const raw = Array.isArray(body?.messages) ? body.messages : [];
    const messages = raw
      .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && String(m?.content || "").trim())
      .slice(-12)
      .map((m: any) => ({ role: m.role as "user" | "assistant", content: clip(m.content, 2000) }));
    while (messages.length && messages[0].role !== "user") messages.shift();
    if (!messages.length || messages[messages.length - 1].role !== "user") return err("메시지를 입력해 주세요.");

    const [briefing, catalog] = await Promise.all([
      buildBriefing(origin, auth),
      callApi(origin, auth, "/api/affiliate-store?scope=creator"),
    ]);
    const reply = await askClaude(`${SYSTEM_PROMPT}\n\n${contextOf(briefing, catalog)}`, messages);
    return Response.json({ reply }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    console.error("[creator-agent]", req.method, String(e?.message || e).slice(0, 160));
    return err("지금은 답을 드리기 어려워요. 잠시 후 다시 시도해 주세요.", 500);
  }
};

export const config: Config = {
  path: "/api/creator-agent",
};
