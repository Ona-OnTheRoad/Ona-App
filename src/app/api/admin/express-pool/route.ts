import { z } from "zod";
import {
  AdminAuthError,
  logAdminAction,
  requireAdmin,
} from "@/lib/server/admin-auth";
import { apiFail, apiOk } from "@/lib/server/api-json";
import { createServiceSupabase } from "@/lib/supabase/server";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  proId: z.string().uuid(),
  active: z.boolean(),
});

/** Ids of Service Pros currently in Ona's Express pool (directly assignable). */
export async function GET() {
  if (!isSupabaseAdminConfigured()) {
    return apiFail("Supabase is not configured", 503, "supabase_not_configured");
  }
  try {
    await requireAdmin();
    const supabase = createServiceSupabase();
    const { data, error } = await supabase
      .from("ona_express_pool")
      .select("pro_id")
      .eq("active", true);
    if (error) return apiFail(error.message, 500);
    return apiOk({ active: (data ?? []).map((r) => String(r.pro_id)) });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return apiFail(e.message, e.status, "auth");
    }
    return apiFail("Failed to load the Express pool", 500);
  }
}

/**
 * Add or remove one Service Pro from the Express pool. Only approved pros can
 * join; removing never deletes history (the row is just switched off).
 */
export async function POST(req: Request) {
  if (!isSupabaseAdminConfigured()) {
    return apiFail("Supabase is not configured", 503, "supabase_not_configured");
  }
  try {
    const { session } = await requireAdmin();
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return apiFail("Invalid request", 400, "validation");
    const { proId, active } = parsed.data;

    const supabase = createServiceSupabase();

    if (active) {
      const { data: pro, error: proErr } = await supabase
        .from("repair_pro_profiles")
        .select("user_id, status")
        .eq("user_id", proId)
        .maybeSingle();
      if (proErr) return apiFail(proErr.message, 500);
      if (!pro) return apiFail("Service Pro not found", 404, "not_found");
      if (pro.status !== "approved") {
        return apiFail(
          "Only approved Service Pros can join the Express pool",
          409,
          "not_approved",
        );
      }
      const { error } = await supabase
        .from("ona_express_pool")
        .upsert({ pro_id: proId, active: true }, { onConflict: "pro_id" });
      if (error) return apiFail(error.message, 500);
    } else {
      const { error } = await supabase
        .from("ona_express_pool")
        .update({ active: false })
        .eq("pro_id", proId);
      if (error) return apiFail(error.message, 500);
    }

    await logAdminAction(session.userId, "express_pool", proId, { active });
    return apiOk({ proId, active });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return apiFail(e.message, e.status, "auth");
    }
    return apiFail("Failed to update the Express pool", 500);
  }
}
