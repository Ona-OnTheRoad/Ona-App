# Backend work briefing: Ishola Segun

**Period:** Friday 20 Nov → Friday 27 Nov 2026  
**Audience:** Product managers and business owners  
**Focus:** Backend and platform work only (security, payments ops, identity verification, OTP). Related UI polish is noted at the end for context.  
**Status:** All listed PRs are **merged into `dev`**. Production rollout of the database steps and live provider checks still needs ops confirmation where noted.

---

## What this week means in plain terms

Segun’s backend work this week was about **making money and trust safer**, and **making Repair Pro Tier 3 verification real**:

1. **Scheduled jobs that move money or delete data can no longer be triggered by outsiders.**
2. **Failed payout retries from the database are fixed and locked down**, so Pros can keep getting paid when a transfer needs a retry.
3. **OTP / login codes behave honestly** in testing and production, so the team can ship real SMS without accidentally leaving demo codes on.
4. **Tier 3 face verification can no longer be faked from the phone** — the server and identity provider decide who is verified.
5. **Housekeeping:** old internal request logs are cleaned up daily so the system doesn’t grow forever.

---

## At a glance

| When | PR | Theme | Business outcome |
|------|-----|--------|------------------|
| Fri 20–Sat 21 Nov | [#105](https://github.com/Ona-OnTheRoad/Ona-App/pull/105) | Login codes (OTP) | Real SMS can be tested and shipped without sticky failures or surprise demo codes |
| Sat 21 Nov | [#106](https://github.com/Ona-OnTheRoad/Ona-App/pull/106) | Platform hygiene | Old “don’t double-send” records are cleared daily |
| Sat 21 Nov | [#107](https://github.com/Ona-OnTheRoad/Ona-App/pull/107) | Security | Background money / delete / notify jobs refuse strangers |
| Sat 21 Nov | [#108](https://github.com/Ona-OnTheRoad/Ona-App/pull/108) | Docs | Status docs updated after the cron security fix |
| Sat 21 Nov | [#109](https://github.com/Ona-OnTheRoad/Ona-App/pull/109) | Payouts | Database payout-retry job secured and pointed at the right host |
| Mon 23 Nov | [#110](https://github.com/Ona-OnTheRoad/Ona-App/pull/110) | Identity (Tier 3) | Face check is decided by the server + provider, not the app |
| Mon 23 Nov | [#113](https://github.com/Ona-OnTheRoad/Ona-App/pull/113) | Identity status | After a pass, “Verified” sticks after refresh / re-login |

---

## 1. Safer automatic jobs (money, notifications, account deletion)

### Background jobs no longer run “open” — PR #107

**Problem:** Several behind-the-scenes endpoints (retry Pro payouts, settle cashouts, retry notifications, roll up analytics, permanently delete accounts, probe payout infrastructure) could be reached too easily — in some cases by anyone who knew the URL, or with weak checks.

**What changed:** Those jobs now **only run when a proper secret is presented**. If the secret is missing on the server, the job refuses to run instead of running unprotected.

**Why it matters:** Reduces the risk of someone triggering payouts, cashouts, mass notifications, or account deletions from outside the product.

**Ops note before go-live:** `CRON_SECRET` must be set on every hosted environment that runs these jobs. Without it, the jobs correctly stop rather than run open.

---

### Payout retry from the database — fixed and locked down — PR #109

**Problem:** Because hosting limits how often some schedules can run, the database was set up to retry failed Pro payouts about every 10 minutes. That setup had three business risks:

- Setup functions were callable too broadly (someone could inspect or disrupt the retry setup).
- The security token was sent the wrong way, so after the #107 fix the retries would **fail authentication** and stop helping Pros.
- The job was aimed at an **old host name**, not the current development app.

**What changed:** A database update (migration **087**) that:

- Restricts who can manage the payout-retry job.
- Sends the secret the correct way so retries are accepted.
- Uses a configurable, validated HTTPS host (not a hard-coded old URL).

**Why it matters:** Failed payouts can keep being retried automatically, without leaving an open door on the database side.

**Ops note:** Confirm URL + secret are seeded on each environment, and that retry runs show success in the usual job logs.

---

## 2. Cleaner platform operations

### Daily cleanup of old request ledgers — PR #106

**Problem:** Every protected “send once” action (including OTP sends) left a permanent row. Nothing deleted them, so the table grew without bound.

**What changed:** A daily job removes rows older than **7 days** (safe because the app only reuses those keys for about 2 days).

**Why it matters:** Lower storage growth and less operational noise; same user behaviour, less clutter behind the scenes.

---

## 3. Login / OTP readiness for real SMS — PR #105

**Problem (found while testing real SMS):**

1. Turning the demo code flag **off** in local development did not always stop the demo code from working.
2. Failed SMS could look like “Code sent” or block the next taps with the same error forever until storage was cleared.
3. Teams couldn’t cleanly test real delivery vs demo behaviour.

**What changed:**

- Demo codes follow the flag clearly in every environment.
- Failed deliveries are logged (with sensitive bits redacted).
- Local development can fall back to the demo code when a real send fails, without teaching production bad habits.
- A failed send no longer “sticks” so the user can tap again and get a fresh attempt.

**Why it matters:** The business can move toward live SMS/email OTP with predictable behaviour, and engineers can debug delivery without locking users out during testing.

---

## 4. Repair Pro Tier 3 face verification (trust & marketplace reach)

### The server decides who is Tier 3 — PR #110

**Problem:** A signed-in app could claim “I passed face check” and gain Tier 3 search reach without a real provider check.

**What changed:**

- Profile update paths **no longer accept** “mark me as liveness verified.”
- Passing Tier 3 requires a real selfie, rate limits, and a **server-side identity-provider face check**.
- Evidence is stored for Care; older self-declared passes are kept as legacy (grandfathered by product decision).
- In production, without the provider key configured, the check refuses rather than pretending to pass.

**Why it matters:** Tier 3 becomes a **trust signal the company controls**, not something a client can invent. That protects customers (who see Pros in search) and Care’s review story.

**Still open for full production confidence:**

- Apply migration **088** on production.
- Confirm a live identity-provider face call on the production tenant.
- Phone camera smoke test.
- Care UI for the new evidence / legacy flag (if product wants it visible there).

### “Verified” stays verified — PR #113

**Problem:** After a successful Tier 3 pass, refreshing or signing back in could show **Start** again even though the database already had them verified. Wait messages also showed raw seconds (e.g. “1502s”).

**What changed:** Login, profile, and role-switch now return the liveness status correctly, and wait copy is human-readable (minutes / hours).

**Why it matters:** Pros and Care see a stable verification state; fewer “I passed but the app forgot” support cases.

---

## Related product work (same week, not pure backend)

These merged PRs complete the Tier 3 / timing story users see. They are mostly app experience, but they sit on top of the backend identity work above:

| PR | What users / Pros notice |
|----|---------------------------|
| [#111](https://github.com/Ona-OnTheRoad/Ona-App/pull/111) | Tier 3 card on Verify opens a real face-check screen (was wrongly locked / sent to password settings) |
| [#112](https://github.com/Ona-OnTheRoad/Ona-App/pull/112) | Head turn / tilt / nod challenges actually register (fewer false lockouts) |
| [#114](https://github.com/Ona-OnTheRoad/Ona-App/pull/114) | Waits and countdowns read as minutes/hours instead of raw seconds |
| [#115](https://github.com/Ona-OnTheRoad/Ona-App/pull/115) | Customer pairing countdown shows times like “1m 06s” |

---

## Ask of PMs / business owners

1. **Treat #107 + #109 as a security and payout-ops package** — confirm secrets and host URL are set before relying on automatic payout retries in each environment.
2. **Treat #110 as the trust gate for Tier 3** — decide when production migration + live provider check are done enough to market Tier 3 as “verified by Ona,” not only “checked in the browser.”
3. **OTP (#105)** — when SMS goes live, keep demo flags **off** on the live host; the code now makes that behaviour explicit.
4. No Segun backend merges after **Mon 23 Nov** in this window; Tue–Fri were quiet on his backend side while other teammates shipped UI/brand work.

---

## PR index (backend-focused)

| PR | Title | Merged |
|----|--------|--------|
| [#105](https://github.com/Ona-OnTheRoad/Ona-App/pull/105) | Demo OTP follows its flag; no sticky send failures | 21 Nov |
| [#106](https://github.com/Ona-OnTheRoad/Ona-App/pull/106) | Prune idempotent-ops ledger daily | 21 Nov |
| [#107](https://github.com/Ona-OnTheRoad/Ona-App/pull/107) | Every cron route fails closed | 21 Nov |
| [#108](https://github.com/Ona-OnTheRoad/Ona-App/pull/108) | Docs: cron auth follow-up closed | 21 Nov |
| [#109](https://github.com/Ona-OnTheRoad/Ona-App/pull/109) | Lock down & repair pg_cron payout-retry | 21 Nov |
| [#110](https://github.com/Ona-OnTheRoad/Ona-App/pull/110) | Tier 3 liveness server-authoritative | 23 Nov |
| [#113](https://github.com/Ona-OnTheRoad/Ona-App/pull/113) | Keep Verified after reload; readable waits | 23 Nov |
