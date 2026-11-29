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
import { PATCH as verificationPatch } from "@/app/api/admin/verification/route";
import { PATCH as customerReviewPatch } from "@/app/api/admin/customer-review/route";

/**
 * The same Care T2 lookup gate on the two other approval paths
 * (pro-review is covered in pro-review/__tests__/t2-approve.test.ts).
 */
const USER = "11111111-1111-4111-8111-111111111111";
const REJECTED = { idLookup: { nin: { status: "rejected", checkedAt: "2026-11-29T10:00:00.000Z" } } };
const ROW = { gov_id_number: "A1234567", gov_id_front_url: "https://img/front.jpg" };

/** Every select returns `row`; updates are recorded. */
function db(row: Record<string, unknown>) {
  const updates: Record<string, unknown>[] = [];
  const from = vi.fn(() => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
    update: (patch: Record<string, unknown>) => {
      updates.push(patch);
      return { eq: async () => ({ error: null }) };
    },
  }));
  vi.mocked(createServiceSupabase).mockReturnValue({ from } as never);
  return updates;
}

type Path = {
  name: string;
  logAction: string;
  send: (extra?: Record<string, unknown>) => Promise<Response>;
};
const paths: Path[] = [
  {
    name: "admin/verification customer_t2_approve",
    logAction: "customer_t2_approve",
    send: (extra = {}) =>
      verificationPatch(new Request("https://ona.test", {
        method: "PATCH",
        body: JSON.stringify({ userId: USER, subject: "customer", action: "customer_t2_approve", ...extra }),
      })),
  },
  {
    name: "admin/verification pro_t2_approve",
    logAction: "pro_t2_approve",
    send: (extra = {}) =>
      verificationPatch(new Request("https://ona.test", {
        method: "PATCH",
        body: JSON.stringify({ userId: USER, subject: "repair_pro", action: "pro_t2_approve", ...extra }),
      })),
  },
  {
    name: "customer-review approve_t2",
    logAction: "customer_t2_approve",
    send: (extra = {}) =>
      customerReviewPatch(new Request("https://ona.test", {
        method: "PATCH",
        body: JSON.stringify({ userId: USER, action: "approve_t2", ...extra }),
      })),
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdmin).mockResolvedValue({ session: { userId: "admin-1" } } as never);
});

describe.each(paths)("$name: rejected NIN lookup gate", ({ send, logAction }) => {
  it("refuses with 409 nin_lookup_rejected and writes nothing", async () => {
    const updates = db({ ...ROW, gov_id_meta: REJECTED });
    const res = await send();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("nin_lookup_rejected");
    expect(updates).toHaveLength(0);
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("refuses an override without a reason", async () => {
    const updates = db({ ...ROW, gov_id_meta: REJECTED });
    const res = await send({ overrideLookup: true, reason: " " });
    expect(res.status).toBe(400);
    expect(updates).toHaveLength(0);
  });

  it("approves with an override and reason, logging both (ID numbers redacted)", async () => {
    const updates = db({ ...ROW, gov_id_meta: REJECTED });
    const res = await send({ overrideLookup: true, reason: "NIMC slip 12345678901 checked" });
    expect(res.status).toBe(200);
    expect(updates.length).toBeGreaterThan(0);
    expect(logAdminAction).toHaveBeenCalledWith(
      "admin-1",
      logAction,
      USER,
      expect.objectContaining({
        nin_lookup_override: true,
        nin_lookup_override_reason: "NIMC slip [redacted] checked",
      }),
    );
    expect(JSON.stringify(vi.mocked(logAdminAction).mock.calls)).not.toContain("12345678901");
  });

  it("approves as before when there is no rejected lookup", async () => {
    db({ ...ROW, gov_id_meta: {} });
    const res = await send();
    expect(res.status).toBe(200);
    expect(logAdminAction).toHaveBeenCalledWith(
      "admin-1",
      logAction,
      USER,
      expect.not.objectContaining({ nin_lookup_override: true }),
    );
  });
});
