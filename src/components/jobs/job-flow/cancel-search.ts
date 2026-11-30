import { cancelJobConfirmed } from "@/lib/jobs/cancel-job";
import {
  markNewRequestCancelled,
  readCreatedNewJobId,
  readNewRequestPayload,
  resetNewRequestOutcome,
} from "@/lib/jobs/new-request-session";

export type CancelSearchResult = { ok: true } | { ok: false; message: string };

/** Cancel a customer's search; resolves ok only once the server closed it. */
export async function cancelSearchRequest(
  input: { jobId: string; motoristId: string },
  deps?: Parameters<typeof cancelJobConfirmed>[1],
): Promise<CancelSearchResult> {
  const res = await cancelJobConfirmed(
    {
      jobId: input.jobId,
      actor: "motorist",
      actorId: input.motoristId,
      reason: "motorist_cancelled_search",
    },
    deps,
  );
  return res.ok ? { ok: true } : { ok: false, message: res.message };
}

/**
 * Cancel a search the screen still shows as a `/jobs/new` placeholder. When
 * the real job id is already known it is cancelled now; when the create is
 * still in flight, the bootstrap cancels it as soon as it returns. The
 * customer is leaving, so this never waits.
 */
export function cancelPlaceholderSearch(
  motoristId: string,
  deps?: Parameters<typeof cancelJobConfirmed>[1],
): "cancelled" | "deferred" | "none" {
  const realId = readCreatedNewJobId();
  if (realId) {
    resetNewRequestOutcome();
    void cancelSearchRequest({ jobId: realId, motoristId }, deps);
    return "cancelled";
  }
  if (readNewRequestPayload()) {
    markNewRequestCancelled();
    return "deferred";
  }
  return "none";
}
