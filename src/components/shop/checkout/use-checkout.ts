"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { PickedLocation } from "@/components/map/location-picker-map";
import type { CartView } from "@/lib/types/shop-cart";
import {
  shopCheckout,
  shopCreateAddress,
  shopEstimateDelivery,
  shopGetCart,
  shopListAddresses,
  type DeliveryEstimateView,
  type SavedAddress,
} from "@/lib/shop/client";
import { useApp } from "@/lib/store";
import { useFeedbackToast } from "@/lib/use-feedback-toast";

export type ProfileSavedAddress = {
  id: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
};

const PROFILE_ADDRESSES_KEY = "ona-saved-addresses-v1";

export function useCheckout() {
  const { accountType, isAuthenticated, backendUserId, userProfile } = useApp();
  const router = useRouter();
  const ctx = accountType === "professional" ? "professional" : "motorist";
  const [cart, setCart] = useState<CartView | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFeedbackToast("", error ?? "");

  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  // null = the buyer has not picked a zone this session: the server then uses
  // the zone saved on the address instead of forcing "default".
  const [pickedZone, setPickedZone] = useState<string | null>(null);
  const [zones, setZones] = useState<Array<{ code: string; name: string }>>([]);
  const [estimate, setEstimate] = useState<
    DeliveryEstimateView["estimate"] | null
  >(null);
  const [estimating, setEstimating] = useState(false);
  const [showNewAddress, setShowNewAddress] = useState(false);
  const [newPickedLocation, setNewPickedLocation] =
    useState<PickedLocation | null>(null);
  const [newAddressLabel, setNewAddressLabel] = useState("Home");
  const [newAddressNote, setNewAddressNote] = useState("");
  const [savingAddress, setSavingAddress] = useState(false);

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await shopGetCart(ctx);
      setCart(data.cart);
      if (backendUserId) {
        const addr = await shopListAddresses(backendUserId);
        setAddresses(addr);
        if (addr.length > 0) {
          setAddressId(addr.find((a) => a.is_default)?.id ?? addr[0].id);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, [ctx, isAuthenticated, backendUserId]);

  useEffect(() => {
    void load();
  }, [load]);

  const subtotalMinor = cart?.subtotalMinor ?? 0;
  const itemsCount = cart?.items.length ?? 0;

  const fetchEstimate = useCallback(
    async (aid: string | null, zone: string | null, subtotal: number) => {
      if (!aid) {
        setEstimate(null);
        return;
      }
      setEstimating(true);
      try {
        const view = await shopEstimateDelivery({
          addressId: aid,
          subtotalMinor: subtotal,
          zoneCode: zone,
        });
        setZones(view.zones);
        setEstimate(view.estimate);
      } catch {
        setEstimate(null);
      } finally {
        setEstimating(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!addressId || !cart) return;
    void fetchEstimate(addressId, pickedZone, subtotalMinor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressId, pickedZone, cart, isAuthenticated]);

  // Zone shown as selected: the buyer's pick, else what the server resolved.
  const zoneCode = pickedZone ?? estimate?.zoneCode ?? "default";
  const setZoneCode = setPickedZone;
  const selectAddress = (id: string | null) => {
    setPickedZone(null);
    setAddressId(id);
  };

  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === addressId) ?? null,
    [addresses, addressId],
  );

  const profileSavedLocations = userProfile?.savedLocations;
  const profileEmail = userProfile?.email;

  const profileAddresses = useMemo<ProfileSavedAddress[]>(() => {
    const candidates: ProfileSavedAddress[] = [];
    if (Array.isArray(profileSavedLocations)) {
      for (const item of profileSavedLocations) {
        candidates.push(item);
      }
    }
    if (typeof window !== "undefined") {
      try {
        const uid = backendUserId || profileEmail || "guest";
        const raw = localStorage.getItem(`${PROFILE_ADDRESSES_KEY}:${uid}`);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              if (entry && typeof entry === "object") {
                const e = entry as Partial<ProfileSavedAddress>;
                if (e.id && e.label && e.address) {
                  candidates.push({
                    id: String(e.id),
                    label: String(e.label),
                    address: String(e.address),
                    lat: Number(e.lat),
                    lng: Number(e.lng),
                  });
                }
              }
            }
          }
        }
      } catch {
        /* ignore */
      }
    }
    const existingIds = new Set(addresses.map((a) => a.id));
    const existingTexts = new Set(
      addresses.map((a) => a.address_text.trim().toLowerCase()),
    );
    const seen = new Set<string>();
    const out: ProfileSavedAddress[] = [];
    for (const c of candidates) {
      const text = (c.address || "").trim();
      const norm = text.toLowerCase();
      if (
        !text ||
        c.id.endsWith("-default") ||
        norm === "lagos, nigeria" ||
        !Number.isFinite(c.lat) ||
        !Number.isFinite(c.lng) ||
        existingIds.has(c.id) ||
        existingTexts.has(norm) ||
        seen.has(norm)
      ) {
        continue;
      }
      seen.add(norm);
      out.push({
        id: c.id,
        label: c.label || "Saved",
        address: text,
        lat: c.lat,
        lng: c.lng,
      });
    }
    return out;
  }, [addresses, backendUserId, profileEmail, profileSavedLocations]);

  const deliveryFeeMinor = estimate?.freeDelivery
    ? 0
    : (estimate?.deliveryFeeMinor ?? 0);
  const total = subtotalMinor + (itemsCount ? deliveryFeeMinor : 0);

  const selectProfileAddress = async (item: ProfileSavedAddress) => {
    if (!backendUserId || savingAddress) return;
    setSavingAddress(true);
    setError(null);
    try {
      const created = await shopCreateAddress({
        userId: backendUserId,
        label: item.label || "Home",
        addressText: item.address.trim(),
        lat: item.lat,
        lng: item.lng,
        isDefault: addresses.length === 0,
      });
      setAddresses((prev) => [created, ...prev]);
      setAddressId(created.id);
      setPickedZone(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not select address");
    } finally {
      setSavingAddress(false);
    }
  };

  const createAddress = async () => {
    if (
      !backendUserId ||
      !newPickedLocation ||
      !newPickedLocation.label.trim() ||
      !Number.isFinite(newPickedLocation.lat) ||
      !Number.isFinite(newPickedLocation.lng)
    ) {
      setError("Select a valid address from the suggestions.");
      return;
    }
    const note = newAddressNote.trim();
    const addressText = note
      ? `${note}, ${newPickedLocation.label.trim()}`
      : newPickedLocation.label.trim();
    setSavingAddress(true);
    setError(null);
    try {
      const created = await shopCreateAddress({
        userId: backendUserId,
        label: newAddressLabel.trim() || "Home",
        addressText,
        lat: newPickedLocation.lat,
        lng: newPickedLocation.lng,
        isDefault: addresses.length === 0,
      });
      const next = [created, ...addresses];
      setAddresses(next);
      setAddressId(created.id);
      setShowNewAddress(false);
      setNewPickedLocation(null);
      setNewAddressNote("");
      setNewAddressLabel("Home");
      setPickedZone(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save address");
    } finally {
      setSavingAddress(false);
    }
  };

  const pay = async () => {
    if (!addressId) {
      setError("Select or add a delivery address.");
      return;
    }
    if (!estimate) {
      setError("Computing delivery… try again.");
      return;
    }
    setPaying(true);
    setError(null);
    try {
      const data = await shopCheckout({
        accountContext: ctx,
        addressId,
        zoneCode: pickedZone,
        notes: undefined,
      });
      if (data.payment.authorizationUrl) {
        window.location.href = data.payment.authorizationUrl;
        return;
      }
      // Mock provider may return empty URL verify immediately with ref
      if (data.payment.provider === "mock" && data.payment.reference) {
        router.push(
          `/shop/checkout/callback?ref=${encodeURIComponent(
            data.payment.reference,
          )}&order=${encodeURIComponent(data.orderId)}`,
        );
        return;
      }
      console.error("[shop] checkout returned no payment URL", data.payment);
      setError("We could not open the payment page. Please try again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout failed");
    } finally {
      setPaying(false);
    }
  };

  return {
    cart,
    loading,
    paying,
    addresses,
    addressId,
    setAddressId: selectAddress,
    zoneCode,
    setZoneCode,
    zones,
    estimate,
    estimating,
    showNewAddress,
    setShowNewAddress,
    newPickedLocation,
    setNewPickedLocation,
    newAddressLabel,
    setNewAddressLabel,
    newAddressNote,
    setNewAddressNote,
    savingAddress,
    profileAddresses,
    selectProfileAddress,
    subtotalMinor,
    selectedAddress,
    deliveryFeeMinor,
    total,
    createAddress,
    pay,
  };
}
