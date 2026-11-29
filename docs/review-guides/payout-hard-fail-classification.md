# Feature review guide: classify blocked payouts as hard failures, keep the raw provider error, and link the working payments console

## Goal

Reported on 2026-11-29 against job `8213f6eb…` (dev project). The customer paid ₦400 by Flutterwave bank transfer and confirmed the service. The pro saw "Payout processing" with a spinner indefinitely, and the admin "Payment Control Center" showed nothing.

Evidence (read-only DB inspection):

- `payments.escrow_status = pending_settlement`, `meta.payoutRetryCount = 1`, `lastAvailableNgn = 1619.34` against a ₦350 payout: not a funding problem.
- `payout_transfer_ledger` row `failed` with Ona's humanized "Flutterwave blocked Transfer API on this merchant…" text. Flutterwave's raw reply was not stored.
- `releaseToPro` already returned `code: "hard_fail"` for that reply.

Defects:

1. **Hard failures are retried as settlement delays.** `attemptProPayout` checks `isSettlementInsufficientError(transfer.message)` before it looks at `transfer.code`. The humanized "blocked Transfer API" text contains "Available balance", "Ledger" and "not enough", so the check matches and the provider's `hard_fail` code is ignored. `isHardPayoutFailure` doesn't match the humanized text either. Result: the pro stays on the spinner, the payout retries every 10 minutes for 24h against a permanent block, and it stays out of the admin failed queue.
2. **The raw provider error is lost.** Only Ona's rewritten message is stored, so support can't tell an IP-whitelist rejection from transfers not being enabled.
3. **The Payment Control Center is a placeholder.** `/admin/payments/control-center` never fetches data; it has been a stub since it was created. The working console is `/admin/payments/manage`, and nothing in the admin UI links to it.

Agreed plan (approved in conversation, 2026-11-29):

1. `releaseToPro` (`providers.ts`):
   - Return `providerMessage`, the unmodified provider text, on rejections.
   - Classify Flutterwave HTTP 5xx and 429 replies as `pending_settlement`. They are transient, and once the code is authoritative they must not become hard failures.
2. `attemptProPayout` (`payout-settlement.ts`, **protected file, minimal edit**):
   - A new exported pure helper, `classifyTransferFailure(transfer)`, returns `"settlement" | "hard" | "retry"`.
   - `code: "hard_fail"` from the provider wins over the message heuristics. Without a code, behaviour is unchanged.
   - Store `meta.lastProviderError` on every failure branch after a transfer call.
   - No change to amounts, fees, split, references, locks, retry spacing or the retry window.
3. Background recovery (`job-store/recovery.ts`, **protected folder, one-line guard**): `canRecoverReleaseFromJob` returns false for jobs already marked `payout_on_hold`. Otherwise the one-minute deadline sweep (`processJobStateRecoveryBatch`) would re-call the Transfer API for every hard-failed payout until the 144-retry cap. That was already true for invalid-account failures, and would now apply to every blocked transfer. A guard inside `attemptProPayout` was rejected, because admin "Retry" calls it with `force: false` and would stop working for failed payouts.
4. Admin links: the nav entry, the dashboard Revenue tile and the `/admin/payments` redirect point to `/admin/payments/manage`. `/admin/payments/control-center` redirects there for old bookmarks.

Dropped from the original suggestion: aligning the Vercel cron schedule. The 10-minute retry is driven by pg_cron (migrations 067 and 087; see [pg-cron-payout-lockdown](pg-cron-payout-lockdown.md)). The daily Vercel cron is a backstop by design.

## Expected change areas

- `src/lib/server/payments/providers.ts` (`releaseToPro`).
- `src/lib/server/payments/payout-settlement.ts`: the classification and `lastProviderError` only. **Protected (`docs/RULES.md` §10): needs human review before merge.**
- `src/lib/server/jobs/job-store/recovery.ts`: the on-hold guard only. **Protected folder: needs human review before merge.**
- `src/lib/server/payments/__tests__/payout-settlement.test.ts`, `src/lib/server/jobs/__tests__/payout-recover-guard.test.ts`.
- `src/components/admin/admin-shell/nav-groups.ts`, `src/components/admin/care-desk/dashboard-metrics.tsx`, `src/app/admin/payments/page.tsx`, `src/app/admin/payments/control-center/page.tsx`.
- No migration, no fee/split/timer change, no UI copy change on the pro screens. The existing `renderPayoutOnHoldStage` is reused.

## Reviewer procedure

Inspect each acceptance criterion in the paired JSON guide against the exact reviewed commit. Record concrete implementation/test evidence and live evidence separately. Never mark an unrun check passed.

## Boundaries and limitations

- This does not make the payout succeed. The Flutterwave merchant still refuses the transfer, and the cause (IP whitelisting for the local machine's IP versus Transfers via API not enabled) is external. After deploy, the next failed attempt records `lastProviderError`, which settles it.
- Existing stuck rows are not migrated. Job `8213f6eb…` moves to "Payout on hold" on its next attempt (opening the job page or a cron run), once this code runs.
- IP-whitelist rejections stay classified as `pending_settlement` (existing provider behaviour). They are configuration, not settlement, but changing that is out of scope.
- Trade-off of the recovery guard: background sweeps no longer run the "Flutterwave already paid this reference" check for on-hold jobs. That could only matter if a transfer timed out on its final allowed retry and Flutterwave completed it anyway. Admin Retry and Force run the same check before anything else, so it can't double-pay; the job just waits for an admin to open it.
- The manage console keeps its own standalone layout without the admin sidebar. Folding it into `AdminShell` is a separate UI task.

## Remaining work

Code and review:
- Human review of the `job-store/recovery.ts` guard.
- Human review of the protected-file edit and an independent review against the implementation commit.

External and deployment:
- Flutterwave dashboard: check IP whitelisting and Transfers via API for the live merchant. Either whitelist the egress IP in use or run payouts from the deployed host.
- After the fix is live, force-release job `8213f6eb…` from `/admin/payments/manage`, and review the four older `pending_settlement` rows (Available ₦0 at the time).
- Confirm on the dev host that a blocked transfer shows "Payout on hold" and appears in the console's failed queue.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` with the issue state and the same remaining code and external work. In the paired JSON guide, include `remainingWork: { "code": [], "external": [] }`, using explicit verified-none entries when appropriate.
