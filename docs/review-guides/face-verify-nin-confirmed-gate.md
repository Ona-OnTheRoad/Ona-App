# Face verify: NIN-confirmed gate (Tier 3) and Tier 2 approval check

## Goal

A Pro whose NIN Prembly could not find must be told to fix the NIN. They must not burn Tier 3 face attempts on a check that cannot pass. Care must not approve Tier 2 on a NIN Prembly rejected without making a deliberate, recorded choice.

Incident (2026-11-29): see [`face-verify-provider-diagnostics`](face-verify-provider-diagnostics.md).

Two Pro accounts had Tier 2 NIN lookups that Prembly rejected (`status: rejected`, code `01`).
- One account was still approved by Care.
- The other could start Tier 3 with Tier 2 only submitted.

Every face attempt then failed with Prembly "Record not found", which is a NIN problem and not a face problem. Each failure:
- spent one of the server's attempts before the NIN was considered;
- showed retry copy, though no retry could pass.

Agreed plan: the 2026-11-29 conversation following PR #135.

## Expected change areas

- **`src/app/api/liveness/verify/route.ts`:** in `nin_face` mode, read the effective NIN lookup.
  - Which lookup: the record with the latest `checkedAt` from `gov_id_meta.idLookup.nin` on `repair_pro_profiles` and `motorist_profiles`. Dual-role accounts can re-submit on either side, so the newest lookup decides.
  - Order: the profile load and NIN checks, including the existing `nin_required`, move ahead of `guardLivenessAttempt`. NIN refusals then never spend an attempt.
  - On a `rejected` lookup, return 422 `nin_unconfirmed` without calling Prembly.
- **`src/lib/server/identity/liveness/face-fail.ts` and `face-check.ts`:**
  - New reason `nin_not_found`, for a provider refusal whose text says the record was not found and that has no `face_data`.
  - It gets its own NIN copy, and the route returns error code `nin_not_found` instead of `liveness_failed`.
- **New helper, `src/lib/server/identity/nin-lookup-state.ts`:**
  - reads the effective lookup;
  - provides the approval check that R1 and R4 share.
- **Client, `src/components/profile/face-liveness/`:** `submit-selfie.ts`, `use-face-liveness.ts` and `face-liveness-view.tsx`.
  - Show the NIN message with a way back to Tier 2 instead of "Try again".
  - Do not count it as a local attempt. The existing `countsAsFail` already counts only `liveness_failed`; verify, don't rely on it silently.
- **Care Tier 2 approval paths:** `pro_t2_approve` in `src/app/api/admin/pro-review/route.ts`, `approve` / `approve_t2` in `src/app/api/admin/customer-review/route.ts`, and the approval in `src/app/api/admin/verification/route.ts`.
  - If the NIN lookup is `rejected`, refuse with 409 `nin_lookup_rejected` unless the request carries `overrideLookup: true` and a non-empty reason.
  - Audit the override on the admin action. The reason is sanitized, with digit runs redacted.
- **Care screens, `src/components/admin/verification/pro-review-tab.tsx` and `customer-review-tab.tsx`:** on `nin_lookup_rejected`, ask Care for a reason. A reason re-sends the approval with the override; Cancel approves nothing.
  - `admin/verification` PATCH has no screen in this repo, so it takes the override through the request body only.
- **Tests:** next to each touched module.
- **Not touched:** protected files (`docs/RULES.md` §10); DB triggers and migrations; the attempt-budget limits; Prembly endpoints and thresholds.

## Decisions

- **Gate only on `rejected`.**
  - A missing record (Pros approved before lookups existed), `unavailable` (Prembly down at submission) and `format_only` still go to the face check. The NIN + face call is itself an authoritative NIN check, so legacy Pros are not locked out.
  - `nin_not_found` (R2) catches the rest after one attempt.
- **Care approval on a rejected lookup: block, with a recorded override.**
  - Recommended default, pending owner confirmation.
  - The alternative is a warning only, with no block.

## Reviewer procedure

Check each requirement in [`face-verify-nin-confirmed-gate.json`](face-verify-nin-confirmed-gate.json) against the exact reviewed commit.
- Record code/test evidence and hosted evidence separately.
- Hosted checks stay pending until someone runs them.
- Confirm that a rejected lookup never reaches the attempt budget or Prembly.
- Confirm that no new response, audit or log field contains the NIN.

## Boundaries and limitations

- `nin_not_found` from the face call still spends one server attempt, because the budget is charged before the call. Refunds are out of scope.
- The Care review tabs don't show the `id_lookup` result before approval; the pro-review API already returns it. Care learns of a rejected lookup from the block's prompt. A badge on the row is follow-up work.
- Moving the profile load ahead of the attempt budget adds one unthrottled read per request. It is still behind sign-in, and the face call stays rate-limited.
- Out of scope:
  - a dual-role Tier 2 reset in Care (today it needs manual SQL past the sticky-approval triggers);
  - BVN or other IDs being saved into `nin_encrypted`;
  - unencrypted numbers in `nin_encrypted`.
- Existing approved Pros with a rejected lookup are not changed. Care finds and resets them (H3).

## Remaining work

See the paired JSON `remainingWork`.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` with the same remaining code and external work. Keep hosted checks pending until run.
