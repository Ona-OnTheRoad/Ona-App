# Backend report fixes: status and next work

Updated: 2026-10-07. Issue numbers below refer to the engineer report’s **Suggested order of work**, not GitHub issues. Sources: `reports/Ona-Backend-Engineer-Review.html` §5 and `reports/Ona-Backend-Architecture-Review.html` §15. The reports are static reviews; deployed behavior must be verified separately.

| Issue | Work | Current status |
| --- | --- | --- |
| 1 | Lock down protected client writes and use the transition API | Prior work committed as `08cb5c7`; migration 077 was verified on dev. Current source audit and production rollout evidence remain pending. See [Issue 1 remaining work](review-guides/issue-1-protected-client-writes.md). |
| 2 | Authenticated Flutterwave webhook and shared payment confirmation | Implemented and reviewed on `feat/payment-confirmation`; provider/browser release checks remain. See [Issue 2 remaining work](review-guides/issue-2-payment-confirmation.md) and detailed checks below. |
| 3 | Server scheduler for pairing and negotiation expiry | Independently reviewed on `feat/unattended-deadline-sweeps`; hosted migration, scheduler activation and unattended evidence remain pending. See [Issue 3 guide](review-guides/issue-3-deadline-scheduler.md). |
| 4 | Conditional writes throughout jobs; remove degraded persistence and memory authority | Merged to `dev` in PR #3; automated checks passed and migration 079 applied to the configured Supabase project. Formal code review, isolated migration verification and runtime checks remain pending. See [Issue 4 guide](review-guides/issue-4-job-persistence.md). |
| 5 | Transactional job transitions and pure reads | Merged to `dev` in PR #5; migration 080 was applied to the configured Supabase project. Independent review, unattended worker evidence, operator handling and retention work remain pending. See [Issue 5 guide](review-guides/issue-5-transactional-jobs.md). |
| 6 | Structured logging and error visibility | Merged to `dev` in PR #6; request IDs, JSON server logging, safer 5xx responses, and payment/job API coverage are implemented locally. Tests, typecheck and lint pass; lower-level service coverage and hosted log evidence remain pending. See [Issue 6 guide](review-guides/issue-6-structured-observability.md). |
| 7 | Migration CI, distributed rate limiting and server-only guards | Committed in PR #7 for `dev`; all four CI jobs passed on `30fa6b8`: isolated full-history migration CI, atomic Redis limiter and deployed failure handling, server-only boundaries and shared DTO/helper moves. Local gates are recorded in the [Issue 7 guide](review-guides/issue-7-backend-hygiene.md); all 83 fresh migrations and schema/role assertions pass; real Redis integration, formal review and hosted rollout remain pending. |

## Remaining work ledger

Keep this ledger current for every report issue, including issues whose main code change is merged or described as implemented. “Code” includes unfinished implementation, regression coverage, independent review, migration verification and code-level rollout preparation. “External” includes hosted secrets/configuration, deployment, live service behavior, operational monitoring and ownership. A completed fix is not presented as fully closed while required items remain.

| Issue | Remaining code / review work | Remaining external / operational work |
| --- | --- | --- |
| 1 | Confirm the Issue 1 acceptance criteria and current branch contents against the exact reviewed commit; update this row if code gaps remain. | Production rollout of the Issue 1 migration/change is not established; verify the target environment and record evidence. |
| 2 | Issue 4/5/7 dependencies are tracked separately below; no additional Issue 2 code change is currently identified. | Configure test webhook and retries; complete browser-closed test payment, delayed/outage recovery, browser smoke checks, and historical held-payment review as detailed above. |
| 3 | Complete formal review against a commit; verify migration/permissions on an isolated full schema; review remaining multi-row/manual pairing races and notification durability. | Apply/verify migration in target environment, activate supported minute scheduler with secret, then record no-browser catch-up, overlap/restart, load and alert evidence. |
| 4 | Complete independent writer coverage review, isolated migration reapplication and protected-flow review; any unguarded SQL/direct writer found must be fixed or explicitly deferred. | Migration 079 was applied to the configured Supabase project; verify the intended hosted runtime and record observed CAS conflict behavior. |
| 5 | Finish full-schema migration/role testing, worker lease/restart/concurrency tests, independent review, operator handling and retention design. | Migration 080 was applied to the configured Supabase project; verify the intended hosted worker runtime and record unattended recovery, outage and duplicate-delivery evidence. |
| 6 | Finish lower-level payment/job service logging migration, scoped catch inventory, failure-injection tests and independent review; decide whether remaining service logs are migrated or explicitly deferred. | Verify request ID and JSON log correlation on a non-production host; document platform retention/access and monitoring/alert ownership. Sentry/OpenTelemetry remains a separate decision. |
| 7 | Full 83-file fresh replay/schema-role checks pass in CI run 37746535695; verify actual Redis Lua concurrency/expiry; formal commit/protected-boundary review. Default CI production build and local webpack build pass. | Provision isolated Redis per deployment, verify hosted limits/outages and smoke flows; require the passing CI checks; deploy approved changes and assign outage monitoring ownership. |

Update each row when work is completed, moved, or explicitly deferred; link the evidence or decision in its issue guide. Do not leave “none” implicit.

## Issue 2: completed

- Manual verification, job-read reconciliation, release verification and compatibility/mock entry points share stored-payment validation.
- Live provider success must match the stored provider, exact reference, integer amount, currency and job parties. Client provider hints cannot override the obligation; fractional minor units are rejected.
- Manual verification requires the authenticated payment customer. Bank-transfer clients attach authentication.
- Flutterwave v3 webhook authentication uses a dedicated secret hash and constant-time comparison; the notification triggers independent provider verification.
- Missing rows, early checkout binding and transient provider/database failures request webhook retry. Duplicate confirmation is guarded by conditional persistence.
- Checkout checks its stored intent and binds only the unchanged agreed job. Booking writes only payment/status fields and does not overwrite unrelated job data.
- Regression coverage: 73 payment confirmation/provider/persistence cases. Full validation: 97 files / 1,159 tests passed; typecheck passed; lint had zero errors and 167 existing warnings; diff check passed.

Implementation/setup: [PAYMENT_CONFIRMATION_IMPLEMENTATION.md](PAYMENT_CONFIRMATION_IMPLEMENTATION.md). Original scope: [PAYMENT_CONFIRMATION_PLAN.md](PAYMENT_CONFIRMATION_PLAN.md).

## Issue 2: limitations and work left

### Release verification still required

1. Configure a dedicated test webhook secret and test-account HTTPS endpoint; enable Flutterwave retries. Neither hosted configuration nor deployment was changed by this implementation.
2. Complete a real test-account transfer with the browser closed. Verify durable held escrow and booked job; repeat webhook/manual verification and confirm one booking transition.
3. Exercise delayed/early delivery, invalid authentication, provider outages and check-again recovery against the dev deployment.
4. Perform authenticated browser smoke checks for bank transfer, callback, Call, Chat, Back and negotiation behavior. Mocked tests do not establish deployed behavior.
5. Review historical held rows before treating them as newly validated. Already-funded rows retain the existing trust assumption; this change does not audit them.

### Engineering limits to carry forward

- **No aggregate transaction:** holding payment and booking a job are separate writes. A failed booking can leave held money; retry can repair an agreed job. Cancellation/refund can still race between those writes. Resolve under Issue 5 with a transaction/RPC and explicit terminal-job recovery.
- **Incomplete write coverage:** other job/refund workflows retain unconditional or degraded persistence. Payment-specific conditional writes do not protect the entire aggregate. Resolve under Issue 4.
- **No durable inbox/outbox or reconciliation queue:** provider retries are finite. A crash can lose an optional booking event; permanent mismatches and cancelled/superseded payments need operator review. Add durable processing/recovery before removing repair-on-read under Issue 5, with observability under Issue 6.
- **Reads still mutate:** ordinary job reads can verify payments and repair state. Keep that recovery until an independently scheduled durable reconciler is proven; then make reads pure under Issue 5.
- **Distributed limiter rollout remains:** Issue 7 replaces the process-local browser verification limiter with atomic Redis locally. Real Redis integration and hosted rollout verification remain pending under its guide.
- Shop, Express and wallet remain separate financial lifecycles; this job-escrow work does not establish equivalent confirmation guarantees for them.

## Next: Issue 3 — unattended deadline enforcement

The repository’s `vercel.json` schedules `/api/jobs/pairing-sweep` and `/api/jobs/expire-stale` daily. That does not establish minute-scale unattended enforcement. External/deployed schedules have not been inspected.

Implement in a separate branch/change:

1. Inspect both routes, current deployed scheduler and deployment-plan limits; select an actual supported one-minute scheduler rather than only changing a cron expression.
2. Require a configured server scheduler secret for privileged sweep execution; audit existing client-triggered compatibility behavior before removing it.
3. Preserve shared pairing/negotiation deadlines and all assignment, fee and refund rules. The scheduler invokes existing domain operations; it does not redefine timers.
4. Ensure overlapping executions claim or conditionally update work safely; failed runs remain retryable and report their outcome.
5. Validate with no browser open: pairing progresses and overdue negotiation is handled by server runs. Test missing/incorrect secrets, duplicate/overlapping runs and restart recovery.
6. Document target URL, cadence, secret configuration, failure monitoring and dev evidence. Production scheduler configuration remains a distinct rollout action.

Issue 2’s release checks should be completed before its deployment is described as verified. Issue 3 can be developed independently while those checks remain open.

Issue 3 implementation and rollout details: [deadline scheduler](ISSUE_3_DEADLINE_SCHEDULER.md).

## Issue 4: conditional job persistence

Implementation guide and review criteria: [Issue 4 job persistence](review-guides/issue-4-job-persistence.md).

The merged Issue 4 change adds `service_requests.job_version` and a trigger that increments it on each row update. The shared job-store write compares the version and saves one complete patch; failed storage writes no longer fall back to smaller patches or process memory. Ordinary job reads and lists use durable database results only. Pairing, negotiation, payment confirmation, admin/care updates, and payout finalization use version or expected-state guards. Migration 079 was applied to the configured Supabase project on 2026-10-07; verification confirmed the non-null column, enabled trigger, ledger entry, and zero null versions. Formal review, isolated migration reapplication, and hosted runtime checks remain pending. Cross-table atomicity remains Issue 5.

## Pairing dispatch follow-up (2026-10-19)

The [atomic dispatch review guide](review-guides/pairing-atomic-dispatch.md) tracks a focused Issue 4/5 follow-up: classification can increment job_version after queue insertion but before the assignment CAS, leaving an offered pro unassigned. The implementation uses a transactional, service-role-only migration 081 RPC and bounded candidate reselection on conflicts. This does not close either issue or the scheduler rollout criteria.

Code: focused regression, disposable PostgreSQL concurrency/rollback/permission checks, and repository gates passed (1,476 tests, typecheck, lint with zero errors). Independent human review and full-history Supabase replay remain pending. Configured database: user authorized and applied 078/081 after verifying the 079 trigger. Localhost smoke passed with independent customer/pro HTTP sessions and realtime: assigned -> reserved -> negotiating, then cancellation cleanup. Pairing-sweep returned 200 and released its lease. The local debug polling pause was saved and lifted for testing. External residuals: direct browser visual/click smoke (automation unavailable), deployed-host verification and unattended overdue recovery remain pending. Existing orphan repair, customer-selected-pro creation, initial-create error reporting and other nontransactional pairing transitions remain outside this fix. See the linked guide for evidence and limits.

## Pairing acceptance handoff follow-up (2026-10-19)

The [acceptance handoff review guide](review-guides/pairing-acceptance-handoff.md) records the observed Open version conflict followed by optimistic navigation into labour negotiation. Migration 082 makes reservation plus review state one locked transaction. Automatic/tap Open share an in-flight result and release failed attempts for retry; the card remains until real Confirm success. Labour controls require confirmed negotiation, and Confirm replay preserves its timer. Pairing/negotiation windows and prices are unchanged.

Code evidence: 1,487 tests / 141 files passed, typecheck passed, lint 0 errors / 145 warnings; disposable PostgreSQL contention, rollback, replay and permissions passed. Configured database: 082 applied with server-only execute. Authenticated localhost smoke confirmed one reservation under concurrent Open, negotiation and replay, first NGN 5,000 offer visible to customer, realtime delivery and sweep 200; unpaid test cancelled. Earlier Turbopack-interrupted test cleaned up after restart. Changes remain uncommitted; independent review, rendered browser smoke, full-history Supabase replay and hosted rollout remain pending. Expired requests are not revived. Broader Confirm/decline/payment atomicity and unattended enforcement remain outside this fix.

## Checkout snapshot refresh follow-up (2026-10-19)

The [checkout snapshot review guide](review-guides/checkout-snapshot-refresh.md) tracks payment creation rejecting its own call-out classification update. Checkout now reloads the durable job after preparation and before provider creation, accepts only the same agreed obligation and checkout association, and retains the final version/timestamp conditional bind. Fees, timers and payouts are unchanged; no migration or configuration changes are required.

Code evidence: 1,500 tests / 142 files passed, typecheck passed, lint 0 errors / 145 warnings, diff whitespace check passed. Regression coverage uses mocked provider/database I/O, including cancellation and competing conditional binds; it is not live database contention evidence. Work is uncommitted. Remaining code/review work: independent human review. Remaining external work: authenticated localhost bank-details/reference-binding smoke, deployment and hosted verification. Existing failed intents are not repaired by this change; full provider idempotency and cross-system atomicity remain outside this fix. No real transfer was initiated for verification.

## Job polling recovery follow-up (2026-10-19)

The [job polling review guide](review-guides/job-poll-recovery.md) tracks the repeated immediate reads caused by polling depending on every job snapshot, plus uncaught background read timeouts. Polling now depends on job identity/status, shares its read gate with realtime, coalesces mid-read realtime updates, and skips overlapping interval reads. The shared job loader deduplicates active-job reads and preserves displayed data on failure. Incoming, release and dashboard polling catch read failures and recover on later polls. Existing polling intervals, hidden-tab behavior, browser read timeout, fees and payment timers are unchanged.

Code evidence: 1,520 tests / 145 files passed, typecheck passed, lint 0 errors / 145 warnings, diff whitespace check passed. Work is uncommitted; independent human review remains. No migration/configuration changes are required. External work: authenticated localhost slow-network recovery smoke, deployment and hosted verification pending. Individual Supabase latency, server-side work after client abort and disabled legacy Maps Directions remain unresolved and outside this fix; no claim that the two-minute server delay is resolved.

Verification follow-up: dashboard loading-state cleanup, serialized refresh/data retention and stale-account response guards added after its uncaught timeout was found in runtime logs. Four additional hook regressions passed. Browser inventory has no connected browser; authenticated UI smoke remains unrun. Runtime logs also record a Flutterwave payout rejection requiring IP whitelisting; no transfer was retried and provider configuration remains external.


## Live updates Phase 1 — baseline instrumentation (2026-10-20)

Runtime follow-up: restored the subscription implementation directly in `app-api.ts` after the local forwarding export did not resolve the reported browser error. Removed the extracted module. Error-screen navigation now runs outside its state updater, preserving the five-second countdown. Both subscription tests now exercise the public `app-api` entry point and pass; typecheck and targeted lint pass (existing warnings only). Fresh-browser Turbopack verification remains pending.

The [Phase 1 review guide](review-guides/live-updates-phase1-baseline.md) and [inventory/capture procedure](live-updates/phase1-baseline.md) track measurement before further optimization. Branch `codex/live-updates-baseline-diagnostics` starts at dev `70cbae8`. Default-off, bounded tab-local diagnostics attribute existing job-related reads, retries, refresh triggers, coalescing and subscription lifecycle; optional server-only `JOB_READ_TIMING_ENABLED` exposes fixed auth/aggregate-job-load/callout stage durations on job-detail responses. No uploads, diagnostic timers, body-size scans or personal payload retention. Existing auth, polling intervals/channel ownership and protected fee/job-store/payout code are unchanged.

Code: 1,606 tests / 165 files passed, typecheck passed, lint 0 errors / 139 warnings, server-boundary negative build and whitespace checks passed. The controlled trip fixture makes four HTTP calls with diagnostics off and four with it on, with equal timer counts. This is synthetic instrumentation evidence, not a measured user baseline. Webpack production build passed. Default Turbopack remains unverified here (font network failure, then denied worker-port binding); independent review and default-bundler CI verification pending. Separate diagnostics PR prepared; independent review pending. No migration required; optional server-header opt-in is off by default.

External: representative authenticated captures remain unrun because no browser is connected. Hosted subscription/auth/quotas, individual SQL latency, actual scheduler delivery, final targets/budget and deployment verification remain pending. Phase 1 is not complete; no SLA/cost improvement or existing Maps/provider/latency issue is claimed resolved.

## Live updates Phase 2A — shared job subscriptions (2026-10-20)

Approved scope and criteria: [review guide](review-guides/live-updates-phase2a-shared-subscriptions.md). One tab-local registry shares a job channel per Supabase client/user across existing consumers; keeps per-user filters, local public export, callbacks and idempotent refcount cleanup. Removed generations ignore late events/status; callback failures are isolated. Physical and consumer diagnostic records are separate. Cloud job subscription cleanup explicitly follows authentication, role and user changes. No snapshot coordinator, polling interval, transport, protected pricing/job-store or payment change.

Code: 1,621 tests / 167 files, typecheck, lint (0 errors / 139 existing warnings), server-boundary and whitespace checks passed. Webpack build passed; local Turbopack hit the worker-port permission restriction; CI/default-bundler verification and independent human review pending. Code/test evidence snapshot: `1e100835734e5f19b9fb5a5235941f7323b8446e`; separate feature branch pushed for PR review.

External: authenticated browser subscription/export smoke, multi-consumer navigation/sign-out/account/role switching and reconnect; hosted RLS/subscription behavior; Phase 1 representative baseline and agreed targets remain pending. SDK removal is asynchronous, so a retiring inactive channel may overlap a new channel; stale callbacks are suppressed. No measured latency, cost or scale improvement claim. Remaining Phase 2 snapshot-read coordination/revision strategy is separate work.

## Live updates Phase 2B — coordinated snapshot reads (2026-10-20)

Phase 2A is merged to dev in PR #26 (`448d234`). The approved [Phase 2B guide](review-guides/live-updates-phase2b-coordinated-reads.md) tracks implemented tab-local shared in-flight reads, queued invalidation reconciliation, scoped response/error/redirect guards, strict cloud-list failure/empty handling and existing durable job-row revisions exposed on the lightweight list. Initial loading/seeding, subscription ownership, polling intervals and protected financial/assignment logic are preserved. Implementation is committed in PR #27 for dev; code/test evidence snapshot `085b27c5475c82c025c607d6f7fb03be69fa7d6b`. No migration or hosted configuration was changed.

Code: 172 test files / 1,662 tests, typecheck, lint (0 errors / 139 existing warnings), server-boundary negative build, webpack production build and diff whitespace checks passed. All four GitHub CI jobs passed on `085b27c` ([run 39412908936](https://github.com/Ona-OnTheRoad/Ona-App/actions/runs/39412908936)), including full-history migration replay and the default Turbopack production build. Preview build checks also passed; independent review against a commit remains pending. Related profile/call-out/other-table fields lack a composite revision, so full aggregate stale-response protection is not claimed (R4 remains pending); design that extension separately. Other direct detail readers outside the cloud-store/active-screen slice remain uncoordinated. External: no connected browser surfaces were returned by the CUA inventory; authenticated slow-network/multi-consumer/navigation/account-switch/reconnect smoke, hosted authorization, Phase 1 representative baseline/targets, deployment and verification remain pending. No measured performance, cost or release-completion claim.

## Related Phase 2B follow-up — temporary call-out IDs (2026-10-20)

The [existing review guide](review-guides/live-updates-phase2b-coordinated-reads.md) tracks the reported pending-ID 500. Code/test evidence `ea8d450ccfca6513b9bbc901224902fd2436b9a3` on the same related feature branch: the call-out hook skips non-UUID optimistic/malformed IDs, fetched quotes are job-scoped, retired failed reads cannot restart polling, and the authenticated route rejects invalid IDs with 400 before database access. Valid-ID quote retries, ownership/auth checks and fee calculations are preserved. No migration or protected fee/job-store changes.

Local code gates: 174 files / 1,685 tests, typecheck, lint (0 errors / 139 existing warnings), and whitespace checks pass. CI/build evidence is tracked by the follow-up PR checks; it must pass before merge. Remaining code: independent review against a commit. External: authenticated pending-to-real browser smoke, hosted/deployment acceptance and the earlier Phase 1/2 residuals remain pending; a fresh browser inventory returned no connected surfaces. This fixes the temporary-ID request leak, not full aggregate revision ordering.


PR/browser follow-up (2026-10-20): [PR #29](https://github.com/Ona-OnTheRoad/Ona-App/pull/29) opened against dev with code evidence `ea8d450` and review evidence `99c9881`, and squash-merged to dev as `5ddaf5e`. All four jobs pass on `99c9881` in [CI run 39469590205](https://github.com/Ona-OnTheRoad/Ona-App/actions/runs/39469590205): tests, lint/typecheck, full-history migration replay and default production build with server boundaries. Vercel and Netlify previews pass. In-app browser is connected. User-authorized customer login/home/history, customer signout then repair-pro login/dashboard/jobs and closed-job detail render passed on localhost; detail Back returned to pro Jobs. Customer home reported a location timeout; listed pro jobs were closed, and existing pending payout was left untouched. Pending-to-real new requests, active negotiation/realtime, slow-network/reconnect/multi-consumer captures and hosted acceptance remain pending. Development route compilation delays are not performance measurements; no representative baseline or C1–C3 browser completion is claimed. No account identifiers or OTPs retained in evidence.

## Live updates Phase 3 — adaptive recovery polling (2026-10-20)

Approved scope and criteria: [Phase 3 review guide](review-guides/live-updates-phase3-adaptive-polling.md) on branch `backend/live-updates-phase3-adaptive-polling` starting at dev `5ddaf5e`. Shared job subscriptions expose `connecting`, `connected`, `reconnecting`, and `failed` states across consumers while keeping the public `backendSubscribeJobs` export backward-compatible. Active job polling (`use-job-poll.ts`) uses fast baseline cadences before `SUBSCRIBED` or when degraded/offline (`1s` pairing, `8s` negotiation/searching/agreed, `15s` active/completed, `45s` released/satisfied, `60s` terminal) and shifts to slower safety reconciliation cadences once `SUBSCRIBED` and online (`10s` pairing, `30s` negotiation/searching/agreed, `45s` active/completed, `120s` released/satisfied, `180s` terminal). Consecutive read failures apply bounded exponential backoff with jitter (`adaptive-poll.ts`) without overlapping in-flight reads, resetting upon recovery. Subscription reconnects, mid-initial-fetch `SUBSCRIBED` readiness, browser `online`, and tab `visibilitychange` trigger coordinated reconciliation reads. Redundant 20s negotiation `setInterval` in `use-job-guards.ts` was removed while retaining `focus` reconciliation. Visual countdowns (`useExactCountdown`), Repair Pro incoming card rules (`ANTI_REGRESSION.md` §10–11), and protected files (`RULES.md` §10) are unchanged.

Code: 175 test files / 1,717 tests, `npm run typecheck`, `npm run lint` (0 errors), and `git diff --check` pass (code/test evidence commit `35e09cb7ab90b75af1e2034c52e6c3dbfc4e86c8`, merged to dev in [PR #30](https://github.com/Ona-OnTheRoad/Ona-App/pull/30) as `cce0520`). Independent human review against the implementation commit remains pending. External: authenticated browser reconnect/offline/online smoke, Phase 1 representative baseline captures/targets, and hosted deployment verification remain pending.

## Live updates Phase 2B `R4` follow-up — composite field-group merge (2026-10-20)

Tracked in [Phase 2B review guide](review-guides/live-updates-phase2b-coordinated-reads.md) on branch `backend/live-updates-phase2b-composite-merge` starting at dev `cce0520` and merged to dev in [PR #31](https://github.com/Ona-OnTheRoad/Ona-App/pull/31) as `54b083e`. Adds deterministic field-group reconciliation (`pickMoreAuthoritativeCalloutQuote`, `mergeJobRelatedFields`, and `reconcileJobSnapshot` in `src/lib/jobs/snapshot-reads.ts`) and integrates it into `use-job-bootstrap.ts`, `use-job-load.ts`, and `use-cloud-jobs.ts`. Call-out quotes are validated for party/trade compatibility and ordered monotonically by status finality and timestamps so unhydrated or `PENDING` responses never regress a settled quote for the same job/pro. Hydrated contact and vehicle fields (`motoristPhone`, `motoristPhoto`, `motoristVehicle`, `motoristName`, `repairProPhone`, `repairProPhoto`, `repairProName`) survive unhydrated mutation/read responses for the same `motoristId`/`repairProId` and clear/replace immediately on pro reassignment. Equal-version in-flight reads enrich `current` with newly hydrated fields without overwriting intervening core commits. Criterion `R4` is now `pass` in code/test verification (175 test files / 1,722 tests, `npm run typecheck`, 0-error `npm run lint`, and `git diff --check` on commit `5fa9cc0a77be30537f62cd26eb4c2bc4566d6346`); independent human review and live browser/hosted checks remain separate.

## Live updates Phase 4 — reduce browser-triggered maintenance safely (2026-10-21)

Approved scope and criteria: [Phase 4 review guide](review-guides/live-updates-phase4-maintenance-reduction.md) on branch `backend/live-updates-phase4-maintenance-reduction` starting at dev `54b083e`. Shared client maintenance coordinator (`src/lib/jobs/maintenance-coordinator.ts`) coalesces concurrent in-flight `apiExpireStaleBookedJobs` and `apiPairingSweep` calls and enforces routine (`120s` `expire-stale`, `5s` `pairing-sweep`) and urgent (`45s` `expire-stale`) cooldowns across hooks and browser tabs via `localStorage`, recording `coalesced` and `skipped` diagnostics. Blocking `await apiExpireStaleBookedJobs(...)` calls before `apiListJobs` were removed from customer `/requests` and pro past-jobs history loads, and `useReleasePayGate`'s 2-minute sweep now runs non-blockingly. `useJobSweep` skips terminal jobs without pending settlement, does not re-fire immediate sweeps on non-overdue status transitions, and triggers immediate sweeps only when `pendingPayout` or an overdue deadline is present. Server-side `maintenance-runner.ts` coalesces concurrent in-flight executions and enforces per-family minimum intervals on browser-triggered `/api/jobs/expire-stale` (`30s` for `jobDeadlines`, `unaccepted`, `pairing`, `scheduledDispatch`; `60s` for `zombies`, `payoutRetry`) while allowing scheduler-authenticated requests (`hasSchedulerSecret`) to bypass browser throttling. `SweepBusyError` in `/api/jobs/pairing-sweep` and `/api/jobs/expire-stale` resolves cleanly without false 500/503 errors while `/api/jobs/deadline-sweep` retains `503` scheduler retry semantics. Protected files (`docs/RULES.md` §10) and product deadlines remain untouched.

Code: 178 test files / 1,733 tests, `npm run typecheck`, `npm run lint` (0 errors), and `git diff --check` pass. Independent human review against the implementation commit remains pending. External: authenticated multi-tab browser maintenance capture (`L1`), hosted `/api/jobs/deadline-sweep` activation and unattended catch-up verification (`L2`), and Phase 1 representative baseline captures/targets remain pending.

## Notification push retry enqueue (2026-11-04)

Approved scope: [review guide](review-guides/notification-push-retry-enqueue.md). `enqueueNotificationDelivery` existed but `sendPushToUser` never called it, so the notification-retry cron had nothing useful to process. Transient zero-send push failures now enqueue; prefs / no subscriptions / 404·410 / `noEnqueue` skip the queue.

Code: `webpush.ts` + unit tests. Independent review pending. External: confirm `/api/cron/notification-retry` is scheduled with secret on the target host.

## Conversations request_id uniqueness (2026-11-04)

Approved scope: [review guide](review-guides/conversations-request-id-unique.md). Concurrent `/api/conversations/ensure` could insert two threads for one job because `request_id` was not unique. Migration `083` dedupes (keep oldest, reassign messages) and adds partial unique index `conversations_request_id_uidx`; ensure recovers from insert `23505` by re-selecting the winner.

Code: migration + ensure route + unit tests. Independent review pending. External: apply/verify migration 083 on target Supabase.

## Messages read membership (2026-11-04)

Approved scope: [review guide](review-guides/messages-read-membership.md). `POST /api/messages/read` used service role without checking conversation membership. Route now loads the conversation and requires `auth.userId` to be `motorist_id` or `repair_pro_id` (same as send); unknown conversation → 404.

Code: read route + `src/app/api/messages/__tests__/read.test.ts`. Independent review pending. External: none beyond deploying the API route.

## Chat message Web Push (2026-11-04)

Approved scope: [review guide](review-guides/chat-message-web-push.md). Always call `sendPushToUser` after chat in-app notify; OS `tag: msg-{conversationId}` (one tray item); `priority: "high"` / `category: "messages"` (prefs still gated; no quiet-hours suppression on the push path). Push failures do not fail message send.

Code: send + notify routes; send unit tests. Independent review pending. External: VAPID + two-device background smoke pending.

## Chat typing channel (2026-11-04)

Approved scope: [review guide](review-guides/chat-typing-channel.md). `useTypingChannel` joined `om-typing:{id}-{random}`, so peers never shared a Realtime broadcast topic and typing indicators never appeared. Topic is now stable `om-typing:{conversationId}`; `self:false` and `userId` filtering unchanged.

Code: `src/components/messages/__tests__/use-typing-channel.test.tsx`. Independent human review and commit recording pending. External: two-browser live typing smoke pending.

## Chat message notification dedupe (2026-11-01)

Approved scope: [review guide](review-guides/chat-message-notification-dedupe.md). `POST /api/messages/send` used `groupKey: msg-{conversationId}`, so `insertNotification` skipped every alert after the first message in a thread. Keys are now `msg-{conversationId}-{message.id}`; unused `/api/messages/notify` aligned with optional `messageId` (UUID fallback). `insertNotification` skip-if-exists unchanged for payout/job keys.

Code: `src/app/api/messages/__tests__/send.test.ts` — 8 passed. Independent human review and commit recording pending. External: two-party live smoke (subsequent toasts/center rows) pending.

## Signup: no email recovery / single attach route (2026-11-08)

Approved scope: [review guide](review-guides/signup-no-email-recovery.md). Unsigned `POST /api/auth/signup` no longer password-recovers an existing email into dual-role or profile overwrite; Auth “already registered” always returns `409 email_exists`. Dual-role remains only via signed-in `access_token` attach. Same-role attach returns `409 role_exists`. Phone uniqueness exempts only the attach user id (same-email bypass removed). FakeQuery `.not(col,'is',null)` aligned with PostgREST for unit phone checks.

Code: `src/app/api/auth/signup/__tests__/route.test.ts` — 6 passed. External: R10 live QA pending. Commit/review recording pending.

## Signup dual-role attach — service client signed in as user (2026-10-24)

Approved scope and criteria: [review guide](review-guides/signup-dual-role-service-client.md) on branch `fix/signup-dual-role-service-client` starting at dev `7517674`. `POST /api/auth/signup` called `signInWithPassword` on its `createServiceSupabase()` client; supabase-js then sent the user's JWT on later queries, so after migration 077 a signed-in motorist adding Repair Pro (and the signed-out existing-email recovery path) failed with `permission denied for table profiles`. Password checks and the browser session now use a throwaway anon client (`passwordClient()`), so every write stays `service_role`. Migration 077 grants, policies and triggers are unchanged. Side effect: `runIdentitySync`, `detectMergeCandidatesForUser` and the success `signup_events` row on these paths now run as service role instead of as the user.

Code: new `src/app/api/auth/signup/__tests__/route.test.ts` (4 tests; 3 failed before the fix), 193 test files / 1,801 tests, `tsc --noEmit`, and `eslint` (0 errors; 148 warnings, none in changed files) pass. Independent human review against the implementation commit remains pending. Code follow-up: `src/app/api/security/action/route.ts` (change password) and `src/app/api/admin/auth/login/route.ts` also sign in on the service client. Merged to dev in PR #46 (`8b98687`). Live: QA validated R1 (signed-in motorist completes pro attach) and R3 (motorist side kept) after merge, reported 2026-10-25. External: R6 (read-only `scripts/verify/client-write-lockdown-hosted.sql` on the deployed database; the local `client-write-lockdown.sql` fixture passes but must never run on Supabase) and R7 (`signup_events` success row) remain pending.

## Identity hardening batch 1 — OTP delivery and ID lookup (2026-11-13)

Approved scope: [review guide](review-guides/otp-and-id-lookup-hardening.md) on branch `fix/otp-and-id-lookup-hardening` (tracking items ONA-ID-101, 203, 205). Demo OTP is now opt-in in production (`OTP_DEMO_MODE` or `NEXT_PUBLIC_OTP_DEMO_MODE` exactly `true`). `POST /api/auth/otp/send` delivers before it stores: a failed send returns `502 otp_delivery_failed` and no provider with no demo mode returns `503 otp_delivery_unavailable`, with nothing written to `phone_otps`. Email OTP goes through the existing Resend helper when configured. `/api/verify/nin` and `/api/verify/bvn` fail closed (503) in production without a provider key and are rate limited per IP (20 per 10 minutes per kind).

Code: `src/lib/auth/__tests__/demo-otp.test.ts`, `src/app/api/auth/otp/send/__tests__/route.test.ts`, `src/app/api/verify/__tests__/id-lookup-routes.test.ts`, `src/lib/server/__tests__/prembly.test.ts`. Independent review pending. Code follow-up: the contact-change flow (`security-store.ts`, `/api/security/action`) still generates its own codes and was not given the deliver-or-fail treatment. External: before merge set `OTP_DEMO_MODE=true` explicitly on the host unless live SMS and email delivery are confirmed; set the SMS, Resend and ID provider keys; live QA of real code delivery, demo-code rejection and NIN/BVN lookup is pending.

## Identity hardening batch 2 — server-side ID verification (2026-11-13)

Approved scope: [review guide](review-guides/server-side-id-verification.md) on branch `feat/server-side-id-verification`, stacked on batch 1 (tracking items ONA-ID-203, 205). `POST /api/auth/signup` now looks a supplied NIN/BVN up on the server before the account is created (`422 id_verification_failed`, `503 id_verification_unavailable`) and keeps the outcome in `gov_id_meta.idLookup` (status, provider, mode, reference, matched name, name match, time; never the number). Motorist `nin_verified` / `bvn_verified` / `identity_verified_at` no longer come from number length, and the response reports the stored flags. `pro-id` and `customer-id` record the same lookup at ID submission without blocking it. The onboarding BVN step (`kind: "nin"`) now writes the BVN fields only. The BVN/NIN holder name is compared with the profile name and the payout bank account name; `id_lookup.name_mismatch` is in the admin pro-review and customer-review rows. A lookup never sets a verified flag: that stays a Care decision. No payout code changed.

Code: `src/lib/server/identity/__tests__/{name-match,id-lookup}.test.ts`, `src/app/api/auth/signup/__tests__/route.test.ts`, `src/app/api/verify/__tests__/id-submission-lookup.test.ts`. Independent review pending. Code follow-up: render `id_lookup` in the admin verification screens; decide whether a name mismatch should stop Care approval from setting `bvn_verified`; one-off cleanup of motorist rows whose flags were set from number length; `gov_id` submissions still store any primary ID in the `nin_*` columns. External: ID provider key on the host (signup with a NIN/BVN returns 503 without it); live QA pending.

## Identity hardening batch 3 — SMS failover and NIN cache (2026-11-13)

Approved scope: [review guide](review-guides/otp-failover-and-nin-cache.md) on branch `feat/otp-failover-and-nin-cache`, stacked on batches 1 and 2 (tracking items ONA-ID-101, 203). SMS now goes through `src/lib/server/sms/`: a provider interface, an ordered list (`SMS_PROVIDER_ORDER`, default `africastalking,termii`) and failover to the next configured provider on any failed send. Termii is the second adapter and is off until `TERMII_API_KEY`, `TERMII_SENDER_ID` and `TERMII_BASE_URL` are set. Phone OTP and queued SMS notifications use it. A live NIN confirmation is cached in `id_lookup_cache` (migration `084`) under an HMAC of the number and is returned, marked `cached`, only when the provider cannot answer; entries expire after `ID_LOOKUP_CACHE_TTL_DAYS` (default 30).

Code: `src/lib/server/sms/__tests__/send.test.ts`, `src/lib/server/identity/__tests__/nin-cache.test.ts`, updated `src/app/api/auth/otp/send/__tests__/route.test.ts`. Independent review pending. Code follow-up: no circuit breaker (each send tries the first provider first); BVN lookups are not cached; `/api/security/action` and the contact-change flow do not use the failover. External: apply migration `084` on the target Supabase (until then the cache is silently off); create the Termii account and approved sender ID and set its variables; the Termii adapter has not been run against the live API; live QA of failover and of the cache during a simulated outage is pending.

## Signup route split (2026-11-13)

Approved scope: [review guide](review-guides/signup-route-split.md) on branch `refactor/signup-route-split`, stacked on identity batch 2. `src/app/api/auth/signup/route.ts` went from 1,222 lines to 181; its sections moved unchanged, in the same order, into ten modules under `src/lib/server/signup/`, each under 300 lines. No behaviour change is intended.

Code: the 11 existing signup route tests pass with no edit to the test file; a scripted line comparison of the old file against the new modules found only wrapper and export differences. Independent review pending. Code follow-up: add route tests for the untested signup paths; `admin/pro-review/route.ts`, `admin/customer-review/route.ts` and `identity-sync.ts` are still over the limit. External: live QA of customer signup, Repair Pro signup and dual-role attach is pending.

## Signup preflight hardening (2026-11-13)

Approved scope: [review guide](review-guides/signup-preflight-hardening.md) on branch `fix/signup-preflight-hardening`. Closes the three signup findings left during the route split. Phone uniqueness keeps the `findPhoneOwners` path already on `dev` (no 500-row scan). Dual-role attach rebinds a mismatched submitted email to the session email (or `403 identity_mismatch` when `keepOtherRole` is false). Success `profile` / `extras` (including `phoneVerified`) are built once with a consistent `primaryService` fallback.

Code: signup route tests for variant phone collision, email rebind and identity mismatch. Independent review pending. Code follow-up: none for these three findings when local checks pass. External: live QA of phone collision and dual-role attach email paths.

## Demo OTP follows its flag, with a dev fallback (2026-11-20, extended 2026-11-21)

Approved scope: [review guide](review-guides/demo-otp-flag.md) on branch `fix/demo-otp-flag` from dev `0f3a2ed` (first commit `58d0bc0`). `isDemoOtpAllowed()` obeys `OTP_DEMO_MODE` / `NEXT_PUBLIC_OTP_DEMO_MODE` whenever either is set, in every environment; only with both unset does `NODE_ENV` decide. New `isDemoFallbackAllowed()`: when a real send fails or there is no provider, `336699` is stored instead always outside production (even with the flag `false`), on a hosted build only while the flag is on, and never on a hosted build for signup, bank change or contact change. Used by login send, `planOtpDelivery`, signup send, change-bank and change-contact send-code. Production results are unchanged. Every failed real delivery is logged with the provider error (login log redacts the target and digit runs), including when the demo code is stored instead.

Code: `src/lib/auth/__tests__/demo-otp.test.ts`, `src/app/api/auth/otp/send/__tests__/route.test.ts`, `src/app/api/auth/otp/signup/__tests__/signup-otp.test.ts`, `src/app/api/security/__tests__/change-bank-journey.test.ts`, `src/app/api/security/__tests__/change-contact-journey.test.ts`. The tests for new behaviour fail on the previous code. 275 test files / 2,725 tests and `tsc --noEmit` pass; `eslint` has 0 errors and 142 warnings, none in changed files. Independent review pending. Code follow-up: none identified. External: live check on a local `next dev` run with both flags `false` (the 2026-11-20 run returned 502 and logged `africastalking: SMS HTTP 401` before the fallback existed; the fallback path is not yet seen live); hosted staging that needs the demo code keeps both flags `true`, live production leaves them unset.

## Idempotent-ops ledger retention (2026-11-21)

Approved scope: [review guide](review-guides/prune-idempotent-ops.md) on branch `fix/prune-idempotent-ops`. Nothing deleted rows from `idempotent_ops` (migration 064), so each OTP send added a row forever. A daily cron, `/api/cron/prune-idempotent-ops` at 00:20 UTC, deletes rows older than 7 days, any status. That's well past the 48-hour client op-key lifetime, so no row a client can still replay or verify is removed. Auth uses `hasSchedulerSecret()` (header only, fails closed). No migration.

Code: unit tests for the prune query and for the retention outlasting the client TTL, plus route tests for auth, `no_db` and delete failure. Independent review pending. Code follow-up: none. The `notification-retry` / `egress-ip` cron auth gap noted here was fixed in PR #107 (see [Cron routes fail closed](#cron-routes-fail-closed-2026-11-21)). External: after deploy, confirm the Vercel cron runs and no rows older than about 8 days remain.

## Cron routes fail closed (2026-11-21)

Approved scope: [review guide](review-guides/cron-auth-fail-closed.md) on branch `fix/cron-auth-fail-closed`. Six routes had their own weaker copy of the scheduler check: `security/cashout/verify`, `payments/payout-retry`, `cron/egress-ip`, `cron/notification-retry`, `cron/analytics-rollup` and `cron/purge-accounts`. With no secret configured, cashout verify, notification retry and analytics rollup were open to anyone. Payout retry and egress-ip accepted a spoofable `vercel-cron` User-Agent. Five of them accepted `?secret=`. All six now use `hasSchedulerSecret()`: header only, constant-time, 401 when no secret is set. Payout retry keeps its admin `escrow_release` path. Behaviour after auth is unchanged. No migration.

Code: per-route tests (shared cases in `src/test-utils/scheduler-auth-cases.ts`) for refused, accepted and admin paths. Independent review pending. External: confirm `CRON_SECRET` on every host that runs crons, that the pg_cron `payout_retry_secret` equals a host cron secret, and that external schedulers (cron-job.org) send the secret in a header. Then confirm each cron still returns 200 and an unauthenticated call returns 401.

## pg_cron payout-retry lockdown (2026-11-21)

Approved scope: [review guide](review-guides/pg-cron-payout-lockdown.md) on branch `fix/pg-cron-payout-lockdown`. Migration `087` fixes three defects in `067`:
- `set_cron_secret`, `install_payout_retry_cron` and `payout_retry_cron_status` were `security definer` and callable with the anon key. They are now service_role only.
- The job passed its Bearer token to `net.http_post` by position, into `params`, so it sent no `Authorization` header and put the secret in the URL. It now passes `headers :=` by name.
- The host was hard-coded to `336699.vercel.app`. It now comes from `ona_cron_config.payout_retry_url` (https origin only), read on every run.

The old job is unscheduled on migrate and reinstalled only once both the URL and the secret are seeded. Setup steps are in `docs/VERCEL_DEPLOY.md`.

Code: migration CI assertions for privileges, the pg_net argument order, URL validation, install reasons and the stored command. Local run on Postgres 16 with stub `cron`/`net` schemas matching the real signatures. Independent review pending. External: apply 087 to the dev project, enable pg_cron and pg_net, seed `payout_retry_secret` (= `CRON_SECRET`) and `payout_retry_url=https://ona-dev-app.vercel.app`, install, and confirm `net._http_response` shows 200 and that the anon key is refused.


## Tier 3 liveness server authority (2026-11-23)

Approved scope: [review guide](review-guides/liveness-server-authority.md) on branch `fix/liveness-server-authority`. Any signed-in client could set `face_liveness_verified`, and through it Tier 3 search reach, through `/api/liveness/verify` (`passed: true`), `/api/profile/update` (`faceLivenessVerified`) or `/api/artisan/profile` (`livenessPassedAt`). The two profile routes no longer accept those fields. `/api/liveness/verify` now needs a selfie, applies a per-user and per-IP attempt budget (fails closed), and sets Tier 3 only after a server Prembly face check (NIN + face by default; `PREMBLY_FACE_MODE=liveness` for the image-only check). It stores the selfie and the `liveness_meta` evidence in the same write and fails closed in production without a key. Migration `088` adds `liveness_meta` and tags pre-088 self-attested rows `legacy_self_attested`. Those rows are grandfathered, not cleared (product decision).

Code: route tests for the three forge paths (each fails on the old code), provider success, rejection, outage and not-configured cases, NIN required, and the rate limit. Unit tests cover the face client, selfie validation and evidence. Independent review pending. Remaining: a Care UI for the selfie, evidence and legacy flag; client-writable `govIdMeta` on `/api/artisan/profile` (separate fix); re-liveness (ONA-ID-305). External: 088 applied to the dev project `halsdbcilmskdanrckvn` on 2026-11-23 (0 legacy rows); production pending. Still to do: a live Prembly face check on the tenant to confirm path and response, a camera smoke test on a phone, and Care review of any legacy rows.

## Face verify failure UX (2026-11-28)

Approved scope: [review guide](review-guides/face-verify-failure-ux.md). PM report: Pros saw a generic “use good light” tip after Prembly rejections (Attempt N of 6) even in good light. Phase 1 (no Pro id available for ops diagnosis): classify Prembly failures (`match_failed` / `capture_quality` / `low_confidence` / …), return honest user copy, audit `reason` + `confidence` without NIN/image, harden nested `face_data` parsing, raise camera/selfie capture toward 1280px / JPEG 0.92.

Code: face-check + face-fail unit tests; verify route tests for mismatch vs capture copy and audit fields; capture-quality constants test. Independent review pending. External: Phase 0 diagnosis when a Pro id is available; live Prembly + phone camera smoke; production 088 if still pending.

## Face verify provider diagnostics (2026-11-29)

Approved scope: [review guide](review-guides/face-verify-provider-diagnostics.md). Incident: every Tier 3 attempt on dev.o-n-a.io from 2026-11-26 was refused by Prembly. Each had a top-level `response_code` `01`, no `face_data` and no confidence, and was classed `provider_reject` in the audit. Attempts from a local server on 2026-11-28 got real verdicts (passes and `00` mismatches). Owner found a Prembly environment variable missing on the Vercel dev deployment; the variable name is still to be recorded. Pros saw the "use good light" tip, and the audit row lacked Prembly's text and the HTTP status, so the cause was not readable from our data. This also settles Phase 0 of the 2026-11-28 entry: the failures were configuration, not capture.

Change:
- Failed face checks carry `httpStatus` and a sanitized `providerMessage`: 6+ digit runs redacted, data URLs and base64 blobs removed, capped at 200 characters. Both are written to the `pro.liveness.failed` audit row; `result.message` uses the same sanitizer.
- `provider_reject` gets its own copy, with no lighting or camera advice.
- Each failure writes one `serverLogger.warn("liveness.provider_failed")` line: reason, code, status and check mode only.

Code: R1–R5 pass in the [JSON guide](review-guides/face-verify-provider-diagnostics.json). The 8 new tests fail on the pre-change source. Full local run: 3,193 tests pass. The only failure, in the test run and in the typecheck, is `shop-sql.pglite.test.ts`, because `@electric-sql/pglite` is missing locally. Lint is clean on the touched paths. Remaining code: commit, CI, independent review. Optional follow-ups: do not count provider or configuration refusals against the attempt budget; report the face-check configuration in `/api/health`.

External:
- H1 done: dev Prembly settings corrected and dev redeployed; the variable name is still to be recorded.
- H2 done: owner passed Tier 3 on dev after a Tier 1 reset and a NIN re-submit.
- H3 pending: production Prembly variables match dev.
- H4 done: the 2026-11-29 14:44 UTC audit rows showed `httpStatus` 200 and `providerMessage` "Record not found".

Root cause (live): the affected accounts' NINs had Tier 2 lookups rejected by Prembly (`01`), yet Tier 2 was approved. The Tier 3 NIN + face call then could only answer "Record not found". Follow-up: [face-verify-nin-confirmed-gate](#face-verify-nin-confirmed-gate-2026-11-29).

## Face verify NIN-confirmed gate (2026-11-29)

Approved scope: [review guide](review-guides/face-verify-nin-confirmed-gate.md). Care's choice: block, with an override.

Change:
- Tier 3 is refused with 422 `nin_unconfirmed` when the account's latest NIN lookup (Pro or customer side) is `rejected`. The NIN checks now run before the attempt budget and Prembly, so they never use an attempt.
- A 2xx Prembly "Record not found" with no face result is `nin_not_found`, with Tier 2 copy, instead of `liveness_failed`.
- The face screen offers "Check NIN" (to `/verify/tier-2`) instead of "Try again", and adds no local attempt.
- All three Care Tier 2 approval paths return 409 `nin_lookup_rejected` on a rejected lookup, unless `overrideLookup` comes with a reason. The reason is sanitized and logged.
- The Pro and customer review tabs prompt Care for that reason and re-send.

Code: R1–R5 pass in the [JSON guide](review-guides/face-verify-nin-confirmed-gate.json).
- The 21 new route and behaviour tests fail on the pre-change source and pass after.
- Full local run: 3,233 tests pass. The only failing file is `shop-sql.pglite.test.ts`, because `@electric-sql/pglite` is missing locally.
- Lint has 0 errors on the touched paths; its 2 warnings already exist on `dev`.
- The hook, view and review-tab wiring is covered by typecheck and review, with no render tests.
- Remaining code: commit, CI, independent review.
- Follow-ups: a Care badge for lookup status; a dual-role Tier 2 reset in Care; stop BVN/other IDs landing in `nin_encrypted`, and encrypt it; optionally refund the attempt for `nin_not_found`.

External, all pending:
- H1: a rejected-NIN Pro gets the NIN message on dev without using an attempt.
- H2: Care cannot approve a rejected lookup without an override and reason.
- H3: list and reset existing approved Pros whose lookup was rejected, on dev and production. Known on dev: `dcd2cf21…`, plus stephe's account if re-approved.

## Admin shop catalog create UI (2026-11-28)

Approved scope: [review guide](review-guides/admin-shop-catalog.md). `/admin/shop` was a placeholder after the Products Hub was removed; `POST /api/admin/shop/products` still existed. Restored a Catalog tab with list, filters, + New product form, and edit drawer (meta/price/stock/image) on existing APIs. Orders tab keeps a placeholder. Nav/guide copy updated.

Code: Vitest for products GET/POST (auth, validation, create) and create-form readiness (12 tests green). Independent review pending. External: live admin create with shop migrations + categories seeded; confirm product appears in buyer shop when `active`.

## Admin shop hub restore — catalog + orders + couriers (2026-11-28)

Approved scope: [review guide](review-guides/admin-shop-hub.md). Completes the hub: Orders console (list/search/filters, refund-attention, detail drawer cancel/refund/delivery) ported from `origin/dev` APIs + UI; courier registry restored with datalist suggestions; Catalog tab retained. Added `admin-orders`, delivery transitions, `shop-events` notify helper; refund gated with `escrow_refund`; refundable statuses expanded.

Code: 10 vitest files / 60 tests green covering products, orders list/detail actions, deliveries (incl. 409), couriers, admin-orders, admin-deliveries, delivery-transitions, create-form. Independent review pending. External: live create product + update delivery + add courier on configured Supabase.

## Admin shop required product images (2026-11-28)

Approved scope: [review guide](review-guides/admin-shop-product-image.md). Create requires a PNG/JPEG/WebP image (max 3 MB) and uploads after product create; edit Save is blocked without a primary image or a new file, and uploads on Save. Shared `ProductImageField` with preview and format hints.

Code: catalog create/edit gate unit tests green. Independent review pending. External: live create/edit with `shop-media` configured; confirm buyer product view shows the image.

## Admin shop image save UX (2026-11-29)

Approved scope: [review guide](review-guides/admin-shop-image-save-ux.md). Follow-up to Save-with-image failures: Upload image button/dropzone (no bare Browse…), API errors next to the image field in create/edit, data-URL hardening (`image/jpg`, charset params) shared client/server, and “Details saved; image upload failed: …” when meta/price/stock succeed but image fails.

Code: 3 vitest files / 20 tests green (data-URL parse + catalog gates + create form Upload control). Independent review pending. External: live Save with JPEG after deploy.

## Payout hard-fail classification and payments console link (2026-11-29)

Approved scope: [review guide](review-guides/payout-hard-fail-classification.md) on branch `fix/payout-hard-fail-classification`. A payout refused by Flutterwave (merchant Transfer API blocked) left the pro on the "Payout processing" spinner. The humanized error text mentions "Available balance" and "Ledger", so `attemptProPayout` treated it as a settlement delay and ignored the provider's `hard_fail` code. `classifyTransferFailure` now lets that code win. `releaseToPro` treats Flutterwave 5xx/429 as transient and returns the raw provider text, which is stored as `meta.lastProviderError`. `canRecoverReleaseFromJob` skips `payout_on_hold` jobs, so the one-minute sweep doesn't keep re-calling the Transfer API. Admin nav, the dashboard Revenue tile and `/admin/payments` now open the working console at `/admin/payments/manage`; `/admin/payments/control-center` (an empty placeholder) redirects there. Protected files touched: `payout-settlement.ts` and `job-store/recovery.ts`, with no fee, split, reference, lock or timer change. No migration.

Code: new classifier and recovery-guard tests pass; full suite 3240 tests pass, with the pre-existing `shop-sql.pglite` load failure (dependency not installed locally). Human review of the protected-file edits and independent review are pending. External: check IP whitelisting and Transfers via API on the live Flutterwave merchant. Local dev calls Flutterwave directly with the live key and no proxy. After deploy, confirm job `8213f6eb` shows "Payout on hold" with `lastProviderError` set, force-release it once transfers are allowed, and review the four older `pending_settlement` payouts.

## Signup confirmation email branding (2026-11-29)

Approved scope: [review guide](review-guides/signup-email-branding.md). The Resend signup confirmation email showed "OgaMecho" (the Express mechanic category name) as its header. Its subject also read "Welcome to Ona your … account is ready", and it hardcoded `support@ona.com`. The header now reads "Ona" and the subject is "Welcome to Ona: your … account is ready". The support address comes from `NEXT_PUBLIC_SUPPORT_EMAIL`, falling back to `support@ona.com`, and is HTML-escaped. Only `src/lib/server/resend.ts` changed. No protected files and no migration.

Code: new `resend-signup-email.test.ts` (6 tests) passes. 4 of its tests fail on the previous code. Full suite 3,277 tests pass. Two pglite files fail to load because the dependency isn't installed locally; that failure was already there. Independent review is pending. External steps still to do:
- verify the Resend sending domain (DNS and DMARC)
- set `RESEND_FROM_EMAIL` and `NEXT_PUBLIC_SUPPORT_EMAIL` on Vercel
- set up Supabase Auth SMTP for password reset
- live inbox check after deploy

## Bank name lookup timeout (2026-12-01)

Approved scope: [review guide](review-guides/bank-resolve-timeout.md) on branch `fix/bank-resolve-timeout`. On dev.o-n-a.io, `POST /api/payments/resolve-account` returned 503 after 8.20s. That matches the 8s abort on the Flutterwave `accounts/resolve` call, which waits on the bank's NIP name check. `resolveBankAccount` now waits 15s, and the lookup route sets `maxDuration = 30`. The shared save paths (signup preflight, bank-save, security action) also get the 15s wait through `bankNameForSave`. Their outcomes don't change. No protected payment logic changed and no migration.

Code: a new timeout test passes; it fails if the timeout goes back to 8s. 10 related vitest files / 154 tests pass. Typecheck is clean apart from the pglite files, which fail because the dependency isn't installed locally; that failure was already there. CI on PR #160 (`2ac1fa85`): Build, Lint & Type Check and Tests pass. Independent review is pending. External: deploy to dev. Then confirm from the Vercel log that the slow call is to Flutterwave, and re-test the bank that failed on `/settings/payments/bank`. A bank that takes more than 15s will still fail with the same 503.

Follow-up on the same branch: one live lookup for OPay (`100004`) from a developer machine answered in 0.73s with a blank holder name, so the slowness wasn't reproduced. A blank name is now refused with a clear message instead of "Account details fetched". Every provider lookup now writes one `payment.bank_resolve.lookup` log line (outcome, durationMs, httpStatus, bankCode, last 4 digits, requestId; never the full number or name). Full suite: 3517 tests pass; the pglite load failures were already there. External: read that log line on dev for an OPay lookup; ask Flutterwave about blank OPay names. Saving blank-name accounts as unresolved is deferred until there's log data.
