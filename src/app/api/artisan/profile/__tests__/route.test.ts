import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/server/shop/__tests__/fake-supabase";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => db.client }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: () => true }));
vi.mock("@/lib/server/modules/platform-audit", () => ({ writePlatformAudit: vi.fn() }));
vi.mock("@/lib/server/auth-utils", () => ({
  requireUser: vi.fn(),
  getUserFromRequest: vi.fn(async () => ({ id: "11111111-1111-4111-8111-111111111111" })),
}));

const UID = "11111111-1111-4111-8111-111111111111";

let PATCH: (req: Request) => Promise<Response>;

const call = (body: Record<string, unknown>) =>
  PATCH(
    new Request("http://localhost/api/artisan/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: UID, ...body }),
    }),
  );
const row = () => db.tables.repair_pro_profiles[0];

beforeEach(async () => {
  vi.resetModules();
  db = makeFakeDb({
    repair_pro_profiles: [
      {
        id: "p1",
        user_id: UID,
        pipeline_status: "draft",
        bank_code: "058",
        bank_name: "GTBank",
        pipeline_notes: "",
        gov_id_meta: { reviewed: true },
        skill_proof: { status: "under_review" },
      },
    ],
  });
  ({ PATCH } = await import("@/app/api/artisan/profile/route"));
});

describe("PATCH /api/artisan/profile cannot be used to change payout, notes, evidence or approval", () => {
  it("ignores bank name / code (payout destination changes need the protected route)", async () => {
    await call({ bankName: "Evil Bank", bankCode: "999", bio: "hello" });
    expect(row().bank_code).toBe("058");
    expect(row().bank_name).toBe("GTBank");
    expect(row().bio).toBe("hello"); // legitimate fields still work
  });

  it("ignores pipelineNotes, so a client cannot open its own 'resubmit' window", async () => {
    await call({ pipelineNotes: "please resubmit" });
    expect(row().pipeline_notes).toBe("");
  });

  it("ignores identity / document evidence", async () => {
    await call({ govIdMeta: { reviewed: false }, skillProof: { status: "approved" } });
    expect(row().gov_id_meta).toEqual({ reviewed: true });
    expect(row().skill_proof).toEqual({ status: "under_review" });
  });

  it("lets a pro submit their own profile (draft -> submitted)", async () => {
    const res = await call({ pipelineStatus: "submitted" });
    expect(res.status).toBe(200);
    expect(row().pipeline_status).toBe("submitted");
    expect(row().submitted_at).toBeTruthy();
  });

  it("lets a rejected pro resubmit", async () => {
    row().pipeline_status = "rejected";
    expect((await call({ pipelineStatus: "submitted" })).status).toBe(200);
  });

  it.each([
    ["draft", "approved"],
    ["draft", "pending_approval"],
    ["submitted", "pending_verification"],
    ["pending_approval", "approved"],
    ["suspended", "approved"],
    ["blocked", "suspended"],
    ["rejected", "approved"],
    ["approved", "pending_verification"],
  ])("a pro cannot move %s -> %s (only Care can)", async (from, to) => {
    row().pipeline_status = from;
    const res = await call({ pipelineStatus: to });
    expect(res.status).toBe(403);
    expect(row().pipeline_status).toBe(from);
    expect(row().approved_at).toBeUndefined();
  });

  it("another user cannot edit someone else's profile", async () => {
    const res = await PATCH(
      new Request("http://localhost/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: "22222222-2222-4222-8222-222222222222", bio: "x" }),
      }),
    );
    expect(res.status).toBe(403);
  });
});
