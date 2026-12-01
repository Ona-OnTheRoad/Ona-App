/**
 * Capture one frame after the challenge and ask the server to verify it.
 * The server's provider verdict is the only thing that sets Tier 3.
 */

import { livenessLog } from "@/lib/liveness/logger";
import {
  SELFIE_JPEG_QUALITIES,
  SELFIE_MAX_SIDE,
  SELFIE_TARGET_BYTES,
} from "./constants";

/** Output size: longest side at most `maxSide`, aspect kept, never upscaled. */
export function selfieSize(
  width: number,
  height: number,
  maxSide: number = SELFIE_MAX_SIDE,
): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Decoded byte size of a base64 data URL. */
export function dataUrlBytes(dataUrl: string): number {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/**
 * Encode at each quality in turn until one fits `targetBytes`. When none
 * fits, the smallest is returned (overTarget) rather than failing.
 */
export function pickEncoding(
  encode: (quality: number) => string,
  qualities: readonly number[] = SELFIE_JPEG_QUALITIES,
  targetBytes: number = SELFIE_TARGET_BYTES,
): { dataUrl: string; quality: number; bytes: number; overTarget: boolean } | null {
  let best: { dataUrl: string; quality: number; bytes: number } | null = null;
  for (const quality of qualities) {
    const dataUrl = encode(quality);
    if (!dataUrl.startsWith("data:image/jpeg")) continue;
    const bytes = dataUrlBytes(dataUrl);
    if (bytes <= targetBytes) return { dataUrl, quality, bytes, overTarget: false };
    if (!best || bytes < best.bytes) best = { dataUrl, quality, bytes };
  }
  return best ? { ...best, overTarget: true } : null;
}

/**
 * JPEG data URL of the current video frame, or null if none is available.
 * The full frame is kept (no crop); only its size and quality are reduced.
 */
export function captureSelfie(video: HTMLVideoElement | null): string | null {
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  const size = selfieSize(video.videoWidth, video.videoHeight);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  try {
    const picked = pickEncoding((q) => canvas.toDataURL("image/jpeg", q));
    if (!picked) return null;
    livenessLog("info", "selfie_encoded", {
      width: size.width,
      height: size.height,
      bytes: picked.bytes,
      quality: picked.quality,
      overTarget: picked.overTarget,
    });
    return picked.dataUrl;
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
