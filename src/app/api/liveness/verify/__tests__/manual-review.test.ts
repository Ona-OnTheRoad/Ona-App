import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase, type Row } from "@/test-utils/fake-supabase";

const mocks = vi.hoisted(() => ({
  service: vi.fn(),
  getUser: vi.fn(),
  face: vi.fn(),
  rateLimit: vi.fn(),
  audit: vi.fn(),
  recompute: vi.fn(),
  refund: vi.fn(),
}));
vi.mock("@/lib/server/auth-utils", () => ({ requireUser: mocks.getUser }));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: mocks.service }));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true,
  getSupabaseUrl: () => "https://example.test",
  getSupabaseAnonKey: () => "anon",
}));
vi.mock("@/lib/server/identity/liveness/face-check", async (original) => ({
  ...(await original<typeof import("@/lib/server/identity/liveness/face-check")>()),
  verifyFaceWithPrembly: mocks.face,
}));
vi.mock("@/lib/server/modules/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/server/modules/rate-limit")>()),
  rateLimitAsync: mocks.rateLimit,
  rateLimitRefundAsync: mocks.refund,
}));
vi.mock("@/lib/server/modules/platform-audit", () => ({ writePlatformAudit: mocks.audit }));
vi.mock("@/lib/server/pro-visibility", () => ({ recomputeProVisibility: mocks.recompute }));

import { POST } from "../route";

const NIN = "12345678901";
const SELFIE = `data:image/jpeg;base64,${Buffer.alloc(3_000, 7).toString("base64")}`;

const fail = (reason: string, extra: Record<string, unknown> = {}) => ({
  ok: false, provider: "prembly", mode: "live", checkMode: "nin_face",
  message: "Face mismatch", code: "00", reason, confidence: 0,
  httpStatus: 200, providerMessage: "Face mismatch", ...extra,
});
const providerOk = {
  ok: true, provider: "prembly", mode: "live", checkMode: "nin_face",
  reference: "face-ref-1", confidence: 97,
};

function setup(meta: Row | null = null) {
  const sb = new FakeSupabase({
    repair_pro_profiles: [
      { user_id: "user-1", nin_encrypted: NIN, face_liveness_verified: false, liveness_meta: meta },
    ],
    motorist_profiles: [],
  });
  mocks.service.mockReturnValue(sb);
  return sb;
}
const post = (selfie: string = SELFIE) =>
  POST(new Request("https://ona.test/api/liveness/verify", {
    method: "POST",
    body: JSON.stringify({ access_token: "t", selfie, challenges: ["blink"] }),
  }));
const meta = (sb: FakeSupabase) => sb.rows.repair_pro_profiles[0].liveness_meta as Row;

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  delete process.env.PREMBLY_FACE_MODE;
  mocks.getUser.mockResolvedValue({ ok: true, userId: "user-1" });
  mocks.rateLimit.mockResolvedValue({ ok: true });
  mocks.audit.mockResolvedValue(undefined);
  mocks.recompute.mockResolvedValue({ tier: 3, changed: true });
  mocks.refund.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/liveness/verify: manual review after repeated face failures", () => {
  it("counts face failures and routes to Care on the third by default", async () => {
    const sb = setup();
    mocks.face.mockResolvedValue(fail("no_usable_face"));

    for (const n of [1, 2]) {
      const res = await post();
      expect(res.status).toBe(422);
      expect((await res.json()).error.code).toBe("liveness_failed");
      expect(meta(sb).faceFailures).toBe(n);
    }
    const third = await post();
    expect(third.status).toBe(422);
    const body = await third.json();
    expect(body.error.code).toBe("liveness_manual_review");
    expect(body.error.message).toMatch(/Care/);
    expect(meta(sb).manualReview).toMatchObject({ status: "pending", failures: 3 });
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "pro.liveness.manual_review" }),
    );
    expect(sb.rows.repair_pro_profiles[0].face_liveness_verified).toBe(false);
  });

  it("once pending, refuses before the attempt budget and before Prembly", async () => {
    setup({ faceFailures: 3, manualReview: { status: "pending", since: "x", failures: 3 } });
    const res = await post();
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("liveness_manual_review");
    expect(mocks.face).not.toHaveBeenCalled();
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it("does not count NIN, provider refusals or outages", async () => {
    const sb = setup();
    for (const reason of ["provider_reject", "nin_not_found", "provider_unavailable", "network"]) {
      mocks.face.mockResolvedValueOnce(fail(reason, { code: reason === "network" ? "NETWORK" : "01" }));
      await post();
    }
    expect(meta(sb)?.faceFailures ?? 0).toBe(0);
  });

  it("LIVENESS_MANUAL_REVIEW_AFTER changes the limit", async () => {
    vi.stubEnv("LIVENESS_MANUAL_REVIEW_AFTER", "1");
    setup();
    mocks.face.mockResolvedValue(fail("match_failed", { confidence: 40 }));
    expect((await (await post()).json()).error.code).toBe("liveness_manual_review");
  });

  it("keeps other liveness_meta fields, and a pass resets the count", async () => {
    const sb = setup({ source: "legacy_self_attested", faceFailures: 1 });
    mocks.face.mockResolvedValueOnce(fail("capture_quality"));
    await post();
    expect(meta(sb)).toMatchObject({ source: "legacy_self_attested", faceFailures: 2 });

    mocks.face.mockResolvedValueOnce(providerOk);
    expect((await post()).status).toBe(200);
    expect(meta(sb).faceFailures).toBeUndefined();
    expect(meta(sb).source).toBe("server_provider");
  });
});

describe("POST /api/liveness/verify: provider outage (Prembly 02) is never an attempt", () => {
  const outage = () =>
    fail("provider_unavailable", { code: "00", providerCode: "02", reference: "PRB-ref-02" });

  it("returns 503 try-later, refunds the attempt budget and does not count", async () => {
    const sb = setup();
    mocks.face.mockResolvedValue(outage());
    for (let i = 0; i < 4; i++) {
      const res = await post();
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.error.code).toBe("liveness_unavailable");
      expect(body.error.message).toMatch(/not count/i);
      expect(res.headers.get("Retry-After")).toBe("120");
    }
    expect(mocks.refund).toHaveBeenCalledTimes(8); // user + IP, each call
    expect(mocks.refund).toHaveBeenCalledWith("liveness:user:user-1");
    expect(meta(sb)?.faceFailures ?? 0).toBe(0);
    expect(meta(sb)?.manualReview).toBeUndefined();
    expect(sb.rows.repair_pro_profiles[0].face_liveness_verified).toBe(false);
  });

  it("a real mismatch keeps the budget spent", async () => {
    setup();
    mocks.face.mockResolvedValue(fail("match_failed", { confidence: 40, providerCode: "01" }));
    await post();
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it("logs the raw code and Prembly reference for every check, pass or fail", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setup();
    mocks.face.mockResolvedValueOnce(outage());
    await post();
    mocks.face.mockResolvedValueOnce({ ...providerOk, reference: "PRB-ok", providerCode: "00" });
    await post();
    const lines = [...warn.mock.calls, ...info.mock.calls].map((c) => String(c[0]));
    const failed = JSON.parse(lines.find((l) => l.includes("liveness.provider_failed"))!);
    expect(failed).toMatchObject({ providerCode: "02", reference: "PRB-ref-02", outcome: "provider_unavailable" });
    const passed = JSON.parse(lines.find((l) => l.includes("liveness.provider_passed"))!);
    expect(passed).toMatchObject({ providerCode: "00", reference: "PRB-ok", outcome: "passed" });
    for (const l of lines) expect(l).not.toContain(NIN);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "pro.liveness.failed",
      newValue: expect.objectContaining({ providerCode: "02", reference: "PRB-ref-02" }),
    }));
  });
});

describe("POST /api/liveness/verify: image size is logged with every check", () => {
  it("logs and audits the width, height and bytes Prembly received", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setup();
    // A JPEG header for 480×640, padded to 3,000 bytes.
    const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x80, 0x01, 0xe0, 0x03];
    const head = Buffer.from([0xff, 0xd8, ...sof]);
    const jpg = Buffer.concat([head, Buffer.alloc(3_000 - head.length, 0)]);
    const selfie = `data:image/jpeg;base64,${jpg.toString("base64")}`;

    mocks.face.mockResolvedValueOnce(fail("provider_unavailable", { providerCode: "02" }));
    await post(selfie);
    mocks.face.mockResolvedValueOnce({ ...providerOk, providerCode: "00" });
    await post(selfie);

    const lines = [...warn.mock.calls, ...info.mock.calls].map((c) => String(c[0]));
    for (const event of ["liveness.provider_failed", "liveness.provider_passed"]) {
      const line = JSON.parse(lines.find((l) => l.includes(event))!);
      expect(line).toMatchObject({ imageWidth: 480, imageHeight: 640, imageBytes: 3_000 });
    }
    for (const action of ["pro.liveness.failed", "pro.liveness.passed"]) {
      expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
        action,
        newValue: expect.objectContaining({ imageWidth: 480, imageHeight: 640, imageBytes: 3_000 }),
      }));
    }
  });
});
