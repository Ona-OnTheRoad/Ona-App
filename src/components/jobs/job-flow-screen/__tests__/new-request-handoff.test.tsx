// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobRecord } from "@/lib/jobs/types";
import type { AccountType } from "@/lib/types";
import {
  NEW_JOB_ID_KEY,
  NEW_REQUEST_CANCELLED_KEY,
  NEW_REQUEST_KEY,
} from "@/lib/jobs/new-request-session";
import { useJobFlowState } from "../use-job-flow-state";
import { useJobBootstrap } from "../use-job-bootstrap";

const mocks = vi.hoisted(() => ({ create: vi.fn(), cancel: vi.fn() }));
vi.mock("@/lib/jobs/client", () => ({ apiGetJob: vi.fn(), apiCreateJob: mocks.create }));
vi.mock("@/components/jobs/job-flow/cancel-search", () => ({
  cancelSearchRequest: mocks.cancel,
}));

type Props = { user: string | null; role: AccountType | null; auth: boolean };
type CreateResult = { ok: true; data: { job: JobRecord } } | { ok: false; message: string };

const real = {
  id: "real-job",
  motoristId: "cust",
  status: "sequential_pairing",
  updatedAt: "2026-11-30T15:12:11Z",
} as JobRecord;

function pendingCreate() {
  let resolve!: (v: CreateResult) => void;
  mocks.create.mockReturnValue(new Promise<CreateResult>((r) => { resolve = r; }));
  return (v: CreateResult) => act(async () => { resolve(v); await Promise.resolve(); await Promise.resolve(); });
}

function draw(initial: Props = { user: "cust", role: "motorist", auth: true }) {
  return renderHook(({ user, role, auth }: Props) => {
    const s = useJobFlowState("new");
    useJobBootstrap({ jobId: "new", backendUserId: user, accountType: role,
      authReady: true, isAuthenticated: auth, s });
    return s;
  }, { initialProps: initial });
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  sessionStorage.setItem(NEW_REQUEST_KEY, JSON.stringify({ motoristId: "cust", serviceType: "ac" }));
});
afterEach(cleanup);

describe("/jobs/new create handoff", () => {
  it("adopts the created job and records it for refresh", async () => {
    const finish = pendingCreate();
    const h = draw();
    expect(h.result.current.job?.id).toMatch(/^pending-/);
    await finish({ ok: true, data: { job: real } });
    expect(h.result.current.activeJobIdRef.current).toBe("real-job");
    expect(h.result.current.job?.id).toBe("real-job");
    expect(sessionStorage.getItem(NEW_REQUEST_KEY)).toBeNull();
    expect(sessionStorage.getItem(NEW_JOB_ID_KEY)).toBe("real-job");
  });

  it("still adopts the real id when the auth scope blinks during the create", async () => {
    const finish = pendingCreate();
    const h = draw();
    h.rerender({ user: "cust", role: "motorist", auth: false });
    h.rerender({ user: "cust", role: "professional", auth: true });
    h.rerender({ user: "cust", role: "motorist", auth: true });
    await finish({ ok: true, data: { job: real } });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(h.result.current.activeJobIdRef.current).toBe("real-job");
    expect(h.result.current.job?.id).toBe("real-job");
  });

  it("records the job but does not commit it after the screen unmounted", async () => {
    const finish = pendingCreate();
    const h = draw();
    const state = h.result.current;
    h.unmount();
    await finish({ ok: true, data: { job: real } });
    expect(state.activeJobIdRef.current).toBe("new");
    expect(sessionStorage.getItem(NEW_REQUEST_KEY)).toBeNull();
    expect(sessionStorage.getItem(NEW_JOB_ID_KEY)).toBe("real-job");
  });

  it("does not adopt or map the job when another user is signed in by the time it returns", async () => {
    const finish = pendingCreate();
    const h = draw();
    h.rerender({ user: "someone-else", role: "professional", auth: true });
    await finish({ ok: true, data: { job: real } });
    expect(h.result.current.activeJobIdRef.current).toBe("new");
    expect(sessionStorage.getItem(NEW_JOB_ID_KEY)).toBeNull();
    expect(sessionStorage.getItem(NEW_REQUEST_KEY)).toBeNull();
  });

  it("cancels the created job instead of adopting it when the customer cancelled mid-create", async () => {
    const finish = pendingCreate();
    const h = draw();
    sessionStorage.setItem(NEW_REQUEST_CANCELLED_KEY, "1");
    await finish({ ok: true, data: { job: real } });
    expect(mocks.cancel).toHaveBeenCalledWith({ jobId: "real-job", motoristId: "cust" });
    expect(h.result.current.activeJobIdRef.current).toBe("new");
    expect(sessionStorage.getItem(NEW_REQUEST_CANCELLED_KEY)).toBeNull();
  });

  it("keeps the request and shows the error when the create fails", async () => {
    const finish = pendingCreate();
    const h = draw();
    await finish({ ok: false, message: "Network error" });
    expect(h.result.current.err).toBe("Network error");
    expect(h.result.current.activeJobIdRef.current).toBe("new");
    expect(sessionStorage.getItem(NEW_REQUEST_KEY)).not.toBeNull();
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it("a fresh request clears a previous request's mapping and cancel flag", () => {
    sessionStorage.setItem(NEW_JOB_ID_KEY, "old-job");
    sessionStorage.setItem(NEW_REQUEST_CANCELLED_KEY, "1");
    pendingCreate();
    draw();
    expect(sessionStorage.getItem(NEW_JOB_ID_KEY)).toBeNull();
    expect(sessionStorage.getItem(NEW_REQUEST_CANCELLED_KEY)).toBeNull();
  });
});
