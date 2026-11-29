import { z } from "zod";
import { apiFail, apiOk } from "@/lib/server/api-json";
import { requireUser } from "@/lib/server/auth-utils";
import { getEscrowByRequest } from "@/lib/server/payments/escrow-store";
import { refundJobEscrowPayment } from "@/lib/server/payments/job-refund";
import { loadMotoristBankDetails } from "@/lib/server/payments/bank-lookup";
import { getJob } from "@/lib/server/jobs/job-store/reads";
import { serverLogger } from "@/lib/server/structured-logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  requestId: z.string().min(1),
  reason: z.string().max(300).optional(),
});

/** Job states in which the customer's money must go back (the job will not happen). */
const REFUNDABLE_JOB_STATUSES = ["cancelled", "expired"];

/**
 * Return the customer's money for a job that was cancelled or expired, when the
 * automatic refund did not complete (gateway down, key missing, ...). It is NOT a
 * way to pull money out of a live job: the job itself must already be
 * cancelled/expired, which only the normal job flow can do.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser(req);
    if (!auth.ok) return auth.response;

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return apiFail("Invalid body", 400);

    const payment = await getEscrowByRequest(parsed.data.requestId);
    if (!payment) return apiFail("Payment not found", 404);

    // Session identity only
    if (
      payment.motoristId !== auth.userId &&
      payment.repairProId !== auth.userId
    ) {
      return apiFail("Forbidden", 403);
    }

    const job = await getJob(parsed.data.requestId);
    if (!job || !REFUNDABLE_JOB_STATUSES.includes(String(job.status))) {
      return apiFail(
        "A refund is only possible once the job has been cancelled or has expired.",
        409,
        "job_not_refundable",
      );
    }

    const alreadyReturned =
      payment.escrowStatus === "refunded" && payment.meta?.refundNeedsOps !== true;
    if (alreadyReturned) {
      return apiOk({ message: "Already refunded.", gatewayStatus: payment.meta?.refundGatewayStatus ?? "submitted" });
    }
    if (
      payment.escrowStatus !== "held" &&
      payment.escrowStatus !== "pending_payment" &&
      payment.escrowStatus !== "refunded"
    ) {
      return apiFail("Nothing to refund", 400, "nothing_to_refund");
    }

    const customerBank = await loadMotoristBankDetails(payment.motoristId);
    const outcome = await refundJobEscrowPayment(
      payment,
      parsed.data.reason || "Job cancelled",
      { retryGateway: true },
    );

    return apiOk({
      message: outcome.needsOps
        ? "Refund recorded, but the gateway did not return the money yet. Support has been flagged to complete it."
        : "Refund submitted and recorded.",
      customerBankReady: Boolean(customerBank?.bankCode),
      gatewayStatus: outcome.gatewayStatus,
      gatewayMessage: outcome.gatewayMessage,
    });
  } catch (e) {
    serverLogger.error("payment.refund.failed", { operation: "refund" }, req, e);
    return apiFail("Refund could not be completed; retry or contact support", 500, "refund_failed");
  }
}
