/**
 * Login by phone code for a customer who signed up without an email: the
 * profile has no email, so the session is opened on the account's hidden
 * internal address, and that address never reaches the browser.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase, type Row } from "@/test-utils/fake-supabase";

const h = vi.hoisted(() => ({
  db: null as unknown,
  generateLink: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => h.db }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseAdminConfigured: () => true }));

import { POST as verify } from "../verify/route";

const PHONE = "+2348012345678";
const HIDDEN = "p2348012345678@noemail.ona.app";
const CODE = "482913";

function hashCode(dest: string, code: string) {
  return createHash("sha256")
    .update(`${dest}:${code}:${process.env.SUPABASE_SERVICE_ROLE_KEY || "om"}`)
    .digest("hex");
}

function setup(profileEmail: string | null, authEmail: string | null) {
  const sb = new FakeSupabase({
    profiles: [
      { id: "u1", full_name: "Ada", phone: PHONE, email: profileEmail, role: "motorist", is_active: true },
    ],
    motorist_profiles: [{ user_id: "u1" }],
    phone_otps: [
      {
        id: "o1",
        phone: PHONE,
        code_hash: hashCode(PHONE, CODE),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        created_at: new Date().toISOString(),
        attempts: 0,
        consumed_at: null,
      },
    ],
  });
  (sb as unknown as { auth: unknown }).auth = {
    admin: {
      getUserById: async (id: string) => ({
        data: { user: authEmail ? { id, email: authEmail } : null },
        error: null,
      }),
      generateLink: (i: Record<string, unknown>) => h.generateLink(i),
    },
    verifyOtp: (i: Record<string, unknown>) => h.verifyOtp(i),
  };
  h.db = sb;
  return sb;
}

const call = (code = CODE) =>
  verify(
    new Request("https://ona.test/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ channel: "phone", target: PHONE, code }),
    }),
  );

beforeEach(() => {
  h.generateLink.mockReset().mockResolvedValue({
    data: { properties: { email_otp: "123456", hashed_token: "ht" } },
    error: null,
  });
  h.verifyOtp.mockReset().mockResolvedValue({
    data: { session: { access_token: "at", refresh_token: "rt", expires_at: 1 } },
  });
});

describe("POST /api/auth/otp/verify for a phone-only customer", () => {
  it("logs in through the hidden address and never returns it", async () => {
    setup(null, HIDDEN);
    const res = await call();
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(h.generateLink).toHaveBeenCalledWith({ type: "magiclink", email: HIDDEN });
    expect(h.verifyOtp).toHaveBeenCalledWith(expect.objectContaining({ email: HIDDEN, type: "email" }));
    expect(text).not.toContain("noemail.ona.app");
    expect(JSON.parse(text).data.profile.email).toBeNull();
  });

  it("still uses the profile email for an account that has one", async () => {
    setup("ada@ona.test", "ada@ona.test");
    expect((await call()).status).toBe(200);
    expect(h.generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "ada@ona.test" });
  });

  it("fails cleanly when the auth account has no address at all", async () => {
    setup(null, null);
    const res = await call();
    expect(res.status).toBe(500);
    expect(h.generateLink).not.toHaveBeenCalled();
  });

  it("a wrong code never reaches the session step", async () => {
    setup(null, HIDDEN);
    const res = await call("000000");
    expect(res.status).toBe(401);
    expect(h.generateLink).not.toHaveBeenCalled();
  });
});
