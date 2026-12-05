# Winslow: setup reference

The quick, no-code path is [EASY_START.md](EASY_START.md). This page is the complete reference: every step, what it does, and how to do each one from a terminal instead of clicking.

> **Self-hosted.** Everything below happens in *your* Cloudflare account and *your* Tesla developer app. The author has no access to your car or your data, and nothing phones home. One car per deployment.

**Costs nothing:** Cloudflare's free plan hosts it, and Tesla's $10/month Fleet API credit covers the data. Set Tesla's billing limit to $0 and add no payment method at Tesla. **No domain needed:** the free `workers.dev` address works with Tesla. Just keep the word "tesla" out of your Worker's name.

## Checklist

- [ ] **1. Deploy the Worker and database.**
  *Click:* the Deploy to Cloudflare button in the README. It creates the Worker and the `winslow` D1 database, and asks for `DASHBOARD_SECRET` (a long password you make up; save it in your password manager).
  *Terminal:* `npx wrangler login`, then `./setup.sh`. It creates the database, writes its ID into `wrangler.toml`, applies `schema.sql`, asks for your secrets and deploys.
  The Worker also creates its tables on first run, so the schema step is optional.

- [ ] **2. Sign in to your dashboard.**
  Open `https://<your address>/dashboard` and sign in with `DASHBOARD_SECRET`. The **Setup** card has copy buttons for every value below. Copy from there; never retype a URL.

- [ ] **3. Create your Tesla developer app.**
  At [developer.tesla.com](https://developer.tesla.com), signed in with your Tesla account → **Create an application**:
  - **Name:** anything without the word "Tesla".
  - **Allowed Origin:** your address (Setup card → Copy).
  - **Redirect URI:** your address + `/auth/callback` (Setup card → Copy).
  - **Scopes:** `vehicle_device_data`, `vehicle_location` (+ `openid`, `offline_access` if listed). Read-only. Add `vehicle_cmds` only if you want commands; see [COMMANDS.md](COMMANDS.md).
  - **Billing limit:** $0, and no payment method.

  Tesla then shows a **Client ID** and a **Client Secret**.

- [ ] **4. Give Winslow the Tesla app's keys.**
  *Click:* paste the Client ID and Client Secret into the Setup card → **Save**. They're stored in your own D1; the secret is never sent back to any page.
  *Terminal (alternative):* `npx wrangler secret put TESLA_CLIENT_ID` and `npx wrangler secret put TESLA_CLIENT_SECRET`. Secrets win over the dashboard values.

- [ ] **5. Tesla public key.**
  Tesla checks that you own your address by fetching `/.well-known/appspecific/com.tesla.3p.public-key.pem` from it.
  *Click:* Setup card → **Check my setup** → **Make and save my key** (one tap). Or open the detailed steps: **Generate keypair** → **Save public key to my tracker**. Optionally **Download private key** and keep it offline; you only need it for vehicle commands.
  *Terminal (alternative):*
  ```sh
  openssl ecparam -genkey -name prime256v1 -noout -out tesla_private.pem
  openssl ec -in tesla_private.pem -pubout -out tesla_public.pem
  npx wrangler secret put TESLA_PUBLIC_KEY_PEM < tesla_public.pem
  ```
  Keep `tesla_private.pem` on your computer, never in the repo.

- [ ] **6. Connect your Tesla account.**
  Setup card → **Connect Tesla account** → sign in to Tesla → **Allow**. Winslow then:
  - stores the tokens in your D1;
  - asks Tesla which region your account is in and uses that server;
  - registers your address with Tesla (the "partner account"). Until that's done, Tesla answers `412 Unregistered account`.

  If registration fails, Check my setup says why; fix it and tap **Register partner account**.

- [ ] **7. Check my setup.**
  Setup card → **Check my setup** shows a ✓ or ✗ for each part, with a one-tap fix button where there is one: the Tesla app keys, the public key (really checked to be P-256), the connection, the region, the registration, the first data and the automatic checks.

- [ ] **8. First data.**
  Arrives by itself the first time the car is awake (a drive, or the Tesla app). Winslow checks every 15 minutes for the first 3 days and never wakes the car. To see it right away, open the Tesla app and tap **Refresh**.

- [ ] **9. Your numbers.**
  The first-run wizard asks lease / buy / finance, your payment and your electricity rate. Everything is optional; change it any time in Settings. Settings also has your car's usable battery (kWh) and EPA range, for accurate degradation, plus your time zone for evening reminders (filled in from your browser).

Done. The Worker ticks every 15 minutes. By default it looks every 30 minutes to see whether the car is awake (Settings → Look for the car every), and reads its data at most every 30 minutes while it is. It never wakes the car.

## Updating

Set up with `./setup.sh` or `npx wrangler deploy`? Nothing redeploys your Worker by itself, and the **Update Winslow** button in GitHub Actions doesn't reach it. When the dashboard says a new version is out, in your Winslow folder:

```bash
git pull
npx wrangler deploy
```

Your database ID in `wrangler.toml` is kept. If `git pull` says your local changes would be overwritten, run `git stash`, `git pull`, `git stash pop`, then deploy. `YOUR-ADDRESS/api/health` shows the build you're running.

## Optional

- **Two-factor sign-in with Cloudflare Access (recommended, after step 7 is all green).**
  1. Turn on 2FA for your Cloudflare account: My Profile → Authentication → Two-Factor Authentication.
  2. Protect the dashboard:
     - On `workers.dev`: Workers & Pages → your Worker → **Access** → *Protect this Worker behind Access* → All traffic → a policy that allows only your email and requires two-factor (MFA).
     - On your own domain: an Access application for the domain. See [DOMAIN.md](DOMAIN.md).
  3. Set the session length: Zero Trust → Access → Applications → **Winslow** → set **Session Duration** to **1 month** (the longest Cloudflare allows; set the policy's session to 1 month too if it shows its own). The default, 24 hours, asks you to sign in every day.
  4. Then the dashboard needs your Access sign-in *and* your password.

  Turning on Zero Trust asks for a payment card even on the free plan; you aren't charged. The MCP connection for your AI doesn't work through Access.

  Wait until setup is done, because Tesla must reach your public key while registering. Guest links don't work while Access protects all traffic. If you'd rather Access replace the password, set the Worker variable `TRUST_ACCESS_HEADER=1`. The Worker only honors it for requests Cloudflare Access really verified, so it's safe even on paths Access doesn't cover.
- **Europe / Middle East / Africa:** detected automatically. To force it, set the Worker variable `TESLA_REGION=eu`.
- **Email alerts:** add the `RESEND_API_KEY` secret ([resend.com](https://resend.com), free plan), then fill in "Email for alerts" and "Alerts come from" in Settings.
- **Your own domain:** [DOMAIN.md](DOMAIN.md).
- **Phone or computer shortcut:** see the [README](../README.md#add-it-to-your-phone-or-computer-app-shortcut).

## If something isn't working

| Symptom | Fix |
|---|---|
| Anything | Setup card → **Check my setup**; it names the step and the fix |
| Dashboard shows "—" everywhere | No data yet: it fills in the next time the car is awake. To see it now, open the Tesla app, then Refresh |
| Tesla: `412 Unregistered account` | Public key saved (✓)? Then **Register partner account**, or `curl -X POST https://YOUR-ADDRESS/api/register-partner -H "Authorization: Bearer YOUR_DASHBOARD_SECRET"` |
| Tesla: redirect URI mismatch | Copy it again from the Setup card; it must be exactly your address + `/auth/callback` |
| Forgot the dashboard password | Cloudflare → your Worker → Settings → Variables and Secrets → edit `DASHBOARD_SECRET` |
| Still stuck | Paste [AI-PROMPT.md](AI-PROMPT.md) into an AI and tell it what you see |
