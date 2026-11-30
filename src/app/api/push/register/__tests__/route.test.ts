import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ upsert: vi.fn(async () => ({ error: null })) }));
vi.mock("@/lib/server/auth-utils", () => ({
  requireUser: vi.fn(async () => ({ ok: true, userId: "u1", email: null, token: "t", user: {} })),
}));
vi.mock("@/lib/push/env", () => ({ isVapidConfigured: () => true }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => ({ from: () => ({ upsert: m.upsert }) }),
}));

import { POST } from "../route";

const post = (endpoint: string) =>
  POST(new Request("http://x/api/push/register", {
    method: "POST",
    body: JSON.stringify({ subscription: { endpoint, keys: { p256dh: "a", auth: "b" } } }),
  }));

beforeEach(() => vi.clearAllMocks());

describe("POST /api/push/register", () => {
  it("stores a real browser push endpoint", async () => {
    expect((await post("https://fcm.googleapis.com/fcm/send/abc")).status).toBe(200);
    expect(m.upsert).toHaveBeenCalledTimes(1);
  });
  it("refuses an internal address so the server can never be made to POST to it", async () => {
    expect((await post("http://169.254.169.254/latest/meta-data")).status).toBe(400);
    expect(m.upsert).not.toHaveBeenCalled();
  });
});
