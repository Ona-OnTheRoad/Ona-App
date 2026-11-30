import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";
import { POST } from "@/app/api/auth/otp/send/route";
import { DEMO_OTP_CODE } from "@/lib/auth/demo-otp";
import { isSmsConfigured, sendSms } from "@/lib/server/sms/send";
import { isResendConfigured, sendResendEmail } from "@/lib/server/resend";
import { createServiceSupabase } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: vi.fn(() => true) }));
vi.mock("@/lib/server/modules/rate-limit", () => ({
  rateLimitAsync: vi.fn(async () => ({ ok: true })),
  rateLimitUnavailableResponse: vi.fn(() => null),
}));
vi.mock("@/lib/server/sms/send", () => ({
  isSmsConfigured: vi.fn(() => false),
  sendSms: vi.fn(),
}));
vi.mock("@/lib/server/resend", () => ({
  isResendConfigured: vi.fn(() => false),
  sendResendEmail: vi.fn(),
}));

const PHONE = "+2348000000001";
const EMAIL = "person@example.test";

type Write = { table: string; op: "insert" | "update"; values: Record<string, unknown> };

/** Minimal chainable stand-in for the two tables the route touches. */
function fakeDb() {
  const writes: Write[] = [];
  const from = (table: string) => {
    const read = table === "profiles"
      ? { data: [{ id: "u1", phone: PHONE, email: EMAIL, is_active: true }], error: null }
      : { data: [], error: null };
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "ilike", "order", "is"]) chain[m] = () => chain;
    chain.limit = async () => read;
    chain.maybeSingle = async () => ({ data: read.data[0] ?? null, error: null });
    chain.update = (values: Record<string, unknown>) => {
      writes.push({ table, op: "update", values });
      const done = { eq: () => done, is: async () => ({ error: null }) };
      return done;
    };
    chain.insert = async (values: Record<string, unknown>) => {
      writes.push({ table, op: "insert", values });
      return { error: null };
    };
    return chain;
  };
  vi.mocked(createServiceSupabase).mockReturnValue(
    { from } as unknown as ReturnType<typeof createServiceSupabase>,
  );
  return writes;
}

function send(channel: "phone" | "email") {
  return POST(new Request("https://ona.test/api/auth/otp/send", {
    method: "POST",
    body: JSON.stringify({ channel, target: channel === "phone" ? PHONE : EMAIL }),
  }));
}

function productionEnv() {
  vi.stubEnv("NODE_ENV", "production");
}

function developmentEnv() {
  vi.stubEnv("NODE_ENV", "development");
}

/** The stored hash of the demo code, as the route computes it. */
function demoHash(dest: string): string {
  return createHash("sha256")
    .update(`${dest}:${DEMO_OTP_CODE}:${process.env.SUPABASE_SERVICE_ROLE_KEY || "om"}`)
    .digest("hex");
}

/** The 6-digit code inside the SMS text or the email body. */
function codeIn(text: string): string {
  return /\b(\d{6})\b/.exec(text)?.[1] ?? "";
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isSmsConfigured).mockReturnValue(false);
  vi.mocked(isResendConfigured).mockReturnValue(false);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("POST /api/auth/otp/send delivery", () => {
  it("falls back to the demo code when SMS fails (including production)", async () => {
    productionEnv();
    const writes = fakeDb();
    vi.mocked(isSmsConfigured).mockReturnValue(true);
    vi.mocked(sendSms).mockResolvedValue({ ok: false, error: "provider down", attempts: [] });

    const res = await send("phone");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.sent).toBe(true);
    expect(body.data.delivery).toBe("demo");
    expect(writes.at(-1)).toMatchObject({
      table: "phone_otps",
      op: "insert",
      values: { phone: PHONE, code_hash: demoHash(PHONE) },
    });
  });

  it("stores the code only after the SMS went out", async () => {
    productionEnv();
    const writes = fakeDb();
    vi.mocked(isSmsConfigured).mockReturnValue(true);
    vi.mocked(sendSms).mockResolvedValue({ ok: true, provider: "africastalking", attempts: [] });

    const res = await send("phone");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.delivery).toBe("sms");
    const sms = vi.mocked(sendSms).mock.calls[0][0];
    expect(sms.to).toBe(PHONE);
    expect(codeIn(sms.message)).toMatch(/^\d{6}$/);
    expect(writes.map((w) => `${w.table}.${w.op}`)).toEqual([
      "phone_otps.update",
      "phone_otps.insert",
    ]);
    expect(writes.at(-1)?.values.code_hash).not.toBe(demoHash(PHONE));
  });

  it.each(["phone", "email"] as const)(
    "stores the demo code for %s when there is no provider",
    async (channel) => {
      productionEnv();
      const writes = fakeDb();

      const res = await send(channel);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.sent).toBe(true);
      expect(body.data.delivery).toMatch(/demo/);
      expect(sendSms).not.toHaveBeenCalled();
      expect(sendResendEmail).not.toHaveBeenCalled();
      const dest = channel === "phone" ? PHONE : `email:${EMAIL}`;
      expect(writes.at(-1)?.values.code_hash).toBe(demoHash(dest));
    },
  );

  it("emails a real code when the email sender is configured", async () => {
    productionEnv();
    const writes = fakeDb();
    vi.mocked(isResendConfigured).mockReturnValue(true);
    vi.mocked(sendResendEmail).mockResolvedValue({ ok: true });

    const res = await send("email");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.delivery).toBe("email");
    const mail = vi.mocked(sendResendEmail).mock.calls[0][0];
    expect(mail.to).toBe(EMAIL);
    const code = codeIn(mail.text ?? "");
    expect(code).toMatch(/^\d{6}$/);
    expect(code).not.toBe(DEMO_OTP_CODE);
    expect(writes.at(-1)).toMatchObject({ table: "phone_otps", op: "insert" });
    expect(writes.at(-1)?.values.phone).toBe(`email:${EMAIL}`);
  });

  it("falls back to the demo code when email send fails", async () => {
    productionEnv();
    const writes = fakeDb();
    vi.mocked(isResendConfigured).mockReturnValue(true);
    vi.mocked(sendResendEmail).mockResolvedValue({ ok: false, error: "bounced" });

    const res = await send("email");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.delivery).toBe("email_demo");
    expect(writes.at(-1)?.values.code_hash).toBe(demoHash(`email:${EMAIL}`));
  });

  it("in development a delivered SMS stores the real code, not the demo hash", async () => {
    developmentEnv();
    const writes = fakeDb();
    vi.mocked(isSmsConfigured).mockReturnValue(true);
    vi.mocked(sendSms).mockResolvedValue({ ok: true, provider: "africastalking", attempts: [] });

    const res = await send("phone");

    expect((await res.json()).data.delivery).toBe("sms");
    expect(writes.at(-1)?.values.code_hash).not.toBe(demoHash(PHONE));
  });
});

describe("POST /api/auth/otp/send failed-delivery log", () => {
  /** Every console.error line the route wrote, joined. */
  function logged(): string {
    return vi.mocked(console.error).mock.calls.map((c) => c.join(" ")).join("\n");
  }

  it("logs the provider error and notes the demo fallback", async () => {
    productionEnv();
    fakeDb();
    vi.mocked(isSmsConfigured).mockReturnValue(true);
    vi.mocked(sendSms).mockResolvedValue({ ok: false, error: "africastalking: InsufficientBalance", attempts: [] });

    await send("phone");

    expect(logged()).toMatch(
      /\[otp\/send\] phone delivery failed \(demo code stored instead\): africastalking: InsufficientBalance/,
    );
  });

  it("logs no phone number, email address or code", async () => {
    productionEnv();
    fakeDb();
    vi.mocked(isSmsConfigured).mockReturnValue(true);
    vi.mocked(sendSms).mockImplementation(async ({ message }) => ({
      ok: false,
      error: `rejected ${PHONE} (${PHONE.slice(1)}) body: ${message}`,
      attempts: [],
    }));
    vi.mocked(isResendConfigured).mockReturnValue(true);
    vi.mocked(sendResendEmail).mockResolvedValue({ ok: false, error: `bounced for ${EMAIL}` });

    await send("phone");
    await send("email");
    const sentCode = codeIn(vi.mocked(sendSms).mock.calls[0][0].message);

    const text = logged();
    expect(text).toMatch(/phone delivery failed/);
    expect(text).toMatch(/email delivery failed/);
    expect(text).not.toContain(PHONE.slice(1));
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain(sentCode);
    expect(text).not.toMatch(/\d{6}/);
  });
});
