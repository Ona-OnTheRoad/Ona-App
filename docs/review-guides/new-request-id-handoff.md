# Feature review guide: `/jobs/new` real-id handoff

## Goal

A customer who sends a request from the help flow must always end up watching the real job, so they see the Service Pro accept and every price offer. A search that times out or is cancelled must never leave a live job on the server that the customer cannot see.

Report (dev, 2026-11-30): job `4879ef14` was created, accepted and offered ₦150 by the Pro, but the customer's screen stayed on the optimistic `pending-…` job. It never read the real job. After 3 minutes, the search auto-cancel sent the customer home without cancelling anything on the server, and the Pro kept counting down on a job the customer could no longer see.

Root cause: `useJobBootstrap` only adopted the created job id while the auth snapshot-scope lease (`[userId, role]`) captured at the start of the create was still current. A brief scope change during the 3–4.5 s create (for example, a dual-role account's role settling at boot, or `isAuthenticated` blinking) dropped the id permanently, because `createdNewRef` stops any retry. A scratch test reproduced it.

Agreed plan:

1. Once the server has created the job, always record the `ona-new-job:new` mapping and clear `ona-new-request`. Adopt the real id unless the screen has unmounted or a different user is now signed in. Adoption is not tied to the auth-scope lease.
2. Cancelling or timing out a search that still shows the placeholder must cancel the real job on the server. If the create is still in flight, the cancel is applied as soon as it returns.
3. Add regression tests for both.

## Expected change areas

- `src/components/jobs/job-flow-screen/use-job-bootstrap.ts`: create-and-adopt logic (both the auth-ready and the deferred path).
- `src/lib/jobs/new-request-session.ts` (new): the sessionStorage keys and helpers for the pending request, the created-id mapping and the cancelled flag.
- `src/components/jobs/job-flow/searching-screen.tsx`: `cancelSearch` for `pending-` jobs.
- Tests under `src/components/jobs/job-flow-screen/__tests__/` and `src/components/jobs/job-flow/__tests__/`.

Rules to keep:
- The newest-wins `commitJob` merge and the snapshot read coordination stay unchanged.
- The server remains the authority for job state. The client only sends the existing `CANCEL` transition.
- No URL change mid-search (the existing reason: it suspends the page).

## Reviewer procedure

Check each criterion in [`new-request-id-handoff.json`](new-request-id-handoff.json) against the exact reviewed commit. Record code and test evidence separately from live evidence. Never mark an unrun check as passed.

## Boundaries and limitations

- Out of scope: the home "Open · Service request" card not mentioning a waiting offer, and the legacy `negotiation_status = pending_pro` mapper value.
- The exact trigger of the scope change in the reported run (role settling at boot versus a session refresh) was not proven. The fix covers any trigger.
- A cancel issued while the create is in flight only takes effect if the tab stays open until the create returns (the request lives in that tab's sessionStorage).
- Job `4879ef14` from the report is not repaired by this change. It closes through the normal negotiation expiry.

## Remaining work

Code / tests:
- Re-run `npm run typecheck` and the 6 PGlite test files after `npm install` (the `@electric-sql/pglite` dev dependency is missing locally, which is unrelated to this change).
- Commit, and record the commit as `reviewedCommit`.

External / live:
- Run the two live checks in the JSON guide (two accounts in separate browsers or profiles).
- Not deployed yet.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` with the issue state and the same remaining code and external work. In the paired JSON guide, fill in `remainingWork: { "code": [], "external": [] }`, using explicit verified-none entries where nothing remains.
