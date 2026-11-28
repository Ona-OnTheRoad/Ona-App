import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeFakeDb,
  type FakeDb,
} from "@/lib/server/shop/__tests__/fake-supabase";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => db.client,
}));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true,
}));
vi.mock("@/lib/server/auth-utils", () => ({
  requireUser: vi.fn(async () => ({
    ok: true,
    userId: "11111111-1111-4111-8111-111111111111",
    email: "a@b.co",
    token: "t",
    user: { email: "a@b.co", user_metadata: {}, phone: null },
  })),
}));

import { POST } from "../route";

const USER_ID = "11111111-1111-4111-8111-111111111111";

function req(body: Record<string, unknown>) {
  return new Request("http://localhost/api/addresses", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  db = makeFakeDb({ user_addresses: [] });
});

describe("POST /api/addresses", () => {
  it("saves validated lat and lng coordinates alongside addressText and label", async () => {
    const res = await POST(
      req({
        userId: USER_ID,
        label: "Home",
        addressText: "Flat 4B, 12 Admiralty Way, Lekki Phase 1",
        lat: 6.4474,
        lng: 3.4723,
        isDefault: true,
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.address).toMatchObject({
      user_id: USER_ID,
      label: "Home",
      address_text: "Flat 4B, 12 Admiralty Way, Lekki Phase 1",
      lat: 6.4474,
      lng: 3.4723,
      is_default: true,
    });
  });

  it("keeps backward compatibility when lat and lng are omitted", async () => {
    const res = await POST(
      req({
        userId: USER_ID,
        label: "Work",
        addressText: "10 Broad Street, Lagos",
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.address).toMatchObject({
      label: "Work",
      address_text: "10 Broad Street, Lagos",
      lat: null,
      lng: null,
    });
  });

  it("rejects out-of-range coordinates or lat without lng", async () => {
    const outOfRange = await POST(
      req({
        userId: USER_ID,
        label: "Home",
        addressText: "12 Admiralty Way",
        lat: 120,
        lng: 3.47,
      }),
    );
    expect(outOfRange.status).toBe(400);

    const partial = await POST(
      req({
        userId: USER_ID,
        label: "Home",
        addressText: "12 Admiralty Way",
        lat: 6.45,
      }),
    );
    expect(partial.status).toBe(400);
  });
});
