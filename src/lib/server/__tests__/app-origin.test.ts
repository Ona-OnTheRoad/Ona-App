import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAppOrigin } from "@/lib/server/app-origin";

const req = (host: string, proto?: string) =>
  new Request(`https://${host}/x`, {
    headers: { "x-forwarded-host": host, ...(proto ? { "x-forwarded-proto": proto } : {}) },
  });

const KEYS = ["NEXT_PUBLIC_APP_URL", "VERCEL", "NETLIFY", "URL", "VERCEL_PROJECT_PRODUCTION_URL"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.unstubAllEnvs();
});

describe("resolveAppOrigin (payment redirect must never be localhost on a live deploy)", () => {
  it("THE BUG: localhost configured on Vercel + live request host -> the live host", () => {
    process.env.VERCEL = "1";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    expect(resolveAppOrigin(req("shop.ona.app"))).toBe("https://shop.ona.app");
  });

  it("THE BUG: variable not set at all on a live deploy -> the live host, not localhost", () => {
    process.env.VERCEL = "1";
    expect(resolveAppOrigin(req("shop.ona.app"))).toBe("https://shop.ona.app");
  });

  it("a real configured URL wins and trailing slashes are dropped", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://ona.example.com/";
    expect(resolveAppOrigin(req("preview-abc.vercel.app"))).toBe("https://ona.example.com");
  });

  it("quoted env values are cleaned", () => {
    process.env.NEXT_PUBLIC_APP_URL = '"https://ona.example.com"';
    expect(resolveAppOrigin()).toBe("https://ona.example.com");
  });

  it("local development still works (localhost request, localhost env)", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    expect(resolveAppOrigin(req("localhost:3000"))).toBe("http://localhost:3000");
  });

  it("local development without a request falls back to the local env", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    expect(resolveAppOrigin()).toBe("http://localhost:3000");
  });

  it("on a hosted platform with no usable request or env it uses the site URL, never localhost", () => {
    process.env.VERCEL = "1";
    process.env.NEXT_PUBLIC_APP_URL = "http://127.0.0.1:3000";
    expect(resolveAppOrigin()).not.toMatch(/localhost|127\.0\.0\.1/);
    expect(resolveAppOrigin()).toMatch(/^https:\/\//);
  });

  it("a localhost REQUEST host is ignored on a hosted platform", () => {
    process.env.VERCEL = "1";
    expect(resolveAppOrigin(req("localhost:3000"))).not.toContain("localhost");
  });

  it("rejects hostile host headers", () => {
    process.env.VERCEL = "1";
    const bad = new Request("https://x/x", { headers: { "x-forwarded-host": "evil.com/@a b" } });
    expect(resolveAppOrigin(bad)).not.toContain("evil.com");
  });

  it("respects an http forwarded proto only for non-https setups", () => {
    expect(resolveAppOrigin(req("staging.internal", "http"))).toBe("http://staging.internal");
    expect(resolveAppOrigin(req("shop.ona.app", "https"))).toBe("https://shop.ona.app");
  });
});
