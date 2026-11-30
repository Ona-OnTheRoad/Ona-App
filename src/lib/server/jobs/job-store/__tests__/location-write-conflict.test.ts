import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  persist: vi.fn(),
  getJob: vi.fn(),
  travel: vi.fn(),
  move: vi.fn(),
}));
vi.mock("../cache", () => ({ persist: m.persist }));
vi.mock("../reads", () => ({ getJob: m.getJob }));
vi.mock("@/lib/server/callout/acceptance", () => ({
  recordTravelSample: m.travel,
  detectCustomerLocationChange: m.move,
}));

import type { JobRecord } from "@/lib/jobs/types";
import {
  JobPersistenceUnavailableError,
  JobWriteConflictError,
} from "../persistence-errors";
import { updateTripPartyLocation } from "../location";

const PRO = { lat: 6.61, lng: 3.54 };
const CUST_OLD = { lat: 6.62, lng: 3.5 };
const CUST_NEW = { lat: 6.63, lng: 3.51 };

const row = (over: Partial<JobRecord> = {}) =>
  ({
    id: "job-1",
    status: "en_route",
    motoristId: "cust",
    repairProId: "pro",
    motoristLocation: CUST_OLD,
    proLocation: null,
    jobVersion: 12,
    ...over,
  }) as unknown as JobRecord;

const conflict = () => new JobWriteConflictError("job-1");
const proPing = (metricsFor?: (j: JobRecord) => { distanceKm: number; etaMinutes: number }) =>
  updateTripPartyLocation({
    jobId: "job-1",
    actor: "repair_pro",
    location: PRO,
    distanceKm: 9,
    etaMinutes: 20,
    metricsFor,
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.persist.mockImplementation(async (j: JobRecord) => ({ ...j, jobVersion: (j.jobVersion ?? 0) + 1 }));
});

describe("updateTripPartyLocation under concurrent pings", () => {
  it("re-reads and saves after the customer's ping wins the race", async () => {
    // The customer's ping commits (v12 -> v13) between our read and save.
    m.getJob
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce(row({ jobVersion: 13, motoristLocation: CUST_NEW }));
    m.persist.mockRejectedValueOnce(conflict());

    const saved = await proPing();

    expect(m.getJob).toHaveBeenCalledTimes(2);
    expect(m.persist).toHaveBeenCalledTimes(2);
    const written = m.persist.mock.calls[1][0] as JobRecord;
    expect(written.jobVersion).toBe(13);
    expect(written.proLocation).toEqual(PRO);
    expect(written.proLocationAt).toBeTruthy();
    // The customer's newer position from the winning ping is kept.
    expect(written.motoristLocation).toEqual(CUST_NEW);
    expect(saved?.proLocation).toEqual(PRO);
  });

  it("recomputes metrics from the fresh read on each attempt", async () => {
    m.getJob
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce(row({ jobVersion: 13, motoristLocation: CUST_NEW }));
    m.persist.mockRejectedValueOnce(conflict());
    const metricsFor = vi.fn((j: JobRecord) => ({
      distanceKm: j.motoristLocation === CUST_NEW ? 2 : 1,
      etaMinutes: 5,
    }));

    await proPing(metricsFor);

    expect(metricsFor).toHaveBeenCalledTimes(2);
    expect(metricsFor.mock.calls[1][0].motoristLocation).toEqual(CUST_NEW);
    expect((m.persist.mock.calls[1][0] as JobRecord).distanceKm).toBe(2);
  });

  it("records the travel sample once, only after the successful save", async () => {
    m.getJob.mockResolvedValue(row());
    m.persist.mockRejectedValueOnce(conflict());
    const order: string[] = [];
    m.persist.mockImplementation(async (j: JobRecord) => { order.push("persist"); return j; });
    m.persist.mockRejectedValueOnce(conflict());
    m.travel.mockImplementation(async () => { order.push("travel"); });

    await proPing();

    expect(m.travel).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["persist", "travel"]);
  });

  it("runs the customer move check once, after the save", async () => {
    m.getJob.mockResolvedValue(row());
    m.persist.mockRejectedValueOnce(conflict());
    await updateTripPartyLocation({
      jobId: "job-1", actor: "motorist", location: CUST_NEW, distanceKm: 1, etaMinutes: 3,
    });
    expect(m.move).toHaveBeenCalledTimes(1);
    expect(m.move).toHaveBeenCalledWith(expect.objectContaining({ newLat: CUST_NEW.lat, newLng: CUST_NEW.lng }));
    expect((m.persist.mock.calls.at(-1)![0] as JobRecord).motoristLocation).toEqual(CUST_NEW);
  });

  it("gives up with the conflict after 3 lost attempts and records nothing", async () => {
    m.getJob.mockResolvedValue(row());
    m.persist.mockRejectedValue(conflict());
    await expect(proPing()).rejects.toBeInstanceOf(JobWriteConflictError);
    expect(m.persist).toHaveBeenCalledTimes(3);
    expect(m.travel).not.toHaveBeenCalled();
  });

  it("does not retry other persistence failures", async () => {
    m.getJob.mockResolvedValue(row());
    m.persist.mockRejectedValue(new JobPersistenceUnavailableError());
    await expect(proPing()).rejects.toBeInstanceOf(JobPersistenceUnavailableError);
    expect(m.persist).toHaveBeenCalledTimes(1);
  });

  it("returns null when the job disappeared before a retry", async () => {
    m.getJob.mockResolvedValueOnce(row()).mockResolvedValueOnce(null);
    m.persist.mockRejectedValueOnce(conflict());
    expect(await proPing()).toBeNull();
    expect(m.travel).not.toHaveBeenCalled();
  });
});
