import { describe, expect, it } from "vitest";
import {
  KNOWN_PLACES,
  matchKnownPlaces,
  resolveKnownPlace,
  scoreKnownPlace,
} from "@/lib/known-places";

describe("known-places", () => {
  it("includes curated locations across Lagos and Nigeria", () => {
    expect(KNOWN_PLACES.length).toBeGreaterThan(30);

    const akesan = KNOWN_PLACES.find((p) => p.id === "akesan-lagos");
    expect(akesan).toBeDefined();
    expect(akesan?.name).toBe("Akesan");

    const igando = KNOWN_PLACES.find((p) => p.id === "igando-alimosho-lagos");
    expect(igando).toBeDefined();
    expect(igando?.name).toBe("Igando");

    const abuja = KNOWN_PLACES.find((p) => p.id === "abuja-cbd");
    expect(abuja).toBeDefined();

    const firstPrice = KNOWN_PLACES.find((p) => p.id === "1st-price-furniture-company");
    expect(firstPrice).toBeDefined();
  });

  it("scores and matches queries accurately", () => {
    const akesanHits = matchKnownPlaces("akesan", 3);
    expect(akesanHits.length).toBeGreaterThan(0);
    expect(akesanHits[0].place.name).toBe("Akesan");

    const igandoHits = matchKnownPlaces("igando", 3);
    expect(igandoHits.length).toBeGreaterThan(0);
    expect(igandoHits[0].place.name).toBe("Igando");

    const allenHits = matchKnownPlaces("allen avenue", 3);
    expect(allenHits.length).toBeGreaterThan(0);
    expect(allenHits[0].place.name).toContain("Allen");

    const furnitureHits = matchKnownPlaces("1st price", 3);
    expect(furnitureHits.length).toBeGreaterThan(0);
    expect(furnitureHits[0].place.name).toBe("1st Price Furniture Company");
  });

  it("resolves exact or top known place", () => {
    const resolvedAkesan = resolveKnownPlace("akesan");
    expect(resolvedAkesan).not.toBeNull();
    expect(resolvedAkesan?.name).toBe("Akesan");

    const resolvedFurniture = resolveKnownPlace("1st price furniture");
    expect(resolvedFurniture).not.toBeNull();
    expect(resolvedFurniture?.name).toBe("1st Price Furniture Company");

    const resolvedVi = resolveKnownPlace("vi");
    expect(resolvedVi?.id).toBe("victoria-island-adeola-odeku");

    const resolvedViLagos = resolveKnownPlace("vi lagos");
    expect(resolvedViLagos?.id).toBe("victoria-island-adeola-odeku");

    const resolvedPh = resolveKnownPlace("ph");
    expect(resolvedPh?.id).toBe("port-harcourt-gra-rivers");
  });

  it("does not hijack unrelated street addresses containing short aliases like vi or ph", () => {
    expect(resolveKnownPlace("Norak Tech Ltd. Sylvia Crescent, Lagos, Nigeria")).toBeNull();
    expect(
      resolveKnownPlace("Norakay International Services Limited Mopo Road, Sangotedo, Nigeria"),
    ).toBeNull();
    expect(
      resolveKnownPlace("NoraKings SkinCare and Essentials Greenville Estate Road, Lekki, Nigeria"),
    ).toBeNull();
    expect(resolveKnownPlace("14 Sylvia Crescent, Lagos")).toBeNull();
    expect(resolveKnownPlace("Phase 2 Pharmacy, Lagos")).toBeNull();

    const sylviaMatches = matchKnownPlaces("sylvia", 5).map((r) => r.place.id);
    expect(sylviaMatches).not.toContain("victoria-island-adeola-odeku");

    const phaseMatches = matchKnownPlaces("phase", 5).map((r) => r.place.id);
    expect(phaseMatches).not.toContain("port-harcourt-gra-rivers");

    const pharmacyMatches = matchKnownPlaces("pharmacy", 5).map((r) => r.place.id);
    expect(pharmacyMatches).not.toContain("port-harcourt-gra-rivers");
  });
});
