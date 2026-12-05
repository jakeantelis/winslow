# Changelog

<!-- Update check: Winslow reads the first "## v" line below as the newest build number.
Keep it here, inside this comment, and raise it with WINSLOW_VERSION in worker.js.
## v92
-->

## 1.2
- **Settings is reachable from the phone menu.** On a phone, the ☰ menu was taller than the screen and didn't scroll, so Settings, Stats, API and Ask at the bottom were out of reach, also in the home-screen app. The list now scrolls.
- **Catches the car when it wakes up.** Winslow now looks every 30 minutes by default to see whether the car is awake, instead of every 6 hours. That look never wakes the car, and the full data read still happens at most every 30 minutes while it's awake, so short drives and charges are missed far less often. That's at most about $3 a month of Tesla's $10 free credit, so two cars on one Tesla account still fit. You choose how often in **Settings → Look for the car every** (15 min up to 4 times a day, or only when you tap Refresh). Each choice shows its estimated monthly cost, and a slower choice you saved before is kept. If your Worker's own schedule in `wrangler.toml` runs less often than your choice, Settings says so and how to fix it.
- **Says when the car is asleep.** If the last check found the car asleep, the top bar reads "ASLEEP · NOV 30" (the date of the last reading) instead of "LIVE" and a time with no date. Data from an earlier day is never called LIVE.
- **The top bar fits on a phone.** On a phone the status text (such as "LIVE · 11:13 AM") was cut off with "…". The privacy button now reads just **Hide** on phones, and the status wording is shorter, so it fits on screens as narrow as an iPhone mini.
- **Fewer false low-tire warnings.** The default alert line is now 38 PSI, 10% under Tesla's 42 PSI cold, instead of 40, which a normal cold morning (39.9 PSI) could set off. If you set your own line in Settings, Winslow keeps it.
- **Old tire readings say how old they are.** If the latest reading is more than a day old, because the car has been asleep at every check since, the tire warning adds "last reading" and the date.

## 1.1
- **A tidier repo.** The setup guides moved into `docs/` and the tests into `tests/`, so the top of the repo on GitHub is short and the README comes sooner. **Update Winslow** now also removes files a release moved or dropped, unless you edited them; those it leaves in place and names in its summary.
- **A nudge for two-factor sign-in.** Once your car is connected, the Today screen suggests putting the dashboard behind Cloudflare Access, which adds an email code on top of your password. It takes a few minutes, links to the steps, and goes away when you tap **Not now** or once you're signed in through Access.

## 1.0
- **Winslow 1.0.** The first public release: trips, charging, estimated cost per mile, battery health, recalls, alerts and more, for a Tesla that's leased, financed or owned, hosted on your own Cloudflare account.
- **Simpler version numbers.** The dashboard footer and the update notice now show release numbers (1.0, 1.1 and so on) instead of build numbers. Copies on an older build still get the update notice as before.

## Before 1.0

Every build before the first public release, newest first.

### Build 84
- **Fewer, cleaner backgrounds.** Five older background photos (Mountains, Woods, Snow, Coast, Nature) are gone, because we couldn't confirm where they came from. All 8 that remain were made for Winslow. If you'd picked one of the old five, your dashboard switches to the closest one that's left: Pass, Pines, Aurora or Cliffs.

### Build 83
- **Credits for the data.** The dashboard footer now credits Open-Meteo for the weather (its free data is CC BY 4.0) and OpenStreetMap for the map and town names. The README lists the data credits too.

### Build 82
- **Your car, in your color.** The default car is now a clean flat drawing, painted to match the color Tesla reports for your car: Pearl White, Deep Blue, Ultra Red, Midnight Silver and more. A photo of your own car still replaces it, and it's still what we recommend.

### Build 81
- **Add a photo of your car, right from the top.** The car picture now has an **Add a photo of your car** button. It opens Settings at the upload. We recommend it: Winslow doesn't ship pictures of real car models, so your own photo is how you see your actual car. The button hides once you've added one.

### Build 80
- **A new default car picture.** The dashboard now shows an original, unbranded electric car instead of a Tesla Model Y, so the template ships no Tesla artwork or logos. Want your own car there? Settings → **Upload a photo of your car**.

### Build 79
- **A new icon.** Winslow has a new mark: an outlined W with a lightning bolt and a car roofline, in cyan and green. It shows on your home screen, in the browser tab and on notifications. A phone that already added Winslow to its home screen may keep the old icon until you remove it and add it again.

### Build 78
- **The trip log is readable.** In Trips → Mileage, each trip shows its date on one line and the miles and odometer below it, instead of running together. Service visits and nearby Superchargers get the same tidy rows.

### Build 77
- **A plain-language notice** at the bottom of the dashboard and in the README: Winslow is free software you host yourself, your data stays in your own accounts and its author never sees it, it's provided as is and used at your own risk, and it isn't affiliated with Tesla.
- **Update Winslow keeps your own changes.** It now replaces only the files a new release changed. If you edited one of those too, it stops, changes nothing, and lists them; keep yours with a `.winslow-keep` file, or run it with **Overwrite my changes**. See "Make it your own" in the README.
- **Android alerts show a proper Winslow badge** in the status bar, a small white W, instead of a plain white square.
- **Turned sideways, nothing hides under the notch or camera cutout** on iPhone or Android: the page, bottom bar, side menu and Ask button keep clear of it.
- The app now has a fixed identity on Android, so reinstalling or updating it keeps it as the same app.

### Build 76
- **The top row no longer hides behind the iPhone clock.** In the home-screen app on iPhone, the top bar (menu, Hide private, Refresh) now sits below the status bar instead of under it.
- **The new icon shows up on phones.** The icon's web address now changes with each version, so an iPhone or Android phone fetches the new icon instead of reusing the one it saved before. Remove Winslow from your home screen and add it again to see it.

### Build 75
- **A new app icon:** a blue W inside a clean car outline on deep navy. It shows on your home screen, in the browser tab and in notifications.
- **On Android it fills the whole icon shape.** Added to the home screen from Chrome, Winslow fills Android's round or rounded-square icon shape with its own dark background, instead of a small icon on a white circle.
- Already added Winslow to your home screen? Remove it and add it again to get the new icon.
- **Battery health chart is readable.** It draws one point per day on a scale of at least 20 miles, so a mile or two of rounding no longer looks like a scribble, and it shows the full-charge range at the start and end.

### Build 74
- **A new install no longer looks broken.** In **Check my setup**, steps that start by themselves after you connect your Tesla account (registering with Tesla, the first data from the car) now show as waiting (…) instead of a red ✗, and don't talk about a sleeping car before there's a car connected.
- **Plainer wording:** the check interval reads "Every 6 hours" instead of "Every 360 minutes".
- **Sign-in page:** it says which password it wants (the one you chose when you deployed) and where to set a new one if you forgot it. Its button is now blue like the rest of the app; red is kept for warnings. The guest page's battery bar is blue too.
- Docs: why Winslow is read-only by default, and a short checklist of good security habits.

### Build 73
- **Security tune-up from a full review.** No serious issues were found; three small things are tighter:
  - **Starting the Tesla sign-in can't be interrupted by another website.** Before, a link on another site could quietly cancel a Connect Tesla account that was in progress. It couldn't take anything over, only make you try again.
  - **The page may load outside code only from the one pinned map library**, not from anything else on that site.
  - **One built-in background no longer carries camera details** in its file.
- New: a **Something isn't working** form on GitHub that asks for the right details and reminds you never to paste passwords, secrets or your VIN.

### Build 72
- **Your car stays on top.** The car picture and its battery, range and status now show at the top of every group (Vehicle, Trips, Charging, Costs, More), not only Today, and a bottom-bar tab opens at the top with the car in view. In v71 the car picture had been filed under More by mistake.

### Build 71
- **No more endless scroll.** The dashboard now shows one group of cards at a time: **Today**, **Vehicle**, **Trips**, **Charging**, **Costs** and **More** (alerts, notifications, export, Customize, Settings). On a phone the bottom bar switches groups; on a computer there's a row of group buttons at the top, and keys **1–6** switch too. Every link still works: tapping an Attention item, a menu entry or an Edit button jumps to the right group by itself. The page remembers your group while the tab is open.

### Build 70
- **No more Google Fonts.** The dashboard uses your device's own fonts (San Francisco on Apple devices, Segoe on Windows, Roboto on Android), so Google no longer sees who opens your dashboard, and the page draws sooner.

### Build 69
The rest of the audit's fixes.
- **Security: cross-site form posts are refused.** A write to your Worker from another website is blocked unless it carries your dashboard token. This matters when you sign in through Cloudflare Access.
- **Security: the map library is pinned.** Leaflet loads with a hash check, so a changed copy on its CDN won't run, and the dashboard sends a Content-Security-Policy that limits scripts, styles and images to the few hosts it uses.
- **Save saves everything.** The Settings button (now called **Save**, with **Discard changes** beside it) used to lose a race with an older handler and drop fields like the Supercharger rate, battery size and alert email. Your name and ownership type are no longer saved two or three times per edit.
- **Skipping the wizard doesn't record a lease** you never chose.
- **Connect Tesla works on iPhone.** The sign-in tab opens inside your tap (so it isn't blocked as a popup), the "Connected" page takes you back to the dashboard, and Check my setup runs again when you return.
- **Notifications say "On" only when your Worker really has this device,** re-registering it if needed.
- **Trips, charges and service visits say "Couldn't load" when they failed,** instead of "No trips yet".
- **Tire warnings use your own low-pressure setting** and clear when the tire is fine again.
- **The lease planner reads right when buying is cheaper** (it used to say "costs $-1,200 more").
- **A failed scheduled check waits an hour** before trying again, instead of every 15 minutes.
- **History for "the last day" is the last 24 hours** (a time-format mix-up added an extra day).
- **km mode shows round milestones** ("10,000 km", not "16,093 km"). NZD, SEK, NOK and DKK are in the currency list, and reports use the same symbols as the rest of the page.
- **Smaller fixes:** no made-up $229 insurance in a new install; the Status tile pulses only while charging; the open Ask button and charging pulse use the accent instead of red; labels for screen readers; the menu links to Renewals, Recalls, Alerts and Export; one "Download CSV" wording; the Zero Trust card note moved below the setup steps; setup-check messages use the real button names; the home-screen icon is no longer cropped on Android.
- **Docs say what's true:** setup takes about 30 minutes, not 10; a new "What Winslow can't do" section; trips and charges are worked out from periodic checks and can miss short ones; the guest link's exact contents; the outside lookups listed honestly; the AI prompt has stricter safety rules and recovery steps; COMMANDS.md no longer mentions a proxy setting that doesn't exist.

### Build 68
Faster pages, more privacy, and a calmer design.
- **Pages load less.** The dashboard's cards now share one request for the same data, instead of each asking again: status and settings once per load instead of several times, trips and charges about half as often.
- **Photos load once.** Your car, profile and background photos are served from their own address and cached by the browser, instead of being sent inside every settings and status answer.
- **Weather and place names never get your exact spot.** The lookups send the location rounded to about 1 km, are cached (20 minutes for weather, a day for the place name), and pause after a failure instead of retrying on every page load.
- **Refresh can't be hammered.** One car check a minute, shared by the Refresh button and AI tools, now also after a check that failed.
- **AI tools and the page no longer get the car's raw data dump,** only the values Winslow shows.
- **Tesla sign-in stays as you set it.** Renewing the Tesla token no longer asks for a fixed list of permissions (it could drop vehicle commands for people who turned them on), and two checks renewing at once can't sign you out.
- **An alert is sent once,** even when two checks find it at the same moment.
- **km, °C and your currency apply across every card,** not only the main numbers. Tesla's API credit stays in US dollars, because that's what it is, and text from NHTSA, Tesla or you (recall summaries, release notes, service visits, cost notes) is left as written. The lease odometer's number and unit now always agree.
- **Red now means "needs attention".** Buttons, switches and highlights use a blue accent by default (any color you like in Customize). A new **Needs your attention** strip at the top lists low tires, slow leaks, park-outside recalls and renewals due within two weeks, each linking to its card.
- **Bigger tap targets on phones** (at least 44 points). The Ask button slides out of the way while you scroll down, so it doesn't sit on top of numbers, and comes back when you scroll up.
- **The Commands card is hidden while commands are off** (the default).

### Build 67
Easier setup, with ideas taken from how other self-hosted apps do it.
- **Your bare address opens the dashboard.** `https://winslow.NAME.workers.dev` now goes straight to `/dashboard` instead of showing "not found".
- **A missing or too-short password says so.** If `DASHBOARD_SECRET` is unset or under 16 characters, the dashboard explains which, and where to fix it in Cloudflare, instead of a sign-in box that never works.
- **Too many wrong passwords says so,** instead of "Wrong password".
- **The Tesla Client ID and Secret boxes start open** until you've saved them, so they aren't hidden behind "Show the detailed steps".
- **The setup wizard waits for your car's first data,** so it no longer covers the Setup card while you're still connecting Tesla.
- **The guides say up front that you need a free GitHub account,** that Cloudflare will ask you to authorize it, and that the password needs 16+ characters. The README has a table of known problems and their fixes.
- **The AI setup prompt** asks its questions before step 1, stops at every sign-in page, stops after three failed tries, and lists what to do when a step fails.

### Build 66
Fixes from a full audit (design, product, front end, back end, a beginner and an AI following the setup guides).
- **Security: the dashboard password can't be guessed through the API anymore.** Wrong passwords sent by AI tools or scripts now count toward the same 10-tries-per-15-minutes limit as the sign-in page.
- **Security: a forged Tesla sign-in link can't cancel your real one.** The sign-in check only clears its one-time code when it matches.
- **Alerts never overload a check.** A burst of new alerts (say many recalls at once) now sends one email and one notification per phone for the whole check, after saving the alerts. Before, each alert sent its own email, so a big burst could run out of Cloudflare's per-check limit, lose the car data and send the same emails again 15 minutes later.
- **The first-data wait starts when you connect Tesla,** not when you deploy. Deploying on Monday and connecting on Friday no longer misses the fast first checks.
- **Daily alerts follow your own calendar day.** The plug-in reminder and other once-a-day alerts used UTC days, so the US East Coast could get two reminders one evening and none the next.
- **The Setup card finishes** once you finish or skip the wizard, or own the car outright. Before, it stayed red at the top unless you entered a lease or loan.
- **The Alerts card shows your real alert settings,** with an Edit button to change them. Its switches looked like controls but didn't save anything.
- **A failed save says so** ("Couldn't save"), instead of "Saved", and the screen keeps your old value.
- **Settings fields sit under the right headings,** and battery size, EPA range and time zone are under Car.
- **Smaller fixes:** a `$` in the car's name no longer breaks the page; the map pin follows the car after Refresh; the setup wizard doesn't pop back up on every Refresh after you close it.

### Build 65
- **8 new backgrounds, made for Winslow:** Desert road, City rain, Aurora, Cliff road, Misty pines, Mountain pass, Salt flats and Night charge. Settings → Background. They're original images (AI-generated for this project), dark and quiet so the dashboard stays readable.
- **No "wake the car" step in setup.** Your first data now arrives by itself the first time the car is awake (a drive, or opening the Tesla app). Until then Winslow checks every 15 minutes, for up to 3 days, and still never wakes the car.
- **App shortcut steps for every device:** iPhone in Safari or Chrome, Android, Mac (Safari: File → Add to Dock; Chrome or Edge: Install), and Windows. The "Add to my phone" button shows the right steps for your browser.
- **Three ways to set up**, side by side in the README: easy mode (an AI drives your browser while you watch), an AI that talks you through it, or on your own.

### Build 64
- **Phone notifications work when only some paths reach Winslow.** The notification helper (service worker) now loads from `/api/sw.js`. Before, setups that send only `/api/*` and `/dashboard` to the Worker (common with Cloudflare routes or Access on part of the site) couldn't load it, so **Turn on here** failed.

### Build 63
- **Slow-leak warning.** Once a day Winslow compares each tire with the other three over the last two weeks. If one falls 2 PSI or more behind them, you get an alert (and a note under the tire pressures) before the car's own low-tire warning. A cold morning lowers all four tires together, so it doesn't count. It needs a week of readings. Turn it off in Settings → Alerts.
- **Software history card.** Each software version the car has run, when Winslow first saw it, and the energy use on trips while it ran, compared with the version before. Weather and season change energy use too, so the card says to compare with care.
- **Notifications stay inside the free plan on busy days.** Alerts found in one scheduled run (renewals, recalls, a slow leak, the car check) now go out as one notification per device, and notifications are kept for up to 5 devices (was 10).

### Build 62
- **Reports card.** Pick a month and get:
  - **Home charging statement:** every session at Home with its date, kWh and cost at the home rate in effect then, with totals. Handy for claiming home electricity back from an employer. It says what it left out (charging away from Home, or with no location).
  - **Mileage by purpose:** Business, Commute and Personal from your trip tags, with "work" counting as business. Add a per-mile rate in Settings for an estimate.
  - Download either one as CSV, or print it.
- **One-tap trip tags:** the tag box on each trip suggests Business, Commute and Personal.
- Months follow your own time zone, so a charge at 10 pm on the 31st stays in that month.
- Built only from what Winslow recorded. It checks the car a few times a day, so short trips can be merged or missed; the card says so.
- **Fixed:** a custom card order no longer drops the Renewals and Recalls cards.

### Build 61
- **Alerts as phone notifications, no email setup.** Settings → Alerts → **Turn on here** on any phone or computer. Low tire, low battery, plug-in reminder, Sentry, charge finished, renewals and new recalls pop up as notifications, and tapping one opens Winslow. **Send a test** checks it works.
- **Sent by your own Worker.** It makes its own notification keys and sends to your browser's push service (Apple, Google or Mozilla), encrypted so only your device can read it. There's no shared Winslow server.
- **iPhone:** add Winslow to your Home Screen first (Setup → Add to my phone), then turn notifications on from there (iOS 16.4 or later).
- Notifications go out when Winslow checks the car (your check interval in Settings, 4 times a day by default; every 30 minutes while the car is in use), so a "charge finished" can arrive a while after the charge ends.
- Up to 10 devices. A device you removed is cleaned up by itself. Pause them all with "Send alerts as notifications" in Settings → Alerts.

### Build 60
- **Calmer Recalls card.** Only the urgent recalls ("Park outside", "Don't drive") show in red. A recall fixed at a service visit often covers just a batch of cars, so it now shows in the normal color.

### Build 59
- **Recalls card (US).** Winslow looks up NHTSA's public recall list for your model and year once a week and lists the recalls newest first. Each one says whether a software update fixes it or it needs a service visit, and the urgent ones ("Park outside", "Don't drive") show in red. A recall listed for a model year may not apply to your car, so the card says so and links to NHTSA's lookup, where you can enter your VIN yourself.
- **Only the model and year go to NHTSA, never the VIN.** Winslow reads them from the VIN on your own Worker. You can set them by hand in Settings → Recalls.
- **An email when a new recall is added** (with email alerts on). The first lookup sends none, so you don't get years of old recalls at once. Turn the check off in Settings → Alerts.

### Build 58
- **Renewals & warranty card.** Add your insurance and registration renewal dates and the day you got the car (Settings → Renewals & warranty). The card lists what's coming up, soonest first: renewals, the end of your lease, and when your basic and battery warranty run out, by date or by miles, whichever comes first. Anything within 30 days, or a warranty within 1,000 miles, shows in red.
- **Reminder emails that work with the car asleep.** With email alerts on, you get a reminder 30 and 7 days before each renewal, 90 days before a lease ends (time to decide whether to buy it or return it), and when a warranty is within 1,000 miles. They run once a day from the scheduled check, never wake the car, are sent only once each, and can be turned off in Settings → Alerts.
- **Warranty terms you can edit.** They start at the common US terms (4 years / 50,000 mi basic, 8 years / 120,000 mi battery); check yours.
- Days left count calendar days in your own time zone.

### Build 57
- **Edit buttons where the numbers are.** The Costs, Charging cost and Lease cards have **Edit** buttons for your payment, insurance, charging rates and lease terms. They take you straight to the field in Settings, highlighted, with a **Back** button to return.
- **Rate changes are fair.** A new home or Supercharger rate prices charging from then on. Past sessions keep the price they were recorded at, and the Settings field says so.
- **Honest privacy list.** The README now lists every outside service Winslow talks to and what each one receives. For example, the weather and town-name lookups receive the car's last location.

### Build 56
- **Know when there's a new version, and update in one tap.** The dashboard shows a notice when a newer Winslow is out. It checks GitHub's public changelog once a day, sends nothing about you, and can be turned off in Settings. To update, open your copy on GitHub → Actions → **Update Winslow** → Run workflow. Cloudflare redeploys by itself, and your data and settings stay.
- **The "Charge finished" alert switch works.** Turning it off didn't save before (two parts of the page shared one name).
- **Simpler guide.** The README starts with why Winslow sits next to the Tesla app, then the quick setup, then **Levels** (Quick, More, Most) for everything optional. Your password alone is the quick-setup sign-in; two-factor stays recommended as a next step.
- **For AI coding agents:** a new `AGENTS.md` covers build, test, deploy and the rules.

### Build 55
- **Polls on schedule.** With a 6-hour interval and a cron that runs every 6 hours, every other poll was skipped (each poll finishes a few seconds after its tick, so the next tick looked a little early). The car is now checked 4 times a day, as set.

### Build 54
- **Dashboard data loads after an Access sign-in.** When Cloudflare Access protects only `/dashboard`, the page loaded but its data calls were refused ("can't reach the API"). An Access-verified page load now also gives the browser a normal Winslow session, so the data calls work.

### Build 53
- **Location works on current Tesla software.** Since firmware 2023.38 Tesla only sends the car's location when asked for it by name; Winslow now asks. Map, place name, weather, trip start/end and the plug-in reminder all depended on it.
- **Fewer billed Tesla calls.** A failed service-history call waits a day before trying again. Nearby chargers and release notes wait an hour after a failure (the car asleep), so dashboard loads don't each cost calls. They use the saved VIN, so no extra vehicle-list call, and a failure is an honest 503.
- **Charging totals don't stop at 100 sessions.** All-time charging cost comes from the database, not from the newest 100 rows. The mileage CSV export has every trip, not just the newest 100.
- **Alerts don't nag.** "Charging complete" fires once per session, not every day the car sits plugged in. No "charge soon" while it's already charging.
- **No double-counted charging.** A session that resumes without unplugging (say the limit goes from 80% to 90%) counts only its own energy.
- **Settings can be cleared.** Empty a lease, payment, insurance or odometer field and it's cleared, instead of the old number staying. New **Forget home** button.
- **Tire-rotation reminder works.** New Settings field: odometer at last tire rotation.
- **Range uses your car.** Real-world range and the battery projection use your battery size and EPA range from Settings, not a fixed Model Y.
- **km mode everywhere.** Odometer ranges, trip distances, pace and range now all switch to km.
- **Trip tags land on the right trip,** even after Refresh adds a new trip on top.

### Build 52
- **Stays signed in to Tesla.** If the 15-minute check and a dashboard request both need a new Tesla token at the same moment, only one asks Tesla; the other waits for it. Before, the second could burn the old token and sign you out. A hiccup at Tesla's token server is now retried once.
- **Your private key can't leak.** The public-key address only ever serves a checked public key. If a private key gets pasted into `TESLA_PUBLIC_KEY_PEM` by mistake, it's never published.

### Build 51
- **Setup with no chicken-and-egg.** The Deploy button asks only for a dashboard password. Paste your Tesla app's Client ID and Secret into the Setup card; the secret is stored in your own D1 and never sent back to a browser. The old `TESLA_CLIENT_ID` / `TESLA_CLIENT_SECRET` secrets still work and win.
- **One-tap setup.** Every red line in Check my setup has a fix button: Open the Tesla developer site, Paste my Client ID and Secret, Make and save my key (generate + save in one tap), Connect Tesla account, Register now, Refresh now. The short Setup steps get the same buttons, plus Open my Worker in Cloudflare and Turn on Cloudflare two-factor.
- **Add to my phone** button: installs in one tap where the browser allows (Chrome, Edge, Android); on iPhone it shows the two Safari taps. Home-screen name is now just "Winslow", and long-pressing the icon on Android jumps to Trips, Charging, Costs or Settings.
- **Security: Access trust can't be faked.** With `TRUST_ACCESS_HEADER=1`, the Worker now trusts only requests Cloudflare Access really verified (`ctx.access`), not the `Cf-Access-Authenticated-User-Email` header on its own. Before, an Access app on `/dashboard` alone left `/api/*` and MCP open to a forged header.
- **Cloudflare docs checked against Cloudflare's own pages:** Zero Trust asks for a card even on the free plan; Access blocks the MCP connection; the custom-domain menu is now Settings → Domains & Routes; error 1010 on `workers.dev` for default library user agents.
- **Polish:** a new README with screenshots, architecture diagram and social preview image; clearer trip rows and cost labels; top-bar avatar initials; capitalized status.

### Build 50 — setup on autopilot
- The Deploy button creates the D1 database (no `database_id` needed).
- Generate the Tesla public key in the Setup card and save it to your tracker; it's served where Tesla looks.
- Tesla region detected and partner registration done automatically after you connect.
- **Check my setup** lists every step with what to fix.
- Fixed: the Redirect URI Copy button copied `/auth/callback/auth/callback`.

### Build 49
- Battery size, EPA range and time-zone settings (works for any Tesla); `TESLA_REGION=eu`.
- Login limit (10 per 15 min per IP or IPv6 /64), Sign out and Sign out everywhere.
- A real guest page; full km mode; dead code removed.

### Build 48
- Dashboard ~60% lighter (background photos load only when picked).
- One lease calculator; home vs Supercharger cost split; GitHub Actions tests.

### Build 47
- Stays inside the Workers Free 50-subrequest limit as history grows (polls used to fail after ~35 trips).
- Charging sessions update until they finish; $0 rates honored; lease pace uses your delivery odometer.
- Fixed dashboard command buttons, Set home, cost delete, card order, expired-login redirect. Feature test suite.

### Build 46 and earlier
- First-run setup wizard, unified background presets, maintainer notes, session-length and email-from settings, W+bolt app icon, designer review fixes.
- Cost tracking, lease-end planner, maintenance reminders, mileage log, car / profile / background photos, in-browser keypair generator, auto-applied schema, alerts, session-cookie login, Supercharger costs, Access-header trust opt-in, opt-in vehicle commands, customization, trip tags, guest view, units, accent color, EASY_START.
