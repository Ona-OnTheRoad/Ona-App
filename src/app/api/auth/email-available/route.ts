import { z } from "zod";
import { apiFail, apiOk } from "@/lib/server/api-json";
import {
  rateLimitAsync,
  rateLimitUnavailableResponse,
} from "@/lib/server/modules/rate-limit";
import { clientIp } from "@/lib/server/modules/security";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import { createServiceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ email: z.string().trim().email().max(254) });

/** Carrier NAT puts many people behind one IP, so keep this generous. */
const LIMIT_PER_IP = 40;
const WINDOW_MS = 10 * 60_000;

/** Escape LIKE wildcards so `a_b@x.com` only matches itself. */
const likeLiteral = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Early duplicate-email check for the signup wizard, so people learn on the
 * contact step instead of after finishing every step. Signup itself still
 * enforces uniqueness; this is only a convenience, never a guarantee.
 * Returns just `{ available }` and is rate limited per IP (enumeration guard).
 */
export async function POST(req: Request) {
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return apiFail("Enter a valid email.", 400, "validation");
    if (!isSupabaseAdminConfigured()) return apiFail("Server not configured", 503);

    const budget = await rateLimitAsync({
      key: `email-available:${clientIp(req)}`,
      limit: LIMIT_PER_IP,
      windowMs: WINDOW_MS,
    });
    if (!budget.ok) {
      return apiFail("Too many checks. Try again shortly.", 429, "rate_limited", {
        retryAfterSec: budget.retryAfterSec,
      });
    }

    const email = parsed.data.email.toLowerCase();
    const { data, error } = await createServiceSupabase()
      .from("profiles")
      .select("id")
      .ilike("email", likeLiteral(email))
      .limit(1);
    if (error) return apiFail("Could not check this email. Try again.", 500);
    return apiOk({ available: !(data && data.length > 0) });
  } catch (e) {
    const unavailable = rateLimitUnavailableResponse(e, req);
    if (unavailable) return unavailable;
    return apiFail("Could not check this email. Try again.", 500);
  }
}
