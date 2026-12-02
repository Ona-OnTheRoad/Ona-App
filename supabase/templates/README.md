# Supabase email templates for Ona

Paste each file into **Supabase Dashboard → Authentication → Email Templates** (the right tab), set the subject, and save.

| Supabase tab | File | Subject line |
|---|---|---|
| Confirm signup | `confirm-signup.html` | Confirm your email to start using Ona |
| Reset password | `reset-password.html` | Reset your Ona password |
| Change email address | `change-email.html` | Confirm your new email address on Ona |
| Magic link | `magic-link.html` | Your Ona sign-in link |
| Invite user | `invite.html` | You have been invited to join Ona |
| Reauthentication | `reauthentication.html` | Your Ona security code |

## Before you paste
- **Support address:** every template uses `support@o-n-a.io`. Find and replace it with your real support address. Supabase templates cannot read environment variables.
- **Logo:** the header loads the real Ona logo from `{{ .SiteURL }}/brand/email-logo.png` (file `public/brand/email-logo.png`). It only shows once the app is deployed at the Site URL; until then the email shows the word "Ona" instead.
- **Do not change** the `{{ .ConfirmationURL }}`, `{{ .Token }}`, `{{ .SiteURL }}`, `{{ .Email }}` and `{{ .NewEmail }}` placeholders. Supabase fills them in.
- **Site URL:** set Authentication → URL Configuration → Site URL to the production domain, or the footer and links will point at localhost.

## Which ones Ona actually uses
**Reset password** is used now (forgot-password). **Confirm signup** and **Change email address** are used if "Confirm email" is on. **Magic link**, **Invite user** and **Reauthentication** are not used by the app today, but they are branded so nothing unbranded can ever go out.

## Sending domain
Supabase's built-in mailer is rate limited (a few emails per hour) and meant for testing. For production set a **custom SMTP** under Authentication → SMTP Settings, using Resend's SMTP details, with the sender on your verified domain.
