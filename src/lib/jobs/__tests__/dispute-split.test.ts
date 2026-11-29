import { describe, expect, it } from "vitest";
import {
  computeDisputeSplit,
  disputeSplitProblem,
  MIN_PRO_TRANSFER_MINOR,
} from "@/lib/jobs/dispute-split";

const sum = (p: ReturnType<typeof computeDisputeSplit>) =>
  p.proPayoutMinor + p.platformFeeMinor + p.vatMinor + p.customerRefundMinor;

describe("computeDisputeSplit", () => {
  it("70% on ₦10,000: customer gets exactly ₦3,000 back; fees only on the pro's ₦7,000", () => {
    const p = computeDisputeSplit(1_000_000, 70);
    expect(p.proGrossMinor).toBe(700_000);
    expect(p.customerRefundMinor).toBe(300_000);
    expect(p.proPayoutMinor).toBe(612_500); // 87.5% of 7,000
    expect(p.platformFeeMinor).toBe(35_000); // 5% of 7,000
    expect(p.vatMinor).toBe(52_500); // 7.5% of 7,000
    expect(sum(p)).toBe(1_000_000);
  });

  it("100% to the pro is exactly the normal payout, nothing refunded", () => {
    const p = computeDisputeSplit(1_000_000, 100);
    expect(p.customerRefundMinor).toBe(0);
    expect(p.proPayoutMinor).toBe(875_000);
    expect(sum(p)).toBe(1_000_000);
  });

  it("0% gives the customer everything and the pro nothing", () => {
    const p = computeDisputeSplit(1_000_000, 0);
    expect(p.customerRefundMinor).toBe(1_000_000);
    expect(p.proPayoutMinor).toBe(0);
    expect(p.platformFeeMinor).toBe(0);
    expect(sum(p)).toBe(1_000_000);
  });

  it("the parts add up to the kobo for every percentage and awkward amount", () => {
    const amounts = [1, 99, 100, 101, 12_345, 123_457, 999_999, 1_000_001, 4_567_891];
    const percents = [0, 0.01, 1, 12.5, 33.33, 33.34, 50, 66.67, 70, 99, 99.99, 100];
    for (const a of amounts) {
      for (const pct of percents) {
        const p = computeDisputeSplit(a, pct);
        expect(sum(p), `${a} @ ${pct}%`).toBe(a);
        for (const v of [p.proPayoutMinor, p.platformFeeMinor, p.vatMinor, p.customerRefundMinor, p.proGrossMinor]) {
          expect(Number.isInteger(v), `${a} @ ${pct}% integer`).toBe(true);
          expect(v, `${a} @ ${pct}% non-negative`).toBeGreaterThanOrEqual(0);
        }
        expect(p.proGrossMinor + p.customerRefundMinor).toBe(a);
      }
    }
  });

  it("the pro never receives more than their share and the customer never gets less than theirs", () => {
    for (const pct of [10, 25, 50, 75, 90]) {
      const p = computeDisputeSplit(777_777, pct);
      expect(p.proPayoutMinor).toBeLessThanOrEqual(p.proGrossMinor);
      expect(p.customerRefundMinor).toBe(777_777 - p.proGrossMinor);
    }
  });

  it("clamps nonsense percentages and survives bad numbers", () => {
    expect(computeDisputeSplit(100_000, 250).customerRefundMinor).toBe(0);
    expect(computeDisputeSplit(100_000, -5).proPayoutMinor).toBe(0);
    expect(computeDisputeSplit(100_000, Number.NaN).customerRefundMinor).toBe(100_000);
    expect(computeDisputeSplit(-50, 50).totalMinor).toBe(0);
  });
});

describe("disputeSplitProblem", () => {
  it("accepts a normal split", () => {
    expect(disputeSplitProblem(computeDisputeSplit(1_000_000, 70), "NGN")).toBeNull();
  });
  it("rejects a split whose pro payout is under the ₦100 bank-transfer minimum", () => {
    // 5% of ₦1,000 = ₦50 gross -> ₦43.75 payout
    const plan = computeDisputeSplit(100_000, 5);
    expect(plan.proPayoutMinor).toBeLessThan(MIN_PRO_TRANSFER_MINOR);
    expect(disputeSplitProblem(plan, "NGN")).toMatch(/₦100 minimum/);
  });
  it("a 0% pro share is fine (that is just a refund)", () => {
    expect(disputeSplitProblem(computeDisputeSplit(100_000, 0), "NGN")).toBeNull();
  });
  it("rejects when nothing is held", () => {
    expect(disputeSplitProblem(computeDisputeSplit(0, 50), "NGN")).toMatch(/no held payment/i);
  });
});
