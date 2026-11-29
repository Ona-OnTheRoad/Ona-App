import { describe, expect, it } from "vitest";
import { resolveProVerificationBanner } from "@/lib/profile/pro-verification-banner";
import type { UserProfile } from "@/lib/types";

function makePro(over: Partial<UserProfile> = {}): UserProfile {
  return {
    fullName: "James Sarah",
    email: "james@example.com",
    phone: "+2349123773737",
    password: "",
    city: "Lagos",
    area: "Lekki",
    accountType: "professional",
    registeredAt: "2026-11-01T00:00:00.000Z",
    services: ["mechanic"],
    ...over,
  };
}

describe("resolveProVerificationBanner", () => {
  it("shows Tier 1 ID prompt without review text when no ID has been uploaded", () => {
    const banner = resolveProVerificationBanner(
      makePro({ identityReviewStatus: "none", docsStatus: "none" }),
    );
    expect(banner).toMatchObject({
      tone: "amber",
      title: "Verify your ID to go live",
      actionable: true,
      href: "/verify",
    });
    expect(banner?.body).toContain("Tier 2 approved");
    expect(banner?.body).toContain("go live");
    expect(banner?.body).not.toContain("Your documents are being checked");
  });

  it("shows 'Your documents are being checked' only when Tier 2 ID is submitted", () => {
    const banner = resolveProVerificationBanner(
      makePro({ identityReviewStatus: "submitted", docsStatus: "none" }),
    );
    expect(banner).toMatchObject({
      tone: "amber",
      title: "Under review",
      actionable: false,
    });
    expect(banner?.body).toContain("Your documents are being checked");
    expect(banner?.body).toContain("Tier 4 verification");
  });

  it("shows red rejection notice when Tier 2 ID was rejected", () => {
    const banner = resolveProVerificationBanner(
      makePro({ identityReviewStatus: "rejected", docsStatus: "none" }),
    );
    expect(banner).toMatchObject({
      tone: "red",
      title: "ID verification rejected",
      actionable: true,
      href: "/verify",
    });
    expect(banner?.body).not.toContain("Your documents are being checked");
  });

  it("prompts Tier 2 approved pros to complete Tier 3 & 4 without 'being checked' text", () => {
    const banner = resolveProVerificationBanner(
      makePro({
        identityReviewStatus: "approved",
        govIdVerified: true,
        faceLivenessVerified: false,
        docsStatus: "none",
      }),
    );
    expect(banner).toMatchObject({
      tone: "amber",
      title: "Tier 2 approved · Complete Tier 3 & 4",
      actionable: true,
      href: "/verify",
    });
    expect(banner?.body).toContain("Tier 3 face liveness");
    expect(banner?.body).toContain("Tier 4 verification");
    expect(banner?.body).not.toContain("Your documents are being checked");
  });

  it("prompts Tier 3 approved pros with no Tier 4 docs to upload Tier 4 without 'being checked' text", () => {
    const banner = resolveProVerificationBanner(
      makePro({
        identityReviewStatus: "approved",
        govIdVerified: true,
        faceLivenessVerified: true,
        docsStatus: "none",
      }),
    );
    expect(banner).toMatchObject({
      tone: "amber",
      title: "Complete Tier 4 verification",
      actionable: true,
      href: "/verify",
    });
    expect(banner?.body).toContain("Tier 3 verified");
    expect(banner?.body).toContain("+1 star instantly");
    expect(banner?.body).not.toContain("Your documents are being checked");
  });

  it("shows Tier 4 under-review text when Tier 3 is approved and Tier 4 docs are submitted", () => {
    const banner = resolveProVerificationBanner(
      makePro({
        identityReviewStatus: "approved",
        govIdVerified: true,
        faceLivenessVerified: true,
        docsStatus: "under_review",
      }),
    );
    expect(banner).toMatchObject({
      tone: "amber",
      title: "Tier 4 under review",
      actionable: false,
    });
    expect(banner?.body).toContain("Your documents are being checked");
    expect(banner?.body).toContain("Tier 4 verification");
  });

  it("shows Tier 4 rejected notice when Tier 3 is approved and Tier 4 docs were rejected", () => {
    const banner = resolveProVerificationBanner(
      makePro({
        identityReviewStatus: "approved",
        govIdVerified: true,
        faceLivenessVerified: true,
        docsStatus: "rejected",
      }),
    );
    expect(banner).toMatchObject({
      tone: "red",
      title: "Tier 4 documents rejected",
      actionable: true,
      href: "/verify",
    });
    expect(banner?.body).not.toContain("Your documents are being checked");
  });

  it("hides the banner once Tier 2, Tier 3, and Tier 4 are all approved", () => {
    const banner = resolveProVerificationBanner(
      makePro({
        identityReviewStatus: "approved",
        govIdVerified: true,
        faceLivenessVerified: true,
        docsStatus: "approved",
      }),
    );
    expect(banner).toBeNull();
  });
});
