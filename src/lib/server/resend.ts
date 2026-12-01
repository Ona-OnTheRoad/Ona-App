import "server-only";
import { welcomeEmail } from "@/lib/server/email/templates";
/**
 * Resend email helper (free tier: https://resend.com)
 * Env: RESEND_API_KEY, RESEND_FROM_EMAIL (e.g. Ona <onboarding@resend.dev>)
 */

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function getResendFrom(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || "Ona <onboarding@resend.dev>";
}

export async function sendResendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) {
    return { ok: false, error: "RESEND_API_KEY is not configured" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: getResendFrom(),
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      name?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: json.message || json.name || `Resend HTTP ${res.status}`,
      };
    }
    return { ok: true, id: json.id };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Resend network error",
    };
  }
}

/** Registration confirmation email after successful server signup */
export async function sendSignupConfirmationEmail(input: {
  to: string;
  fullName: string;
  accountType: "motorist" | "professional";
}): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  const { subject, html, text } = welcomeEmail({
    fullName: input.fullName,
    accountType: input.accountType,
  });
  return sendResendEmail({ to: input.to, subject, html, text });
}
