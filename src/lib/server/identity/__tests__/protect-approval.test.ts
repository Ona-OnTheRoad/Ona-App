import { describe, expect, it } from "vitest";
import {
  isMotoristT2ApprovedLocked,
  isProSubmitBlocked,
  isProT2ApprovedLocked,
  protectMotoristClientPatch,
  protectProClientPatch,
} from "@/lib/server/identity/protect-approval";

describe("protect-approval", () => {
  it("locks pro T2 when gov_id_review_status is approved", () => {
    expect(isProT2ApprovedLocked({ gov_id_review_status: "approved" })).toBe(
      true,
    );
  });

  it("does not demote approved pro on gov_id re-submit patch", () => {
    const { patch, locked } = protectProClientPatch(
      {
        status: "approved",
        gov_id_review_status: "approved",
        verified: true,
        nin_verified: true,
        bvn_verified: true,
        tier2_approved_at: "2026-01-01T00:00:00Z",
      },
      {
        status: "pending",
        gov_id_review_status: "submitted",
        verified: false,
        nin_verified: false,
        bvn_verified: false,
        gov_id_number: "12345",
        pipeline_status: "pending_verification",
      },
    );
    expect(locked).toBe(true);
    expect(patch.gov_id_review_status).toBe("approved");
    expect(patch.status).toBe("approved");
    expect(patch.verified).toBe(true);
    // The ID data the approval vouches for must NOT be swappable after approval.
    expect(patch.gov_id_number).toBeUndefined();
    expect(patch.pipeline_status).toBeUndefined();
  });

  it("allows skill docs under_review without demoting account", () => {
    const { patch, locked } = protectProClientPatch(
      {
        status: "approved",
        gov_id_review_status: "approved",
        verified: true,
      },
      {
        status: "pending",
        docs_status: "under_review",
        pipeline_status: "pending_document_review",
      },
    );
    expect(locked).toBe(true);
    expect(patch.status).toBe("approved");
    expect(patch.docs_status).toBe("under_review");
  });

  it("allows full demotion when care opened needs_resubmit", () => {
    const { patch, locked } = protectProClientPatch(
      {
        status: "pending",
        gov_id_review_status: "none",
        pipeline_status: "needs_resubmit",
        rejection_reason: "Care: please re-submit",
      },
      {
        status: "pending",
        gov_id_review_status: "submitted",
        verified: false,
      },
    );
    expect(locked).toBe(false);
    expect(patch.gov_id_review_status).toBe("submitted");
  });

  it("locks motorist T2 and preserves approved on re-submit", () => {
    expect(
      isMotoristT2ApprovedLocked({
        identity_review_status: "approved",
        nin_verified: true,
        identity_verified_at: "2026-01-01T00:00:00Z",
      }),
    ).toBe(true);

    const { patch, locked } = protectMotoristClientPatch(
      {
        identity_review_status: "approved",
        nin_verified: true,
        bvn_verified: true,
        identity_verified_at: "2026-01-01T00:00:00Z",
      },
      {
        identity_review_status: "submitted",
        nin_verified: false,
        bvn_verified: false,
        identity_verified_at: null,
        gov_id_number: "ABC",
      },
    );
    expect(locked).toBe(true);
    expect(patch.identity_review_status).toBe("approved");
    expect(patch.nin_verified).toBe(true);
    expect(patch.identity_verified_at).toBe("2026-01-01T00:00:00Z");
    expect(patch.gov_id_number).toBeUndefined();
  });

  it("allows motorist re-submit after reject", () => {
    const { locked, patch } = protectMotoristClientPatch(
      { identity_review_status: "rejected", nin_verified: false },
      {
        identity_review_status: "submitted",
        nin_verified: false,
      },
    );
    expect(locked).toBe(false);
    expect(patch.identity_review_status).toBe("submitted");
  });

  it("preserves guarantor field when T2 and account approval are locked", () => {
    const guarantor = {
      fullName: "Bola Guarantor",
      phone: "08012345678",
      relationship: "Uncle",
    };
    const { locked, patch } = protectProClientPatch(
      {
        status: "approved",
        gov_id_review_status: "approved",
        verified: true,
        tier2_approved_at: "2026-01-01T00:00:00Z",
      },
      {
        status: "pending",
        pipeline_status: "pending_verification",
        guarantor,
      },
    );
    expect(locked).toBe(true);
    expect(patch.status).toBe("approved");
    expect(patch.guarantor).toEqual(guarantor);
  });

  describe("identity data is locked together with the verified flags", () => {
    const approvedPro = {
      status: "approved",
      gov_id_review_status: "approved",
      verified: true,
      nin_verified: true,
      bvn_verified: true,
      tier2_approved_at: "2026-01-01T00:00:00Z",
    };
    const swap = {
      gov_id_kind: "nin",
      gov_id_number: "99999999999",
      nin_encrypted: "99999999999",
      nin_last4: "9999",
      gov_id_front_url: "https://x/other-person.jpg",
      gov_id_back_url: "https://x/other-back.jpg",
      gov_id_meta: { primaryId: "99999999999" },
      gov_id_submitted_at: "now",
      bvn_encrypted: "88888888888",
      bvn_last4: "8888",
      bank_id_number: "88888888888",
      updated_at: "now",
    };

    it("pro: an approved pro cannot swap NIN, BVN or ID photos", () => {
      const { patch, preserved } = protectProClientPatch(approvedPro, { ...swap });
      for (const k of Object.keys(swap).filter((k) => k !== "updated_at")) {
        expect(patch[k], k).toBeUndefined();
        expect(preserved, k).toContain(k);
      }
      expect(patch.updated_at).toBe("now"); // harmless fields still go through
      expect(patch.verified).toBe(true);
    });

    it("pro: a verified BVN stays locked even when T2 is not (BVN-only protection)", () => {
      const { patch } = protectProClientPatch(
        { bvn_verified: true, status: "pending" },
        { bvn_encrypted: "1", bvn_last4: "1", bank_id_number: "1", nin_last4: "7777" },
      );
      expect(patch.bvn_encrypted).toBeUndefined();
      expect(patch.bvn_last4).toBeUndefined();
      expect(patch.bank_id_number).toBeUndefined();
      expect(patch.nin_last4).toBe("7777"); // NIN is not locked, only the verified BVN
    });

    it("pro: a not-yet-approved pro can still enter and change ID details", () => {
      const { patch, locked } = protectProClientPatch(
        { status: "pending", gov_id_review_status: "submitted" },
        { ...swap },
      );
      expect(locked).toBe(false);
      expect(patch.gov_id_number).toBe("99999999999");
    });

    it("pro: when Care opens a resubmit window the pro may change ID data again", () => {
      const { patch } = protectProClientPatch(
        { ...approvedPro, pipeline_status: "needs_resubmit" },
        { ...swap },
      );
      expect(patch.gov_id_number).toBe("99999999999");
      expect(patch.bvn_encrypted).toBe("88888888888");
    });

    it("customer: an approved customer cannot swap ID number, BVN or photos", () => {
      const { patch, preserved } = protectMotoristClientPatch(
        { identity_review_status: "approved", nin_verified: true, identity_verified_at: "2026-01-01T00:00:00Z" },
        {
          gov_id_number: "1", nin_encrypted: "1", bvn_encrypted: "2", bank_id_number: "2",
          gov_id_front_url: "x", gov_id_back_url: "y", gov_id_meta: {}, nin_last4: "1", bvn_last4: "2",
          identity_review_status: "submitted", nin_verified: false,
        },
      );
      for (const k of ["gov_id_number", "nin_encrypted", "bvn_encrypted", "bank_id_number", "gov_id_front_url", "gov_id_back_url", "gov_id_meta", "nin_last4", "bvn_last4"]) {
        expect(patch[k], k).toBeUndefined();
        expect(preserved, k).toContain(k);
      }
      expect(patch.identity_review_status).toBe("approved");
      expect(patch.nin_verified).toBe(true);
    });

    it("customer: an unapproved customer can still submit ID details", () => {
      const { patch, locked } = protectMotoristClientPatch(
        { identity_review_status: "submitted" },
        { gov_id_number: "1", nin_encrypted: "1" },
      );
      expect(locked).toBe(false);
      expect(patch.gov_id_number).toBe("1");
    });
  });

  describe("isProSubmitBlocked (suspended / blocked pros cannot reset themselves)", () => {
    it.each([
      [{ status: "suspended" }, true],
      [{ status: "blocked" }, true],
      [{ status: "banned" }, true],
      [{ pipeline_status: "suspended" }, true],
      [{ pipeline_status: "blocked" }, true],
      [{ pipeline_status: "archived" }, true],
      [{ status: " Suspended " }, true],
      [{ status: "pending" }, false],
      [{ status: "approved", pipeline_status: "live_ready" }, false],
      [{ status: "rejected", pipeline_status: "rejected" }, false],
      [null, false],
    ])("%j -> %s", (row, expected) => {
      expect(isProSubmitBlocked(row as never)).toBe(expected);
    });
  });
});
