import { describe, expect, it } from "vitest";
import { belowEdgeInset, belowSafeAreaTop, SAFE_AREA_TOP } from "@/lib/safe-area";

describe("safe-area helpers", () => {
  it("adds the device's top inset (Dynamic Island / notch) to a gap", () => {
    expect(belowSafeAreaTop("16px")).toBe("calc(env(safe-area-inset-top, 0px) + 16px)");
    expect(belowSafeAreaTop("0.5rem")).toBe("calc(env(safe-area-inset-top, 0px) + 0.5rem)");
  });
  it("falls back to 0px where there is no cut-out (desktop, normal browser tab)", () => {
    expect(SAFE_AREA_TOP).toContain(", 0px)");
  });

  it("edge helper uses the shell variable so normal screens are not double-padded", () => {
    expect(belowEdgeInset("0.5rem")).toBe("calc(var(--ona-edge-inset, 0px) + 0.5rem)");
  });
});

import fs from "node:fs";
import path from "node:path";

describe("globals.css shell variable", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
  it("is 0 on normal screens (the shell already pads them) and the device inset on edge-to-edge ones", () => {
    expect(css).toMatch(/#ona-phone\s*\{\s*--ona-edge-inset:\s*0px;\s*\}/);
    expect(css).toMatch(/#ona-phone\[data-edge-top\]\s*\{\s*--ona-edge-inset:\s*env\(safe-area-inset-top,\s*0px\);\s*\}/);
  });
});
