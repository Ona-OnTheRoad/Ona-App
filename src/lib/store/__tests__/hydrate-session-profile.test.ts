import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/types";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/app-api", () => ({
  backendLoadUserProfile: (...args: unknown[]) => load(...args),
}));

import { hydrateSessionProfile } from "@/lib/store/hydrate-session-profile";

const thin = {
  accountType: "professional",
  primaryAccountType: "professional",
  fullName: "Ada",
  phone: "+2348012345678",
} as UserProfile;

const full = {
  ...thin,
  phoneVerified: true,
  govIdVerified: true,
  identityReviewStatus: "approved",
  faceLivenessVerified: true,
  docsStatus: "under_review",
} as UserProfile;

beforeEach(() => {
  load.mockReset();
});

describe("hydrateSessionProfile", () => {
  it("returns the full /api/profile payload when load succeeds", async () => {
    load.mockResolvedValue(full);
    const out = await hydrateSessionProfile("u1", thin);
    expect(load).toHaveBeenCalledWith("u1", { force: true });
    expect(out).toMatchObject({
      phoneVerified: true,
      govIdVerified: true,
      faceLivenessVerified: true,
      docsStatus: "under_review",
      primaryAccountType: "professional",
    });
  });

  it("keeps the login profile when /api/profile fails", async () => {
    load.mockRejectedValue(new Error("offline"));
    await expect(hydrateSessionProfile("u1", thin)).resolves.toBe(thin);
  });

  it("keeps the login profile when /api/profile returns null", async () => {
    load.mockResolvedValue(null);
    await expect(hydrateSessionProfile("u1", thin)).resolves.toBe(thin);
  });

  it("keeps primaryAccountType from the login profile when the server omits it", async () => {
    load.mockResolvedValue({
      ...full,
      primaryAccountType: undefined,
    });
    const out = await hydrateSessionProfile("u1", thin);
    expect(out.primaryAccountType).toBe("professional");
  });
});
