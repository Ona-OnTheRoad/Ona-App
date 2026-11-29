import "server-only";
/**
 * Where a payment gateway should send the customer back to after they pay.
 *
 * The origin the customer is actually on (the incoming request host) wins, so
 * Production, every Vercel Preview URL and `localhost` each return to
 * themselves. `NEXT_PUBLIC_APP_URL` is only a fallback: Next inlines it at
 * build time and it is often scoped to Production only, so relying on it alone
 * sends Preview checkouts (or builds made before it was set) to localhost.
 */

import { siteUrl } from "@/lib/site";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i;
const LOCAL_FALLBACK = "http://localhost:3000";

function onPlatform(): boolean {
  return Boolean(process.env.VERCEL || process.env.NETLIFY);
}

function toOrigin(raw: string | undefined | null): string | undefined {
  const cleaned = (raw ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
  if (!cleaned) return undefined;
  try {
    const u = new URL(cleaned);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    return u.origin;
  } catch {
    return undefined;
  }
}

function isLocalOrigin(origin: string): boolean {
  try {
    return LOCAL_HOST.test(new URL(origin).host);
  } catch {
    return false;
  }
}

function firstValue(v: string | null): string {
  return v?.split(",")[0]?.trim() ?? "";
}

/** Origin the browser used to reach us (proxy headers first), or undefined. */
export function originFromRequest(req?: Request | null): string | undefined {
  if (!req) return undefined;
  const host =
    firstValue(req.headers.get("x-forwarded-host")) ||
    firstValue(req.headers.get("host"));
  if (!host) return undefined;

  const local = LOCAL_HOST.test(host);
  // A localhost Host header on Vercel/Netlify is never a real customer.
  if (local && onPlatform()) return undefined;

  const proto =
    firstValue(req.headers.get("x-forwarded-proto")).toLowerCase() ||
    (local ? "http" : "https");
  if (proto !== "http" && proto !== "https") return undefined;
  // Never hand a gateway a plain-http, non-local return URL.
  if (!local && proto !== "https") return undefined;

  return toOrigin(`${proto}://${host}`);
}

/** The origin of the platform deployment itself (no trailing slash). */
function platformOrigin(): string | undefined {
  const e = process.env;
  if (e.URL?.trim()) return toOrigin(e.URL);
  if (e.VERCEL_PROJECT_PRODUCTION_URL?.trim()) {
    return toOrigin(`https://${e.VERCEL_PROJECT_PRODUCTION_URL.trim()}`);
  }
  if (e.VERCEL_URL?.trim()) return toOrigin(`https://${e.VERCEL_URL.trim()}`);
  return undefined;
}

/**
 * Origin to build gateway return URLs from. Order: the live request, then a
 * valid `NEXT_PUBLIC_APP_URL`, then the platform's own URL, then `siteUrl()`.
 * Localhost is only ever returned off-platform (local development).
 */
export function resolveCallbackOrigin(req?: Request | null): string {
  const fromRequest = originFromRequest(req);
  if (fromRequest) return fromRequest;

  const platform = onPlatform();
  const configured = toOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (configured && !(platform && isLocalOrigin(configured))) return configured;

  if (platform) return platformOrigin() ?? siteUrl();
  return LOCAL_FALLBACK;
}
