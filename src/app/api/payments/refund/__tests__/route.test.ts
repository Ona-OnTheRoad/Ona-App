import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/auth-utils", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/server/payments/bank-lookup", () => ({ loadMotoristBankDetails: vi.fn() }));
vi.mock("@/lib/server/payments/escrow-store", () => ({ getEscrowByRequest: vi.fn() }));
vi.mock("@/lib/server/payments/job-refund", () => ({ refundJobEscrowPayment: vi.fn() }));
vi.mock("@/lib/server/jobs/job-store/reads", () => ({ getJob: vi.fn() }));
vi.mock("@/lib/server/structured-logger", () => ({ serverLogger: { error: vi.fn() } }));

import { requireUser } from "@/lib/server/auth-utils";
import { loadMotoristBankDetails } from "@/lib/server/payments/bank-lookup";
import { getEscrowByRequest } from "@/lib/server/payments/escrow-store";
import { refundJobEscrowPayment } from "@/lib/server/payments/job-refund";
import { getJob } from "@/lib/server/jobs/job-store/reads";
import { POST } from "@/app/api/payments/refund/route";

const authOk = (userId: string) =>
  ({ ok: true, userId, email: null, token: "t", user: {} }) as Awaited<ReturnType<typeof requireUser>>;
const req = (body: unknown) =>
  new Request("http://localhost/api/payments/refund", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
const pay = (over: Record<string, unknown> = {}) =>
  ({ id: "pay-1", motoristId: "motorist-1", repairProId: "pro-1", escrowStatus: "held", meta: {}, ...over }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue(authOk("motorist-1"));
  vi.mocked(getEscrowByRequest).mockResolvedValue(pay());
  vi.mocked(getJob).mockResolvedValue({ id: "job-1", status: "cancelled" } as never);
  vi.mocked(loadMotoristBankDetails).mockResolvedValue({ bankCode: "058" } as never);
  vi.mocked(refundJobEscrowPayment).mockResolvedValue({
    ledgerRefunded: true, gatewayStatus: "submitted", needsOps: false,
  });
});

describe("POST /api/payments/refund", () => {
  it("refunds a cancelled job's held money through the shared helper", async () => {
    const res = await POST(req({ requestId: "job-1" }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(refundJobEscrowPayment).toHaveBeenCalledWith(expect.anything(), "Job cancelled", { retryGateway: true });
    expect(json.data).toMatchObject({ gatewayStatus: "submitted", customerBankReady: true });
  });

  it("REFUSES to refund a live job (this was the money-out-of-a-running-job hole)", async () => {
    for (const status of ["paid_booked", "en_route", "arrived", "in_progress", "completed", "satisfied", "disputed"]) {
      vi.mocked(getJob).mockResolvedValue({ id: "job-1", status } as never);
      const res = await POST(req({ requestId: "job-1" }));
      expect(res.status, status).toBe(409);
    }
    expect(refundJobEscrowPayment).not.toHaveBeenCalled();
  });

  it("only the two parties of the job may call it", async () => {
    vi.mocked(requireUser).mockResolvedValue(authOk("stranger"));
    expect((await POST(req({ requestId: "job-1" }))).status).toBe(403);
    expect(refundJobEscrowPayment).not.toHaveBeenCalled();
  });

  it("already refunded and returned -> no second refund", async () => {
    vi.mocked(getEscrowByRequest).mockResolvedValue(pay({ escrowStatus: "refunded", meta: { refundNeedsOps: false } }));
    const res = await POST(req({ requestId: "job-1" }));
    expect(res.status).toBe(200);
    expect(refundJobEscrowPayment).not.toHaveBeenCalled();
  });

  it("a refund the gateway did not complete can be retried, and says so honestly", async () => {
    vi.mocked(getEscrowByRequest).mockResolvedValue(pay({ escrowStatus: "refunded", meta: { refundNeedsOps: true } }));
    vi.mocked(refundJobEscrowPayment).mockResolvedValue({ ledgerRefunded: true, gatewayStatus: "failed_gateway", needsOps: true });
    const json = await (await POST(req({ requestId: "job-1" }))).json();
    expect(refundJobEscrowPayment).toHaveBeenCalled();
    expect(json.data.message).toMatch(/did not return the money yet/i);
  });

  it("released money cannot be refunded here", async () => {
    vi.mocked(getEscrowByRequest).mockResolvedValue(pay({ escrowStatus: "released" }));
    expect((await POST(req({ requestId: "job-1" }))).status).toBe(400);
    expect(refundJobEscrowPayment).not.toHaveBeenCalled();
  });

  it("404 when there is no payment; 400 on a bad body", async () => {
    vi.mocked(getEscrowByRequest).mockResolvedValue(null);
    expect((await POST(req({ requestId: "job-1" }))).status).toBe(404);
    expect((await POST(req({}))).status).toBe(400);
  });
});
