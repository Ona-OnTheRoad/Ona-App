# Feature review guide: post-agree amount consistency

## Goal

After labour is agreed, every surface that shows or charges money must use the same total: **labour + call-out**. Split is **87.5 / 5 / 7.5 on that total** (RULES.md), not labour-only with call-out pass-through.

Agreed plan (approved in conversation, 2026-11-30 — “Go!”):

1. Incoming card: one quote source; `JobChargeLines` when agreed, call-out-only before agree (no fake 0 km fee).
2. Bank transfer fallback: VA amount → pay API `amountMajor` → charge-parts total (never labour-only alone when a full total exists).
3. Escrow create (real + mock): `buildCustomerChargeMajor(labour, callout)` for charge and split.
4. Release display: same total split; Pro copy “You receive (87.5%)”.

## Expected change areas

- `src/components/home/incoming-job-popup/incoming-card.tsx`, `callout-fee-on-card.tsx`
- `src/components/payments/checkout/build-bank-transfer.ts`, `use-checkout.ts`
- `src/lib/server/jobs/job-store/payments.ts` (mock + createPaymentIntent)
- `src/components/jobs/job-flow-screen/release-amounts.ts`, `release-split-card.tsx`
- Tests: bank-transfer + release-amounts
- Protected: fee split / call-out rules in `docs/RULES.md` — preserve total split

## Reviewer procedure

Inspect each criterion in `post-agree-amount-consistency.json` against the reviewed commit. Separate code evidence from live evidence.

## Boundaries and limitations

- Pre-agree call-out can differ from later locked quote until labour is agreed (expected).
- Hosted VA amount from Flutterwave still preferred when present; client only falls back when VA omits amount.
- Historical escrow rows created under `service_only_v2` keep stored minors; new charges use `total_split_v1`.

## Remaining work

Code / tests / review:

- Independent review against the implementation commit.

External / hosted:

- Live job: after agree, incoming / checkout summary / bank amount / release breakdown show the same total; Pro payout ≈ 87.5% of that total.

## Closeout

Keep the paired JSON `remainingWork` current. Update `docs/BACKEND_FIXES_STATUS.md` only if this is tracked as a backend fix item.
