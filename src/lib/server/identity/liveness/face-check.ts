import "server-only";
/**
 * Server-side Prembly face check for Tier 3 liveness. The only thing that may
 * mark a Service Pro face_liveness_verified (see /api/liveness/verify).
 *
 * Modes (PREMBLY_FACE_MODE):
 * - "nin_face" (default): selfie compared with the NIN holder's photo.
 *   POST /verification/nin_w_face  { number, image }
 * - "liveness": image-only liveness check.
 *   POST /verification/biometrics/face/liveliness_check  { image }
 * PREMBLY_FACE_PATH overrides the path; PREMBLY_FACE_MIN_CONFIDENCE (0-100,
 * default 80) is applied when the provider reports a confidence.
 *
 * Without a key it fails closed in production (NOT_CONFIGURED); outside
 * production a labelled local stand-in passes so the flow can be exercised.
 */
import {
  digitsOnly,
  headers,
  ID_LOOKUP_NOT_CONFIGURED,
  isProviderOutage,
  isSuccessBody,
  premblyConfig,
} from "@/lib/server/prembly-core";
import {
  classifyFaceFailure,
  faceResponseCode,
  failMessage,
  isFaceOkCode,
  providerMessageFor,
  readConfidence,
  readFaceData,
  readReference,
  type FaceFailReason,
} from "./face-fail";

export type FaceCheckMode = "nin_face" | "liveness";
export type { FaceFailReason };
export {
  classifyFaceFailure,
  normalizeConfidence,
  readConfidence,
  readFaceData,
  sanitizeProviderText,
  userMessageForFaceFail,
} from "./face-fail";

export type FaceCheckResult =
  | {
      ok: true;
      provider: "prembly" | "local";
      mode: "live" | "sandbox_format";
      checkMode: FaceCheckMode;
      reference: string;
      confidence: number | null;
      /** Raw face response code (face_data, else top level); null if none. */
      providerCode: string | null;
    }
  | {
      ok: false;
      provider: "prembly" | "local";
      mode: "live" | "sandbox_format";
      checkMode: FaceCheckMode;
      message: string;
      code: string;
      reason: FaceFailReason;
      confidence: number | null;
      /** HTTP status of the provider call; null when no call was made or it threw. */
      httpStatus: number | null;
      /** Sanitized provider text (see sanitizeProviderText); never the NIN or image. */
      providerMessage: string | null;
      /** Raw face response code (face_data, else top level); null if none. */
      providerCode: string | null;
      /** Prembly's verification reference, to report outages; null if none. */
      reference: string | null;
    };

const DEFAULT_PATHS: Record<FaceCheckMode, string> = {
  nin_face: "/verification/nin_w_face",
  liveness: "/verification/biometrics/face/liveliness_check",
};

export function faceCheckMode(): FaceCheckMode {
  return process.env.PREMBLY_FACE_MODE?.trim() === "liveness"
    ? "liveness"
    : "nin_face";
}

function minConfidence(): number {
  const raw = process.env.PREMBLY_FACE_MIN_CONFIDENCE?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : 80;
}

/** Provider said yes: success body, no explicit face mismatch, confidence ok. */
export function isFacePass(json: Record<string, unknown>): boolean {
  if (!isSuccessBody(json)) return false;
  const face = readFaceData(json);
  if (
    face &&
    (face.status === false ||
      (face.response_code != null && !isFaceOkCode(face.response_code)))
  ) {
    return false;
  }
  const confidence = readConfidence(json);
  return confidence == null || confidence >= minConfidence();
}

/** The provider could not answer, as opposed to answering "no". */
export function isFaceCheckOutage(result: FaceCheckResult): boolean {
  if (result.ok) return false;
  if (result.reason === "provider_unavailable") return true;
  return isProviderOutage({ ...result, ok: false });
}

function failResult(
  checkMode: FaceCheckMode,
  partial: Omit<
    Extract<FaceCheckResult, { ok: false }>,
    "ok" | "checkMode" | "providerCode" | "reference"
  > & { providerCode?: string | null; reference?: string | null },
): FaceCheckResult {
  return { ok: false, checkMode, providerCode: null, reference: null, ...partial };
}

/** `imageBase64` is the bare base64 body (no data: prefix). */
export async function verifyFaceWithPrembly(input: {
  imageBase64: string;
  nin?: string | null;
}): Promise<FaceCheckResult> {
  const checkMode = faceCheckMode();
  const nin = digitsOnly(input.nin || "");
  if (checkMode === "nin_face" && nin.length !== 11) {
    return failResult(checkMode, {
      provider: "local",
      mode: "sandbox_format",
      message: "A verified NIN is needed before face verification.",
      code: "NIN_REQUIRED",
      reason: "nin_required",
      confidence: null,
      httpStatus: null,
      providerMessage: null,
    });
  }

  const { apiKey, appId, baseUrl, configured } = premblyConfig();
  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      return failResult(checkMode, {
        provider: "local",
        mode: "sandbox_format",
        message: "Face verification is not available right now. Please try again later.",
        code: ID_LOOKUP_NOT_CONFIGURED,
        reason: "not_configured",
        confidence: null,
        httpStatus: null,
        providerMessage: null,
      });
    }
    return {
      ok: true,
      provider: "local",
      mode: "sandbox_format",
      checkMode,
      reference: `local-face-${Date.now()}`,
      confidence: null,
      providerCode: null,
    };
  }

  const path = process.env.PREMBLY_FACE_PATH?.trim() || DEFAULT_PATHS[checkMode];
  const body =
    checkMode === "nin_face"
      ? { number: nin, image: input.imageBase64 }
      : { image: input.imageBase64 };

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: headers(apiKey, appId),
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const confidence = readConfidence(json);
    if (!res.ok || !isFacePass(json)) {
      const reason = classifyFaceFailure({
        json,
        httpStatus: res.status,
        confidence,
        minConfidence: minConfidence(),
      });
      return failResult(checkMode, {
        provider: "prembly",
        mode: "live",
        message: failMessage(json, res.status),
        code: String(json.response_code ?? res.status),
        reason,
        confidence,
        httpStatus: res.status,
        providerMessage: providerMessageFor(json),
        providerCode: faceResponseCode(json),
        reference: readReference(json),
      });
    }
    return {
      ok: true,
      provider: "prembly",
      mode: "live",
      checkMode,
      reference: readReference(json) ?? "",
      confidence,
      providerCode: faceResponseCode(json),
    };
  } catch {
    return failResult(checkMode, {
      provider: "prembly",
      mode: "live",
      message: "Face verification network error.",
      code: "NETWORK",
      reason: "network",
      confidence: null,
      httpStatus: null,
      providerMessage: null,
    });
  }
}
