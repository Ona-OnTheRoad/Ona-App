"use client";

import { useState } from "react";
import { BioField } from "@/components/profile/bio-field";
import type { UpdateUserProfile } from "@/components/profile/shared/types";
import {
  BIO_MAX,
  clampProServiceRadiusKm,
  SERVICE_RADIUS_OPTIONS_KM,
} from "@/lib/profile-system";
import {
  backendUpdateProfile,
  isAppBackendOnline,
} from "@/lib/supabase/app-api";
import { toastError, toastSuccess } from "@/lib/toast";
import type { UserProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

interface ProBioRadiusCardProps {
  userProfile: UserProfile;
  isLight?: boolean;
  accessToken: string;
  updateUserProfile?: UpdateUserProfile;
  onError: (msg: string) => void;
}

export function ProBioRadiusCard({
  userProfile,
  isLight = false,
  accessToken,
  updateUserProfile,
  onError,
}: ProBioRadiusCardProps) {
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(userProfile.bio ?? "");
  const [bioBusy, setBioBusy] = useState(false);

  const currentRadius = clampProServiceRadiusKm(userProfile.serviceRadiusKm);
  const [editingRadius, setEditingRadius] = useState(false);
  const [radiusDraft, setRadiusDraft] = useState(currentRadius);
  const [radiusBusy, setRadiusBusy] = useState(false);

  const startEditBio = () => {
    setBioDraft((userProfile.bio ?? "").slice(0, BIO_MAX));
    setEditingBio(true);
  };

  const saveBio = async () => {
    const trimmed = bioDraft.trim().slice(0, BIO_MAX);
    setBioBusy(true);
    try {
      const shouldSync = isAppBackendOnline() && Boolean(accessToken);
      if (shouldSync) {
        const err = await backendUpdateProfile(accessToken, { bio: trimmed });
        if (err) {
          onError(err);
          toastError(err);
          return;
        }
      }
      const localErr = updateUserProfile?.({
        bio: trimmed,
        skipRemote: shouldSync,
      });
      if (localErr) {
        onError(localErr);
        toastError(localErr);
        return;
      }
      toastSuccess("Bio updated.");
      setEditingBio(false);
    } catch {
      const msg = "Could not update bio. Try again.";
      onError(msg);
      toastError(msg);
    } finally {
      setBioBusy(false);
    }
  };

  const startEditRadius = () => {
    setRadiusDraft(currentRadius);
    setEditingRadius(true);
  };

  const saveRadius = async () => {
    const clamped = clampProServiceRadiusKm(radiusDraft);
    setRadiusBusy(true);
    try {
      const shouldSync = isAppBackendOnline() && Boolean(accessToken);
      if (shouldSync) {
        const err = await backendUpdateProfile(accessToken, {
          serviceRadiusKm: clamped,
        });
        if (err) {
          onError(err);
          toastError(err);
          return;
        }
      }
      const localErr = updateUserProfile?.({
        serviceRadiusKm: clamped,
        skipRemote: shouldSync,
      });
      if (localErr) {
        onError(localErr);
        toastError(localErr);
        return;
      }
      toastSuccess("Service radius updated.");
      setEditingRadius(false);
    } catch {
      const msg = "Could not update service radius. Try again.";
      onError(msg);
      toastError(msg);
    } finally {
      setRadiusBusy(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-ona-card border border-ona-border dark:border-[#333E4F] bg-ona-surface dark:bg-transparent p-3.5 px-4 divide-y divide-ona-border dark:divide-[#18181B]">
      {/* Bio */}
      <div className="min-w-0 pb-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-bold text-ona-muted uppercase tracking-wider">
            Bio
          </p>
          {!editingBio ? (
            <button
              type="button"
              onClick={startEditBio}
              className="border-0 bg-transparent text-[11px] font-semibold text-brand hover:underline cursor-pointer"
            >
              Edit
            </button>
          ) : null}
        </div>

        {editingBio ? (
          <div className="mt-2 space-y-2">
            <BioField
              value={bioDraft}
              onChange={setBioDraft}
              isLight={isLight}
              disabled={bioBusy}
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bioBusy}
                onClick={() => setEditingBio(false)}
                className="rounded-lg border border-ona-border px-3 py-1.5 text-[11px] font-semibold text-ona-muted hover:text-ona-ink disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bioBusy}
                onClick={() => void saveBio()}
                className="rounded-lg border-0 bg-brand px-3.5 py-1.5 text-[11px] font-bold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {bioBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-1 text-xs font-medium text-ona-ink break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
            {userProfile.bio?.trim() || "No bio yet."}
          </p>
        )}
      </div>

      {/* Service Radius */}
      <div className="min-w-0 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-bold text-ona-muted uppercase tracking-wider">
            Service Radius
          </p>
          {!editingRadius ? (
            <button
              type="button"
              onClick={startEditRadius}
              className="border-0 bg-transparent text-[11px] font-semibold text-brand hover:underline cursor-pointer"
            >
              Edit
            </button>
          ) : null}
        </div>

        {editingRadius ? (
          <div className="mt-2 space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {SERVICE_RADIUS_OPTIONS_KM.map((km) => (
                <button
                  key={km}
                  type="button"
                  disabled={radiusBusy}
                  onClick={() => setRadiusDraft(km)}
                  className={cn(
                    "rounded-full border-0 px-3 py-1.5 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50",
                    radiusDraft === km
                      ? "bg-brand text-white"
                      : isLight
                        ? "bg-black/8 text-slate-700 hover:bg-black/12"
                        : "bg-[#1b1b1e] text-white/75 hover:bg-[#27272a]",
                  )}
                >
                  {km} km
                </button>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={radiusBusy}
                onClick={() => setEditingRadius(false)}
                className="rounded-lg border border-ona-border px-3 py-1.5 text-[11px] font-semibold text-ona-muted hover:text-ona-ink disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={radiusBusy}
                onClick={() => void saveRadius()}
                className="rounded-lg border-0 bg-brand px-3.5 py-1.5 text-[11px] font-bold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {radiusBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-1 text-xs font-medium text-ona-ink">
            {currentRadius} km coverage
          </p>
        )}
      </div>
    </div>
  );
}
