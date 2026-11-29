/**
 * Service Pro pipeline + profile Supabase-backed (Phase B).
 * Client may still mirror local draft; DB is source of truth when configured.
 */

import { z } from "zod";
import { clampProServiceRadiusKm } from "@/lib/profile-system";
import { apiFail, apiOk } from "@/lib/server/api-json";
import {
  canTransitionPipeline,
  type ProPipelineStatus,
} from "@/lib/server/modules/pros/pipeline";
import { writePlatformAudit } from "@/lib/server/modules/platform-audit";
import {
  partialGuarantorInputSchema,
  persistGuarantor,
} from "@/lib/server/identity/guarantor";
import { getUserFromRequest, requireUser } from "@/lib/server/auth-utils";
import { createServiceSupabase } from "@/lib/supabase/server";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  userId: z.string().uuid(),
  businessName: z.string().optional(),
  bio: z.string().optional(),
  yearsExperience: z.union([z.string(), z.number()]).optional(),
  serviceRadiusKm: z.number().optional(),
  lat: z.number().optional().nullable(),
  lng: z.number().optional().nullable(),
  /** Client may only submit its own profile for review (see CLIENT_PIPELINE_MOVES). */
  pipelineStatus: z.string().optional(),
  guarantor: partialGuarantorInputSchema.optional(),
  tools: z.array(z.unknown()).optional(),
  portfolio: z.array(z.unknown()).optional(),
  // Deliberately NOT accepted from the client (unknown keys are ignored):
  //  - bankName / bankCode: payout destination changes need the proof,
  //    duplicate-account and holder-name checks in /api/profile/update.
  //  - pipelineNotes: Care's notes; they also decide whether a "resubmit"
  //    window is open, so a client must never write them.
  //  - govIdMeta / skillProof: identity and document evidence only enters
  //    through /api/verify/* so it can be reviewed.
  //  - livenessPassedAt: only the provider check in /api/liveness/verify may
  //    set Tier 3 liveness.
});

/**
 * The only pipeline moves a pro may make themselves. Every other stage
 * (verification, review, approval, rejection, suspension) belongs to Care.
 */
const CLIENT_PIPELINE_MOVES: Record<string, string[]> = {
  draft: ["submitted"],
  rejected: ["submitted"],
};

export async function GET(req: Request) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const userId = new URL(req.url).searchParams.get("userId");
  if (!userId) return apiFail("userId required", 400);
  if (userId !== auth.userId) {
    return apiFail("Forbidden", 403, "forbidden");
  }

  if (!isSupabaseAdminConfigured()) {
    return apiOk({
      source: "client_local_store",
      message: "Supabase not configured use local draft",
      userId,
    });
  }

  const supabase = createServiceSupabase();
  const [{ data: profile }, { data: pro }, { data: motorist }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, phone, email, avatar_url, role")
        .eq("id", auth.userId)
        .maybeSingle(),
      supabase
        .from("repair_pro_profiles")
        .select("*")
        .eq("user_id", auth.userId)
        .maybeSingle(),
      // Dual-role: Care may approve Customer T2 on motorist_profiles
      supabase
        .from("motorist_profiles")
        .select(
          "identity_review_status, identity_verified_at, gov_id_kind, phone_verified, nin_verified, bvn_verified",
        )
        .eq("user_id", auth.userId)
        .maybeSingle(),
    ]);

  // Never expose encrypted bank/NIN fields on this self-profile endpoint
  // if they are present as raw secrets strip known sensitive keys for safety.
  let safePro = pro as Record<string, unknown> | null;
  if (safePro) {
    const {
      nin_encrypted: _n,
      bvn_encrypted: _b,
      bank_account_encrypted: _ba,
      gov_id_number: _g,
      ...rest
    } = safePro;
    safePro = rest;
  }

  const mot = motorist as {
    identity_review_status?: string | null;
    identity_verified_at?: string | null;
    gov_id_kind?: string | null;
    phone_verified?: boolean | null;
    nin_verified?: boolean | null;
    bvn_verified?: boolean | null;
  } | null;

  return apiOk({
    source: "supabase",
    profile,
    pro: safePro,
    /** Safe motorist identity flags for dual-role Care approval sync */
    motorist: mot
      ? {
          identity_review_status: mot.identity_review_status ?? null,
          identity_verified_at: mot.identity_verified_at ?? null,
          gov_id_kind: mot.gov_id_kind ?? null,
          phone_verified: Boolean(mot.phone_verified),
          nin_verified: Boolean(mot.nin_verified),
          bvn_verified: Boolean(mot.bvn_verified),
        }
      : null,
  });
}

export async function PATCH(req: Request) {
  if (!isSupabaseAdminConfigured()) {
    return apiOk({
      source: "client_local_store",
      message: "Supabase not configured client keeps local draft",
    });
  }

  const user = await getUserFromRequest(req);
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiFail("Invalid body", 400, "invalid_body");
  const b = parsed.data;
  if (!user || user.id !== b.userId) {
    return apiFail("Unauthorized", 403);
  }
  const supabase = createServiceSupabase();

  const { data: existing } = await supabase
    .from("repair_pro_profiles")
    .select("pipeline_status")
    .eq("user_id", b.userId)
    .maybeSingle();

  // Only the Service Pro signup creates this row (with its identity and bank
  // checks). Never create it from a profile edit.
  if (!existing) {
    return apiFail(
      "You don't have a Service Pro account yet. Finish Service Pro signup first.",
      409,
      "needs_signup",
    );
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (b.businessName !== undefined) patch.business_name = b.businessName;
  if (b.bio !== undefined) patch.bio = b.bio;
  if (b.yearsExperience !== undefined)
    patch.years_experience = String(b.yearsExperience);
  if (b.serviceRadiusKm !== undefined)
    patch.service_radius_km = clampProServiceRadiusKm(b.serviceRadiusKm);
  if (b.lat !== undefined) patch.lat = b.lat;
  if (b.lng !== undefined) patch.lng = b.lng;
  if (b.tools !== undefined) patch.tools = b.tools;
  if (b.portfolio !== undefined) patch.portfolio = b.portfolio;

  if (b.pipelineStatus) {
    const from = (existing?.pipeline_status || "draft") as string;
    const to = b.pipelineStatus;
    if (from !== to) {
      const allowed =
        CLIENT_PIPELINE_MOVES[from]?.includes(to) &&
        canTransitionPipeline(from as ProPipelineStatus, to as ProPipelineStatus);
      if (!allowed) {
        return apiFail(
          `You cannot move your profile from ${from} to ${to}. Only Care can do that.`,
          403,
          "invalid_transition",
        );
      }
      patch.pipeline_status = to;
      if (to === "submitted") patch.submitted_at = new Date().toISOString();
    }
  }

  const { data, error } = await supabase
    .from("repair_pro_profiles")
    .update(patch)
    .eq("user_id", b.userId)
    .select("*")
    .single();

  if (error) return apiFail(error.message, 500);

  if (b.guarantor !== undefined) {
    const gRes = await persistGuarantor(supabase, b.userId, b.guarantor, {
      mergeExisting: true,
    });
    if (!gRes.ok) return apiFail(gRes.error, 500);
  }

  const { data: refreshed } = await supabase
    .from("repair_pro_profiles")
    .select("*")
    .eq("user_id", b.userId)
    .maybeSingle();

  await writePlatformAudit({
    actorId: b.userId,
    actorRole: "repair_pro",
    action: "pro.profile.patch",
    targetType: "repair_pro_profiles",
    targetId: b.userId,
    newValue: { keys: Object.keys(patch) },
  });

  return apiOk({ source: "supabase", pro: refreshed || data });
}
