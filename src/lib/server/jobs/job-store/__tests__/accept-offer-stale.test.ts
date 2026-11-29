import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ getJob: vi.fn(), persistIfUnchanged: vi.fn(), persist: vi.fn() }));
vi.mock("../reads", () => ({ getJob: m.getJob }));
vi.mock("../cache", () => ({ persist: m.persist, persistIfUnchanged: m.persistIfUnchanged }));
vi.mock("@/lib/server/notifications", () => ({ insertNotification: vi.fn() }));

import { acceptOffer } from "../negotiation";

const offer = (id: string, side: "repair_pro" | "motorist", major: number) => ({
  id, side, amountMajor: major, amountMinor: major * 100, currency: "NGN",
  createdAt: "2026-01-01T00:00:00Z", offerIndex: 1,
});
const job = (offers: unknown[]) =>
  ({
    id: "job-1", status: "negotiating", motoristId: "m1", repairProId: "p1",
    offers, statusHistory: [], updatedAt: "t0", jobVersion: 1,
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.persistIfUnchanged.mockImplementation(async (j) => j);
});

describe("D-5: accept only binds the price the user actually saw", () => {
  it("customer saw offer-1 (₦1,000) but the Pro has since offered ₦5,000: refused with 409, nothing saved", async () => {
    m.getJob.mockResolvedValue(
      job([offer("offer-1", "repair_pro", 1000), offer("offer-2", "repair_pro", 5000)]),
    );
    const res = await acceptOffer({
      jobId: "job-1", by: "motorist", actorId: "m1", expectedOfferId: "offer-1",
    });
    expect(res).toMatchObject({ status: 409, error: expect.stringMatching(/price just changed/i) });
    expect(m.persistIfUnchanged).not.toHaveBeenCalled();
  });

  it("accepts and agrees the price when the offer on screen is still the latest", async () => {
    m.getJob.mockResolvedValue(job([offer("offer-1", "repair_pro", 1000)]));
    const res = await acceptOffer({
      jobId: "job-1", by: "motorist", actorId: "m1", expectedOfferId: "offer-1",
    });
    expect("job" in res && res.job.agreedMajor).toBe(1000);
  });
});
