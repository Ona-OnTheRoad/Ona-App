import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/server/shop/__tests__/fake-supabase";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => db.client }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: () => true }));
vi.mock("@/lib/server/modules/platform-audit", () => ({ writePlatformAudit: vi.fn() }));
const UID = "11111111-1111-4111-8111-111111111111";
vi.mock("@/lib/server/auth-utils", () => ({
  requireUser: vi.fn(),
  getUserFromRequest: vi.fn(async () => ({ id: "11111111-1111-4111-8111-111111111111" })),
}));

describe("D-2: PATCH /api/artisan/profile never creates a Service Pro profile", () => {
  beforeEach(() => {
    vi.resetModules();
    db = makeFakeDb({ repair_pro_profiles: [] });
  });

  it("a user with no Pro row gets 409 needs_signup and no row is created", async () => {
    const { PATCH } = await import("@/app/api/artisan/profile/route");
    const res = await PATCH(
      new Request("http://localhost/api/artisan/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: UID, bio: "x" }),
      }),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("needs_signup");
    expect(db.tables.repair_pro_profiles).toHaveLength(0);
  });
});
