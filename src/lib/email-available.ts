export type EmailCheck = "taken" | "ok" | "unknown";

/**
 * Ask the server whether an account already uses this email. Any failure
 * (offline, rate limit, server error) is "unknown": the wizard carries on and
 * the final signup still rejects a duplicate, so this never blocks a real user.
 */
export async function checkEmailAvailable(email: string): Promise<EmailCheck> {
  try {
    const res = await fetch("/api/auth/email-available", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) return "unknown";
    const json = (await res.json().catch(() => null)) as {
      data?: { available?: boolean };
    } | null;
    if (typeof json?.data?.available !== "boolean") return "unknown";
    return json.data.available ? "ok" : "taken";
  } catch {
    return "unknown";
  }
}

export const EMAIL_TAKEN_MESSAGE =
  "This email already has an Ona account. Log in instead, or use a different email.";
