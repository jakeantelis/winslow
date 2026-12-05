# Your own domain — or no domain at all

You don't need a domain to run this tracker. A domain is just nicer: a real URL instead of a workers.dev address. Cloudflare Access (email login with two-factor) works on both. This page covers both paths.

## Option A — your own domain + Cloudflare Access (recommended)

### 1. Get a domain

- **Buy one in Cloudflare Registrar** (recommended: [cloudflare.com/domains](https://www.cloudflare.com/domains/); ~$5–10/yr for most names, endings like `.fyi` about $5, no markup, auto-renew on). It's the same Cloudflare account Winslow runs on. Step by step:
  1. Cloudflare dashboard → **Domain Registration** (left sidebar) → **Register Domains**.
  2. Type the name you want (for example `mycartracker.com`) and click **Search**.
  3. Pick one from the results and click **Purchase**. Cloudflare charges the card on your account — no markup over the registry price, and most common endings (.com, .dev, .xyz, .fyi) are $5–10 a year.
  4. Leave **Auto-renew on** — if the domain expires, your dashboard goes dark. Leave **WHOIS privacy on** (Cloudflare includes it free) so your name and address are not listed publicly as the domain owner.
  5. That is it. The domain lands on Cloudflare DNS automatically — nothing to configure, no nameserver change, no DNS records to type. It is ready to point at your Worker in step 2 below.
- **Or use one you already own.** Add it to Cloudflare (dashboard → Add site), then point its nameservers at Cloudflare at your registrar. It takes a few minutes to go live.

You don't need `www` or anything fancy. A subdomain like `tracker.yourdomain.com` works fine, and so does the apex (`yourdomain.com`).

> **Private by default:** a domain on its own is not private — anyone who guesses the address can open the page. The privacy comes from step 4 below (Cloudflare Access + two-factor). Do not skip it if you want your dashboard private. A domain + Access + 2FA means only you, signed in with two-factor, can load the page.

### 2. Point the domain at the Worker

In the Cloudflare dashboard, open your Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain**, and add your domain (or subdomain). **This is the easy way, and the one we recommend:** the whole address goes to Winslow, so typing just `yourdomain.com` opens your dashboard.

**Prefer routes instead?** Add one route, `yourdomain.com/*`, pointing to this Worker. The Worker answers every path itself (`/`, `/dashboard`, `/api/…`, `/auth/…` and the public key).

If you list paths one at a time instead of using `/*`, include all of these, or something breaks:

| Route | Without it |
|---|---|
| `yourdomain.com/` | The plain address doesn't open your dashboard |
| `yourdomain.com/dashboard*` | No dashboard |
| `yourdomain.com/api/*` | The dashboard can't load your data |
| `yourdomain.com/auth/*` | Tesla's sign-in can't come back (see below) |
| `yourdomain.com/.well-known/*` | Tesla can't find your public key |

**The `/auth/*` route must be a wildcard.** An exact route for `/auth/callback` does not match Tesla's redirect URL because it carries a query string (`?code=...`), so the request falls through and times out (Cloudflare 522). Use the wildcard.

### 3. Host your Tesla public key

Tesla's domain validation checks that your app's public key is served at:

```
https://yourdomain.com/.well-known/appspecific/com.tesla.3p.public-key.pem
```

Generate an EC P-256 keypair:

```sh
openssl ecparam -genkey -name prime256v1 -noout -out tesla_private.pem
openssl ec -in tesla_private.pem -pubout -out tesla_public.pem
```

Then set the public key as a Worker secret:

```sh
npx wrangler secret put TESLA_PUBLIC_KEY_PEM < tesla_public.pem
```

The Worker serves it at that path from the secret, so the key never lives in the repo. The private key (`tesla_private.pem`) stays with you and is never shared. Test it with `curl https://yourdomain.com/.well-known/appspecific/com.tesla.3p.public-key.pem` — you should get the `-----BEGIN PUBLIC KEY-----` block back.

### 4. Lock it with Cloudflare Access (this is what makes it private)

Access is free for up to 50 people (Cloudflare Zero Trust free plan), so you can share the car's dashboard with a partner or family, and gives each of them their own email login. Turning on Zero Trust asks for a payment card even on the free plan; you aren't charged. Nobody else can even load the page. **A domain alone is not private. Access + two-factor is what makes it private.**

1. Cloudflare dashboard → Zero Trust → Access → Applications → Add an application → Self-hosted.
2. Application domain: your domain, with two paths: `dashboard*` and `api/*`. Covering both is best. If only `dashboard*` is covered, v54 and later still work: the page signs your browser in for its data. Leave `/.well-known/*` uncovered, because Tesla must fetch your public key there. Guest links and the MCP connection for your AI don't work through Access.
3. Add a policy: **Allow**, and add an Email rule with your email address (e.g. `you@example.com`).
4. **Require two-factor:** in the same policy, under **Require**, add **Authentication method → Two-factor authentication** (or "Require MFA"). Now opening the dashboard needs the Access sign-in **and** two-factor. Even if someone guesses your dashboard password, they cannot get in.
5. **Sign in once a month, not every day:** set the application's **Session Duration** to **1 month**, the longest Cloudflare allows (and the policy's, if it shows its own). The default is 24 hours.
6. **Turn on 2FA for your Cloudflare account too:** My Profile → Authentication → Two-Factor Authentication → set it up with your authenticator app. This protects the account itself, not just the dashboard.
7. **Optional: let Access replace the password.** In your Worker settings (or `wrangler.toml`), set the variable `TRUST_ACCESS_HEADER=1`. Then a request that Access really signed in skips the dashboard password. The Worker checks that Cloudflare verified the request itself, so a faked header on a path Access doesn't cover still gets the password page. Without the variable, you sign in to Access *and* type the password.
8. Save. Open `https://yourdomain.com/dashboard` in a private window — you should get an email-code login plus a two-factor prompt, and only your email works.

Without `TRUST_ACCESS_HEADER=1` there are two layers: Access gates the page and the API, and the dashboard password (`DASHBOARD_SECRET`) gates them again.

## Security precautions — read this before you share the link with anyone

Your dashboard shows your car's live location, its VIN, and (if you enable commands) can unlock and start it. Treat it like a key to the car. These are the rules:

**Do:**
- **Use a strong dashboard password.** `DASHBOARD_SECRET` should be long and random (20+ characters). Make it up with a password manager, not a word you use anywhere else.
- **Put it behind Cloudflare Access with two-factor** (step 4 above). This is the recommended setup. It is free and it is the single biggest thing you can do.
- **Keep your secrets in Cloudflare only.** `TESLA_CLIENT_SECRET`, `DASHBOARD_SECRET`, and the private key live as Worker secrets or on your computer. Never in the repo, never in chat, never in a screenshot, never in an email.
- **Keep the private key on your computer.** The `tesla_private.pem` file never leaves your machine. Only the public key goes to your tracker, saved from the Setup card or as a Worker secret.
- **Turn on auto-renew for the domain.** If it expires, the dashboard goes dark and someone else can buy the name.
- **Leave WHOIS privacy on.** Cloudflare includes it free — it keeps your name and address off the public domain record.
- **Revoke the guest link when you no longer need it.** Settings → Guest view → Revoke. A guest link shows battery and range only, but it is still a live link to your car — do not leave one lying around.
- **Rotate the dashboard password if you ever share it.** Change `DASHBOARD_SECRET` in Cloudflare and redeploy. The old password stops working immediately.

**Never:**
- **Never share the dashboard URL publicly.** Do not post it on social media, in a forum, or in a public repo. Anyone with the URL and the password (or a guest link) can see the car.
- **Never put a secret in the repo.** No client secret, no dashboard secret, no private key, no VIN, no real addresses. The leak sweep checks this before every push, but the rule is yours to keep.
- **Never enable vehicle commands on a deployment you do not fully control.** Commands can unlock and start the car. See COMMANDS.md.
- **Never use the same password for the dashboard as anywhere else.** If another site leaks it, your car is the next thing they try.
- **Never paste a secret into an AI chat, a forum post, or a support ticket.** If you need help, describe the problem in words, not by pasting the secret.

### 5. Tell Tesla about the domain

In your Tesla developer app ([developer.tesla.com](https://developer.tesla.com)):

- **Allowed Origin:** `https://yourdomain.com`
- **Allowed Redirect URI:** `https://yourdomain.com/auth/callback`
- **Domain for partner registration:** `yourdomain.com` (this is what `POST /api/register-partner` sends)

## Option B — no domain, workers.dev + dashboard password

Skip the domain entirely. When you deploy the Worker, Cloudflare gives it a URL like:

```
https://winslow.YOUR-SUBDOMAIN.workers.dev
```

Your dashboard lives at `https://winslow.YOUR-SUBDOMAIN.workers.dev/dashboard`. Everything works the same — polling, OAuth, API, MCP at `/api/mcp`, the public key at `/.well-known/appspecific/com.tesla.3p.public-key.pem`.

The differences:

- **The dashboard password is the lock**, unless you add Access. Make `DASHBOARD_SECRET` long and random. To add email login with two-factor on workers.dev, go to Workers & Pages → your Worker → **Access** → *Protect this Worker behind Access* and allow only your email, after Check my setup is all green. Tesla must reach your public key during setup, and guest links don't work while Access protects all traffic.
- **Tesla app settings use the workers.dev URL.** Allowed Origin: `https://winslow.YOUR-SUBDOMAIN.workers.dev`. Redirect URI: `https://winslow.YOUR-SUBDOMAIN.workers.dev/auth/callback`. Partner registration domain: `winslow.YOUR-SUBDOMAIN.workers.dev`.
- **You can switch to a domain later.** Add a custom domain to the Worker whenever you want, update the Tesla app settings to the new domain, and re-run partner registration. Nothing in the database changes.

## Switching from B to A later

Nothing is lost. Add the custom domain to the Worker, update the Tesla developer app (origin + redirect URI), re-run `POST /api/register-partner` with the new domain, set up the Access app, and you're done. Your snapshots, trips, charges, and settings all stay in the same D1 database.
