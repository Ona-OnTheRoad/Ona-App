import type { UserProfile } from "@/lib/types";
import { isIdentityPending, isIdentityVerified } from "@/lib/verification-gate";

export interface ProVerificationBanner {
  tone: "amber" | "red";
  title: string;
  body: string;
  actionable: boolean;
  href?: string;
}

/**
 * Derive the Service Pro Personal Info / Profile verification notice across
 * Tier 1 → Tier 2 → Tier 3 → Tier 4 so "Your documents are being checked" only
 * appears when an ID or certification upload is actually awaiting review.
 */
export function resolveProVerificationBanner(
  profile: UserProfile | null | undefined,
): ProVerificationBanner | null {
  if (!profile) return null;

  const tier2Approved = isIdentityVerified(profile);
  const tier2Pending = !tier2Approved && isIdentityPending(profile);
  const tier2Rejected =
    !tier2Approved && profile.identityReviewStatus === "rejected";

  if (!tier2Approved) {
    if (tier2Pending) {
      return {
        tone: "amber",
        title: "Under review",
        body: "Your documents are being checked. Once your Tier 2 ID is approved you can go live, and after Tier 4 verification and approval you get +1 star instantly.",
        actionable: false,
      };
    }
    if (tier2Rejected) {
      return {
        tone: "red",
        title: "ID verification rejected",
        body: "Your government ID was not approved. Re-upload a valid ID to complete Tier 2 verification and go live.",
        actionable: true,
        href: "/verify",
      };
    }
    return {
      tone: "amber",
      title: "Verify your ID to go live",
      body: "Upload your government ID and get Tier 2 approved before you can go live and accept jobs.",
      actionable: true,
      href: "/verify",
    };
  }

  const tier3Approved = Boolean(profile.faceLivenessVerified);
  if (!tier3Approved) {
    return {
      tone: "amber",
      title: "Tier 2 approved · Complete Tier 3 & 4",
      body: "Complete Tier 3 face liveness to widen your search and remove the 30-day Go Live cap. After Tier 4 verification and approval you get full visibility and +1 star instantly.",
      actionable: true,
      href: "/verify",
    };
  }

  const docsStatus = profile.docsStatus ?? "none";
  if (docsStatus === "approved") {
    return null;
  }
  if (docsStatus === "under_review") {
    return {
      tone: "amber",
      title: "Tier 4 under review",
      body: "Your documents are being checked. You stay visible only within 2 km until approved. After Tier 4 verification and approval you get +1 star instantly.",
      actionable: false,
    };
  }
  if (docsStatus === "rejected") {
    return {
      tone: "red",
      title: "Tier 4 documents rejected",
      body: "Your trade certification was not approved. Re-upload to unlock full visibility and get +1 star instantly.",
      actionable: true,
      href: "/verify",
    };
  }

  return {
    tone: "amber",
    title: "Complete Tier 4 verification",
    body: "You're Tier 3 verified. Upload your trade certification for Tier 4 approval to unlock full visibility (5 km) and get +1 star instantly.",
    actionable: true,
    href: "/verify",
  };
}
