import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ updateEscrow: vi.fn(async () => ({})) }));
vi.mock("@/lib/server/payments/escrow-store", () => store);
const prov = vi.hoisted(() => ({
  attemptFlutterwaveRefund: vi.fn(),
  isProductionRuntime: vi.fn(() => false),
}));
vi.mock("@/lib/server/payments/providers", () => prov);
vi.mock("@/lib/server/structured-logger", () => ({
  serverLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

import { refundJobEscrowPayment } from "@/lib/server/payments/job-refund";
import type { EscrowPayment } from "@/lib/server/payments/escrow-store";

const esc = (over: Partial<EscrowPayment> = {}): EscrowPayment =>
  ({
    id: "pay-1",
    requestId: "job-1",
    escrowStatus: "held",
    provider: "flutterwave",
    providerRef: "om_ref_1",
    amountMinor: 1234567,
    meta: {},
    ...over,
  }) as EscrowPayment;

const lastPatch = () => (store.updateEscrow.mock.calls.at(-1) as unknown[])[1] as {
  status: string;
  escrowStatus: string;
  meta: Record<string, unknown>;
};

beforeEach(() => {
  vi.clearAllMocks();
  prov.isProductionRuntime.mockReturnValue(false);
});

describe("refundJobEscrowPayment (the cancelled-job refund bug)", () => {
  it("really asks Flutterwave to return the money, for the full amount", async () => {
    prov.attemptFlutterwaveRefund.mockResolvedValue({ ok: true, status: "completed", raw: {} });
    const r = await refundJobEscrowPayment(esc(), "job_cancelled");
    expect(prov.attemptFlutterwaveRefund).toHaveBeenCalledWith(
      expect.objectContaining({ providerRef: "om_ref_1" }),
    );
    // amount omitted => full refund, no whole-naira rounding of kobo amounts
    expect((prov.attemptFlutterwaveRefund.mock.calls[0][0] as Record<string, unknown>).amountMajor).toBeUndefined();
    expect(r).toMatchObject({ ledgerRefunded: true, gatewayStatus: "submitted", needsOps: false });
    expect(lastPatch()).toMatchObject({ escrowStatus: "refunded", meta: { refundGatewayStatus: "submitted", refundNeedsOps: false } });
  });

  it("when the gateway refuses, the ledger records it honestly and flags ops", async () => {
    prov.attemptFlutterwaveRefund.mockResolvedValue({ ok: false, code: "gateway", message: "wallet empty" });
    const r = await refundJobEscrowPayment(esc(), "x");
    expect(r).toMatchObject({ gatewayStatus: "failed_gateway", needsOps: true });
    expect(lastPatch().meta).toMatchObject({ refundNeedsOps: true, refundGatewayMessage: "wallet empty" });
  });

  it("no gateway key -> pending_ops and flagged (not silently 'refunded')", async () => {
    prov.attemptFlutterwaveRefund.mockResolvedValue({ ok: false, code: "no_key", message: "no key" });
    const r = await refundJobEscrowPayment(esc(), "x");
    expect(r).toMatchObject({ gatewayStatus: "pending_ops", needsOps: true });
  });

  it("an unpaid escrow is closed without calling the gateway", async () => {
    const r = await refundJobEscrowPayment(esc({ escrowStatus: "pending_payment" }), "x");
    expect(prov.attemptFlutterwaveRefund).not.toHaveBeenCalled();
    expect(r).toMatchObject({ gatewayStatus: "not_charged", needsOps: false, ledgerRefunded: true });
  });

  it("NEVER refunds an escrow whose payout already started or finished", async () => {
    for (const s of ["released", "pending_settlement"] as const) {
      store.updateEscrow.mockClear();
      const r = await refundJobEscrowPayment(esc({ escrowStatus: s }), "x");
      expect(r).toMatchObject({ ledgerRefunded: false, gatewayStatus: "skipped_released", needsOps: true });
      expect(store.updateEscrow).not.toHaveBeenCalled();
      expect(prov.attemptFlutterwaveRefund).not.toHaveBeenCalled();
    }
  });

  it("is idempotent: an already refunded escrow is not refunded twice", async () => {
    const r = await refundJobEscrowPayment(
      esc({ escrowStatus: "refunded", meta: { refundGatewayStatus: "submitted", refundNeedsOps: false } }),
      "x",
    );
    expect(prov.attemptFlutterwaveRefund).not.toHaveBeenCalled();
    expect(store.updateEscrow).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ledgerRefunded: true, needsOps: false });
  });

  it("retry mode re-attempts only a refund that still needs ops", async () => {
    prov.attemptFlutterwaveRefund.mockResolvedValue({ ok: true, status: "completed" });
    const needy = esc({ escrowStatus: "refunded", meta: { refundNeedsOps: true, refundGatewayStatus: "failed_gateway" } });
    const r = await refundJobEscrowPayment(needy, "retry", { retryGateway: true });
    expect(prov.attemptFlutterwaveRefund).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ gatewayStatus: "submitted", needsOps: false });

    prov.attemptFlutterwaveRefund.mockClear();
    await refundJobEscrowPayment(esc({ escrowStatus: "refunded", meta: { refundNeedsOps: false } }), "retry", { retryGateway: true });
    expect(prov.attemptFlutterwaveRefund).not.toHaveBeenCalled();
  });

  it("mock provider: ok outside production, flagged in production", async () => {
    expect((await refundJobEscrowPayment(esc({ provider: "mock" }), "x")).gatewayStatus).toBe("mock_ok");
    prov.isProductionRuntime.mockReturnValue(true);
    const r = await refundJobEscrowPayment(esc({ provider: "mock" }), "x");
    expect(r).toMatchObject({ needsOps: true });
  });

  it("an unsupported provider (e.g. paystack) is flagged for manual refund", async () => {
    const r = await refundJobEscrowPayment(esc({ provider: "paystack" }), "x");
    expect(prov.attemptFlutterwaveRefund).not.toHaveBeenCalled();
    expect(r).toMatchObject({ gatewayStatus: "pending_ops", needsOps: true });
  });
});
