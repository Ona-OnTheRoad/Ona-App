# Feature review guide: signup confirmation email branding

## Goal

The signup confirmation email sent through Resend (`sendSignupConfirmationEmail`) brands itself as **Ona**. Before this change it had three problems:

- Its header was "OgaMecho", which is the name of the mechanic service category, not the app.
- The subject read "Welcome to Ona your … account is ready", with no punctuation.
- It hardcoded `support@ona.com`.

After the change:

- The header reads "Ona".
- The subject reads "Welcome to Ona: your Customer account is ready" (or "Service Pro").
- The support address comes from `NEXT_PUBLIC_SUPPORT_EMAIL`, falling back to `support@ona.com`, and is HTML-escaped.

Acceptance criteria are in [signup-email-branding.json](signup-email-branding.json).

## Expected change areas

- `src/lib/server/resend.ts`: signup email header, subject and support address. `sendResendEmail` and the other senders (OTP, payout alerts, egress-IP alert) are unchanged.
- `src/lib/server/__tests__/resend-signup-email.test.ts`: new.
- No protected files, migrations or API contract changes.

## Reviewer procedure

Inspect each acceptance criterion in the paired JSON guide against the exact reviewed commit. Record code and test evidence separately from live evidence. Never mark an unrun check passed.

## Boundaries and limitations

- The fallback app URL `https://336699.vercel.app` is unchanged. It is used only when `NEXT_PUBLIC_APP_URL` is unset, and it needs the real production domain.
- `src/components/support/support-screen.tsx` still hardcodes `support@ona.com`.
- "OgaMecho" stays as the Express mechanic category name. That is intended.
- Delivery to real recipients needs a verified Resend domain and `RESEND_FROM_EMAIL` set on it. While the sender is `onboarding@resend.dev`, Resend delivers only to the Resend account owner.

## Remaining work

- **Code/review:** an independent review against the implementation commit. Optional follow-ups:
  - read `NEXT_PUBLIC_SUPPORT_EMAIL` in `support-screen.tsx`
  - replace the `336699.vercel.app` fallback once the production domain is known
- **External:**
  - verify the sending domain in Resend and add its DNS records (plus DMARC)
  - set `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `NEXT_PUBLIC_SUPPORT_EMAIL` on Vercel
  - set up Supabase Auth custom SMTP for password reset
  - live inbox check of a real signup email after deploy

## Closeout

`docs/BACKEND_FIXES_STATUS.md` has an entry for this guide.
