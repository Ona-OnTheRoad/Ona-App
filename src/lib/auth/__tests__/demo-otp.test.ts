import { describe, expect, it } from "vitest";
import {
  DEMO_OTP_CODE,
  emailOtpKey,
  isDemoFallbackAllowed,
  isDemoOtp,
  isDemoOtpAllowed,
  isEmailOtpKey,
} from "@/lib/auth/demo-otp";

describe("temporary demo OTP (always on)", () => {
  it("recognises the shared demo code", () => {
    expect(DEMO_OTP_CODE).toBe("336699");
    expect(isDemoOtp("336699")).toBe(true);
    expect(isDemoOtp("33-66-99")).toBe(true);
    expect(isDemoOtp("123456")).toBe(false);
  });

  it("allows demo acceptance and send fallback in every environment", () => {
    expect(isDemoOtpAllowed()).toBe(true);
    expect(isDemoOtpAllowed("phone")).toBe(true);
    expect(isDemoOtpAllowed("email")).toBe(true);
    expect(isDemoFallbackAllowed()).toBe(true);
    expect(isDemoFallbackAllowed({ devOnly: true })).toBe(true);
  });

  it("namespaces email codes away from phone codes", () => {
    expect(emailOtpKey("  Ada@Ona.TEST ")).toBe("email:ada@ona.test");
    expect(isEmailOtpKey("email:ada@ona.test")).toBe(true);
    expect(isEmailOtpKey("+2348012345678")).toBe(false);
  });
});
