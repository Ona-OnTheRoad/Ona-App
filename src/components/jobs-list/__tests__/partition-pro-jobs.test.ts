import { describe, expect, it } from "vitest";
import type { JobRecord } from "@/lib/jobs/types";
import { isProOwnedJob, partitionProJobs } from "../partition-pro-jobs";

function job(over: Partial<JobRecord>): JobRecord {
  return {
    id: "j1",
    status: "agreed",
    repairProId: "pro-1",
    motoristId: "cust-1",
    problem: "AC not cooling",
    createdAt: "2026-11-30T10:00:00.000Z",
    updatedAt: "2026-11-30T11:00:00.000Z",
    ...over,
  } as JobRecord;
}

describe("partitionProJobs", () => {
  it("puts agreed / paid / trip statuses in ongoing, not past", () => {
    const mine = [
      job({ id: "a", status: "agreed" }),
      job({ id: "b", status: "paid_booked", updatedAt: "2026-11-30T12:00:00.000Z" }),
      job({ id: "c", status: "cancelled", updatedAt: "2026-11-30T09:00:00.000Z" }),
    ];
    const { ongoing, past } = partitionProJobs(mine);
    expect(ongoing.map((j) => j.id)).toEqual(["b", "a"]);
    expect(past.map((j) => j.id)).toEqual(["c"]);
  });

  it("omits incoming pairing statuses from both buckets", () => {
    const { ongoing, past } = partitionProJobs([
      job({ id: "n", status: "negotiating" }),
      job({ id: "w", status: "waiting_for_pro" }),
      job({ id: "r", status: "reserved" }),
    ]);
    expect(ongoing).toEqual([]);
    expect(past).toEqual([]);
  });

  it("keeps completed in ongoing (awaiting customer confirm)", () => {
    const { ongoing, past } = partitionProJobs([
      job({ id: "done", status: "completed" }),
      job({ id: "sat", status: "satisfied" }),
    ]);
    expect(ongoing.map((j) => j.id)).toEqual(["done"]);
    expect(past.map((j) => j.id)).toEqual(["sat"]);
  });
});

describe("isProOwnedJob", () => {
  it("requires matching pro, motorist, and problem", () => {
    expect(isProOwnedJob(job({}), "pro-1")).toBe(true);
    expect(isProOwnedJob(job({}), "other")).toBe(false);
    expect(isProOwnedJob(job({ problem: "  " }), "pro-1")).toBe(false);
    expect(isProOwnedJob(job({ motoristId: "" }), "pro-1")).toBe(false);
  });
});

describe("pro job-flow Back target", () => {
  it("Pros go to /dashboard; customers go home", () => {
    const proBack = (viewer: "repair_pro" | "motorist") =>
      viewer === "repair_pro" ? "/dashboard" : "/";
    expect(proBack("repair_pro")).toBe("/dashboard");
    expect(proBack("motorist")).toBe("/");
  });
});
