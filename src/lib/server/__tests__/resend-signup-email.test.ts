import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendSignupConfirmationEmail } from "@/lib/server/resend";

type SentBody = { subject: string; html: string; text: string; to: string[] };

const fetchMock = vi.fn();

function lastBody(): SentBody {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("fetch was not called");
  return JSON.parse((call[1] as RequestInit).body as string) as SentBody;
}

describe("sendSignupConfirmationEmail branding", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: "email_1" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("brands the email as Ona, never OgaMecho", async () => {
    const res = await sendSignupConfirmationEmail({
      to: "user@example.test",
      fullName: "Ada Obi",
      accountType: "motorist",
    });
    expect(res).toEqual({ ok: true, id: "email_1" });
    const body = lastBody();
    expect(body.html).toContain('alt="Ona"');
    for (const part of [body.html, body.text, body.subject]) {
      expect(part).not.toMatch(/Oga|Mecho/);
    }
  });

  it.each([
    ["motorist", "Welcome to Ona: your Customer account is ready"],
    ["professional", "Welcome to Ona: your Service Pro account is ready"],
  ] as const)("uses a punctuated subject for %s", async (accountType, subject) => {
    await sendSignupConfirmationEmail({
      to: "user@example.test",
      fullName: "Ada Obi",
      accountType,
    });
    expect(lastBody().subject).toBe(subject);
  });

  it("falls back to support@o-n-a.io when NEXT_PUBLIC_SUPPORT_EMAIL is unset", async () => {
    await sendSignupConfirmationEmail({
      to: "user@example.test",
      fullName: "Ada Obi",
      accountType: "motorist",
    });
    const body = lastBody();
    expect(body.text).toContain("contact support@o-n-a.io.");
    expect(body.html).toContain("contact support@o-n-a.io.");
  });

  it("uses NEXT_PUBLIC_SUPPORT_EMAIL when set, escaped in HTML", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", " help&care@ona.test ");
    await sendSignupConfirmationEmail({
      to: "user@example.test",
      fullName: "Ada Obi",
      accountType: "professional",
    });
    const body = lastBody();
    expect(body.text).toContain("contact help&care@ona.test.");
    expect(body.html).toContain("contact help&amp;care@ona.test.");
    expect(body.html).not.toContain("support@o-n-a.io");
  });

  it("escapes the first name in HTML", async () => {
    await sendSignupConfirmationEmail({
      to: "user@example.test",
      fullName: "<b>Ada</b> Obi",
      accountType: "motorist",
    });
    const body = lastBody();
    expect(body.html).toContain("Welcome to Ona, &lt;b&gt;Ada&lt;/b&gt;");
    expect(body.html).not.toContain("<b>Ada</b>");
  });
});
