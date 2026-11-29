import "server-only";
/**
 * The public origin payment gateways must send customers back to after paying.
 *
 * Why this exists: `NEXT_PUBLIC_APP_URL` is often left at (or copied from
 * `.env.example` as) `http://localhost:3000`, and the old code also fell back
 * to localhost when it was unset. On a live deploy that sent customers to
 * their own localhost after a successful payment.
 *
 * Order:
 *  1. NEXT_PUBLIC_APP_URL, when it is a real (non-local) URL
 *  2. the host this request arrived on (set by the hosting platform)
 *  3. NEXT_PUBLIC_APP_URL local value, only when running locally
 *  4. the site's own canonical URL (never localhost on a hosted platform)
 */

import { siteUrl } from "@/lib/site";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i;

function cleanOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const v = raw.trim().replace(/^["']+|["']+$/g, "").trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

function isLocalOrigin(origin: string): boolean {
  try {
    return LOCAL_HOST.test(new URL(origin).host);
  } catch {
    return false;
  }
}

function requestOrigin(req: Request | undefined): string | null {
  if (!req) return null;
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "")
    .split(",")[0]
    .trim();
  if (!host || /[\s/\\@]/.test(host)) return null;
  const local = LOCAL_HOST.test(host);
  const proto = (req.headers.get("x-forwarded-proto") || "")
    .split(",")[0]
    .trim();
  const scheme = local ? "http" : proto === "http" ? "http" : "https";
  return cleanOrigin(`${scheme}://${host}`);
}

export function resolveAppOrigin(req?: Request): string {
  const onPlatform = Boolean(process.env.NETLIFY || process.env.VERCEL);
  const env = cleanOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (env && !isLocalOrigin(env)) return env;

  const fromReq = requestOrigin(req);
  if (fromReq && (!isLocalOrigin(fromReq) || !onPlatform)) return fromReq;

  if (env && !onPlatform) return env;
  return siteUrl();
}
