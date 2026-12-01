import { describe, expect, it } from "vitest";
import { jpegSize, pngSize, selfieImageInfo } from "../image-info";

/** Minimal JPEG: SOI, an APP0 segment, then SOF0 with the given size. */
function fakeJpeg(width: number, height: number, padTo = 0): Buffer {
  const app0 = [0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46];
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03];
  const head = Buffer.from([0xff, 0xd8, ...app0, ...sof0, ...Array(9).fill(0)]);
  return padTo > head.length ? Buffer.concat([head, Buffer.alloc(padTo - head.length, 0)]) : head;
}

describe("selfie image size from the header", () => {
  it("reads JPEG width and height from the SOF marker", () => {
    expect(jpegSize(fakeJpeg(480, 640))).toEqual({ width: 480, height: 640 });
    expect(jpegSize(fakeJpeg(720, 1280))).toEqual({ width: 720, height: 1280 });
  });

  it("reads PNG width and height from IHDR", () => {
    const png = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    png.writeUInt32BE(640, 16);
    png.writeUInt32BE(480, 20);
    expect(pngSize(png)).toEqual({ width: 640, height: 480 });
  });

  it("returns null sizes (and keeps bytes) for anything else", () => {
    expect(jpegSize(Buffer.alloc(100, 7))).toBeNull();
    expect(selfieImageInfo(Buffer.alloc(3_000, 7).toString("base64"), 3_000)).toEqual({
      width: null,
      height: null,
      bytes: 3_000,
    });
  });

  it("selfieImageInfo decodes the base64 body", () => {
    const b64 = fakeJpeg(480, 640, 3_000).toString("base64");
    expect(selfieImageInfo(b64, 3_000)).toEqual({ width: 480, height: 640, bytes: 3_000 });
  });
});
