// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  go: vi.fn(),
  check: vi.fn(),
  toast: vi.fn(),
  fields: {} as Record<string, unknown>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/auth/auth-transition", () => ({
  useAuthNavigate: () => ({ exiting: false, go: m.go }),
}));
vi.mock("@/lib/use-feedback-toast", () => ({ useFeedbackToast: (_: string, e: string) => m.toast(e) }));
vi.mock("../motorist-signup/use-motorist-fields", () => ({ useMotoristFields: () => m.fields }));
vi.mock("../motorist-signup/step-details", () => ({ StepDetails: () => null }));
vi.mock("../motorist-signup/motorist-validation", () => ({
  accountValuesOf: (v: unknown) => v,
  identityConflict: () => null,
  validateDetails: () => null,
}));
vi.mock("@/lib/email-available", async (orig) => ({
  ...(await orig<typeof import("@/lib/email-available")>()),
  checkEmailAvailable: m.check,
}));

import { EMAIL_TAKEN_MESSAGE } from "@/lib/email-available";
import { SignupDetails } from "../signup-details";

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  m.fields = {
    fullName: "Ada Okafor", email: " ada@example.com ", phoneDial: "+234", phoneNational: "8031234567",
    phoneIso: "NG", gender: "female", dateOfBirth: "1990-01-02", idNumber: "", bvn: "",
    refInput: "", urlRef: null, setRefInput: vi.fn(), dualSignup: false, emailLocked: false,
  };
});
afterEach(() => cleanup());

const tapContinue = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));

describe("Create account: duplicate email is caught on the first screen", () => {
  it("a taken email shows the message and does NOT move on or save a draft", async () => {
    m.check.mockResolvedValue("taken");
    render(<SignupDetails />);
    tapContinue();
    await waitFor(() => expect(m.toast).toHaveBeenLastCalledWith(EMAIL_TAKEN_MESSAGE));
    expect(m.check).toHaveBeenCalledWith("ada@example.com");
    expect(m.go).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it("an available email continues to phone verification", async () => {
    m.check.mockResolvedValue("ok");
    render(<SignupDetails />);
    tapContinue();
    await waitFor(() => expect(m.go).toHaveBeenCalled());
  });

  it("a failed check never blocks the user", async () => {
    m.check.mockResolvedValue("unknown");
    render(<SignupDetails />);
    tapContinue();
    await waitFor(() => expect(m.go).toHaveBeenCalled());
  });

  it("someone adding a second role (locked/dual) is not checked against themselves", async () => {
    m.fields.dualSignup = true;
    render(<SignupDetails />);
    tapContinue();
    await waitFor(() => expect(m.go).toHaveBeenCalled());
    expect(m.check).not.toHaveBeenCalled();
  });
});
