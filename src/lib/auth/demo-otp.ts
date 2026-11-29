/**
 * OTP storage keys.
 *
 * There is no demo or fallback OTP code anywhere in the app: every code must be
 * delivered by a real provider (SMS / email). The file name is kept so existing
 * imports keep working.
 */

/** Destination key stored in phone_otps.phone for email channel */
export function emailOtpKey(email: string): string {
  return `email:${email.trim().toLowerCase()}`;
}

export function isEmailOtpKey(dest: string): boolean {
  return dest.startsWith("email:");
}
