import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const ctx = vi.hoisted(() => ({
  value: null as unknown,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/store", () => ({ useApp: () => ({ theme: "dark", accountType: "motorist" }) }));
vi.mock("@/components/notifications/notification-provider", () => ({
  useNotificationsOptional: () => ctx.value,
}));
vi.mock("@/components/ui/expired-dialog", () => ({ ExpiredDialog: () => null }));
vi.mock("@/components/notifications/toasts/toast-card", () => ({
  ToastCard: () => createElement("div", { "data-testid": "card" }),
}));

import { NotificationToasts } from "@/components/notifications/notification-toasts";

const toast = {
  id: "t1",
  expiresAt: Date.now() + 5000,
  notification: {
    id: "n1",
    userId: "u1",
    category: "system",
    priority: "normal",
    title: "Hello",
    body: "World",
    createdAt: new Date().toISOString(),
  },
};

describe("in-app notification toasts", () => {
  it("sit below the notch / Dynamic Island, not behind it", () => {
    ctx.value = { toasts: [toast], dismissToast: vi.fn(), markRead: vi.fn(), openCenter: vi.fn() };
    const html = renderToStaticMarkup(createElement(NotificationToasts));
    expect(html).toContain("data-testid=\"card\"");
    // pinned to the top and adds the inset only where the shell has not already padded
    expect(html).toMatch(/style="[^"]*top:calc\(var\(--ona-edge-inset, 0px\) \+ 0\.5rem\)/);
    expect(html).not.toContain("top-2");
  });

  it("renders nothing when there is nothing to show", () => {
    ctx.value = { toasts: [], dismissToast: vi.fn(), markRead: vi.fn(), openCenter: vi.fn() };
    expect(renderToStaticMarkup(createElement(NotificationToasts))).toBe("");
  });
});
