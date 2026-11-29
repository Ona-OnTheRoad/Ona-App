import "server-only";
/**
 * Executes a dispute decided as "X% to the pro, the rest back to the customer".
 *
 * Before this existed the decision was only written on the job record, so the
 * payout step (which reads the escrow ledger) still paid the pro in full and
 * the customer's share was never returned.
 *
 *  1. prepareDisputeSplit  : validate + write the plan onto the escrow ledger
 *                            BEFORE any money moves, so the normal payout pays
 *                            the pro's share and nothing else.
 *  2. settleSplitRefund    : return the customer's share through the gateway.
 *                            Runs at most once; a failure is flagged for ops
 *                            (never silently marked as refunded).
 */

import type { JobRecord } from "@/lib/jobs/types";
import {
  computeDisputeSplit,
  disputeSplitProblem,
  type DisputeSplitPlan,
} from "@/lib/jobs/dispute-split";
import {
  getEscrowByRequest,
  updateEscrow,
} from "@/lib/server/payments/escrow-store";
import {
  attemptFlutterwaveRefund,
  isProductionRuntime,
} from "@/lib/server/payments/providers";
import { serverLogger } from "@/lib/server/structured-logger";

/** Escrow states in which the money is still ours to split. */
const SPLITTABLE = new Set(["held", "release_pending"]);

export async function prepareDisputeSplit(
  job: JobRecord,
  proPercent: number,
): Promise<{ plan: DisputeSplitPlan } | { error: string }> {
  const esc = await getEscrowByRequest(job.id);
  if (!esc) return { error: "No payment found for this job." };
  if (esc.meta?.splitRefundStatus === "submitted") {
    return { error: "This payment was already split." };
  }
  if (!SPLITTABLE.has(String(esc.escrowStatus))) {
    return {
      error: `The payment is ${esc.escrowStatus}, not held, so it cannot be split. If it was already paid out, finance must settle it manually.`,
    };
  }

  const plan = computeDisputeSplit(Number(esc.amountMinor) || 0, proPercent);
  const problem = disputeSplitProblem(plan, String(esc.currency || "NGN"));
  if (problem) return { error: problem };

  await updateEscrow(esc.id, {
    proPayoutMinor: plan.proPayoutMinor,
    platformFeeMinor: plan.platformFeeMinor,
    meta: {
      ...esc.meta,
      vatMinor: plan.vatMinor,
      splitPlan: plan,
      splitRefundMinor: plan.customerRefundMinor,
      splitRefundStatus: plan.customerRefundMinor > 0 ? "pending" : "none",
      splitPlannedAt: new Date().toISOString(),
    },
  });
  return { plan };
}

export type SplitRefundOutcome =
  | { status: "none" }
  | { status: "submitted"; refundMinor: number }
  | { status: "needs_ops"; refundMinor: number; message: string };

/** Returns the customer's share once. Safe to call repeatedly. */
export async function settleSplitRefund(
  jobId: string,
): Promise<SplitRefundOutcome> {
  const esc = await getEscrowByRequest(jobId);
  if (!esc || esc.meta?.splitRefundStatus !== "pending") return { status: "none" };

  const refundMinor = Number(esc.meta?.splitRefundMinor) || 0;
  if (refundMinor <= 0) return { status: "none" };

  let status = "needs_ops";
  let message = "";
  if (esc.provider === "mock") {
    if (isProductionRuntime()) {
      message = "Mock payments cannot be refunded in production";
    } else {
      status = "submitted";
    }
  } else if (esc.provider === "flutterwave" && esc.providerRef) {
    const gw = await attemptFlutterwaveRefund({
      providerRef: String(esc.providerRef),
      amountMajor: refundMinor / 100,
      reason: "Dispute decision: part refund to customer",
    });
    if (gw.ok) status = "submitted";
    else message = gw.message;
  } else {
    message = `Automatic refunds are not available for provider "${esc.provider}".`;
  }

  await updateEscrow(esc.id, {
    meta: {
      ...esc.meta,
      splitRefundStatus: status,
      splitRefundMessage: message || null,
      splitRefundAt: new Date().toISOString(),
    },
  });

  if (status === "submitted") return { status: "submitted", refundMinor };

  serverLogger.error(
    "payment.dispute_split.refund_needs_ops",
    { operation: "dispute_split" },
    undefined,
    new Error(`Job ${jobId}: customer share ${refundMinor} not refunded: ${message}`),
  );
  return { status: "needs_ops", refundMinor, message };
}
