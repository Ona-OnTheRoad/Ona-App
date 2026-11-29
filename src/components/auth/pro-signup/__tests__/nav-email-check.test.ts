// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const m = vi.hoisted(() => ({ check: vi.fn(), validate: vi.fn() }));
vi.mock("@/lib/email-available", async (orig) => ({
  ...(await orig<typeof import("@/lib/email-available")>()),
  checkEmailAvailable: m.check,
}));
vi.mock("../validation", () => ({ validateStep4: () => null, validateStep5: m.validate }));

import { EMAIL_TAKEN_MESSAGE } from "@/lib/email-available";
import { useProSignupNav } from "../use-pro-signup-nav";

const setStep = vi.fn();
const setFormError = vi.fn();
const make = (form: Record<string, unknown> = {}) => {
  const { result } = renderHook(() =>
    useProSignupNav({
      flow: { step: 5, setStep, setFormError } as never,
      form: { email: " a@b.com ", emailLocked: false, dualSignup: false, ...form } as never,
      skillSel: { skill: "mechanic", specialty: "x" } as never,
      focus: {} as never, fix: {} as never,
      step4Ok: true, step5Ok: true, step6Ok: true,
      fromMenu: false, fromProfile: false,
      routerReplace: vi.fn(), routerPush: vi.fn(), go: vi.fn(), finish: vi.fn(async () => {}),
    }),
  );
  return { onNext: () => result.current!.onNext() };
};

beforeEach(() => {
  vi.clearAllMocks();
  m.validate.mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe("contact step: duplicate email is caught before the rest of the wizard", () => {
  it("taken email stops Continue with a clear message", async () => {
    m.check.mockResolvedValue("taken");
    const nav = make();
    await act(async () => { await nav.onNext(); });
    expect(m.check).toHaveBeenCalledWith("a@b.com");
    expect(setFormError).toHaveBeenCalledWith(EMAIL_TAKEN_MESSAGE);
    expect(setStep).not.toHaveBeenCalled();
  });

  it("an available email continues", async () => {
    m.check.mockResolvedValue("ok");
    const nav = make();
    await act(async () => { await nav.onNext(); });
    expect(setStep).toHaveBeenCalled();
  });

  it("a failed check ('unknown') never blocks the user", async () => {
    m.check.mockResolvedValue("unknown");
    const nav = make();
    await act(async () => { await nav.onNext(); });
    expect(setStep).toHaveBeenCalled();
  });

  it("a customer continuing as a Pro (locked/dual) is not checked against themselves", async () => {
    const a = make({ emailLocked: true });
    const b = make({ dualSignup: true });
    await act(async () => { await a.onNext(); });
    await act(async () => { await b.onNext(); });
    expect(m.check).not.toHaveBeenCalled();
    expect(setStep).toHaveBeenCalledTimes(2);
  });
});
