import "server-only";
/**
 * Retention for call signaling rows (migration 017).
 *
 * A signal is only useful while a call is being set up, which takes seconds.
 * Each call leaves a dozen or more rows (offer, answer, ICE candidates,
 * hang-up) and nothing deleted them. Rows older than a day are dead weight and,
 * if never acknowledged, must not be able to ring a phone days later.
 */
import { createServiceSupabase } from "@/lib/supabase/server";

export const CALL_SIGNALS_RETENTION_HOURS = 24;

export type PruneCallSignalsResult =
  | { ok: true; deleted: number; cutoff: string }
  | { ok: false; error: string };

export async function pruneCallSignals(
  opts: { olderThanHours?: number; now?: Date } = {},
): Promise<PruneCallSignalsResult> {
  const hours = opts.olderThanHours ?? CALL_SIGNALS_RETENTION_HOURS;
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString();

  const { error, count } = await createServiceSupabase()
    .from("call_signals")
    .delete({ count: "exact" })
    .lt("created_at", cutoff);

  if (error) return { ok: false, error: error.message };
  return { ok: true, deleted: count ?? 0, cutoff };
}
