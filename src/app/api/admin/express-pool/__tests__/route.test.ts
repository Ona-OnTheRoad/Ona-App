import { beforeEach, describe, expect, it, vi } from "vitest";
import { scriptedDb, type QueryReply } from "@/lib/server/identity/__tests__/scripted-db";

vi.mock("@/lib/server/admin-auth", () => ({
  requireAdmin: vi.fn(),
  logAdminAction: vi.fn(async () => undefined),
  AdminAuthError: class extends Error {
    constructor(message: string, public status = 401) {
      super(message);
    }
  },
}));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: vi.fn(() => true),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: vi.fn(),
}));

import {
  AdminAuthError,
  logAdminAction,
  requireAdmin,
} from "@/lib/server/admin-auth";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import { createServiceSupabase } from "@/lib/supabase/server";
import { GET, POST } from "@/app/api/admin/express-pool/route";

const PRO_UUID = "11111111-1111-4111-8111-111111111111";

function db(replies: Record<string, QueryReply[]>) {
  const sb = scriptedDb(replies);
  vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
  return sb;
}

function postReq(body: unknown) {
  return new Request("https://ona.test/api/admin/express-pool", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isSupabaseAdminConfigured).mockReturnValue(true);
  vi.mocked(requireAdmin).mockResolvedValue({
    session: { userId: "admin-1" },
  } as never);
  vi.mocked(logAdminAction).mockResolvedValue(undefined);
});

describe("GET /api/admin/express-pool", () => {
  it("returns active Express pool pro ids", async () => {
    const sb = db({
      ona_express_pool: [{ data: [{ pro_id: PRO_UUID }] }],
    });
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toEqual({ active: [PRO_UUID] });
    expect(sb.calls[0].steps).toContainEqual({
      method: "eq",
      args: ["active", true],
    });
  });

  it("maps AdminAuthError to its status", async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new AdminAuthError("Denied", 403));
    const res = await GET();
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("auth");
  });
});

describe("POST /api/admin/express-pool", () => {
  it("rejects non-UUID proId with 400", async () => {
    const res = await POST(postReq({ proId: "not-a-uuid", active: true }));
    expect(res.status).toBe(400);
  });

  it("returns 404 when the Service Pro does not exist", async () => {
    db({ repair_pro_profiles: [{ data: null }] });
    const res = await POST(postReq({ proId: PRO_UUID, active: true }));
    expect(res.status).toBe(404);
  });

  it("returns 409 when trying to add a non-approved Service Pro", async () => {
    db({
      repair_pro_profiles: [{ data: { user_id: PRO_UUID, status: "pending" } }],
    });
    const res = await POST(postReq({ proId: PRO_UUID, active: true }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("not_approved");
  });

  it("upserts approved pro when enabling Express pool and logs action", async () => {
    const sb = db({
      repair_pro_profiles: [{ data: { user_id: PRO_UUID, status: "approved" } }],
      ona_express_pool: [{ data: null }],
    });
    const res = await POST(postReq({ proId: PRO_UUID, active: true }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ proId: PRO_UUID, active: true });
    expect(sb.calls[1].table).toBe("ona_express_pool");
    expect(sb.calls[1].steps[0]).toEqual({
      method: "upsert",
      args: [{ pro_id: PRO_UUID, active: true }, { onConflict: "pro_id" }],
    });
    expect(logAdminAction).toHaveBeenCalledWith(
      "admin-1",
      "express_pool",
      PRO_UUID,
      { active: true },
    );
  });

  it("sets active=false when removing from Express pool and logs action", async () => {
    const sb = db({ ona_express_pool: [{ data: null }] });
    const res = await POST(postReq({ proId: PRO_UUID, active: false }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ proId: PRO_UUID, active: false });
    expect(sb.calls[0].steps).toEqual([
      { method: "update", args: [{ active: false }] },
      { method: "eq", args: ["pro_id", PRO_UUID] },
    ]);
    expect(logAdminAction).toHaveBeenCalledWith(
      "admin-1",
      "express_pool",
      PRO_UUID,
      { active: false },
    );
  });
});
