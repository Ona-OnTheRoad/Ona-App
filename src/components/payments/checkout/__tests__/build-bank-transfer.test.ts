import { describe, expect, it } from "vitest";
import { buildBankTransferInfo } from "../build-bank-transfer";

const baseVa = {
  accountNumber: "1234567890",
  bankName: "Flutterwave MFB",
  accountName: "Ona",
  amountMajor: 0,
  currency: "NGN",
  expiresAt: null,
  note: null,
  flwRef: null,
};

describe("buildBankTransferInfo", () => {
  it("prefers VA amountMajor when positive", () => {
    const info = buildBankTransferInfo(
      { ...baseVa, amountMajor: 21270 },
      20000,
    );
    expect(info?.amountMajor).toBe(21270);
  });

  it("falls back to the full charge total when VA amount is missing", () => {
    const info = buildBankTransferInfo(
      { ...baseVa, amountMajor: 0 },
      21270,
    );
    expect(info?.amountMajor).toBe(21270);
  });

  it("does not invent an amount when both sources are empty", () => {
    const info = buildBankTransferInfo(
      { ...baseVa, amountMajor: 0 },
      null,
    );
    expect(info?.amountMajor).toBe(0);
  });

  it("returns null without an account number", () => {
    expect(
      buildBankTransferInfo({ ...baseVa, accountNumber: "  " }, 21270),
    ).toBeNull();
  });
});
