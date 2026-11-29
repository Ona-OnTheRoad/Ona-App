import { describe, expect, it } from "vitest";
import {
  EMPTY_CREATE_FORM,
  canSaveProductEdit,
  canSubmitCreateProduct,
  isValidProductImageDataUrl,
  type CreateProductForm,
  type ProductEditDetail,
} from "../catalog-types";

/** Minimal valid JPEG data URL for gate tests (matches server regex). */
export const VALID_IMAGE =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z";

function form(partial: Partial<CreateProductForm>): CreateProductForm {
  return { ...EMPTY_CREATE_FORM, ...partial };
}

describe("isValidProductImageDataUrl", () => {
  it("accepts png/jpeg/webp data URLs and rejects others", () => {
    expect(isValidProductImageDataUrl(VALID_IMAGE)).toBe(true);
    expect(
      isValidProductImageDataUrl("data:image/png;base64,iVBORw0KGgo="),
    ).toBe(true);
    expect(
      isValidProductImageDataUrl("data:image/webp;base64,UklGRg=="),
    ).toBe(true);
    expect(
      isValidProductImageDataUrl("data:image/jpg;base64,iVBORw0KGgo="),
    ).toBe(true);
    expect(
      isValidProductImageDataUrl(
        "data:image/jpeg;charset=utf-8;base64,iVBORw0KGgo=",
      ),
    ).toBe(true);
    expect(isValidProductImageDataUrl("data:image/gif;base64,abc")).toBe(false);
    expect(isValidProductImageDataUrl(null)).toBe(false);
    expect(isValidProductImageDataUrl("")).toBe(false);
  });
});

describe("canSubmitCreateProduct", () => {
  it("allows a complete create payload with image", () => {
    expect(
      canSubmitCreateProduct(
        form({
          name: "Oil filter",
          tradeKey: "mechanic",
          categoryId: "cat-1",
          sku: "OF-1",
          priceMajor: "4500",
        }),
        VALID_IMAGE,
      ),
    ).toBe(true);
  });

  it("blocks when image is missing even if other fields are set", () => {
    expect(
      canSubmitCreateProduct(
        form({
          name: "Pad",
          categoryId: "c",
          sku: "s",
          priceMajor: "1",
        }),
        null,
      ),
    ).toBe(false);
  });

  it("blocks empty name, sku, category, or price", () => {
    expect(
      canSubmitCreateProduct(
        form({
          name: " ",
          categoryId: "c",
          sku: "s",
          priceMajor: "1",
        }),
        VALID_IMAGE,
      ),
    ).toBe(false);
    expect(
      canSubmitCreateProduct(
        form({
          name: "Pad",
          categoryId: "",
          sku: "s",
          priceMajor: "1",
        }),
        VALID_IMAGE,
      ),
    ).toBe(false);
  });

  it("allows zero price with a valid image", () => {
    expect(
      canSubmitCreateProduct(
        form({
          name: "Pad",
          categoryId: "c",
          sku: "s",
          priceMajor: "0",
        }),
        VALID_IMAGE,
      ),
    ).toBe(true);
  });
});

describe("canSaveProductEdit", () => {
  const detail = {
    product: { primary_image_url: "https://cdn.example/p.jpg" },
    variants: [],
    prices: [],
    inventory: [],
    images: [],
  } as unknown as ProductEditDetail;

  it("allows save when a primary image already exists", () => {
    expect(canSaveProductEdit(detail, null)).toBe(true);
  });

  it("allows save when a new valid image is selected without a primary", () => {
    const missing = {
      ...detail,
      product: { primary_image_url: null },
    } as unknown as ProductEditDetail;
    expect(canSaveProductEdit(missing, VALID_IMAGE)).toBe(true);
    expect(canSaveProductEdit(missing, null)).toBe(false);
  });
});
