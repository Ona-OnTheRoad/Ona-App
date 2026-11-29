"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Camera, ChevronRight, Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AvatarFileInput } from "@/components/profile/shared/avatar-picker";
import type { UserProfile } from "@/lib/types";
import { avatarInitials } from "@/lib/brand";
import { formatProSkill } from "@/lib/pro-service-id";
import { resolveProVerificationBanner } from "@/lib/profile/pro-verification-banner";
import { memberSinceLabel } from "@/lib/profile-system";
import { useApp } from "@/lib/store";
import { toastError, toastSuccess } from "@/lib/toast";

interface ProPersonalInfoCardProps {
  userProfile: UserProfile;
  isLight?: boolean;
  accessToken: string;
  onAvatarUpdated: (url: string) => void;
  onError: (msg: string) => void;
}

export function ProPersonalInfoCard({
  userProfile,
  accessToken,
  onAvatarUpdated,
  onError,
}: ProPersonalInfoCardProps) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const { proLive, setProLive, proServices } = useApp();
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveErr, setLiveErr] = useState<string | null>(null);
  // setProLive returns the reason it refused (not approved yet, no GPS, ...).
  // Swallowing it made the button look dead, so always surface it.
  const toggleLive = async () => {
    setLiveBusy(true);
    setLiveErr(null);
    try {
      const err = await setProLive(!proLive);
      if (err) {
        setLiveErr(err);
        toastError(err);
      } else {
        toastSuccess(!proLive ? "You are now online" : "You are now offline");
      }
    } catch {
      const msg = "Could not update Live status. Check your connection and GPS permission.";
      setLiveErr(msg);
      toastError(msg);
    } finally {
      setLiveBusy(false);
    }
  };
  const avatarUrl = userProfile.avatarUrl?.trim() || undefined;
  const name = userProfile.fullName || "Service Pro";
  const proTrade = formatProSkill(
    userProfile.services?.[0] || proServices?.[0],
  );
  const memberSince = useMemo(
    () =>
      memberSinceLabel(userProfile.registeredAt || new Date().toISOString()),
    [userProfile.registeredAt],
  );

  const g = userProfile.guarantor;
  const banner = resolveProVerificationBanner(userProfile);

  const bannerToneClasses =
    banner?.tone === "red"
      ? "border-red-400/40 bg-red-500/10"
      : "border-amber-300/40 bg-amber-500/10";
  const bannerTitleClasses =
    banner?.tone === "red"
      ? "text-xs font-bold text-red-500"
      : "text-xs font-bold text-brand";

  return (
    <div className="space-y-4 pt-1">
      {/* Tier-aware verification status notice */}
      {banner ? (
        banner.actionable && banner.href ? (
          <button
            type="button"
            onClick={() => router.push(banner.href!)}
            className={`w-full rounded-ona-card border p-3.5 flex items-start gap-3 text-left transition-opacity hover:opacity-90 active:scale-[0.995] cursor-pointer ${bannerToneClasses}`}
          >
            <AlertCircle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                banner.tone === "red" ? "text-red-500" : "text-brand"
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className={bannerTitleClasses}>{banner.title}</p>
              <p className="text-[11px] leading-relaxed text-ona-muted mt-0.5">
                {banner.body}
              </p>
            </div>
            <ChevronRight className="w-4 h-4 shrink-0 mt-0.5 text-ona-muted" />
          </button>
        ) : (
          <div
            className={`rounded-ona-card border p-3.5 flex items-start gap-3 ${bannerToneClasses}`}
          >
            <AlertCircle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                banner.tone === "red" ? "text-red-500" : "text-brand"
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className={bannerTitleClasses}>{banner.title}</p>
              <p className="text-[11px] leading-relaxed text-ona-muted mt-0.5">
                {banner.body}
              </p>
            </div>
          </div>
        )
      ) : null}

      {/* Profile Row with Avatar, Name, Role and Status Pill */}
      <div className="flex items-center justify-between py-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative h-12 w-12 shrink-0">
            <Avatar className="h-full w-full overflow-hidden rounded-full border border-ona-border shadow-sm">
              {avatarUrl ? (
                <AvatarImage
                  src={avatarUrl}
                  alt={name}
                  className="object-cover"
                />
              ) : null}
              <AvatarFallback className="bg-brand text-sm font-bold text-white">
                {avatarInitials(name)}
              </AvatarFallback>
            </Avatar>
            {/* Small yellow badge */}
            <span className="absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-full bg-amber-400 ring-2 ring-ona-bg" />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="absolute -bottom-1 -right-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-brand text-white shadow-sm ring-2 ring-ona-bg transition-all hover:opacity-90 active:scale-95"
              aria-label="Change profile photo"
              title="Change photo"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
            <AvatarFileInput
              fileRef={fileRef}
              accessToken={accessToken}
              onUrl={onAvatarUpdated}
              onError={onError}
            />
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold text-ona-ink leading-tight">
              {name}
            </p>
            <p className="truncate text-xs text-ona-muted font-normal leading-tight mt-0.5">
              Service Pro · {memberSince}
            </p>
          </div>
        </div>

        <div
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border shadow-2xs ${
            proLive
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              proLive ? "bg-emerald-500" : "bg-red-500"
            }`}
          />
          {proLive ? "Online" : "Offline"}
        </div>
      </div>

      {/* 2 Stat Tiles: Experience & Skill */}
      <div className="grid grid-cols-2 gap-1 bg-white dark:bg-transparent">
        <div className="rounded-ona-card bg-[#F3F4F6] dark:bg-transparent p-3 text-center">
          <p className="text-[10px] font-semibold text-ona-muted uppercase tracking-wider">
            Experience
          </p>
          <p className="mt-0.5 text-sm font-bold text-ona-ink">
            {userProfile.yearsExperience
              ? `${userProfile.yearsExperience} years`
              : "3 years"}
          </p>
        </div>

        <div className="rounded-ona-card bg-[#F3F4F6] dark:bg-transparent p-3 text-center">
          <p className="text-[10px] font-semibold text-ona-muted uppercase tracking-wider">
            Skill
          </p>
          <p className="mt-0.5 text-sm font-bold text-ona-ink">{proTrade}</p>
        </div>
      </div>

      {/* Bio Card */}
      <div className="rounded-ona-card border border-ona-border dark:border-[#333E4F] bg-ona-surface dark:bg-transparent p-3.5 px-4 divide-y divide-ona-border dark:divide-[#18181B]">
        <div className="pb-3.5">
          <p className="text-[10px] font-bold text-ona-muted uppercase tracking-wider">
            Bio
          </p>
          <p className="mt-1 text-xs font-medium text-ona-ink">
            {userProfile.bio || "I Love Working on Engine"} 
          </p>
        </div>

        {/* Service Radius Card */}
        <div className="pt-3.5">
          <p className="text-[10px] font-bold text-ona-muted uppercase tracking-wider">
            Service Radius
          </p>
          <p className="mt-1 text-xs font-medium text-ona-ink">
            {userProfile.serviceRadiusKm || 5} km coverage
          </p>
        </div>
      </div>

      <div className="border border-ona-border dark:border-[#18181B]"></div>

      {/* Contact & Security */}
      <div className="rounded-ona-card border border-ona-border dark:border-[#333E4F] bg-ona-surface dark:bg-transparent overflow-hidden">
        <div className="p-3.5 px-4">
          <p className="text-[10px] font-bold text-ona-muted uppercase tracking-wider">
            Contact & Security
          </p>
        </div>

        <div className="flex items-center justify-between p-3.5 px-4">
          <div>
            <p className="text-[11px] text-ona-muted">Phone number</p>
            <p className="text-xs font-semibold text-ona-ink mt-0.5">
              {userProfile.phone || "+234 705 067 6207"}
            </p>
          </div>
          <span className="text-xs font-semibold text-brand hover:opacity-80 cursor-pointer">
            Change
          </span>
        </div>

        <div className="flex items-center justify-between p-3.5 px-4">
          <div>
            <p className="text-[11px] text-ona-muted">Email</p>
            <p className="text-xs font-semibold text-ona-ink mt-0.5">
              {userProfile.email || "lionrepubliktv@gmail.com"}
            </p>
          </div>
          <span className="text-xs font-semibold text-brand hover:opacity-80 cursor-pointer">
            Change
          </span>
        </div>

        <div className="flex items-center justify-between p-3.5 px-4">
          <div>
            <p className="text-[11px] text-ona-muted">Password</p>
            <p className="text-xs font-semibold text-ona-ink mt-0.5">
              ••••••••
            </p>
            <p className="text-[10px] text-ona-muted mt-0.5">
              Last changed recently
            </p>
          </div>
          <span className="text-xs font-semibold text-brand hover:opacity-80 cursor-pointer">
            Change
          </span>
        </div>
      </div>

      <div className="border border-ona-border dark:border-[#18181B]"></div>

      {/* Guarantor */}
      <div className="rounded-ona-card border border-ona-border dark:border-[#333E4F] bg-ona-surface dark:bg-transparent p-4">
        <p className="text-[10px] font-bold text-ona-muted uppercase tracking-wider">
          Guarantor
        </p>
        {g?.fullName || g?.phone ? (
          <div className="mt-1 space-y-0.5">
            <p className="text-xs font-semibold text-ona-ink">
              {g.fullName || "Guarantor"}
              {g.relationship ? (
                <span className="font-normal text-ona-muted">
                  {" · "}
                  {g.relationship}
                </span>
              ) : null}
            </p>
            {g.phone ? (
              <p className="text-[11px] text-ona-muted">{g.phone}</p>
            ) : null}
            {g.occupation || g.address ? (
              <p className="text-[11px] text-ona-muted">
                {[g.occupation, g.address].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-1 text-xs font-medium text-ona-ink">Not set</p>
        )}
      </div>

      {/* Go Online / Go Offline Bottom Button */}
      <div className="pt-2 pb-4">
        <button
          type="button"
          disabled={liveBusy}
          onClick={() => void toggleLive()}
          className={`flex h-12 w-full items-center justify-center rounded-ona-card font-bold text-sm transition active:scale-[0.99] cursor-pointer disabled:opacity-60 ${
            proLive
              ? "border border-brand bg-ona-surface text-brand"
              : "bg-brand hover:bg-[#e85a26] text-white shadow-xs"
          }`}
        >
          {liveBusy ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-label="Updating" />
          ) : proLive ? (
            "Go Offline"
          ) : (
            "Go online"
          )}
        </button>
        {liveErr ? (
          <p role="alert" className="mt-2 text-center text-xs font-medium text-amber-700 dark:text-amber-400">
            {liveErr}
          </p>
        ) : null}
      </div>
    </div>
  );
}
