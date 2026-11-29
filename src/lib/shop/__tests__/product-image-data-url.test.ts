import { describe, expect, it } from "vitest";
import {
  isValidProductImageDataUrl,
  normalizeProductImageDataUrl,
  parseProductImageDataUrl,
} from "../product-image-data-url";

const B64 = "abc123+/=";

describe("parseProductImageDataUrl", () => {
  it("accepts canonical png/jpeg/webp", () => {
    expect(parseProductImageDataUrl(`data:image/jpeg;base64,${B64}`)).toMatchObject({
      mime: "jpeg",
      ext: "jpg",
      base64: B64,
    });
    expect(parseProductImageDataUrl(`data:image/png;base64,${B64}`)?.mime).toBe(
      "png",
    );
    expect(parseProductImageDataUrl(`data:image/webp;base64,${B64}`)?.mime).toBe(
      "webp",
    );
  });

  it("accepts image/jpg and charset params, normalizing to jpeg", () => {
    const withJpg = parseProductImageDataUrl(`data:image/jpg;base64,${B64}`);
    expect(withJpg).toMatchObject({ mime: "jpeg", ext: "jpg", base64: B64 });
    expect(withJpg?.dataUrl).toBe(`data:image/jpeg;base64,${B64}`);

    const withCharset = parseProductImageDataUrl(
      `data:image/jpeg;charset=utf-8;base64,${B64}`,
    );
    expect(withCharset?.dataUrl).toBe(`data:image/jpeg;base64,${B64}`);
  });

  it("rejects gif and non-data URLs", () => {
    expect(parseProductImageDataUrl(`data:image/gif;base64,${B64}`)).toBeNull();
    expect(parseProductImageDataUrl("https://cdn.example/a.jpg")).toBeNull();
    expect(parseProductImageDataUrl(null)).toBeNull();
  });
});

describe("normalize / isValid helpers", () => {
  it("normalizeProductImageDataUrl strips charset", () => {
    expect(
      normalizeProductImageDataUrl(
        `data:image/jpeg;charset=UTF-8;base64,${B64}`,
      ),
    ).toBe(`data:image/jpeg;base64,${B64}`);
  });

  it("isValidProductImageDataUrl mirrors parse", () => {
    expect(isValidProductImageDataUrl(`data:image/jpg;base64,${B64}`)).toBe(
      true,
    );
    expect(isValidProductImageDataUrl(`data:image/gif;base64,${B64}`)).toBe(
      false,
    );
  });
});
