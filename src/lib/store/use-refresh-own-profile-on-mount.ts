"use client";

import { useEffect } from "react";

/**
 * One-shot GET /api/profile reconcile after auth is ready (home, dashboard,
 * /verify). Avoids painting stale/thin verification banners until a later
 * background boot refresh.
 */
export function useRefreshOwnProfileOnMount(
  isAuthenticated: boolean,
  backendUserId: string | null | undefined,
  refreshOwnProfile: () => Promise<boolean>,
  onSettled?: () => void,
): void {
  useEffect(() => {
    if (!isAuthenticated || !backendUserId) return;
    let cancelled = false;
    void (async () => {
      try {
        await refreshOwnProfile();
      } finally {
        if (!cancelled) onSettled?.();
      }
    })();
    return () => {
      cancelled = true;
    };
    // Intentionally once per auth identity — not when refreshOwnProfile identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount / identity only
  }, [isAuthenticated, backendUserId]);
}
