# Feature review guide: Pro Jobs shows live work + Back → Dashboard

## Goal

Service Pros can reopen pending/live jobs from **Menu → Jobs**, and Back from an active job flow lands on **Dashboard** (where Ongoing already lives), not on a past-only list that hides the job they just left.

Agreed product choice (conversation 2026-11-30): **option 3** — both of:

1. Pro job-flow **Back** → `/dashboard` (not `/jobs`).
2. **`/jobs` includes live + past** (sections), so menu → Jobs is not history-only.

Plan approved 2026-12-01 (“Go ahead”).

## Expected change areas

- `src/components/jobs/job-flow-screen/use-job-flow-controller.ts` — `goJobsList` for `repair_pro`
- `src/components/jobs-list/partition-pro-jobs.ts`, `use-pro-jobs-list.ts`, `pro-jobs-page.tsx`
- `src/app/(shared)/jobs/page.tsx` comment
- Tests: `partition-pro-jobs.test.ts`

Not in scope: customer `/jobs`; Incoming on Jobs; Dashboard layout changes; fee/timer RULES.

## Reviewer procedure

Inspect each criterion in `pro-jobs-live-and-back.json` against the reviewed commit. Separate code evidence from live evidence.

## Boundaries and limitations

- Jobs live section = `ONGOING_STATUSES` only (same as Dashboard Ongoing).
- Past = `PRO_PAST`. Incoming pairing stays Dashboard / popup.
- Dual listing on Dashboard and Jobs is intentional.

## Remaining work

See paired JSON `remainingWork`.

## Closeout

Keep JSON current. Update `docs/BACKEND_FIXES_STATUS.md` only if tracked as a backend fix item.
