import { ONGOING_STATUSES } from "@/components/dashboard/dashboard-helpers";
import type { JobRecord } from "@/lib/jobs/types";
import { PRO_PAST } from "./pro-past-format";

/** Same mine filter as Dashboard / past-jobs list. */
export function isProOwnedJob(
  j: JobRecord,
  backendUserId: string,
): boolean {
  if (j.repairProId !== backendUserId) return false;
  if (!j.motoristId || !j.problem?.trim()) return false;
  return true;
}

/**
 * Split the pro's jobs into live Ongoing (Dashboard set) and Past history.
 * Incoming pairing statuses are intentionally omitted (Dashboard / popup only).
 */
export function partitionProJobs(mine: JobRecord[]): {
  ongoing: JobRecord[];
  past: JobRecord[];
} {
  const byUpdatedDesc = (a: JobRecord, b: JobRecord) =>
    new Date(b.updatedAt || b.createdAt).getTime() -
    new Date(a.updatedAt || a.createdAt).getTime();

  const ongoing = mine
    .filter((j) => ONGOING_STATUSES.has(j.status))
    .sort(byUpdatedDesc);

  // completed is in both Dashboard Ongoing and PRO_PAST — keep it Ongoing-only here.
  const past = mine
    .filter(
      (j) => PRO_PAST.has(j.status) && !ONGOING_STATUSES.has(j.status),
    )
    .sort(byUpdatedDesc)
    .slice(0, 40);

  return { ongoing, past };
}
