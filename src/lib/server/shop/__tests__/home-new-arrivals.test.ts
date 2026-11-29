import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "./fake-supabase";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => db.client }));

import { getShopHomeSections } from "@/lib/server/shop/catalog";

const product = (id: string, trade: string, createdAt: string, over: Record<string, unknown> = {}) => ({
  id,
  slug: id,
  name: id,
  trade_key: trade,
  status: "active",
  deleted_at: null,
  is_professional_only: false,
  attributes: {},
  created_at: createdAt,
  ...over,
});

beforeEach(() => {
  db = makeFakeDb({
    shop_trade_categories: [],
    shop_products: [
      product("old-mech-1", "mechanic", "2026-01-01T00:00:00Z"),
      product("old-mech-2", "mechanic", "2026-01-02T00:00:00Z"),
      product("NEW-vulcanizer", "vulcanizer", "2026-11-29T10:00:00Z"),
      product("new-solar", "solar", "2026-11-28T10:00:00Z"),
      product("draft-item", "mechanic", "2026-11-29T11:00:00Z", { status: "draft" }),
      product("deleted-item", "mechanic", "2026-11-29T12:00:00Z", { deleted_at: "2026-11-29T12:30:00Z" }),
      product("pro-only", "mechanic", "2026-11-29T13:00:00Z", { is_professional_only: true }),
    ],
  });
});

describe("shop home: New arrivals (admin-added products must show up)", () => {
  it("shows the genuinely newest products from ANY trade, newest first", async () => {
    const r = await getShopHomeSections({ accountContext: "motorist", allowedTradeKeys: null, defaultTradeKey: null });
    const ids = r.newArrivals.map((p) => p.id);
    expect(ids.slice(0, 2)).toEqual(["NEW-vulcanizer", "new-solar"]);
  });

  it("never lists drafts, deleted products, or pro-only products to a customer", async () => {
    const r = await getShopHomeSections({ accountContext: "motorist", allowedTradeKeys: null, defaultTradeKey: null });
    const ids = r.newArrivals.map((p) => p.id);
    expect(ids).not.toContain("draft-item");
    expect(ids).not.toContain("deleted-item");
    expect(ids).not.toContain("pro-only");
  });

  it("pros see pro-only products too", async () => {
    const r = await getShopHomeSections({ accountContext: "professional", allowedTradeKeys: null, defaultTradeKey: null });
    expect(r.newArrivals.map((p) => p.id)).toContain("pro-only");
  });

  it("a trade-scoped pro still sees only their trade", async () => {
    const r = await getShopHomeSections({ accountContext: "professional", allowedTradeKeys: ["mechanic"], defaultTradeKey: "mechanic" });
    const ids = r.newArrivals.map((p) => p.id);
    expect(ids).toContain("pro-only");
    expect(ids).not.toContain("NEW-vulcanizer");
    expect(ids).not.toContain("new-solar");
  });
});
