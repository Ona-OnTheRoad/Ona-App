/**
 * Capture one frame after the challenge and ask the server to verify it.
 * The server's provider verdict is the only thing that sets Tier 3.
 */

import { SELFIE_JPEG_QUALITY, SELFIE_MAX_WIDTH } from "./constants";

/** JPEG data URL of the current video frame, or null if none is available. */
export function captureSelfie(video: HTMLVideoElement | null): string | null {
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, SELFIE_MAX_WIDTH / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  try {
    return canvas.toDataURL("image/jpeg", SELFIE_JPEG_QUALITY);
  } catch {
    return null;
  }
}

export type SubmitResult =
  | { ok: true }
  /**
   * `countsAsFail`: the provider said no (counts toward the local lockout).
   * `retryAfterSec`: the server's attempt budget is spent (429 Retry-After).
   * `ninIssue`: the NIN on file is missing or unconfirmed; a retry cannot
   * pass until it is fixed in Tier 2 (never counts as a face attempt).
   * `manualReview`: too many failed matches; Care reviews, no retry offered.
   */
  | {
      ok: false;
      message: string;
      countsAsFail: boolean;
      retryAfterSec?: number;
      ninIssue?: boolean;
      manualReview?: boolean;
    };

/** Server error codes that mean "fix your NIN", not "try your face again". */
export const NIN_ISSUE_CODES: ReadonlySet<string> = new Set([
  "nin_required",
  "nin_unconfirmed",
  "nin_not_found",
]);

export async function submitLivenessSelfie(body: {
  userId: string;
  selfie: string;
  challenges: string[];
  durationMs: number;
}): Promise<SubmitResult> {
  try {
    const { authFetch } = await import("@/lib/api-auth-headers");
    const res = await authFetch("/api/liveness/verify", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: { recorded?: boolean };
      error?: { code?: string; message?: string };
    };
    if (res.ok && json.ok && json.data?.recorded === true) return { ok: true };
    const retryAfter = Number(res.headers.get("Retry-After"));
    return {
      ...(res.status === 429 && retryAfter > 0
        ? { retryAfterSec: retryAfter }
        : {}),
      ok: false,
      message:
        json.error?.message ||
        "Face verification did not complete. Please try again.",
      countsAsFail: json.error?.code === "liveness_failed",
      ninIssue: NIN_ISSUE_CODES.has(json.error?.code ?? ""),
      manualReview: json.error?.code === "liveness_manual_review",
    };
  } catch {
    return {
      ok: false,
      message: "Network error. Check your connection and try again.",
      countsAsFail: false,
    };
  }
}
