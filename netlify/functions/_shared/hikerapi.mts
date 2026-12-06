/**
 * HikerAPI (https://api.hikerapi.com) — 인스타그램 공개 데이터 조회 업체. 호출 1회마다 과금된다.
 * 키는 Netlify 환경변수 HIKERAPI_KEY(서버 전용). 키 · 원문 응답은 로그에 남기지 않는다.
 *
 * 응답 필드가 명세에 정의돼 있지 않아서, 응답 안의 계정(user) · 게시물(media) 모양 객체를 찾아 꺼내는
 * 방식으로 정리한다(users · medias).
 */

const BASE = "https://api.hikerapi.com";

export const hikerConfigured = () => !!String(process.env.HIKERAPI_KEY || "").trim();

export class HikerError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** GET 한 번(= 1회 과금). 실패하면 HikerError(상태 코드 + 짧은 이유). */
export async function hikerGet(path: string, params: Record<string, string | number | boolean | undefined> = {}, timeoutMs = 25000): Promise<any> {
  const key = String(process.env.HIKERAPI_KEY || "").trim();
  if (!key) throw new HikerError(0, "HIKERAPI_KEY 가 설정되지 않았어요.");
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}${qs.size ? `?${qs}` : ""}`, {
      headers: { "x-access-key": key, accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const reason =
        res.status === 401 ? "키가 올바르지 않아요." :
        res.status === 403 ? "이 계정은 받을 수 없어요(제한 · 비공개)." :
        res.status === 402 ? "HikerAPI 잔액이 부족해요." :
        res.status === 404 ? "찾을 수 없어요(없는 계정 · 삭제된 게시물)." :
        res.status === 429 ? "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요." :
        `HikerAPI 오류(${res.status})`;
      throw new HikerError(res.status, reason);
    }
    return await res.json();
  } catch (e) {
    if (e instanceof HikerError) throw e;
    throw new HikerError(0, (e as Error)?.name === "AbortError" ? "HikerAPI 응답이 늦어요(시간 초과)." : "HikerAPI 에 연결하지 못했어요.");
  } finally {
    clearTimeout(timer);
  }
}

export type HikerUser = {
  username: string;
  pk?: string;
  fullName?: string;
  followers?: number;
  mediaCount?: number;
  isPrivate?: boolean;
  isBusiness?: boolean;
  category?: string;
};
export type HikerMedia = {
  code: string;
  owner?: string;
  plays?: number;
  likes?: number;
  comments?: number;
  takenAt?: string;
  isReel?: boolean;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

const toUser = (o: any): HikerUser | null => {
  const username = typeof o?.username === "string" ? o.username.trim().toLowerCase() : "";
  if (!username || (o.pk === undefined && o.id === undefined && o.pk_id === undefined)) return null;
  return {
    username,
    pk: String(o.pk ?? o.pk_id ?? o.id ?? ""),
    fullName: typeof o.full_name === "string" ? o.full_name : undefined,
    followers: num(o.follower_count) ?? num(o.edge_followed_by?.count),
    mediaCount: num(o.media_count) ?? num(o.edge_owner_to_timeline_media?.count),
    isPrivate: typeof o.is_private === "boolean" ? o.is_private : undefined,
    isBusiness: typeof o.is_business === "boolean" ? o.is_business : typeof o.is_professional_account === "boolean" ? o.is_professional_account : undefined,
    category: typeof o.category === "string" ? o.category : typeof o.category_name === "string" ? o.category_name : undefined,
  };
};

const toMedia = (o: any): HikerMedia | null => {
  const code = typeof o?.code === "string" ? o.code : typeof o?.shortcode === "string" ? o.shortcode : "";
  if (!code) return null;
  const owner = o.user?.username ?? o.owner?.username;
  const taken = num(o.taken_at) ?? num(o.taken_at_timestamp);
  return {
    code,
    owner: typeof owner === "string" ? owner.toLowerCase() : undefined,
    plays: num(o.play_count) ?? num(o.ig_play_count) ?? num(o.view_count) ?? num(o.video_play_count) ?? num(o.video_view_count),
    likes: num(o.like_count) ?? num(o.edge_liked_by?.count),
    comments: num(o.comment_count) ?? num(o.edge_media_to_comment?.count),
    takenAt: taken ? new Date(taken * 1000).toISOString() : undefined,
    isReel: o.product_type === "clips" || o.media_type === 2 || undefined,
  };
};

/** 응답 전체를 훑어서 계정 · 게시물 모양 객체를 꺼낸다(중복 제거). */
export function extract(json: unknown): { users: HikerUser[]; medias: HikerMedia[] } {
  const users = new Map<string, HikerUser>();
  const medias = new Map<string, HikerMedia>();
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 14 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as any;
    const m = toMedia(o);
    if (m && !medias.has(m.code)) medias.set(m.code, m);
    const u = toUser(o);
    if (u) {
      const prev = users.get(u.username);
      users.set(u.username, { ...prev, ...Object.fromEntries(Object.entries(u).filter(([, x]) => x !== undefined)) } as HikerUser);
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(json, 0);
  return { users: [...users.values()], medias: [...medias.values()] };
}

/** 다음 페이지 커서(엔드포인트마다 이름이 달라서 흔한 이름을 본다). */
export const nextCursor = (json: any): string | undefined => {
  const c = json?.next_page_id ?? json?.next_max_id ?? json?.max_id ?? json?.page_id ?? json?.[1];
  return typeof c === "string" && c ? c : undefined;
};
