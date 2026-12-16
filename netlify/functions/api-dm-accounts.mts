import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { MAX_DM_ACCOUNTS, dmSlotName, requireDmOwner } from "./_shared/dm-slots.mts";
import { resolveSharedLink } from "./_shared/instagram-metrics.mts";

/**
 * 자동 디엠에 붙인 인스타그램 계정 목록(최대 2개).
 *
 *   GET /api/dm-accounts/:username
 *
 * 화면 맨 위 계정 전환 바가 쓴다. 1번 계정은 언제나 있다(연동 전이어도 자리는 있다).
 * 2번 계정은 연동돼 있거나, 끊었어도 만들어 둔 자동화가 남아 있을 때만 보인다 —
 * 끊고 자동화도 없으면 자리가 빈 것으로 보고 "+ 계정 추가" 를 다시 띄운다.
 *
 * 토큰 · 계정 ID 같은 연동 값은 내려주지 않는다. 화면에 필요한 건 아이디와 상태뿐이다.
 */

interface SlotDoc {
  connected?: boolean;
  igUserId?: string;
  igAccountId?: string;
  igUsername?: string;
  accessToken?: string;
  needsReauth?: boolean;
  featuresOff?: string[];
  automations?: { enabled?: boolean }[];
}

const isConnected = (doc: SlotDoc | null): boolean =>
  Boolean(doc?.accessToken) &&
  Boolean(doc?.igUserId || doc?.igAccountId) &&
  !(Array.isArray(doc?.featuresOff) && doc!.featuresOff!.includes("dm"));

export default async (req: Request, context: Context) => {
  if (req.method !== "GET") {
    return Response.json({ error: "GET 만 지원합니다." }, { status: 405 });
  }
  const requested = String(context.params.username || "").toLowerCase();
  if (!requested) return Response.json({ error: "Missing username" }, { status: 400 });

  const auth = await requireDmOwner(req, requested);
  if (!auth.ok) return auth.response;
  const base = auth.base;

  const store = getStore({ name: "dm-automation", consistency: "strong" });
  const accounts: Array<{
    slot: number;
    name: string;
    igUsername: string;
    connected: boolean;
    needsReauth: boolean;
    automationCount: number;
    activeCount: number;
  }> = [];

  for (let slot = 1; slot <= MAX_DM_ACCOUNTS; slot++) {
    const name = dmSlotName(base, slot);
    let doc: SlotDoc | null = null;
    try {
      doc = (await store.get(`dm_${name}`, { type: "json" })) as SlotDoc | null;
    } catch (e) {
      console.warn("[dm-accounts] settings read failed:", (e as Error)?.message);
      return Response.json({ error: "계정 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 503 });
    }
    const automations = Array.isArray(doc?.automations) ? doc!.automations! : [];
    const connected = isConnected(doc);
    if (slot >= 2 && !connected && automations.length === 0) continue;

    let igUsername = String(doc?.igUsername || "");
    // 1번 계정은 인사이트 · 캠페인에서 붙인 연동을 자동 디엠 화면이 옮겨 쓴다.
    // 아직 옮겨 적기 전이면 그 연동의 아이디라도 보여 준다.
    if (slot === 1 && !igUsername) {
      try {
        const shared = await resolveSharedLink(base, "dm");
        igUsername = String(shared.link?.igUsername || "");
      } catch {
        igUsername = "";
      }
    }

    accounts.push({
      slot,
      name,
      igUsername,
      connected,
      needsReauth: Boolean(doc?.needsReauth),
      automationCount: automations.length,
      activeCount: automations.filter((a) => a?.enabled).length,
    });
  }

  return Response.json(
    { max: MAX_DM_ACCOUNTS, accounts },
    { headers: { "Cache-Control": "no-store" } },
  );
};

export const config: Config = {
  path: "/api/dm-accounts/:username",
};
