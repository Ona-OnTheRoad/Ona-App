# Backend work briefing: Ishola Segun, Fri 13 Nov to Fri 20 Nov 2026

**Scope:** backend commits by Ishola Segun (`segunishola`) only. Frontend and docs-only commits are left out.
**Source:** `git log --all` filtered by author and date, 10 commits across PRs #80 to #92.
**Where it landed:** merged into `dev`. Not on `main` yet.

## At a glance

| Date | PR | Commit | Area | Summary |
|---|---|---|---|---|
| Fri 13 Nov | #80 | `7dba3d4` | SMS config | Documented the Africa's Talking variables in `.env.example` |
| Fri 13 Nov | #80 | `86f3412` | OTP / ID lookup | Demo OTP made opt-in, a failed delivery returns an error, NIN/BVN lookups hardened |
| Fri 13 Nov | #81 | `b2a7797` | Identity | NIN/BVN checked on the server, result recorded, holder names compared |
| Fri 13 Nov | #82 | `f1b9979` | SMS / Identity | SMS provider failover (Termii added), NIN lookup outage cache |
| Fri 13 Nov | #83 | `da74f44` | Signup | Signup route split into modules under 300 lines |
| Fri 13 Nov | #86 | `e725909` | Signup | Email rebound on dual-role attach, one shared success payload |
| Sun 15 Nov | #89 | `86efe71` | Payments | Shared bank account resolver, usable by the signup bank step |
| Sun 15 Nov | #90 | `c9018a4` | Bank / DB | Records when the bank confirmed a holder name (migration 085) |
| Sun 15 Nov | #91 | `aa2041b` | Bank | Stores the bank's holder name, never the one in the request |
| Sun 15 Nov | #92 | `1b80674` | Payouts | Pays only an account whose holder the bank has confirmed |

## 1. OTP and SMS delivery

**Demo OTP opt-in, honest delivery, lookup hardening (#80, `86f3412`)**
- Problem:
  - The demo OTP code was accepted in production unless two flags were both exactly `false`.
  - `otp/send` replied "Code sent" even when the SMS failed.
  - Email OTP was never actually delivered.
  - The NIN/BVN lookup routes accepted any well-formed number when no provider key was set, and had no rate limit.
- Change:
  - In production, the demo OTP works only when a flag is explicitly `true`.
  - OTP send delivers the code before storing it, and returns 502/503 when the code cannot reach the user.
  - Email codes go through the existing Resend helper.
  - The lookup routes fail closed in production without a provider key and are rate limited per IP.
  - `prembly.ts` was split into `prembly.ts` and `prembly-core.ts` to stay under 300 lines.
- Main files: `src/lib/auth/demo-otp.ts`, `src/lib/server/auth/otp-delivery.ts`, `src/app/api/auth/otp/send/route.ts`, `src/app/api/verify/{nin,bvn}/route.ts`, `src/lib/server/identity/id-lookup-guard.ts`.
- Config: the Africa's Talking variables (`AT_USERNAME`, `AT_API_KEY`, `AT_SENDER_ID`, optional `AT_BASE_URL`) are documented in `.env.example` (`7dba3d4`).

**SMS provider failover and NIN outage cache (#82, `f1b9979`)**
- SMS now goes through a provider interface. Providers are tried in order, and the next configured one takes over on failure. Termii is the second provider and stays off until its variables are set.
- A live NIN confirmation is cached under a keyed hash of the number, never the number itself, and expires. The cache is used only when the ID provider cannot answer.
- **Migration 084** (`20261113_084_id_lookup_cache.sql`) adds the cache table.
- Main files: `src/lib/server/sms/{send,providers,termii,types}.ts`, `src/lib/server/identity/{nin-cache,nin-lookup}.ts`.

## 2. Identity verification (NIN/BVN)

**Server-side verification and name matching (#81, `b2a7797`)**
- Problem:
  - Signup trusted a check done in the browser.
  - The motorist `nin_verified`/`bvn_verified` flags were set just because the number had 11 digits, which also made the row count as approved by Care.
  - The BVN step wrote its number into the NIN fields.
  - The holder name a provider returns for a BVN was never compared with anything.
- Change:
  - Signup looks the number up on the server before the account exists, and stores the outcome in `gov_id_meta.idLookup` as evidence for Care.
  - Verified flags are no longer derived from the number of digits, and a lookup never sets a verified flag.
  - The Pro and customer ID submission routes record the same lookup without blocking the user.
  - The BVN step writes only to the BVN fields.
  - The holder name is compared with the profile name and the payout bank account name. A mismatch is flagged in the admin review rows.
- Main files: `src/lib/server/identity/{id-lookup,name-match,signup-id-check,submission-lookup}.ts`, `src/app/api/verify/{customer-id,pro-id}/route.ts`, `src/app/api/admin/{customer,pro}-review/route.ts`.

## 3. Signup route

**Route split (#83, `da74f44`)**
- The signup handler had grown to 1,222 lines. Its sections were moved unchanged, and in the same order, into `src/lib/server/signup/` (schema, context, helpers, preflight, account, motorist and pro profile, pro fields, aftercare, session).
- `route.ts` keeps the request parsing, the rate limit, the ID check and the order of calls.
- No behaviour change: the existing signup tests pass without edits.

**Preflight hardening (#86, `e725909`)**
- `findPhoneOwners` is still used for the phone uniqueness check.
- When a signed-in user attaches a second role and the email doesn't match, the email is rebound to the session identity.
- Signup builds one shared success payload, which includes `phoneVerified`.

## 4. Bank account holder name and payouts (ID P0-1)

**Shared resolver (#89, `86efe71`)**
- The Flutterwave account-resolve call was moved out of the route into `src/lib/server/payments/resolve-account.ts`. It returns one of three results: `resolved`, `not_found` or `unavailable`.
- `POST /api/payments/resolve-account` is now a thin wrapper. Callers without a session (the signup bank step) are allowed on a tighter per-IP budget: 10 requests per 10 minutes, failing closed. Signed-in callers keep 20 per minute.
- The OpenAPI inventory is updated.

**Confirmation timestamp (#90, `c9018a4`)**
- **Migration 085** (`20261114_085_bank_account_resolved_at.sql`) adds `bank_account_resolved_at` to `motorist_profiles` and `repair_pro_profiles`. `NULL` means the name was typed by the user (true of every existing row) or hasn't been confirmed yet.
- `syncPayoutAcrossRoles` copies the timestamp along with the name to the user's other role. It now sets `payout_methods.verified` from that timestamp instead of always `false`.
- The admin bank view returns `nameResolvedAt`, so Finance can tell a confirmed name from an old typed one.

**Only the bank's name is stored (#91, `aa2041b`)**
- Signup, the generic profile save and `change_bank` now ask the bank and store its answer, along with `bank_account_resolved_at`.
- The `bankAccountName` field stays in the request schemas so older clients keep working, but its value is ignored.
- How each case is handled:
  - An account the bank doesn't know is refused on every path.
  - Bank unreachable at signup or first-time setup: the account is saved with no name and stays unconfirmed.
  - Bank unreachable on `change_bank`: nothing changes, and the proof can still be used.
  - A profile save that carries only a name, or the same confirmed account, doesn't rewrite the name or call the bank.
- When the stored name changes, the NIN/BVN name comparison in `gov_id_meta` is recomputed. No new provider call is made.

**Payouts use confirmed names only (#92, `1b80674`)**
- `loadProBankDetails`, `loadMotoristBankDetails` and `getBankOnFile` return the bank-confirmed name or nothing.
- An unconfirmed row is resolved at payout time and the result is stored. If the bank can't confirm it:
  - The Pro's payout stays in escrow.
  - A cashout has no beneficiary name, so the transfer is refused further down the line.
- `payout-settlement.ts` was not touched.

## Deployment and open items

- Apply **migrations 084 and 085** before deploying this code.
- Set the provider keys: Africa's Talking (required for live SMS), Termii (optional, for failover), Flutterwave (bank resolution), and the Prembly ID provider key. Without them the routes fail closed in production.
- Every existing bank account starts unconfirmed. Each is resolved at its first payout or cashout, and payouts are held in escrow if the bank can't confirm the name.
- The ID P0-1 review guide (`docs/review-guides/id-p0-1-bank-name-resolve.md`) has every criterion still pending, and no reviewer has run them against a commit.
- PRs #80, #81, #82, #83 and #86 each have a review guide under `docs/review-guides/`.
