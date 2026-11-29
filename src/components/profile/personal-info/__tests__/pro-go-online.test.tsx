// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const m = vi.hoisted(() => ({ setProLive: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn() }));
vi.mock("@/lib/store", () => ({
  useApp: () => ({ proLive: false, setProLive: m.setProLive, proServices: ["mechanic"] }),
}));
vi.mock("@/lib/toast", () => ({ toastError: m.toastError, toastSuccess: m.toastSuccess }));

import { ProPersonalInfoCard } from "../pro-personal-info-card";

const renderCard = () =>
  render(
    <ProPersonalInfoCard
      userProfile={{ fullName: "Test Pro", email: "pro@ona.test", services: ["mechanic"] } as never}
      accessToken="t"
      onAvatarUpdated={() => {}}
      onError={() => {}}
    />,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Go online on the Service Pro profile card", () => {
  it("shows WHY it refused instead of doing nothing", async () => {
    m.setProLive.mockResolvedValue("Tier 1: set up your profile. Admin must approve Tier 2 before Go Live.");
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Go online" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Admin must approve Tier 2/));
    expect(m.toastError).toHaveBeenCalledWith(expect.stringMatching(/Tier 2/));
  });

  it("confirms success with a toast and no error", async () => {
    m.setProLive.mockResolvedValue(null);
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Go online" }));
    await waitFor(() => expect(m.toastSuccess).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders interactive Change buttons for phone, email, and password", () => {
    renderCard();
    const changeButtons = screen.getAllByRole("button", { name: "Change" });
    expect(changeButtons).toHaveLength(3);
    fireEvent.click(changeButtons[0]!);
    expect(screen.getAllByRole("button", { name: "Change" })).toHaveLength(2);
  });
});
