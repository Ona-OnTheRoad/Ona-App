import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const captured = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock("sonner", () => ({
  Toaster: (props: Record<string, unknown>) => {
    captured.props = props;
    return null;
  },
}));
vi.mock("@/lib/store", () => ({ useApp: () => ({ theme: "dark" }) }));

import { Toaster } from "@/components/ui/sonner";

describe("snackbar position", () => {
  it("is pushed below the notch / Dynamic Island so a message is always visible", () => {
    renderToStaticMarkup(createElement(Toaster));
    const expected = "calc(env(safe-area-inset-top, 0px) + 16px)";
    expect(captured.props?.offset).toMatchObject({ top: expected });
    expect(captured.props?.mobileOffset).toMatchObject({ top: expected });
  });

  it("keeps the normal 16px gap on the other sides", () => {
    renderToStaticMarkup(createElement(Toaster));
    expect(captured.props?.mobileOffset).toMatchObject({ right: 16, left: 16, bottom: 16 });
  });
});
