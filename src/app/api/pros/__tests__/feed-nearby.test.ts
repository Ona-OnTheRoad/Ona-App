import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase, type Row } from "@/test-utils/fake-supabase";

const h = vi.hoisted(() => ({ db: null as unknown, getUser: vi.fn(), resolveViewer: vi.fn() }));
vi.mock("@/lib/server/auth-utils", () => ({ getUserFromRequest: h.getUser }));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true,
  getSupabaseUrl: () => "http://localhost",
  getSupabaseAnonKey: () => "anon",
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => h.db }));
// Real market-scope, but spy on how the route calls it.
vi.mock("@/lib/server/market-scope", async (orig) => {
  const actual = await orig<typeof import("@/lib/server/market-scope")>();
  return { ...actual, resolveMarketViewer: (...a: Parameters<typeof actual.resolveMarketViewer>) => { h.resolveViewer(...a); return actual.resolveMarketViewer(...a); } };
});

import { GET } from "@/app/api/pros/route";

const LAGOS = { lat: 6.5244, lng: 3.3792 };
const ABUJA = { lat: 9.0765, lng: 7.3986 };
const KM_LAT = 1 / 111.32;

const pro = (id: string, at: { lat: number | null; lng: number | null }, rating: number): Row => ({
  user_id: id, business_name: `Garage ${id}`, primary_service: "mechanic", services: ["mechanic"],
  status: "approved", is_online: true, rating_avg: rating, rating_count: 10,
  lat: at.lat, lng: at.lng, location_updated_at: new Date().toISOString(),
  service_radius_km: 10, years_experience: 5, bio: "b", verified: true, labour_prices: {},
  pricing_currency: "NGN", vehicle_focus: null, skills: [], jobs_completed: 5,
  avg_response_minutes: 5, completion_rate: 98, docs_status: "approved",
  face_liveness_verified: true, in_person_verified: false, visibility_tier: 4,
  is_new_artisan: false, go_live_window_ends_at: null,
});
const profile = (id: string): Row => ({ id, role: "repair_pro", full_name: `Person ${id}`, email: `${id}@mail.test`, is_active: true });

function seed(pros: Row[]) {
  h.db = new FakeSupabase({ repair_pro_profiles: pros, profiles: pros.map((p) => profile(String(p.user_id))) });
}
const get = async (c = LAGOS) => {
  const res = await GET(new Request(`http://x/api/pros?lat=${c.lat}&lng=${c.lng}`));
  const json = await res.json();
  return { status: res.status, ids: (json.data?.technicians ?? []).map((t: { id: string }) => t.id) as string[], json };
};

beforeEach(() => {
  vi.clearAllMocks();
  h.getUser.mockResolvedValue(null);
});

describe("GET /api/pros: the nearby feed", () => {
  it("a nearby lower-rated Pro is NOT pushed out by 150 better-rated Pros in another city (regression)", async () => {
    const far = Array.from({ length: 150 }, (_, i) => pro(`far-${i}`, ABUJA, 5));
    seed([...far, pro("near-low", { lat: LAGOS.lat + 0.01, lng: LAGOS.lng }, 3)]);
    const { status, ids } = await get();
    expect(status).toBe(200);
    expect(ids).toContain("near-low");
    expect(ids.some((id) => id.startsWith("far-"))).toBe(false);
  });

  it("returns the nearest first and at most 40", async () => {
    const many = Array.from({ length: 60 }, (_, i) => pro(`p${i}`, { lat: LAGOS.lat + (i + 1) * 0.001, lng: LAGOS.lng }, 4));
    seed(many);
    const { ids } = await get();
    expect(ids).toHaveLength(40);
    expect(ids[0]).toBe("p0");
    expect(ids[39]).toBe("p39");
  });

  it("keeps the same distance rules: ~10.5 km in, ~12 km out", async () => {
    seed([
      pro("in-10-5", { lat: LAGOS.lat + 10.5 * KM_LAT, lng: LAGOS.lng }, 4),
      pro("out-12", { lat: LAGOS.lat + 12 * KM_LAT, lng: LAGOS.lng }, 5),
    ]);
    const { ids } = await get();
    expect(ids).toEqual(["in-10-5"]);
  });

  it("a Pro to the east and west at ~10 km is found (longitude box is correct)", async () => {
    const dLng = 10 / (111.32 * Math.cos((LAGOS.lat * Math.PI) / 180));
    seed([
      pro("east", { lat: LAGOS.lat, lng: LAGOS.lng + dLng }, 4),
      pro("west", { lat: LAGOS.lat, lng: LAGOS.lng - dLng }, 4),
    ]);
    expect((await get()).ids.sort()).toEqual(["east", "west"]);
  });

  it("a Pro with no coordinates never appears", async () => {
    seed([pro("no-pin", { lat: null, lng: null }, 5), pro("ok", { lat: LAGOS.lat + 0.005, lng: LAGOS.lng }, 4)]);
    expect((await get()).ids).toEqual(["ok"]);
  });

  it("a Pro in Abuja sees the feed around Abuja, not Lagos (box follows the customer)", async () => {
    seed([pro("lagos", { lat: LAGOS.lat, lng: LAGOS.lng }, 5), pro("abuja", { lat: ABUJA.lat, lng: ABUJA.lng }, 3)]);
    expect((await get(ABUJA)).ids).toEqual(["abuja"]);
    expect((await get(LAGOS)).ids).toEqual(["lagos"]);
  });

  it("looks the signed-in user up ONCE and reuses it for market scoping", async () => {
    seed([pro("ok", { lat: LAGOS.lat, lng: LAGOS.lng }, 4)]);
    h.getUser.mockResolvedValue({ id: "viewer-1" });
    await get();
    expect(h.getUser).toHaveBeenCalledTimes(1);
    expect(h.resolveViewer.mock.calls[0][2]).toEqual({ id: "viewer-1" });
  });

  it("a guest is also resolved once (null is passed through, not looked up again)", async () => {
    seed([pro("ok", { lat: LAGOS.lat, lng: LAGOS.lng }, 4)]);
    await get();
    expect(h.getUser).toHaveBeenCalledTimes(1);
    expect(h.resolveViewer.mock.calls[0][2]).toBeNull();
  });

  it("never lists the viewer as a Pro for themselves", async () => {
    seed([pro("viewer-1", { lat: LAGOS.lat, lng: LAGOS.lng }, 5), pro("other", { lat: LAGOS.lat + 0.001, lng: LAGOS.lng }, 4)]);
    h.getUser.mockResolvedValue({ id: "viewer-1" });
    expect((await get()).ids).toEqual(["other"]);
  });
});
