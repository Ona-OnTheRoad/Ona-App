"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  blockedActionMessage,
  isChatClosedForNotification,
  isJobHistoryClosedStatus,
  isNavigationBlocked,
  isReleasePayPendingStatus,
  type AppNotification,
} from "@/lib/notifications/types";
import {
  CONVERSATION_ENDED_MESSAGE,
  isDemoJobOrHref,
  messageThreadIdFromHref,
  readOnlyChatHref,
} from "@/lib/chat-expired";
import { apiGetJob } from "@/lib/jobs/client";

/** Tap handling for a center row: navigate, or show the blocked-action dialog. */
export function useNotificationAction({
  accountType,
  closeCenter,
}: {
  accountType: string | null | undefined;
  closeCenter: () => void;
}) {
  const router = useRouter();
  const [blockMsg, setBlockMsg] = useState<string | null>(null);
  const [viewHref, setViewHref] = useState<string | null>(null);
  // Guard against double-taps while apiGetJob is in flight.
  const inFlight = useRef(false);

  const showBlock = (n: AppNotification, msg: string) => {
    setBlockMsg(msg || CONVERSATION_ENDED_MESSAGE);
    // Closed chat → read-only chat thread.
    const tid = messageThreadIdFromHref(n.href);
    if (tid && !isDemoJobOrHref(n.href, tid)) {
      setViewHref(readOnlyChatHref(String(tid)));
      return;
    }
    // Closed job → read-only request/job summary at /requests/[id].
    // (Using /requests/[id] not /jobs/[id] because useJobAutoClose immediately
    // redirects history-only statuses away from /jobs/[id] back to home.)
    const jid = n.jobId || null;
    if (jid && !isDemoJobOrHref(n.href, jid)) {
      setViewHref(`/requests/${jid}`);
      return;
    }
    setViewHref(null);
  };

  const runAction = async (n: AppNotification) => {
    // markRead is called by NotificationRow.go before runAction; skip the
    // duplicate call here so we don't fire two API requests.
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      // Pro pairing request → dashboard + lower panel only
      if (
        accountType === "professional" &&
        (n.actionType === "accept_request" ||
          (n.category === "requests" &&
            (n.groupKey || "").startsWith("service-request")))
      ) {
        try {
          const { clearJobShown, requestForceIncomingPanel } =
            await import("@/lib/jobs/incoming-popup-timing");
          if (n.jobId) {
            clearJobShown(n.jobId);
            requestForceIncomingPanel(n.jobId);
          }
        } catch {
          /* */
        }
        closeCenter();
        router.replace("/dashboard");
        return;
      }

      // "Payment released" / "Payout released" with jobStatus=released are
      // history-only but should navigate to the read-only job summary directly
      // without hitting the ExpiredDialog — they are purely informational.
      if (
        n.actionType === "view_payment" &&
        n.jobId &&
        !isDemoJobOrHref(n.href, n.jobId) &&
        isJobHistoryClosedStatus(n.jobStatus)
      ) {
        closeCenter();
        router.push(`/requests/${n.jobId}`);
        return;
      }

      // Payments category with no specific job link → payments history page.
      if (
        n.category === "payments" &&
        !n.jobId &&
        n.actionType === "view_payment"
      ) {
        closeCenter();
        router.push(n.href || "/payments/history");
        return;
      }

      if (!n.href && !n.jobId) {
        // Truly informational (no href, no job) — nothing to navigate to.
        return;
      }

      let liveStatus: string | undefined = n.jobStatus || undefined;
      if (n.jobId && !isDemoJobOrHref(n.href, n.jobId)) {
        try {
          const res = await apiGetJob(n.jobId, { source: "notification", trigger: "action" });
          if (res.ok && res.data.job?.status) {
            liveStatus = res.data.job.status;
          }
        } catch {
          /* use cached */
        }
      }

      if (isReleasePayPendingStatus(liveStatus || n.jobStatus)) {
        closeCenter();
        const target =
          n.href && n.href.includes("/jobs/")
            ? n.href
            : n.jobId
              ? `/jobs/${n.jobId}`
              : n.href;
        if (target) router.push(target);
        return;
      }

      if (isNavigationBlocked({ ...n, jobStatus: liveStatus })) {
        showBlock(n, blockedActionMessage(n, liveStatus));
        return;
      }

      if (
        isChatClosedForNotification(n) ||
        isJobHistoryClosedStatus(liveStatus)
      ) {
        showBlock(n, blockedActionMessage(n, liveStatus));
        return;
      }

      if (
        n.href &&
        (n.href.includes("/jobs/") ||
          n.href.includes("/messages/") ||
          n.href.includes("/requests/")) &&
        (/demo/i.test(n.href) || (n.jobId && /demo/i.test(n.jobId)))
      ) {
        showBlock(n, blockedActionMessage(n, liveStatus));
        return;
      }

      if (n.href) {
        closeCenter();
        router.push(n.href);
      }
    } finally {
      // Reset after a short delay so rapid taps on the same row still work
      // after the action completes (e.g. user came back and tapped again).
      setTimeout(() => { inFlight.current = false; }, 800);
    }
  };

  return { runAction, blockMsg, setBlockMsg, viewHref, setViewHref };
}
