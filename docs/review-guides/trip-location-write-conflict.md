# Feature review guide: trip location write conflicts

## Goal

During an active trip, both the Service Pro's and the customer's live GPS pings must be saved, even when they arrive at the same moment, so the customer sees the Pro move and gets a real ETA.

Report (dev, 2026-11-30): on trip `ad79ebb8` (`en_route`), every pair of pings ended with one `POST /api/jobs/<id>/location 200` followed by a `409 job_write_conflict`. Both screens push every 45 s from the same start, so the pings stay in step. `pro_location_at` stayed empty for the whole trip.

Root cause: `updateTripPartyLocation` reads the full job and then saves the full row with a `job_version` check (`persist`). It awaits a side-effect write (`recordTravelSample` / `detectCustomerLocationChange`) in between, so each ping takes 2–3 s. When two pings overlap, the second save fails with `JobWriteConflictError`. Nothing re-reads or retries, and the browser ignores the failed response.

Agreed plan:

1. Re-read and re-apply the location after a write conflict, up to 3 attempts (the pattern `placeOffer` already uses). Recompute distance and ETA from the fresh read, so the other party's newest position is used.
2. Run the call-out side effects once, after a successful save, so the read-to-save window is short and a lost attempt has no side effects.
3. Add tests for simultaneous pings.
4. Check whether status changes retry after a ping-caused conflict.

## Expected change areas

- `src/lib/server/jobs/job-store/location.ts`: retry loop, metrics recomputed per attempt, side effects after save.
- `src/app/api/jobs/[id]/location/route.ts`: passes a metrics function instead of distance/ETA computed from its own (possibly stale) read.
- New tests under `src/lib/server/jobs/job-store/__tests__/`.

Rules to keep:
- `persist` and its `job_version` check are unchanged. Every write still goes through the version check, so nothing is overwritten blindly.
- Only a party to the job can push, and the actor is still taken from the session.
- No migration.

## Reviewer procedure

Check each criterion in [`trip-location-write-conflict.json`](trip-location-write-conflict.json) against the exact reviewed commit. Record code and test evidence separately from live evidence. Never mark an unrun check as passed.

## Boundaries and limitations

- **Status changes do not retry (finding for item 4).** `transitionJob` returns the conflict to the user as an error. The `service_requests_bump_job_version` trigger (migration 079) bumps `job_version` on every update, location-only writes included. A ping that lands while a status change is in flight (Start trip, Arrived, Start work, Complete) still makes that status change fail with "Job … changed during this operation; reload and retry." A blanket retry is not safe, because some transitions move money before their final save. This needs its own decision: a migration so location-only updates do not bump `job_version`, or a retry limited to transitions that move no money. It is not part of this change.
- After 3 lost attempts in a row, a ping still returns 409. The next ping, 45 s later, carries the newer position anyway.

## Remaining work

Code / tests:
- Status changes still fail on a conflict caused by a concurrent ping (see Boundaries). Needs a decision: a migration so location-only updates don't bump `job_version`, or a retry limited to transitions that move no money.
- CI on the PR; record `reviewedCommit`.

External / live:
- Live check `live-both-locations` with two accounts.
- Not deployed yet.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` with the issue state and the same remaining code and external work. In the paired JSON guide, fill in `remainingWork: { "code": [], "external": [] }`, using explicit verified-none entries where nothing remains.
