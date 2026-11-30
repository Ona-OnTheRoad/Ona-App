# Feature review guide: Pro Jobs shows live work + Back → Dashboard

## Goal

Service Pros can reopen pending/live jobs from **Menu → Jobs**, and Back from an active job flow lands on **Dashboard** (where Ongoing already lives), not on a past-only list that hides the job they just left.

Agreed product choice (conversation 2026-11-30): **option 3** — both of:

1. Pro job-flow **Back** → `/dashboard` (not `/jobs`).
2. **`/jobs` includes live + past** (sections), so menu → Jobs is not history-only.

## Expected change areas

- `src/components/jobs/job-flow-screen/use-job-flow-controller.ts` — `goJobsList` for `repair_pro`
- `src/components/jobs-list/use-pro-past-jobs.ts` (or successor hook) — also bucket Ongoing (reuse `ONGOING_STATUSES`)
- `src/components/jobs-list/pro-jobs-page.tsx` — Ongoing section above Past; empty state only when both empty
- Row UI: reuse Dashboard Ongoing patterns (`ongoingStatusLabel`, link to `/jobs/[id]`) where practical
- Tests for Back target and list bucketing
- Page comment on `src/app/(shared)/jobs/page.tsx`

Not in scope: customer `/jobs` (still redirects home); Incoming pairing panel behavior; changing Dashboard sections.

Protected: no fee/timer/RULES changes.

## Reviewer procedure

Inspect each criterion in `pro-jobs-live-and-back.json` against the reviewed commit. Separate code evidence from live evidence.

## Boundaries and limitations

- Incoming pairing statuses stay on Dashboard Incoming / popup; Jobs live section is **Ongoing** (`agreed` → `completed`), same as Dashboard Ongoing.
- Past section stays `PRO_PAST` (finished / cancelled / expired / disputed / …).
- Dual listing (Dashboard Ongoing + Jobs Ongoing) is intentional.

## Remaining work

Code / tests / review: as in JSON after implementation.

External / hosted: Pro smoke — open awaiting-payment job → Back → Dashboard; Menu → Jobs shows that job under Ongoing and opens `/jobs/[id]`.

## Closeout

Keep paired JSON `remainingWork` current. Update `docs/BACKEND_FIXES_STATUS.md` only if tracked as a backend fix item.
