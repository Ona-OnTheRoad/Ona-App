import { describe, expect, it } from "vitest";
import { dataUrlBytes, pickEncoding, selfieSize } from "../submit-selfie";

/** A JPEG data URL whose body decodes to exactly `bytes` bytes. */
const jpeg = (bytes: number) =>
  `data:image/jpeg;base64,${Buffer.alloc(bytes, 9).toString("base64")}`;

describe("selfie upload size", () => {
  it("scales the longest side to 640px, keeps aspect and the full frame", () => {
    expect(selfieSize(720, 1280)).toEqual({ width: 360, height: 640 });
    expect(selfieSize(1280, 720)).toEqual({ width: 640, height: 360 });
    expect(selfieSize(1080, 1920)).toEqual({ width: 360, height: 640 });
    expect(selfieSize(480, 640)).toEqual({ width: 480, height: 640 });
  });

  it("never upscales a small frame", () => {
    expect(selfieSize(320, 240)).toEqual({ width: 320, height: 240 });
  });

  it("measures decoded bytes of a data URL", () => {
    expect(dataUrlBytes(jpeg(82_000))).toBe(82_000);
    expect(dataUrlBytes(jpeg(1))).toBe(1);
    expect(dataUrlBytes(jpeg(2))).toBe(2);
  });

  it("uses 0.8 when it fits under 100 KB", () => {
    const calls: number[] = [];
    const r = pickEncoding((q) => {
      calls.push(q);
      return jpeg(82_000);
    });
    expect(r).toMatchObject({ quality: 0.8, bytes: 82_000, overTarget: false });
    expect(calls).toEqual([0.8]);
  });

  it("steps quality down until it fits", () => {
    const sizes: Record<number, number> = { 0.8: 160_000, 0.7: 120_000, 0.6: 95_000, 0.5: 70_000 };
    expect(pickEncoding((q) => jpeg(sizes[q]!))).toMatchObject({ quality: 0.6, overTarget: false });
  });

  it("sends the smallest when nothing fits, flagged overTarget", () => {
    const sizes: Record<number, number> = { 0.8: 300_000, 0.7: 250_000, 0.6: 200_000, 0.5: 150_000 };
    expect(pickEncoding((q) => jpeg(sizes[q]!))).toMatchObject({
      quality: 0.5,
      bytes: 150_000,
      overTarget: true,
    });
  });

  it("returns null when the browser cannot encode JPEG", () => {
    expect(pickEncoding(() => "data:image/png;base64,AAAA")).toBeNull();
  });
});
