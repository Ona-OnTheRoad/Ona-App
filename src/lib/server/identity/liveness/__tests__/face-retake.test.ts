import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isFaceCheckOutage,
  isFacePass,
  userMessageForFaceFail,
  verifyFaceWithPrembly,
} from "../face-check";

const NIN = "12345678901";
const IMG = Buffer.alloc(3_000, 1).toString("base64");
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.stubEnv("PREMBLY_API_KEY", "test-key");
  vi.stubEnv("PREMBLY_FACE_MODE", "");
  vi.stubEnv("PREMBLY_FACE_PATH", "");
  vi.stubEnv("PREMBLY_FACE_MIN_CONFIDENCE", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

describe("Prembly face result: branch on the response code", () => {
  it("the production payload (face 02, 'Face mismatch', 0.00) is a service outage, not a mismatch", async () => {
    reply(200, {
      status: true,
      response_code: "00",
      verification: { reference: "PRB-ref-02" },
      face_data: { status: false, response_code: "02", message: "Face mismatch", confidence: 0 },
    });
    const r = await verifyFaceWithPrembly({ imageBase64: IMG, nin: NIN });
    expect(r).toMatchObject({
      ok: false,
      reason: "provider_unavailable",
      providerCode: "02",
      reference: "PRB-ref-02",
    });
    expect(isFaceCheckOutage(r)).toBe(true);
  });

  it.each(["02", "03", "04", "99"])("a top-level %s with no face_data is an outage", async (code) => {
    reply(200, { status: false, response_code: code, detail: "Source unavailable" });
    const r = await verifyFaceWithPrembly({ imageBase64: IMG, nin: NIN });
    expect(r).toMatchObject({ ok: false, reason: "provider_unavailable", providerCode: code });
    expect(isFaceCheckOutage(r)).toBe(true);
  });

  it("face 01 is a real mismatch; at a near-zero score it is a guided retake", async () => {
    reply(200, { status: true, face_data: { status: false, response_code: "01", message: "Face does not match", confidence: 42 } });
    const a = await verifyFaceWithPrembly({ imageBase64: IMG, nin: NIN });
    expect(a).toMatchObject({ reason: "match_failed", providerCode: "01" });
    expect(isFaceCheckOutage(a)).toBe(false);
    reply(200, { status: true, face_data: { status: false, response_code: "01", confidence: 0 } });
    expect(await verifyFaceWithPrembly({ imageBase64: IMG, nin: NIN })).toMatchObject({
      reason: "no_usable_face",
    });
  });

  it("face 00 passes and carries the code and reference", async () => {
    reply(200, {
      status: true,
      verification: { reference: "PRB-ok" },
      face_data: { status: true, response_code: "00", confidence: 96 },
    });
    expect(await verifyFaceWithPrembly({ imageBase64: IMG, nin: NIN })).toMatchObject({
      ok: true,
      providerCode: "00",
      reference: "PRB-ok",
    });
  });

  it("a top-level 01 with no face_data stays a NIN problem", async () => {
    reply(200, { status: false, response_code: "01", detail: "Record not found" });
    expect(await verifyFaceWithPrembly({ imageBase64: IMG, nin: NIN })).toMatchObject({
      reason: "nin_not_found",
    });
  });

  it("any face code other than 00 never passes", () => {
    expect(isFacePass({ status: true, face_data: { response_code: "02" } })).toBe(false);
    expect(isFacePass({ status: true, face_data: { response_code: "00", confidence: 95 } })).toBe(true);
  });

  it("copy: outage says try later and not counted; mismatch and retake coach the photo", () => {
    expect(userMessageForFaceFail("provider_unavailable")).toMatch(/temporarily unavailable.*not count/i);
    for (const r of ["match_failed", "no_usable_face"] as const) {
      expect(userMessageForFaceFail(r)).toMatch(/eye level/i);
      expect(userMessageForFaceFail(r)).toMatch(/lens/i);
    }
  });
});
