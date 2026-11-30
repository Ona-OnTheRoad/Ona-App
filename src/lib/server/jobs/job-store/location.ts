import "server-only";
import type { JobRecord } from "@/lib/jobs/types";
import { nowIso } from "./mappers";
import { persist } from "./cache";
import { getJob } from "./reads";
import { JobWriteConflictError } from "./persistence-errors";

type LatLng = { lat: number; lng: number };
type TripMetrics = {
  distanceKm: number;
  etaMinutes: number;
  metricsSource?: string;
};

/** Both parties ping together every ~45 s; a lost race re-reads and retries. */
const LOCATION_WRITE_ATTEMPTS = 3;

/**
 * Live GPS from Service Pro or Motorist during active trip.
 *
 * Saves through persist's job_version check. When the other party's ping (or
 * any other write) lands between our read and save, re-read and re-apply up
 * to LOCATION_WRITE_ATTEMPTS times, recomputing metrics from the fresh row so
 * the other party's newest position is used. Call-out side effects run once,
 * after the save, so a lost attempt never records anything.
 */
export async function updateTripPartyLocation(input: {
  jobId: string;
  actor: "motorist" | "repair_pro";
  location: LatLng;
  distanceKm: number;
  etaMinutes: number;
  metricsSource?: string;
  durationText?: string;
  distanceText?: string;
  /** Recompute metrics from the freshly read row on every attempt. */
  metricsFor?: (job: JobRecord) => TripMetrics;
}): Promise<JobRecord | null> {
  for (let attempt = 1; ; attempt++) {
    const job = await getJob(input.jobId);
    if (!job) return null;
    const ts = nowIso();
    const metrics = input.metricsFor?.(job) ?? {
      distanceKm: input.distanceKm,
      etaMinutes: input.etaMinutes,
      metricsSource: input.metricsSource,
    };
    const next: JobRecord = {
      ...job,
      distanceKm: metrics.distanceKm,
      etaMinutes: metrics.etaMinutes,
      etaText: input.durationText ?? job.etaText,
      distanceText: input.distanceText ?? job.distanceText,
      etaSource: metrics.metricsSource ?? job.etaSource,
      updatedAt: ts,
    };
    if (input.actor === "repair_pro") {
      next.proLocation = input.location;
      next.proLocationAt = ts;
    } else {
      next.motoristLocation = input.location;
      next.motoristLocationAt = ts;
    }

    let saved: JobRecord;
    try {
      saved = await persist(next);
    } catch (e) {
      if (
        e instanceof JobWriteConflictError &&
        attempt < LOCATION_WRITE_ATTEMPTS
      ) {
        continue;
      }
      throw e;
    }

    await recordLocationSideEffects(job, input.actor, input.location, ts);
    return saved;
  }
}

async function recordLocationSideEffects(
  job: JobRecord,
  actor: "motorist" | "repair_pro",
  location: LatLng,
  ts: string,
): Promise<void> {
  try {
    const { recordTravelSample, detectCustomerLocationChange } =
      await import("@/lib/server/callout/acceptance");
    if (actor === "repair_pro") {
      await recordTravelSample({
        requestId: job.id,
        proId: job.repairProId,
        gps: { lat: location.lat, lng: location.lng, capturedAt: ts },
      });
    } else {
      await detectCustomerLocationChange({
        requestId: job.id,
        actorId: job.motoristId,
        proId: job.repairProId,
        newLat: location.lat,
        newLng: location.lng,
      });
    }
  } catch {
    /* optional */
  }
}

/** @deprecated use updateTripPartyLocation */
export async function updateJobLocation(input: {
  jobId: string;
  proLocation: { lat: number; lng: number };
  distanceKm: number;
  etaMinutes: number;
  metricsSource?: string;
  durationText?: string;
  distanceText?: string;
}): Promise<JobRecord | null> {
  return updateTripPartyLocation({
    jobId: input.jobId,
    actor: "repair_pro",
    location: input.proLocation,
    distanceKm: input.distanceKm,
    etaMinutes: input.etaMinutes,
    metricsSource: input.metricsSource,
    durationText: input.durationText,
    distanceText: input.distanceText,
  });
}
