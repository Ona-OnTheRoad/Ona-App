import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeQuery, FakeSupabase, type AuthResult, type Row } from "@/test-utils/fake-supabase";

const mocks = vi.hoisted(() => ({
  service: vi.fn(), getUser: vi.fn(), anonSignIn: vi.fn(), serviceSignIn: vi.fn(),
  createUser: vi.fn(), identitySync: vi.fn(), mergeDetect: vi.fn(), sendMail: vi.fn(),
  verifyNin: vi.fn(), verifyBvn: vi.fn(), updateUser: vi.fn(),
}));
vi.mock("@/lib/server/prembly", async (original) => ({
  ...(await original<typeof import("@/lib/server/prembly")>()),
  verifyNinWithPrembly: mocks.verifyNin, verifyBvnWithPrembly: mocks.verifyBvn,
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser, signInWithPassword: mocks.anonSignIn } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: mocks.service }));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true, getSupabaseUrl: () => "https://example.test", getSupabaseAnonKey: () => "anon",
}));
vi.mock("@/lib/server/modules/rate-limit", () => ({
  rateLimitAsync: async () => ({ ok: true }), rateLimitUnavailableResponse: () => null,
}));
vi.mock("@/lib/server/resend", () => ({ sendSignupConfirmationEmail: mocks.sendMail }));
vi.mock("@/lib/server/identity/identity-sync", () => ({
  runIdentitySync: mocks.identitySync, detectMergeCandidatesForUser: mocks.mergeDetect,
}));
import { POST } from "@/app/api/auth/signup/route";
import { issuePhoneProof, PHONE_PROOF_TTL_MS } from "@/lib/server/otp/phone-proof";

/**
 * Mirrors supabase-js: once signInWithPassword succeeds on a client, later
 * PostgREST calls carry the user's JWT, so writes run as `authenticated`.
 * Migration 077 revoked those writes; signup_events is admin-only under RLS.
 */
const LOCKED = new Set(["profiles", "motorist_profiles", "repair_pro_profiles", "signup_events"]);

class GuardedQuery extends FakeQuery {
  then(resolve: (v: unknown) => void, reject: (e: unknown) => void) {
    const write = Boolean(this.insertRow || this.updateRow || this.isDelete);
    if (write && (this.db as ServiceFake).sessionUser && LOCKED.has(this.table)) {
      resolve({ data: null, error: { message: `permission denied for table ${this.table}`, code: "42501" } });
      return;
    }
    super.then(resolve, reject);
  }
}

class ServiceFake extends FakeSupabase {
  sessionUser: string | null = null;
  constructor(tables: Record<string, Row[]>, users: Row[]) {
    super(tables);
    const auth = {
      admin: {
        createUser: (input: Record<string, unknown>) => mocks.createUser(input),
        updateUserById: (id: string, patch: Record<string, unknown>) => mocks.updateUser(id, patch),
        getUserById: async (id: string) => ({ data: { user: users.find((u) => u.id === id) ?? null }, error: null }),
      },
      signInWithPassword: async (input: Record<string, unknown>) => {
        const res = (await mocks.serviceSignIn(input)) as AuthResult;
        if (res.data?.session) this.sessionUser = String(res.data.user?.id);
        return res;
      },
    };
    (this as unknown as { auth: unknown }).auth = auth;
  }
  from(table: string) {
    return new GuardedQuery(this, table);
  }
}

const EMAIL = "ada@ona.test";
const PASSWORD = "Strong#Pass1";
const PHONE = "+2348012345678";
const user = { id: "user-1", email: EMAIL };

function signedIn(id = "user-1"): AuthResult {
  return { data: { user: { id }, session: { access_token: `access-${id}`, refresh_token: "refresh", expires_at: 1 } }, error: null };
}
function existingMotorist() {
  return {
    profiles: [{ id: "user-1", email: EMAIL, phone: PHONE, role: "motorist", full_name: "Ada User", avatar_url: null, is_active: true }],
    motorist_profiles: [{ user_id: "user-1", vehicle_make: "Toyota" }],
  };
}
function proBody(extra: Record<string, unknown> = {}) {
  return {
    email: EMAIL, password: PASSWORD, fullName: "Ada User", phone: PHONE, accountType: "professional",
    gender: "female", dateOfBirth: "1990-05-05", city: "Lagos", area: "Yaba", businessName: "Ada Autos",
    primaryService: "mechanic", services: ["mechanic"], bio: "Engine work", yearsExperience: "5",
    guarantor: { fullName: "Bola Guarantor", phone: "+2348098765432", relationship: "Brother" },
    phoneProof: issuePhoneProof(String(extra.phone ?? PHONE)).proof, ...extra,
  };
}
function motoristBody(extra: Record<string, unknown> = {}) {
  return {
    email: EMAIL, password: PASSWORD, fullName: "Ada User", phone: PHONE, accountType: "motorist",
    gender: "female", dateOfBirth: "1990-05-05", city: "Lagos", area: "Yaba",
    vehicleMake: "Toyota", vehicleModel: "Corolla",
    phoneProof: issuePhoneProof(String(extra.phone ?? PHONE)).proof, ...extra,
  };
}
function post(body: Record<string, unknown>) {
  return POST(new Request("https://ona.test/api/auth/signup", { method: "POST", body: JSON.stringify(body) }));
}
function setup(tables: Record<string, Row[]>, users: Row[] = [user]) {
  const sb = new ServiceFake(tables, users);
  mocks.service.mockReturnValue(sb);
  return sb;
}
const successEvents = (sb: ServiceFake) => (sb.rows.signup_events ?? []).filter((e) => e.success === true);
const accountWrites = (sb: ServiceFake) =>
  sb.upserts.filter((u) => u.table !== "signup_events");

beforeEach(() => {
  vi.resetAllMocks();
  // Phone verification is compulsory, so every signup body carries a signed proof.
  process.env.OTP_PROOF_SECRET ||= "signup-route-test-secret";
  mocks.getUser.mockResolvedValue({ data: { user }, error: null });
  mocks.anonSignIn.mockResolvedValue(signedIn());
  mocks.serviceSignIn.mockResolvedValue(signedIn());
  mocks.createUser.mockResolvedValue({ data: { user }, error: null });
  mocks.identitySync.mockResolvedValue(undefined);
  mocks.mergeDetect.mockResolvedValue(undefined);
  mocks.sendMail.mockResolvedValue({ ok: true });
});

describe("POST /api/auth/signup service-client session isolation", () => {
  it("lets a signed-in motorist attach the Service Pro role and keeps the motorist side", async () => {
    const sb = setup(existingMotorist());
    const res = await post(proBody({ access_token: "valid-access-token", phoneProof: undefined }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toMatchObject({ userId: "user-1", createdNew: false, role: "repair_pro", session: { access_token: "access-user-1" } });
    expect(sb.rows.profiles).toHaveLength(1);
    expect(sb.rows.profiles[0]).toMatchObject({ id: "user-1", role: "repair_pro", is_active: true });
    expect(sb.rows.repair_pro_profiles).toEqual([expect.objectContaining({ user_id: "user-1", is_online: false, visibility_tier: 1 })]);
    expect(sb.rows.motorist_profiles).toEqual([{ user_id: "user-1", vehicle_make: "Toyota" }]);
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.serviceSignIn).not.toHaveBeenCalled();
    expect(mocks.anonSignIn).toHaveBeenCalledWith({ email: EMAIL, password: PASSWORD });
    expect(successEvents(sb)).toHaveLength(1);
  });

  it("rejects unsigned signup when the email already exists and does not mutate the account", async () => {
    const sb = setup(existingMotorist());
    mocks.createUser.mockResolvedValue({
      data: { user: null },
      error: { message: "User already registered", status: 422 },
    });
    const res = await post(
      proBody({ fullName: "Hijack Name", phone: "+2348099999999" }),
    );
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("email_exists");
    expect(sb.rows.profiles[0]).toMatchObject({
      id: "user-1",
      role: "motorist",
      full_name: "Ada User",
      phone: PHONE,
    });
    expect(sb.rows.repair_pro_profiles).toBeUndefined();
    expect(accountWrites(sb)).toEqual([]);
    expect(mocks.anonSignIn).not.toHaveBeenCalled();
    expect(successEvents(sb)).toHaveLength(0);
  });

  it("keeps brand-new signup unchanged and returns a browser session", async () => {
    const sb = setup({});
    const res = await post(proBody());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toMatchObject({ userId: "user-1", createdNew: true, role: "repair_pro", accountType: "professional", session: { access_token: "access-user-1", refresh_token: "refresh" } });
    expect(sb.rows.profiles).toEqual([expect.objectContaining({ id: "user-1", role: "repair_pro" })]);
    expect(sb.rows.repair_pro_profiles).toHaveLength(1);
    expect(mocks.serviceSignIn).not.toHaveBeenCalled();
    expect(successEvents(sb)).toHaveLength(1);
  });

  it("rejects an attach with the wrong password and writes nothing", async () => {
    const sb = setup(existingMotorist());
    mocks.anonSignIn.mockResolvedValue({ data: { user: null, session: null }, error: { message: "Invalid login credentials" } });
    mocks.serviceSignIn.mockResolvedValue({ data: { user: null, session: null }, error: { message: "Invalid login credentials" } });
    const res = await post(proBody({ access_token: "valid-access-token" }));
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body.error.code).toBe("password_required");
    expect(sb.upserts).toEqual([]);
    expect(sb.rows.profiles[0]).toMatchObject({ role: "motorist" });
    expect(sb.rows.repair_pro_profiles).toBeUndefined();
  });

  it("rejects signed-in attach when the account already has that role", async () => {
    const sb = setup(existingMotorist());
    const res = await post(motoristBody({ access_token: "valid-access-token" }));
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("role_exists");
    expect(accountWrites(sb)).toEqual([]);
    expect(sb.rows.profiles[0]).toMatchObject({ role: "motorist", full_name: "Ada User" });
    expect(sb.rows.repair_pro_profiles).toBeUndefined();
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("rejects unsigned signup when the phone belongs to another account", async () => {
    const sb = setup(existingMotorist());
    const res = await post(
      proBody({ email: "newcomer@ona.test", phone: PHONE }),
    );
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("phone_exists");
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(accountWrites(sb)).toEqual([]);
    expect(sb.rows.profiles).toHaveLength(1);
  });

  it("rejects a duplicate phone stored in local 0-prefix form via variant lookup", async () => {
    const sb = setup({
      profiles: [
        {
          id: "user-1",
          email: EMAIL,
          phone: "08012345678",
          role: "motorist",
          full_name: "Ada User",
          avatar_url: null,
          is_active: true,
        },
      ],
      motorist_profiles: [{ user_id: "user-1", vehicle_make: "Toyota" }],
    });
    const res = await post(
      proBody({ email: "newcomer@ona.test", phone: PHONE }),
    );
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("phone_exists");
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(accountWrites(sb)).toEqual([]);
  });

  it("rebinds a mismatched submit email to the session email on dual-role attach", async () => {
    const sb = setup(existingMotorist());
    const res = await post(
      proBody({
        access_token: "valid-access-token",
        email: "other@ona.test",
        keepOtherRole: true,
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.profile.email).toBe(EMAIL);
    expect(sb.rows.profiles[0]).toMatchObject({
      id: "user-1",
      email: EMAIL,
      role: "repair_pro",
    });
    expect(mocks.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: EMAIL }),
    );
    expect(mocks.anonSignIn).toHaveBeenCalledWith({
      email: EMAIL,
      password: PASSWORD,
    });
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("rejects dual-role attach when keepOtherRole is false and emails differ", async () => {
    const sb = setup(existingMotorist());
    const res = await post(
      proBody({
        access_token: "valid-access-token",
        email: "other@ona.test",
        keepOtherRole: false,
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.error.code).toBe("identity_mismatch");
    expect(accountWrites(sb)).toEqual([]);
    expect(sb.rows.repair_pro_profiles).toBeUndefined();
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/signup server-side NIN/BVN check", () => {
  const NIN = "12345678901";
  const BVN = "22345678901";
  const live = (fullName: string) => ({
    ok: true, provider: "prembly", mode: "live", reference: "ref-1",
    fullName, firstName: fullName.split(" ")[0], lastName: fullName.split(" ").at(-1),
  });
  const rejected = { ok: false, provider: "prembly", mode: "live", message: "no record", code: "01" };

  it("stores the lookup as evidence and does not mark a new motorist verified", async () => {
    const sb = setup({});
    mocks.verifyNin.mockResolvedValue(live("Ada User"));
    mocks.verifyBvn.mockResolvedValue(live("Chidi Bello"));
    const res = await post(motoristBody({ nin: NIN, bvn: BVN }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(mocks.verifyNin).toHaveBeenCalledWith(NIN);
    expect(mocks.verifyBvn).toHaveBeenCalledWith(BVN);
    expect(body.data.extras).toMatchObject({ ninVerified: false, bvnVerified: false });
    const row = sb.rows.motorist_profiles[0];
    expect(row).toMatchObject({ nin_verified: false, bvn_verified: false, identity_verified_at: null });
    const lookup = (row.gov_id_meta as { idLookup: Record<string, Record<string, unknown>> }).idLookup;
    expect(lookup.nin).toMatchObject({ status: "verified", reference: "ref-1", matchedName: "Ada User", nameMatch: { profile: "match" } });
    expect(lookup.bvn).toMatchObject({ status: "verified", nameMatch: { profile: "mismatch" } });
    expect(JSON.stringify(lookup)).not.toContain(NIN);
    expect(JSON.stringify(lookup)).not.toContain(BVN);
  });

  it("does not mark a new Service Pro verified from the digits", async () => {
    const sb = setup({});
    mocks.verifyNin.mockResolvedValue(live("Ada User"));
    const res = await post(proBody({ nin: NIN }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.extras).toMatchObject({ ninVerified: false, bvnVerified: false });
    expect(sb.rows.repair_pro_profiles[0]).toMatchObject({ nin_verified: false, bvn_verified: false, verified: false });
    expect(sb.rows.repair_pro_profiles[0].gov_id_meta).toMatchObject({ idLookup: { nin: { status: "verified" } } });
  });

  it("rejects the signup before any account exists when the provider refuses the number", async () => {
    const sb = setup({});
    mocks.verifyNin.mockResolvedValue(rejected);
    const res = await post(motoristBody({ nin: NIN }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error.code).toBe("id_verification_failed");
    expect(body.error.message).not.toContain(NIN);
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(accountWrites(sb)).toEqual([]);
    expect(successEvents(sb)).toHaveLength(0);
  });

  it("returns 503 and creates nothing when the provider cannot be asked", async () => {
    const sb = setup({});
    mocks.verifyBvn.mockResolvedValue({ ...rejected, code: "NOT_CONFIGURED" });
    const res = await post(motoristBody({ bvn: BVN }));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("id_verification_unavailable");
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(accountWrites(sb)).toEqual([]);
    expect(mocks.verifyNin).not.toHaveBeenCalled();
  });

  it("refuses to re-attach an existing motorist role, leaving a Care approval untouched", async () => {
    const approvedAt = "2026-10-01T00:00:00.000Z";
    const approved = {
      user_id: "user-1", identity_review_status: "approved", identity_verified_at: approvedAt,
      nin_verified: true, bvn_verified: true,
    };
    const sb = setup({
      profiles: [{ id: "user-1", email: EMAIL, phone: PHONE, role: "repair_pro", full_name: "Ada User", avatar_url: null, is_active: true }],
      repair_pro_profiles: [{ user_id: "user-1", primary_service: "mechanic" }],
      motorist_profiles: [{ ...approved }],
    });

    const res = await post(motoristBody({ access_token: "valid-access-token" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("role_exists");
    expect(sb.rows.motorist_profiles).toEqual([approved]);
  });
});

describe("POST /api/auth/signup phone proof (verified at the signup step)", () => {
  const OLD_SECRET = process.env.OTP_PROOF_SECRET;
  beforeEach(() => {
    process.env.OTP_PROOF_SECRET = "signup-test-secret";
  });
  afterEach(() => {
    if (OLD_SECRET === undefined) delete process.env.OTP_PROOF_SECRET;
    else process.env.OTP_PROOF_SECRET = OLD_SECRET;
  });

  it("marks the phone verified on every role table when the proof matches the number", async () => {
    const sb = setup({});
    const { proof } = issuePhoneProof(PHONE);
    const res = await post(proBody({ phoneProof: proof }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.extras.phoneVerified).toBe(true);
    expect(sb.rows.profiles[0]).toMatchObject({ id: "user-1", phone_verified: true });
    expect(sb.rows.profiles[0].phone_verified_at).toBeTruthy();
    expect(sb.rows.repair_pro_profiles[0]).toMatchObject({ phone_verified: true });
  });

  it("verifies a customer signup the same way", async () => {
    const sb = setup({});
    const { proof } = issuePhoneProof(PHONE);
    const res = await post(motoristBody({ phoneProof: proof }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.extras.phoneVerified).toBe(true);
    expect(sb.rows.profiles[0]).toMatchObject({ phone_verified: true });
    expect(sb.rows.motorist_profiles[0]).toMatchObject({ phone_verified: true });
  });

  it("refuses to create the account when no proof is sent (phone code is compulsory)", async () => {
    const sb = setup({});
    const res = await post(motoristBody({ phoneProof: undefined }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("phone_not_verified");
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(accountWrites(sb)).toEqual([]);
  });

  it("refuses a Service Pro signup with no proof too", async () => {
    setup({});
    const res = await post(proBody({ phoneProof: undefined }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("phone_not_verified");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it.each([
    ["a proof issued for a different number", () => issuePhoneProof("+2348099999999").proof],
    ["an expired proof", () => issuePhoneProof(PHONE, Date.now() - PHONE_PROOF_TTL_MS - 1000).proof],
    ["a tampered proof", () => issuePhoneProof(PHONE).proof.slice(0, -3) + "AAA"],
    ["garbage", () => "not-a-proof"],
  ])("refuses to create the account for %s", async (_name, make) => {
    const sb = setup({});
    const res = await post(motoristBody({ phoneProof: make() }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("phone_not_verified");
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(accountWrites(sb)).toEqual([]);
  });

  it("uses the number the account is created with, not one the client claims", async () => {
    const sb = setup({});
    // Proof is for PHONE but the submitted number is formatted differently: same canonical number.
    const { proof } = issuePhoneProof(PHONE);
    const res = await post(motoristBody({ phone: "0801 234 5678", phoneProof: proof }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.extras.phoneVerified).toBe(true);
    expect(sb.rows.profiles[0].phone).toBe(PHONE);
  });
});

describe("POST /api/auth/signup without an email (phone-only customer)", () => {
  const PLACEHOLDER = "p2348012345678@noemail.ona.app";

  it("creates the account on a hidden address and never stores or mails it", async () => {
    const sb = setup({});
    mocks.createUser.mockResolvedValue({ data: { user: { id: "user-1", email: PLACEHOLDER } }, error: null });
    const res = await post(motoristBody({ email: undefined }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ email: PLACEHOLDER, email_confirm: true }));
    expect(sb.rows.profiles[0].email).toBeNull();
    expect(body.data.profile.email).toBeNull();
    expect(body.data.emailSent).toBeNull();
    expect(mocks.sendMail).not.toHaveBeenCalled();
    // The browser session is opened with the hidden address, the user never types it.
    expect(JSON.stringify(sb.rows.signup_events)).not.toContain("noemail.ona.app");
  });

  it("treats a blank email the same as a missing one", async () => {
    setup({});
    const res = await post(motoristBody({ email: "" }));
    expect(res.status).toBe(200);
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ email: PLACEHOLDER }));
  });

  it("still stores and mails a real email when the customer gives one", async () => {
    const sb = setup({});
    const res = await post(motoristBody());
    expect(res.status).toBe(200);
    expect(sb.rows.profiles[0].email).toBe(EMAIL);
    expect(mocks.sendMail).toHaveBeenCalled();
  });

  it("rejects a malformed email instead of silently dropping it", async () => {
    setup({});
    const res = await post(motoristBody({ email: "not-an-email" }));
    expect(res.status).toBe(400);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("keeps email compulsory for a Service Pro", async () => {
    setup({});
    for (const email of [undefined, ""]) {
      const res = await post(proBody({ email }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toMatch(/email is required for service pro/i);
    }
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/signup: phone-only customer adding a Service Pro role", () => {
  const PLACEHOLDER = "p2348012345678@noemail.ona.app";
  const PRO_EMAIL = "ada.pro@ona.test";
  const phoneOnly = () => ({
    profiles: [{ id: "user-1", email: null, phone: PHONE, role: "motorist", full_name: "Ada User", avatar_url: null, is_active: true }],
    motorist_profiles: [{ user_id: "user-1", vehicle_make: "Toyota" }],
  });
  const asPlaceholderUser = () => {
    const u = { id: "user-1", email: PLACEHOLDER };
    mocks.getUser.mockResolvedValue({ data: { user: u }, error: null });
    mocks.anonSignIn.mockResolvedValue({
      data: { user: { id: "user-1", email: PLACEHOLDER }, session: { access_token: "access-user-1", refresh_token: "r", expires_at: 1 } },
      error: null,
    });
    mocks.updateUser.mockResolvedValue({ data: { user: { id: "user-1", email: PRO_EMAIL } }, error: null });
    return [u];
  };

  it("replaces the hidden address with the real email once the password is verified", async () => {
    const users = asPlaceholderUser();
    const sb = setup(phoneOnly(), users);
    const res = await post(proBody({ access_token: "valid-access-token", email: PRO_EMAIL, phoneProof: undefined }));

    expect(res.status).toBe(200);
    expect(mocks.anonSignIn).toHaveBeenCalledWith({ email: PLACEHOLDER, password: PASSWORD });
    expect(mocks.updateUser).toHaveBeenCalledWith("user-1", { email: PRO_EMAIL, email_confirm: true });
    expect(sb.rows.profiles[0].email).toBe(PRO_EMAIL);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("does not touch the account when the password is wrong", async () => {
    const users = asPlaceholderUser();
    mocks.anonSignIn.mockResolvedValue({ data: { user: null, session: null }, error: { message: "Invalid login credentials" } });
    setup(phoneOnly(), users);
    const res = await post(proBody({ access_token: "valid-access-token", email: PRO_EMAIL, phoneProof: undefined }));

    expect(res.status).toBe(401);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("refuses an email that another account already uses", async () => {
    const users = asPlaceholderUser();
    setup({ ...phoneOnly(), profiles: [...phoneOnly().profiles, { id: "other", email: PRO_EMAIL, phone: "+2348099999999", role: "motorist" }] }, users);
    const res = await post(proBody({ access_token: "valid-access-token", email: PRO_EMAIL, phoneProof: undefined }));

    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("email_exists");
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("requires the real email: a Service Pro with none is rejected before anything changes", async () => {
    const users = asPlaceholderUser();
    setup(phoneOnly(), users);
    const res = await post(proBody({ access_token: "valid-access-token", email: undefined, phoneProof: undefined }));

    expect(res.status).toBe(400);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/signup duplicate phone check covers every account", () => {
  const others = (n: number): Record<string, unknown>[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `other-${i}`, email: `o${i}@ona.test`, phone: `+23470${String(10000000 + i).slice(-8)}`, role: "motorist",
    }));

  it("rejects a number owned by an account that is far beyond the first 500 profiles", async () => {
    const owner = { id: "late-owner", email: "late@ona.test", phone: PHONE, role: "motorist" };
    const sb = setup({ profiles: [...others(900), owner, ...others(200)] });
    const res = await post(motoristBody());
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("phone_exists");
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(accountWrites(sb)).toEqual([]);
  });

  it.each(["08012345678", "2348012345678", "0801 234 5678", "+234 801-234-5678"])(
    "rejects a number stored by another account as %s",
    async (stored) => {
      setup({ profiles: [...others(700), { id: "late-owner", email: "late@ona.test", phone: stored, role: "motorist" }] });
      const res = await post(motoristBody());
      expect(res.status).toBe(409);
      expect(mocks.createUser).not.toHaveBeenCalled();
    },
  );

  it("still creates the account when nobody has the number, however many profiles exist", async () => {
    setup({ profiles: others(1500) });
    const res = await post(motoristBody());
    expect(res.status).toBe(200);
    expect(mocks.createUser).toHaveBeenCalled();
  });

  it("fails closed (no account) when the phone lookup itself errors", async () => {
    const sb = setup({});
    const originalFrom = sb.from.bind(sb);
    sb.from = (table: string) => {
      const q = originalFrom(table) as unknown as {
        or: (raw: string) => unknown;
        then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => void;
        failLookup?: boolean;
      };
      const or = q.or.bind(q);
      const then = q.then.bind(q);
      q.or = (raw: string) => {
        if (raw.includes("phone.ilike")) q.failLookup = true;
        return or(raw);
      };
      q.then = (resolve, reject) =>
        q.failLookup ? resolve({ data: null, error: { message: "db down" } }) : then(resolve, reject);
      return q as never;
    };
    const res = await post(motoristBody());
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("phone_check_failed");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("still lets a signed-in user attach a second role using their own phone", async () => {
    // Regression guard: the owner of the number is the caller, so it is not a duplicate.
    setup({ ...existingMotorist(), profiles: [...others(800), ...existingMotorist().profiles] });
    const res = await post(proBody({ access_token: "valid-access-token" }));
    expect(res.status).toBe(200);
  });
});
