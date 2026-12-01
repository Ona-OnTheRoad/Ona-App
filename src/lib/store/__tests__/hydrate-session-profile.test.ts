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
  vi.useRealTimers();
});

describe("hydrateSessionProfile", () => {
  it("returns the full /api/profile payload when load succeeds", async () => {
    load.mockResolvedValue(full);
    const out = await hydrateSessionProfile("u1", thin);
    expect(load).toHaveBeenCalledWith("u1", { force: true });
    expect(load).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({
      phoneVerified: true,
      govIdVerified: true,
      faceLivenessVerified: true,
      docsStatus: "under_review",
      primaryAccountType: "professional",
    });
  });

  it("retries once when the first load fails, then returns full profile", async () => {
    vi.useFakeTimers();
    load.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(full);
    const pending = hydrateSessionProfile("u1", thin);
    await vi.advanceTimersByTimeAsync(250);
    const out = await pending;
    expect(load).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ phoneVerified: true, govIdVerified: true });
  });

  it("keeps the login profile when both attempts fail", async () => {
    vi.useFakeTimers();
    load.mockRejectedValue(new Error("offline"));
    const pending = hydrateSessionProfile("u1", thin);
    await vi.advanceTimersByTimeAsync(250);
    await expect(pending).resolves.toBe(thin);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("retries when the first load returns null", async () => {
    vi.useFakeTimers();
    load.mockResolvedValueOnce(null).mockResolvedValueOnce(full);
    const pending = hydrateSessionProfile("u1", thin);
    await vi.advanceTimersByTimeAsync(250);
    const out = await pending;
    expect(load).toHaveBeenCalledTimes(2);
    expect(out.phoneVerified).toBe(true);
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
