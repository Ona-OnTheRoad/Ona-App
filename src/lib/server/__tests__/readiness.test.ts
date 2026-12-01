import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkReadiness, resetReadinessCache } from "../readiness";
import { createServiceSupabase } from "@/lib/supabase/server";
import { GET } from "@/app/api/health/route";

vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: vi.fn() }));
vi.mock("../admin-auth", () => ({
  AdminAuthError: class extends Error { status = 401 },
  requireAdmin: vi.fn(async () => { throw new Error("must not be called"); }),
}));

const dbReturns = (result: { error: unknown } | Error) =>
  vi.mocked(createServiceSupabase).mockReturnValue({
    from: () => ({
      select: () => ({
        limit: () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)),
      }),
    }),
  } as never);

const redisReturns = (impl: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(impl));
const pong = () => Promise.resolve(new Response(JSON.stringify({ result: "PONG" })));

beforeEach(() => {
  resetReadinessCache();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "tok");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("checkReadiness", () => {
  it("is ok when the database and Redis both answer", async () => {
    dbReturns({ error: null });
    redisReturns(pong);
    expect(await checkReadiness()).toEqual({ ok: true, checks: { database: "ok", redis: "ok" } });
  });

  it("fails when the database errors or throws", async () => {
    redisReturns(pong);
    dbReturns({ error: { message: "connection refused" } });
    expect((await checkReadiness()).checks.database).toBe("fail");
    resetReadinessCache();
    dbReturns(new Error("boom"));
    const r = await checkReadiness();
    expect(r.ok).toBe(false);
  });

  it("fails when Redis is down, returns a bad payload, or is half-configured", async () => {
    dbReturns({ error: null });
    redisReturns(() => Promise.reject(new Error("ECONNRESET")));
    expect((await checkReadiness()).checks.redis).toBe("fail");
    resetReadinessCache();
    redisReturns(() => Promise.resolve(new Response(JSON.stringify({ result: "nope" }))));
    expect((await checkReadiness()).checks.redis).toBe("fail");
    resetReadinessCache();
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    expect((await checkReadiness()).ok).toBe(false);
  });

  it("skips Redis only outside a deployed environment with nothing configured", async () => {
    dbReturns({ error: null });
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
    expect(await checkReadiness()).toEqual({ ok: true, checks: { database: "ok", redis: "skipped" } });
    resetReadinessCache();
    vi.stubEnv("VERCEL", "1");
    expect((await checkReadiness()).checks.redis).toBe("fail");
  });

  it("reuses one result for 10 seconds", async () => {
    dbReturns({ error: null });
    redisReturns(pong);
    await checkReadiness(1_000);
    await checkReadiness(5_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    await checkReadiness(12_000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("GET /api/health", () => {
  it("?ready=1 returns 200 when healthy, with no admin session", async () => {
    dbReturns({ error: null });
    redisReturns(pong);
    const res = await GET(new Request("http://x/api/health?ready=1"));
    expect(res.status).toBe(200);
    expect((await res.json()).data.checks).toEqual({ database: "ok", redis: "ok" });
  });

  it("?ready=1 returns 503 when a dependency is down and leaks no error text", async () => {
    dbReturns({ error: { message: "password authentication failed for user postgres" } });
    redisReturns(pong);
    const res = await GET(new Request("http://x/api/health?ready=1"));
    expect(res.status).toBe(503);
    const text = JSON.stringify(await res.json());
    expect(text).toContain('"database":"fail"');
    expect(text).not.toContain("password");
  });

  it("?public=1 stays shallow: no database or Redis call (clients use it for clock sync)", async () => {
    redisReturns(pong);
    const res = await GET(new Request("http://x/api/health?public=1"));
    expect(res.status).toBe(200);
    expect(createServiceSupabase).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
