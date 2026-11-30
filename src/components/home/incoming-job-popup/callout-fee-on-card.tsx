import type { CalloutQuote } from "@/lib/callout/constants";
import type { JobRecord } from "@/lib/jobs/types";
import { formatMoney } from "@/lib/pricing";
import { useJobCallout } from "@/lib/callout/use-job-callout";
import { quoteCalloutFeeMajor } from "@/lib/callout/payable";
import { cn } from "@/lib/utils";

/**
 * Call-out only (before labour is agreed). Never invents a 0 km fallback fee —
 * that disagreed with the later total. Shows the server/live quote fee, or
 * "Calculating…" until one exists.
 */
export function CalloutFeeOnCard({
  job,
  isLight,
  quote: quoteProp,
}: {
  job: JobRecord;
  isLight: boolean;
  /** When the parent already polled, reuse it to avoid a second fetch. */
  quote?: CalloutQuote | null;
}) {
  const { quote: fetched } = useJobCallout(
    quoteProp === undefined ? job.id : undefined,
    job.status,
    job.calloutQuote,
  );
  const quote = quoteProp !== undefined ? quoteProp : fetched;
  const ink = isLight ? "text-slate-900" : "text-white";
  const muted = isLight ? "text-slate-500" : "text-white/50";
  const fee = quoteCalloutFeeMajor(quote);
  const currency = quote?.currency || job.currency || "NGN";
  return (
    <div
      className={cn(
        "mt-2.5 border-t pt-2",
        isLight ? "border-black/10" : "border-white/10",
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className={cn("text-[11px] font-bold", ink)}>Call Out Fee</span>
        {fee > 0 ? (
          <span className={cn("text-[11px] font-black tabular-nums", ink)}>
            {formatMoney(fee, currency)}
          </span>
        ) : (
          <span className={cn("text-[11px] font-semibold", muted)}>
            Calculating…
          </span>
        )}
      </div>
    </div>
  );
}
