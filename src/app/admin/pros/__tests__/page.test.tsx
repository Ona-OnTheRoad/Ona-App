// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const gate = vi.hoisted(() => ({ ready: true, error: null as string | null, api: vi.fn() }));
vi.mock("@/components/admin/use-admin-gate", () => ({ useAdminGate: () => ({ ...gate, adminName: "Admin", adminRole: "super_admin" }) }));
vi.mock("@/components/admin/admin-shell", () => ({ AdminShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/admin/admin-guide-banner", () => ({ AdminGuideBanner: () => null }));
const toast = vi.hoisted(() => ({ toastError: vi.fn(), toastSuccess: vi.fn(), toastInfo: vi.fn() }));
vi.mock("@/lib/toast", () => toast);
import Page from "../page";

beforeEach(() => {
  gate.ready = true;
  gate.error = null;
  gate.api.mockReset();
  toast.toastError.mockReset();
  toast.toastSuccess.mockReset();
});
afterEach(cleanup);

it("waits for auth, then requests pros and renders dual-role rows and optional-field fallbacks", async () => {
  gate.ready = false;
  gate.api.mockImplementation(async (url: string) => {
    if (url.includes("/api/admin/express-pool")) return { ok: true, data: { active: [] } };
    return {
      ok: true,
      data: {
        users: [
          {
            id: "dual",
            role: "motorist",
            full_name: "Ada",
            is_active: true,
            repair_pro_profiles: { primary_service: "mechanic", status: "approved", verified: true },
          },
          { id: "missing", is_active: false },
        ],
      },
    };
  });
  const view = render(<Page />);
  expect(gate.api).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe("Loading pros…");
  gate.ready = true;
  view.rerender(<Page />);
  expect(await screen.findByText("Ada")).toBeTruthy();
  expect(screen.getByText("mechanic")).toBeTruthy();
  expect(screen.getByText("Unnamed pro")).toBeTruthy();
  expect(screen.getByText("Inactive")).toBeTruthy();
  expect(gate.api).toHaveBeenCalledWith("/api/admin/users?role=repair_pro", { cache: "no-store" });
  expect(gate.api).toHaveBeenCalledWith("/api/admin/express-pool", { cache: "no-store" });
  expect(gate.api).toHaveBeenCalledTimes(2);
});

it("shows failures rather than an empty list and recovers through manual refresh", async () => {
  let usersCalls = 0;
  gate.api.mockImplementation(async (url: string) => {
    if (url.includes("/api/admin/express-pool")) return { ok: true, data: { active: [] } };
    usersCalls += 1;
    if (usersCalls === 1) return { ok: false, message: "Database unavailable" };
    return { ok: true, data: { users: [] } };
  });
  render(<Page />);
  await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith("Database unavailable"));
  expect(screen.queryByText("No pros found.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByText("No pros found.")).toBeTruthy();
  expect(gate.api).toHaveBeenCalledTimes(4);
});

it("toggles Ona Express pool membership for approved pros and blocks pending pros", async () => {
  gate.api.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/express-pool" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { proId: string; active: boolean };
      return { ok: true, data: body };
    }
    if (url.includes("/api/admin/express-pool")) return { ok: true, data: { active: ["pro-1"] } };
    return {
      ok: true,
      data: {
        users: [
          {
            id: "pro-1",
            full_name: "Ada Pro",
            is_active: true,
            repair_pro_profiles: { primary_service: "plumber", status: "approved", verified: true },
          },
          {
            id: "pro-2",
            full_name: "Tunde Pending",
            is_active: true,
            repair_pro_profiles: { primary_service: "solar", status: "pending", verified: false },
          },
        ],
      },
    };
  });

  render(<Page />);
  const adaToggle = (await screen.findByRole("switch", {
    name: "Ona Express for Ada Pro",
  })) as HTMLButtonElement;
  const tundeToggle = screen.getByRole("switch", {
    name: "Ona Express for Tunde Pending",
  }) as HTMLButtonElement;

  expect(adaToggle.getAttribute("aria-checked")).toBe("true");
  expect(adaToggle.disabled).toBe(false);
  expect(tundeToggle.getAttribute("aria-checked")).toBe("false");
  expect(tundeToggle.disabled).toBe(true);

  fireEvent.click(adaToggle);
  await waitFor(() =>
    expect(adaToggle.getAttribute("aria-checked")).toBe("false"),
  );
  expect(gate.api).toHaveBeenCalledWith("/api/admin/express-pool", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proId: "pro-1", active: false }),
  });
  expect(toast.toastSuccess).toHaveBeenCalledWith("Removed from Ona Express pool");
});

it("keeps loading visible until the list request resolves", async () => {
  let resolve!: (value: unknown) => void;
  gate.api.mockImplementation((url: string) => {
    if (url.includes("/api/admin/express-pool")) return Promise.resolve({ ok: true, data: { active: [] } });
    return new Promise((done) => { resolve = done; });
  });
  render(<Page />);
  expect(screen.getByRole("status")).toBeTruthy();
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  resolve({ ok: true, data: { users: [] } });
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});

it("displays auth network failure without requesting data", () => {
  gate.ready = false; gate.error = "Network error";
  render(<Page />);
  expect(toast.toastError).toHaveBeenCalledWith("Network error");
  expect(gate.api).not.toHaveBeenCalled();
});
