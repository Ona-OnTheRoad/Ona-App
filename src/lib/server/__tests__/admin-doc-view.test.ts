import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import { describe, expect, it } from "vitest";
import { docViewHeaders, isAllowedDocHost, normalizeViewMime } from "../admin-doc-view";

describe("admin document viewer never runs uploaded script on the app origin", () => {
  it("passive types are shown inline", () => {
    for (const m of ["image/png", "image/jpeg", "application/pdf", "IMAGE/WEBP; charset=x"]) {
      expect(docViewHeaders(m)["Content-Disposition"]).toMatch(/^inline/);
    }
  });

  it("html, svg, js and unknown types are forced to a download with a neutral type", () => {
    for (const m of ["text/html", "image/svg+xml", "application/javascript", "text/xml", "application/xhtml+xml", "", undefined]) {
      const h = docViewHeaders(m as string);
      expect(h["Content-Type"]).toBe("application/octet-stream");
      expect(h["Content-Disposition"]).toMatch(/^attachment/);
    }
    expect(normalizeViewMime("text/html")).toBe("application/octet-stream");
  });

  it("every response is sandboxed and nosniff", () => {
    const h = docViewHeaders("image/png");
    expect(h["Content-Security-Policy"]).toMatch(/sandbox/);
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("only fetches stored documents from our own Supabase project", () => {
    const s = "https://abc.supabase.co";
    expect(isAllowedDocHost("https://abc.supabase.co/storage/v1/object/public/x/y.png", s)).toBe(true);
    for (const t of ["http://abc.supabase.co/x", "https://evil.example/x", "http://169.254.169.254/latest", "https://abc.supabase.co.evil.com/x", "not a url"]) {
      expect(isAllowedDocHost(t, s), t).toBe(false);
    }
    expect(isAllowedDocHost("https://abc.supabase.co/x", undefined)).toBe(false);
  });
});
