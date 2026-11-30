import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ rate: vi.fn() }));
vi.mock("@/lib/server/modules/rate-limit", () => ({
  rateLimitAsync: m.rate,
  rateLimitUnavailableResponse: () => null,
}));

import { guardOtpVerify } from "../verify-guard";

const req = (ip = "9.9.9.9") => new Request("http://x", { headers: { "x-forwarded-for": ip } });
beforeEach(() => {
  vi.clearAllMocks();
  m.rate.mockResolvedValue({ ok: true });
});

describe("guardOtpVerify", () => {
  it("lets normal traffic through and keys the limit by phone AND ip", async () => {
    expect(await guardOtpVerify(req(), "login", "+2348012345678")).toBeNull();
    const keys = m.rate.mock.calls.map((c) => c[0].key);
    expect(keys).toEqual([
      "otp-verify:login:target:+2348012345678",
      "otp-verify:login:ip:9.9.9.9",
    ]);
  });

  it("answers 429 when either budget is spent", async () => {
    m.rate.mockResolvedValueOnce({ ok: false, retryAfterSec: 120 });
    const res = await guardOtpVerify(req(), "login", "+2348012345678");
    expect(res?.status).toBe(429);
  });
});
