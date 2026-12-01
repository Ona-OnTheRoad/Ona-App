import { apiFail, apiOk, NO_STORE } from "@/lib/server/api-json";
import { checkReadiness } from "@/lib/server/readiness";
import { runFullHealthCheck } from "@/lib/server/health-service";
import { AdminAuthError, requireAdmin } from "@/lib/server/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/health aggregated ops health snapshot (admin session required).
 * Public ping: GET /api/health?public=1 is shallow liveness (also the client clock sync).
 * Readiness: GET /api/health?ready=1 checks the database and Redis and returns 503
 * when either is down. Point uptime monitors at this one.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  if (searchParams.get("ready") === "1") {
    // Point uptime monitors here. 200 only when the database and Redis answer;
    // 503 otherwise, with booleans only (no error text).
    const readiness = await checkReadiness();
    const body = { ok: readiness.ok, service: "ona", ts: new Date().toISOString(), checks: readiness.checks };
    return readiness.ok
      ? apiOk(body, NO_STORE)
      : apiFail("Service degraded", 503, "degraded", { checks: readiness.checks });
  }
  if (searchParams.get("public") === "1") {
    // Shallow and cheap on purpose: clients call this to sync their clock.
    return apiOk({
      ok: true,
      service: "ona",
      ts: new Date().toISOString(),
    });
  }

  try {
    await requireAdmin();
    const snapshot = await runFullHealthCheck();
    return apiOk({ snapshot });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return apiFail(e.message, e.status, "auth");
    }
    console.error("[health]", e);
    return apiFail("Health check failed", 500);
  }
}
