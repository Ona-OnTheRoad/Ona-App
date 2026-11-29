import { describe, expect, it, vi } from "vitest";
import { askLookupOverride } from "../lookup-override";

describe("askLookupOverride", () => {
  it("shows the server message and returns the override with a trimmed reason", () => {
    const prompt = vi.fn<(message: string) => string | null>(() => "  Prembly outage, slip checked  ");
    expect(askLookupOverride("Prembly could not find this NIN.", prompt)).toEqual({
      overrideLookup: true,
      reason: "Prembly outage, slip checked",
    });
    expect(prompt.mock.calls[0][0]).toContain("Prembly could not find this NIN.");
  });

  it("approves nothing on cancel or a blank reason", () => {
    expect(askLookupOverride("m", () => null)).toBeNull();
    expect(askLookupOverride("m", () => "   ")).toBeNull();
  });
});
