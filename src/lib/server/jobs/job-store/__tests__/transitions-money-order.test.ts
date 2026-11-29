import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  persist: vi.fn(),
  getJob: vi.fn(),
  refund: vi.fn(),
  release: vi.fn(),
}));
vi.mock("../cache", () => ({ persist: m.persist }));
vi.mock("../reads", () => ({ getJob: m.getJob }));
vi.mock("../payments", () => ({
  refundJobEscrow: m.refund,
  releaseJobEscrow: m.release,
}));
vi.mock("../notifications", () => ({
  notifyPayoutReleased: vi.fn(),
  notifyPayoutPendingSettlement: vi.fn(),
  bumpProJobsCompleted: vi.fn(),
}));
vi.mock("@/lib/server/notifications", () => ({ insertNotification: vi.fn() }));
vi.mock("@/lib/server/merit/merit-engine", () => ({ recalculateMerit: vi.fn() }));

import { JobWriteConflictError } from "../persistence-errors";
import { applyEvent } from "../transitions";

const job = (over: Record<string, unknown> = {}) =>
  ({
    id: "job-1",
    status: "in_progress",
    motoristId: "m1",
    repairProId: "p1",
    escrowStatus: "held",
    paymentId: "pay-1",
    jobVersion: 3,
    statusHistory: [],
    ...over,
  }) as never;

const order: string[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  order.length = 0;
  m.persist.mockImplementation(async (j) => {
    order.push("persist");
    return j;
  });
  m.refund.mockImplementation(async () => {
    order.push("refund");
    return { ledgerRefunded: true, gatewayStatus: "submitted", needsOps: false };
  });
  m.release.mockImplementation(async () => {
    order.push("release");
    return { ok: true, totalMinor: 1, proPayoutMinor: 1, platformFeeMinor: 0 };
  });
  m.getJob.mockResolvedValue(null);
});

describe("D-3: the job status is claimed BEFORE money moves", () => {
  it("cancel: persist (claim) happens before the refund", async () => {
    await applyEvent(job(), { type: "CANCEL", by: "motorist" }, "motorist");
    expect(order.indexOf("persist")).toBeLessThan(order.indexOf("refund"));
  });

  it("cancel that loses the version race refunds NOTHING", async () => {
    m.persist.mockRejectedValueOnce(new JobWriteConflictError("job-1"));
    await expect(
      applyEvent(job(), { type: "CANCEL", by: "motorist" }, "motorist"),
    ).rejects.toBeInstanceOf(JobWriteConflictError);
    expect(m.refund).not.toHaveBeenCalled();
  });

  it("a payout that already left is not mirrored as refunded on the job", async () => {
    m.refund.mockResolvedValueOnce({
      ledgerRefunded: false,
      gatewayStatus: "skipped_released",
      needsOps: true,
    });
    const out = await applyEvent(job(), { type: "CANCEL", by: "motorist" }, "motorist");
    expect(out.escrowStatus).toBe("held");
  });

  it("satisfied that loses the version race starts NO payout", async () => {
    m.persist.mockRejectedValueOnce(new JobWriteConflictError("job-1"));
    await expect(
      applyEvent(job({ status: "completed" }), { type: "SATISFIED" }, "motorist"),
    ).rejects.toBeInstanceOf(JobWriteConflictError);
    expect(m.release).not.toHaveBeenCalled();
  });

  it("satisfied: claim is persisted before the payout starts", async () => {
    await applyEvent(job({ status: "completed" }), { type: "SATISFIED" }, "motorist");
    expect(order.indexOf("persist")).toBeLessThan(order.indexOf("release"));
  });

  it("satisfied with a hard payout failure bounces back to completed (funds held)", async () => {
    m.release.mockResolvedValueOnce({ ok: false, message: "bad bank" });
    m.getJob.mockResolvedValue(job({ status: "satisfied", statusHistory: [] }));
    await expect(
      applyEvent(job({ status: "completed" }), { type: "SATISFIED" }, "motorist"),
    ).rejects.toThrow(/bad bank/);
    const last = m.persist.mock.calls.at(-1)![0];
    expect(last.status).toBe("completed");
    expect(last.escrowStatus).toBe("held");
  });
});
