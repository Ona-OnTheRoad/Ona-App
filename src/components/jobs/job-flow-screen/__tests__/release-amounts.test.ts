import { describe, expect, it } from "vitest";
import { buildCustomerChargeMajor } from "@/lib/pricing";
import type { CalloutQuote } from "@/lib/callout/constants";
import type { JobRecord } from "@/lib/jobs/types";
import { computeReleaseAmounts } from "../release-amounts";

function quote(fee: number): CalloutQuote {
  return {
    requestId: "r1",
    calloutEligible: true,
    calloutStatus: "LOCKED",
    tradeId: "mechanic",
    tradeBaseFee: 3000,
    distanceRate: 350,
    approvedRouteDistanceKm: 3,
    billableDistanceKm: 3,
    distanceCharge: fee,
    calloutFee: fee,
    currency: "NGN",
    originLatitude: null,
    originLongitude: null,
    destinationLatitude: null,
    destinationLongitude: null,
    routeSource: "test",
    calculatedAt: null,
    lockedAt: null,
  };
}

function job(partial: Partial<JobRecord>): JobRecord {
  return {
    id: "j1",
    currency: "NGN",
    agreedMajor: 20000,
    ...partial,
  } as JobRecord;
}

describe("computeReleaseAmounts", () => {
  it("splits 87.5/5/7.5 on labour + call-out total", () => {
    const expected = buildCustomerChargeMajor(20000, 1270);
    const r = computeReleaseAmounts(job({ agreedMajor: 20000 }), quote(1270));
    expect(r.releaseTotalMajor).toBe(expected.totalMajor);
    expect(r.releaseProMajor).toBe(expected.proPayoutMajor);
    expect(r.releasePlatformMajor).toBe(expected.platformFeeMajor);
    expect(r.releaseVatMajor).toBe(expected.vatMajor);
    // Not the old labour-only split + call-out pass-through
    const labourOnly = buildCustomerChargeMajor(20000);
    expect(r.releaseProMajor).not.toBe(
      labourOnly.proPayoutMajor + 1270,
    );
  });

  it("uses escrow minors when agreed labour is missing", () => {
    const r = computeReleaseAmounts(
      job({
        agreedMajor: null,
        amountMinor: 2_127_000,
        proPayoutMinor: 1_861_125,
        platformFeeMinor: 106_350,
      }),
      quote(1270),
    );
    const expected = buildCustomerChargeMajor(20000, 1270);
    expect(r.releaseTotalMajor).toBe(expected.totalMajor);
    expect(r.releaseProMajor).toBe(expected.proPayoutMajor);
  });
});
