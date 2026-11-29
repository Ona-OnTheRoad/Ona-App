import { describe, expect, it } from "vitest";
import {
  buildCustomerChargeMajor,
  splitEscrow,
  splitServiceChargeMinor,
  toMinorUnits,
} from "@/lib/pricing";

/** Real model: Ona 5% + VAT 7.5% + Pro remainder (87.5%). The money must never drift. */
describe("revenue split invariants", () => {
  const sum = (s: ReturnType<typeof splitServiceChargeMinor>) =>
    s.proPayoutMinor + s.platformFeeMinor + s.vatMinor;

  it("clean amount: 10000 NGN", () => {
    const s = splitServiceChargeMinor(1_000_000);
    expect(s).toEqual({
      totalMinor: 1_000_000,
      platformFeeMinor: 50_000,
      vatMinor: 75_000,
      proPayoutMinor: 875_000,
    });
  });

  it("odd amount: 3333 NGN has zero drift", () => {
    const s = splitServiceChargeMinor(333_300);
    expect(sum(s)).toBe(333_300);
  });

  it("every amount from 0 to 20000 kobo sums exactly and is non-negative", () => {
    for (let n = 0; n <= 20_000; n++) {
      const s = splitServiceChargeMinor(n);
      expect(sum(s)).toBe(n);
      expect(s.proPayoutMinor).toBeGreaterThanOrEqual(0);
      expect(s.platformFeeMinor).toBeGreaterThanOrEqual(0);
      expect(s.vatMinor).toBeGreaterThanOrEqual(0);
    }
  });

  it("large amounts (up to 1bn NGN in kobo) sum exactly", () => {
    for (const n of [99_999_999, 1_000_000_001, 100_000_000_000, 7_777_777_777]) {
      expect(sum(splitServiceChargeMinor(n))).toBe(n);
    }
  });

  it("pro share stays within 1 kobo of 87.5%", () => {
    for (const n of [1, 3, 99, 333_300, 123_457, 5_000_001]) {
      const s = splitServiceChargeMinor(n);
      expect(Math.abs(s.proPayoutMinor - n * 0.875)).toBeLessThanOrEqual(1.01);
    }
  });

  it("floating-point major amounts convert to whole kobo before splitting", () => {
    // 0.1 + 0.2 and 1.005 style inputs must not leak fractional kobo.
    for (const major of [0.1 + 0.2, 1.005, 19.99, 4999.995, 33.33]) {
      const c = buildCustomerChargeMajor(major);
      const total = toMinorUnits(major, "NGN");
      expect(Number.isInteger(total)).toBe(true);
      expect(
        Math.round(
          (c.proPayoutMajor + c.platformFeeMajor + c.vatMajor) * 100,
        ),
      ).toBe(c.totalMajor * 100 === total ? total : Math.round(c.totalMajor * 100));
    }
  });

  it("labour + call-out are split on the total, not each part", () => {
    const c = buildCustomerChargeMajor(6000, 1905);
    expect(c.totalMajor).toBe(7905);
    expect(
      Math.round((c.proPayoutMajor + c.platformFeeMajor + c.vatMajor) * 100),
    ).toBe(790_500);
  });

  it("splitEscrow agrees with splitServiceChargeMinor", () => {
    for (const n of [1, 333_300, 1_000_000]) {
      const a = splitServiceChargeMinor(n);
      const b = splitEscrow(n);
      expect(b).toEqual({
        platformMinor: a.platformFeeMinor,
        proMinor: a.proPayoutMinor,
        vatMinor: a.vatMinor,
      });
    }
  });

  describe("hostile inputs never produce NaN or negative money", () => {
    for (const bad of [-500, -0.4, NaN, Infinity, -Infinity]) {
      it(`amount ${String(bad)}`, () => {
        const s = splitServiceChargeMinor(bad as number);
        for (const v of Object.values(s)) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
        }
        expect(sum(s)).toBe(s.totalMinor);
      });
    }
    it("buildCustomerChargeMajor with NaN/negative labour", () => {
      for (const [l, c] of [[NaN, 0], [-100, 50], [Infinity, 0], [100, NaN]] as const) {
        const r = buildCustomerChargeMajor(l, c);
        for (const v of Object.values(r)) expect(Number.isFinite(v)).toBe(true);
      }
    });
  });
});
