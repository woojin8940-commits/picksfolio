import { getStore } from "@netlify/blobs";
import { randomUUID } from "node:crypto";
import type { Config, Context } from "@netlify/functions";
import { BlobWriteConflictError, mutateBlobJSON } from "./_shared/blob-write.mts";
import {
  DM_AUTOMATION_REQUIRED_MESSAGE,
  DM_AUTOMATION_TIER,
  dmAutomationStatus,
} from "./_shared/dm-automation-access.mts";
import { BAIT_BUTTON_LABEL_MAX, BAIT_TEXT_MAX, MAIN_FOLLOW_UP_MAX, normalizeImageUrl, normalizeLinkUrl } from "./_shared/instagram-dm.mts";
import { readBaitHealth } from "./_shared/dm-bait.mts";
import {
  adoptSharedInstagramLink,
  disconnectLinkFeature,
} from "./_shared/instagram-link-share.mts";
import {
  ICE_BREAKER_MAX,
  ICE_BREAKER_QUESTION_MAX,
  clearIceBreakers,
  faqPayload,
  syncIceBreakers,
} from "./_shared/instagram-ice-breakers.mts";
import {
  AI_CONSULT_BUTTON_LABEL,
  AI_CONSULT_START_PAYLOAD,
  clearAiConsultMenu,
  syncAiConsultMenu,
} from "./_shared/instagram-persistent-menu.mts";
import { reschedulePendingCommentJobs } from "./_shared/dm-jobs.mts";
import {
  readSubscribedFields,
  subscribeInstagramWebhooks,
  webhookFieldsSufficient,
  WEBHOOK_FIELDS,
} from "./_shared/instagram-webhook-subscribe.mts";
import { indexDmAccount } from "./_shared/dm-webhook-index.mts";
import { linkFeatureOff, type MetaLink } from "./_shared/instagram-metrics.mts";
import { requireDmOwner } from "./_shared/dm-slots.mts";
import {
  DM_SEND_SPEED_DEFAULT,
  DM_SEND_SPEED_MAX,
  DM_SEND_SPEED_MIN,
  normalizeDmSendSpeed,
  writeDmSendSpeed,
} from "./_shared/dm-send-speed.mts";
import { clearFeedCache } from "./_shared/instagram-feed.mts";
import { getSupabaseServer } from "./_shared/supabase.mts";
import { listHandedOff, readStats, resumeThread } from "./_shared/ai-consult-engine.mts";
import { getDmContact } from "./_shared/dm-contacts.mts";

/**
 * 인스타그램 DM 자동화 설정 저장/조회 (사용자별).
 * - Netlify Blobs 에 사용자별 JSON 설정을 보관한다.
 * - 액세스 토큰은 민감정보라 GET 응답에서는 원문을 내려주지 않고
 *   `hasAccessToken` / `connected` 플래그로만 노출한다.
 * - 계정 연동은 OAuth 콜백(instagram-oauth-callback)이 담당하며, 이 함수는
 *   자동화(automations) 목록과 연동 해제(disconnect)만 처리한다.
 *
 * automations: 인포크 링크식 "댓글 → DM" 자동화 목록.
 *   - commentMatch: 'all' | 'keyword'  (모든 댓글 / 특정 키워드)
 *   - replyEnabled + replies: 댓글에 공개 답글도 남길지 (랜덤)
 *   - followFilter: 'all' | 'followers' | 'non_followers'
 *   - message + buttons: 실제로 보낼 DM (텍스트 + 링크 버튼)
 *
 * faq: DM 창 첫 화면에 보이는 "자주 묻는 질문" 버튼(인스타그램 아이스브레이커).
 *   최대 4개이고, 이 값은 우리 블롭이 아니라 **인스타그램 프로필**에 저장돼야
 *   화면에 보이므로 저장할 때마다 Graph API 로 밀어 넣는다.
 *
 * direct: DM 자체를 트리거로 쓰는 자동화 — 처음 DM 을 받았을 때의 인사말과,
 *   받은 메시지에 특정 단어가 있을 때 보내는 자동 답장. 댓글 자동화(automations)와
 *   별개로 동작한다.
 *
 * rules: 구버전 트리거 규칙(welcome/new_follower 등) — 하위호환 위해 보존한다.
 *
 * 저장은 항상 "읽고 → 고치고 → 조건부로 쓰기"(mutateBlobJSON)로 한다. 예전처럼
 * 문서 전체를 그대로 덮어쓰면, 저장 요청 두 건이 겹치거나 응답 순서가 뒤바뀔 때
 * 늦게 도착한 옛 스냅샷이 방금 고친 메시지를 되돌려 놓는다. 화면에는 새 문구가
 * 남아 있으니 사용자는 "설정은 새 메시지인데 DM 은 예전 문구로 나간다"를 겪는다.
 * 그래서 편집 화면은 바뀐 자동화 한 건만(upsertAutomation) 보내고, 서버가 최신
 * 목록에 합친다.
 */

interface DmMessageButton {
  id: string;
  label: string;
  url: string;
}

interface DmCarouselCard {
  id: string;
  title: string;
  subtitle: string;
  /** 인스타그램이 발송 시점에 직접 받아가는 주소. http/https 절대주소만 저장한다. */
  imageUrl: string;
  buttonLabel: string;
  buttonUrl: string;
  /** 카드 버튼 목록(최대 3개). 첫 버튼은 buttonLabel/buttonUrl 에도 같이 적는다. */
  buttons?: DmMessageButton[];
}

/** 2단계 본 메시지 뒤에 이어 보낼 추가 메시지 한 통. */
interface DmFollowUp {
  id: string;
  type: "text" | "carousel" | "image";
  message?: string;
  buttons?: DmMessageButton[];
  cards?: DmCarouselCard[];
  imageUrl?: string;
}

interface DmAutomationItem {
  id: string;
  name: string;
  enabled: boolean;
  commentMatch: "all" | "keyword";
  keywords: string[];
  replyEnabled: boolean;
  replies: string[];
  followFilter: "all" | "followers" | "non_followers";
  mediaScope: "all" | "selected";
  mediaIds: string[];
  messageType: "text" | "carousel";
  message: string;
  buttons: DmMessageButton[];
  cards: DmCarouselCard[];
  /**
   * 조건에 맞았을 때 DM 을 언제 보낼지.
   *  `instant`(기본) — 댓글을 받은 즉시 보낸다.
   *  `scheduled`     — `scheduledAt` 까지 기다렸다가 보낸다(예약 대기열로 들어간다).
   */
  sendMode: "instant" | "scheduled";
  /** 예약 발송 시각(ISO). 즉시 발송이면 빈 문자열. */
  scheduledAt: string;
  createdAt: string;
  /**
   * 이 자동화의 내용이 마지막으로 바뀐 시각.
   *
   * 발송기(instagram-webhook)가 조건이 겹치는 자동화 중 하나를 골라야 할 때
   * "가장 최근에 설정한 것"을 우선하는 기준으로 쓴다.
   */
  updatedAt?: string;
  /**
   * 2단계 발송(미끼 → 본 메시지). 켜져 있으면 댓글 비공개 답장으로는 `baitMessage`
   * (80자) + postback 버튼 하나만 보내고, 버튼을 누른 사람에게 message/buttons/cards
   * 를 본 메시지로 보낸다. 팔로우 조건이 있으면 항상 켜진다.
   */
  baitEnabled: boolean;
  baitMessage: string;
  baitButtonLabel: string;
  mainIntro: string;
  /** 본 메시지 뒤에 이어 보낼 추가 메시지(최대 5통). */
  followUps: DmFollowUp[];
  followGateMessage: string;
  followGateButtonLabel: string;
}

/**
 * "자주 묻는 질문" 한 건 — DM 창 첫 화면의 추천 버튼과, 눌렀을 때 나갈 답변.
 *
 * 인스타그램에 등록되는 것은 `question` 뿐이다. 사람이 버튼을 누르면 우리가 심어
 * 둔 payload(`faq_<id>`)가 postback 웹훅으로 돌아오고, 그때 이 `answer` 를 보낸다.
 */
interface DmFaqItem {
  id: string;
  question: string;
  answer: string;
  buttons: DmMessageButton[];
}

interface DmFaqSettings {
  enabled: boolean;
  items: DmFaqItem[];
  /** 인스타그램에 등록을 마친 시각. 비어 있으면 DM 창에는 아직 안 보인다. */
  syncedAt?: string;
  /** 등록에 실패한 이유. 화면에서 그대로 보여준다. */
  syncError?: string;
}

/**
 * AI 공구 상담원 설정.
 *
 * 켜면 아이스브레이커 첫 칸과 DM 고정 메뉴에 "🛍️ 공구 상품 문의" 버튼이 올라간다.
 * 고객이 그 버튼으로 시작한 대화만 상담원이 읽고 답한다(다른 DM 은 읽지 않는다).
 * 자주 묻는 질문은 남은 3칸을 쓴다.
 */
interface DmAiConsultSettings {
  enabled: boolean;
  /** 말투. friendly = 친근한 해요체, polite = 정중한 합니다체. */
  tone: "friendly" | "polite";
  /** 상담 시작 때 상품 목록 위에 붙는 인플루언서 한마디(선택). */
  intro: string;
  /** 고정 메뉴 · 아이스브레이커 등록을 마친 시각. */
  syncedAt?: string;
  /** 등록 실패 이유. */
  syncError?: string;
}

const AI_CONSULT_INTRO_MAX = 200;

/**
 * 상담 엔진이 배포된 환경에서만 켤 수 있다. 버튼만 올라가고 눌러도 답이 없는
 * 상태를 막기 위해서다. Netlify 환경 변수 AI_CONSULT_ENABLED=1 로 연다.
 */
const aiConsultAvailable = () => process.env.AI_CONSULT_ENABLED === "1";

function sanitizeAiConsult(raw: any): DmAiConsultSettings {
  return {
    enabled: Boolean(raw?.enabled),
    tone: raw?.tone === "polite" ? "polite" : "friendly",
    intro: String(raw?.intro || "").trim().slice(0, AI_CONSULT_INTRO_MAX),
  };
}

/** 상담원 버튼이 실제로 DM 창에 올라가야 하는지. */
const aiConsultActive = (doc: Pick<DmSettings, "enabled" | "aiConsult">) =>
  aiConsultAvailable() && Boolean(doc.enabled) && Boolean(doc.aiConsult?.enabled);

/**
 * 아이스브레이커에 올릴 버튼 목록. 상담원이 켜져 있으면 첫 칸을 상담원 버튼이
 * 쓰고, 자주 묻는 질문은 남은 칸(최대 3개)을 쓴다.
 */
function iceBreakerEntriesFor(doc: Pick<DmSettings, "enabled" | "faq" | "aiConsult">) {
  if (!doc.enabled) return [];
  const head = aiConsultActive(doc)
    ? [{ question: AI_CONSULT_BUTTON_LABEL, payload: AI_CONSULT_START_PAYLOAD }]
    : [];
  const faqItems = doc.faq?.enabled ? doc.faq.items || [] : [];
  return [...head, ...faqItems.map((f) => ({ question: f.question, payload: faqPayload(f.id) }))]
    .slice(0, ICE_BREAKER_MAX);
}

/** 처음 DM 을 받았을 때 보낼 인사말. */
interface DmGreetingSettings {
  enabled: boolean;
  message: string;
  buttons: DmMessageButton[];
  /**
   * 처음 대화하는 사람에게만 보낼지.
   *
   * 껐다면 24시간 넘게 조용했던 대화가 다시 시작될 때도 한 번 더 보낸다. 매 메시지에
   * 인사말을 붙이는 선택지는 두지 않는다 — 대화 중에 같은 인사말이 반복되면 받는
   * 사람에게는 그냥 스팸이다.
   */
  onlyFirstContact: boolean;
}

/** 받은 DM 에 특정 단어가 있을 때 보낼 자동 답장. */
interface DmKeywordReply {
  id: string;
  name: string;
  enabled: boolean;
  keywords: string[];
  message: string;
  buttons: DmMessageButton[];
  createdAt: string;
  updatedAt?: string;
}

/** DM 자체를 트리거로 쓰는 자동화 설정. */
interface DmDirectSettings {
  greeting: DmGreetingSettings;
  replies: DmKeywordReply[];
}

interface DmSettings {
  enabled: boolean;
  connected: boolean;
  igUserId: string;
  igAccountId: string;
  igUsername: string;
  accessToken?: string;
  tokenSource?: string;
  tokenExpiresAt?: string;
  automations: DmAutomationItem[];
  /** DM 창 첫 화면의 "자주 묻는 질문"(아이스브레이커). */
  faq?: DmFaqSettings;
  /** DM 수신을 트리거로 쓰는 자동화(첫 인사말 · 키워드 자동 답장). */
  direct?: DmDirectSettings;
  /** AI 공구 상담원. */
  aiConsult?: DmAiConsultSettings;
  rules: unknown[];
  /**
   * 답글/DM 발송 속도 — 시간당 최대 발송량(답글 + DM 합산, 50~700건, 기본 500건).
   * 발송기는 지난 한 시간 발송 수가 이 값에 닿으면 남은 발송을 대기열에 둔다(dm-send-speed.mts).
   */
  sendSpeed?: number;
  updatedAt?: string;
  /** 계정별 웹훅(`subscribed_apps`) 구독을 마친 시각. */
  webhookSubscribedAt?: string;
  /** 마지막으로 구독을 건 필드 목록. 목록이 바뀌면 한 번 더 구독한다. */
  webhookFields?: string;
  /**
   * 화면을 열 때 서버가 마지막으로 구독을 손본 시각.
   *
   * `webhookSubscribedAt` 은 성공한 시각이고 이 값은 시도한 시각이다. 둘을 나누는
   * 이유는 실패다 — 메타가 특정 필드를 거절하는 계정에서 성공 시각만 보고 있으면
   * 설정 화면을 열 때마다 같은 실패를 되풀이해 부른다.
   */
  webhookHealedAt?: string;
  /** 메타에 실제 구독 목록을 물어 확인한 마지막 시각(하루 한 번). */
  webhookVerifiedAt?: string;
  /**
   * 이 설정을 저장한 로그인 사용자 ID.
   *
   * 플랜 판정을 설정 화면과 발송기(웹훅)가 같은 기준으로 하도록 남긴다. 웹훅에는
   * 로그인 세션이 없어 사용자명으로만 조회했는데, 운영자 지급 멤버십이 다른
   * 사용자명으로 기록돼 있으면 "설정은 저장되는데 자동 발송만 막히는" 상태가 됐다.
   */
  ownerAuthUserId?: string;
}

const DEFAULT_SETTINGS: DmSettings = {
  enabled: false,
  connected: false,
  igUserId: "",
  igAccountId: "",
  igUsername: "",
  automations: [],
  faq: { enabled: false, items: [] },
  aiConsult: { enabled: false, tone: "friendly", intro: "" },
  direct: {
    greeting: { enabled: false, message: "", buttons: [], onlyFirstContact: true },
    replies: [],
  },
  rules: [],
};

/** 설정 문서를 보관하는 블롭 스토어 이름. 발송기(instagram-webhook)와 같아야 한다. */
const STORE_NAME = "dm-automation";

const genId = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

/** 저장을 거절해야 하는 잘못된 링크를 모아 두는 예외. */
class InvalidLinkError extends Error {
  constructor(message: string, readonly code: string = "INVALID_BUTTON_URL") {
    super(message);
  }
}

/** 링크를 정규화하고, 못 살리면 저장 자체를 실패시킨다. */
function requireLink(raw: string, where: string): string {
  const value = String(raw || "").trim();
  if (!value) return "";
  const normalized = normalizeLinkUrl(value);
  if (!normalized) {
    throw new InvalidLinkError(
      `${where}의 링크 주소가 올바르지 않습니다: "${value.slice(0, 80)}" — https:// 로 시작하는 주소를 입력해 주세요.`,
    );
  }
  return normalized.slice(0, 1000);
}

/**
 * 카드 이미지 주소를 확인한다.
 *
 * 이 주소는 우리 화면이 아니라 인스타그램이 발송 시점에 직접 받아간다. 그래서
 * 화면에서만 열리는 값(상대 경로 · `blob:` · `data:`)이 저장되면, 설정은 정상으로
 * 보이는데 카드가 이미지 없이 도착하거나 메시지 전체가 거부된다. 저장 단계에서
 * 막아 두면 사용자가 원인을 화면에서 바로 안다.
 */
function requireImage(raw: string, where: string): string {
  const value = String(raw || "").trim();
  if (!value) return "";
  const normalized = normalizeImageUrl(value);
  if (!normalized) {
    throw new InvalidLinkError(
      `${where}의 이미지 주소가 올바르지 않습니다: "${value.slice(0, 80)}" — 이미지를 올리거나 https:// 로 시작하는 주소를 입력해 주세요.`,
      "INVALID_CARD_IMAGE",
    );
  }
  return normalized.slice(0, 1000);
}

/** 링크 버튼 목록을 정리한다(자동화·FAQ·인사말이 같은 규칙을 쓴다). */
function sanitizeButtons(raw: any, where: string): DmMessageButton[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 3)
    .map((b: any) => ({
      id: String(b?.id || genId("btn")),
      label: String(b?.label || "").slice(0, 30),
      url: requireLink(b?.url, where).slice(0, 500),
    }))
    .filter((b: DmMessageButton) => b.label || b.url);
}

/** 캐러셀 카드 목록을 정리한다(본 메시지·추가 메시지가 같은 규칙을 쓴다). */
function sanitizeCards(raw: any, name: string): DmCarouselCard[] {
  return Array.isArray(raw)
    ? raw
        .slice(0, 10)
        .map((c: any) => {
          // 버튼 목록이 없으면(예전 화면) 단일 버튼 필드를 목록으로 옮긴다.
          const rawButtons: any[] = Array.isArray(c?.buttons)
            ? c.buttons
            : [{ label: c?.buttonLabel, url: c?.buttonUrl }];
          const buttons: DmMessageButton[] = rawButtons
            .map((b: any) => ({
              id: String(b?.id || genId("cbtn")),
              label: String(b?.label || "").slice(0, 20),
              url: requireLink(b?.url, `'${name}' 카드 버튼`),
            }))
            .filter((b) => b.label.trim() || b.url)
            .slice(0, 3);
          return {
            id: String(c?.id || genId("card")),
            title: String(c?.title || "").slice(0, 80),
            subtitle: String(c?.subtitle || "").slice(0, 80),
            imageUrl: requireImage(c?.imageUrl, `'${name}' 카드`),
            buttonLabel: buttons[0]?.label || "",
            buttonUrl: buttons[0]?.url || "",
            buttons,
          };
        })
        .filter((c: DmCarouselCard) => c.title || c.imageUrl || c.buttonUrl)
    : [];
}

/**
 * 2단계 본 메시지 뒤에 이어 보낼 추가 메시지(텍스트·캐러셀·이미지)를 정리한다.
 * 보낼 내용이 없는 항목은 저장하지 않는다.
 */
function sanitizeFollowUps(raw: any, name: string): DmFollowUp[] {
  if (!Array.isArray(raw)) return [];
  const out: DmFollowUp[] = [];
  for (const f of raw.slice(0, MAIN_FOLLOW_UP_MAX)) {
    const id = String(f?.id || genId("fu"));
    const where = `'${name}' 추가 메시지`;
    if (f?.type === "image") {
      const imageUrl = requireImage(f?.imageUrl, where);
      if (imageUrl) out.push({ id, type: "image", imageUrl });
    } else if (f?.type === "carousel") {
      const cards = sanitizeCards(f?.cards, name);
      if (cards.length > 0) out.push({ id, type: "carousel", cards });
    } else {
      const message = String(f?.message || "").slice(0, 1000);
      const buttons = sanitizeButtons(f?.buttons, `${where} 버튼`);
      if (message.trim()) out.push({ id, type: "text", message, buttons });
    }
  }
  return out;
}

function sanitizeAutomation(a: any): DmAutomationItem {
  const name = String(a?.name || "새 자동화").slice(0, 60);

  const buttons = sanitizeButtons(a?.buttons, `'${name}' 버튼`);

  const keywords: string[] = Array.isArray(a?.keywords)
    ? a.keywords.map((k: any) => String(k).trim()).filter(Boolean).slice(0, 20)
    : [];

  const replies: string[] = Array.isArray(a?.replies)
    ? a.replies.map((r: any) => String(r).slice(0, 300)).filter(Boolean).slice(0, 10)
    : [];

  const mediaIds: string[] = Array.isArray(a?.mediaIds)
    ? a.mediaIds.map((m: any) => String(m).trim()).filter(Boolean).slice(0, 50)
    : [];

  const cards = sanitizeCards(a?.cards, name);

  const mediaScope = a?.mediaScope === "selected" && mediaIds.length > 0 ? "selected" : "all";
  const messageType = a?.messageType === "carousel" ? "carousel" : "text";

  /**
   * 예약 발송 시각.
   *
   * 해석할 수 없는 값이면 예약이 아니라 즉시 발송으로 되돌린다 — 시각을 못 읽는
   * 예약을 그대로 두면 "예약으로 설정했는데 아무것도 나가지 않는다"가 된다.
   * 지난 시각은 지우지 않는다. 발송기와 웹훅이 "이미 지난 예약은 즉시 발송"으로
   * 다루므로 동작에는 문제가 없고, 사용자가 화면에서 자기가 넣은 값을 그대로
   * 다시 볼 수 있어야 한다.
   */
  const scheduledMs = Date.parse(String(a?.scheduledAt || ""));
  const scheduled = a?.sendMode === "scheduled" && !Number.isNaN(scheduledMs);

  const followFilter: DmAutomationItem["followFilter"] =
    a?.followFilter === "followers" || a?.followFilter === "non_followers" ? a.followFilter : "all";

  return {
    id: String(a?.id || genId("auto")),
    name,
    enabled: a?.enabled !== false,
    commentMatch: a?.commentMatch === "keyword" ? "keyword" : "all",
    keywords,
    replyEnabled: Boolean(a?.replyEnabled),
    replies,
    followFilter,
    mediaScope,
    mediaIds,
    messageType,
    message: String(a?.message || "").slice(0, 1000),
    buttons,
    cards,
    sendMode: scheduled ? "scheduled" : "instant",
    scheduledAt: scheduled ? new Date(scheduledMs).toISOString() : "",
    createdAt: String(a?.createdAt || new Date().toISOString()),
    updatedAt: a?.updatedAt ? String(a.updatedAt) : undefined,
    // 팔로우 여부는 버튼을 누른 뒤에야 조회할 수 있으므로 팔로우 조건이 있으면 강제로 켠다.
    baitEnabled: followFilter !== "all" || Boolean(a?.baitEnabled),
    // 미끼는 카드 제목 한 줄(80자)에 들어가야 비공개 답장 한 통으로 안전하게 나간다.
    baitMessage: String(a?.baitMessage || "").trim().slice(0, BAIT_TEXT_MAX),
    baitButtonLabel: String(a?.baitButtonLabel || "").trim().slice(0, BAIT_BUTTON_LABEL_MAX),
    mainIntro: String(a?.mainIntro || "").slice(0, 1000),
    followUps: sanitizeFollowUps(a?.followUps, name),
    followGateMessage: String(a?.followGateMessage || "").slice(0, 1000),
    followGateButtonLabel: String(a?.followGateButtonLabel || "").trim().slice(0, BAIT_BUTTON_LABEL_MAX),
  };
}

/**
 * "자주 묻는 질문" 설정을 정리한다.
 *
 * 개수 상한(4개)은 인스타그램이 정한 값이라 우리가 늘릴 수 없다. 넘겨받은 목록을
 * 잘라내는 대신 오류로 되돌려주지는 않는다 — 화면에서 이미 4개로 막고 있고, 여기서
 * 저장 자체를 실패시키면 5번째 항목을 지우기 전까지 아무 수정도 저장하지 못한다.
 */
function sanitizeFaq(raw: any): DmFaqSettings {
  const items: DmFaqItem[] = Array.isArray(raw?.items)
    ? raw.items
        .slice(0, ICE_BREAKER_MAX)
        .map((f: any) => ({
          id: String(f?.id || genId("faq")),
          question: String(f?.question || "").trim().slice(0, ICE_BREAKER_QUESTION_MAX),
          answer: String(f?.answer || "").slice(0, 1000),
          buttons: sanitizeButtons(f?.buttons, "자주 묻는 질문 버튼"),
        }))
        // 질문과 답변이 모두 있어야 의미가 있다. 질문만 등록하면 버튼을 눌러도
        // 아무 답이 없고, 답변만 있으면 버튼 자체가 만들어지지 않는다.
        .filter((f: DmFaqItem) => f.question && (f.answer.trim() || f.buttons.length > 0))
    : [];
  return { enabled: Boolean(raw?.enabled), items };
}

/** DM 트리거 설정(인사말 · 키워드 자동 답장)을 정리한다. */
function sanitizeDirect(raw: any): DmDirectSettings {
  const g = raw?.greeting || {};
  const greeting: DmGreetingSettings = {
    enabled: Boolean(g?.enabled),
    message: String(g?.message || "").slice(0, 1000),
    buttons: sanitizeButtons(g?.buttons, "인사말 버튼"),
    onlyFirstContact: g?.onlyFirstContact !== false,
  };

  const replies: DmKeywordReply[] = Array.isArray(raw?.replies)
    ? raw.replies.slice(0, 20).map((r: any) => {
        const name = String(r?.name || "키워드 답장").slice(0, 60);
        return {
          id: String(r?.id || genId("kw")),
          name,
          enabled: r?.enabled !== false,
          keywords: Array.isArray(r?.keywords)
            ? r.keywords.map((k: any) => String(k).trim()).filter(Boolean).slice(0, 20)
            : [],
          message: String(r?.message || "").slice(0, 1000),
          buttons: sanitizeButtons(r?.buttons, `'${name}' 버튼`),
          createdAt: String(r?.createdAt || new Date().toISOString()),
          updatedAt: r?.updatedAt ? String(r.updatedAt) : undefined,
        };
      })
    : [];

  return { greeting, replies };
}

/**
 * 내용 비교용 지문. 저장 시점에 붙는 시각 필드는 제외한다 — 같은 내용을 다시
 * 저장했다는 이유로 "최근에 설정한 자동화"가 뒤바뀌면 안 된다.
 */
function contentSignature(a: DmAutomationItem): string {
  const { updatedAt: _u, createdAt: _c, ...rest } = a;
  return JSON.stringify(rest);
}

/** 내용이 실제로 바뀐 자동화에만 변경 시각을 새로 찍는다. */
function stampUpdatedAt(
  next: DmAutomationItem,
  prev: DmAutomationItem | undefined,
  now: string,
): DmAutomationItem {
  if (prev && contentSignature(prev) === contentSignature(next)) {
    return { ...next, updatedAt: prev.updatedAt || prev.createdAt };
  }
  return { ...next, updatedAt: now };
}

/**
 * 요청이 들고 온 자동화 한 건.
 *
 * `enabled` 를 명시했는지 따로 기억한다. sanitizeAutomation 은 값이 없으면 켜짐으로
 * 보는데(새로 만드는 자동화의 기본값), 그 규칙을 수정 요청에도 그대로 적용하면
 * 필드를 싣지 않은 요청 한 번이 꺼 둔 자동화를 되살린다. 저장돼 있던 상태를 그대로
 * 두는 쪽이 안전하다 — 켜는 건 사용자가 스위치를 눌렀을 때만 일어나야 한다.
 */
interface IncomingAutomation {
  item: DmAutomationItem;
  enabledExplicit: boolean;
}

function readIncoming(a: any): IncomingAutomation {
  return { item: sanitizeAutomation(a), enabledExplicit: typeof a?.enabled === "boolean" };
}

/** 요청이 켜짐/꺼짐을 말하지 않았으면 저장본의 값을 유지한다. */
function resolveEnabled(
  incoming: IncomingAutomation,
  prev: DmAutomationItem | undefined,
): DmAutomationItem {
  if (incoming.enabledExplicit || !prev) return incoming.item;
  return { ...incoming.item, enabled: prev.enabled };
}

/** 저장된 목록에 자동화 한 건을 끼워 넣거나 갈아끼운다. */
function upsertOne(
  existing: DmAutomationItem[],
  incoming: IncomingAutomation,
  now: string,
): DmAutomationItem[] {
  const prev = existing.find((a) => a.id === incoming.item.id);
  const stamped = stampUpdatedAt(resolveEnabled(incoming, prev), prev, now);
  return prev
    ? existing.map((a) => (a.id === incoming.item.id ? stamped : a))
    : [...existing, stamped];
}

/** 목록 전체를 갈아끼운다(구버전 클라이언트 호환). 변경된 항목만 시각을 새로 찍는다. */
function replaceAll(
  existing: DmAutomationItem[],
  incoming: IncomingAutomation[],
  now: string,
): DmAutomationItem[] {
  const prevById = new Map(existing.map((a) => [a.id, a]));
  return incoming.map((entry) => {
    const prev = prevById.get(entry.item.id);
    return stampUpdatedAt(resolveEnabled(entry, prev), prev, now);
  });
}

/**
 * 같은 실패를 되풀이해 부르지 않기 위한 간격. 화면을 열 때 손보는 일이라 짧을수록
 * 사람이 그 시간을 로딩으로 낸다.
 */
const WEBHOOK_HEAL_COOLDOWN_MS = 10 * 60 * 1000;

/**
 * 필수 필드는 다 걸렸고 부가 필드(`message_echoes`)만 거절된 계정을 다시 시도하는 간격.
 *
 * 메타는 계정 사정에 따라 이 필드를 영구히 거절한다. 그런 계정에서 10분마다 다시
 * 시도하면 설정 화면을 열 때마다 거절 5번을 기다리게 되고, 그때마다 역인덱스를 다시
 * 써 같은 인스타그램 계정을 연동한 다른 앱 계정과 주인 자리를 주고받는다. 자동화는
 * 필수 필드만으로 완전히 동작하므로, 여기서부터는 서두를 이유가 없다.
 */
const WEBHOOK_HEAL_SETTLED_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** 기록상 다 걸려 있는 계정의 실제 구독 상태를 다시 읽어 보는 간격. */
const WEBHOOK_VERIFY_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * 웹훅 구독은 화면이 알릴 일이 아니라 서버가 끝낼 일이다.
 *
 * 예전에는 구독이 빠진 계정에 안내(발신 에코가 연결되지 않았습니다 · 버튼 클릭을 받을
 * 웹훅이 없습니다)를 띄우고 "웹훅 다시 연결" 버튼을 눌러 달라고 했다. 그런데 그 버튼이
 * 하는 일은 이 함수가 하는 일과 똑같다 — 토큰으로 `subscribed_apps` 를 다시 거는 것
 * 하나뿐이고, 사람이 판단할 것이 하나도 없다. 판단할 것이 없는 일을 화면에 물어보면,
 * 남는 것은 "뭔가 잘못됐다는 경고를 매번 보지만 내가 할 수 있는 건 버튼 하나"라는
 * 상태뿐이다. 그래서 설정 화면을 여는 길에 서버가 조용히 다시 건다.
 *
 * 이미 최신 목록으로 구독된 계정은 아무 호출도 하지 않는다. 못 걸린 계정만, 그것도
 * 10분에 한 번만 시도한다 — 메타가 계정 사정으로 특정 필드를 거절하는 경우가 있고
 * (앱 심사 범위·권한), 그때 화면을 열 때마다 실패를 되부르면 그 대기가 곧 로딩이다.
 * 필수 필드(`REQUIRED_WEBHOOK_FIELDS`)가 이미 다 걸린 계정은 자동화가 완전히 동작하는
 * 상태이므로 간격을 하루로 늘린다. 남은 것은 진단용 부가 필드뿐이고, 그 하나를 위해
 * 10분마다 거절을 되부를 이유가 없다.
 *
 * 실패는 로그로만 남긴다. 자동 DM 이 안 나가는 것은 이 화면이 아니라 발송 기록에서
 * 드러나야 하고, 사람에게 보여 줄 수 있는 다음 행동이 없는 경고는 알림이 아니다.
 */
async function healWebhookSubscription(
  username: string,
  key: string,
  input: DmSettings,
): Promise<DmSettings> {
  let data = input;
  const accessToken = data.accessToken;
  if (!accessToken) return data;
  if (String(data.webhookFields || "") === WEBHOOK_FIELDS) {
    /**
     * 기록상으로는 다 걸려 있어도 실제 구독은 메타 쪽에서 풀릴 수 있다(토큰 재발급·권한
     * 변경, 웹훅 전달 실패가 이어져 메타가 해제한 경우). 기록만 믿으면 그런 계정은 다시
     * 손볼 기회가 없어, 화면은 정상인데 자동 DM 만 이유 없이 멈춘 상태로 남는다. 하루에
     * 한 번 실제 구독 목록을 읽어 보고, 필수 필드가 빠졌으면 아래에서 다시 건다.
     */
    const lastVerified = Date.parse(String(data.webhookVerifiedAt || "")) || 0;
    if (Date.now() - lastVerified < WEBHOOK_VERIFY_INTERVAL_MS) return data;
    const verifiedAt = new Date().toISOString();
    const actual = await readSubscribedFields({
      accessToken,
      tokenSource: data.tokenSource,
      igId: data.igUserId || data.igAccountId,
    }).catch(() => null);
    if (actual === null || webhookFieldsSufficient(actual)) {
      await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) =>
        current ? { ...current, webhookVerifiedAt: verifiedAt } : null,
      ).catch((e) => console.warn("[dm-automation] webhook verify flag save failed:", (e as Error)?.message));
      return { ...data, webhookVerifiedAt: verifiedAt };
    }
    console.warn("[dm-automation] webhook subscription missing fields — re-subscribing:", actual || "(none)");
    data = { ...data, webhookFields: actual, webhookHealedAt: "" };
  }

  const lastTry = Date.parse(String(data.webhookHealedAt || "")) || 0;
  const cooldown = webhookFieldsSufficient(data.webhookFields)
    ? WEBHOOK_HEAL_SETTLED_COOLDOWN_MS
    : WEBHOOK_HEAL_COOLDOWN_MS;
  if (Date.now() - lastTry < cooldown) return data;

  const healedAt = new Date().toISOString();
  const sub = await subscribeInstagramWebhooks({
    accessToken,
    tokenSource: data.tokenSource,
    igId: data.igUserId || data.igAccountId,
  }).catch((e) => ({ ok: false as const, error: (e as Error)?.message, fields: "" }));

  const patch: Partial<DmSettings> = { webhookHealedAt: healedAt };
  if (sub.ok) {
    patch.webhookSubscribedAt = healedAt;
    patch.webhookVerifiedAt = healedAt;
    // 시도한 목록이 아니라 실제로 걸린 목록을 남긴다. 거절된 필드까지 성공으로 찍으면
    // 이 계정은 다시 손볼 대상에서 영영 빠진다.
    patch.webhookFields = sub.fields || WEBHOOK_FIELDS;
  } else {
    console.warn("[dm-automation] webhook self-heal failed:", sub.error);
    // 실제 구독을 읽어 빠진 것을 알아냈다면 그 목록을 남긴다. 그래야 다음 화면 열기부터는
    // 실패 간격(WEBHOOK_HEAL_COOLDOWN_MS)을 지키며 다시 시도한다.
    if (data.webhookFields !== input.webhookFields) patch.webhookFields = data.webhookFields;
  }

  // 역인덱스도 함께 채운다 — 이벤트가 도착해도 주인을 못 찾으면 그대로 버려진다.
  if (data.igUserId || data.igAccountId) {
    await indexDmAccount(username, [data.igUserId, data.igAccountId]).catch(() => {});
  }

  await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) =>
    current ? { ...current, ...patch } : null,
  ).catch((e) => console.warn("[dm-automation] webhook flag save failed:", (e as Error)?.message));

  return { ...data, ...patch };
}

const handle = async (req: Request, context: Context) => {
  const requested = context.params.username?.toLowerCase();
  if (!requested) {
    return Response.json({ error: "Missing username" }, { status: 400 });
  }

  // 본인(또는 관리자)만 자기 자동화를 보고 고칠 수 있다. 두 번째 계정(`<사용자명>~2`)은
  // 원래 사용자명의 주인인지 본다. 아래 `username` 은 자리 이름이라, 설정 문서 · 발송 기록 ·
  // 예약이 모두 계정마다 따로 저장된다.
  const auth = await requireDmOwner(req, requested);
  if (!auth.ok) return auth.response;
  const username = auth.name;
  const extraSlot = auth.slot >= 2;

  // 자동화 편집 직후 댓글이 달려도 웹훅이 이전 문구를 읽지 않도록 최신 설정을 보장한다.
  const store = getStore({ name: STORE_NAME, consistency: "strong" });
  const key = `dm_${username}`;

  if (req.method === "GET") {
    const stored = ((await store.get(key, { type: "json" })) as DmSettings) || DEFAULT_SETTINGS;
    /**
     * 이 화면의 기능(자동 디엠)을 사람이 직접 끊어 뒀는지.
     *
     * 연동 토큰은 세 화면이 함께 쓰므로 해제할 때 지우지 않는다. 그래서 문서에는
     * 토큰이 그대로 남아 있고, 여기서 표시를 보지 않으면 방금 끊은 사람에게 화면이
     * 계속 "연동됨"을 보여 준다. 끊어 둔 동안은 연동을 옮겨 적지도, 구독을 다시
     * 걸지도 않는다 — 둘 다 끊은 것을 되돌리는 일이다.
     */
    const dmOff = linkFeatureOff(stored as MetaLink, "dm");
    // 인사이트(또는 캠페인 등록) 화면에서 이미 계정을 붙여 뒀다면 그 연동을 그대로
    // 쓴다. 같은 계정에 같은 동의 화면을 두 번 지나게 할 이유가 없다. 자동 디엠에
    // 쓸 수 있는 토큰이 이미 있으면 아무 일도 일어나지 않는다.
    // 두 번째 계정은 이 화면에서 직접 붙인 계정만 쓴다. 인사이트 · 캠페인 연동은 1번 계정의
    // 것이라, 옮겨 적으면 두 자리에 같은 계정이 들어간다.
    const linked = extraSlot ? stored : await adoptSharedInstagramLink(username, stored);
    // 구독이 빠져 있으면 여기서 다시 건다. 화면에 경고를 띄우는 대신이다.
    // 위에서 옮겨 적은 연동에는 구독이 없으므로, 여기서 처음 걸린다.
    const data = dmOff ? linked : await healWebhookSubscription(username, key, linked);
    const { accessToken, ownerAuthUserId, ...safe } = data;
    const sendSpeed = normalizeDmSendSpeed(data.sendSpeed ?? DM_SEND_SPEED_DEFAULT);
    // 저장한 뒤 다른 계정으로 다시 연동했어도 발송기가 같은 속도를 읽도록 맞춰 둔다.
    if (!dmOff && data.sendSpeed != null && (data.igUserId || data.igAccountId)) {
      await writeDmSendSpeed([data.igUserId, data.igAccountId], sendSpeed)
        .catch((e) => console.warn("[dm-automation] send speed sync failed:", (e as Error)?.message));
    }
    // 관리자가 대신 열었을 때는 관리자 본인 ID 가 아니라 이 설정의 주인 ID 로 판정한다.
    // 관리자 ID 를 넘기면 관리자에게 부여된 멤버십이 이 계정의 것으로 옮겨 적힌다
    // (operator-membership-grants 가 조회 때 사용자명을 맞춰 고쳐 쓴다).
    const dmAccess = await dmAutomationStatus(
      username,
      auth.isAdmin ? data.ownerAuthUserId || null : auth.userId,
      { fresh: true },
    );
    return Response.json({
      ...DEFAULT_SETTINGS,
      ...safe,
      automations: Array.isArray(data.automations) ? data.automations : [],
      // 예전에 저장된 문서에는 이 두 블록이 없다. 화면이 `undefined` 를 만나
      // 빈 화면을 그리지 않도록 기본값으로 채워 내려준다.
      faq: { ...DEFAULT_SETTINGS.faq!, ...(data.faq || {}) },
      aiConsult: { ...DEFAULT_SETTINGS.aiConsult!, ...(data.aiConsult || {}) },
      aiConsultAvailable: aiConsultAvailable(),
      direct: {
        greeting: { ...DEFAULT_SETTINGS.direct!.greeting, ...(data.direct?.greeting || {}) },
        replies: Array.isArray(data.direct?.replies) ? data.direct!.replies : [],
      },
      connected: !dmOff && Boolean(accessToken) && Boolean(data.igUserId || data.igAccountId),
      sendSpeed,
      hasAccessToken: !dmOff && Boolean(accessToken),
      /**
       * 어떤 웹훅 필드가 걸려 있는지. 화면은 이 값으로 경고를 띄우지 않는다 —
       * 구독은 위 healWebhookSubscription 이 책임진다. 진단이 필요할 때 응답만 보고
       * 판단할 수 있도록 목록 자체는 남겨 둔다.
       */
      webhookFields: String(data.webhookFields || ""),
      // 2단계 발송(미끼 → 본 메시지)이 막혀 기존 1통 카드로 자동 전환돼 있는지.
      baitHealth: await readBaitHealth(username).catch(() => null),
      // 자동 디엠 이용 자격. 인플루언서는 브랜드 매칭받기 등록, 브랜드는 자동 디엠 플랜
      // 구독으로 열린다. 화면이 어떤 안내를 띄울지 고를 수 있게 이유까지 함께 내려준다.
      entitled: dmAccess.allowed,
      dmAccess,
      requiredTier: DM_AUTOMATION_TIER,
    });
  }

  if (req.method === "POST") {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
    }
    const now = new Date().toISOString();

    // 연동 해제
    if (body?.action === "disconnect") {
      // 여기서 끊는 것은 자동 디엠뿐이다. 연동 토큰은 인사이트와 브랜드 매칭받기가
      // 함께 쓰고 있어 지우지 않는다 — 지우면 이 사람이 고르지 않은 두 기능까지
      // 멈춘다. 대신 자동화를 내리고, 웹훅 구독과 역인덱스를 풀어 이벤트 자체가
      // 오지 않게 한다. 자동 응답 문구는 남는다.
      await disconnectLinkFeature(username, "dm");
      // 빠르게 보여주려고 보관해 둔 게시물 목록은 여기서 버린다. 남겨 두면 다른
      // 계정으로 다시 연동한 사람이 잠시나마 예전 계정의 게시물을 보게 된다.
      await clearFeedCache(username);
      return Response.json({ success: true, connected: false });
    }

    /**
     * 발송 현황 — 지금까지 나간 답글·DM 수와 대기열에서 나갈 차례를 기다리는 수.
     * 발송 속도 위에 보여 주는 읽기 전용 값이라 플랜과 무관하게 응답한다.
     * 발송 기록(dm_send_attempts)은 8일만 보관하므로 "오늘"과 "최근 1시간"만 센다.
     */
    /**
     * AI 공구 상담원 현황 — 누적 숫자와 인플루언서가 넘겨받은 대화 목록.
     * 목록에는 고객 표시 이름 · 아이디와 마지막 질문만 싣는다(전화번호 · 주문 정보는 없다).
     */
    if (body?.action === "aiConsultStatus") {
      const [stats, threads] = await Promise.all([readStats(username), listHandedOff(username)]);
      const handedOff = await Promise.all(threads.map(async (t) => {
        const c = await getDmContact(username, t.igsid).catch(() => null);
        return {
          igsid: t.igsid,
          name: c?.name || "",
          handle: c?.username || "",
          productName: t.productName || "",
          reason: t.handoffReason || "",
          question: t.lastQuestion || "",
          at: t.handedOffAt || t.updatedAt,
          // AI 가 그 대화에서 계속 답하고 있는지(아니면 인플루언서가 이어받은 상태).
          aiActive: t.stage !== "human",
        };
      }));
      return Response.json({
        success: true,
        stats: { started: stats.started, answered: stats.answered, handoffs: stats.handoffs },
        lastAiError: (stats as any).lastAiError || null,
        handedOff,
      });
    }

    /** 넘겨받은 대화를 AI 에게 다시 맡긴다(다음 고객 메시지부터 AI 가 답한다). */
    if (body?.action === "aiConsultResume") {
      const igsid = String(body?.igsid || "").slice(0, 64);
      if (!/^\d{5,30}$/.test(igsid)) return Response.json({ error: "대화를 찾지 못했어요." }, { status: 400 });
      const ok = await resumeThread(username, igsid);
      return ok
        ? Response.json({ success: true })
        : Response.json({ error: "72시간이 지나 끝난 대화예요. 고객이 상담 버튼을 다시 누르면 새로 시작돼요." }, { status: 404 });
    }

    if (body?.action === "sendStats") {
      const stored = (await store.get(key, { type: "json" })) as DmSettings | null;
      const ids = [...new Set([stored?.igUserId, stored?.igAccountId].map((v) => String(v || "")).filter(Boolean))];
      if (ids.length === 0) {
        return Response.json({ success: true, sentToday: 0, sentHour: 0, pending: 0, scheduled: 0 });
      }
      // 한국 시간 자정 기준 "오늘".
      const kstNow = new Date(Date.now() + 9 * 3600_000);
      const todayStart = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate()) - 9 * 3600_000).toISOString();
      const hourAgo = new Date(Date.now() - 3600_000).toISOString();
      const nowIso = new Date().toISOString();
      const db = getSupabaseServer();
      const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
        const { count: n, error } = await q;
        if (error) throw error;
        return n || 0;
      };
      try {
        const [sentToday, sentHour, pending, scheduled] = await Promise.all([
          count(db.from("dm_send_attempts").select("id", { count: "exact", head: true })
            .in("ig_account_id", ids).eq("status", "sent").gte("created_at", todayStart)),
          count(db.from("dm_send_attempts").select("id", { count: "exact", head: true })
            .in("ig_account_id", ids).eq("status", "sent").gte("created_at", hourAgo)),
          // 발송 시각이 됐지만 속도 제한으로 차례를 기다리는(또는 지금 처리 중인) 건.
          count(db.from("dm_jobs").select("id", { count: "exact", head: true })
            .in("ig_account_id", ids).or(`status.eq.processing,and(status.eq.pending,due_at.lte."${nowIso}")`)),
          // 예약 시각이 아직 오지 않은 건.
          count(db.from("dm_jobs").select("id", { count: "exact", head: true })
            .in("ig_account_id", ids).eq("status", "pending").gt("due_at", nowIso)),
        ]);
        return Response.json(
          { success: true, sentToday, sentHour, pending, scheduled },
          { headers: { "Cache-Control": "private, no-store" } },
        );
      } catch (e) {
        console.warn("[dm-automation] send stats failed:", (e as Error)?.message);
        return Response.json({ error: "발송 현황을 불러오지 못했습니다." }, { status: 503 });
      }
    }

    /**
     * 답글/DM 발송 속도(시간당 발송량) 저장. 즉시 반영된다.
     *
     * 계정 보호용 설정이라 플랜과 무관하게 언제든 바꿀 수 있다 — 속도를 낮추려는
     * 사람을 결제 안내로 막을 이유가 없다.
     */
    if (body?.action === "saveSendSpeed") {
      const raw = Number(body?.sendSpeed);
      if (!Number.isFinite(raw) || raw < DM_SEND_SPEED_MIN || raw > DM_SEND_SPEED_MAX) {
        return Response.json(
          {
            error: `시간당 발송량은 ${DM_SEND_SPEED_MIN}~${DM_SEND_SPEED_MAX}건 사이로 설정해 주세요.`,
            code: "INVALID_SEND_SPEED",
          },
          { status: 400 },
        );
      }
      const sendSpeed = normalizeDmSendSpeed(raw);
      let stored: DmSettings | null;
      try {
        stored = await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) => ({
          ...DEFAULT_SETTINGS,
          ...(current || {}),
          sendSpeed,
          updatedAt: now,
        }));
      } catch (e) {
        if (e instanceof BlobWriteConflictError) {
          return Response.json(
            {
              error: "다른 저장이 동시에 진행돼 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.",
              code: "SAVE_CONFLICT",
            },
            { status: 409 },
          );
        }
        throw e;
      }
      if (stored?.igUserId || stored?.igAccountId) {
        await writeDmSendSpeed([stored.igUserId, stored.igAccountId], sendSpeed);
      }
      return Response.json({ success: true, sendSpeed });
    }

    // 자동화 저장/켜기는 프로 플랜에서만 가능하다. (연동 해제는 위에서 이미 처리 — 플랜과
    // 무관하게 언제든 계정을 끊을 수 있어야 한다.) 관리자가 대신 저장할 때는 설정 주인의
    // ID 로 판정한다(위 GET 과 같은 이유).
    const planOwnerId = auth.isAdmin
      ? (((await store.get(key, { type: "json" })) as DmSettings | null)?.ownerAuthUserId || null)
      : auth.userId;
    const access = await dmAutomationStatus(username, planOwnerId);
    if (access.lookupFailed) {
      // 판정 근거를 못 읽은 것을 "플랜 없음"으로 안내하면 이용 중인 사람이 결제 안내를 본다.
      return Response.json(
        { error: "이용 자격을 확인하지 못했습니다. 잠시 후 다시 저장해 주세요.", code: "DM_ACCESS_LOOKUP_FAILED" },
        { status: 503 },
      );
    }
    if (!access.allowed) {
      return Response.json(
        {
          error: access.creatorRequired
            ? "자동 디엠은 크리에이터 승인 후 사용할 수 있어요. 크리에이터 지원서를 내면 담당자가 확인 후 승인해 드립니다."
            : DM_AUTOMATION_REQUIRED_MESSAGE,
          code: "DM_AUTOMATION_PLAN_REQUIRED",
          requiredTier: DM_AUTOMATION_TIER,
        },
        { status: 403 },
      );
    }

    /**
     * "자주 묻는 질문"(아이스브레이커) 저장.
     *
     * 우리 블롭에만 저장하면 DM 창에는 아무것도 보이지 않는다. 이 값은 인스타그램
     * 프로필에 등록되는 것이라 저장할 때마다 Graph API 로 밀어 넣어야 한다. 등록
     * 결과(성공 시각 / 실패 이유)를 문서에 함께 남겨 화면에서 상태를 그대로 보여준다
     * — 실패를 조용히 넘기면 사용자는 "저장했는데 버튼이 없다"의 이유를 알 수 없다.
     *
     * 저장 순서가 중요하다. 먼저 문서에 쓰고(사용자가 입력한 내용은 무슨 일이
     * 있어도 잃지 않는다), 그다음 인스타그램에 등록한다.
     */
    /**
     * AI 공구 상담원 저장.
     *
     * 문서에 먼저 쓰고, 그다음 인스타그램에 고정 메뉴 · 아이스브레이커를 올린다(끄면 내린다).
     * 아이스브레이커는 질문 버튼과 한 묶음이라 질문 목록까지 함께 다시 등록한다.
     */
    if (body?.action === "saveAiConsult") {
      const aiConsult = sanitizeAiConsult(body?.aiConsult);
      if (aiConsult.enabled && !aiConsultAvailable()) {
        return Response.json(
          { error: "AI 공구 상담원은 아직 오픈 준비 중이에요. 열리면 바로 켤 수 있어요.", code: "AI_CONSULT_UNAVAILABLE" },
          { status: 400 },
        );
      }
      let stored: DmSettings | null;
      try {
        stored = await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) => {
          const existing = { ...DEFAULT_SETTINGS, ...(current || {}) };
          return {
            ...existing,
            aiConsult: { ...aiConsult, syncedAt: undefined, syncError: undefined },
            ownerAuthUserId: !auth.isAdmin && auth.userId ? auth.userId : existing.ownerAuthUserId,
            updatedAt: now,
          };
        });
      } catch (e) {
        if (e instanceof BlobWriteConflictError) {
          return Response.json(
            { error: "다른 저장이 동시에 진행돼 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", code: "SAVE_CONFLICT" },
            { status: 409 },
          );
        }
        throw e;
      }

      const current = { ...DEFAULT_SETTINGS, ...(stored || {}) };
      if (!current.accessToken) {
        return Response.json({
          success: true,
          aiConsult: current.aiConsult,
          warning: "인스타그램 계정을 연동하면 DM 창에 상담 버튼이 표시됩니다.",
        });
      }

      const ig = {
        accessToken: current.accessToken,
        tokenSource: current.tokenSource,
        igId: current.igUserId || current.igAccountId,
      };
      const on = aiConsultActive(current);
      const menu = on ? await syncAiConsultMenu(ig) : await clearAiConsultMenu(ig);
      const entries = iceBreakerEntriesFor(current);
      const ice = entries.length > 0
        ? await syncIceBreakers({ ...ig, entries })
        : await clearIceBreakers(ig);

      const syncError = [menu.ok ? "" : `고정 메뉴: ${menu.error}`, ice.ok ? "" : `질문 버튼: ${ice.error}`]
        .filter(Boolean)
        .join(" / ") || undefined;
      const syncedAt = !syncError && on ? new Date().toISOString() : undefined;
      const faqSyncedAt = ice.ok && entries.some((e) => e.payload !== AI_CONSULT_START_PAYLOAD)
        ? new Date().toISOString()
        : undefined;
      await mutateBlobJSON<DmSettings>(STORE_NAME, key, (doc) =>
        doc
          ? {
              ...doc,
              aiConsult: { ...aiConsult, syncedAt, syncError },
              faq: doc.faq ? { ...doc.faq, syncedAt: faqSyncedAt, syncError: ice.ok ? undefined : ice.error } : doc.faq,
            }
          : null,
      ).catch((e) => console.warn("[dm-automation] ai consult sync flag save failed:", (e as Error)?.message));

      const faqCount = current.faq?.enabled ? (current.faq.items || []).length : 0;
      const warning = [
        !current.enabled && aiConsult.enabled
          ? "자동 발송 스위치가 꺼져 있어 상담 버튼을 DM 창에 올리지 않았습니다. 스위치를 켜면 함께 올라갑니다."
          : "",
        on && faqCount > ICE_BREAKER_MAX - 1
          ? `상담 버튼이 첫 칸을 써서 자주 묻는 질문은 ${ICE_BREAKER_MAX - 1}개까지만 보여요. 마지막 질문 ${faqCount - (ICE_BREAKER_MAX - 1)}개는 DM 창에서 빠졌어요.`
          : "",
      ].filter(Boolean).join(" ") || undefined;

      return Response.json({
        success: !syncError,
        aiConsult: { ...aiConsult, syncedAt, syncError },
        error: syncError,
        warning,
      });
    }

    if (body?.action === "saveFaq") {
      let faq: DmFaqSettings;
      try {
        faq = sanitizeFaq(body?.faq);
      } catch (e) {
        if (e instanceof InvalidLinkError) {
          return Response.json({ error: e.message, code: e.code }, { status: 400 });
        }
        throw e;
      }

      let stored: DmSettings | null;
      try {
        stored = await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) => {
          const existing = { ...DEFAULT_SETTINGS, ...(current || {}) };
          return {
            ...existing,
            // 등록 결과는 아래에서 다시 찍는다. 지금은 "아직 반영되지 않았다"로 둔다.
            faq: { ...faq, syncedAt: undefined, syncError: undefined },
            ownerAuthUserId: !auth.isAdmin && auth.userId ? auth.userId : existing.ownerAuthUserId,
            updatedAt: now,
          };
        });
      } catch (e) {
        if (e instanceof BlobWriteConflictError) {
          return Response.json(
            {
              error: "다른 저장이 동시에 진행돼 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.",
              code: "SAVE_CONFLICT",
            },
            { status: 409 },
          );
        }
        throw e;
      }

      const current = { ...DEFAULT_SETTINGS, ...(stored || {}) };
      if (!current.accessToken) {
        return Response.json({
          success: true,
          faq: current.faq,
          warning: "인스타그램 계정을 연동하면 DM 창에 질문 버튼이 표시됩니다.",
        });
      }

      /**
       * 전체 자동 발송 스위치가 꺼져 있으면 인스타그램에 올리지 않는다(올라가 있던
       * 것은 내린다).
       *
       * 웹훅은 버튼 클릭(postback)을 처리하기 전에 이 스위치를 먼저 보므로, 스위치가
       * 꺼진 채 버튼만 등록해 두면 눌러도 아무 답변이 나가지 않는 버튼이 DM 창에
       * 남는다. 화면 안내도 "스위치를 끄면 질문 버튼도 함께 내려간다"고 약속하고
       * 있다.
       */
      const switchOff = !current.enabled;
      // 상담원 버튼이 켜져 있으면 첫 칸을 내주고 질문은 남은 칸에 들어간다.
      const active = iceBreakerEntriesFor({ ...current, faq });
      const droppedFaq = current.enabled && faq.enabled
        ? faq.items.length - active.filter((e) => e.payload !== AI_CONSULT_START_PAYLOAD).length
        : 0;
      const sync = active.length > 0
        ? await syncIceBreakers({
            accessToken: current.accessToken,
            tokenSource: current.tokenSource,
            igId: current.igUserId || current.igAccountId,
            entries: active,
          })
        : await clearIceBreakers({
            accessToken: current.accessToken,
            tokenSource: current.tokenSource,
            igId: current.igUserId || current.igAccountId,
          });

      // 아무것도 등록하지 않았다면 "등록했다"고 표시하지 않는다.
      const syncedAt = sync.ok && active.length > 0 ? new Date().toISOString() : undefined;
      const syncError = sync.ok ? undefined : sync.error || "인스타그램에 등록하지 못했습니다.";
      await mutateBlobJSON<DmSettings>(STORE_NAME, key, (doc) =>
        doc ? { ...doc, faq: { ...faq, syncedAt, syncError } } : null,
      ).catch((e) => console.warn("[dm-automation] faq sync flag save failed:", (e as Error)?.message));

      /**
       * 질문 버튼을 눌렀을 때 오는 postback 이벤트를 받으려면 계정별 웹훅에
       * `messaging_postbacks` 가 들어 있어야 한다. 예전에 연동한 계정은 이 필드가
       * 없어서, 버튼은 보이는데 눌러도 답변이 나가지 않는다. 여기서 한 번 더 건다.
       */
      let webhookWarning = "";
      if (!String(current.webhookFields || "").includes("messaging_postbacks")) {
        const sub = await subscribeInstagramWebhooks({
          accessToken: current.accessToken,
          tokenSource: current.tokenSource,
          igId: current.igUserId || current.igAccountId,
        });
        if (sub.ok) {
          const achieved = sub.fields || WEBHOOK_FIELDS;
          await mutateBlobJSON<DmSettings>(STORE_NAME, key, (doc) =>
            doc
              ? { ...doc, webhookSubscribedAt: new Date().toISOString(), webhookFields: achieved }
              : null,
          ).catch(() => undefined);
          /**
           * 구독은 성공했지만 postback 필드가 빠진 경우(계정 연동 방식·앱 권한에
           * 따라 거절된다). 조용히 넘기면 "버튼은 등록됐는데 눌러도 답이 없다"의
           * 원인을 화면에서 알 수 없다.
           */
          if (!achieved.includes("messaging_postbacks")) {
            webhookWarning =
              "질문 버튼 클릭을 받을 웹훅(messaging_postbacks)을 인스타그램이 허용하지 않았습니다. " +
              "버튼은 보이지만 눌렀을 때 답변이 나가지 않을 수 있어요. 계정을 다시 연동해 주세요.";
          }
        } else {
          webhookWarning = `질문 버튼 클릭을 받을 웹훅을 연결하지 못했습니다: ${sub.error || "알 수 없는 오류"}`;
        }
      }

      const warning =
        [
          switchOff && faq.enabled && faq.items.length > 0
            ? "자동 발송 스위치가 꺼져 있어 질문 버튼을 DM 창에 올리지 않았습니다. 스위치를 켜면 함께 올라갑니다."
            : "",
          droppedFaq > 0
            ? `AI 공구 상담원 버튼이 첫 칸을 쓰고 있어 질문은 3개까지만 DM 창에 올라가요. 마지막 질문 ${droppedFaq}개는 올라가지 않았어요.`
            : "",
          webhookWarning,
        ]
          .filter(Boolean)
          .join(" ") || undefined;

      return Response.json({
        success: sync.ok,
        faq: { ...faq, syncedAt, syncError },
        error: syncError,
        warning,
      });
    }

    /**
     * DM 트리거 자동화(첫 인사말 · 키워드 자동 답장) 저장.
     *
     * 댓글 자동화와 달리 인스타그램에 등록할 것이 없다. 다만 받은 메시지를 트리거로
     * 쓰기 때문에 `messages` 웹훅 구독이 반드시 있어야 하고, 예전에 연동한 계정은
     * 그 구독이 없을 수 있어 저장할 때 한 번 확인한다.
     */
    if (body?.action === "saveDmTriggers") {
      let direct: DmDirectSettings;
      try {
        direct = sanitizeDirect(body?.direct);
      } catch (e) {
        if (e instanceof InvalidLinkError) {
          return Response.json({ error: e.message, code: e.code }, { status: 400 });
        }
        throw e;
      }

      let stored: DmSettings | null;
      try {
        stored = await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) => {
          const existing = { ...DEFAULT_SETTINGS, ...(current || {}) };
          return {
            ...existing,
            direct,
            ownerAuthUserId: !auth.isAdmin && auth.userId ? auth.userId : existing.ownerAuthUserId,
            updatedAt: now,
          };
        });
      } catch (e) {
        if (e instanceof BlobWriteConflictError) {
          return Response.json(
            {
              error: "다른 저장이 동시에 진행돼 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.",
              code: "SAVE_CONFLICT",
            },
            { status: 409 },
          );
        }
        throw e;
      }

      const current = { ...DEFAULT_SETTINGS, ...(stored || {}) };
      let webhookFields = current.webhookFields;
      if (current.accessToken && !String(webhookFields || "").includes("messages")) {
        const sub = await subscribeInstagramWebhooks({
          accessToken: current.accessToken,
          tokenSource: current.tokenSource,
          igId: current.igUserId || current.igAccountId,
        });
        if (sub.ok) {
          webhookFields = sub.fields || WEBHOOK_FIELDS;
          const subscribedAt = new Date().toISOString();
          await mutateBlobJSON<DmSettings>(STORE_NAME, key, (doc) =>
            doc ? { ...doc, webhookSubscribedAt: subscribedAt, webhookFields } : null,
          ).catch(() => undefined);
        }
      }

      return Response.json({ success: true, direct, webhookFields });
    }

    /**
     * 계정별 웹훅 구독을 다시 건다(자동 발송이 안 될 때의 자기 수리 버튼).
     *
     * 댓글 이벤트는 Meta 앱의 웹훅 등록과 **계정별 `subscribed_apps` 구독**이 둘 다
     * 있어야 도착한다. 계정 구독은 토큰 재발급·권한 변경 등으로 조용히 풀릴 수 있고,
     * 그러면 화면상 자동 발송은 켜져 있는데 댓글에 아무 일도 일어나지 않는다. 그때
     * 사용자가 직접 다시 걸 수 있어야 한다(예전에는 자동화를 저장할 때 한 번만
     * 시도하고, 성공 기록이 남아 있으면 다시 시도하지 않았다).
     */
    if (body?.action === "resubscribeWebhook") {
      const current = ((await store.get(key, { type: "json" })) as DmSettings) || DEFAULT_SETTINGS;
      if (!current.accessToken) {
        return Response.json(
          { success: false, error: "인스타그램 계정을 먼저 연동해 주세요.", code: "NOT_CONNECTED" },
          { status: 200 },
        );
      }

      const sub = await subscribeInstagramWebhooks({
        accessToken: current.accessToken,
        tokenSource: current.tokenSource,
        igId: current.igUserId || current.igAccountId,
      });

      if (!sub.ok) {
        return Response.json(
          {
            success: false,
            error:
              `웹훅 구독에 실패했습니다. (${sub.error || "알 수 없는 오류"}) ` +
              `계정을 다시 연동하면 해결되는 경우가 많습니다.`,
            code: "WEBHOOK_SUBSCRIBE_FAILED",
          },
          { status: 200 },
        );
      }

      const subscribedAt = new Date().toISOString();
      const achieved = sub.fields || WEBHOOK_FIELDS;
      await mutateBlobJSON<DmSettings>(STORE_NAME, key, (stored) =>
        stored ? { ...stored, webhookSubscribedAt: subscribedAt, webhookFields: achieved } : null,
      ).catch((e) => console.warn("[dm-automation] webhook flag save failed:", (e as Error)?.message));
      // 역인덱스도 함께 채운다 — 이벤트가 도착해도 주인을 못 찾으면 그대로 버려진다.
      await indexDmAccount(username, [current.igUserId, current.igAccountId]);

      return Response.json({
        success: true,
        webhookSubscribedAt: subscribedAt,
        webhookFields: achieved,
        echoSubscribed: achieved.includes("message_echoes"),
      });
    }

    /**
     * 요청 종류를 먼저 해석한다.
     *
     * - upsertAutomation : 편집 화면이 방금 고친 자동화 한 건만 보낸다(권장 경로).
     *   목록 전체를 보내지 않으므로, 다른 자동화를 동시에 고쳐도 서로의 변경을
     *   되돌리지 않는다.
     * - deleteAutomation : 자동화 한 건 삭제.
     * - automations      : 목록 전체 교체(구버전 클라이언트 호환).
     * - 그 외            : enabled/rules 같은 설정만 갱신.
     *
     * 링크 정규화는 저장 전에 끝내야 한다. 잘못된 링크는 400 으로 되돌려주고
     * 문서는 손대지 않는다.
     */
    let op:
      | { kind: "upsert"; incoming: IncomingAutomation }
      | { kind: "delete"; id: string }
      | { kind: "replace"; incoming: IncomingAutomation[] }
      | { kind: "settings" };
    try {
      if (body?.action === "upsertAutomation" || body?.automation) {
        const raw = body?.automation ?? body?.item;
        if (!raw || typeof raw !== "object") {
          return Response.json({ error: "automation 이 필요합니다." }, { status: 400 });
        }
        op = { kind: "upsert", incoming: readIncoming(raw) };
      } else if (body?.action === "deleteAutomation") {
        const id = String(body?.id || body?.automationId || "").trim();
        if (!id) return Response.json({ error: "삭제할 자동화 id 가 필요합니다." }, { status: 400 });
        op = { kind: "delete", id };
      } else if (Array.isArray(body?.automations)) {
        op = { kind: "replace", incoming: body.automations.map(readIncoming) };
      } else {
        op = { kind: "settings" };
      }
    } catch (e) {
      if (e instanceof InvalidLinkError) {
        // 잘못된 링크·이미지는 발송 때 조용히 빠지므로, 저장 단계에서 되돌려준다.
        return Response.json({ error: e.message, code: e.code }, { status: 400 });
      }
      throw e;
    }

    let saved: DmSettings | null;
    /**
     * 요청이 들고 온 자동화가 저장본보다 오래된 버전이면 쓰지 않고 되돌려준다.
     *
     * (다른 탭·다른 기기에서 먼저 고친 경우다. 그대로 쓰면 그쪽 수정이 사라지고,
     * 사용자는 "설정한 문구가 아닌 예전 문구가 나간다"를 다시 겪는다.)
     */
    let staleWrite = false;
    try {
      saved = await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) => {
        const existing = { ...DEFAULT_SETTINGS, ...(current || {}) };
        const stored: DmAutomationItem[] = Array.isArray(existing.automations)
          ? existing.automations
          : [];

        if (op.kind === "upsert") {
          const prev = stored.find((a) => a.id === op.incoming.item.id);
          const baseAt = Date.parse(op.incoming.item.updatedAt || "");
          const storedAt = Date.parse(prev?.updatedAt || "");
          if (prev && !Number.isNaN(baseAt) && !Number.isNaN(storedAt) && baseAt < storedAt) {
            staleWrite = true;
            return null;
          }
        }

        let automations = stored;
        if (op.kind === "upsert") automations = upsertOne(stored, op.incoming, now);
        else if (op.kind === "delete") automations = stored.filter((a) => a.id !== op.id);
        else if (op.kind === "replace") automations = replaceAll(stored, op.incoming, now);

        /**
         * 전체 스위치는 "자동 발송" 토글이 보낸 요청에서만 켠다.
         *
         * 예전 화면(그리고 브라우저에 캐시된 옛 번들)은 자동화를 저장하면서
         * `enabled: true` 를 함께 실어 보냈다. 그래서 자동 발송을 일부러 꺼 둔
         * 사람이 문구를 다듬거나 자동화 하나를 켜기만 해도 전체 스위치가 조용히
         * 다시 켜졌고, 다음 댓글에 예전에 설정해 둔 메시지가 나갔다. 끄는 요청은
         * 언제나 받아들이고, 켜는 요청은 자동화 저장에 곁들여 온 것이면 무시한다.
         */
        const wanted = typeof body.enabled === "boolean" ? body.enabled : null;
        const enabled =
          wanted === null || (wanted === true && op.kind !== "settings")
            ? existing.enabled
            : wanted;

        return {
          ...existing,
          enabled,
          automations,
          /**
           * 소유자 ID 는 본인이 저장할 때만 채운다. 관리자가 대신 저장한 경우
           * 관리자 ID 가 들어가면 발송기의 플랜 판정이 엉뚱한 사람을 조회한다.
           */
          ownerAuthUserId:
            !auth.isAdmin && auth.userId ? auth.userId : existing.ownerAuthUserId,
          // 구버전 rules 는 전달되면 갱신, 아니면 유지
          rules: Array.isArray(body.rules) ? body.rules : existing.rules || [],
          updatedAt: now,
        };
      });
    } catch (e) {
      if (e instanceof BlobWriteConflictError) {
        // 같은 계정에서 저장이 계속 겹치는 아주 드문 경우. 아무것도 쓰지 않았으니
        // 화면에서 다시 시도하게 안내한다(조용히 성공으로 넘기면 예전 설정이 남는다).
        console.warn("[dm-automation] save conflict:", (e as Error)?.message);
        return Response.json(
          {
            error: "다른 저장이 동시에 진행돼 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.",
            code: "SAVE_CONFLICT",
          },
          { status: 409 },
        );
      }
      throw e;
    }

    const next: DmSettings = { ...DEFAULT_SETTINGS, ...(saved || {}) };

    if (staleWrite) {
      // 저장본이 더 최신이다. 화면이 최신 목록으로 맞출 수 있게 함께 돌려준다.
      return Response.json(
        {
          error:
            "이 자동화가 다른 곳(다른 탭·기기)에서 먼저 수정됐습니다. 최신 설정을 불러왔으니 확인한 뒤 다시 저장해 주세요.",
          code: "STALE_AUTOMATION",
          automations: Array.isArray(next.automations) ? next.automations : [],
        },
        { status: 409 },
      );
    }

    /**
     * 웹훅 역인덱스(ig_<계정ID> → 사용자명)를 저장할 때마다 채워 둔다.
     *
     * 예전에는 OAuth 콜백에서 한 번만 기록했다. 그 코드가 없던 시절에 연동한 계정은
     * 인덱스가 비어 있어, 댓글 이벤트가 도착해도 주인을 찾지 못해 조용히 버려졌다
     * (자동 발송만 안 되고 수동 발송은 되는 상태의 원인 중 하나다).
     */
    //
    // 단, 자동 디엠을 끊어 둔 사람은 채우지 않는다. 해제할 때 인덱스와 구독을 함께
    // 풀었는데 문구를 한 번 저장하는 것만으로 되살아나면, 끊은 사람의 계정으로 자동
    // DM 이 다시 나간다. 문구 편집은 연동 없이도 되는 일이라 저장 자체는 막지 않는다.
    const dmOff = linkFeatureOff(next as MetaLink, "dm");
    if (!dmOff && (next.igUserId || next.igAccountId)) {
      await indexDmAccount(username, [next.igUserId, next.igAccountId]).catch((e) =>
        console.warn("[dm-automation] index refresh failed:", (e as Error)?.message),
      );
    }

    // 이미 연동돼 있던 계정은 OAuth 콜백을 다시 거치지 않으므로, 자동화를 저장하는
    // 시점에 한 번 계정별 웹훅 구독을 채워준다. 구독이 없으면 댓글 이벤트가 도착하지
    // 않아 자동 DM·자동 답글이 트리거되지 않는다. 성공하면 시각을 기록해 매번
    // 호출하지 않는다.
    //
    // 구독 필드 목록이 바뀌었을 때도 한 번 더 건다. 예전에 연동한 계정은 발신 메시지
    // 에코를 구독하지 않은 상태라, 이 앱을 거치지 않고 나간 자동 DM 을 감지하지 못한다.
    if (!dmOff && next.accessToken && (!next.webhookSubscribedAt || next.webhookFields !== WEBHOOK_FIELDS)) {
      const sub = await subscribeInstagramWebhooks({
        accessToken: next.accessToken,
        tokenSource: next.tokenSource,
        igId: next.igUserId || next.igAccountId,
      });
      if (sub.ok) {
        const subscribedAt = new Date().toISOString();
        const achieved = sub.fields || WEBHOOK_FIELDS;
        next.webhookSubscribedAt = subscribedAt;
        /**
         * 실제로 구독에 성공한 목록을 기록한다.
         *
         * 예전에는 시도한 목록(WEBHOOK_FIELDS)을 그대로 찍었다. 그래서 에코 필드가
         * 거절돼 `comments,messages` 로 내려앉은 계정도 "최신 목록으로 구독 완료"로
         * 표시됐고, 다시 구독을 걸어보는 일이 영영 없었다. 발신 에코를 못 받으면
         * 이 앱을 거치지 않고 나간 자동 DM 을 감지할 수 없어, 사용자는 예전 문구가
         * 어디서 오는지 확인할 방법이 없다.
         */
        next.webhookFields = achieved;
        await mutateBlobJSON<DmSettings>(STORE_NAME, key, (current) =>
          current
            ? { ...current, webhookSubscribedAt: subscribedAt, webhookFields: achieved }
            : null,
        ).catch((e) => console.warn("[dm-automation] webhook flag save failed:", (e as Error)?.message));
      } else {
        console.warn("[dm-automation] webhook subscribe failed:", sub.error);
      }
    }

    /**
     * 전체 스위치를 끄면 DM 창의 "자주 묻는 질문" 버튼도 함께 내린다(다시 켜면 올린다).
     *
     * 이 버튼은 우리 서버가 아니라 인스타그램 프로필에 등록돼 있어서, 스위치를 껐다고
     * 사라지지 않는다. 그대로 두면 상대 DM 창에는 버튼이 보이는데 눌러도 아무 답이
     * 오지 않는다 — 받는 사람에게는 그냥 고장난 계정이다.
     */
    if (op.kind === "settings" && typeof body.enabled === "boolean" && next.accessToken) {
      const faq = next.faq || DEFAULT_SETTINGS.faq!;
      const consultOn = aiConsultAvailable() && Boolean(next.aiConsult?.enabled);
      if ((faq.enabled && (faq.items || []).length > 0) || consultOn) {
        const entries = iceBreakerEntriesFor({ ...next, faq });
        const sync = next.enabled && entries.length > 0
          ? await syncIceBreakers({
              accessToken: next.accessToken,
              tokenSource: next.tokenSource,
              igId: next.igUserId || next.igAccountId,
              entries,
            })
          : await clearIceBreakers({
              accessToken: next.accessToken,
              tokenSource: next.tokenSource,
              igId: next.igUserId || next.igAccountId,
            });
        const syncedAt = sync.ok && next.enabled ? new Date().toISOString() : undefined;
        const syncError = sync.ok ? undefined : sync.error;
        next.faq = { ...faq, syncedAt, syncError };
        await mutateBlobJSON<DmSettings>(STORE_NAME, key, (doc) =>
          doc ? { ...doc, faq: { ...faq, syncedAt, syncError } } : null,
        ).catch((e) =>
          console.warn("[dm-automation] faq toggle sync save failed:", (e as Error)?.message),
        );
      }
      // 상담원 고정 메뉴도 스위치를 따라간다(꺼진 채 남아 있으면 눌러도 답이 없는 버튼이 된다).
      if (consultOn) {
        const ig = { accessToken: next.accessToken, tokenSource: next.tokenSource, igId: next.igUserId || next.igAccountId };
        const menu = next.enabled ? await syncAiConsultMenu(ig) : await clearAiConsultMenu(ig);
        if (!menu.ok) console.warn("[dm-automation] ai consult menu toggle sync failed:", menu.error);
      }
    }

    const backfillRules = !dmOff && next.enabled && next.accessToken
      ? (op.kind === "upsert"
          ? next.automations.filter((item) => item.id === op.incoming.item.id)
          : ((op.kind === "settings" && body.enabled === true) || op.kind === "replace")
            ? next.automations
            : [])
          .filter((item) => item.enabled && item.sendMode === "scheduled" && !Number.isNaN(Date.parse(item.scheduledAt)))
      : [];
    let backfillWarning = "";
    let scheduleWarning = "";
    for (const item of backfillRules) {
      try {
        await reschedulePendingCommentJobs(username, item.id, item.scheduledAt);
      } catch (e) {
        console.warn("[dm-automation] scheduled comment update failed:", (e as Error)?.message);
        scheduleWarning = "대기 중인 댓글의 예약 시각을 바꾸지 못했습니다. 잠시 후 다시 저장해 주세요.";
      }
      try {
        const url = new URL(`/api/dm-comment-backfill/${encodeURIComponent(username)}`, req.url);
        const response = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: req.headers.get("Authorization") || "",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ruleId: item.id }),
          signal: AbortSignal.timeout(5_000),
        });
        if (!response.ok) backfillWarning = "예약 전 댓글 확인을 시작하지 못했습니다. 잠시 후 자동화를 다시 저장해 주세요.";
      } catch {
        backfillWarning = "예약 전 댓글 확인을 시작하지 못했습니다. 잠시 후 자동화를 다시 저장해 주세요.";
      }
    }

    // 저장된 목록을 그대로 돌려준다. 화면이 이 응답으로 상태를 맞추면, 실제로
    // 발송에 쓰일 내용과 화면에 보이는 내용이 어긋나지 않는다.
    return Response.json({
      success: true,
      connected: !dmOff && Boolean(next.accessToken) && Boolean(next.igUserId || next.igAccountId),
      enabled: next.enabled,
      automations: Array.isArray(next.automations) ? next.automations : [],
      faq: next.faq,
      direct: next.direct,
      updatedAt: next.updatedAt,
      backfillWarning: [scheduleWarning, backfillWarning].filter(Boolean).join(" ") || undefined,
    });
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

/**
 * 웹훅 누락 댓글 확인(scheduled-dm-comment-sweep)은 자동화를 켠 계정만 순회한다.
 * 설정을 저장한 계정을 표시해 두면 다음 실행(1분 안)에서 다시 판정한다 — 방금 켠
 * 자동화가 순회 목록 갱신(10분)을 기다리지 않고, 끈 계정은 바로 빠진다.
 */
async function markSweepDirty(key: string): Promise<void> {
  const token = randomUUID();
  await mutateBlobJSON<{ dirty?: string[]; dirtyTokens?: Record<string, string> }>("dm-comment-sweep", "scheduler", (current) => ({
    ...current,
    dirty: current?.dirty?.includes(key) ? current.dirty : [...(current?.dirty || []), key],
    dirtyTokens: { ...current?.dirtyTokens, [key]: token },
  }))
    .catch((e) => console.warn("[dm-automation] sweep refresh mark failed:", (e as Error)?.message));
}

export default async (req: Request, context: Context) => {
  const action = req.method === "POST"
    ? await req.clone().json().then((body) => body?.action).catch(() => undefined)
    : undefined;
  const response = await handle(req, context);
  const username = context.params.username?.toLowerCase();
  if (req.method === "POST" && action !== "sendStats" && response.ok && username) {
    await markSweepDirty(`dm_${username}`);
  }
  return response;
};

export const config: Config = {
  path: "/api/dm-automation/:username",
};
