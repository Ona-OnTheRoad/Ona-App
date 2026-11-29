/**
 * The headline bug: a dispute decided "70% to the pro" still paid the pro the
 * normal full amount. This drives the REAL payout code (only the gateway,
 * ledger and bank lookup are stubbed) and checks the amount that is actually
 * sent to Flutterwave.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Esc = Record<string, unknown> & { id: string; requestId: string; meta: Record<string, unknown> };
let escrow: Esc;

vi.mock("@/lib/server/payments/payout-alerts", () => ({
  checkPayoutFloatAndAlert: vi.fn(),
  markJobPayoutOnHold: vi.fn(),
}));
vi.mock("@/lib/server/payments/escrow-store", () => ({
  getEscrowByRequest: vi.fn(async () => escrow),
  listEscrowsByStatuses: vi.fn(async () => []),
  updateEscrow: vi.fn(async (_id: string, patch: Record<string, unknown>) => {
    const { meta, ...rest } = patch;
    Object.assign(escrow, rest);
    if (meta) escrow.meta = meta as Record<string, unknown>;
    return escrow;
  }),
}));
vi.mock("@/lib/server/jobs/job-store", () => ({ listDisputedJobs: vi.fn(async () => []) }));
const prov = vi.hoisted(() => ({
  releaseToPro: vi.fn(),
  findExistingFlutterwaveTransfer: vi.fn(async () => ({ found: false })),
  getFlutterwaveNgnBalances: vi.fn(async () => ({ available: 1e9, ledger: 1e9 })),
  resolveProvider: vi.fn(() => "flutterwave"),
}));
vi.mock("@/lib/server/payments/providers", () => prov);
vi.mock("@/lib/server/payments/bank-lookup", () => ({
  loadProBankDetails: vi.fn(async () => ({ bankCode: "058", accountNumber: "0123456789", accountName: "Ada Pro" })),
}));
vi.mock("@/lib/server/payments/payout-ledger", () => ({
  hasSuccessfulPayout: vi.fn(async () => false),
  recentDuplicatePayout: vi.fn(async () => ({ duplicate: false })),
  claimTransferRef: vi.fn(async () => ({ ok: true })),
  markLedgerSuccess: vi.fn(async () => undefined),
  markLedgerFailed: vi.fn(async () => undefined),
  reacquireFailedClaim: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: () => false }));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => ({}) }));

import { attemptProPayout } from "@/lib/server/payments/payout-settlement";
import { computeDisputeSplit } from "@/lib/jobs/dispute-split";

const TOTAL = 1_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  prov.releaseToPro.mockResolvedValue({ ok: true, transferRef: "tr_1" });
  escrow = {
    id: "pay-1",
    requestId: "job-1",
    repairProId: "pro-1",
    motoristId: "m-1",
    escrowStatus: "held",
    status: "paid",
    amountMinor: TOTAL,
    currency: "NGN",
    providerRef: "om_ref",
    provider: "flutterwave",
    meta: {},
  };
});

const pay = () =>
  attemptProPayout({ jobId: "job-1", repairProId: "pro-1", amountMinor: TOTAL, currency: "NGN", paymentReference: "om_ref" });

describe("payout amount after a dispute split", () => {
  it("control: with no split the pro gets the normal 87.5% of the total", async () => {
    await pay();
    expect(prov.releaseToPro).toHaveBeenCalledTimes(1);
    expect(prov.releaseToPro.mock.calls[0][0].amountMinor).toBe(875_000);
  });

  it("70% split: the pro is paid 87.5% of THEIR 70% (₦6,125), not ₦8,750", async () => {
    const plan = computeDisputeSplit(TOTAL, 70);
    // exactly what prepareDisputeSplit writes to the ledger
    escrow.proPayoutMinor = plan.proPayoutMinor;
    escrow.platformFeeMinor = plan.platformFeeMinor;
    escrow.meta = { vatMinor: plan.vatMinor, splitRefundMinor: plan.customerRefundMinor, splitRefundStatus: "pending" };

    const res = await pay();
    expect(prov.releaseToPro).toHaveBeenCalledTimes(1);
    expect(prov.releaseToPro.mock.calls[0][0].amountMinor).toBe(612_500);
    expect(res).toMatchObject({ ok: true, proPayoutMinor: 612_500 });
  });

  it("the pro's payout plus Ona's fee plus VAT plus the customer's refund never exceed what was paid", async () => {
    for (const pct of [10, 33.33, 50, 70, 90, 99]) {
      const plan = computeDisputeSplit(TOTAL, pct);
      escrow.escrowStatus = "held";
      escrow.meta = {};
      escrow.proPayoutMinor = plan.proPayoutMinor;
      escrow.platformFeeMinor = plan.platformFeeMinor;
      escrow.meta = { vatMinor: plan.vatMinor };
      prov.releaseToPro.mockClear();
      await pay();
      const sent = prov.releaseToPro.mock.calls[0][0].amountMinor as number;
      expect(sent, `${pct}%`).toBe(plan.proPayoutMinor);
      expect(sent + plan.platformFeeMinor + plan.vatMinor + plan.customerRefundMinor, `${pct}%`).toBe(TOTAL);
    }
  });
});
