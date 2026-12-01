import { beforeEach, describe, expect, it, vi } from "vitest";
import { scriptedDb, sharedProfile, motorist, pro } from "./scripted-db";
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: vi.fn(() => true) }));
import { createServiceSupabase } from "@/lib/supabase/server";
import { loadOrRepairLoginProfile } from "../login-profile";

beforeEach(() => { vi.clearAllMocks(); });

describe("login profile persistence failure semantics", () => {
  it("keeps returned data even when shared and side reads carry errors", async () => {
    const sb = scriptedDb({ profiles: [{ data: sharedProfile, error: { message: "partial" } }], motorist_profiles: [{ data: motorist, error: { message: "partial" } }], repair_pro_profiles: [{ data: pro, error: { message: "partial" } }] });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    const result = await loadOrRepairLoginProfile("user-1", "ada@example.com", {});
    expect(result).toMatchObject({ hasMotorist: true, hasPro: true, profile: { bankName: "Pro Bank" } });
    expect(sb.calls[2].steps[0].args).toEqual(["user_id, business_name, primary_service, services, years_experience, bio, service_radius_km, status, verified, nin_verified, bvn_verified, gov_id_review_status, tier2_approved_at, gov_id_kind, gov_id_front_url, face_liveness_verified, face_liveness_at, liveness_passed_at, docs_status, docs_rating_boost_applied, certification_file_name, certification_file_url, skills, rating_avg, jobs_completed, labour_prices, pricing_currency, vehicle_focus, guarantor, created_at, bank_name, bank_account_name, bank_account_number, bank_code"]);
  });

  it("hydrates verification banner fields on motorist login", async () => {
    const sb = scriptedDb({
      profiles: [{ data: { ...sharedProfile, phone_verified: true } }],
      motorist_profiles: [{ data: motorist }],
      repair_pro_profiles: [{ data: null }],
    });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    const result = await loadOrRepairLoginProfile("user-1", "ada@example.com", {});
    expect(result).toMatchObject({
      profile: {
        phoneVerified: true,
        govIdVerified: true,
        identityReviewStatus: "approved",
        identityVerifiedAt: "2026-01-02",
        govIdKind: "passport",
        ninVerified: true,
        bvnVerified: true,
      },
    });
    expect(sb.calls[1].steps[0].args[0]).toContain("first_service_at");
    expect(sb.calls[1].steps[0].args[0]).toContain("identity_submitted_at");
  });

  it("hydrates Tier 2 govIdVerified and identityReviewStatus on Service Pro login", async () => {
    const submitted = { ...pro, status: "pending", verified: false, gov_id_review_status: "submitted" };
    const sbSub = scriptedDb({
      profiles: [{ data: { ...sharedProfile, role: "repair_pro" } }],
      motorist_profiles: [{ data: null }],
      repair_pro_profiles: [{ data: submitted }],
      repair_pro_guarantors: [{ data: null }],
    });
    vi.mocked(createServiceSupabase).mockReturnValue(sbSub as never);
    const resSub = await loadOrRepairLoginProfile("user-1", "ada@example.com", {});
    expect(resSub).toMatchObject({
      profile: { govIdVerified: false, identityReviewStatus: "submitted" },
    });

    const approved = {
      ...pro,
      status: "approved",
      verified: true,
      gov_id_review_status: "approved",
      tier2_approved_at: "2026-11-25T10:00:00.000Z",
    };
    const sbApp = scriptedDb({
      profiles: [{ data: { ...sharedProfile, role: "repair_pro" } }],
      motorist_profiles: [{ data: null }],
      repair_pro_profiles: [{ data: approved }],
      repair_pro_guarantors: [{ data: null }],
    });
    vi.mocked(createServiceSupabase).mockReturnValue(sbApp as never);
    const resApp = await loadOrRepairLoginProfile("user-1", "ada@example.com", {});
    expect(resApp).toMatchObject({
      profile: {
        govIdVerified: true,
        identityReviewStatus: "approved",
        identityVerifiedAt: "2026-11-25T10:00:00.000Z",
      },
    });
  });

  it("carries the server's Tier 3 liveness pass into the profile (survives reload)", async () => {
    const live = { ...pro, face_liveness_verified: true, face_liveness_at: "2026-11-23T19:01:02.126Z" };
    const sb = scriptedDb({ profiles: [{ data: { ...sharedProfile, role: "repair_pro" } }], motorist_profiles: [{ data: null }], repair_pro_profiles: [{ data: live }], repair_pro_guarantors: [{ data: null }] });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    const result = await loadOrRepairLoginProfile("user-1", "ada@example.com", {});
    expect(result).toMatchObject({ profile: { faceLivenessVerified: true, faceLivenessAt: "2026-11-23T19:01:02.126Z" } });
  });

  it("loads guarantor from repair_pro_guarantors and falls back to repair_pro_profiles.guarantor", async () => {
    const sb = scriptedDb({
      profiles: [{ data: { ...sharedProfile, role: "repair_pro" } }],
      motorist_profiles: [{ data: null }],
      repair_pro_profiles: [{ data: { ...pro, guarantor: { fullName: "Fallback Guarantor", phone: "08011112222", relationship: "Brother" } } }],
      repair_pro_guarantors: [{ data: { full_name: "Grace Guarantor", phone: "08099998888", relationship: "Sister", linked_user_id: "g-1" } }],
    });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    const fromTable = await loadOrRepairLoginProfile("user-1", "ada@example.com", {});
    expect(fromTable).toMatchObject({ profile: { guarantor: { fullName: "Grace Guarantor", phone: "08099998888", relationship: "Sister", linkedUserId: "g-1" } } });

    const sbFallback = scriptedDb({
      profiles: [{ data: { ...sharedProfile, role: "repair_pro" } }],
      motorist_profiles: [{ data: null }],
      repair_pro_profiles: [{ data: { ...pro, guarantor: { fullName: "Fallback Guarantor", phone: "08011112222", relationship: "Brother" } } }],
      repair_pro_guarantors: [{ data: null }],
    });
    vi.mocked(createServiceSupabase).mockReturnValue(sbFallback as never);
    const fromJson = await loadOrRepairLoginProfile("user-1", "ada@example.com", {});
    expect(fromJson).toMatchObject({ profile: { guarantor: { fullName: "Fallback Guarantor", phone: "08011112222", relationship: "Brother" } } });
  });

  it("treats side read errors without data as missing roles rather than throwing", async () => {
    const sb = scriptedDb({ profiles: [{ data: { ...sharedProfile, role: "repair_pro" } }], motorist_profiles: [{ data: null, error: { message: "unavailable" } }], repair_pro_profiles: [{ data: null, error: { message: "unavailable" } }], repair_pro_guarantors: [{ data: null, error: { message: "unavailable" } }] });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    expect(await loadOrRepairLoginProfile("user-1", "ada@example.com", {})).toMatchObject({ hasMotorist: false, hasPro: true, profile: { accountType: "professional", docsStatus: "approved", services: [] } });
  });

  it("propagates thrown initial read failures to the route's outer handler", async () => {
    const sb = scriptedDb({ profiles: [new Error("read unavailable")] });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    await expect(loadOrRepairLoginProfile("user-1", "ada@example.com", {})).rejects.toThrow("read unavailable");
  });

  it("defaults repaired metadata to customer role, email name and null phone", async () => {
    const sb = scriptedDb({ profiles: [{ data: null }, { data: sharedProfile }], motorist_profiles: [{ data: motorist }], repair_pro_profiles: [{ data: null }] });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    await loadOrRepairLoginProfile("user-1", "ADA@example.com", undefined);
    expect(sb.calls[1].steps[0].args[0]).toMatchObject({ role: "motorist", full_name: "ADA", phone: null, email: "ada@example.com" });
  });

  it("preserves login's explicit-false inactive check for legacy null flags", async () => {
    const sb = scriptedDb({ profiles: [{ data: { ...sharedProfile, is_active: null } }], motorist_profiles: [{ data: motorist }], repair_pro_profiles: [{ data: null }] });
    vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
    expect(await loadOrRepairLoginProfile("user-1", "ada@example.com", {})).toHaveProperty("profile");
  });
});
