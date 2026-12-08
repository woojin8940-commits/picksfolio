/**
 * 멤버십 첫 한 달 무료 체험.
 *
 * 카드(빌링키)를 등록하면 오늘은 결제하지 않고 첫 청구일을 30일 뒤로 둔다. 그 전에 해지하면
 * (membership_cancel_at_period_end) 정기결제 스케줄러가 그날 구독을 끝내고, 해지하지 않으면
 * 그날 첫 달을 청구한 뒤 평소처럼 매월 갱신한다 — 별도 만료 처리가 없다.
 *
 * 브랜드 계정당 한 번. 한 번이라도 멤버십을 시작했거나(운영자 부여 포함) 결제한 적이 있으면
 * 체험 대상이 아니다.
 */
import { getStore } from "@netlify/blobs";
import { mutateBlobJSON } from "./blob-write.mts";
import { getSupabaseServer } from "./supabase.mts";

export const TRIAL_DAYS = 30;

const INDEX_KEY = "trial_index";

export function trialEligible(record: Record<string, any> | null | undefined): boolean {
  if (!record) return true;
  if (record.membership_trial_used || record.membership_started_at || record.membership_active) return false;
  const history = Array.isArray(record.billing_history) ? record.billing_history : [];
  return !history.some((h: any) => h?.success);
}

export const trialEndsAt = (from = new Date()) => new Date(from.getTime() + TRIAL_DAYS * 86_400_000).toISOString();

/** 체험 종료 안내를 보낼 계정 목록(매일 훑는다). */
export async function addTrialIndex(storeName: string, username: string) {
  await mutateBlobJSON<{ users: string[] }>(storeName, INDEX_KEY, (current) => {
    const users = Array.isArray(current?.users) ? current!.users : [];
    if (users.includes(username)) return null;
    return { users: [...users, username].slice(-2000) };
  });
}

export async function readTrialIndex(storeName: string): Promise<string[]> {
  const v = (await getStore({ name: storeName, consistency: "strong" }).get(INDEX_KEY, { type: "json" }).catch(() => null)) as { users?: string[] } | null;
  return Array.isArray(v?.users) ? v!.users : [];
}

export async function removeTrialIndex(storeName: string, usernames: string[]) {
  if (!usernames.length) return;
  await mutateBlobJSON<{ users: string[] }>(storeName, INDEX_KEY, (current) => {
    const users = Array.isArray(current?.users) ? current!.users : [];
    return { users: users.filter((u) => !usernames.includes(u)) };
  });
}



/** 운영자 알림(관리자 화면 종 모양). 실패해도 결제 흐름은 막지 않는다. */
export async function notifyTrialAdmin(id: string, text: string) {
  try {
    const { error } = await getSupabaseServer().from("admin_notifications").upsert(
      { id, type: "membership_trial", proposal_title: text.slice(0, 300), created_at: new Date().toISOString(), read: false },
      { onConflict: "id" },
    );
    if (error) throw error;
  } catch (e) {
    console.warn("[membership-trial] 운영자 알림 실패:", (e as Error)?.message);
  }
}
