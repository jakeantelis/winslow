<p align="center"><img src="icon.png" alt="Winslow icon: an outlined W with a lightning bolt and a car roofline" width="96"></p>

# Winslow — EV Tracker

**A free, open-source dashboard for your Tesla, leased, financed or owned.** Every trip, what charging really costs, your estimated cost per mile, your battery's health over time, recalls, alerts and more. Hosted on your own Cloudflare account, where only you can see it. Open source: set it up in an afternoon, then make it your own.

*A small side project: I built Winslow for my own car, with my own design and preset settings. You connect your own data, and you can change anything you like.*

<p align="center">
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/jakeantelis/winslow"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" height="32"></a>
</p>

<p align="center">
  <a href="https://antelislabs.com/winslow/demo"><b>▶ Try the live demo</b></a> &nbsp;·&nbsp;
  <a href="docs/EASY_START.md"><b>Step-by-step guide</b></a> &nbsp;·&nbsp;
  <a href="docs/AI-PROMPT.md"><b>Let an AI set it up</b></a>
</p>

<p align="center">
  <sub><b>Free accounts you'll need:</b>
  <a href="https://github.com/signup">GitHub sign-up</a> ·
  <a href="https://dash.cloudflare.com/sign-up">Cloudflare sign-up</a> ·
  <a href="https://developer.tesla.com">Tesla developer site</a> (your usual Tesla sign-in) &nbsp;|&nbsp;
  <b>Optional:</b> <a href="https://www.cloudflare.com/domains/">your own domain</a></sub>
</p>

<p align="center">
  <img src="docs/screenshots/overview.jpg" alt="Winslow overview on a phone: car, a tire alert, battery ring, range and odometer" width="260">
  <img src="docs/screenshots/trips.jpg" alt="Trips list with tags like commute and errands" width="260">
  <img src="docs/screenshots/costs.jpg" alt="Costs: monthly core cost, true costs breakdown, cost per mile" width="260">
</p>

<p align="center">
  <img src="docs/screenshots/desktop.jpg" alt="Winslow on a computer: the full tab bar, the car, a tire alert, and battery, range, odometer and status cards side by side" width="820">
</p>

<sub>The same dashboard on a phone and on a computer, shown with sample data from a demo car. Yours fills in with your own trips, charging and costs.</sub>

## What it does

Winslow is a private dashboard for your Tesla. It keeps what the Tesla app doesn't: every trip, what each charge cost, your true cost per mile, whether you're on pace for your lease, and how the battery holds up over months.

- **$0 a month.** Cloudflare's free tier hosts it. Tesla's $10/month API credit covers the data, with the billing limit set to $0. No card needed to run it.
- **Yours alone.** It runs in *your* Cloudflare account with *your* Tesla developer app. The author can't see your car. Its only outside lookups are listed under [Privacy and security](#privacy-and-security).
- **Read-only and gentle.** It never wakes the car and never sends commands (unless you opt in).
- **Works on your phone** like an app, from your Home Screen. No App Store needed.
- **Free software you run yourself,** at your own risk. Winslow isn't a service: nobody runs it for you, and its author never sees your car or your data. See [Legal](#legal-use-at-your-own-risk).

## How it works

<p align="center"><img src="docs/setup-steps.svg" alt="Set up in 4 steps: Deploy, Sign in, Connect Tesla, Done" width="860"></p>

1. **A finished dashboard, ready to go.** The screens, charts, alerts, reports and settings are all built. You don't design or code anything. The Deploy button copies Winslow into your own free Cloudflare and GitHub accounts.
2. **Your Tesla fills it in.** You make a free Tesla developer app and connect it. From then on your copy reads the car while it's awake and fills the dashboard with your own trips, charges, costs and battery history. It all stays in your own database.
3. **An AI can set it up with you.** Not technical? Paste [one prompt](docs/AI-PROMPT.md) into ChatGPT, Claude, Gemini, Grok, Copilot or another AI, and it walks you through every click. Later, the same AI can [answer questions about your car](#ask-your-ai-about-your-car-mcp) and [keep Winslow updated](#let-your-ai-help-run-winslow).

**Try it before you set anything up:** the [live demo](https://antelislabs.com/winslow/demo) is the real dashboard, running in your browser with a demo car and sample data. Click around; nothing is saved.

> **Why I built it.** I wanted a few things the Tesla app doesn't keep for me: what charging really costs me month to month, whether I'm on pace for my lease miles, my true cost per mile, and how the battery holds up over time. There are good paid trackers out there with far more features. Winslow isn't trying to be one of them. It's meant to stay free (or close to it), simple and useful, and to sit next to the Tesla app, not replace it. I run it on my own Model Y and I'm sharing the whole thing so anyone can do the same. — Jake

**Want more later?** Phone alerts, more frequent checks, your own domain, asking your AI, even live streaming on a free server: see [Levels](#levels-start-quick-add-more-later). All optional; the defaults cost $0.

### Why Winslow, next to the Tesla app

Winslow doesn't replace the Tesla app. Keep using it to drive, unlock and climate the car. The Tesla app is about **right now**. Winslow is about **your history and your money**, on a page that's yours.

| | Tesla app | Winslow |
|---|---|---|
| Live battery, range, lock state | ✓ | ✓ |
| Control the car | ✓ | Off by default (read-only) |
| Every trip, tagged (work, errands, road trip), exportable to CSV | Limited | ✓ |
| What each *home* charge cost you | — | ✓ |
| True cost per mile: payment, insurance, charging, tires, tolls | — | ✓ |
| Lease pacing ("on track for my allowance?") and buy-vs-return | — | ✓ |
| Battery health trend over months | — | ✓ |
| Tire pressure history, plus email alerts (low tire, low battery, plug in, Sentry left on) | Live only | ✓ |
| A guest link that shows battery, range and lock state, never location or costs | — | ✓ |
| Ask Claude or ChatGPT about your car | — | ✓ |
| Your data in your own database, exportable | — | ✓ |
| Your look: photos, colors, card order, km/°C, privacy mode | — | ✓ |

**And versus other trackers:** the paid tracking services keep your data on their servers for a monthly fee, and the free self-hosted ones need an always-on computer of your own running Docker. Winslow is free, needs no computer of your own, and your data stays in your own account.

## Set it up (15 to 25 minutes, no code)

<p align="center"><a href="https://deploy.workers.cloudflare.com/?url=https://github.com/jakeantelis/winslow"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" height="32"></a></p>

**Cloudflare is the key, whichever way you pick.** With an AI or on your own, Winslow runs on your own free Cloudflare account: Cloudflare hosts it as your own small web app, with its own address, its own database and a sign-in only you know. That's why it costs $0: no server to rent and nothing running at home.

**Pick how you want to do it.** Every path ends in the same place, and the dashboard's **Check my setup** tells you what's left and how to fix it, so you can't get lost.

| You are | Do this | You do | About how long |
|---|---|---|---|
| **Not technical, with an AI that can use your browser** | Paste [AI-PROMPT.md](docs/AI-PROMPT.md) into it (for example Claude in Chrome or ChatGPT's agent mode). It opens the pages and clicks through every step while you watch. | Sign in, type your passwords, and say OK before Deploy, Create and Allow. The AI never types a password or secret. | 15–25 minutes, sometimes more |
| **Not technical, with a chat AI** | Paste the same [AI-PROMPT.md](docs/AI-PROMPT.md) into Claude, ChatGPT or Gemini. It tells you what to click, one step at a time, and you can ask it anything along the way. | The clicking, with help. | 15–25 minutes |
| **Comfortable with websites, no AI** | Follow [EASY_START.md](docs/EASY_START.md), click by click. Each step says how long it takes. | Everything. | 15–25 minutes |
| **Developer, terminal** | `npx wrangler login`, then `./setup.sh`. [SETUP.md](docs/SETUP.md) has every step and the details. | Everything, from the command line. | 10–15 minutes |
| **Developer, with an AI coding agent** (Claude Code, Codex, Cursor) | Clone the repo and ask the agent to follow [SETUP.md](docs/SETUP.md). It runs the commands. | Sign in when a page opens, type the secrets when asked, and create the Tesla app on Tesla's site. | 10–15 minutes |

An AI makes it easier, not faster: a browser AI clicks slowly and stops at every sign-in, so it can take a little longer than doing it yourself. Its help is that you don't have to figure anything out.

### The usual way: the Deploy button

**Before you start**, check these off:

- [ ] A free [Cloudflare account](https://dash.cloudflare.com/sign-up) (no card)
- [ ] A free [GitHub account](https://github.com/signup) (it holds your copy, and updates arrive through it)
- [ ] Your Tesla sign-in (the same one as the Tesla app)
- [ ] ⭐ Recommended: a password manager open, to save a new password of 16+ characters
- [ ] 15 minutes if you already have the accounts, about 25 if you're making them

No card, no domain, no terminal, no computer left running.

1. **Click Deploy to Cloudflare** (above). Cloudflare asks to connect your GitHub account and to **Authorize** it: that's expected. It puts your own copy of Winslow there, which is also how updates reach you later. Then it asks for one thing: a dashboard password you make up (`DASHBOARD_SECRET`), **16 characters or more**. Save it in your password manager.
2. **Open your dashboard** at the address Cloudflare shows you (for example `https://winslow.yourname.workers.dev`). Sign in with that password.
3. **Follow the Setup card.** It walks you through:
   - **Making your free Tesla developer app**, with your exact addresses ready to copy.
   - **Pasting the app's Client ID and Secret** into the card.
   - **Generating your public key** with one click.
   - **Connecting your Tesla account.**

   Winslow then finds your region and registers itself with Tesla on its own. **Check my setup** shows a ✓ for each step. Anything red has a one-tap fix button: **Open the Tesla developer site**, **Make and save my key**, **Connect Tesla account**, **Register now**, **Refresh now**.

   Your first data arrives by itself the first time the car is awake (a drive, or opening the Tesla app). Until then Winslow checks every 15 minutes, for up to 3 days, and never wakes the car.
4. **⭐ Recommended: answer the short setup wizard** (3 questions) once the first data is in: lease, buy or finance, your numbers, your rates. Every answer is optional and can be changed later, but your costs, cost per mile and lease pacing come from these numbers.

Times are for active work. The first data arrives the next time the car wakes up, which may be a few minutes or the next morning; you don't need to wait at the screen.

That's the whole quick setup. Everything else is an add-on, recommended or optional; see [Levels](#levels-start-quick-add-more-later).

**One-click links:** [Deploy](https://deploy.workers.cloudflare.com/?url=https://github.com/jakeantelis/winslow) · [Tesla developer site](https://developer.tesla.com) · [Your Cloudflare Workers](https://dash.cloudflare.com/?to=/:account/workers-and-pages) · [AI prompt](docs/AI-PROMPT.md) (GitHub's copy button is at the top right of the box)

### If something goes wrong

| You see | What it means | Do this |
|---|---|---|
| Cloudflare's build fails with a log | The deploy didn't finish | Copy the last 30 or so lines of the log and [open an issue](https://github.com/jakeantelis/winslow/issues), or paste them into an AI. Clicking Deploy again won't fix it. |
| Cloudflare says the name is taken | You already have a Worker called `winslow` | Use `winslow-2`. |
| **Set your dashboard password** | `DASHBOARD_SECRET` is missing or under 16 characters | The page shows where to fix it in Cloudflare. |
| "Too many wrong passwords" | Ten wrong tries in 15 minutes | Wait 15 minutes. |
| Tesla says the redirect URI doesn't match | The Redirect URI in your Tesla app isn't exactly your address + `/auth/callback` | Set it again with the Setup card's Copy button, save, then **Connect Tesla account** again. |
| "First data from the car" isn't green yet | The car hasn't been awake since you connected | Nothing is wrong. It turns green the next time you drive or open the Tesla app. |

## What you get

<p align="center"><img src="docs/features.svg" alt="What Winslow shows you: battery and range, every trip, charging cost, true cost per mile, lease pacing, battery health, tires and alerts, location and weather, ask your car" width="860"></p>

- **Live status:** battery, range, odometer, charging, locked/Sentry, inside and outside temperature.
- **Trips:** worked out from the car's odometer between checks, taggable (work, errands, road trip), exportable as CSV. Short errands between two checks show up as one trip (see [what it can't do](#what-winslow-cant-do)).
- **Charging:** each charging session Winslow sees, with kWh and cost, split into home vs Supercharger. A short charge between two checks can be missed.
- **True cost:** payment + insurance + charging + maintenance + anything you log (tires, tolls, washes), and your real cost per mile.
- **Lease, loan or owned:** lease pacing vs your allowance, a buy-vs-return planner, or a loan summary.
- **Battery health:** full-charge range trend and degradation, using your car's battery size and EPA range (set in Settings).
- **Renewals and warranty:** insurance and registration renewal dates, lease end, and basic and battery warranty countdowns (by date or miles), with reminder emails.
- **Software history:** each version the car has run, when it arrived, and the car's energy use on trips while it ran.
- **Monthly reports:** a home-charging statement (each session at Home, its kWh and cost, to claim home electricity back from an employer; it's an estimate from your home rate, not a meter reading) and mileage by purpose (Business, Commute, Personal from your trip tags, with an optional per-mile rate). Download as CSV or print.
- **Recalls (US):** NHTSA's recall list for your model and year, newest first, marked software fix or service visit, with an email when a new one is added. A recall listed for a model year may not apply to your car, so it links to NHTSA's lookup, where you can enter your VIN yourself.
- **Tires, service and alerts:** pressures with a trend, a slow-leak warning (one tire losing pressure against the other three), Tesla service visits, maintenance reminders. Alerts cover low tire, low battery, plug-in reminder, Sentry left on and charge done. They can pop up as notifications on your phone or computer, sent by your own Worker, or be emailed via Resend.
- **Location and weather:** last known spot, the weather there, nearby Superchargers.
- **Make it yours:** car photo upload, your own photo, 13 backgrounds (8 photos made for Winslow, plus 5 plain styles) or your own, accent color, card order, miles or km, °F or °C, currency, and a privacy mode that hides your location, VIN and costs for screenshots.
- **Share safely:** a guest link that shows battery, range, charging state, lock state, the odometer and the car's name. Never location, costs, trips or the VIN.
- **Ask your AI:** a built-in MCP server lets Claude or ChatGPT read your car ([below](#ask-your-ai-about-your-car-mcp)).
- **Optional vehicle commands** (off by default): lock, climate, charging and more. See [COMMANDS.md](docs/COMMANDS.md); modern cars also need Tesla's signing proxy.

## Built on Cloudflare

<p align="center"><img src="docs/architecture.svg" alt="How Winslow works: your Tesla → Tesla Fleet API → a Cloudflare Worker on a 15-minute Cron Trigger → D1 database → your dashboard, optionally behind Cloudflare Access" width="760"></p>

Winslow is one Cloudflare Worker and one D1 database, nothing else to run:

- **Workers:** the whole backend and the dashboard, served from your account's edge.
- **Cron Triggers:** the Worker ticks every 15 minutes and looks at the car every 30 minutes by default (Settings → **Look for the car every** offers 15 minutes up to 4 times a day, with the cost of each). Each look reads only the vehicle list, which never wakes the car; the full data read happens only while the car is already awake, at most every 30 minutes. At most about $3 a month of Tesla's $10 free credit by default.
- **D1:** your snapshots, trips, charges and settings, in your own SQLite database. The Worker creates its tables on first run.
- **Access (optional):** put the dashboard behind Cloudflare Access for sign-in with two-factor, on your own domain or your `workers.dev` address.

It's built to stay inside the Workers Free plan as your history grows. The test suite enforces Cloudflare's 50-subrequest-per-request limit.

Why it's built this way (never waking the car, staying at $0, the serverless demo, safe updates): [Design notes](docs/DESIGN.md).

## Cost: $0/month

| Thing | Price |
|---|---|
| Cloudflare Workers + D1 + Cron Triggers | $0 (free plan) |
| Tesla Fleet API | $0: about $3 of the $10/month free credit at the default 30-minute checks (about $6 at 15 minutes) |
| Your own domain (optional) | about $5–10/year |

Set your Tesla billing limit to **$0** and add no payment method. Then a bill is impossible: if usage ever passed the credit, Tesla would pause the app instead of charging you.

## Privacy and security

- **Self-hosted, for real.** Your Worker, your database, your Tesla app. There's no shared backend, no telemetry and no analytics. Every outside service it talks to is listed below. Nobody else, including the author, can see your car.
- **Every outside service, and what it sees:**

  | Service | Why | What it receives |
  |---|---|---|
  | Tesla Fleet API | Your car's data | Your Tesla sign-in token (that's how it works) |
  | Open-Meteo | Weather where the car is, cached 20 minutes | The car's last location, rounded to about 1 km |
  | OpenStreetMap (Nominatim) | The town name for that location, cached a day | The car's last location, rounded to about 1 km |
  | OpenStreetMap map tiles | The map on your dashboard (loaded by your browser) | The map area you're viewing, and your IP address |
  | unpkg | The map library (loaded by your browser, pinned to its exact file) | Your IP address |
  | GitHub | Once a day, is there a new version? (Settings can turn it off) | Nothing about you or the car |
  | NHTSA | Once a week, recalls for your model (Settings can turn it off) | The make, model and year, such as "Tesla Model Y 2023". Never the VIN |
  | Your browser's push service (Apple, Google or Mozilla) | Notifications, only on devices where you turn them on | The alert, encrypted so only your device can read it |
  | Resend | Alert emails, only if you set them up | The alert text and your email address |

  The Worker's own calls come from Cloudflare, not from your home or phone.
- **Read-only by default, and why.** Winslow is for the *information* the Tesla app doesn't keep: your history, what charging costs, your lease, your battery over time. Controlling the car (unlocking, climate, charging) is already done well by the Tesla app, so Winslow leaves that to it. Being read-only also means:
  - **A leaked password can't unlock or start your car.** Someone who got in could see data, but couldn't touch the car. Winslow's Tesla sign-in can't send commands at all, because it only asks Tesla for `vehicle_device_data` and `vehicle_location`.
  - **No battery drain.** Winslow never wakes the car; it only reads it while it's already awake.
  - **Less to go wrong.** Nothing Winslow does can change anything on the car.

  Commands are there if you really want them, but you have to opt in on purpose: see [COMMANDS.md](docs/COMMANDS.md).
- **Password plus session cookie.** The dashboard password is checked once, then an HttpOnly cookie keeps you in (1 day to 1 year, your choice). Wrong passwords are limited to 10 per 15 minutes. **Sign out everywhere** in Settings ends every session.
- **Secrets never reach the browser.** Your Tesla Client Secret is stored in your own database (or as a Cloudflare secret) and is never sent back to any page.
- **Two-factor sign-in (recommended).** Once **Check my setup** is all green, put the dashboard behind Cloudflare Access (free for up to 50 people, so you can share it with a partner or family) with a two-factor policy. Turning on Zero Trust asks for a payment card even on the free plan; you aren't charged. On `workers.dev`: Workers & Pages → your Worker → **Access** → *Protect this Worker behind Access*. On your own domain: see [DOMAIN.md](docs/DOMAIN.md). Name the Access application **Winslow**: that name shows on the sign-in page. Then, in Zero Trust → Access → Applications → **Winslow** → set **Session Duration** to **1 month** (the longest Cloudflare allows; set the policy's session to 1 month too if it shows its own). The default is 24 hours, which means a new sign-in every day, also in the home-screen app. Then opening the dashboard needs your Access sign-in *and* the password. Wait until setup is done, because Tesla must reach your public key while registering. Once your car is connected, the Today screen reminds you (tap **Not now** to hide it). Guest links and the MCP connection for your AI don't work while Access protects all traffic.

- **Single sign-on (SSO).** Cloudflare Access is also how you get SSO: sign in with Google, GitHub, Microsoft or any OpenID Connect or SAML provider, free for up to 50 people. That's what we recommend, since Winslow already runs on Cloudflare. Prefer another identity service, such as WorkOS (its free plan covers small apps)? Winslow has no built-in integration for it, so that needs code changes.

### Good security habits

A few minutes here keeps your car's data yours. ⭐ marks what we'd do first.

- [ ] ⭐ **A long, unique dashboard password** (20+ characters), saved in a password manager and used nowhere else.
- [ ] ⭐ **Two-step sign-in on the accounts behind Winslow:** your Tesla account, Cloudflare and GitHub. Whoever gets into those can get into Winslow.
- [ ] ⭐ **Two-factor sign-in on the dashboard** with Cloudflare Access, once **Check my setup** is all green (see above).
- [ ] ⭐ **Share the guest link, never your dashboard link or password.** The guest link shows no location, costs or trips, and you can turn it off.
- [ ] **Keep Winslow updated.** When the dashboard says a new version is out, run **Update Winslow** (about a minute).
- [ ] **Keep vehicle commands off** unless you truly need them.
- [ ] **Never paste secrets** (passwords, the Tesla Client Secret, API keys, tokens) into chats, issues or screenshots. Your VIN and home address stay out too.
- [ ] **Lost a phone, or signed in on someone else's computer?** Settings → **Sign out everywhere**, then change your dashboard password.
- [ ] **Think your Tesla access leaked?** Remove the app's access in your Tesla account, then tap **Connect Tesla account** again. For a clean slate, make a new Client Secret on developer.tesla.com and save it in the Setup card.

## Ask your AI about your car (MCP)

The Worker runs a Model Context Protocol server at `https://YOUR-ADDRESS/api/mcp`. Claude, ChatGPT, Cursor and others can read your car with your dashboard password as a Bearer token. It doesn't work through Cloudflare Access, because an AI client can't do the Access sign-in.

Read-only tools: `get_vehicle_status`, `get_trips`, `get_charges`, `get_stats`, `get_service_history`, `get_api_usage`, `get_location`. The write tools (`poll_now`, `set_home_rate`) stay off unless you set the Worker variable `MCP_WRITE_ENABLED=1`; `send_command` also needs `COMMANDS_ENABLED=1`.

```json
{
  "mcpServers": {
    "winslow": {
      "url": "https://YOUR-ADDRESS/api/mcp",
      "transport": "http",
      "headers": { "Authorization": "Bearer YOUR_DASHBOARD_SECRET" }
    }
  }
}
```

Then ask: *"What's my battery and range, and how much did charging cost this month?"*

## Let your AI help run Winslow

Connect your AI (Claude, ChatGPT, Cursor or another agent) to the services Winslow runs on, and it can look after Winslow for you. Each connection is **optional**, and each is a separate sign-in that you approve.

| Connect | Your AI can | Ask it |
|---|---|---|
| **Winslow** (its own connector, [above](#ask-your-ai-about-your-car-mcp)) | Read your car: battery, trips, charging costs, service history, API usage | *"How much did charging cost me in October, and is that more than September?"* |
| **GitHub** ([GitHub's connector](https://github.com/github/github-mcp-server)) | Tell you if a new Winslow version is out, run **Update Winslow** for you, read the log if an update fails, and write up an issue | *"Is my Winslow copy behind? If so, run the Update Winslow workflow."* |
| **Cloudflare** ([Cloudflare's connector](https://github.com/cloudflare/mcp-server-cloudflare)) | Check that the latest deploy worked, read the build log and error logs, show your free-plan usage, and look things up in your Winslow database | *"My dashboard is blank. Check my winslow Worker's latest deployment and its error logs."* |

**Tesla has no official AI connector.** Winslow is that connector: it's how your AI reads your car, read-only.

**Ground rules that keep it safe:**
- **Secrets stay out of chats.** Type passwords, the Tesla Client Secret and API keys into Cloudflare's or Tesla's own pages yourself, not into the AI.
- **Give the least access that works.** Read-only is enough for questions and checks. Allow writing only for the jobs that need it, like running an update.
- **Have it ask first** before it deploys, deletes anything, or changes a setting. Never let it delete your D1 database: that's your history.

## Your link: pick what suits you

| Option | What it looks like | Cost | Effort |
|---|---|---|---|
| **The free address** (default) | `https://winslow.yourname.workers.dev`. It opens your dashboard directly | Free | Nothing: you get it when you deploy |
| ⭐ **Home-screen icon** (recommended) | One tap on your phone or computer, no address to type | Free | 1 minute: [Add it to your phone](#add-it-to-your-phone-or-computer-app-shortcut) |
| **Bookmark** | Your dashboard in a browser tab | Free | A few seconds |
| **Your own domain** | `https://car.yourname.com` | $5–10 a year | 15 minutes: buy it at [Cloudflare](https://www.cloudflare.com/domains/), then [DOMAIN.md](docs/DOMAIN.md). Add it as a **Custom domain** so the plain address opens the dashboard |

**Sharing with family or friends?** Don't give them your dashboard link. Settings → **Guest view** → **Create guest link** makes a separate link that shows only battery, range, charging and lock state, the odometer and the car's name. It never shows location, costs, trips or the VIN, and you can turn it off any time. (Guest links don't work while Cloudflare Access protects all traffic.)

## Add it to your phone or computer (app shortcut)

**Why there's no App Store app:** on purpose. An app would mean someone else's servers holding your Tesla keys and your car's history. With Winslow you own the keys, the data and the setup, and setting it up yourself is part of the fun. The dashboard is already built for phones, so you save it to your Home Screen and it works like an app: its own icon, its own window, notifications. There's nothing to download from a store and nothing to update by hand.


**Fastest:** open your dashboard and tap **Add to my phone** in the Setup card. Where the browser allows it (Android, Chrome and Edge on a computer) that's the whole job; anywhere else it shows the taps for your browser. On Android, long-press the icon to jump straight to Trips, Charging, Costs or Settings.

**iPhone or iPad (Safari, Chrome or Edge, iOS 16.4 or later):**
1. Open your dashboard and sign in.
2. Tap **Share** (the square with the up arrow; in Chrome it's next to the address bar).
3. Tap **Add to Home Screen**, then **Add**.

Phone notifications on iPhone work from this Home Screen app.

**Android (Chrome):**
1. Open your dashboard in **Chrome** and sign in.
2. Tap the **⋮** menu.
3. Tap **Add to Home screen** (or **Install app**), then **Add**.

**Mac:**
- **Safari** (macOS Sonoma or later): **File → Add to Dock**.
- **Chrome:** **⋮ → Cast, save and share → Install page as app**.
- **Edge:** **⋯ → Apps → Install this site as an app**.

**Windows (Chrome or Edge):** the same Chrome or Edge menu as on a Mac. Then right-click its icon to pin it to the taskbar or Start.

**Any other browser (Firefox and others):** bookmark your dashboard address. It works the same, just inside a browser tab.

If you use Cloudflare Access, the shortcut asks you to sign in again when your Access session ends: every day with Cloudflare's default of 24 hours, or once a month after you set the session to 1 month (see Two-factor sign-in above).

**Add it after you've signed in,** with your dashboard on screen. If you add it from the Cloudflare Access sign-in page, your phone names the icon after that page. You can also rename it in the Add to Home Screen box before tapping **Add**.

## Ownership: lease, buy, or finance

Pick yours in the setup wizard or in Settings, and the dashboard changes to match:

- **Lease:** pacing against your mileage allowance, projected overage, and a buy-vs-return planner with residual and disposition fee.
- **Buy outright:** a simple "owned" summary. Your monthly cost is insurance + charging.
- **Finance:** loan payment, balance, months left and what's left to pay.

## Levels: start quick, add more later

<p align="center"><img src="docs/do-more.svg" alt="Optional upgrades: two-factor sign-in, home-screen app, email alerts, your own domain, ask your AI, live streaming, vehicle commands" width="860"></p>

**Quick (the default).** [Set it up](#set-it-up-15-to-25-minutes-no-code) above: one password to sign in, the car checked every 30 minutes, $0. This is all most people need.

**Add-ons, any time, in any order.** **⭐ Recommended** means worth doing: it's quick and makes Winslow safer or more useful. Everything else is **optional**: nice to have, skip it freely.

| Option | | What you get | Time | Cost | How |
|---|---|---|---|---|---|
| 📱 **Home-screen app** | ⭐ Recommended | Its own icon and window on your phone or computer | 1 min | Free | [Add it to your phone](#add-it-to-your-phone-or-computer-app-shortcut) |
| 🔔 **Phone notifications** | ⭐ Recommended | Low tire, low battery, plug-in and Sentry alerts on your phone | 1 min | Free | Settings → Alerts → **Turn on here** (on iPhone, from the Home Screen app, iOS 16.4+) |
| ⏱️ **Check more often** | Optional | Fresher data, down to every 30 minutes | 1 min | Free, inside Tesla's monthly credit | Settings → **Checks** |
| ✉️ **Email alerts** | Optional | The same alerts by email | 10 min | Free | A free [Resend API key](https://resend.com/api-keys) as the `RESEND_API_KEY` secret, then the two email fields in Settings |
| 🔐 **Two-factor sign-in** | ⭐ Recommended | An email code in front of your password. Do it once setup is all green | 5 min | Free (Cloudflare asks for a card to turn on Zero Trust) | [Privacy and security](#privacy-and-security) |
| 🌐 **Your own domain** | Optional | `car.yourname.com` instead of `workers.dev` (keep "tesla" out of the name: Tesla rejects it) | 15 min | $5–10 a year | [Cloudflare domains](https://www.cloudflare.com/domains/), then [DOMAIN.md](docs/DOMAIN.md) |

**For tinkerers (all optional):**

| Option | What you get | Effort | How |
|---|---|---|---|
| 🤖 **Ask your AI** | Claude or ChatGPT answers questions about your car | 5 min | [MCP section](#ask-your-ai-about-your-car-mcp) |
| 🚗 **More than one car** | A second car, or a car switcher | Code changes | [MULTI_CAR.md](docs/MULTI_CAR.md) |
| 🔑 **Vehicle commands** | Lock, climate and more, from the dashboard | Advanced: newer cars need signed commands | [COMMANDS.md](docs/COMMANDS.md) |
| 📡 **Live streaming** | Second-by-second data, like the paid apps | Advanced: a free always-on VM (such as Oracle Cloud's Always Free) next to Cloudflare | [FAQ](#faq) |

## Update to a new version

The dashboard tells you when a new version is out. (It checks GitHub once a day and sends nothing about you; turn it off in Settings → Alerts.) To update:

1. Open **your copy** of Winslow on GitHub. The Deploy button made it in your account.
2. Tap **Actions** → **Update Winslow** → **Run workflow** → **Run workflow**.
3. Wait a minute or two. Cloudflare redeploys your Worker by itself, then reload your dashboard.

Your database, settings and history stay as they are, and new tables are created automatically. Your own changes to the code stay too (see [Make it your own](#make-it-your-own)). Want updates without tapping? The workflow file explains how to run it every week.

**Set up from the command line** (`./setup.sh` or `npx wrangler deploy`) **instead of the Deploy button?** The steps above don't apply to you: nothing redeploys your Worker by itself, so it only changes when you deploy it. In your Winslow folder run `git pull`, then `npx wrangler deploy`. Your database ID in `wrangler.toml` is kept. If `git pull` says your local changes would be overwritten, run `git stash`, `git pull`, `git stash pop`, then deploy. The same goes for a GitHub copy that isn't connected to Cloudflare's Workers Builds: **Update Winslow** updates the files on GitHub, but you still need to deploy. Check `YOUR-ADDRESS/api/health` afterwards; it shows the build you're running.

## Make it your own

Your copy on GitHub is yours to change: the look, the cards, the wording, new features. Edit files right on GitHub (or clone it and use your favorite editor or AI coding agent), commit, and Cloudflare redeploys your Worker in a minute or two. [AGENTS.md](AGENTS.md) is a short guide your AI agent can follow. Edited `dashboard.html`? Run `python3 build.py`, which copies it into `worker.js`.

**Updates keep your changes.** **Update Winslow** only replaces the files a new release changed. Files you edited that the release didn't touch stay exactly as you left them. If you and a release changed the same file, the update stops, changes nothing, and lists those files. Then you choose:

- **Keep yours:** add the file names to a file called `.winslow-keep` in your copy, one per line, and run Update again. You won't get the release's changes to those files.
- **Take the new version:** run Update again with **Overwrite my changes** ticked. Your old version stays in your copy's history on GitHub.

Your `wrangler.toml` (your database ID) and the workflows folder are never changed by an update.

## What Winslow can't do

Honest limits, so nothing surprises you:

- **It sees the car only when it checks.** It looks every 30 minutes by default (15 if you choose it in Settings) and reads the full data at most every 30 minutes while the car is awake. A short drive or top-up that starts and ends between two checks can be merged into one trip or missed. While the car sleeps nothing new is read, and the dashboard says "car asleep" with the time of the last reading.
- **Costs are estimates.** Home charging cost is the kWh the car reports times your home rate. It isn't your utility bill, and it doesn't include charging losses.
- **No live streaming.** Second-by-second data needs Tesla's Fleet Telemetry and an always-on server (see the FAQ).
- **No car control unless you turn it on,** and even then newer cars need Tesla's signing proxy, which you run yourself ([COMMANDS.md](docs/COMMANDS.md)).
- **Recalls are by model and year, not your VIN.** A listed recall may not apply to your car; NHTSA's lookup checks your VIN.
- **China isn't supported** (Tesla's Fleet API doesn't cover it).

## FAQ

**Does everyone use their own Cloudflare and Tesla accounts?** Yes. Each person deploys their own copy into their own free Cloudflare account and makes their own Tesla developer app. Nothing is shared between copies.

**I want live, second-by-second updates like the paid apps.** Winslow checks the car every 30 minutes while it's awake and looks every 30 minutes (or 15, your choice) to see whether it has woken up. That's enough for monthly costs, lease pacing and battery health, but not for every short trip or top-up (see [what it can't do](#what-winslow-cant-do)). Truly live data needs Tesla's *Fleet Telemetry* streaming, which requires a small always-on server that the car connects to. Cloudflare Workers can't be that server. If you want to tinker, free always-on options include Oracle Cloud's Always Free VMs or a Raspberry Pi at home, running Tesla's open-source [fleet-telemetry](https://github.com/teslamotors/fleet-telemetry) server. It's advanced, it runs next to Winslow rather than inside it (Winslow doesn't read from it today), and it's not needed for anything above. Good to know before you start: Oracle asks for a card to verify the account even for Always Free, and streamed data counts toward your Tesla API usage, so keep an eye on the **API usage** card. I set this up on an Oracle free VM alongside Cloudflare and it worked well. I just didn't need it.

**I'm in Europe.** It works: Winslow detects your Tesla region when you connect. China isn't supported.

**Two cars?** One car per deployment. Deploy a second copy, or see [MULTI_CAR.md](docs/MULTI_CAR.md) for a switcher.

**Do I need a domain?** No. The free `workers.dev` address works with Tesla. A domain is just nicer. We recommend buying it from [Cloudflare](https://www.cloudflare.com/domains/): it sells domains at cost (endings like `.fyi` are about $5 a year), it's the same account Winslow runs on, and the domain is ready to use with no setup. Then follow [DOMAIN.md](docs/DOMAIN.md). Whatever you name the Worker, keep the word "tesla" out of its address; Tesla rejects it.

## Troubleshooting

Start with **Check my setup** in the dashboard's Setup card. It names the problem and the fix.

| Symptom | Fix |
|---|---|
| Check my setup: "Tesla app Client ID and Secret: not added yet" | Paste them into step 1 of the Setup card and tap Save |
| "Domain registered with Tesla: Tesla refused" | Make sure the public key is saved (the key check is ✓), then tap **Register now** in Check my setup |
| "First data from the car: nothing yet" | The car hasn't been awake since you connected. It fills in the next time you drive or open the Tesla app (Winslow checks every 15 minutes at first). To see it right away, open the Tesla app and tap **Refresh** |
| Tesla says the redirect URI doesn't match | In your Tesla app, the Redirect URI must be exactly your address + `/auth/callback`; use the Copy button in the Setup card |
| "Can't reach the API" banner after signing in | Sign out and back in. Still there? Cover `/api/*` with Cloudflare Access as well as `/dashboard` |
| Too many wrong passwords (429) | Wait 15 minutes |
| "Last updated" is old even though you've driven | Tap **Refresh now**. Still old? Tesla may have ended Winslow's sign-in (for example after you changed your Tesla password or removed its access in your Tesla account): tap **Connect Tesla account** again. Also look at the **API usage** card: if this month's free Tesla credit is used up, Tesla stops answering until next month. Check less often in Settings → Checks |
| Alerts show in the dashboard but no email arrives | Email needs all three: the `RESEND_API_KEY` secret in Cloudflare, plus both email fields in Settings → Alerts. The From address must be one Resend allows for your account. Without email, alerts still show in the dashboard |
| Phone notifications don't arrive | Settings → Alerts → **Turn on here**, on each device. On iPhone, add Winslow to your Home Screen first and turn it on from there (iOS 16.4 or later). Reinstalled the app or cleared the browser? Turn it on again |
| The **Update Winslow** workflow says "Already up to date" | You already have the newest version. Your version is the number on `YOUR-ADDRESS/api/health` |
| You ran **Update Winslow** but the site didn't change | Cloudflare redeploys a minute or two after the update. Reload the page. Still old? In Cloudflare: Workers & Pages → your Worker → **Deployments** shows whether the build failed, with its log |
| **Update Winslow** stopped and lists files you changed | You and the new release changed the same files. Keep yours with `.winslow-keep`, or run it with **Overwrite my changes**: see [Make it your own](#make-it-your-own) |
| GitHub won't run the workflow, or the Actions tab asks you to enable workflows | Click the button that enables workflows, then run **Update Winslow** again |
| "Error code: 1042" right after your first deploy | Your new address is still starting up across Cloudflare. Wait a minute and reload |
| A script or AI tool gets Cloudflare error 1010 on `workers.dev` | Cloudflare blocks some default library user agents there. Have the tool send its own `User-Agent` header |
| Stuck on anything else | Paste [AI-PROMPT.md](docs/AI-PROMPT.md) into an AI and describe what you see, or [open an issue](https://github.com/jakeantelis/winslow/issues/new/choose). Never paste your password, Client Secret, tokens or VIN anywhere |

## For developers and AI agents

- [AGENTS.md](AGENTS.md): the short version for AI coding agents (Claude Code, Codex, Cursor): build, test, deploy, and the rules.
- [MAINTAINER_NOTES.md](docs/MAINTAINER_NOTES.md): how the code is laid out, the security rules, known issues.
- Tests: `npm test`, or run `node tests/test_features.mjs` (Node 22+), `node tests/test_runtime_auth.mjs`, `python3 tests/qc_check.py` and `bash tests/test_update.sh`. After editing `dashboard.html`, run `python3 build.py` to re-embed it in `worker.js`.
- Prefer Worker secrets to pasting into the dashboard? The Tesla public key can be `TESLA_PUBLIC_KEY_PEM`, and the Client ID and Secret `TESLA_CLIENT_ID` / `TESLA_CLIENT_SECRET`. Secrets win if both are set.
- [CHANGELOG.md](CHANGELOG.md): what changed in each version.

## Files

| File | What it is |
|---|---|
| `worker.js` | The whole backend: polling, OAuth, API, MCP, and the dashboard (embedded from `dashboard.html`) |
| `dashboard.html` | The dashboard page. Run `python3 build.py` after editing it |
| `schema.sql` | D1 tables (the Worker also creates them on first run) |
| `wrangler.toml` | Worker config: cron and the D1 binding (no IDs; Deploy creates the database) |
| `package.json`, `.dev.vars.example` | What the Deploy button asks for, plus `npm test` |
| `setup.sh` | Terminal setup: creates the database, stores secrets, deploys |
| `build.py` | Embeds `dashboard.html` and `backgrounds/` into `worker.js` |
| `backgrounds/` | Theme photos, served only when picked |
| `docs/` | The guides below, plus screenshots, diagrams (setup, features, do more, architecture), the social preview image (`social-preview.png`, drawn from `social-preview.html`), and `make_graphics.py` that draws the diagrams |
| `docs/EASY_START.md`, `docs/AI-PROMPT.md`, `docs/SETUP.md`, `docs/DOMAIN.md` | Setup guides: click-by-click, for an AI, full reference, own domain |
| `docs/COMMANDS.md`, `docs/MULTI_CAR.md` | Optional vehicle commands; more than one car |
| `AGENTS.md`, `docs/MAINTAINER_NOTES.md`, `CHANGELOG.md` | For whoever works on the code next, human or AI |
| `.github/workflows/update-winslow.yml`, `scripts/update.sh`, `scripts/manifest.py`, `.winslow-manifest` | The one-click **Update Winslow** button in your copy's Actions tab, and how it keeps your own changes (the manifest lists each released file's fingerprint) |
| `tests/` | Tests: `test_features.mjs`, `test_runtime_auth.mjs`, `qc_check.py`, `test_update.sh`, and `test_security.sh`, which runs against your live deployment |
| `icon.svg`, `icon.png`, `icon-maskable.png`, `badge.svg`, `badge.png`, `LICENSE` | App icon (source and PNG), its padded version for Android home screens, and the small white notification badge; MIT license |
| `demo/` | Builds the live demo: the real dashboard and Worker running in the browser on a made-up car (`node demo/build.mjs <folder>`) |

## Legal: use at your own risk

Winslow is a free, open-source hobby project. Plain English, and the [LICENSE](LICENSE) says the same in legal terms:

- **You run it, at your own risk.** Winslow is software you deploy into your own accounts, not a service anyone provides to you. It comes **as is**, with no warranty of any kind, and its author isn't liable for anything that comes from using it, including data loss, wrong numbers, bills, or anything involving your car or your accounts.
- **Your data is yours, and nobody else sees it.** It lives in your own Cloudflare account and goes only between your Worker, your browser and the services listed under [Privacy and security](#privacy-and-security). The author runs no server for Winslow, collects nothing, and never sees your car, your data, your passwords or your keys.
- **Your accounts, your responsibility.** You create and control the Cloudflare, GitHub and Tesla developer accounts it uses, accept their terms yourself (including Tesla's developer terms for the Fleet API), and look after their passwords, keys and any charges. With the billing limits in this README a normal month costs $0, but keeping an eye on usage is up to you.
- **Information, not advice.** Costs, cost per mile, lease pacing, battery health, recalls and the home-charging statement are estimates from the car's data and the numbers you enter. They aren't financial, tax, legal or mechanical advice. Check anything important with the source: your bills, your lease, Tesla or NHTSA.
- **Not for safety.** Data can be late, missing or wrong. Don't rely on Winslow for anything safety-critical. The car and the Tesla app are the authority on the car.
- **Vehicle commands** are off by default. If you turn them on, you're choosing to let your copy control your car, at your own risk ([COMMANDS.md](docs/COMMANDS.md)).
- **Not affiliated with Tesla, Cloudflare or GitHub.** Winslow is independent and isn't made, sponsored or endorsed by Tesla, Inc., Cloudflare, Inc. or GitHub, Inc.
- **Trademarks.** Tesla, Model 3, Model Y and the Tesla logo are trademarks of Tesla, Inc. Cloudflare, Cloudflare Workers and the Cloudflare logo are trademarks of Cloudflare, Inc. GitHub and the GitHub logo are trademarks of GitHub, Inc. All other names and logos belong to their respective owners. They're used here only to say what Winslow works with.
- **The car picture.** The default car on the dashboard is an original, unbranded drawing of an electric car, made with AI image tools and tinted to your car's paint color. It isn't a Tesla model and shows no logos. Winslow doesn't ship pictures of real car models, because those designs and logos belong to the carmakers. **We recommend a photo you take of your own car:** tap **Add a photo of your car** on the dashboard. A photo you took is yours to use, and it shows your actual car.
- **The background photos.** All 8 are original images made with AI image tools for Winslow. They show no real people, brands or logos.
- **Data credits.** Weather data by [Open-Meteo.com](https://open-meteo.com/), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Map tiles and town names © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Recalls from [NHTSA](https://www.nhtsa.gov/recalls). The map uses [Leaflet](https://leafletjs.com/) (BSD-2-Clause). The dashboard shows the weather and map credits in its footer.

## License

MIT, © 2026 Antelis Labs LLC. See [LICENSE](LICENSE). Do what you want with it. If it saves you a monthly subscription, that's the whole point.

Made by [Antelis Labs](https://antelislabs.com) · not affiliated with Tesla, Cloudflare or GitHub · trademarks belong to their owners · use at your own risk
