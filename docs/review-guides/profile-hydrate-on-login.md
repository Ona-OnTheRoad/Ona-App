# Feature review guide: hydrate full profile after login and on /verify

## Goal

After password or OTP login, and when opening `/verify`, load `GET /api/profile` into the local session so verification banners and tier cards match the server without a manual page refresh.

Agreed plan (approved in conversation, 2026-11-30):

1. Shared `hydrateSessionProfile(userId, base)` calls `backendLoadUserProfile(..., { force: true })` and falls back to `base` on failure.
2. Password login (`use-sign-in`) and OTP login (`use-login-otp`) hydrate before `applySession`.
3. `refreshOwnProfile` on the app store re-fetches locally (no `/api/profile/update` write).
4. `/verify` (`use-verify-identity`) calls `refreshOwnProfile` once when auth is ready.

## Expected change areas

- `src/lib/store/hydrate-session-profile.ts`
- `src/lib/store/use-sign-in.ts`, `use-login-otp.ts`, `use-profile-persistence.ts`, `app-state.ts`, `use-app-value.ts`
- `src/components/verify/use-verify-identity.ts`
- Unit test for the hydrate helper

No protected file (`docs/RULES.md` §10). No migration.

## Reviewer procedure

Inspect each criterion in `profile-hydrate-on-login.json` against the reviewed commit. Separate code evidence from live evidence.

## Boundaries and limitations

- Role switch mid-session still uses the switch-role payload; out of scope unless the same thin-profile symptom appears there.
- If `/api/profile` fails after login, the thin login profile remains (login still succeeds).
- Cold boot already hydrated via `use-boot-session`; unchanged.

## Remaining work

Code / tests / review:

- Independent review against the implementation commit.

External / hosted:

- Live check: log in without refresh; home/profile verification banner and `/verify` tiers match server state.

## Closeout

Keep the paired JSON `remainingWork` current. Update `docs/BACKEND_FIXES_STATUS.md` only if this is tracked as a backend fix item.
