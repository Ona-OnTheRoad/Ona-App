# Ona payment keys (ops)

## Flutterwave (production escrow — default)

Set these in **Vercel → Project → Settings → Environment Variables** (Production + Preview).  
**Never commit secret keys to git.**

| Variable | Value |
|----------|--------|
| `PAYMENT_PROVIDER` | `flutterwave` |
| `FLUTTERWAVE_SECRET_KEY` | *(server only — from Flutterwave dashboard)* |
| `FLUTTERWAVE_PUBLIC_KEY` | `FLWPUBK-…` |
| `NEXT_PUBLIC_FLUTTERWAVE_PUBLIC_KEY` | same public key |
| `FLUTTERWAVE_SPLIT_ENABLED` | `false` (escrow holds full labour, pays pros via Transfer API) |
| `FLUTTERWAVE_PLATFORM_SUBACCOUNT` | optional `RS_…` after creating platform subaccount |
| `FLUTTERWAVE_TRANSFER_PROXY_URL` | per environment, see **Payout proxies** below |
| `FLUTTERWAVE_TRANSFER_PROXY_SECRET` | per environment; equals that proxy's `ONA_PROXY_SECRET` |

> **Every payout transfers through `FLUTTERWAVE_TRANSFER_PROXY_URL`** (static egress IP),
> with direct `api.flutterwave.com` as fallback. Because Flutterwave IP Whitelisting is ON,
> the **proxy egress IP must be whitelisted** — see below. If `resolveProvider()` finds no
> `FLUTTERWAVE_SECRET_KEY` on a deployed runtime it now **fails closed** (no silent mock
> "success"); mock payouts only run locally in dev.

### Split payments
1. Flutterwave Dashboard → **Split Payments** → enable.  
2. Create **platform subaccount** for Ona commission (5%).  
3. Create **pro subaccounts** when pros verify bank (store `RS_` id on payout profile).  
4. Until pro subaccounts exist, full charge hits main merchant; release via Transfer API.

### Local
Keys live in `.env.local` (gitignored). Local dev uses the **dev** proxy, never production's.

### Payout proxies (one per environment)
| Environment | Proxy URL | Host | Used by |
|-------------|-----------|------|---------|
| Dev | `https://payout-proxy-dev.o-n-a.io` | cPanel Node.js app (Namecheap), folder `payout-proxy-dev` | `.env.local`, Vercel `ona-dev-app` |
| Production | `https://ona-flw-payout.fly.dev` (Fly.io, until moved) | Fly.io app `ona-flw-payout`; planned move to `https://payout-proxy.o-n-a.io` on cPanel | Vercel production |

Setup: [tools/flw-payout-proxy/CPANEL.md](../tools/flw-payout-proxy/CPANEL.md). Each proxy has its own `ONA_PROXY_SECRET`, plus `FLUTTERWAVE_SECRET_KEY`, which must be updated on every proxy whenever the Flutterwave key is rotated. The Flutterwave key was rotated on 2026-11-30: the dev proxy has the new key, but the Fly proxy may still hold the old one. Verify production payouts.

### IP Whitelisting (critical for payouts)
Flutterwave **IP Whitelisting is ON** for this merchant. Requests from a non-whitelisted IP
are rejected with `"This request cannot be processed. Please contact your account administrator"`
(≈ same as FLW's IP/account block). These IPs are whitelisted today:

- `68.65.122.34`: outbound IP of the cPanel server (dev proxy, and production once moved; added 2026-11-30). It is a **shared** hosting IP, and it is not the website's IP (`68.65.122.35`).
- `152.233.42.58`: static egress of the Fly.io proxy (`ona-flw-payout.fly.dev`), production until it moves.
- `152.233.48.151`: legacy/secondary address.

Check a proxy's live egress IP anytime: `curl https://<proxy>/egress-ip`.
If it changes (e.g. the host moves the cPanel account to another server), re-add it in
**Flutterwave → Settings → API → IP Whitelisting**, or payouts will fail again with the
account-administrator error above. Remove `152.233.*` once production has moved off Fly.

A transfer that reaches Flutterwave but fails with **"Account resolve failed"** is a beneficiary
problem, not a proxy problem. Dev pros with `06900000xx` (Access Bank) accounts hold Flutterwave
**sandbox** test accounts, which never resolve with the live key.

### Rotate
If a secret was ever pasted in chat or a ticket, **rotate it** in Flutterwave and update Vercel.
