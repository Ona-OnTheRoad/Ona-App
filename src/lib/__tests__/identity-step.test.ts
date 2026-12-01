import { describe, expect, it } from "vitest";
import { resolveVerificationTier } from "@/lib/profile-system";
import { identityStepDone, identityStepLabel } from "@/lib/verification-step";
import type { UserProfile } from "@/lib/types";

const base = { ninVerified: true, bvnVerified: true } as Partial<UserProfile>;
const pro = (p: Partial<UserProfile>) =>
  ({ ...base, accountType: "professional", ...p }) as UserProfile;
const customer = (p: Partial<UserProfile>) =>
  ({ ...base, accountType: "motorist", ...p }) as UserProfile;

describe("identity step: NIN lookup alone never stands in for a face match", () => {
  it("a Pro with Tier 2 approved but no face match is not done", () => {
    const p = pro({ identityVerifiedAt: "2026-11-30T00:00:00Z", faceLivenessVerified: false });
    expect(identityStepDone(p)).toBe(false);
    expect(resolveVerificationTier(p)).toBe(1);
  });

  it("a Pro with a server face match is done", () => {
    expect(identityStepDone(pro({ faceLivenessVerified: true }))).toBe(true);
  });

  it("a customer approved by Care is done, under a label without 'Face'", () => {
    const c = customer({ identityVerifiedAt: "2026-11-30T00:00:00Z" });
    expect(identityStepDone(c)).toBe(true);
    expect(identityStepLabel(c)).toBe("NIN + BVN");
    expect(identityStepLabel(pro({}))).toBe("NIN + BVN + Face");
  });

  it("needs NIN and BVN either way", () => {
    expect(identityStepDone(pro({ faceLivenessVerified: true, bvnVerified: false }))).toBe(false);
    expect(identityStepDone(customer({ identityVerifiedAt: "x", ninVerified: false }))).toBe(false);
  });
});
