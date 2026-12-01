# Feature review guide — Bank name lookup timeout, blank names and diagnostics

## Goal

On 2026-12-01, `POST /api/payments/resolve-account` on dev.o-n-a.io returned 503 after 8.20s (request `8rt47-1796108962030-fce0c427393e`, from `/settings/payments/bank`). That time matches the 8s abort on the Flutterwave `accounts/resolve` call in `resolveBankAccount`. Flutterwave's name check waits on the bank's own name check (NIP), which can take 10–20s, so lookups that would have finished were cut off and shown as "Account name lookup is not available right now."

Change: give the provider call more time (8s → 15s), and set an explicit function time limit on the lookup route so the longer wait always fits. The timeout change keeps the way results are sorted (resolved / not_found / unavailable) and the timeout error the user sees.

### Scope added after a manual provider test (2026-12-01)

A single live `accounts/resolve` call from a developer machine for OPay (`100004`) answered in 0.73s with `status: "success"` and `account_name: "  "`. So the dev 503 wasn't reproduced, and a second bug showed up: a blank name was treated as not found and showed Flutterwave's message, "Account details fetched", as the error.

Added to this change:
- Blank name: still refused (`not_found`, so nothing unconfirmed is stored), but with the message "The bank didn't return a name for this account. Check the details or try again."
- One structured log line per provider lookup (`payment.bank_resolve.lookup`). It records the outcome (`resolved`, `not_found`, `blank_name`, `timeout`, `network_error`, `provider_error`, `bad_response`), `durationMs`, `httpStatus`, `bankCode`, `accountLast4` and `requestId`. It never includes the full account number or the holder name. These four new keys were added to the logger's approved list in `structured-logger.ts`.

Not done: saving an account with a blank name as unresolved. That waits for log data on how often blank names happen.

Paired JSON: `docs/review-guides/bank-resolve-timeout.json`.

## Expected change areas

- `src/lib/server/payments/resolve-account.ts`: `TIMEOUT_MS` 8_000 → 15_000.
- `src/app/api/payments/resolve-account/route.ts`: `export const maxDuration = 30`.
- `src/lib/server/structured-logger.ts`: four new approved log keys.
- `src/lib/server/payments/__tests__/resolve-account.test.ts`: test that an aborted or timed-out fetch still returns `unavailable` / `provider_error`.

Shared callers that get the longer timeout too, through `bankNameForSave`:
- `src/lib/server/signup/preflight.ts` (signup)
- `src/lib/server/payments/bank-save.ts` (profile update)
- `src/app/api/security/action/route.ts` (changing an account on file)

None of these set `maxDuration`, so they run on the Vercel default, which is above 15s. In the worst case their requests take up to about 7s longer before failing. They keep their current outcomes: save without a name, or refuse.

Protected rules to keep:
- The stored holder name comes only from the bank result, never from the request body.
- Being unable to reach Flutterwave never becomes `not_found`, and an unknown account is never saved.
- Rate limits (per user and per IP for anonymous callers) still run before the paid provider call.

## Reviewer procedure

Check each item in the paired JSON against the exact reviewed commit. Record code and test evidence separately from live evidence. Never mark a check passed if it wasn't run.

## Boundaries and limitations

Out of scope:
- Retrying the lookup.
- Caching successful lookups.
- Changing client wording. `resolveNigeriaAccountName` already shows the server's message.

If Flutterwave or the bank stalls for more than 15s, the user still gets the same 503 after a longer wait. This change makes those failures less frequent. It does not remove them.

We can't yet prove that the 8.2s request was the Flutterwave call. The Vercel log summary doesn't show timing for each outgoing call. Live evidence must confirm it.

## Remaining work

Code: decide from log data whether a blank name should be saved as unresolved on signup and first-time setup. That needs a separate guide and your approval. If timeouts keep happening, consider caching or one retry as a separate guide.

External:
- Deploy to dev.o-n-a.io.
- Look up OPay `100004` on `/settings/payments/bank` and read the `payment.bank_resolve.lookup` line: its `outcome` and `durationMs` say whether the problem is a blank name, slowness or something else.
- Open the Vercel log for a slow lookup and confirm the time is in the `api.flutterwave.com` call.
- Re-test name lookup on `/settings/payments/bank` with the bank code that failed.
- Ask Flutterwave support why OPay names come back blank.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` with the issue state and the same remaining code and external work.
