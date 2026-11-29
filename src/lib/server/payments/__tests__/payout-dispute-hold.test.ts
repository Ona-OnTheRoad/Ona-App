import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/server/shop/__tests__/fake-supabase";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => db.client }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: () => true }));

const mocks = vi.hoisted(() => ({ list: vi.fn(), alert: vi.fn() }));
vi.mock("@/lib/server/payments/escrow-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/payments/escrow-store")>()),
  listEscrowsByStatuses: mocks.list,
}));
vi.mock("@/lib/server/payments/payout-alerts", () => ({
  checkPayoutFloatAndAlert: mocks.alert,
  markJobPayoutOnHold: vi.fn(),
}));

import { isJobHeldForDispute, processDuePayoutRetries } from "../payout-settlement";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.alert.mockResolvedValue({ checked: true, short: false });
  db = makeFakeDb({
    service_requests: [
      { id: "job-disputed", status: "disputed" },
      { id: "job-appeal", status: "under_appeal" },
      { id: "job-ok", status: "satisfied" },
    ],
  });
});

describe("isJobHeldForDispute", () => {
  it("is true while a dispute or appeal is open", async () => {
    expect(await isJobHeldForDispute("job-disputed")).toBe(true);
    expect(await isJobHeldForDispute("job-appeal")).toBe(true);
  });
  it("is false for a normal job", async () => {
    expect(await isJobHeldForDispute("job-ok")).toBe(false);
  });
  it("fails safe: if the job cannot be read, money does not move", async () => {
    db.client.from = (() => {
      throw new Error("db down");
    }) as never;
    expect(await isJobHeldForDispute("job-ok")).toBe(true);
  });
});

describe("processDuePayoutRetries: a pending payout does not go out during a dispute", () => {
  it("skips disputed / under-appeal jobs and never calls the payout for them", async () => {
    mocks.list.mockResolvedValue([
      { id: "e1", requestId: "job-disputed", escrowStatus: "pending_settlement", amountMinor: 100000, repairProId: "p", currency: "NGN", providerRef: "r1", meta: {} },
      { id: "e2", requestId: "job-appeal", escrowStatus: "pending_settlement", amountMinor: 100000, repairProId: "p", currency: "NGN", providerRef: "r2", meta: {} },
    ]);
    const res = await processDuePayoutRetries(30);
    expect(res).toMatchObject({ checked: 2, succeeded: 0, failed: 0, stillPending: 2 });
  });
});
