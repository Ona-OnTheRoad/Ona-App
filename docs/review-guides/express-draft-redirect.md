# Feature review guide: unpaid Express drafts redirect to Express, not browser Back

## Goal

When the job screen loads a job whose `flowStatus` is `express_pending_payment`, `useJobLoad` calls `router.back()` (`src/components/jobs/job-flow-screen/use-job-load.ts`). `docs/ANTI_REGRESSION.md` §3 forbids `router.back()`, and here it fails in practice:

- **Direct link, refresh, new tab, or the installed app reopening on `/jobs/<id>`:** there is no previous entry, so nothing happens. The loader returns `"skipped"` without committing the job, so the customer stays on a loading screen. Polls, realtime and visibility reloads repeat the same no-op.
- **Arrived from outside Ona:** Back leaves the app.
- **Arrived through several screens:** Back lands on whatever came last, not a logical parent.

An unpaid Express draft is booking-session state, not an open request. Plain `/express` already resumes it: `useExpressEntry` calls `/api/requests/open-state`, which returns `expressPending` for the customer's `source = express`, `status = draft` row, and jumps to the payment step.

Proposed plan (awaiting approval, 2026-11-21; destination agreed as option (a), the Express payment screen):

1. `use-job-load.ts`: for an `express_pending_payment` job, replace `router.back()` with `router.replace("/express")` for a customer. For any other role, use `router.replace("/jobs")`; a pro can't normally load an unassigned draft, and this is a safe fallback. `replace` instead of `push`, so the draft URL leaves history and browser Back can't bounce into the redirect again. This matches the existing `router.replace(...)` redirects in the same loader (forbidden, not found). The loader still returns `"skipped"` and never commits the draft.
2. Tests in `src/components/jobs/job-flow-screen/__tests__/`, using the existing `useJobLoad` harness:
   - a customer loading an unpaid Express draft gets `replace("/express")`, never `back()`, and the job is not committed;
   - a professional gets `replace("/jobs")`;
   - a normal job still commits and doesn't redirect.
3. `docs/HANDOFF.md`: remove the `router.back()` item from "Leftover work". Also correct security note 3: the admin unlock signing secret no longer has a production fallback (`signingSecret()` throws in production), but the idle-timeout mismatch is still open (the comment says 30 minutes, `ADMIN_IDLE_TIMEOUT_MS` is 4 hours).
4. `docs/BACKEND_FIXES_STATUS.md` entry.

## Expected change areas

- `src/components/jobs/job-flow-screen/use-job-load.ts` (one branch).
- A new test file next to the existing loader tests.
- `docs/HANDOFF.md`, `docs/BACKEND_FIXES_STATUS.md`.

Unchanged: the Express flow and its resume logic, `/api/requests/open-state`, the job API, and `navigateBack()`. No protected file (`docs/RULES.md` §10): `use-job-load.ts` isn't on the §10 list. Check against the list during review.

## Reviewer procedure

Inspect each acceptance criterion in the paired JSON guide against the exact reviewed commit. Record concrete implementation/test evidence and live evidence separately. Never mark an unrun check passed.

## Boundaries and limitations

- If the customer has no Express draft by the time `/express` loads (for example, it was just cancelled or paid), `/express` shows its normal entry, or the open-request block. That's the existing behaviour of that page.
- Job screens reached from Express notifications after payment are no longer drafts, so they're unaffected.
- Other `router.back()` calls elsewhere in the app, if any, are out of scope. Search for them during review and list any you find.

## Remaining work

To be filled in at handoff.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` with the issue state and the same remaining code and external work. In the paired JSON guide, include `remainingWork: { "code": [], "external": [] }`, using explicit verified-none entries when appropriate.
