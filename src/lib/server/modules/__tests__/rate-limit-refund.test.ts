import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rateLimitAsync, rateLimitRefundAsync, RATE_REFUND_SCRIPT } from "../rate-limit";

const opts = { key: "liveness:user:refund-test", limit: 2, windowMs: 60_000 };

describe("rateLimitRefundAsync", () => {
  beforeEach(() => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("gives one unit back locally, so a refunded call does not use the budget", async () => {
    expect(await rateLimitAsync(opts)).toEqual({ ok: true });
    await rateLimitRefundAsync(opts.key);
    expect(await rateLimitAsync(opts)).toEqual({ ok: true });
    expect(await rateLimitAsync(opts)).toEqual({ ok: true });
    expect((await rateLimitAsync(opts)).ok).toBe(false);
  });

  it("sends a never-below-zero DECR to Redis on the hashed key and never throws", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "tok");
    const fetchMock = vi.fn().mockRejectedValue(new Error("down"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(rateLimitRefundAsync("liveness:ip:1.2.3.4")).resolves.toBeUndefined();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body[1]).toBe(RATE_REFUND_SCRIPT);
    expect(body[3]).toMatch(/^ona:rl:v2:[0-9a-f]{64}$/);
    expect(RATE_REFUND_SCRIPT).toMatch(/if count > 0 then/);
  });
});
