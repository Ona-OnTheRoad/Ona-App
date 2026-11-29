import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/server/api-json";
import { requireUser } from "@/lib/server/auth-utils";
import { deliverOtp, planOtpDelivery } from "@/lib/server/auth/otp-delivery";
import {
  rateLimitAsync,
  rateLimitUnavailableResponse,
} from "@/lib/server/modules/rate-limit";
import { clientIp } from "@/lib/server/modules/security";
import {
  CHANGE_CONTACT_RESEND_SEC,
  CHANGE_CONTACT_TTL_SEC,
  changeContactKey,
  consumeOtpByKey,
  hashChangeContactCode,
  isChangeContactConfigured,
  normalizeContactTarget,
} from "@/lib/server/otp/change-contact-otp";
import { isPlaceholderEmail } from "@/lib/placeholder-email";
import { getSupabaseAnonKey, getSupabaseUrl, isSupabaseAdminConfigured } from "@/lib/supabase/env";
import { createServiceSupabase } from "@/lib/supabase/server";
import { formatWait } from "@/lib/format-wait";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("step", [
  z.object({
    step: z.literal("send"),
    email: z.string().min(3).max(254),
    password: z.string().min(1).max(200),
  }),
  z.object({
    step: z.literal("confirm"),
    email: z.string().min(3).max(254),
    code: z.string().min(4).max(8),
  }),
]);

const HOURLY_CAP_PER_IP = 20;
const DAILY_CAP_PER_USER = 6;

/** Escape LIKE wildcards so an email like "a_b@x.com" only matches itself. */
const likeExact = (v: string) => v.replace(/[\\%_]/g, "\\$&");

/**
 * POST /api/auth/email/add
 *
 * Lets a phone-only account (signed up without an email) attach a real one.
 * - send:    needs the signed-in session AND the account password, then
 *            emails a 6-digit code to the new address
 * - confirm: checks that code, then swaps the account's hidden internal address
 *            for the real email and marks it verified
 * Accounts that already have an email use the normal change-email flow.
 */
export async function POST(req: Request) {
  if (!isSupabaseAdminConfigured()) return apiFail("Server is not configured", 503);

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return apiFail("Invalid JSON", 400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return apiFail("Enter a valid email address.", 400, "validation");
  const body = parsed.data;

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const userId = auth.userId;

  const email = normalizeContactTarget("email", body.email);
  if (!email) return apiFail("Enter a valid email address.", 400, "validation");

  const supabase = createServiceSupabase();

  // Only a phone-only account: no profile email and the hidden address on auth.
  const { data: me } = await supabase
    .from("profiles")
    .select("email")
    .eq("id", userId)
    .maybeSingle();
  const profileEmail = String((me as { email?: string | null } | null)?.email || "").trim();
  const authEmail = String(auth.user.email || "").trim().toLowerCase();
  if (profileEmail || !isPlaceholderEmail(authEmail)) {
    return apiFail(
      "This account already has an email. Change it from Contact & security.",
      409,
      "email_exists_on_account",
    );
  }

  // Already used by another account?
  const { data: rows, error: lookupErr } = await supabase
    .from("profiles")
    .select("id")
    .ilike("email", likeExact(email))
    .limit(5);
  if (lookupErr) return apiFail("Could not check this email. Try again.", 503, "lookup_failed");
  if ((rows || []).some((r) => (r as { id: string }).id !== userId)) {
    return apiFail("This email is already used on another Ona account.", 409, "in_use");
  }

  const key = changeContactKey(userId, "email", email);

  if (body.step === "confirm") {
    const checked = await consumeOtpByKey(supabase, { key, code: body.code });
    if (!checked.ok) return apiFail(checked.message, checked.status, checked.code);

    // Auth first: if the address is taken there, nothing on the profile changes.
    const swapped = await supabase.auth.admin.updateUserById(userId, {
      email,
      email_confirm: true,
    });
    if (swapped.error) {
      return apiFail("This email is already used on another Ona account.", 409, "in_use");
    }
    const { error: updErr } = await supabase
      .from("profiles")
      .update({ email, email_verified: true, updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (updErr) return apiFail("Could not save your email. Try again.", 500, "save_failed");
    return apiOk({ added: true, email });
  }

  // ── step: send ────────────────────────────────────────────────────────────
  if (planOtpDelivery("email").kind !== "real" || !isChangeContactConfigured()) {
    console.error("otp.add_email.unavailable: email provider or signing secret not configured");
    return apiFail(
      "Email verification is not available right now. Please try again later.",
      503,
      "delivery_unavailable",
    );
  }

  try {
    const ip = clientIp(req);
    if (ip !== "unknown") {
      const perIp = await rateLimitAsync({
        key: `add-email-ip:${ip}`,
        limit: HOURLY_CAP_PER_IP,
        windowMs: 60 * 60_000,
      });
      if (!perIp.ok) {
        return apiFail(`Too many code requests. Try again in ${formatWait(perIp.retryAfterSec)}.`, 429, "rate_limited", {
          retryAfterSec: perIp.retryAfterSec,
        });
      }
    }
    const perUser = await rateLimitAsync({
      key: `add-email-day:${userId}`,
      limit: DAILY_CAP_PER_USER,
      windowMs: 24 * 60 * 60_000,
    });
    if (!perUser.ok) {
      return apiFail("Too many codes requested today. Try again tomorrow.", 429, "rate_limited", {
        retryAfterSec: perUser.retryAfterSec,
      });
    }

    // The session alone is not enough to attach an address that can reset the password.
    const throwaway = createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const signed = await throwaway.auth.signInWithPassword({ email: authEmail, password: body.password });
    if (signed.error || signed.data.user?.id !== userId) {
      return apiFail("That password is not correct.", 401, "password_incorrect");
    }

    const { data: recent } = await supabase
      .from("phone_otps")
      .select("id, created_at, consumed_at")
      .eq("phone", key)
      .order("created_at", { ascending: false })
      .limit(1);
    const last = (recent?.[0] || null) as { created_at?: string; consumed_at?: string | null } | null;
    if (last?.created_at && !last.consumed_at) {
      const age = Date.now() - new Date(last.created_at).getTime();
      if (age < CHANGE_CONTACT_RESEND_SEC * 1000) {
        const wait = Math.ceil((CHANGE_CONTACT_RESEND_SEC * 1000 - age) / 1000);
        return apiFail(`Please wait ${formatWait(wait)} before requesting another code.`, 429, "resend_wait", {
          retryAfterSec: wait,
        });
      }
    }

    const code = String(randomInt(100000, 999999));
    // Deliver before storing: a failed send must not rotate a code the user holds.
    const sent = await deliverOtp({ channel: "email", to: email, code, purpose: "verify" });
    if (!sent.ok) {
      console.error("[add-email] delivery failed:", sent.error);
      return apiFail("We couldn't send the code right now. Please try again shortly.", 502, "delivery_failed");
    }

    await supabase
      .from("phone_otps")
      .update({ consumed_at: new Date().toISOString() })
      .eq("phone", key)
      .is("consumed_at", null);
    const { error: insertError } = await supabase.from("phone_otps").insert({
      phone: key,
      code_hash: hashChangeContactCode(key, code),
      expires_at: new Date(Date.now() + CHANGE_CONTACT_TTL_SEC * 1000).toISOString(),
    });
    if (insertError) return apiFail("Could not create a code. Try again.", 500);

    return apiOk({
      sent: true,
      expiresInSec: CHANGE_CONTACT_TTL_SEC,
      resendInSec: CHANGE_CONTACT_RESEND_SEC,
    });
  } catch (error) {
    const limited = rateLimitUnavailableResponse(error, req);
    if (limited) return limited;
    console.error("[add-email] failed", error);
    return apiFail("Something went wrong. Please try again.", 500);
  }
}
