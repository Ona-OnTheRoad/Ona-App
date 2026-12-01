import "server-only";
/**
 * Tier 3 manual review after repeated failed face matches. The count lives in
 * the server-only `liveness_meta` column (migration 088): `faceFailures` since
 * the last pass, and `manualReview` once the limit is reached. A pass writes a
 * fresh liveness_meta, which resets both. Care clears a pending review by
 * hand until a Care screen exists (review guide selfie-capture-quality).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FaceFailReason } from "./face-fail";

export const MANUAL_REVIEW_MESSAGE =
  "We couldn't match your photo after several tries, so our Care team will review your verification. You don't need to try again.";

/** Reasons about the face itself. NIN, outage and config failures never count. */
export const COUNTED_FACE_REASONS: ReadonlySet<FaceFailReason> = new Set([
  "match_failed",
  "low_confidence",
  "capture_quality",
  "no_usable_face",
]);

/** LIVENESS_MANUAL_REVIEW_AFTER (1-20), default 3. */
export function manualReviewAfter(): number {
  const raw = process.env.LIVENESS_MANUAL_REVIEW_AFTER?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 20 ? n : 3;
}

type Meta = Record<string, unknown>;

export type MetaState = { meta: Meta; available: boolean };

/**
 * Read liveness_meta on its own, so an environment without the column still
 * verifies (counting is then skipped instead of failing the request).
 */
export async function loadLivenessMeta(
  supabase: SupabaseClient,
  userId: string,
): Promise<MetaState> {
  const { data, error } = await supabase
    .from("repair_pro_profiles")
    .select("liveness_meta")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { meta: {}, available: false };
  const raw = (data as { liveness_meta?: unknown } | null)?.liveness_meta;
  const meta = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Meta) : {};
  return { meta, available: true };
}

export function isManualReviewPending(meta: Meta): boolean {
  const review = meta.manualReview as { status?: unknown } | undefined;
  return review?.status === "pending";
}

/**
 * Count one face failure. Returns true when this failure reaches the limit
 * and the review flag was written. Other liveness_meta fields are kept.
 */
export async function recordFaceFailure(
  supabase: SupabaseClient,
  userId: string,
  state: MetaState,
  reason: FaceFailReason,
  now: string,
): Promise<boolean> {
  if (!state.available || !COUNTED_FACE_REASONS.has(reason)) return false;
  const prev = Number(state.meta.faceFailures);
  const failures = (Number.isInteger(prev) && prev > 0 ? prev : 0) + 1;
  const reached = failures >= manualReviewAfter();
  const next: Meta = {
    ...state.meta,
    faceFailures: failures,
    lastFaceFailureAt: now,
    lastFaceFailureReason: reason,
    ...(reached
      ? { manualReview: { status: "pending", since: now, failures } }
      : {}),
  };
  const { error } = await supabase
    .from("repair_pro_profiles")
    .update({ liveness_meta: next })
    .eq("user_id", userId);
  if (error) return false;
  return reached;
}
