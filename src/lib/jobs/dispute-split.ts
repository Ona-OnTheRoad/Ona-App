import { splitServiceChargeMinor } from "@/lib/pricing";

/** Flutterwave's NGN bank-transfer minimum (₦100) in kobo. */
export const MIN_PRO_TRANSFER_MINOR = 10_000;

export type DisputeSplitPlan = {
  /** Everything the customer paid (held in escrow). */
  totalMinor: number;
  /** Admin's decision, clamped to 0..100 (two decimals kept). */
  proPercent: number;
  /** The part of the payment that is the pro's to earn. */
  proGrossMinor: number;
  /** Customer's share: refunded in full, no fee and no VAT taken from it. */
  customerRefundMinor: number;
  /** Paid to the pro: their share minus Ona's fee and VAT on THAT share only. */
  proPayoutMinor: number;
  /** Ona's commission, on the pro's share only. */
  platformFeeMinor: number;
  vatMinor: number;
};

/**
 * Money split for a dispute resolved as "X% to the pro".
 *
 * Rule (business decision): the normal fee structure (pro 87.5% · Ona 5% ·
 * VAT 7.5%) applies to the part the pro actually earns; the customer's part is
 * refunded in full. Ona and the tax authority only take a cut of revenue that
 * was really earned.
 *
 * Invariant (always, to the kobo):
 *   proPayout + platformFee + vat + customerRefund === total
 */
export function computeDisputeSplit(
  totalMinor: number,
  proPercent: number,
): DisputeSplitPlan {
  const total = Math.max(0, Math.round(totalMinor));
  const pct = Number.isFinite(proPercent)
    ? Math.min(100, Math.max(0, proPercent))
    : 0;
  // Integer arithmetic on hundredths of a percent: no float drift.
  const hundredths = Math.round(pct * 100);
  const proGrossMinor = Math.min(total, Math.round((total * hundredths) / 10_000));
  const customerRefundMinor = total - proGrossMinor;
  const s = splitServiceChargeMinor(proGrossMinor);
  return {
    totalMinor: total,
    proPercent: hundredths / 100,
    proGrossMinor,
    customerRefundMinor,
    proPayoutMinor: s.proPayoutMinor,
    platformFeeMinor: s.platformFeeMinor,
    vatMinor: s.vatMinor,
  };
}

/**
 * Why a plan cannot be executed, or null when it can. Rejecting up front gives
 * the admin an immediate answer; otherwise the transfer would fail forever
 * (Flutterwave refuses transfers under ₦100) with the money stuck.
 */
export function disputeSplitProblem(
  plan: DisputeSplitPlan,
  currency: string,
): string | null {
  if (plan.totalMinor <= 0) return "There is no held payment to split.";
  if (
    currency.toUpperCase() === "NGN" &&
    plan.proPayoutMinor > 0 &&
    plan.proPayoutMinor < MIN_PRO_TRANSFER_MINOR
  ) {
    return "The pro's share would be below the ₦100 minimum bank transfer. Choose a higher percentage for the pro, or resolve the dispute as a full refund.";
  }
  return null;
}
