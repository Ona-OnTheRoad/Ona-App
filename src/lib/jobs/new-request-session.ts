/**
 * Per-tab sessionStorage handshake for `/jobs/new`.
 *
 * The help flow stores the request payload and navigates to `/jobs/new`. The
 * job screen paints a `pending-…` placeholder and creates the real job in the
 * background. These keys let that create, a refresh and the searching screen's
 * cancel agree on which server job the placeholder stands for.
 */

/** Request payload written by the help flow, cleared once the job exists. */
export const NEW_REQUEST_KEY = "ona-new-request";
/** Real job id created for the current `/jobs/new` request. */
export const NEW_JOB_ID_KEY = "ona-new-job:new";
/** Set when the customer cancels while the create is still in flight. */
export const NEW_REQUEST_CANCELLED_KEY = "ona-new-request-cancelled";

function read(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

export function readNewRequestPayload(): string | null {
  return read(NEW_REQUEST_KEY);
}

export function readCreatedNewJobId(): string | null {
  return read(NEW_JOB_ID_KEY);
}

/** A fresh request supersedes any earlier mapping or cancel flag. */
export function resetNewRequestOutcome(): void {
  write(NEW_JOB_ID_KEY, null);
  write(NEW_REQUEST_CANCELLED_KEY, null);
}

/** The server created the job: the payload must never be sent again. */
export function recordNewRequestCreated(jobId: string | null): void {
  write(NEW_REQUEST_KEY, null);
  if (jobId) write(NEW_JOB_ID_KEY, jobId);
}

export function markNewRequestCancelled(): void {
  write(NEW_REQUEST_CANCELLED_KEY, "1");
}

/** Returns true once if a cancel was requested before the create returned. */
export function consumeNewRequestCancelled(): boolean {
  const cancelled = read(NEW_REQUEST_CANCELLED_KEY) === "1";
  if (cancelled) write(NEW_REQUEST_CANCELLED_KEY, null);
  return cancelled;
}
