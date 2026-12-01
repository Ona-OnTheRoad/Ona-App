/**
 * Tier 3 face liveness: the ONLY path that may set face_liveness_verified.
 *
 * The client's challenge (blink/turn) is a UX gate; authority is the server's
 * Prembly face check on the captured selfie (see lib/server/identity/liveness).
 * A bare `passed: true` is never trusted. On provider success the selfie,
 * evidence (liveness_meta) and flags are written together, then visibility is
 * recomputed. Without Prembly in production it fails closed (503).
 * After LIVENESS_MANUAL_REVIEW_AFTER failed face matches the Pro is routed to
 * Care review (manual-review.ts) and Prembly is no longer called.
 */

import { z } from "zod";
import { apiFail, apiOk } from "@/lib/server/api-json";
import { requireUser } from "@/lib/server/auth-utils";
import { createServiceSupabase } from "@/lib/supabase/server";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import { writePlatformAudit } from "@/lib/server/modules/platform-audit";
import { serverLogger } from "@/lib/server/structured-logger";
import { ID_LOOKUP_NOT_CONFIGURED } from "@/lib/server/prembly-core";
import {
  faceCheckMode,
  isFaceCheckOutage,
  userMessageForFaceFail,
  verifyFaceWithPrembly,
} from "@/lib/server/identity/liveness/face-check";
import {
  buildLivenessMeta,
  ninOnFile,
  parseSelfie,
} from "@/lib/server/identity/liveness/evidence";
import {
  guardLivenessAttempt,
  refundLivenessAttempt,
} from "@/lib/server/identity/liveness/guard";
import { FACE_SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/server/identity/liveness/face-fail";
import { selfieImageInfo } from "@/lib/server/identity/liveness/image-info";
import {
  isManualReviewPending,
  loadLivenessMeta,
  MANUAL_REVIEW_MESSAGE,
  recordFaceFailure,
} from "@/lib/server/identity/liveness/manual-review";
import {
  loadNinLookup,
  NIN_UNCONFIRMED_MESSAGE,
} from "@/lib/server/identity/nin-lookup-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  userId: z.string().uuid().optional(),
  selfie: z.string().max(1_500_000).optional(),
  challenges: z.array(z.string().max(32)).max(12).optional(),
  durationMs: z.number().min(0).max(120_000).optional(),
});

export async function POST(req: Request) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiFail("Invalid body", 400, "invalid_body");
  const b = parsed.data;
  if (b.userId && b.userId !== auth.userId) {
    return apiFail("Forbidden", 403, "forbidden");
  }
  const userId = auth.userId;

  const selfie = parseSelfie(b.selfie);
  if (!selfie) {
    return apiFail(
      "A clear selfie photo is required for face verification.",
      400,
      "selfie_required",
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiFail("Verification is not available right now.", 503, "no_db");
  }
  const supabase = createServiceSupabase();

  // NIN problems are answered before the attempt budget: they are not face
  // attempts and no retry can pass until the NIN is fixed.
  const { data: pro } = await supabase
    .from("repair_pro_profiles")
    .select("user_id, nin_encrypted")
    .eq("user_id", userId)
    .maybeSingle();
  if (!pro) return apiFail("No Service Pro profile for this account.", 404, "not_pro");

  // Too many failed matches: Care decides now. No attempt, no provider call.
  const metaState = await loadLivenessMeta(supabase, userId);
  if (isManualReviewPending(metaState.meta)) {
    return apiFail(MANUAL_REVIEW_MESSAGE, 422, "liveness_manual_review");
  }

  const nin = faceCheckMode() === "nin_face" ? ninOnFile(pro) : null;
  if (faceCheckMode() === "nin_face") {
    if (!nin) {
      return apiFail(
        "Add your NIN (Tier 2) before face verification.",
        422,
        "nin_required",
      );
    }
    const lookup = await loadNinLookup(supabase, userId);
    if (lookup.status === "rejected") {
      return apiFail(NIN_UNCONFIRMED_MESSAGE, 422, "nin_unconfirmed");
    }
  }

  const limited = await guardLivenessAttempt(req, userId);
  if (limited) return limited;

  const result = await verifyFaceWithPrembly({ imageBase64: selfie.base64, nin });
  // Size Prembly received, to link image size to response codes.
  const image = selfieImageInfo(selfie.base64, selfie.bytes);
  const attempt = {
    challenges: b.challenges ?? [],
    durationMs: b.durationMs ?? null,
    provider: result.provider,
    mode: result.mode,
    checkMode: result.checkMode,
    imageWidth: image.width,
    imageHeight: image.height,
    imageBytes: image.bytes,
  };

  // One line per face check, pass or fail: the raw face response code and
  // Prembly's reference let us report outages to Prembly. Identifiers only:
  // never the NIN, image or provider text (that goes to audit, sanitized).
  const checkLog = {
    route: "/api/liveness/verify",
    provider: result.provider,
    operation: result.checkMode,
    ...(result.providerCode != null ? { providerCode: result.providerCode } : {}),
    ...(result.reference ? { reference: result.reference } : {}),
    ...(image.width != null ? { imageWidth: image.width } : {}),
    ...(image.height != null ? { imageHeight: image.height } : {}),
    imageBytes: image.bytes,
  };
  if (result.ok) {
    serverLogger.info("liveness.provider_passed", { ...checkLog, outcome: "passed" }, req);
  }

  if (!result.ok) {
    serverLogger.warn("liveness.provider_failed", {
      ...checkLog,
      outcome: result.reason,
      errorCode: result.code,
      ...(result.httpStatus != null ? { status: result.httpStatus } : {}),
    }, req);
    await writePlatformAudit({
      actorId: userId,
      actorRole: "repair_pro",
      action: "pro.liveness.failed",
      targetType: "repair_pro_profiles",
      targetId: userId,
      newValue: {
        ...attempt,
        code: result.code,
        reason: result.reason,
        confidence: result.confidence,
        httpStatus: result.httpStatus ?? null,
        providerMessage: result.providerMessage ?? null,
        providerCode: result.providerCode,
        reference: result.reference,
      },
    }).catch(() => undefined);
    const flagged = await recordFaceFailure(
      supabase, userId, metaState, result.reason, new Date().toISOString(),
    );
    if (flagged) {
      await writePlatformAudit({
        actorId: userId,
        actorRole: "repair_pro",
        action: "pro.liveness.manual_review",
        targetType: "repair_pro_profiles",
        targetId: userId,
        newValue: { reason: result.reason, checkMode: result.checkMode },
      }).catch(() => undefined);
      return apiFail(MANUAL_REVIEW_MESSAGE, 422, "liveness_manual_review");
    }
    // Our configuration or the provider is down (Prembly "02" and any code
    // other than 00/01): not the Pro's attempt. Give the budget back and ask
    // them to try later; never reject.
    if (result.code === ID_LOOKUP_NOT_CONFIGURED || isFaceCheckOutage(result)) {
      await refundLivenessAttempt(req, userId);
      const res = apiFail(
        result.code === ID_LOOKUP_NOT_CONFIGURED ? result.message : FACE_SERVICE_UNAVAILABLE_MESSAGE,
        503,
        "liveness_unavailable",
      );
      res.headers.set("Retry-After", "120");
      return res;
    }
    return apiFail(
      userMessageForFaceFail(result.reason),
      422,
      result.reason === "nin_not_found" ? "nin_not_found" : "liveness_failed",
    );
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("repair_pro_profiles")
    .update({
      face_liveness_verified: true,
      face_liveness_at: now,
      liveness_passed_at: now,
      face_liveness_selfie_url: selfie.dataUrl,
      liveness_meta: buildLivenessMeta(result, selfie.bytes, now),
      updated_at: now,
    })
    .eq("user_id", userId);
  if (error) {
    console.error("[liveness/verify] write failed", error.code);
    return apiFail("Could not save verification. Please try again.", 500, "db_error");
  }

  try {
    const { recomputeProVisibility } = await import("@/lib/server/pro-visibility");
    await recomputeProVisibility(supabase, userId);
  } catch {
    /* non-fatal: the ladder recomputes on the next verification event */
  }

  await writePlatformAudit({
    actorId: userId,
    actorRole: "repair_pro",
    action: "pro.liveness.passed",
    targetType: "repair_pro_profiles",
    targetId: userId,
    newValue: {
      ...attempt,
      reference: result.reference || null,
      providerCode: result.providerCode,
    },
  }).catch(() => undefined);

  return apiOk({ recorded: true, faceLivenessVerified: true, verifiedAt: now });
}
