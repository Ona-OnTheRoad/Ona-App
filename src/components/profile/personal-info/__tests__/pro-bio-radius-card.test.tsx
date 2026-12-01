// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UserProfile } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  backendUpdateProfile: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/lib/supabase/app-api", () => ({
  isAppBackendOnline: () => true,
  backendUpdateProfile: (...args: unknown[]) =>
    mocks.backendUpdateProfile(...args),
}));

vi.mock("@/lib/toast", () => ({
  toastError: (...args: unknown[]) => mocks.toastError(...args),
  toastSuccess: (...args: unknown[]) => mocks.toastSuccess(...args),
}));

import { ProBioRadiusCard } from "../pro-bio-radius-card";

const baseProfile: UserProfile = {
  accountType: "professional",
  fullName: "Test Pro",
  email: "pro@ona.test",
  phone: "+2348012345678",
  password: "hash",
  city: "Lagos",
  area: "Ikeja",
  registeredAt: "2026-01-01T00:00:00.000Z",
  bio: "Fstttttttttttttttttttttttttttttttttttttttttttttttttttttttttttteee",
  serviceRadiusKm: 5,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ProBioRadiusCard", () => {
  beforeEach(() => {
    mocks.backendUpdateProfile.mockResolvedValue(null);
  });

  it("wraps long unbroken bio words and shows fallback when empty", () => {
    const { rerender } = render(
      <ProBioRadiusCard
        userProfile={baseProfile}
        accessToken="tok-1234567890"
        onError={vi.fn()}
      />,
    );

    const bioEl = screen.getByText(baseProfile.bio!);
    expect(bioEl.className).toContain("break-words");
    expect(bioEl.className).toContain("[overflow-wrap:anywhere]");

    rerender(
      <ProBioRadiusCard
        userProfile={{ ...baseProfile, bio: "" }}
        accessToken="tok-1234567890"
        onError={vi.fn()}
      />,
    );
    expect(screen.getByText("No bio yet.")).toBeTruthy();
  });

  it("edits and persists bio inline", async () => {
    const updateUserProfile = vi.fn(() => null);
    render(
      <ProBioRadiusCard
        userProfile={baseProfile}
        accessToken="tok-1234567890"
        updateUserProfile={updateUserProfile}
        onError={vi.fn()}
      />,
    );

    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[0]);

    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "AC & engine specialist" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mocks.backendUpdateProfile).toHaveBeenCalledWith(
        "tok-1234567890",
        { bio: "AC & engine specialist" },
      ),
    );
    expect(updateUserProfile).toHaveBeenCalledWith({
      bio: "AC & engine specialist",
      skipRemote: true,
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Bio updated.");
  });

  it("edits and persists service radius inline", async () => {
    const updateUserProfile = vi.fn(() => null);
    render(
      <ProBioRadiusCard
        userProfile={baseProfile}
        accessToken="tok-1234567890"
        updateUserProfile={updateUserProfile}
        onError={vi.fn()}
      />,
    );

    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[1]);

    fireEvent.click(screen.getByRole("button", { name: "10 km" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mocks.backendUpdateProfile).toHaveBeenCalledWith(
        "tok-1234567890",
        { serviceRadiusKm: 10 },
      ),
    );
    expect(updateUserProfile).toHaveBeenCalledWith({
      serviceRadiusKm: 10,
      skipRemote: true,
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Service radius updated.");
  });
});
