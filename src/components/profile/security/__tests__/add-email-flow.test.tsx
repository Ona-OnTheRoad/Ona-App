// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ authFetch: vi.fn() }));

vi.mock("@/lib/api-auth-headers", () => ({ authFetch: (...a: unknown[]) => net.authFetch(...a) }));
vi.mock("@/lib/toast", () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));

import type { UserProfile } from "@/lib/types";
import { EmailRow } from "../email-row";

const json = (body: unknown) => ({ json: async () => body });
const bodies = () => net.authFetch.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }));

const profile = (email: string, extra: Partial<UserProfile> = {}) =>
  ({ email, accountType: "motorist", ...extra }) as UserProfile;

beforeEach(() => {
  vi.clearAllMocks();
  net.authFetch.mockResolvedValue(json({ ok: true, data: {} }));
});
afterEach(() => cleanup());

describe("EmailRow", () => {
  it("shows Add email when the account has no email", () => {
    render(<EmailRow isLight userProfile={profile("")} accessToken="t" updateUserProfile={vi.fn()} />);
    expect(screen.getByText("Not added")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add email" })).toBeTruthy();
  });

  it("never shows the hidden internal address; it counts as no email", () => {
    render(
      <EmailRow isLight userProfile={profile("p2348012345678@noemail.ona.app")} accessToken="t" updateUserProfile={vi.fn()} />,
    );
    expect(screen.queryByText(/noemail\.ona\.app/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add email" })).toBeTruthy();
  });

  it("keeps the normal Change flow when the account has an email", () => {
    render(<EmailRow isLight userProfile={profile("ada@ona.test")} accessToken="t" updateUserProfile={vi.fn()} />);
    expect(screen.getByText("ada@ona.test")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add email" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change" })).toBeTruthy();
  });

  it("adds an email: address + password, then the emailed code, then the profile updates", async () => {
    const update = vi.fn();
    render(<EmailRow isLight userProfile={profile("")} accessToken="t" updateUserProfile={update} />);

    click("Add email");
    type(screen.getByLabelText("Email address"), "Ada@Ona.test");
    type(screen.getByLabelText("Account password"), "Strong#Pass1");
    click("Send code to my email");

    await waitFor(() => expect(screen.getByLabelText("6-digit security code")).toBeTruthy());
    expect(bodies()[0]).toEqual({ step: "send", email: "ada@ona.test", password: "Strong#Pass1" });

    type(screen.getByLabelText("6-digit security code"), "482913");
    click(/verify/i);

    await waitFor(() => expect(update).toHaveBeenCalledWith({ email: "ada@ona.test", emailVerified: true }));
    expect(bodies()[1]).toEqual({ step: "confirm", email: "ada@ona.test", code: "482913" });
  });

  it("stays on the form and does not update the profile when the server refuses", async () => {
    net.authFetch.mockResolvedValue(json({ ok: false, error: { message: "That password is not correct." } }));
    const update = vi.fn();
    render(<EmailRow isLight userProfile={profile("")} accessToken="t" updateUserProfile={update} />);

    click("Add email");
    type(screen.getByLabelText("Email address"), "ada@ona.test");
    type(screen.getByLabelText("Account password"), "wrong");
    click("Send code to my email");

    await waitFor(() => expect(net.authFetch).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("6-digit security code")).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });
});
