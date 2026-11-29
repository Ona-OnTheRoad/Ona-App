import { describe, expect, it } from "vitest";
import {
  isStep1Ok,
  validateDetails,
  validateStep1,
  type AccountValues,
} from "../motorist-validation";

const base: AccountValues = {
  dualSignup: false,
  fullName: "Ada Okafor",
  gender: "female",
  dateOfBirth: "1990-05-05",
  phoneNational: "8012345678",
  email: "",
  idNumber: "",
  bvn: "",
  password: "Strong#Pass1",
  confirmPassword: "Strong#Pass1",
  primaryDoc: undefined,
  bankDoc: undefined,
};

describe("Customer signup: email is optional", () => {
  it("accepts a blank email", () => {
    expect(isStep1Ok(base)).toBe(true);
    expect(validateStep1(base)).toBeNull();
    expect(validateDetails(base)).toBeNull();
  });

  it("accepts a valid email", () => {
    expect(isStep1Ok({ ...base, email: "ada@ona.test" })).toBe(true);
  });

  it("still rejects an email that was typed but is wrong", () => {
    const bad = { ...base, email: "ada@" };
    expect(isStep1Ok(bad)).toBe(false);
    expect(validateStep1(bad)).toBeTruthy();
    expect(validateDetails(bad)).toBeTruthy();
  });
});
