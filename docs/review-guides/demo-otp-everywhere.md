# Feature review guide: temporary demo OTP everywhere

## Goal

Allow the shared demo OTP (`336699`) in every environment for now, including production. Real delivery is still attempted first; on failure (or with no provider) the client still gets a successful send and can pass `336699`. This is temporary and will be tightened later.

Agreed plan (approved in conversation, 2026-11-30):

1. `isDemoOtpAllowed()` and `isDemoFallbackAllowed()` always return `true`.
2. Send routes try the real provider first; on failure or no provider, store `336699`, return success, log server-side only.
3. Verify paths accept `336699` or the real stored code (login, profile, signup, change-contact/bank, verify-identity).
4. Tests and `docs/HANDOFF.md` updated to match.
5. Review guide recorded here.

## Expected change areas

- `src/lib/auth/demo-otp.ts`
- `src/lib/server/auth/otp-delivery.ts`
- Login / signup / change-bank / change-contact send routes
- Login / profile / signup / verify-identity / `consumeOtpByKey` verify paths
- OTP-related tests next to those modules
- `docs/HANDOFF.md`

No protected file (`docs/RULES.md` §10). No migration.

## Reviewer procedure

Inspect each acceptance criterion in `demo-otp-everywhere.json` against the reviewed commit. Keep code evidence and live evidence separate. Never mark an unrun check passed.

## Boundaries and limitations

- Temporary policy: do not treat this as the long-term production OTP posture.
- Client-facing copy still says “Code sent”; the demo code is not shown in the message.
- Failed delivery is visible only in server logs (`demo code stored instead` / `demo_fallback`).
- Out of scope: reintroducing `OTP_DEMO_MODE` flags, fixing Africa's Talking credentials, client offline demo shortcuts.

## Remaining work

Code / tests / review:

- Independent review against the implementation commit.
- Later: turn demo off / restore flag-gated policy once SMS and email are reliable.

External / hosted:

- Live check that a production-like send with a failing provider still returns 200 and accepts `336699`.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` when this temporary posture is reversed. Keep the paired JSON `remainingWork` current.
