import { backendLoadUserProfile } from "@/lib/supabase/app-api";
import type { UserProfile } from "@/lib/types";

/**
 * Replace a thin login/OTP profile with GET /api/profile (verification,
 * gov-ID, face liveness, docs). Falls back to `base` if the load fails so
 * login still completes. Keeps primaryAccountType from `base` when the
 * server payload omits it.
 */
export async function hydrateSessionProfile(
  userId: string,
  base: UserProfile,
): Promise<UserProfile> {
  const loaded = await backendLoadUserProfile(userId, { force: true }).catch(
    () => null,
  );
  if (!loaded) return base;
  return {
    ...loaded,
    primaryAccountType:
      loaded.primaryAccountType ||
      base.primaryAccountType ||
      loaded.accountType,
  };
}
