/**
 * A lat/lng rectangle that fully contains the circle of `radiusKm` around a
 * point. Used to narrow a database query to nearby rows BEFORE a row limit is
 * applied, so a far-away but highly ranked row can never push a nearby one out.
 * It is only a coarse pre-filter: callers still do the exact distance check.
 */
export type GeoBox = { minLat: number; maxLat: number; minLng: number; maxLng: number };

const KM_PER_DEGREE_LAT = 111.32;

export function latLngBox(lat: number, lng: number, radiusKm: number): GeoBox {
  const dLat = radiusKm / KM_PER_DEGREE_LAT;
  // A degree of longitude shrinks towards the poles. Clamp so the box stays finite.
  const cos = Math.max(Math.cos((lat * Math.PI) / 180), 0.1);
  const dLng = radiusKm / (KM_PER_DEGREE_LAT * cos);
  return {
    minLat: lat - dLat,
    maxLat: lat + dLat,
    minLng: lng - dLng,
    maxLng: lng + dLng,
  };
}
