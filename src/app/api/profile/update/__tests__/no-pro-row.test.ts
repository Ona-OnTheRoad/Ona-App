import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase, type Row } from "@/test-utils/fake-supabase";

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) } }),
}));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true,
  getSupabaseUrl: () => "http://localhost",
  getSupabaseAnonKey: () => "anon",
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => h.db }));
vi.mock("@/lib/server/payments/bank-lookup", () => ({ isBankAccountTaken: async () => false }));

import { POST } from "../route";

const seed = (pros: Row[]) => {
  h.db = new FakeSupabase({
    profiles: [{ id: "user-1", role: "motorist", full_name: "Ada" }],
    motorist_profiles: [{ user_id: "user-1" }],
    repair_pro_profiles: pros,
  });
};
const pros = () => (h.db as FakeSupabase).rows.repair_pro_profiles as Row[];
const post = (body: Record<string, unknown>) =>
  POST(new Request("http://localhost/api/profile/update", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ access_token: "valid-access-token-123", ...body }),
  }));

describe("D-2: profile update cannot turn a customer into a Service Pro", () => {
  it("labourPrices + businessName from a customer create NO Service Pro profile", async () => {
    seed([]);
    const res = await post({ labourPrices: { mechanic: 5000 }, businessName: "Fake Garage" });
    expect(res.status).toBe(200);
    expect(pros()).toHaveLength(0);
  });

  it("a real dual-role user (has the signup-created Pro row) can still edit their Pro fields", async () => {
    seed([{ user_id: "user-1", primary_service: "mechanic", services: ["mechanic"] }]);
    await post({ businessName: "Real Garage" });
    expect(pros()[0].business_name).toBe("Real Garage");
  });
});
