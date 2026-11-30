// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NEW_JOB_ID_KEY,
  NEW_REQUEST_CANCELLED_KEY,
  NEW_REQUEST_KEY,
} from "@/lib/jobs/new-request-session";
import { cancelPlaceholderSearch } from "../cancel-search";

const deps = (transition: unknown) =>
  ({ transition, getJob: vi.fn() }) as unknown as Parameters<typeof cancelPlaceholderSearch>[1];

beforeEach(() => sessionStorage.clear());

describe("cancelPlaceholderSearch", () => {
  it("cancels the real job on the server when its id is already known", async () => {
    sessionStorage.setItem(NEW_JOB_ID_KEY, "real-job");
    const transition = vi.fn(async () => ({ ok: true, data: { job: { status: "cancelled" } } }));
    expect(cancelPlaceholderSearch("cust", deps(transition))).toBe("cancelled");
    await Promise.resolve();
    expect(transition).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: "real-job", event: "CANCEL", actor: "motorist", actorId: "cust" }),
    );
    expect(sessionStorage.getItem(NEW_JOB_ID_KEY)).toBeNull();
  });

  it("flags the cancel for the bootstrap while the create is still in flight", () => {
    sessionStorage.setItem(NEW_REQUEST_KEY, "{}");
    const transition = vi.fn();
    expect(cancelPlaceholderSearch("cust", deps(transition))).toBe("deferred");
    expect(sessionStorage.getItem(NEW_REQUEST_CANCELLED_KEY)).toBe("1");
    expect(transition).not.toHaveBeenCalled();
  });

  it("does nothing when no request was ever sent", () => {
    const transition = vi.fn();
    expect(cancelPlaceholderSearch("cust", deps(transition))).toBe("none");
    expect(transition).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(NEW_REQUEST_CANCELLED_KEY)).toBeNull();
  });
});
