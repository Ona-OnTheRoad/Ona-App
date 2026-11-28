import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  matchKnownPlaces,
  resolveKnownPlace,
  type KnownPlace,
} from "@/lib/known-places";
import type { PickedLocation } from "../location-picker-map";
import {
  requestGooglePredictions,
  type GoogleSuggestion,
} from "../shared/request-google-predictions";
import { parseGeocodeResult } from "./parse-geocode-result";

/** Known-place + Google Places + Nominatim search for the address field. */
export function useAddressSearch({
  isLoaded,
  live,
  placesAnchorRef,
  query,
  setQuery,
  setBusy,
  setStatus,
  setOpenSuggest,
  applyPick,
  applyKnown,
  reverseGeocode,
}: {
  isLoaded: boolean;
  live: boolean;
  placesAnchorRef: RefObject<HTMLDivElement | null>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setStatus: Dispatch<SetStateAction<string | null>>;
  setOpenSuggest: Dispatch<SetStateAction<boolean>>;
  applyPick: (picked: PickedLocation) => void;
  applyKnown: (place: KnownPlace) => void;
  reverseGeocode: (lat: number, lng: number) => Promise<void>;
}) {
  const [knownHits, setKnownHits] = useState<KnownPlace[]>([]);
  const [googleHits, setGoogleHits] = useState<GoogleSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const debounceRef = useRef<number | null>(null);
  const activeReqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const fetchServerSuggestions = useCallback(
    async (queryText: string, reqId: number, currentKnown: KnownPlace[]) => {
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(queryText)}&limit=5`,
        );
        if (reqId !== activeReqRef.current) return;
        if (!res.ok) {
          setGoogleHits([]);
          return;
        }
        const data = (await res.json()) as {
          results?: Array<{
            id: string;
            label?: string;
            primary: string;
            secondary: string;
            lat: number;
            lng: number;
          }>;
        };
        if (reqId !== activeReqRef.current) return;
        const rows = Array.isArray(data?.results) ? data.results : [];
        const knownNames = new Set(
          currentKnown.map((k) => k.name.trim().toLowerCase()),
        );
        const mapped: GoogleSuggestion[] = [];
        for (const item of rows) {
          if (typeof item.lat !== "number" || typeof item.lng !== "number") {
            continue;
          }
          if (
            item.id.startsWith("known-") ||
            knownNames.has(item.primary.trim().toLowerCase())
          ) {
            continue;
          }
          mapped.push({
            id: item.id,
            primary: item.primary,
            secondary: item.secondary,
            placeId: `coords:${item.lat}:${item.lng}`,
          });
        }
        setGoogleHits(mapped);
      } catch {
        if (reqId === activeReqRef.current) setGoogleHits([]);
      } finally {
        if (reqId === activeReqRef.current) setSearching(false);
      }
    },
    [],
  );

  const fetchGoogleSuggestions = useCallback(
    (text: string, reqId: number, currentKnown: KnownPlace[]) => {
      setSearching(true);
      const hasGoogle =
        isLoaded &&
        live &&
        typeof window !== "undefined" &&
        Boolean(window.google?.maps?.places) &&
        sessionStorage.getItem("om_google_maps_failed") !== "1";

      if (!hasGoogle) {
        void fetchServerSuggestions(text, reqId, currentKnown);
        return;
      }

      requestGooglePredictions(text, sessionTokenRef, (next) => {
        if (reqId !== activeReqRef.current) return;
        const hits = typeof next === "function" ? next([]) : next;
        if (hits.length > 0) {
          setGoogleHits(hits);
          setSearching(false);
        } else {
          void fetchServerSuggestions(text, reqId, currentKnown);
        }
      });
    },
    [fetchServerSuggestions, isLoaded, live],
  );

  const onQueryChange = (text: string) => {
    activeReqRef.current += 1;
    const reqId = activeReqRef.current;
    setQuery(text);
    setOpenSuggest(true);
    const matched = matchKnownPlaces(text, 4).map((r) => r.place);
    setKnownHits(matched);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    if (text.trim().length < 2) {
      setGoogleHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    debounceRef.current = window.setTimeout(() => {
      fetchGoogleSuggestions(text.trim(), reqId, matched);
    }, 220);
  };

  const resolveGoogleByAddress = async (s: GoogleSuggestion) => {
    setBusy(true);
    sessionTokenRef.current = null;
    const fallbackLabel = s.secondary
      ? `${s.primary}, ${s.secondary}`
      : s.primary;
    try {
      if (window.google?.maps) {
        try {
          const geocoder = new google.maps.Geocoder();
          const { results } = await geocoder.geocode({
            address: fallbackLabel,
            componentRestrictions: { country: "ng" },
          });
          if (results?.[0]?.geometry?.location) {
            const lat = results[0].geometry.location.lat();
            const lng = results[0].geometry.location.lng();
            const parsed = parseGeocodeResult(results[0], lat, lng);
            const label =
              s.primary &&
              !parsed.label.toLowerCase().includes(s.primary.toLowerCase())
                ? `${s.primary}, ${parsed.label}`
                : parsed.label;
            applyPick({ ...parsed, label });
            return;
          }
        } catch {
          /* fall back to /api/geocode below */
        }
      }

      const res = await fetch(
        `/api/geocode?q=${encodeURIComponent(fallbackLabel)}&limit=1`,
      );
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{
            label?: string;
            primary: string;
            secondary: string;
            lat: number;
            lng: number;
          }>;
        };
        const first = data?.results?.[0];
        if (
          first &&
          typeof first.lat === "number" &&
          typeof first.lng === "number"
        ) {
          applyPick({
            lat: first.lat,
            lng: first.lng,
            label: fallbackLabel,
            city: s.secondary || first.secondary || first.primary,
            area: s.primary || first.primary,
          });
          return;
        }
      }
      setStatus("Could not open that place. Try again.");
    } catch {
      setStatus("Could not open that place. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const selectGoogle = (s: GoogleSuggestion) => {
    if (s.placeId.startsWith("coords:")) {
      const parts = s.placeId.split(":");
      const lat = Number(parts[1]);
      const lng = Number(parts[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const label =
          s.secondary && !s.primary.includes(s.secondary)
            ? `${s.primary}, ${s.secondary}`
            : s.primary;
        applyPick({
          lat,
          lng,
          label,
          city: s.secondary || label,
          area: s.primary,
        });
        sessionTokenRef.current = null;
        return;
      }
    }
    if (!window.google?.maps?.places || !placesAnchorRef.current) {
      void resolveGoogleByAddress(s);
      return;
    }
    setBusy(true);
    const svc = new google.maps.places.PlacesService(placesAnchorRef.current);
    svc.getDetails(
      {
        placeId: s.placeId,
        fields: ["formatted_address", "geometry", "name", "address_components"],
        sessionToken: sessionTokenRef.current ?? undefined,
      },
      (place, st) => {
        setBusy(false);
        sessionTokenRef.current = null;
        if (
          st !== google.maps.places.PlacesServiceStatus.OK ||
          !place?.geometry?.location
        ) {
          void resolveGoogleByAddress(s);
          return;
        }
        const lat = place.geometry.location.lat();
        const lng = place.geometry.location.lng();
        const formatted = place.formatted_address?.trim() || "";
        const placeName = place.name?.trim() || s.primary.trim();
        if (formatted) {
          const label =
            placeName && !formatted.toLowerCase().includes(placeName.toLowerCase())
              ? `${placeName}, ${formatted}`
              : formatted;
          applyPick({
            lat,
            lng,
            label,
            city: formatted,
            area: placeName || formatted,
          });
        } else {
          void reverseGeocode(lat, lng);
        }
      },
    );
  };

  const submitSearch = () => {
    const typed = query.trim();
    if (!typed) return;
    const known = resolveKnownPlace(typed);
    if (known) {
      applyKnown(known);
      return;
    }
    if (knownHits[0]) {
      applyKnown(knownHits[0]);
      return;
    }
    if (googleHits[0]) {
      selectGoogle(googleHits[0]);
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        if (window.google?.maps) {
          const geocoder = new google.maps.Geocoder();
          const { results } = await geocoder.geocode({
            address: typed,
            componentRestrictions: { country: "ng" },
          });
          if (results?.[0]?.geometry?.location) {
            const lat = results[0].geometry.location.lat();
            const lng = results[0].geometry.location.lng();
            applyPick(parseGeocodeResult(results[0], lat, lng));
            return;
          }
        }
        const serverRes = await fetch(
          `/api/geocode?q=${encodeURIComponent(typed)}&limit=1`,
        );
        if (serverRes.ok) {
          const sData = (await serverRes.json()) as {
            results?: Array<{
              label?: string;
              primary: string;
              secondary: string;
              lat: number;
              lng: number;
            }>;
          };
          const first = sData?.results?.[0];
          if (
            first &&
            typeof first.lat === "number" &&
            typeof first.lng === "number"
          ) {
            const label =
              first.label ||
              (first.secondary
                ? `${first.primary}, ${first.secondary}`
                : first.primary);
            applyPick({
              lat: first.lat,
              lng: first.lng,
              label,
              city: first.secondary || first.primary,
              area: first.primary,
            });
            return;
          }
        }
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
            typed,
          )}`,
          { headers: { Accept: "application/json" } },
        );
        const data = (await res.json()) as {
          lat?: string;
          lon?: string;
          display_name?: string;
        }[];
        const hit = data?.[0];
        if (hit?.lat && hit?.lon) {
          applyPick({
            lat: Number(hit.lat),
            lng: Number(hit.lon),
            label: hit.display_name || typed,
            city: hit.display_name || typed,
            area: hit.display_name || typed,
          });
          return;
        }
        setStatus("Could not find that place. Pick a suggestion instead.");
      } finally {
        setBusy(false);
      }
    })();
  };

  return {
    knownHits,
    setKnownHits,
    googleHits,
    searching,
    onQueryChange,
    selectGoogle,
    submitSearch,
  };
}
