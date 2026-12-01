import { backendLoadUserProfile } from "@/lib/supabase/app-api";
import type { UserProfile } from "@/lib/types";

const RETRY_DELAY_MS = 250;

async function loadProfile(userId: string): Promise<UserProfile | null> {
  return backendLoadUserProfile(userId, { force: true }).catch(() => null);
}

function withPrimary(
  loaded: UserProfile,
  base: UserProfile,
): UserProfile {
  return {
    ...loaded,
    primaryAccountType:
      loaded.primaryAccountType ||
      base.primaryAccountType ||
      loaded.accountType,
  };
}

/**
 * Replace a thin login/OTP profile with GET /api/profile (verification,
 * gov-ID, face liveness, docs). Retries once after a short delay when the
 * first load fails (session cookie often settles a tick late). Falls back
 * to `base` so login still completes. Keeps primaryAccountType from `base`
 * when the server payload omits it.
 */
export async function hydrateSessionProfile(
  userId: string,
  base: UserProfile,
): Promise<UserProfile> {
  let loaded = await loadProfile(userId);
  if (!loaded) {
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    loaded = await loadProfile(userId);
  }
  if (!loaded) return base;
  return withPrimary(loaded, base);
}
