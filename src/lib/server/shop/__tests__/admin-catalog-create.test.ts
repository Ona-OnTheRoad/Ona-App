import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "./fake-supabase";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => db.client }));

import { adminCreateProduct } from "@/lib/server/shop/admin-catalog";

const input = {
  name: "Brake Pad Set",
  sku: "BP-100",
  categoryId: "cat-1",
  tradeKey: "mechanic",
  priceMajor: 15000,
  stockQty: 5,
} as Parameters<typeof adminCreateProduct>[0];

beforeEach(() => {
  db = makeFakeDb({
    shop_trade_categories: [{ id: "cat-1", trade_key: "mechanic", is_active: true }],
    shop_inventory_locations: [{ id: "loc-1", code: "LOS-HUB-1" }],
  });
});

describe("adminCreateProduct: a new product must be complete or not exist at all", () => {
  it("creates the product with variant, price and stock so it can show up and be bought", async () => {
    const { product } = await adminCreateProduct(input, "admin-1");
    expect(db.tables.shop_products).toHaveLength(1);
    expect(db.tables.shop_products[0]).toMatchObject({ status: "active", trade_key: "mechanic" });
    expect(db.tables.shop_product_variants).toHaveLength(1);
    expect(db.tables.shop_prices[0]).toMatchObject({ amount_minor: 1500000, is_active: true });
    expect(db.tables.shop_inventory[0]).toMatchObject({ qty_on_hand: 5 });
    expect(product).toBeDefined();
  });

  it("a failed price write rolls the product back (no half-created, priceless product)", async () => {
    db.failNext.shop_prices = { message: "constraint violated" };
    await expect(adminCreateProduct(input, "admin-1")).rejects.toThrow(/Price could not be saved/);
    expect(db.tables.shop_products).toHaveLength(0);
  });

  it("a missing stock location is an error, not a silent product with no stock", async () => {
    db.tables.shop_inventory_locations = [];
    await expect(adminCreateProduct(input, "admin-1")).rejects.toThrow(/Stock location "LOS-HUB-1" not found/);
    expect(db.tables.shop_products).toHaveLength(0);
  });

  it("a failed stock write rolls the product back", async () => {
    db.failNext.shop_inventory = { message: "boom" };
    await expect(adminCreateProduct(input, "admin-1")).rejects.toThrow(/Stock could not be saved/);
    expect(db.tables.shop_products).toHaveLength(0);
  });
});
