import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { mutateBlobJSON } from "./_shared/blob-write.mts";
import { readTrialIndex, removeTrialIndex } from "./_shared/membership-trial.mts";
import { getSupabaseServer } from "./_shared/supabase.mts";

/**
 * 무료 체험 → 유료 전환 안내(매일 오전 10시).
 *
 * 체험이 끝나기 7일 전 · 1일 전에 브랜드의 멤버십 화면에 안내를 표시하고(기록에 표시 시각을 남긴다),
 * 운영자 알림에도 올려 담당자가 확인할 수 있게 한다. 체험이 끝났거나 해지 · 결제된 계정은 목록에서 뺀다.
 */
const STORE = "seller-verification";
const DAY = 86_400_000;

export default async () => {
  const users = await readTrialIndex(STORE);
  const store = getStore({ name: STORE, consistency: "strong" });
  const now = Date.now();
  const done: string[] = [];
  const notices: { username: string; days: number; until: string; amount: number; canceled: boolean }[] = [];
  for (const username of users) {
    const rec = (await store.get(`seller_${username}`, { type: "json" }).catch(() => null)) as Record<string, any> | null;
    const until = Date.parse(String(rec?.membership_trial_until || ""));
    if (!rec || !Number.isFinite(until) || until <= now || !rec.membership_active) { done.push(username); continue; }
    const left = until - now;
    const field = left <= DAY ? "membership_trial_notice_1d_at" : left <= 7 * DAY ? "membership_trial_notice_7d_at" : "";
    if (!field || rec[field]) continue;
    await mutateBlobJSON<Record<string, any>>(STORE, `seller_${username}`, (current) =>
      current && !current[field] ? { ...current, [field]: new Date().toISOString() } : null,
    );
    notices.push({
      username,
      days: Math.max(1, Math.ceil(left / DAY)),
      until: String(rec.membership_trial_until),
      amount: Number(rec.membership_amount_krw || 0),
      canceled: Boolean(rec.membership_cancel_at_period_end),
    });
  }
  if (notices.length) {
    try {
      await getSupabaseServer().from("admin_notifications").insert(notices.map((n) => ({
        id: `trial_${n.username}_${n.days <= 1 ? "1d" : "7d"}_${n.until.slice(0, 10)}`,
        type: "membership_trial",
        title: `무료 체험 종료 ${n.days}일 전 · ${n.username}`,
        message: n.canceled
          ? `${n.until.slice(0, 10)}에 체험이 끝나고 해지돼요(결제 없음).`
          : `${n.until.slice(0, 10)}부터 월 ${n.amount.toLocaleString()}원 자동결제 예정이에요. 브랜드에 유료 전환 안내가 필요해요.`,
        data: n,
      })));
    } catch {
      // 운영자 알림은 보조 수단이다. 멤버십 화면 안내는 위에서 이미 기록했다.
    }
  }
  await removeTrialIndex(STORE, done).catch(() => {});
};

export const config: Config = { schedule: "0 1 * * *" };
