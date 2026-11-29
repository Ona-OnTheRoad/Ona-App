import { beforeEach, describe, expect, it, vi } from "vitest";

const esc = vi.hoisted(() => ({ getEscrowByRequest: vi.fn(), updateEscrow: vi.fn(async () => ({})) }));
vi.mock("@/lib/server/payments/escrow-store", () => esc);
const prov = vi.hoisted(() => ({
  attemptFlutterwaveRefund: vi.fn(),
  isProductionRuntime: vi.fn(() => false),
}));
vi.mock("@/lib/server/payments/providers", () => prov);
vi.mock("@/lib/server/structured-logger", () => ({ serverLogger: { error: vi.fn() } }));

import { prepareDisputeSplit, settleSplitRefund } from "../dispute-split";

const escrow = (over: Record<string, unknown> = {}) => ({
  id: "pay-1",
  requestId: "job-1",
  escrowStatus: "held",
  amountMinor: 1_000_000,
  currency: "NGN",
  provider: "flutterwave",
  providerRef: "om_ref_1",
  meta: {},
  ...over,
});
const job = { id: "job-1", motoristId: "m1" } as never;
const lastPatch = () => (esc.updateEscrow.mock.calls.at(-1) as unknown[])[1] as {
  proPayoutMinor?: number;
  platformFeeMinor?: number;
  meta: Record<string, unknown>;
};

beforeEach(() => {
  vi.clearAllMocks();
  esc.getEscrowByRequest.mockResolvedValue(escrow());
  prov.isProductionRuntime.mockReturnValue(false);
});

describe("prepareDisputeSplit: the decision reaches the money ledger BEFORE anything is paid", () => {
  it("70% -> ledger says pay the pro ₦6,125 and owe the customer ₦3,000", async () => {
    const r = await prepareDisputeSplit(job, 70);
    expect("plan" in r && r.plan.customerRefundMinor).toBe(300_000);
    const p = lastPatch();
    expect(p.proPayoutMinor).toBe(612_500); // this is what the payout step reads
    expect(p.platformFeeMinor).toBe(35_000);
    expect(p.meta).toMatchObject({ vatMinor: 52_500, splitRefundMinor: 300_000, splitRefundStatus: "pending" });
  });

  it("100% to the pro leaves nothing to refund", async () => {
    await prepareDisputeSplit(job, 100);
    expect(lastPatch().meta.splitRefundStatus).toBe("none");
    expect(lastPatch().proPayoutMinor).toBe(875_000);
  });

  it("rejects a split the transfer could never complete (below ₦100), changing nothing", async () => {
    esc.getEscrowByRequest.mockResolvedValue(escrow({ amountMinor: 100_000 }));
    const r = await prepareDisputeSplit(job, 5);
    expect(r).toMatchObject({ error: expect.stringMatching(/₦100 minimum/) });
    expect(esc.updateEscrow).not.toHaveBeenCalled();
  });

  it("refuses money that is no longer held (already paid out / refunded)", async () => {
    for (const s of ["released", "refunded", "pending_settlement"]) {
      esc.getEscrowByRequest.mockResolvedValue(escrow({ escrowStatus: s }));
      const r = await prepareDisputeSplit(job, 70);
      expect(r, s).toMatchObject({ error: expect.stringMatching(/cannot be split/i) });
    }
    expect(esc.updateEscrow).not.toHaveBeenCalled();
  });

  it("refuses to split the same payment twice", async () => {
    esc.getEscrowByRequest.mockResolvedValue(escrow({ meta: { splitRefundStatus: "submitted" } }));
    expect(await prepareDisputeSplit(job, 70)).toMatchObject({ error: expect.stringMatching(/already split/i) });
  });

  it("no payment -> clear error", async () => {
    esc.getEscrowByRequest.mockResolvedValue(null);
    expect(await prepareDisputeSplit(job, 70)).toMatchObject({ error: expect.stringMatching(/No payment/) });
  });
});

describe("settleSplitRefund: the customer's share really goes back, once", () => {
  const pending = (over: Record<string, unknown> = {}) =>
    escrow({ meta: { splitRefundStatus: "pending", splitRefundMinor: 300_050 }, ...over });

  it("calls Flutterwave with the exact partial amount (kobo kept) and records success", async () => {
    esc.getEscrowByRequest.mockResolvedValue(pending());
    prov.attemptFlutterwaveRefund.mockResolvedValue({ ok: true, status: "completed" });
    const r = await settleSplitRefund("job-1");
    expect(prov.attemptFlutterwaveRefund).toHaveBeenCalledWith(
      expect.objectContaining({ providerRef: "om_ref_1", amountMajor: 3000.5 }),
    );
    expect(r).toEqual({ status: "submitted", refundMinor: 300_050 });
    expect(lastPatch().meta.splitRefundStatus).toBe("submitted");
  });

  it("is idempotent: a second call does not refund again", async () => {
    esc.getEscrowByRequest.mockResolvedValue(pending({ meta: { splitRefundStatus: "submitted", splitRefundMinor: 300_050 } }));
    expect(await settleSplitRefund("job-1")).toEqual({ status: "none" });
    expect(prov.attemptFlutterwaveRefund).not.toHaveBeenCalled();
  });

  it("a gateway refusal is flagged for ops, never reported as refunded", async () => {
    esc.getEscrowByRequest.mockResolvedValue(pending());
    prov.attemptFlutterwaveRefund.mockResolvedValue({ ok: false, code: "gateway", message: "wallet empty" });
    const r = await settleSplitRefund("job-1");
    expect(r).toMatchObject({ status: "needs_ops", message: "wallet empty" });
    expect(lastPatch().meta).toMatchObject({ splitRefundStatus: "needs_ops", splitRefundMessage: "wallet empty" });
  });

  it("nothing to do when there is no split or no refund amount", async () => {
    esc.getEscrowByRequest.mockResolvedValue(escrow());
    expect(await settleSplitRefund("job-1")).toEqual({ status: "none" });
    esc.getEscrowByRequest.mockResolvedValue(escrow({ meta: { splitRefundStatus: "none" } }));
    expect(await settleSplitRefund("job-1")).toEqual({ status: "none" });
    esc.getEscrowByRequest.mockResolvedValue(null);
    expect(await settleSplitRefund("job-1")).toEqual({ status: "none" });
  });

  it("unsupported provider is flagged, mock works outside production only", async () => {
    esc.getEscrowByRequest.mockResolvedValue(pending({ provider: "paystack" }));
    expect((await settleSplitRefund("job-1")).status).toBe("needs_ops");
    esc.getEscrowByRequest.mockResolvedValue(pending({ provider: "mock" }));
    expect((await settleSplitRefund("job-1")).status).toBe("submitted");
    esc.getEscrowByRequest.mockResolvedValue(pending({ provider: "mock" }));
    prov.isProductionRuntime.mockReturnValue(true);
    expect((await settleSplitRefund("job-1")).status).toBe("needs_ops");
  });
});
