import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { egressIpAlertEmail, otpEmail, payoutFloatAlertEmail, welcomeEmail } from "@/lib/server/email/templates";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", "");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
});
afterEach(() => vi.unstubAllEnvs());

const ALL = () => [
  ["welcome (customer)", welcomeEmail({ fullName: "Ada Obi", accountType: "motorist" })],
  ["welcome (pro)", welcomeEmail({ fullName: "Ada Obi", accountType: "professional" })],
  ["otp login", otpEmail({ code: "123456" })],
  ["otp verify", otpEmail({ code: "123456", purpose: "verify" })],
  ["payout alert", payoutFloatAlertEmail({ summary: "Short by NGN 5,000.", guidance: "Top up." })],
  ["egress alert", egressIpAlertEmail({ ip: "1.2.3.4", expected: ["5.6.7.8"] })],
] as const;

describe("every app email shares the Ona layout", () => {
  it.each(["welcome (customer)", "welcome (pro)", "otp login", "otp verify", "payout alert", "egress alert"])("%s: branded, complete, with a plain-text twin", (name) => {
    const e = ALL().find(([n]) => n === name)![1];
    expect(e.subject.length).toBeGreaterThan(5);
    expect(e.html).toContain('src="https://app.example.test/brand/email-logo.png" alt="Ona"');
    expect(e.html).toContain("Roadside help when you need it");
    expect(e.html).toContain("<!DOCTYPE html>");
    expect(e.html).toContain("https://app.example.test");
    expect(e.text).toContain("Ona: Roadside help when you need it");
    for (const part of [e.html, e.text, e.subject]) {
      expect(part).not.toMatch(/Oga|Mecho|undefined|\[object|\{\{/);
    }
  });

  it("customer-facing emails show the support address; internal alerts do not", () => {
    expect(welcomeEmail({ fullName: "A", accountType: "motorist" }).html).toContain("support@o-n-a.io");
    expect(otpEmail({ code: "1" }).html).toContain("support@o-n-a.io");
    expect(payoutFloatAlertEmail({ summary: "s", guidance: "g" }).html).not.toContain("Questions?");
  });
});

describe("content", () => {
  it("welcome subjects and role-specific copy", () => {
    const c = welcomeEmail({ fullName: "Ada Obi", accountType: "motorist" });
    const p = welcomeEmail({ fullName: "Ada Obi", accountType: "professional" });
    expect(c.subject).toBe("Welcome to Ona: your Customer account is ready");
    expect(p.subject).toBe("Welcome to Ona: your Service Pro account is ready");
    expect(c.html).toContain("verified Service Pro near you");
    expect(p.html).toContain("start receiving jobs");
    expect(c.html).toContain("https://app.example.test/login/signin");
  });

  it("otp shows the code large and in the text, with the 10 minute expiry", () => {
    const e = otpEmail({ code: "482913" });
    expect(e.subject).toBe("Your Ona login code");
    expect(e.html).toContain(">482913</td>");
    expect(e.text).toContain("Your code: 482913");
    expect(e.text).toContain("10 minutes");
    expect(otpEmail({ code: "1", purpose: "verify" }).subject).toBe("Your Ona verification code");
  });
});

describe("escaping", () => {
  it("escapes the name, support address and any text a caller passes", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", " help&care@ona.test ");
    const w = welcomeEmail({ fullName: "<script>x</script> Obi", accountType: "motorist" });
    expect(w.html).not.toContain("<script>");
    expect(w.html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(w.html).toContain("help&amp;care@ona.test");
    const a = payoutFloatAlertEmail({ summary: "<img src=x onerror=1>", guidance: "g" });
    expect(a.html).not.toContain("<img src=x");
    expect(a.html).toContain("&lt;img src=x onerror=1&gt;");
    const g = egressIpAlertEmail({ ip: "<b>1</b>", expected: ["\"x\""] });
    expect(g.html).not.toContain("<b>1</b>");
  });
});
