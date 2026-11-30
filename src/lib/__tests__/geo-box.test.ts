import { describe, expect, it } from "vitest";
import { latLngBox } from "@/lib/geo-box";

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

describe("latLngBox", () => {
  it("contains every point within the radius, at many latitudes and bearings (no false misses)", () => {
    for (const lat of [-33, 0, 4.2, 6.5244, 9.07, 12, 35, 60]) {
      const centre = { lat, lng: 3.38 };
      const box = latLngBox(centre.lat, centre.lng, 11.3);
      for (let bearing = 0; bearing < 360; bearing += 5) {
        for (const km of [0, 5, 10.75]) {
          const br = (bearing * Math.PI) / 180;
          const p = {
            lat: lat + (km * Math.cos(br)) / 111.32,
            lng: centre.lng + (km * Math.sin(br)) / (111.32 * Math.cos((lat * Math.PI) / 180)),
          };
          if (haversineKm(centre, p) > 11.3) continue;
          expect(p.lat).toBeGreaterThanOrEqual(box.minLat);
          expect(p.lat).toBeLessThanOrEqual(box.maxLat);
          expect(p.lng).toBeGreaterThanOrEqual(box.minLng);
          expect(p.lng).toBeLessThanOrEqual(box.maxLng);
        }
      }
    }
  });

  it("is a small box (about 2x the radius), not the whole country", () => {
    const box = latLngBox(6.5244, 3.3792, 11.3);
    expect(box.maxLat - box.minLat).toBeLessThan(0.5);
    expect(box.maxLng - box.minLng).toBeLessThan(0.5);
  });

  it("stays finite at the poles", () => {
    const box = latLngBox(90, 0, 11.3);
    expect(Object.values(box).every(Number.isFinite)).toBe(true);
  });
});
