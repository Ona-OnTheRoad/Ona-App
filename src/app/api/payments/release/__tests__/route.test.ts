import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/auth-utils", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/server/payments/escrow-store", () => ({
  getEscrowByRequest: vi.fn(),
  updateEscrow: vi.fn(),
}));
vi.mock("@/lib/server/payments/payout-settlement", () => ({
  attemptProPayout: vi.fn(),
  isJobBlockedFromRelease: vi.fn(),
}));

import { requireUser } from "@/lib/server/auth-utils";
import { getEscrowByRequest, updateEscrow } from "@/lib/server/payments/escrow-store";
import {
  attemptProPayout,
  isJobBlockedFromRelease,
} from "@/lib/server/payments/payout-settlement";
import { POST } from "@/app/api/payments/release/route";

const held = {
  id: "p1",
  requestId: "job-1",
  motoristId: "m1",
  repairProId: "pro1",
  escrowStatus: "held",
  amountMinor: 1_000_000,
  currency: "NGN",
  providerRef: "ref",
  motoristCompletedAt: "2026-01-01T00:00:00Z",
  proCompletedAt: null,
  meta: {},
};
const req = (role: string) =>
  new Request("http://x/api/payments/release", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify({ requestId: "job-1", role, userId: "pro1" }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({
    ok: true, userId: "pro1", email: null, token: "t", user: {} as never,
  });
  vi.mocked(getEscrowByRequest).mockResolvedValue(held as never);
  vi.mocked(updateEscrow).mockResolvedValue(held as never);
});

describe("POST /api/payments/release dispute gate", () => {
  it("never pays out (or even marks release_pending) while the job is disputed/cancelled/refunded", async () => {
    vi.mocked(isJobBlockedFromRelease).mockResolvedValue(true);
    const res = await POST(req("professional"));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("release_blocked");
    expect(updateEscrow).not.toHaveBeenCalled();
    expect(attemptProPayout).not.toHaveBeenCalled();
  });

  it("still pays out when the job is clear and both sides confirmed", async () => {
    vi.mocked(isJobBlockedFromRelease).mockResolvedValue(false);
    vi.mocked(attemptProPayout).mockResolvedValue({ ok: true } as never);
    await POST(req("professional"));
    expect(attemptProPayout).toHaveBeenCalledTimes(1);
  });
});
