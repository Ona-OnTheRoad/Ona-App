import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/admin-auth", () => ({
  requireAdmin: vi.fn(),
  logAdminAction: vi.fn(),
  AdminAuthError: class extends Error {
    constructor(message: string, public status = 401) { super(message); }
  },
}));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: vi.fn(() => true) }));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: vi.fn() }));
vi.mock("@/lib/server/identity/dual-t2-mirror", () => ({ mirrorDualRoleT2Approved: vi.fn() }));
import { logAdminAction, requireAdmin } from "@/lib/server/admin-auth";
import { createServiceSupabase } from "@/lib/supabase/server";
import { PATCH } from "@/app/api/admin/pro-review/route";

const USER = "11111111-1111-4111-8111-111111111111";

/** Columns that exist on motorist_profiles only; asking repair_pro_profiles for them makes Postgres error. */
const CUSTOMER_ONLY_COLUMNS = ["bank_id_number", "identity_review_status", "first_service_at"];
const selects: string[] = [];

function db(before: Record<string, unknown> | null, error: { message: string } | null = null) {
  const updates: Record<string, unknown>[] = [];
  selects.length = 0;
  const from = vi.fn(() => ({
    select: (cols: string) => {
      selects.push(cols);
      // Like Postgres: an unknown column fails the whole query and returns no row.
      const bad = CUSTOMER_ONLY_COLUMNS.some((c) => cols.includes(c));
      return {
        eq: () => ({
          maybeSingle: async () =>
            bad
              ? { data: null, error: { message: `column ${cols} does not exist` } }
              : { data: before, error },
        }),
      };
    },
    update: (patch: Record<string, unknown>) => {
      updates.push(patch);
      return { eq: async () => ({ error: null }) };
    },
  }));
  vi.mocked(createServiceSupabase).mockReturnValue({ from } as never);
  return updates;
}
const approve = () =>
  PATCH(new Request("https://ona.test/api/admin/pro-review", { method: "PATCH", body: JSON.stringify({ userId: USER, action: "pro_t2_approve" }) }));

const idOnly = { gov_id_number: "A1234567", gov_id_front_url: "https://img/front.jpg", gov_id_meta: {} };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdmin).mockResolvedValue({ session: { userId: "admin-1" } } as never);
});

describe("pro_t2_approve", () => {
  it("approves a non-NIN government ID without demanding a BVN", async () => {
    const updates = db({ ...idOnly });
    const res = await approve();
    expect(res.status).toBe(200);
    expect(updates[0]).toMatchObject({ nin_verified: true, verified: true, gov_id_review_status: "approved", visibility_tier: 2 });
  });

  it("does not mark the BVN verified when none was submitted", async () => {
    const updates = db({ ...idOnly });
    await approve();
    expect(updates[0].bvn_verified).toBe(false);
  });

  it("keeps a pro who already passed liveness at Tier 2 when no BVN is on file", async () => {
    const updates = db({ ...idOnly, face_liveness_verified: true });
    await approve();
    expect(updates[0]).toMatchObject({ bvn_verified: false, visibility_tier: 2, is_new_artisan: true });
    expect(updates[0]).not.toHaveProperty("tier3_approved_at");
  });

  it("reaches Tier 3 only when liveness passed and a BVN is on file", async () => {
    const updates = db({ ...idOnly, face_liveness_verified: true, bvn_last4: "8901" });
    await approve();
    expect(updates[0]).toMatchObject({ bvn_verified: true, visibility_tier: 3, is_new_artisan: false, go_live_window_ends_at: null });
  });

  it("never takes away an already verified BVN", async () => {
    const updates = db({ ...idOnly, bvn_verified: true });
    await approve();
    expect(updates[0].bvn_verified).toBe(true);
  });

  it("only asks the pro table for columns it has", async () => {
    db({ ...idOnly });
    const res = await approve();
    expect(res.status).toBe(200);
    for (const cols of selects) {
      for (const c of CUSTOMER_ONLY_COLUMNS) expect(cols).not.toContain(c);
    }
  });

  it("reports a database error instead of claiming the pro was not found", async () => {
    db(null, { message: "connection reset" });
    const res = await approve();
    expect(res.status).toBe(500);
    expect((await res.json()).error.message).toBe("connection reset");
  });

  it("still refuses when the government ID itself is missing", async () => {
    db({ gov_id_meta: {} });
    expect((await approve()).status).toBe(400);
  });
});

describe("pro_t2_approve: rejected NIN lookup", () => {
  const rejected = {
    ...idOnly,
    gov_id_meta: { idLookup: { nin: { status: "rejected", checkedAt: "2026-11-29T10:00:00.000Z" } } },
  };
  const send = (extra: Record<string, unknown>) =>
    PATCH(new Request("https://ona.test/api/admin/pro-review", {
      method: "PATCH",
      body: JSON.stringify({ userId: USER, action: "pro_t2_approve", ...extra }),
    }));

  it("refuses with 409 nin_lookup_rejected and writes nothing", async () => {
    const updates = db(rejected);
    const res = await approve();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("nin_lookup_rejected");
    expect(updates).toHaveLength(0);
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("refuses an override without a reason", async () => {
    const updates = db(rejected);
    const res = await send({ overrideLookup: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("override_reason_required");
    expect(updates).toHaveLength(0);
  });

  it("approves with an override and reason, and logs both", async () => {
    const updates = db(rejected);
    const res = await send({ overrideLookup: true, reason: "Prembly outage, NIMC slip checked" });
    expect(res.status).toBe(200);
    expect(updates[0]).toMatchObject({ gov_id_review_status: "approved" });
    expect(logAdminAction).toHaveBeenCalledWith(
      "admin-1",
      "pro_t2_approve",
      USER,
      expect.objectContaining({
        nin_lookup_override: true,
        nin_lookup_override_reason: "Prembly outage, NIMC slip checked",
      }),
    );
  });

  it("does not log an override when the lookup was not rejected", async () => {
    db({ ...idOnly });
    await approve();
    expect(logAdminAction).toHaveBeenCalledWith(
      "admin-1",
      "pro_t2_approve",
      USER,
      expect.not.objectContaining({ nin_lookup_override: true }),
    );
  });
});
