import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: [] as { id: string }[], dbError: null as null | { message: string }, ilike: vi.fn(), rate: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: () => true }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => ({
    from: () => ({
      select: () => ({
        ilike: (col: string, val: string) => {
          m.ilike(col, val);
          return { limit: async () => ({ data: m.dbError ? null : m.rows, error: m.dbError }) };
        },
      }),
    }),
  }),
}));
vi.mock("@/lib/server/modules/rate-limit", () => ({
  rateLimitAsync: m.rate,
  rateLimitUnavailableResponse: () => null,
}));

import { POST } from "../route";

const call = (body: unknown) =>
  POST(new Request("http://x/api/auth/email-available", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [];
  m.dbError = null;
  m.rate.mockResolvedValue({ ok: true });
});

describe("POST /api/auth/email-available", () => {
  it("says taken when an account already uses the email (case-insensitively)", async () => {
    m.rows = [{ id: "u1" }];
    const res = await call({ email: "Ada@Example.com" });
    expect((await res.json()).data.available).toBe(false);
    expect(m.ilike).toHaveBeenCalledWith("email", "ada@example.com");
  });

  it("says available for a new email", async () => {
    expect((await (await call({ email: "new@example.com" })).json()).data.available).toBe(true);
  });

  it("escapes LIKE wildcards so a_b@x.com cannot match axb@x.com", async () => {
    await call({ email: "a_b@example.com" });
    expect(m.ilike).toHaveBeenCalledWith("email", "a\\_b@example.com");
  });

  it("rejects a malformed email with 400 and never touches the database", async () => {
    const res = await call({ email: "not-an-email" });
    expect(res.status).toBe(400);
    expect(m.ilike).not.toHaveBeenCalled();
  });

  it("is rate limited (429), leaking nothing", async () => {
    m.rate.mockResolvedValue({ ok: false, retryAfterSec: 30 });
    const res = await call({ email: "a@example.com" });
    expect(res.status).toBe(429);
    expect(m.ilike).not.toHaveBeenCalled();
  });

  it("a database error is a 500, never a false 'available'", async () => {
    m.dbError = { message: "boom" };
    expect((await call({ email: "a@example.com" })).status).toBe(500);
  });
});
