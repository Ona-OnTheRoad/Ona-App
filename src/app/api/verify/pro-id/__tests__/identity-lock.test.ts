import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase, type Row } from "@/test-utils/fake-supabase";

const mocks = vi.hoisted(() => ({ service: vi.fn(), getUser: vi.fn() }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: mocks.service }));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true,
  getSupabaseUrl: () => "https://example.test",
  getSupabaseAnonKey: () => "anon",
}));
// Provider lookups are evidence only and call out to Prembly: stub them.
vi.mock("@/lib/server/identity/submission-lookup", async (orig) => {
  const actual = await orig<typeof import("@/lib/server/identity/submission-lookup")>();
  return { ...actual, lookupForSubmission: vi.fn(async () => []) };
});

import { POST } from "@/app/api/verify/pro-id/route";

const req = (body: Record<string, unknown>) =>
  new Request("https://ona.test/api/verify/pro-id", {
    method: "POST",
    body: JSON.stringify({ access_token: "valid-token-12345", ...body }),
  });

let sb: FakeSupabase;
function setup(pro: Row) {
  sb = new FakeSupabase({
    profiles: [{ id: "user-1", role: "repair_pro" }],
    repair_pro_profiles: [{ user_id: "user-1", primary_service: "mechanic", ...pro }],
  });
  mocks.service.mockReturnValue(sb);
}
const pro = () => sb.rows.repair_pro_profiles[0];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
});

const idBody = {
  kind: "gov_id",
  govIdKind: "nin",
  govIdNumber: "99999999999",
  govIdFrontUrl: "https://x/other-person.jpg",
};

describe("POST /api/verify/pro-id: approved identity cannot be swapped", () => {
  const approved = {
    status: "approved",
    pipeline_status: "live_ready",
    gov_id_review_status: "approved",
    verified: true,
    nin_verified: true,
    bvn_verified: true,
    tier2_approved_at: "2026-01-01T00:00:00Z",
    gov_id_number: "11111111111",
    nin_encrypted: "11111111111",
    nin_last4: "1111",
    gov_id_front_url: "https://x/real.jpg",
  };

  it("keeps the approved ID number, photo and verified flags, and says so", async () => {
    setup(approved);
    const res = await POST(req(idBody));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(pro().gov_id_number).toBe("11111111111");
    expect(pro().nin_encrypted).toBe("11111111111");
    expect(pro().gov_id_front_url).toBe("https://x/real.jpg");
    expect(pro().verified).toBe(true);
    expect(pro().nin_verified).toBe(true);
    expect(json.data.approvalLocked).toBe(true);
    expect(json.data.message).toMatch(/locked after approval/i);
  });

  it("keeps the approved BVN when a different one is submitted", async () => {
    setup({ ...approved, bvn_encrypted: "22222222222", bvn_last4: "2222", bank_id_number: "22222222222" });
    await POST(req({ kind: "nin", nin: "33333333333" }));
    expect(pro().bvn_encrypted).toBe("22222222222");
    expect(pro().bank_id_number).toBe("22222222222");
    expect(pro().bvn_verified).toBe(true);
  });

  it("when Care opens a resubmit window, new ID details are accepted", async () => {
    setup({ ...approved, pipeline_status: "needs_resubmit" });
    await POST(req(idBody));
    expect(pro().gov_id_number).toBe("99999999999");
  });

  it("a pro who is not approved yet can still enter ID details", async () => {
    setup({ status: "pending", pipeline_status: "draft" });
    const res = await POST(req(idBody));
    expect(res.status).toBe(200);
    expect(pro().gov_id_number).toBe("99999999999");
    expect(pro().gov_id_review_status).toBe("submitted");
  });
});

describe("POST /api/verify/pro-id: suspended / blocked pros cannot reset themselves", () => {
  it.each([
    { status: "suspended", pipeline_status: "suspended" },
    { status: "blocked", pipeline_status: "blocked" },
    { status: "approved", pipeline_status: "archived" },
  ])("%j is refused and left untouched", async (state) => {
    setup(state);
    for (const body of [
      { kind: "profile_submit", primaryService: "mechanic" },
      idBody,
      { kind: "nin", nin: "33333333333" },
    ]) {
      const res = await POST(req(body));
      expect(res.status).toBe(403);
    }
    expect(pro().status).toBe(state.status);
    expect(pro().pipeline_status).toBe(state.pipeline_status);
  });
});
