import "server-only";
/**
 * What the admin document viewer is allowed to send back to a browser.
 *
 * Uploads are user-controlled, so the stored MIME type is untrusted: serving a
 * `data:text/html` upload inline on the app origin would run the uploader's
 * script with the admin's session. Only passive image / PDF / video types are
 * shown inline; anything else is forced to a download with a neutral type.
 */
const INLINE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "video/mp4",
  "video/webm",
]);

export function normalizeViewMime(raw: string | null | undefined): string {
  const base = String(raw || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return INLINE_MIMES.has(base) ? base : "application/octet-stream";
}

export function docExt(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  if (mime === "application/pdf") return "pdf";
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/webm") return "webm";
  if (mime === "application/octet-stream") return "bin";
  return "jpg";
}

export function docViewHeaders(rawMime: string | null | undefined): Record<string, string> {
  const mime = normalizeViewMime(rawMime);
  const safe = mime !== "application/octet-stream";
  return {
    "Content-Type": mime,
    // Unknown types are downloaded, never rendered on the app origin.
    "Content-Disposition": `${safe ? "inline" : "attachment"}; filename="ona-view.${docExt(mime)}"`,
    "Cache-Control": "private, max-age=60, no-store",
    "X-Content-Type-Options": "nosniff",
    // Belt and braces: even if a type slips through, no script runs.
    "Content-Security-Policy": "sandbox; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'",
    "X-Ona-Doc-Access": "view-only-admin-care",
  };
}

/** Only fetch stored documents from our own Supabase project (no SSRF through a stored URL). */
export function isAllowedDocHost(target: string, supabaseUrl: string | undefined): boolean {
  try {
    const t = new URL(target);
    const s = new URL(String(supabaseUrl || ""));
    return t.protocol === "https:" && t.hostname === s.hostname;
  } catch {
    return false;
  }
}
