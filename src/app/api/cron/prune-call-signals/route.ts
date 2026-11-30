import { apiFail, apiOk } from "@/lib/server/api-json";
import { pruneCallSignals } from "@/lib/server/call-signals-prune";
import { hasSchedulerSecret } from "@/lib/server/jobs/deadlines/scheduler-auth";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Daily cron: delete call_signals rows past their retention. Scheduler secret
 * only (header, fails closed when unset); never a user token or query parameter.
 */
export async function GET(req: Request) {
  if (!hasSchedulerSecret(req)) return apiFail("Unauthorized", 401, "unauthorized");
  if (!isSupabaseAdminConfigured()) {
    return apiFail("Database not configured", 503, "no_db");
  }

  const result = await pruneCallSignals();
  if (!result.ok) {
    console.error(`[cron/prune-call-signals] delete failed: ${result.error}`);
    return apiFail("Could not prune call signals", 500, "prune_failed");
  }
  console.info(
    `[cron/prune-call-signals] deleted ${result.deleted} rows created before ${result.cutoff}`,
  );
  return apiOk({ deleted: result.deleted, cutoff: result.cutoff });
}

export async function POST(req: Request) {
  return GET(req);
}
