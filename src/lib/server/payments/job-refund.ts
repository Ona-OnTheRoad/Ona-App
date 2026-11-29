import "server-only";
/**
 * Real money-back for a job escrow. The ledger is only ever flipped to
 * "refunded" together with an honest gateway outcome, so a cancelled job can
 * never look refunded while the customer's money is still sitting with us
 * without anyone knowing (`refundNeedsOps` + `refundGatewayStatus` flag it).
 */

import type { EscrowPayment } from "./escrow-store";
import { updateEscrow } from "./escrow-store";
import { attemptFlutterwaveRefund, isProductionRuntime } from "./providers";
import { serverLogger } from "@/lib/server/structured-logger";

export type JobRefundOutcome = {
  /** Escrow ledger was flipped to refunded. */
  ledgerRefunded: boolean;
  /** not_charged | mock_ok | submitted | pending_ops | failed_<code> | skipped_released */
  gatewayStatus: string;
  gatewayMessage?: string;
  /** Money may still be with us: ops must return it. */
  needsOps: boolean;
};

/** Escrow states in which no customer money has been captured yet. */
const NOT_CHARGED = new Set(["none", "pending_payment", "failed"]);

export async function refundJobEscrowPayment(
  esc: EscrowPayment,
  reason: string,
  opts: { retryGateway?: boolean } = {},
): Promise<JobRefundOutcome> {
  // Never undo a payout that already left, and never refund twice.
  if (esc.escrowStatus === "released" || esc.escrowStatus === "pending_settlement") {
    serverLogger.error(
      "payment.refund.skipped_paid_out",
      { operation: "job_refund" },
      undefined,
      new Error(`Escrow ${esc.id} is ${esc.escrowStatus}; refund skipped`),
    );
    return {
      ledgerRefunded: false,
      gatewayStatus: "skipped_released",
      gatewayMessage: "Payout already started; refund must be handled by ops.",
      needsOps: true,
    };
  }
  const retrying =
    opts.retryGateway === true &&
    esc.escrowStatus === "refunded" &&
    esc.meta?.refundNeedsOps === true;
  if (esc.escrowStatus === "refunded" && !retrying) {
    const prev = String(esc.meta?.refundGatewayStatus ?? "");
    return {
      ledgerRefunded: true,
      gatewayStatus: prev || "submitted",
      needsOps: esc.meta?.refundNeedsOps === true,
    };
  }

  let gatewayStatus = "pending_ops";
  let gatewayMessage: string | undefined;
  let gatewayRaw: unknown;

  if (NOT_CHARGED.has(String(esc.escrowStatus))) {
    gatewayStatus = "not_charged";
  } else if (esc.provider === "mock") {
    if (isProductionRuntime()) {
      gatewayStatus = "failed_mock_in_production";
      gatewayMessage = "Mock payments cannot be refunded in production";
    } else {
      gatewayStatus = "mock_ok";
    }
  } else if (esc.provider === "flutterwave" && esc.providerRef) {
    // Full refund: amount omitted so the gateway refunds exactly what was paid
    // (no whole-naira rounding of kobo amounts).
    const gw = await attemptFlutterwaveRefund({
      providerRef: String(esc.providerRef),
      reason,
    });
    if (gw.ok) {
      gatewayStatus = "submitted";
      gatewayMessage = `Flutterwave refund ${gw.status}`;
      gatewayRaw = gw.raw;
    } else {
      gatewayStatus = gw.code === "no_key" ? "pending_ops" : `failed_${gw.code}`;
      gatewayMessage = gw.message;
      gatewayRaw = gw.raw;
    }
  } else {
    gatewayMessage = `Automatic refunds are not available for provider "${esc.provider}".`;
  }

  const needsOps = !["not_charged", "mock_ok", "submitted"].includes(gatewayStatus);
  if (needsOps) {
    serverLogger.error(
      "payment.refund.needs_ops",
      { operation: "job_refund" },
      undefined,
      new Error(`Escrow ${esc.id} refund needs ops: ${gatewayStatus} ${gatewayMessage ?? ""}`),
    );
  }

  const now = new Date().toISOString();
  await updateEscrow(esc.id, {
    status: "refunded",
    escrowStatus: "refunded",
    refundedAt: now,
    meta: {
      ...esc.meta,
      refundReason: reason,
      refundGatewayStatus: gatewayStatus,
      refundGatewayMessage: gatewayMessage ?? null,
      refundNeedsOps: needsOps,
      refundLedgerAt: now,
      ...(gatewayRaw ? { refundGatewayRaw: gatewayRaw } : {}),
    },
  });

  return { ledgerRefunded: true, gatewayStatus, gatewayMessage, needsOps };
}
