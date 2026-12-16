import { requireAccountOwner } from "./user-auth.mts";

/**
 * 자동 디엠 두 번째 계정.
 *
 * 한 사용자가 자동 디엠에 인스타그램 계정을 두 개까지 붙일 수 있다. 두 번째 계정은
 * 별도 "자리 이름"(`<사용자명>~2`)으로 다룬다. 설정 문서(`dm_<사용자명>~2`), 웹훅 역인덱스,
 * 발송 대기열, 예약, 댓글 점검이 모두 사용자명 문자열 하나를 열쇠로 쓰기 때문에, 자리
 * 이름을 그대로 넘기면 발송 경로 전체가 손대지 않고 두 번째 계정을 따로 다룬다 — 두
 * 계정의 자동화 · 문구 · 발송 속도가 섞일 수 없다.
 *
 * `~` 는 사용자명에 쓸 수 없는 글자라(사용자명은 영문 소문자 · 숫자 · `.` · `_`) 실제 사용자명과
 * 겹치지 않는다.
 *
 * 1번 계정은 지금까지의 사용자명 그대로다. 이미 연동한 계정과 자동화는 아무것도 옮기지
 * 않고 1번 계정으로 계속 돈다. 인사이트 · 캠페인 · 브랜드 매칭받기는 1번 계정만 쓴다.
 */

export const MAX_DM_ACCOUNTS = 2;
const SEP = "~";

/** 자리 번호(1 또는 2)에 해당하는 자리 이름. 1번은 사용자명 그대로다. */
export function dmSlotName(base: string, slot: number): string {
  const clean = String(base || "").trim().toLowerCase();
  return slot >= 2 ? `${clean}${SEP}${slot}` : clean;
}

/** 자리 이름에서 원래 사용자명. 1번 자리면 그대로 돌려준다. */
export function dmBaseOf(name: string | null | undefined): string {
  const clean = String(name || "").trim().toLowerCase();
  const at = clean.indexOf(SEP);
  return at >= 0 ? clean.slice(0, at) : clean;
}

/** 자리 번호. 형식이 틀리면 0. */
export function dmSlotOf(name: string | null | undefined): number {
  const clean = String(name || "").trim().toLowerCase();
  const at = clean.indexOf(SEP);
  if (at < 0) return clean ? 1 : 0;
  const n = Number(clean.slice(at + 1));
  return Number.isInteger(n) && n >= 2 && n <= MAX_DM_ACCOUNTS ? n : 0;
}

/** 두 번째 이후 계정 자리인지. */
export function isExtraDmSlot(name: string | null | undefined): boolean {
  return dmSlotOf(name) >= 2;
}

/** 이 사용자의 자리 이름 전부(1번부터). */
export function dmSlotNames(base: string): string[] {
  const names: string[] = [];
  for (let slot = 1; slot <= MAX_DM_ACCOUNTS; slot++) names.push(dmSlotName(base, slot));
  return names;
}

/**
 * 자동 디엠 경로의 본인 확인. 자리 이름을 받아 원래 사용자명의 주인인지 본다.
 *
 * 형식이 틀린 자리(`~3`, `~abc`, 빈 사용자명)는 주인 확인 전에 막는다. 받아 주면 화면에
 * 보이지 않는 세 번째 설정 문서가 생겨 최대 두 개라는 약속이 깨진다.
 */
export async function requireDmOwner(req: Request, name: string) {
  const slot = dmSlotOf(name);
  const base = dmBaseOf(name);
  if (!slot || !base) {
    return {
      ok: false as const,
      response: Response.json({ error: "잘못된 계정입니다." }, { status: 400 }),
    };
  }
  const auth = await requireAccountOwner(req, base);
  if (!auth.ok) return auth;
  return { ...auth, base, slot, name: dmSlotName(base, slot) };
}
