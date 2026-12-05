# Winslow: Easy Start (15 to 25 minutes, free, no code)

You'll end up with your own private Tesla dashboard, hosted in your own free Cloudflare account. You don't need to code, buy a domain, or enter a credit card. (The one optional extra that asks for a card, Cloudflare's two-factor sign-in, is marked below.)

Two ways through this page:

- **Do it yourself:** follow the steps below. About 15 minutes if you already have Cloudflare and GitHub accounts, about 25 if you're making them.
- **Let an AI help:** paste [AI-PROMPT.md](AI-PROMPT.md) into Claude or ChatGPT. It guides you through the same steps, and you type every password yourself. It takes about as long as doing it yourself, sometimes a little longer: it makes the setup easier, not faster. (On GitHub, open the file and use the copy button at the top right of the grey box.)

**You need:**
- Your Tesla account (the login you use in the Tesla app).
- An email address for a free Cloudflare account.
- A free **GitHub** account. The Deploy button puts your own copy of Winslow there, and that copy is how updates reach you later. [Make one here](https://github.com/signup) if you don't have one.

---

## Step 1: Deploy to Cloudflare (3 minutes, plus 5–10 if you're making accounts)

1. Click this button:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jakeantelis/winslow)

2. Sign in to Cloudflare, or create a free account. No card is needed. A new account sends you an email: confirm it before you go on.
3. Cloudflare asks to connect your GitHub account and to **Authorize** Cloudflare Workers and Pages. That's expected: it makes your copy of Winslow there. A private copy is fine. Keep the name `winslow` (if it's taken in your account, use `winslow-2`).
4. Cloudflare asks for **one** thing, `DASHBOARD_SECRET`. This is a password you make up for your dashboard:
   - **16 characters or more**, or Winslow won't use it. 20+ is better. Your password manager can generate one.
   - **Save it in your password manager now.** There's no "forgot password" link (if you lose it, see [If something's stuck](#if-somethings-stuck) to set a new one).
5. Click **Deploy** and wait for it to finish. Cloudflare shows your new address, something like `https://winslow.yourname.workers.dev`.

## Step 2: Open your dashboard (1 minute)

1. Open your address, for example `https://winslow.yourname.workers.dev`. It goes to your dashboard by itself.
2. Sign in with the password from step 1. If you see **Set your dashboard password** instead, the password is missing or under 16 characters; that page shows the fix.
3. Find the **Setup** card. Everything else happens there, with copy buttons for every value.

## Step 3: Make your Tesla developer app (5–10 minutes)

This sounds technical but it's a form. It lets your dashboard read your car, and only yours.

1. In the Setup card, tap **Open the Tesla developer site** (or go to [developer.tesla.com](https://developer.tesla.com)) and sign in with your Tesla account.
2. Click **Create an application**.
3. Fill in the form, copying each value from the Setup card with its **Copy** button:
   - **Name:** anything without the word "Tesla" (Tesla rejects that). "My Car Dashboard" is fine.
   - **Allowed Origin:** your dashboard's address with nothing after it, like `https://winslow.yourname.workers.dev` (no `/dashboard`). The Setup card's Copy button gives you exactly this.
   - **Redirect URI:** your address + `/auth/callback`.
   - **Scopes:** tick `vehicle_device_data` and `vehicle_location` (plus `openid` and `offline_access` if listed). These are read-only. Leave `vehicle_cmds` unticked.
   - **Billing:** set the limit to **$0** and don't add a payment method. Tesla's $10/month free credit covers Winslow many times over.
4. Click **Create**. Tesla shows a **Client ID** and a **Client Secret**.
5. Back in the Setup card, tap **Paste my Client ID and Secret** to jump to the two boxes. Paste each one, then tap **Save**.

## Step 4: Connect your Tesla (3–5 minutes)

In the Setup card:

1. Tap **Check my setup**. Every red line has a button that fixes it. Tap them top to bottom:
   - **Make and save my key** makes your Tesla public key and saves it, in one tap.
   - **Connect Tesla account**: sign in to Tesla and tap **Allow**. Winslow then finds your region and registers itself with Tesla, all on its own.
   - **Register now** only shows if that registration needs a retry.
2. "First data from the car" turns green by itself the first time the car is awake (a drive, or opening the Tesla app). Winslow checks every 15 minutes until then (for up to 3 days, then at your normal interval) and never wakes the car. Impatient? Open the Tesla app, which wakes the car.

Want vehicle commands one day? Right after **Make and save my key**, open **Show the detailed steps** and tap **Download private key**, and keep the file on your computer. Do it straight away: the private key lives only in that page until you leave it, and it can't be downloaded later.

## Step 5: Finish (optional, 2 minutes)

1. Once the first data is in, a short **setup wizard** asks lease, buy or finance, your payment, and your electricity rate. Skip anything you don't know, and change it any time in Settings.

**Done.** Winslow now checks your car on its own: it looks every 30 minutes to see whether the car is awake (change it in Settings → Look for the car every), and reads its data at most every 30 minutes while it is. It never wakes the car.

---

## Keep it up to date

When the dashboard says a new version is out: open your copy of Winslow on GitHub (the Deploy button made it in your account) → **Actions** → **Update Winslow** → **Run workflow**. Cloudflare redeploys by itself in a minute or two. Your data and settings stay as they are.

Set up from a terminal instead of the Deploy button? Nothing redeploys by itself for you; see [Update to a new version](../README.md#update-to-a-new-version) in the README.

## Optional extras (see Levels in the README for more)

- **Put it on your phone's home screen (or your Mac or PC's Dock or taskbar).** Open your dashboard and tap **Add to my phone** in the Setup card (once setup is finished the card hides; then use your browser's own Share → **Add to Home Screen**). On Android, and in Chrome or Edge on a computer, that installs it in one tap; on iPhone (Safari or Chrome) and in Safari on a Mac it shows the taps it needs (Share → **Add to Home Screen**, or File → **Add to Dock** in Safari on a Mac).
- **Add two-factor sign-in (recommended once everything is green).** After Check my setup is all green, tap **Open my Worker in Cloudflare** in the Setup card (or [open it here](https://dash.cloudflare.com/?to=/:account/workers-and-pages)) → your Worker → **Access** → *Protect this Worker behind Access* → allow only your email, and require two-factor. Then, in Zero Trust → Access → Applications → **Winslow** → set **Session Duration** to **1 month** (the longest Cloudflare allows; set the policy's session to 1 month too if it shows its own), so you sign in once a month instead of every day. Guest links and the AI connection stop working while this protects all traffic. Cloudflare asks for a card to turn on Zero Trust, even on the free plan; you aren't charged. Using your own domain? See [DOMAIN.md](DOMAIN.md).
- **Get alerts by email.** [Make a free Resend API key](https://resend.com/api-keys), add it as the `RESEND_API_KEY` secret in Cloudflare, (Cloudflare: Workers & Pages → your Worker → Settings → Variables and Secrets → Add → Type: Secret), then fill in "Email for alerts" and "Email alerts come from" in Settings.
- **Ask your AI about your car.** See the MCP section in the [README](../README.md#ask-your-ai-about-your-car-mcp).

## If something's stuck

- **Start with Check my setup.** It names the exact problem.
- **Cloudflare's build failed?** Open the failed build's log and copy the last 30 or so lines. Paste them into an AI, or open an issue on GitHub. Clicking Deploy again won't fix it.
- **"Too many wrong passwords"?** Ten wrong tries lock sign-in for 15 minutes. Wait, then try again.
- **Forgot your dashboard password?** In Cloudflare: Workers & Pages → your Worker → Settings → Variables and Secrets → edit `DASHBOARD_SECRET`.
- **Tesla says the redirect URI doesn't match?** Copy it again with the Setup card's Copy button. It must be exactly your address + `/auth/callback`.
- **Still stuck?** Paste [AI-PROMPT.md](AI-PROMPT.md) into an AI and tell it what you see.
