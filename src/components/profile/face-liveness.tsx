"use client";

/**
 * Ona Tier 3 Video Liveness Detection
 * MediaPipe Face Landmarker (live stream only no video file stored).
 * Random challenges · anti-spoof heuristics · 6-fail lockout · copper success.
 *
 * With `serverVerify` (Tier 3) the challenge is only a UX gate. A separate
 * photo step then waits for a level head, open eyes and a gaze at the lens
 * (capture-quality.ts); that frame is sent to /api/liveness/verify and
 * success waits for the server's verdict.
 */

import { useRouter } from "next/navigation";
import { FaceLivenessView } from "./face-liveness/face-liveness-view";
import { useFaceLiveness } from "./face-liveness/use-face-liveness";

export function FaceLiveness({
  isLight,
  onPassed,
  onCancel,
  userKey = "guest",
  userId,
  serverVerify = false,
  onFixNin,
}: {
  isLight: boolean;
  onPassed: () => void;
  onCancel: () => void;
  /** For lockout storage email / backend id */
  userKey?: string;
  /** Backend user id; required when `serverVerify` is set */
  userId?: string;
  /** Tier 3: require a server provider pass before `onPassed` */
  serverVerify?: boolean;
  /** NIN missing/unconfirmed; defaults to opening Tier 2 */
  onFixNin?: () => void;
}) {
  const router = useRouter();
  const live = useFaceLiveness({
    onPassed,
    onCancel,
    userKey,
    userId,
    serverVerify,
  });

  return (
    <FaceLivenessView
      isLight={isLight}
      videoRef={live.videoRef}
      phase={live.phase}
      step={live.step}
      feedback={live.feedback}
      progress={live.progress}
      ready={live.ready}
      modelReady={live.modelReady}
      err={live.err}
      lockMinutes={live.lockMinutes}
      onRetry={live.onRetry}
      onClose={live.cancelAndClose}
      ninIssue={live.ninIssue}
      onFixNin={onFixNin ?? (() => router.push("/verify/tier-2"))}
      showTips={serverVerify}
      hint={live.hint}
      manualReview={live.manualReview}
    />
  );
}
