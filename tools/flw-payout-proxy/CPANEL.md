# Run the payout proxy on cPanel (Namecheap shared hosting)

This runs the same proxy as the Fly.io setup in [README.md](README.md), using cPanel's **Setup Node.js App**. Ona sends pro payouts (Flutterwave Transfer API) through it, so Flutterwave sees one IP that you whitelist.

## One proxy per environment

Dev and production each get their own app, subdomain, folder and proxy secret. Production payouts never depend on the dev setup, and a leaked dev secret can't be used against the production proxy.

| Environment | Subdomain | App folder (outside `public_html`) | Used by |
|-------------|-----------|------------------------------------|---------|
| Dev | `payout-proxy-dev.o-n-a.io` | `/home/<user>/payout-proxy-dev` | `.env.local`, Vercel `ona-dev-app` |
| Production | `payout-proxy.o-n-a.io` | `/home/<user>/payout-proxy-prod` | Vercel production |

`dev.o-n-a.io` itself points to Vercel (the dev app), so the proxy uses its own name. Both apps on one cPanel account leave from the **same outbound IP**, so Flutterwave can't tell them apart: the separation is by secret, not by network. While dev and production share one live Flutterwave account, both proxies also hold the same Flutterwave key. A separate Flutterwave account for dev would be needed for full isolation.

Set up dev first and prove it with a real payout, then repeat the steps for production with its own names and a **different** `ONA_PROXY_SECRET`.

## Before you start

- **The outbound IP is shared.** On shared hosting, every site on the server sends requests from the same IP. Whitelisting it still requires a valid Flutterwave secret key for any transfer, but the whitelist protects less than a dedicated IP would. A dedicated IP or a small VPS is the stronger long-term setup.
- **The IP can change** if the host moves your account to another server. Payouts then fail with "This request cannot be processed. Please contact your account administrator" until you whitelist the new IP. `https://<subdomain>/egress-ip` always shows the current one.
- The plan must offer **Setup Node.js App** with Node.js 18 or newer.
- Keep secrets out of files. Set them only as environment variables in the Node.js app screen, never in `public_html`.

## Files

| File | Purpose |
|------|---------|
| `server.mjs` | The proxy (no dependencies). |
| `package.json` | Marks the app as an ES module; `npm install` is not needed. |
| `app.cjs` | CommonJS startup file. Use it only if `server.mjs` fails to start under Passenger. |

## Setup

Below, `<subdomain>` and `<folder>` are the values from the table above for the environment you're setting up.

1. **Subdomain.** cPanel → **Domains** (or **Subdomains**) → create `<subdomain>`, with its document root left at the default. Don't use `<folder>` as the document root. Because `o-n-a.io` uses Namecheap hosting nameservers, cPanel adds the DNS record automatically; confirm it in **Zone Editor**.
2. **HTTPS.** cPanel → **SSL/TLS Status** → run AutoSSL for the subdomain. Wait until its certificate shows as valid.
3. **Upload.** **File Manager** → create `/home/<user>/<folder>` (outside `public_html`) and upload `server.mjs`, `package.json` and `app.cjs` there.
4. **Create the app.** **Setup Node.js App** → **Create Application**:
   - Node.js version: the newest 20.x or later (at least 18)
   - Application mode: Production
   - Application root: `<folder>`
   - Application URL: `<subdomain>`
   - Application startup file: `server.mjs`
5. **Environment variables** (same screen):
   - `ONA_PROXY_SECRET`: a new random value for this environment only, e.g. from `openssl rand -hex 32`. Store it in the password manager labelled with the environment; that environment's Ona must send the same value.
   - `FLUTTERWAVE_SECRET_KEY`: the current live secret key (`FLWSECK-…`).
   - Do not set `PORT` (Passenger assigns it) or `ALLOW_ONA_SECRET`.

   Save, then **Restart**.
6. **Check.** Open `https://<subdomain>/health`. Expect `"ok": true` and a `staticEgressIp`.
   - If it fails to start, set the startup file to `app.cjs`, save, restart, and check again. The app's log file (`stderr.log` in the app root, or the path shown in the Node.js app screen) shows the error.
7. **Whitelist.** Flutterwave → **Settings → API → IP Whitelisting** (keep it ON) → add the `staticEgressIp` from step 6 (once; the second environment shows the same IP). Keep any previous proxy IP until the switch is verified.

## Point Ona at it

| Variable | Value |
|----------|-------|
| `FLUTTERWAVE_TRANSFER_PROXY_URL` | `https://<subdomain>` (no trailing slash) |
| `FLUTTERWAVE_TRANSFER_PROXY_SECRET` | the same value as that environment's `ONA_PROXY_SECRET` |

- **Dev:** `.env.local` and Vercel `ona-dev-app`.
- **Production:** Vercel production only.

Never point a dev host at the production proxy, or the reverse. Redeploy after changing Vercel variables.

## Verify

1. **Secret check, which never reaches Flutterwave.** Send a broken body with the secret:
   ```bash
   curl -s -X POST "https://<subdomain>/v3/transfers" \
     -H "x-ona-proxy-secret: <secret>" --data 'not-json'
   ```
   `400 Invalid JSON body` means the secret was accepted; `401 Unauthorized proxy` means it doesn't match.
2. **A real payout.** Force-release one pending payout from `/admin/payments/manage`. If it fails, the payment's `meta.lastProviderError` holds Flutterwave's raw reply.
3. **Clean up.** Once payouts succeed through the new proxy, remove old proxy IPs from the Flutterwave whitelist and retire the old host.

## Maintenance

- Changes to `server.mjs` should go to dev first, then production.
- After a server migration or a Namecheap support notice, recheck `/egress-ip` and update the whitelist if it changed.
- To rotate a proxy secret, set a new `ONA_PROXY_SECRET` on that environment's app, restart it, then update `FLUTTERWAVE_TRANSFER_PROXY_SECRET` for that environment. Its payouts fail between those two steps.
- To rotate the Flutterwave key, update `FLUTTERWAVE_SECRET_KEY` on **both** apps and in every Ona environment.
