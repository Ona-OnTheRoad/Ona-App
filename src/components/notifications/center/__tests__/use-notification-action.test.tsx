// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppNotification } from "@/lib/notifications/types";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
const apiGetJob = vi.fn();
vi.mock("@/lib/jobs/client", () => ({ apiGetJob: (...a: unknown[]) => apiGetJob(...a) }));

import { useNotificationAction } from "../use-notification-action";

const base = (o: Partial<AppNotification>): AppNotification =>
  ({
    id: "n1",
    userId: "u1",
    category: "requests",
    priority: "normal",
    title: "t",
    body: "b",
    createdAt: new Date().toISOString(),
    readAt: null,
    ...o,
  }) as AppNotification;

const JOB = "11111111-1111-4111-8111-111111111111";
let closeCenter: ReturnType<typeof vi.fn<() => void>>;
const setup = (accountType = "motorist") =>
  renderHook(() => useNotificationAction({ accountType, closeCenter })).result;

beforeEach(() => {
  vi.clearAllMocks();
  closeCenter = vi.fn<() => void>();
  apiGetJob.mockResolvedValue({ ok: true, data: { job: { status: "in_progress" } } });
});

describe("useNotificationAction", () => {
  it("navigates to the job and closes the centre", async () => {
    const r = setup();
    await act(async () => r.current.runAction(base({ actionType: "open_job", href: `/jobs/${JOB}`, jobId: JOB })));
    expect(push).toHaveBeenCalledWith(`/jobs/${JOB}`);
    expect(closeCenter).toHaveBeenCalled();
  });

  it("ignores a second tap while the first is still resolving the live job", async () => {
    let release!: (v: unknown) => void;
    apiGetJob.mockReturnValue(new Promise((res) => (release = res)));
    const r = setup();
    const n = base({ actionType: "open_job", href: `/jobs/${JOB}`, jobId: JOB });
    let p1!: Promise<void>;
    act(() => {
      p1 = r.current.runAction(n);
      void r.current.runAction(n);
    });
    release({ ok: true, data: { job: { status: "in_progress" } } });
    await act(async () => p1);
    expect(apiGetJob).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("a finished job opens the read-only /requests page via the dialog, not the live job", async () => {
    apiGetJob.mockResolvedValue({ ok: true, data: { job: { status: "cancelled" } } });
    const r = setup();
    await act(async () => r.current.runAction(base({ actionType: "open_job", href: `/jobs/${JOB}`, jobId: JOB })));
    expect(push).not.toHaveBeenCalled();
    expect(r.current.blockMsg).toBeTruthy();
    expect(r.current.viewHref).toBe(`/requests/${JOB}`);
  });

  it("payment released goes straight to the read-only job summary without the dialog", async () => {
    const r = setup("professional");
    await act(async () =>
      r.current.runAction(
        base({ category: "payments", actionType: "view_payment", href: `/jobs/${JOB}`, jobId: JOB, jobStatus: "released" }),
      ),
    );
    expect(push).toHaveBeenCalledWith(`/requests/${JOB}`);
    expect(r.current.blockMsg).toBeNull();
    expect(apiGetJob).not.toHaveBeenCalled();
  });

  it("a payments note with no job opens the payment history", async () => {
    const r = setup();
    await act(async () => r.current.runAction(base({ category: "payments", actionType: "view_payment", href: null })));
    expect(push).toHaveBeenCalledWith("/payments/history");
  });

  it("a note with no link and no job does nothing", async () => {
    const r = setup();
    await act(async () => r.current.runAction(base({ category: "system", actionType: "none", href: null })));
    expect(push).not.toHaveBeenCalled();
    expect(r.current.blockMsg).toBeNull();
  });

  it("a demo job never calls the API and never opens live", async () => {
    const r = setup();
    await act(async () =>
      r.current.runAction(base({ actionType: "open_job", href: "/jobs/demo-1", jobId: "demo-1" })),
    );
    expect(apiGetJob).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(r.current.blockMsg).toBeTruthy();
    expect(r.current.viewHref).toBeNull();
  });

  it("a completed job with only an href goes to that href, never /jobs/null", async () => {
    apiGetJob.mockResolvedValue({ ok: true, data: { job: { status: "completed" } } });
    const r = setup();
    await act(async () =>
      r.current.runAction(base({ category: "payments", actionType: "open_job", href: "/payments/history", jobId: null, jobStatus: "completed" })),
    );
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/payments/history");
  });

  it("a Pro pairing request goes to the dashboard", async () => {
    const r = setup("professional");
    await act(async () =>
      r.current.runAction(base({ actionType: "accept_request", href: `/jobs/${JOB}`, jobId: JOB, groupKey: "service-request-1" })),
    );
    expect(replace).toHaveBeenCalledWith("/dashboard");
    expect(closeCenter).toHaveBeenCalled();
  });
});
