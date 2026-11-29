import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  originFromRequest,
  resolveCallbackOrigin,
} from "@/lib/server/request-origin";

const KEYS = [
  "VERCEL",
  "NETLIFY",
  "URL",
  "VERCEL_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "NEXT_PUBLIC_APP_URL",
] as const;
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
});

const req = (headers: Record<string, string>) =>
  new Request("http://internal/api/x", { headers });

describe("resolveCallbackOrigin", () => {
  it("uses localhost in local dev with no env and no request", () => {
    expect(resolveCallbackOrigin()).toBe("http://localhost:3000");
  });

  it("returns to the live local host in local dev", () => {
    expect(resolveCallbackOrigin(req({ host: "localhost:3001" }))).toBe(
      "http://localhost:3001",
    );
  });

  it("returns to the host the customer is on, even when APP_URL points elsewhere", () => {
    process.env.VERCEL = "1";
    process.env.NEXT_PUBLIC_APP_URL = "https://prod.example.com";
    const origin = resolveCallbackOrigin(
      req({
        "x-forwarded-host": "ona-git-feature-x.vercel.app",
        "x-forwarded-proto": "https",
      }),
    );
    expect(origin).toBe("https://ona-git-feature-x.vercel.app");
  });

  it("ignores a localhost Host header on Vercel and falls back to APP_URL", () => {
    process.env.VERCEL = "1";
    process.env.NEXT_PUBLIC_APP_URL = "https://prod.example.com/";
    expect(resolveCallbackOrigin(req({ host: "localhost:3000" }))).toBe(
      "https://prod.example.com",
    );
  });

  it("ignores a copied localhost NEXT_PUBLIC_APP_URL on Vercel", () => {
    process.env.VERCEL = "1";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "ona.example.com";
    expect(resolveCallbackOrigin()).toBe("https://ona.example.com");
  });

  it("uses VERCEL_URL when APP_URL is unset on a preview deploy", () => {
    process.env.VERCEL = "1";
    process.env.VERCEL_URL = "ona-abc123.vercel.app";
    expect(resolveCallbackOrigin()).toBe("https://ona-abc123.vercel.app");
  });

  it("never returns a plain-http non-local origin from request headers", () => {
    process.env.VERCEL = "1";
    process.env.NEXT_PUBLIC_APP_URL = "https://prod.example.com";
    expect(
      originFromRequest(
        req({ "x-forwarded-host": "evil.example", "x-forwarded-proto": "http" }),
      ),
    ).toBeUndefined();
  });

  it("takes only the first value of a comma-separated forwarded host", () => {
    process.env.VERCEL = "1";
    expect(
      resolveCallbackOrigin(
        req({
          "x-forwarded-host": "ona.example.com, proxy.internal",
          "x-forwarded-proto": "https, http",
        }),
      ),
    ).toBe("https://ona.example.com");
  });
});
