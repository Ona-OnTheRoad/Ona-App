# Tier 3 selfie capture quality (gaze, eyes, head pose)

## Goal

A production Tier 3 face check failed with Prembly "Face mismatch" at a confidence of 0.00. The NIN lookup itself passed. The owner checked the image Prembly received:

- **Selfie:** 720×1280 JPEG, about 300 KB. Resolution and framing were fine.
- **NIN reference photo:** 350×466, about 14 KB. Small and heavily compressed.
- **What was wrong:** the eyes looked down at the screen and the eyelids were half-lowered; the head was tilted forward; the light on the face was a little flat.

The cause in code is in `use-face-liveness.ts`. The selfie was grabbed about 0.4 s after the last movement challenge passed. That challenge could be "Tilt your head down", "Nod" or "Turn". Nothing checked gaze, eyes or pose before the photo was taken.

**Update, same day (Task 0, top priority).** The owner found that the failures, including one with a good frontal selfie, came back `response_code` "02" at 0.00. Prembly documents "02" as "service not available"; a real mismatch is "01". Prembly's dashboard still labels it "Face mismatch". These failures were provider outages, not capture problems. The capture work is still wanted, but it did not cause them. Task 0 rules:

- **`00`:** passed.
- **`01`:** real mismatch. Guided retake, then manual review after N attempts.
- **`02` and any other code:** temporary service error. Ask the user to try later. Never reject them and never count it as an attempt.
- **Every face check** logs the raw code and Prembly's reference.

Agreed plan: the 2026-12-01 conversation, revised after the owner's image check. Resolution, JPEG quality, crop margin and blur checks are out of scope. Owner decisions:

- Manual review is a server flag and a message only. A Care screen is a follow-up.
- The customer step is renamed "NIN + BVN".
- The camera preview moves to the top of the card.

## Expected change areas

- **New `src/components/profile/face-liveness/capture-quality.ts`:** pure checks on one frame. Each failed check returns its own message.
  - **Face count:** exactly one face. `numFaces` goes from 1 to 2.
  - **Head pose:** pitch, yaw and roll from the facial transform, within small limits.
  - **Eyes open:** the `eyeBlink` blendshape scores and the eye aspect ratio.
  - **Gaze forward:** the `eyeLook*` blendshape scores, plus iris landmarks 468 and 473 when present.
  - **Face in frame:** the face box is inside the frame.
  - **Face brightness:** blocks only a very dark face. A dim or backlit face only gets a hint.
- **New `capture-step.ts`:** the final "Look straight at the camera" step.
  - It runs after the challenges, for Tier 3 (`serverVerify`) only.
  - The photo is taken automatically once every check has passed without a break for `CAPTURE_STABLE_MS`.
  - If the checks don't pass within `CAPTURE_TIMEOUT_MS`, the step stops and names the check that failed most. This does not count toward the local lockout.
- **Client wiring:**
  - `use-face-liveness.ts`: new phase `capture`. Server reply handling moves to `verify-selfie.ts` to keep files at 300 lines or fewer.
  - `types.ts`, `constants.ts`.
  - `use-liveness-boot.ts` and `retry-session.ts`: `numFaces` 2.
- **`face-liveness-view.tsx`:**
  - the camera moves to the top of the card;
  - Tier 3 tips appear before and during capture;
  - a clear message is shown during the capture step;
  - a manual-review state replaces "Try again".
- **Server, Task 0:**
  - `face-fail.ts` `classifyFaceFailure` checks the face response code first: `face_data.response_code`, or the top-level code when there is none.
    - Any code other than 00 or 01 becomes `provider_unavailable`.
    - A face `01` at confidence 5 or less becomes `no_usable_face`; above that it is `match_failed`. Both use guided-retake copy.
    - A top-level `01` with no `face_data` stays a NIN problem (`nin_not_found`), as before.
  - `face-check.ts`: results carry `providerCode` and `reference`. A face code other than 00 never passes.
  - `api/liveness/verify/route.ts`:
    - on an outage or not-configured result: 503 `liveness_unavailable` with try-later copy and `Retry-After: 120`, and the attempt is refunded through `refundLivenessAttempt`;
    - one log line per check, pass or fail (`liveness.provider_passed` / `liveness.provider_failed`), with `providerCode` and `reference`;
    - both values are also written to the audit rows.
  - `guard.ts` `refundLivenessAttempt`; `modules/rate-limit.ts` `rateLimitRefundAsync`, a best-effort decrement that never goes below zero; `structured-logger.ts` allows `providerCode` and `reference`.
- **Server, retake and review:**
  - `api/liveness/verify/route.ts`: counts face failures since the last pass in `liveness_meta.faceFailures`. After `LIVENESS_MANUAL_REVIEW_AFTER` failures (default 3) it sets `liveness_meta.manualReview` to pending. From then on it returns 422 `liveness_manual_review` without calling Prembly.
- **Status display:**
  - new `src/lib/verification-step.ts` (used by `profile-system.ts` and `verification-mark.tsx`): customers see the step labelled "NIN + BVN".
  - A Pro's step counts as done only with `faceLivenessVerified`. Tier 2 approval (`identityVerifiedAt`) no longer completes it.
- **Not touched:**
  - protected files (`docs/RULES.md` §10);
  - migrations (`liveness_meta` is already a server-only JSONB column);
  - Prembly endpoint, mode and confidence threshold;
  - camera resolution and JPEG quality;
  - `visibility_tier` logic.

## Reviewer procedure

Check each requirement in [`selfie-capture-quality.json`](selfie-capture-quality.json) against the exact reviewed commit. Keep code and test evidence apart from device and hosted evidence. Thresholds are estimates until a phone test confirms them. Never mark an unrun check passed.

## Boundaries and limitations

- **Thresholds are estimates.** They have not been tuned on real phones. They are named constants in `constants.ts` so they can be tuned.
- **Head pose uses the facial transform's magnitudes,** as `liveness-head-pose` does. The matrix layout only flips signs.
- **Iris gaze is a secondary signal.** The blendshapes decide first.
- **Brightness is sampled from a small canvas copy** of the video every few frames. It is not a full exposure model.
- **No Care screen yet.** No screen shows or clears `manualReview`. Until a follow-up adds one, Care must clear it in the database, and a flagged Pro cannot retry Tier 3 until then.
- **No automatic server retry on 02.** The Pro is asked to try again in a few minutes. A retry inside the request would rarely outlast Prembly maintenance and would slow every outage response.
- **The refund is best effort.** If Redis fails during the refund, that unit stays spent until the 30-minute window ends. Real mismatches and retakes still spend the budget.
- **Other codes such as 03/04 (wallet) and 05 (invalid request) also count as "unavailable".** That follows the owner's rule. A wallet or balance problem then shows as an outage to the Pro; `providerCode` in the logs tells them apart.
- **No alerting.** Repeated 02s are logged and audited but nothing alerts on them.
- **Customer 360 is not ours to change.** That status on Prembly's dashboard is outside this repo.

## Remaining work

See `remainingWork` in the JSON. In summary:

- **Code:** independent review; a Care screen to view and clear manual review.
- **External:** report the logged 02 references to Prembly; a phone test on dev (gaze down, eyes half-closed and head tilted must all block; a clean frontal pose must capture); a live Prembly pass; setting `LIVENESS_MANUAL_REVIEW_AFTER` if 3 is not wanted.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` when this lands. Keep device and hosted checks pending until someone runs them.
