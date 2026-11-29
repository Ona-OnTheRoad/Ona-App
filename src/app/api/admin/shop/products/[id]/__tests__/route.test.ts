import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/server/admin-auth", () => ({
  requirePermission: vi.fn(),
  AdminAuthError: class AdminAuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: vi.fn(() => true),
}));

vi.mock("@/lib/server/shop/admin-catalog", () => ({
  adminGetProduct: vi.fn(),
  adminUpdateProduct: vi.fn(),
  adminSoftDeleteProduct: vi.fn(),
  adminHardDeleteProduct: vi.fn(),
}));

import { requirePermission } from "@/lib/server/admin-auth";
import { adminUpdateProduct } from "@/lib/server/shop/admin-catalog";
import { PATCH } from "@/app/api/admin/shop/products/[id]/route";

const requirePermissionMock = vi.mocked(requirePermission);
const adminUpdateProductMock = vi.mocked(adminUpdateProduct);

beforeEach(() => {
  vi.clearAllMocks();
  requirePermissionMock.mockResolvedValue({
    session: { userId: "admin-1" },
    profile: { full_name: "Ada" },
  } as never);
  adminUpdateProductMock.mockResolvedValue({ id: "p1" } as never);
});

function patchReq(id: string, body: unknown) {
  return new NextRequest(`http://localhost/api/admin/shop/products/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/admin/shop/products/[id]", () => {
  it("does not force attributes/listingOverride to null when omitted", async () => {
    const res = await PATCH(patchReq("p1", { name: "Pad" }), {
      params: Promise.resolve({ id: "p1" }),
    });
    expect(res.status).toBe(200);
    expect(adminUpdateProductMock).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        name: "Pad",
        attributes: undefined,
        listingOverride: undefined,
      }),
      "admin-1",
    );
  });

  it("passes listingOverride null and attributes {} when sent explicitly", async () => {
    await PATCH(
      patchReq("p1", { listingOverride: null, attributes: null }),
      { params: Promise.resolve({ id: "p1" }) },
    );
    expect(adminUpdateProductMock).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        listingOverride: null,
        attributes: {},
      }),
      "admin-1",
    );
  });
});
