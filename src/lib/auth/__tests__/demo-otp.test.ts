import { describe, expect, it } from "vitest";
import * as otpKeys from "@/lib/auth/demo-otp";

describe("OTP keys (there is no demo code)", () => {
  it("exports only the storage-key helpers", () => {
    expect(Object.keys(otpKeys).sort()).toEqual(["emailOtpKey", "isEmailOtpKey"]);
  });

  it("namespaces email codes away from phone codes", () => {
    expect(otpKeys.emailOtpKey("  Ada@Ona.TEST ")).toBe("email:ada@ona.test");
    expect(otpKeys.isEmailOtpKey("email:ada@ona.test")).toBe(true);
    expect(otpKeys.isEmailOtpKey("+2348012345678")).toBe(false);
  });
});
