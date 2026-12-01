import type { UserProfile } from "@/lib/types";

/**
 * The identity step of the ladder. A Service Pro needs a server face match
 * (faceLivenessVerified): Tier 2 approval (identityVerifiedAt) is a NIN
 * review, not a face check. Customers have no face check, so for them Care's
 * identity approval completes it and the label says so.
 */
export function identityStepDone(profile: UserProfile | null | undefined): boolean {
  if (!profile?.ninVerified || !profile.bvnVerified) return false;
  if (profile.accountType === "professional") {
    return Boolean(profile.faceLivenessVerified);
  }
  return Boolean(profile.faceLivenessVerified || profile.identityVerifiedAt);
}

export function identityStepLabel(profile: UserProfile | null | undefined): string {
  return profile?.accountType === "professional" ? "NIN + BVN + Face" : "NIN + BVN";
}
