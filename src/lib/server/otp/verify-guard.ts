import "server-only";
import { apiFail } from "@/lib/server/api-json";
import { formatWait } from "@/lib/format-wait";
import {
  rateLimitAsync,
  rateLimitUnavailableResponse,
} from "@/lib/server/modules/rate-limit";
import { clientIp } from "@/lib/server/modules/security";

/**
 * Throttle code-guessing per phone/email AND per IP, on top of the per-code
 * attempt limit. Generous enough for real people on shared mobile networks.
 * Returns a response to send, or null to carry on.
 */
export async function guardOtpVerify(
  req: Request,
  scope: string,
  target: string,
): Promise<Response | null> {
  try {
    const checks: Array<{ key: string; limit: number }> = [
      { key: `otp-verify:${scope}:target:${target}`, limit: 30 },
    ];
    const ip = clientIp(req);
    if (ip && ip !== "unknown") checks.push({ key: `otp-verify:${scope}:ip:${ip}`, limit: 100 });
    for (const c of checks) {
      const r = await rateLimitAsync({ key: c.key, limit: c.limit, windowMs: 10 * 60_000 });
      if (!r.ok) {
        return apiFail(
          `Too many attempts. Try again in ${formatWait(r.retryAfterSec)}.`,
          429,
          "rate_limited",
        );
      }
    }
    return null;
  } catch (e) {
    const unavailable = rateLimitUnavailableResponse(e, req);
    if (unavailable) return unavailable;
    throw e;
  }
}
