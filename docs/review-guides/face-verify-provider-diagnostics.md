# Face verify provider diagnostics (Tier 3)

## Goal

Make a Prembly refusal of a Tier 3 face check diagnosable from our own records, and stop telling Pros to "use good light" when the photo was never judged.

Incident (2026-11-29): every Tier 3 attempt on dev.o-n-a.io since 2026-11-26 failed with a top-level Prembly `response_code` `01`, no `face_data` and no confidence. The audit class was `provider_reject`. Attempts run from a local server on 2026-11-28 (07:36–07:52 UTC) got real face verdicts: two passes and `00` mismatches. Cause found by the owner: a Prembly environment variable was missing on the Vercel dev deployment. The app showed the capture tip ("Use good light, face the camera") because `provider_reject` falls through to it, and the audit row did not keep Prembly's error text or the HTTP status. So the cause could not be read from our own data.

Agreed plan: the 2026-11-29 investigation in this conversation. It builds on [`face-verify-failure-ux`](face-verify-failure-ux.md).

## Expected change areas

- `src/lib/server/identity/liveness/face-check.ts`: carry the HTTP status and a sanitized provider message on failure results.
- `src/lib/server/identity/liveness/face-fail.ts`:
  - a sanitizer for provider text: redact digit runs of 6 or more and data/base64 blobs, and cap the length;
  - new `provider_reject` copy without capture advice.
- `src/app/api/liveness/verify/route.ts`:
  - audit `httpStatus` and `providerMessage` on `pro.liveness.failed`;
  - one structured server log line per failure (reason, code, HTTP status, check mode), so Vercel logs show it.
- Tests: `face-check.test.ts` and `liveness/verify/__tests__/route.test.ts`.
- Not touched:
  - client capture, the challenge flow, the attempt budget, or endpoint paths;
  - protected fee/job/timer/payout files (`docs/RULES.md` §10).

## Reviewer procedure

Check each requirement in [`face-verify-provider-diagnostics.json`](face-verify-provider-diagnostics.json) against the exact reviewed commit.
- Record code/test evidence and hosted evidence separately.
- Hosted checks stay pending until someone runs them on the deployment.
- Confirm by test that no audit field or log line can contain the NIN, the selfie or base64 image data.

## Boundaries and limitations

- Keeps the `provider_reject` reason name so old and new audit rows group together; only its user copy changes.
- Does not refund attempts lost to provider or configuration refusals. The attempt budget still counts them. This can be a follow-up if wanted.
- Does not add a config self-check to `/api/health`, and does not alert on repeated refusals.
- Does not change the Prembly endpoint, the mode or the confidence threshold.
- The env fix itself is hosted configuration, outside this diff (H1).

## Remaining work

See the paired JSON `remainingWork`. In summary:

- **Code:** implementation of R1–R5, then an independent review.
- **External:**
  - set the missing Prembly variable on Vercel dev and redeploy;
  - pass a phone smoke test on dev.o-n-a.io;
  - confirm production has the same Prembly variables;
  - confirm a failed attempt's audit row now shows `httpStatus` and `providerMessage`.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` with this incident, the env cause and the same remaining code and external work. Keep H1–H4 pending until they are run.
