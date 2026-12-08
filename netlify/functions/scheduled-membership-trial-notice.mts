import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { mutateBlobJSON } from "./_shared/blob-write.mts";
import { notifyTrialAdmin, readTrialIndex, removeTrialIndex } from "./_shared/membership-trial.mts";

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
  for (const n of notices) {
    await notifyTrialAdmin(
      `trial_${n.username}_${n.days <= 1 ? "1d" : "7d"}_${n.until.slice(0, 10)}`,
      n.canceled
        ? `${n.username} 무료 체험 ${n.days}일 남음 · ${n.until.slice(0, 10)}에 해지돼요(결제 없음).`
        : `${n.username} 무료 체험 ${n.days}일 남음 · ${n.until.slice(0, 10)}부터 월 ${n.amount.toLocaleString()}원 자동결제 예정. 브랜드에 유료 전환 안내가 필요해요.`,
    );
  }
  await removeTrialIndex(STORE, done).catch(() => {});
};

export const config: Config = { schedule: "0 1 * * *" };
