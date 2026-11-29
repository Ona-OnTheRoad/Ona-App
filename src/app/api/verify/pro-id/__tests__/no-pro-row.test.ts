import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase } from "@/test-utils/fake-supabase";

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
vi.mock("@/lib/server/identity/submission-lookup", async (orig) => {
  const actual = await orig<typeof import("@/lib/server/identity/submission-lookup")>();
  return { ...actual, lookupForSubmission: vi.fn(async () => []) };
});

import { POST } from "@/app/api/verify/pro-id/route";

let sb: FakeSupabase;
beforeEach(() => {
  vi.clearAllMocks();
  // A plain CUSTOMER: a profile, but never completed Service Pro signup.
  sb = new FakeSupabase({
    profiles: [{ id: "cust-1", role: "motorist" }],
    repair_pro_profiles: [],
  });
  mocks.service.mockReturnValue(sb);
  mocks.getUser.mockResolvedValue({ data: { user: { id: "cust-1" } }, error: null });
});

describe("D-2: a customer cannot become a Service Pro through verification", () => {
  for (const kind of ["profile_submit", "gov_id"]) {
    it(`${kind} is refused with needs_signup and creates nothing`, async () => {
      const res = await POST(
        new Request("https://ona.test/api/verify/pro-id", {
          method: "POST",
          body: JSON.stringify({
            access_token: "valid-token-12345",
            kind,
            govIdKind: "nin",
            govIdNumber: "12345678901",
            govIdFrontUrl: "https://x/a.jpg",
          }),
        }),
      );
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("needs_signup");
      expect(sb.rows.repair_pro_profiles).toHaveLength(0);
      expect(sb.rows.profiles[0].role).toBe("motorist");
    });
  }
});
