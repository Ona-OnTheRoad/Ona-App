/**
 * Send the captured Tier 3 selfie and act on the server's verdict. Only the
 * server's provider result can pass; every refusal lands in a UI state.
 */

import { livenessLog } from "@/lib/liveness/logger";
import { submitLivenessSelfie } from "./submit-selfie";
import type { LivenessPhase } from "./types";

export type VerifyDeps = {
  userId: string | undefined;
  challenges: string[];
  durationMs: number;
  pass: () => void;
  failSession: (reason: string) => void;
  stopCamera: () => void;
  setPhase: (p: LivenessPhase) => void;
  setErr: (s: string | null) => void;
  setFeedback: (s: string) => void;
  setLockMs: (n: number) => void;
  setNinIssue: (b: boolean) => void;
  setManualReview: (b: boolean) => void;
};

export function verifySelfie(selfie: string, d: VerifyDeps): void {
  if (!d.userId) {
    d.setPhase("fail");
    d.setErr("Sign in again to verify your face.");
    return;
  }
  d.setPhase("verifying");
  d.setFeedback("Checking your photo…");
  void submitLivenessSelfie({
    userId: d.userId,
    selfie,
    challenges: d.challenges,
    durationMs: d.durationMs,
  }).then((r) => {
    if (r.ok) return d.pass();
    livenessLog("warn", "server_reject", { countsAsFail: r.countsAsFail });
    if (r.retryAfterSec) {
      // Server attempt budget spent: show a live countdown, like the local lock.
      d.stopCamera();
      d.setLockMs(r.retryAfterSec * 1000);
      d.setPhase("locked");
      return;
    }
    if (r.ninIssue || r.manualReview) {
      // No retry can pass: Tier 2 must be fixed, or Care must review.
      d.stopCamera();
      if (r.ninIssue) d.setNinIssue(true);
      if (r.manualReview) d.setManualReview(true);
      d.setPhase("fail");
      d.setErr(r.message);
      return;
    }
    if (r.countsAsFail) return d.failSession(r.message);
    d.setPhase("fail");
    d.setErr(r.message);
  });
}
