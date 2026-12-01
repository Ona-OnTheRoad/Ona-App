# Feature review guide: seamless verification status after login

## Goal

After login, dashboard / home verification banners and `/verify` tier cards show the **correct** server status on first meaningful paint — no multi-second flash of wrong tiers that then “catches up.”

Builds on `profile-hydrate-on-login` (hydrate exists but can still leave a thin or stale UI).

## Problem (confirmed 2026-12-01)

Banner / verify sometimes shows wrong verification statuses until a few seconds later. Expected: correct on landing after login (dashboard/home).

## Agreed plan (approved 2026-12-01)

1. **Enrich login profiles** — motorist (and pro if needed) login extras include the same verification fields `GET /api/profile` uses for banners/tiers (`phoneVerified`, `identityReviewStatus`, `govIdVerified`, `firstServiceAt`, etc.), so a failed hydrate still isn’t “empty tiers.” OTP login uses the same `loadOrRepairLoginProfile` pack.
2. **Hydrate retry** — `hydrateSessionProfile` retries once (250ms) when `GET /api/profile` fails/null before falling back to login `base`.
3. **Landing refresh** — customer home and Pro dashboard call `refreshOwnProfile` once when authenticated via `useRefreshOwnProfileOnMount`.
4. **/verify hold** — `profileReady` spinner until mount refresh settles; no wrong interactive tier cards.
5. **Pro Care** — dashboard artisan care sync on mount via `setTimeout(0)` (was 800ms).

## Expected change areas

- `src/lib/server/identity/login-profile.ts` (+ OTP verify motorist extras if thinner)
- `src/lib/store/hydrate-session-profile.ts` (+ tests)
- Home panel / dashboard mount: `refreshOwnProfile`
- `src/components/verify/use-verify-identity.ts`
- `src/components/dashboard/use-dashboard-artisan.ts`
- Review guide JSON criteria

Out of scope: redesign of verification UX; role-switch hydrate (separate unless same flash).

## Boundaries

- Login still succeeds if profile GET fails after retry (thin/enriched login profile).
- No protected RULES fee/timer files.

## Remaining work

See paired JSON. Live seamless smoke still pending after ship.
