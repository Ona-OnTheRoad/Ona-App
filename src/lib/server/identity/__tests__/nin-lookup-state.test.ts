import { describe, expect, it } from "vitest";
import { FakeSupabase } from "@/test-utils/fake-supabase";
import {
  checkNinLookupForApproval,
  effectiveNinLookup,
  loadNinLookup,
  readNinLookup,
} from "../nin-lookup-state";

const USER = "user-1";
const meta = (status: string, checkedAt: string | null = "2026-11-29T10:00:00.000Z") => ({
  idLookup: { nin: { kind: "nin", status, checkedAt, provider: "prembly", mode: "live" } },
});

describe("readNinLookup", () => {
  it("reads a known status and its checkedAt", () => {
    expect(readNinLookup(meta("rejected"))).toEqual({
      status: "rejected",
      checkedAt: "2026-11-29T10:00:00.000Z",
    });
  });

  it("returns null for no record, an unknown status or junk meta", () => {
    expect(readNinLookup({})).toBeNull();
    expect(readNinLookup(null)).toBeNull();
    expect(readNinLookup(meta("maybe"))).toBeNull();
    expect(readNinLookup({ idLookup: { bvn: { status: "rejected" } } })).toBeNull();
  });
});

describe("effectiveNinLookup", () => {
  it("is empty when neither side has a lookup", () => {
    expect(effectiveNinLookup({}, null)).toEqual({ status: null, checkedAt: null, source: null });
  });

  it("uses the only side that has one", () => {
    expect(effectiveNinLookup({}, meta("rejected")).source).toBe("customer");
    expect(effectiveNinLookup(meta("verified"), {}).source).toBe("pro");
  });

  it("lets the newer lookup win across roles", () => {
    const olderRejected = meta("rejected", "2026-11-26T10:00:00.000Z");
    const newerVerified = meta("verified", "2026-11-29T10:00:00.000Z");
    expect(effectiveNinLookup(olderRejected, newerVerified)).toMatchObject({
      status: "verified",
      source: "customer",
    });
    expect(effectiveNinLookup(newerVerified, olderRejected)).toMatchObject({
      status: "verified",
      source: "pro",
    });
  });

  it("prefers the Pro side on a tie or missing dates", () => {
    expect(effectiveNinLookup(meta("verified", null), meta("rejected", null)).source).toBe("pro");
  });
});

describe("loadNinLookup", () => {
  it("reads both role tables", async () => {
    const sb = new FakeSupabase({
      repair_pro_profiles: [{ user_id: USER, gov_id_meta: meta("rejected", "2026-11-26T10:00:00.000Z") }],
      motorist_profiles: [{ user_id: USER, gov_id_meta: meta("verified", "2026-11-29T10:00:00.000Z") }],
    });
    expect(await loadNinLookup(sb as never, USER)).toMatchObject({ status: "verified", source: "customer" });
  });
});

describe("checkNinLookupForApproval", () => {
  const db = (status: string | null) =>
    new FakeSupabase({
      repair_pro_profiles: [{ user_id: USER, gov_id_meta: status ? meta(status) : {} }],
    }) as never;

  it("approves as before when the lookup is not rejected", async () => {
    for (const status of [null, "verified", "unavailable", "format_only"]) {
      const r = await checkNinLookupForApproval(db(status), USER, {});
      expect(r).toMatchObject({ ok: true, override: null });
    }
  });

  it("blocks a rejected lookup with 409 nin_lookup_rejected", async () => {
    const r = await checkNinLookupForApproval(db("rejected"), USER, {});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.response.status).toBe(409);
    expect((await r.response.json()).error.code).toBe("nin_lookup_rejected");
  });

  it("needs a non-blank reason to override", async () => {
    for (const reason of [undefined, "", "   "]) {
      const r = await checkNinLookupForApproval(db("rejected"), USER, { overrideLookup: true, reason });
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.response.status).toBe(400);
      expect((await r.response.json()).error.code).toBe("override_reason_required");
    }
  });

  it("allows an override with a reason, redacting any ID number in it", async () => {
    const r = await checkNinLookupForApproval(db("rejected"), USER, {
      overrideLookup: true,
      reason: "Prembly outage; checked NIN 12345678901 on the NIMC slip",
    });
    expect(r).toEqual({
      ok: true,
      override: { reason: "Prembly outage; checked NIN [redacted] on the NIMC slip" },
      lookupStatus: "rejected",
    });
  });
});
