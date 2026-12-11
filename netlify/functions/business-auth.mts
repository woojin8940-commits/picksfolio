import { createClient } from "@supabase/supabase-js";
import type { Config } from "@netlify/functions";
import { verifyBusinessStatus } from "./_shared/nts-business.mts";
import {
  consumePhoneVerification,
  findVerifiedPhone,
  phoneNotVerifiedResponse,
} from "./_shared/phone-verification.mts";
import { requireAccountOwner } from "./_shared/user-auth.mts";
import { checkUsernameRules } from "./_shared/username-rules.mts";
import { usernameHasBlobLeftovers } from "./_shared/username-leftovers.mts";
import { attachAuthPhone } from "./_shared/auth-phone.mts";
import { resolveTeamMembership } from "./_shared/brand-team.mts";

const SUPABASE_URL = "https://rjksilpewohjvtbxrsvu.supabase.co";

function getSupabaseAdmin() {
  const serviceKey = Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY");
  return createClient(SUPABASE_URL, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * 계정은 없는데 예전 계정의 기록이 남아 있는 아이디인지(지워진 계정의 이름).
 *
 * 페이지(site_data)와, 결제 · 인스타그램 연동 기록(_shared/username-leftovers)을 함께 본다.
 * 크리에이터 가입도 같은 기준으로 막는다(auth-check-username · auth-claim-username · auth-signup).
 * 확인하지 못하면 null — 호출부는 가입을 막는다.
 */
async function usernameHasLeftovers(username: string): Promise<boolean | null> {
  try {
    if (await usernameHasBlobLeftovers(username)) return true;
    const { getDatabase } = await import("@picks/netlify-database");
    const rows = await getDatabase().sql`SELECT 1 FROM site_data WHERE username = ${username} LIMIT 1`;
    return rows.length > 0;
  } catch (e) {
    console.error("[business-auth] leftover lookup failed:", (e as Error)?.message);
    return null;
  }
}

/**
 * 가입 승인(2026-12-11). 비즈니스 가입은 운영자가 승인해야 로그인할 수 있다.
 * 승인 기록은 어필리에이트 입점 신청서(affiliate_store_applications)를 같이 쓴다 — 가입할 때
 * 'pending' 으로 만들고, 운영 콘솔의 입점 신청 화면에서 승인한다.
 * 신청서가 아예 없는 계정은 이 규칙 전에 가입한 계정이라 그대로 들어온다(대시보드에서 입점 신청).
 * 조회가 실패하면 들여보내지 않는다(fail-closed).
 */
async function signupApprovalBlock(username: string): Promise<string | null> {
  try {
    const { getDatabase } = await import("@picks/netlify-database");
    const rows = (await getDatabase().sql`
      SELECT status FROM affiliate_store_applications WHERE business_username = ${username} LIMIT 1
    `) as any[];
    const status = String(rows[0]?.status || "");
    if (!rows[0] || status === "approved") return null;
    if (status === "rejected") return "가입이 승인되지 않았어요. 자세한 내용은 픽스폴리오(woojin8940@inplace-ad.com)로 문의해 주세요.";
    return "가입 승인을 기다리고 있어요. 운영자가 확인한 뒤 승인되면 로그인할 수 있어요.";
  } catch (e) {
    console.error("[business-auth] approval lookup failed:", (e as Error)?.message);
    return "가입 승인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  }
}

/** 가입할 때 승인 대기 신청서를 만든다. 브랜드 사이트는 대표 판매 채널 · 고객 문의 링크로 같이 넣고, 나머지 판매자 정보(대표자 · 통신판매업 등)는 승인 뒤 대시보드에서 채운다. */
async function createPendingApplication(username: string, f: { company: string; businessNumber: string; brandSite: string; contactName: string; contactPhone: string; contactEmail: string }) {
  const { getDatabase } = await import("@picks/netlify-database");
  const id = `asa_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  await getDatabase().sql`
    INSERT INTO affiliate_store_applications
      (id, business_username, business_name, business_number, brand_name, channel_url, categories,
       contact_name, contact_phone, contact_email, inquiry_url, status)
    VALUES
      (${id}, ${username}, ${f.company}, ${f.businessNumber}, ${f.company}, ${f.brandSite}, '[]'::jsonb,
       ${f.contactName}, ${f.contactPhone}, ${f.contactEmail}, ${/^https:\/\//i.test(f.brandSite) ? f.brandSite : ""}, 'pending')
    ON CONFLICT (business_username) DO NOTHING
  `;
}

export default async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const body = await req.json();
    const { action } = body;

    if (action === "login") {
      const { username, password } = body;
      if (!username || !password) {
        return Response.json({ success: false, error: "필수 정보를 입력해 주세요." });
      }

      const supabase = getSupabaseAdmin();
      const cleanUsername = username.trim().toLowerCase();
      const email = `biz_${cleanUsername}@picks.me`;

      let { data: authData, error: authError } =
        await supabase.auth.signInWithPassword({ email, password });

      // 비즈니스 로그인은 biz_ 형식으로만 찾는다. 예외는 관리자 계정 하나뿐이다 —
      // 관리자 계정은 biz_ 접두사 없이 만들어져 있으므로, 비즈니스 계정으로 찾지
      // 못했고 그 아이디가 관리자(role=admin)일 때만 관리자 계정 이메일로 다시
      // 시도한다. 이 경로로 들어온 계정은 아래에서 관리자인지 한 번 더 확인한다.
      let viaAdminFallback = false;
      if (authError && !cleanUsername.includes("@")) {
        const { data: profileByUsername } = await supabase
          .from("profiles")
          .select("email, role")
          .eq("username", cleanUsername)
          .maybeSingle();
        if (String(profileByUsername?.role || "").trim().toLowerCase() === "admin") {
          viaAdminFallback = true;
          const adminEmails = [
            String(profileByUsername?.email || "").trim().toLowerCase(),
            `${cleanUsername}@picks.me`,
          ].filter((e, i, arr) => e && arr.indexOf(e) === i);
          for (const adminEmail of adminEmails) {
            ({ data: authData, error: authError } =
              await supabase.auth.signInWithPassword({ email: adminEmail, password }));
            if (!authError) break;
          }
        }
      }

      if (authError) {
        return Response.json({ success: false, error: "존재하지 않는 정보입니다. 아이디 또는 비밀번호를 확인해 주세요." });
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", authData.user.id)
        .maybeSingle();

      const profileRole = String(profile?.role || "").trim().toLowerCase();
      if (!profile || !["admin", "operator"].includes(profileRole) || (viaAdminFallback && profileRole !== "admin")) {
        return Response.json({ success: false, error: "비즈니스 계정을 찾을 수 없습니다." });
      }

      // 초대로 들어온 직원 계정은 회사 워크스페이스로 들어간다(아이디 · 회사 이름을 회사 것으로
      // 돌려준다). 서버의 모든 확인은 user-auth 가 같은 표로 회사 계정으로 바꿔 읽는다.
      if (profileRole === "operator") {
        const signedInUser = authData.user!;
        const isTeamAccount = signedInUser.user_metadata?.brand_team_member === true;
        let team: Awaited<ReturnType<typeof resolveTeamMembership>> | null = null;
        try {
          team = await resolveTeamMembership(signedInUser.id);
        } catch (e) {
          console.error("[business-auth] team lookup failed:", (e as Error)?.message);
          if (isTeamAccount) {
            return Response.json({ success: false, error: "직원 계정을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." });
          }
        }
        if (team?.kind === "member") {
          if (!team.seated) {
            return Response.json({
              success: false,
              error: "회사의 멤버십 좌석이 없어 지금은 로그인할 수 없어요. 회사 관리자에게 좌석을 확인해 달라고 요청해 주세요.",
            });
          }
          const memberBlock = await signupApprovalBlock(team.company);
          if (memberBlock) return Response.json({ success: false, error: memberBlock });
          const { data: companyProfile } = await supabase
            .from("profiles")
            .select("username, full_name")
            .eq("username", team.company)
            .maybeSingle();
          return Response.json({
            success: true,
            username: companyProfile?.username || team.company,
            company_name: companyProfile?.full_name || "",
            role: "operator",
            team_role: "member",
            team_admin: team.isAdmin,
            member_username: team.memberUsername,
            member_name: profile.full_name || "",
            access_token: authData.session?.access_token || "",
            refresh_token: authData.session?.refresh_token || "",
          });
        }
        if (isTeamAccount) {
          return Response.json({
            success: false,
            error: "회사 팀에서 나간 직원 계정이에요. 다시 들어가려면 회사 관리자에게 새 초대 링크를 받아 주세요.",
          });
        }
      }

      if (profileRole === "operator") {
        const block = await signupApprovalBlock(String(profile.username || "").trim().toLowerCase());
        if (block) return Response.json({ success: false, error: block });
      }

      return Response.json({
        success: true,
        username: profile.username,
        company_name: profile.full_name || "",
        role: profileRole,
        ...(profileRole === "operator" ? { team_role: "owner" } : {}),
        access_token: authData.session?.access_token || "",
        refresh_token: authData.session?.refresh_token || "",
      });
    }

    if (action === "signup") {
      const { company_name, business_number, contact_person, contact_email, contact_phone, username, password } = body;

      if (!company_name || !business_number || !contact_person || !contact_email || !username || !password) {
        return Response.json({ success: false, error: "모든 필수 항목을 입력해 주세요." });
      }

      const cleanUsername = String(username).trim().toLowerCase();
      const cleanContactEmail = String(contact_email).trim().toLowerCase();
      // 브랜드 사이트(자사몰 · 홈페이지) — 가입 승인 때 운영자가 브랜드를 확인한다. 입점 신청서의 대표 판매 채널로 들어간다.
      const rawSite = String(body.brand_site || "").trim().slice(0, 500);
      const brandSite = rawSite && !/^https?:\/\//i.test(rawSite) ? `https://${rawSite}` : rawSite;
      if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(brandSite)) {
        return Response.json({ success: false, error: "브랜드 사이트 주소를 정확히 입력해 주세요." });
      }
      // 비즈니스 아이디도 같은 profiles.username 칸에 저장되므로(=같은 주소
      // 공간이다) 크리에이터 가입과 같은 규칙을 쓴다.
      const usernameRules = checkUsernameRules(cleanUsername);
      if (!usernameRules.ok) {
        return Response.json({ success: false, error: usernameRules.error });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanContactEmail)) {
        return Response.json({ success: false, error: "올바른 이메일 형식이 아닙니다." });
      }

      // 담당자 휴대폰도 서버에서 인증을 확인한다. 사업자번호는 아래에서 국세청에
      // 재조회하지만 연락처는 아무도 확인하지 않았고, 캠페인 알림 · 정산 안내가
      // 전부 이 번호로 나간다.
      const cleanContactPhone = (contact_phone || "").replace(/\D/g, "");
      if (!cleanContactPhone) {
        return Response.json({ success: false, error: "담당자 휴대폰 번호를 입력해 주세요." });
      }
      const phoneVerification = await findVerifiedPhone(cleanContactPhone, "business_signup");
      if (!phoneVerification) {
        return phoneNotVerifiedResponse();
      }

      // 국세청 사업자등록정보 상태조회로 서버 측에서 재검증한다(클라이언트 플래그를 신뢰하지 않음).
      const ntsResult = await verifyBusinessStatus(business_number);
      if (!ntsResult.verified) {
        return Response.json({
          success: false,
          error: ntsResult.error || "유효한 사업자등록번호가 아닙니다. 사업자 조회를 확인해 주세요.",
        });
      }

      const supabase = getSupabaseAdmin();
      const email = `biz_${cleanUsername}@picks.me`;

      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id")
        .eq("username", cleanUsername)
        .maybeSingle();

      if (existingProfile) {
        return Response.json({ success: false, error: "이미 사용 중인 아이디입니다." });
      }

      const leftovers = await usernameHasLeftovers(cleanUsername);
      if (leftovers === null) {
        return Response.json({ success: false, error: "아이디를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." });
      }
      if (leftovers) {
        return Response.json({ success: false, error: "이미 사용 중인 아이디입니다." });
      }

      const { data: authData, error: authError } =
        await supabase.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            company_name,
            business_number,
            business_verified: true,
            business_status: ntsResult.status || "계속사업자",
            business_verified_at: new Date().toISOString(),
            contact_person,
            contact_email: cleanContactEmail,
            contact_phone: (contact_phone || "").replace(/\D/g, ""),
          },
        });

      if (authError) {
        if (authError.message.includes("already been registered")) {
          return Response.json({ success: false, error: "이미 사용 중인 아이디입니다." });
        }
        return Response.json({ success: false, error: authError.message });
      }

      if (authData.user) {
        const { error: profileError } = await supabase.from("profiles").upsert(
          {
            id: authData.user.id,
            username: cleanUsername,
            email: cleanContactEmail,
            full_name: company_name,
            phone: (contact_phone || "").replace(/\D/g, ""),
            role: "operator",
          },
          { onConflict: "id" }
        );
        if (profileError) {
          await supabase.auth.admin.deleteUser(authData.user.id).catch(() => {});
          return Response.json({ success: false, error: "회원정보를 저장하지 못했습니다. 다시 시도해 주세요." });
        }
        await attachAuthPhone(supabase, authData.user.id, cleanContactPhone);
        // 승인 대기 신청서가 없으면 승인 없이 로그인되므로(예전 계정 취급), 만들지 못하면 가입을 되돌린다.
        try {
          await createPendingApplication(cleanUsername, {
            company: String(company_name).trim().slice(0, 100),
            businessNumber: String(business_number).replace(/\D/g, ""),
            brandSite,
            contactName: String(contact_person).trim().slice(0, 50),
            contactPhone: cleanContactPhone,
            contactEmail: cleanContactEmail,
          });
        } catch (e) {
          console.error("[business-auth] pending application failed:", (e as Error)?.message);
          await supabase.from("profiles").delete().eq("id", authData.user.id);
          await supabase.auth.admin.deleteUser(authData.user.id).catch(() => {});
          return Response.json({ success: false, error: "가입 신청을 저장하지 못했습니다. 다시 시도해 주세요." });
        }
      }

      await consumePhoneVerification(phoneVerification.id);

      return Response.json({ success: true, username: cleanUsername, pending_approval: true });
    }

    if (action === "profile") {
      const username = String(body.username || "").trim().toLowerCase().replace(/^biz\//, "");
      if (!username) {
        return Response.json({ success: false, error: "Missing username" }, { status: 400 });
      }
      const auth = await requireAccountOwner(req, username);
      if (!auth.ok) return auth.response;

      const supabase = getSupabaseAdmin();
      const [{ data: profile }, { data: authData }] = await Promise.all([
        supabase
          .from("profiles")
          .select("username, full_name, email, phone")
          .eq("id", auth.userId)
          .maybeSingle(),
        supabase.auth.admin.getUserById(auth.userId),
      ]);
      const metadata = authData?.user?.user_metadata || {};

      return Response.json({
        success: true,
        profile: profile ? {
          company_name: profile.full_name || metadata.company_name || "",
          contact_person: metadata.contact_person || "",
          contact_email: profile.email || metadata.contact_email || "",
          contact_phone: profile.phone || metadata.contact_phone || "",
        } : null,
      });
    }

    return Response.json({ success: false, error: "Unknown action" });
  } catch (err: any) {
    return Response.json({ success: false, error: err?.message || "오류가 발생했습니다." });
  }
};

export const config: Config = {
  path: "/.netlify/functions/business-auth",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: "ip" },
};
