// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  backendUpdateProfile: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("@/lib/supabase/app-api", () => ({
  isAppBackendOnline: () => true,
  backendUpdateProfile: (...args: unknown[]) =>
    mocks.backendUpdateProfile(...args),
}));

vi.mock("@/lib/supabase/app-client", () => ({
  getAppSupabase: () => ({
    auth: {
      getSession: mocks.getSession,
    },
  }),
}));

import { useUpdateProfile } from "../use-update-profile";

const proProfile: UserProfile = {
  accountType: "professional",
  fullName: "Amidat Bello",
  email: "amidat@ona.test",
  phone: "+2348012345678",
  password: "hash",
  city: "Lagos",
  area: "Ikeja",
  registeredAt: "2026-01-01T00:00:00.000Z",
  services: ["ac"],
  guarantor: {
    fullName: "Tunde Bello",
    phone: "+2348099999999",
    relationship: "",
  },
};

describe("useUpdateProfile for Service Pro bank updates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({
      data: { session: { access_token: "tok-1234567890" } },
    });
    mocks.backendUpdateProfile.mockResolvedValue(null);
  });

  it("omits unedited guarantor on bank save so legacy guarantor fields do not reject the save", async () => {
    const persistProfile = vi.fn();
    const session = {
      setDisplayName: vi.fn(),
      userProfile: proProfile,
      setRegisteredAsState: vi.fn(),
      setProServicesState: vi.fn(),
    } as unknown as Parameters<typeof useUpdateProfile>[0];
    const profileApi = {
      persistProfile,
    } as unknown as Parameters<typeof useUpdateProfile>[1];

    const { result } = renderHook(() => useUpdateProfile(session, profileApi));

    act(() => {
      result.current.updateUserProfile({
        bankCode: "058",
        bankName: "GTBank",
        bankAccountName: "AMIDAT BELLO",
        bankAccountNumber: "0123456789",
      });
    });

    await vi.waitFor(() =>
      expect(mocks.backendUpdateProfile).toHaveBeenCalledTimes(1),
    );

    const [, payload] = mocks.backendUpdateProfile.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(payload.bankCode).toBe("058");
    expect(payload.bankAccountNumber).toBe("0123456789");
    expect(payload.guarantor).toBeUndefined();
  });

  it("skips redundant remote call when skipRemote is true", async () => {
    const persistProfile = vi.fn();
    const session = {
      setDisplayName: vi.fn(),
      userProfile: proProfile,
      setRegisteredAsState: vi.fn(),
      setProServicesState: vi.fn(),
    } as unknown as Parameters<typeof useUpdateProfile>[0];
    const profileApi = {
      persistProfile,
    } as unknown as Parameters<typeof useUpdateProfile>[1];

    const { result } = renderHook(() => useUpdateProfile(session, profileApi));

    act(() => {
      result.current.updateUserProfile({
        bankCode: "058",
        bankName: "GTBank",
        bankAccountName: "AMIDAT BELLO",
        bankAccountNumber: "0123456789",
        skipRemote: true,
      });
    });

    expect(persistProfile).toHaveBeenCalledTimes(1);
    expect(mocks.backendUpdateProfile).not.toHaveBeenCalled();
  });
});
