/**
 * Temporary demo / fallback OTP for every environment (including production).
 *
 * Until real SMS and email delivery is reliable enough to lock down:
 * - `336699` is accepted on every verify path
 * - a failed (or impossible) send stores `336699` and still returns success
 *   to the client; the failure is logged server-side only
 *
 * Send routes still try the real provider first when one is configured.
 * Tighten or remove this before treating production OTP as locked down.
 */
export const DEMO_OTP_CODE = "336699";

export function isDemoOtp(code: string | null | undefined): boolean {
  return String(code || "").replace(/\D/g, "") === DEMO_OTP_CODE;
}

export type OtpChannel = "phone" | "email";

/** Temporary: demo codes are allowed in every environment. */
export function isDemoOtpAllowed(_channel?: OtpChannel): boolean {
  void _channel;
  return true;
}

/**
 * Temporary: a failed or impossible send may store the demo code instead,
 * including signup, bank change and contact change, in every environment.
 */
export function isDemoFallbackAllowed(_opts: { devOnly?: boolean } = {}): boolean {
  void _opts;
  return true;
}

/** Destination key stored in phone_otps.phone for email channel */
export function emailOtpKey(email: string): string {
  return `email:${email.trim().toLowerCase()}`;
}

export function isEmailOtpKey(dest: string): boolean {
  return dest.startsWith("email:");
}
