"use client";

/**
 * Jobs inbox
 * - Service Pro (menu → Jobs): Ongoing (live) + past jobs with detail links.
 *   Incoming pairing stays on Dashboard + popup. Mid-trip / agreed jobs open
 *   at /jobs/[id]; Pro Back from job flow goes to /dashboard.
 * - Motorist: the "My jobs" inbox was removed — /jobs redirects to the
 *   motorist homepage; motorist requests live on /requests and /history.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ProJobsPage } from "@/components/jobs-list/pro-jobs-page";
import { useApp } from "@/lib/store";

export default function JobsInboxPage() {
  const router = useRouter();
  const { theme, accountType, backendUserId } = useApp();
  const isLight = theme === "light";
  const viewer = accountType === "professional" ? "repair_pro" : "motorist";

  // The motorist "My jobs" inbox is removed a motorist landing here goes
  // straight to their homepage; the pro inbox still lives at /jobs.
  useEffect(() => {
    if (viewer === "motorist") router.replace("/");
  }, [viewer, router]);

  if (viewer === "repair_pro") {
    return <ProJobsPage isLight={isLight} backendUserId={backendUserId} />;
  }

  return null;
}
