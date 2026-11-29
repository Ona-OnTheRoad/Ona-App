import { describe, expect, it } from "vitest";
import {
  isPlaceholderEmail,
  placeholderEmailForPhone,
  realEmailOrNull,
} from "@/lib/placeholder-email";

describe("placeholder email", () => {
  it("is derived from the digits of the phone, whatever the format", () => {
    const want = "p2348012345678@noemail.ona.app";
    expect(placeholderEmailForPhone("+2348012345678")).toBe(want);
    expect(placeholderEmailForPhone("+234 801 234 5678")).toBe(want);
  });

  it("gives nothing for a phone with too few digits", () => {
    expect(placeholderEmailForPhone("")).toBeNull();
    expect(placeholderEmailForPhone("123")).toBeNull();
  });

  it("recognises only its own domain, case-insensitively", () => {
    expect(isPlaceholderEmail("p2348012345678@noemail.ona.app")).toBe(true);
    expect(isPlaceholderEmail(" P2348012345678@NoEmail.Ona.App ")).toBe(true);
    expect(isPlaceholderEmail("ada@ona.app")).toBe(false);
    expect(isPlaceholderEmail("ada@evil-noemail.ona.app.example.com")).toBe(false);
    expect(isPlaceholderEmail(null)).toBe(false);
  });

  it("realEmailOrNull hides placeholders and blanks but keeps real addresses", () => {
    expect(realEmailOrNull("p2348012345678@noemail.ona.app")).toBeNull();
    expect(realEmailOrNull("")).toBeNull();
    expect(realEmailOrNull(undefined)).toBeNull();
    expect(realEmailOrNull(" ada@ona.test ")).toBe("ada@ona.test");
  });
});
