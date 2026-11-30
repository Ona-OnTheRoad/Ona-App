import "server-only";
import { createServiceSupabase } from "@/lib/supabase/server";

type Db = ReturnType<typeof createServiceSupabase>;

/**
 * Reserve one guess BEFORE checking the code.
 *
 * The old pattern read `attempts`, compared the code, then wrote `attempts + 1`.
 * Any number of simultaneous guesses all read the same count, so the limit of
 * five could be exceeded by firing many requests at once. Here the increment is
 * a compare-and-swap (`... where attempts = <value I read>`): only one of a group
 * of concurrent callers wins each step, the rest re-read and try again, and a
 * caller that can no longer get a slot is refused without its guess being
 * checked. So at most `max` guesses are ever compared per code.
 */
export async function claimOtpAttempt(
  sb: Db,
  otpId: string,
  seenAttempts: number,
  max: number,
): Promise<{ ok: true; attempts: number } | { ok: false }> {
  let current = seenAttempts;
  for (let i = 0; i < max + 2; i++) {
    if (current >= max) return { ok: false };
    const { data, error } = await sb
      .from("phone_otps")
      .update({ attempts: current + 1 })
      .eq("id", otpId)
      .eq("attempts", current)
      .is("consumed_at", null)
      .select("attempts");
    if (error) return { ok: false };
    if (data && data.length > 0) return { ok: true, attempts: current + 1 };

    // Lost the race (or the code was just used): look at the real state.
    const { data: row } = await sb
      .from("phone_otps")
      .select("attempts, consumed_at")
      .eq("id", otpId)
      .maybeSingle();
    if (!row || row.consumed_at) return { ok: false };
    current = Number(row.attempts ?? 0);
  }
  return { ok: false };
}

/**
 * Mark a code used, but only if nobody else already did. Returns false when it
 * was already consumed, so a correct code cannot be replayed by two requests.
 */
export async function consumeOtpOnce(sb: Db, otpId: string): Promise<boolean> {
  const { data, error } = await sb
    .from("phone_otps")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", otpId)
    .is("consumed_at", null)
    .select("id");
  return !error && Array.isArray(data) && data.length > 0;
}
