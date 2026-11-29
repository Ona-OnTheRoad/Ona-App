import { resolveProVerificationBanner } from "@/lib/profile/pro-verification-banner";
import { profileTheme } from "@/lib/profile-system";
import type { UserProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Tier-aware verification / documents notice on Pro Own Profile. */
export function ProDocsBanner({
  isLight,
  userProfile,
}: {
  isLight: boolean;
  userProfile: UserProfile;
}) {
  const t = profileTheme(isLight);
  const banner = resolveProVerificationBanner(userProfile);
  if (!banner) return null;

  return (
    <div
      className={cn(
        "mb-3 border-b pb-3 text-[12px] font-semibold leading-snug",
        isLight ? "border-black/12" : "border-white/12",
        banner.tone === "red" ? "text-red-500" : "text-[#FF6B35]",
      )}
    >
      <p className="font-black uppercase tracking-wide">{banner.title}</p>
      <p className={cn("mt-0.5 font-medium", t.muted)}>{banner.body}</p>
      {userProfile.certificationFileName &&
      (userProfile.docsStatus === "under_review" ||
        userProfile.docsStatus === "rejected") ? (
        <p className={cn("mt-1 text-[11px]", t.muted)}>
          File: {userProfile.certificationFileName}
        </p>
      ) : null}
    </div>
  );
}
