/**
 * Internal sign-in address for accounts created without an email.
 *
 * Customers may sign up with just a phone number. The auth system still needs
 * an address to key the account on, so we mint one from the phone number. It is
 * NEVER stored on `profiles.email`, shown to anyone, or mailed: use
 * `realEmailOrNull()` wherever an email could reach a person.
 *
 * Client-safe (no server imports).
 */

/** Lower-cased domain of every placeholder address. Never receives mail. */
export const PLACEHOLDER_EMAIL_DOMAIN = "noemail.ona.app";

/** `+234 801 234 5678` -> `p2348012345678@noemail.ona.app`; null when no digits. */
export function placeholderEmailForPhone(phone: string): string | null {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 7) return null;
  return `p${digits}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  const e = String(email ?? "").trim().toLowerCase();
  return e.endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);
}

/** The address if it is a real one, otherwise null (empty and placeholder both give null). */
export function realEmailOrNull(email: string | null | undefined): string | null {
  const e = String(email ?? "").trim();
  if (!e || isPlaceholderEmail(e)) return null;
  return e;
}
