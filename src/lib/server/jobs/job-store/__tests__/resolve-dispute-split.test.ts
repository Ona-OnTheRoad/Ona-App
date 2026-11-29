import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getJob: vi.fn(),
  applyEvent: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock("../reads", () => ({ getJob: m.getJob }));
vi.mock("../transitions", () => ({
  applyEvent: m.applyEvent,
  fireMeritRecalc: vi.fn(async () => undefined),
}));
vi.mock("../dispute-split", () => ({ prepareDisputeSplit: m.prepare }));

import { resolveAppeal, resolveDispute } from "../disputes";

const job = (over: Record<string, unknown> = {}) =>
  ({
    id: "job-1",
    status: "disputed",
    amountMinor: 1_000_000,
    motoristId: "m1",
    repairProId: "p1",
    dispute: { id: "d1", status: "open", openedBy: "motorist" },
    ...over,
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.getJob.mockResolvedValue(job());
  m.applyEvent.mockImplementation(async (j) => j);
  m.prepare.mockResolvedValue({
    plan: { proPayoutMinor: 612_500, platformFeeMinor: 35_000, customerRefundMinor: 300_000 },
  });
});

describe("resolveDispute: a split is written to the ledger before money moves", () => {
  it("split: prepares the plan, then releases (payout reads the plan)", async () => {
    const r = await resolveDispute({ jobId: "job-1", outcome: "partial_split", proPercent: 70, adminId: "a" } as never);
    expect(m.prepare).toHaveBeenCalledWith(expect.anything(), 70);
    expect("job" in r).toBe(true);
    const passed = m.applyEvent.mock.calls[0][0];
    expect(passed.proPayoutMinor).toBe(612_500);
    expect(m.applyEvent.mock.calls[0][1]).toEqual({ type: "RESOLVE_DISPUTE", outcome: "split" });
  });

  it("if the split cannot be executed, the admin gets the reason and NOTHING moves", async () => {
    m.prepare.mockResolvedValue({ error: "The pro's share would be below the ₦100 minimum bank transfer." });
    const r = await resolveDispute({ jobId: "job-1", outcome: "partial_split", proPercent: 5, adminId: "a" } as never);
    expect(r).toEqual({ error: expect.stringMatching(/₦100 minimum/) });
    expect(m.applyEvent).not.toHaveBeenCalled();
  });

  it("full release and full refund do not touch the split machinery", async () => {
    await resolveDispute({ jobId: "job-1", outcome: "full_release_pro", adminId: "a" } as never);
    await resolveDispute({ jobId: "job-1", outcome: "full_refund_motorist", adminId: "a" } as never);
    expect(m.prepare).not.toHaveBeenCalled();
    expect(m.applyEvent.mock.calls.map((c) => (c[1] as { outcome: string }).outcome)).toEqual(["release", "refund"]);
  });
});

describe("resolveAppeal: same rule for the final decision", () => {
  const appealJob = () =>
    job({
      status: "under_appeal",
      dispute: {
        id: "d1", status: "resolved", openedBy: "motorist", reason: "x", description: "y", media: [], openedAt: "t",
        decision: { outcome: "partial_split", proPercent: 50, motoristPercent: 50, decidedAt: "t" },
        appeal: { openedBy: "motorist", reason: "z", media: [], openedAt: "t" },
      },
    });

  it("split: prepares the plan; a failure stops the appeal resolution", async () => {
    m.getJob.mockResolvedValue(appealJob());
    await resolveAppeal({ jobId: "job-1", outcome: "partial_split", proPercent: 60, adminId: "a" } as never);
    expect(m.prepare).toHaveBeenCalledWith(expect.anything(), 60);
    expect(m.applyEvent).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    m.getJob.mockResolvedValue(appealJob());
    m.prepare.mockResolvedValue({ error: "The payment is released, not held, so it cannot be split." });
    const r = await resolveAppeal({ jobId: "job-1", outcome: "partial_split", proPercent: 60, adminId: "a" } as never);
    expect(r).toEqual({ error: expect.stringMatching(/cannot be split/) });
    expect(m.applyEvent).not.toHaveBeenCalled();
  });
});
