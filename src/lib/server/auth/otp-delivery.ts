import "server-only";
import { isDemoFallbackAllowed } from "@/lib/auth/demo-otp";
import { otpEmail } from "@/lib/server/email/templates";
import { isResendConfigured, sendResendEmail } from "@/lib/server/resend";
import { buildOtpMessage } from "@/lib/server/africastalking";
import { isSmsConfigured, sendSms } from "@/lib/server/sms/send";

export type OtpChannel = "phone" | "email";

/** Stable strings: the send route maps them to HTTP status and error code. */
export const OTP_DELIVERY_FAILED_MESSAGE =
  "We could not send your code. Please try again shortly.";
export const OTP_DELIVERY_UNAVAILABLE_MESSAGE =
  "Code delivery is not available right now. Please try another sign-in method.";

export type OtpDeliveryPlan =
  /** A real provider is configured: issue a random code and send it. */
  | { kind: "real" }
  /** No provider, demo fallback allowed: store the demo code, send nothing. */
  | { kind: "demo" }
  /** No provider and no demo fallback: nothing could reach the user. */
  | { kind: "unavailable" };

export function planOtpDelivery(channel: OtpChannel): OtpDeliveryPlan {
  const configured =
    channel === "phone" ? isSmsConfigured() : isResendConfigured();
  if (configured) return { kind: "real" };
  return isDemoFallbackAllowed() ? { kind: "demo" } : { kind: "unavailable" };
}

/** What the code is for; only changes the wording a user reads. */
export type OtpPurpose = "login" | "verify";

export function loginOtpSmsText(code: string): string {
  return `Ona login code: ${code}. Valid for 10 minutes. Do not share this code.`;
}

export function verifyOtpSmsText(code: string): string {
  return `Ona verification code: ${code}. Valid for 10 minutes. Do not share this code.`;
}

async function sendLoginOtpEmail(input: {
  to: string;
  code: string;
  purpose?: OtpPurpose;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { subject, html, text } = otpEmail({ code: input.code, purpose: input.purpose });
  const sent = await sendResendEmail({ to: input.to, subject, html, text });
  return sent.ok ? { ok: true } : { ok: false, error: sent.error };
}

/** Send a code through the channel's real provider. Never throws. */
export async function deliverOtp(input: {
  channel: OtpChannel;
  /** E.164 phone, or plain email address (not the `email:` storage key). */
  to: string;
  code: string;
  /**
   * App origin (https://ona.app). When given, the SMS ends with "@host #code"
   * so Chrome's WebOTP can auto-fill the code. Omit it for the plain message.
   */
  origin?: string | null;
  /** Wording only. Defaults to "login". */
  purpose?: OtpPurpose;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const sent =
      input.channel === "phone"
        ? await sendSms({
            to: input.to,
            message: input.origin
              ? buildOtpMessage(input.code, input.origin)
              : input.purpose === "verify"
                ? verifyOtpSmsText(input.code)
                : loginOtpSmsText(input.code),
          })
        : await sendLoginOtpEmail({ to: input.to, code: input.code, purpose: input.purpose });
    return sent.ok ? { ok: true } : { ok: false, error: sent.error };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "OTP delivery error",
    };
  }
}
