import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase, type Row } from "@/test-utils/fake-supabase";

const h = vi.hoisted(() => ({
  db: null as unknown,
  requireUser: vi.fn(),
  signIn: vi.fn(),
  update: vi.fn(),
  deliver: vi.fn(),
  plan: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithPassword: h.signIn } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => h.db }));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true,
  getSupabaseUrl: () => "https://example.test",
  getSupabaseAnonKey: () => "anon",
}));
vi.mock("@/lib/server/auth-utils", () => ({ requireUser: h.requireUser }));
vi.mock("@/lib/server/modules/rate-limit", () => ({
  rateLimitAsync: async () => ({ ok: true }),
  rateLimitUnavailableResponse: () => null,
}));
vi.mock("@/lib/server/auth/otp-delivery", () => ({
  planOtpDelivery: (c: string) => h.plan(c),
  deliverOtp: (i: unknown) => h.deliver(i),
}));

import { POST } from "../route";

const HIDDEN = "p2348012345678@noemail.ona.app";
const NEW = "ada@ona.test";

const rows = (t: string) => ((h.db as FakeSupabase).rows[t] ?? []) as Row[];

function setup(opts: { profileEmail?: string | null; authEmail?: string; others?: Row[] } = {}) {
  const sb = new FakeSupabase({
    profiles: [
      { id: "u1", email: opts.profileEmail ?? null, phone: "+2348012345678", role: "motorist" },
      ...(opts.others ?? []),
    ],
    phone_otps: [],
  });
  (sb as unknown as { auth: unknown }).auth = {
    admin: { updateUserById: (id: string, patch: Record<string, unknown>) => h.update(id, patch) },
  };
  h.db = sb;
  h.requireUser.mockResolvedValue({
    ok: true,
    userId: "u1",
    email: opts.authEmail ?? HIDDEN,
    user: { id: "u1", email: opts.authEmail ?? HIDDEN },
  });
}

const call = (body: Record<string, unknown>) =>
  POST(new Request("https://ona.test/api/auth/email/add", { method: "POST", body: JSON.stringify(body) }));
const send = (extra: Record<string, unknown> = {}) =>
  call({ step: "send", email: NEW, password: "Strong#Pass1", ...extra });
const sentCode = () => String((h.deliver.mock.calls.at(-1)?.[0] as { code: string }).code);
/** Postgres fills created_at; the in-memory fake does not. */
const stamp = () => {
  for (const r of rows("phone_otps")) if (!r.created_at) r.created_at = new Date().toISOString();
};

beforeEach(() => {
  process.env.OTP_PROOF_SECRET = "add-email-secret";
  h.signIn.mockReset().mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  h.update.mockReset().mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  h.deliver.mockReset().mockResolvedValue({ ok: true });
  h.plan.mockReset().mockReturnValue({ kind: "real" });
});

describe("POST /api/auth/email/add", () => {
  it("emails a real code, then confirms it and swaps the hidden address for the real one", async () => {
    setup();
    const res = await send();
    expect(res.status).toBe(200);
    expect(h.signIn).toHaveBeenCalledWith({ email: HIDDEN, password: "Strong#Pass1" });
    expect(h.deliver).toHaveBeenCalledWith(expect.objectContaining({ channel: "email", to: NEW }));
    expect(sentCode()).toMatch(/^\d{6}$/);
    expect(sentCode()).not.toBe("336699");
    stamp();

    const ok = await call({ step: "confirm", email: NEW, code: sentCode() });
    expect(ok.status).toBe(200);
    expect(h.update).toHaveBeenCalledWith("u1", { email: NEW, email_confirm: true });
    expect(rows("profiles")[0]).toMatchObject({ email: NEW, email_verified: true });
  });

  it("does not send without the right password", async () => {
    setup();
    h.signIn.mockResolvedValue({ data: { user: null }, error: { message: "Invalid login credentials" } });
    const res = await send();
    expect(res.status).toBe(401);
    expect(h.deliver).not.toHaveBeenCalled();
    expect(rows("phone_otps")).toHaveLength(0);
  });

  it("rejects a wrong code and leaves the account untouched", async () => {
    setup();
    await send();
    stamp();
    const res = await call({ step: "confirm", email: NEW, code: "000000" });
    expect(res.status).toBe(401);
    expect(h.update).not.toHaveBeenCalled();
    expect(rows("profiles")[0].email).toBeNull();
  });

  it("a code for one address cannot confirm another", async () => {
    setup();
    await send();
    stamp();
    const res = await call({ step: "confirm", email: "other@ona.test", code: sentCode() });
    expect(res.status).not.toBe(200);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("is only for phone-only accounts", async () => {
    setup({ profileEmail: "me@ona.test", authEmail: "me@ona.test" });
    const res = await send();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("email_exists_on_account");
    expect(h.deliver).not.toHaveBeenCalled();
  });

  it("refuses an email another account already uses", async () => {
    setup({ others: [{ id: "u2", email: NEW, phone: "+2348099999999", role: "motorist" }] });
    const res = await send();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("in_use");
    expect(h.deliver).not.toHaveBeenCalled();
  });

  it("is unavailable, and sends nothing, when no email provider is configured", async () => {
    setup();
    h.plan.mockReturnValue({ kind: "unavailable" });
    const res = await send();
    expect(res.status).toBe(503);
    expect(h.deliver).not.toHaveBeenCalled();
  });

  it("a failed delivery is a 502 and stores no code", async () => {
    setup();
    h.deliver.mockResolvedValue({ ok: false, error: "resend 500" });
    const res = await send();
    expect(res.status).toBe(502);
    expect(rows("phone_otps")).toHaveLength(0);
  });

  it("enforces the resend cooldown", async () => {
    setup();
    expect((await send()).status).toBe(200);
    stamp();
    const again = await send();
    expect(again.status).toBe(429);
    expect(h.deliver).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed address", async () => {
    setup();
    expect((await send({ email: "nope" })).status).toBe(400);
  });
});
