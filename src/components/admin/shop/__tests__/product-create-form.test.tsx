// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductCreateForm } from "../product-create-form";
import { EMPTY_CREATE_FORM } from "../catalog-types";
import { VALID_IMAGE } from "./can-submit-create-product.test";

afterEach(() => cleanup());

const categories = [
  {
    id: "cat-1",
    trade_key: "mechanic",
    slug: "brakes",
    name: "Brakes",
    depth: 0,
  },
];

describe("ProductCreateForm", () => {
  it("keeps Create disabled without an image, then submits when image is set", () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    const onImageChange = vi.fn();

    const filled = {
      ...EMPTY_CREATE_FORM,
      name: "Brake pad",
      tradeKey: "mechanic",
      categoryId: "cat-1",
      sku: "BP-9",
      priceMajor: "12000",
    };

    const { rerender } = render(
      <ProductCreateForm
        form={filled}
        onChange={onChange}
        tradeOptions={["mechanic"]}
        categoriesForTrade={categories}
        busy={false}
        imageDataUrl={null}
        onImageChange={onImageChange}
        onSubmit={onSubmit}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Upload product image" }),
    ).toBeTruthy();
    const disabledBtn = screen.getByRole("button", {
      name: "Create product",
    }) as HTMLButtonElement;
    expect(disabledBtn.disabled).toBe(true);
    expect(
      screen.getByText(/primary image is required/i),
    ).toBeTruthy();

    rerender(
      <ProductCreateForm
        form={filled}
        onChange={onChange}
        tradeOptions={["mechanic"]}
        categoriesForTrade={categories}
        busy={false}
        imageDataUrl={VALID_IMAGE}
        onImageChange={onImageChange}
        onSubmit={onSubmit}
      />,
    );

    const btn = screen.getByRole("button", {
      name: "Create product",
    }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
