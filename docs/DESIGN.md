# Design notes: why Winslow works the way it does

Winslow is a Tesla tracker that each person runs on their own Cloudflare account, for $0. That sounds simple. Most of the work went into the rules behind it: never wake the car, never send a bill, never lose someone's data or edits. This page explains those choices. [MAINTAINER_NOTES.md](MAINTAINER_NOTES.md) has the file-by-file detail.

## It never wakes the car

Waking a parked Tesla drains its battery, and a car that keeps getting asked for data may never fall asleep at all. Paid trackers handle this with an always-on server streaming from the car. Winslow has no server, only a Worker that runs for a moment every 15 minutes, so it had to be careful instead:

- **Look first, read second.** Each check asks Tesla for the vehicle list, which reports whether the car is online, asleep or offline without waking it. The full data read (`vehicle_data`) runs only when the car is already online.
- **Read an awake car at most every 30 minutes.** Frequent reads can keep a Tesla from going back to sleep, so the full read waits at least 25 minutes after the last one. A Refresh you tap yourself reads straight away.
- **Check more often when it matters.** For 2 hours after the car was last seen awake, checks run every 30 minutes even if you chose a slower schedule, to catch the end of a drive or charge. In the first 3 days after connecting, checks run every 15 minutes, so the first data arrives the first time you drive. There's no "wake the car to finish setup" step.
- **Back off after a failure.** If Tesla doesn't answer, the next scheduled check waits an hour instead of retrying every 15 minutes.
- **Say so when the car is asleep.** If the last check found the car asleep, the top bar reads "ASLEEP · NOV 30" instead of calling days-old data LIVE.

The trade-off is stated plainly in the README: a short drive that starts and ends between two checks can be merged with another trip or missed.

## $0, by construction

There are two free allowances to stay inside: Tesla's $10 monthly API credit and Cloudflare's Workers Free plan.

**Tesla.** Each check costs a fraction of a cent, so the check schedule sets the bill. Settings → **Look for the car every** shows the estimated monthly cost next to each choice: about $3 for the default 30 minutes, about $6 for every 15. The setup tells people to set Tesla's billing limit to $0 and add no payment method. Then a bug can't produce a bill: Tesla pauses the app instead of charging.

**Cloudflare.** On the free plan, one request may make at most 50 outside calls, counting each database query. That limit shaped the code:

- Settings are read with one query (`allSettings()`) and written in one batch (`runBatch()`). Writing them one at a time would quietly use up the 50.
- Data from the internet (weather, recalls, the update check) is cached in the database, and every outside fetch has a timeout. A failure is remembered, and the next try waits.
- The test suite runs the real Worker against SQLite and a fake Tesla, and **fails any request that makes more than 50 calls**. A change that would break on the free plan fails on a laptop first.

## One Worker, one database, nothing else to run

The whole backend is one file, `worker.js`. The dashboard is one HTML file that `build.py` embeds in it, along with the background photos and icons. Deploying is a single upload, and the Deploy to Cloudflare button can set it all up in a few clicks.

The database sets itself up too. The Worker creates its tables with `CREATE TABLE IF NOT EXISTS` on its first run, and on every update after that. So people never run a migration step: a new release that adds a table creates it on its next run. That only works for new tables. Adding a column to an existing one doesn't, so new data goes in its own table (trip tags have one, for example).

## Locked down by default

- **Read-only unless you opt in.** Car commands, and letting an AI change things, are off until the owner sets `COMMANDS_ENABLED=1` or `MCP_WRITE_ENABLED=1`.
- **Fails closed.** If the dashboard password is missing or shorter than 16 characters, nobody gets in. A Cloudflare Access sign-in header counts only when the owner turned that on *and* Cloudflare proves it verified that request. A header someone types themselves never counts.
- **Secrets stay on the server.** Tesla tokens, the Tesla client secret and the dashboard password never go to the browser, the logs or an API response.
- **Guests see less.** A guest link shows battery, range and charging, without the location, VIN, costs or trips.

## A live demo with no server

The [live demo](https://antelislabs.com/winslow-demo/) is the real dashboard running the **real Worker code in the visitor's browser**, so it's not a set of screenshots or a mock-up. `demo/build.mjs` takes `worker.js` as is and wraps it in a plain script. `demo/shim.js` then supplies what Cloudflare normally provides:

- **A database:** SQLite compiled to WebAssembly (sql.js, version-pinned and checked against fixed hashes), behind the same `prepare` / `bind` / `batch` calls as D1.
- **A made-up car:** Tesla, weather and recalls are answered locally from generated data. The same seed gives every visitor the same car.
- **The Worker's own entry points:** the page's `fetch` calls go to the Worker's `fetch` handler in the same tab. The Worker's `scheduled` handler runs to fill in history, the way the 15-minute timer does in a real install.

The result is a folder of static files on the website. Since it runs the same code people deploy, it can't drift from the real product, and every release rebuilds it with one command.

## Updates that keep people's changes

Each copy is someone's own GitHub repo, and people are encouraged to change it. So updating had to be safe. **Update Winslow** compares three versions of each file: the one from the last release, the person's copy, and the new release.

- If the release didn't change a file, it's left alone.
- If the person didn't edit it, they get the new one.
- If both changed it, the update stops, changes nothing, and lists those files.

It never touches `wrangler.toml` (the copy's database ID) or the workflow files. A test covers each of these cases. GitHub's token can't edit workflow files, so the workflow in each copy stays small and runs the newest `scripts/update.sh` from the original repo. That way improvements to updating reach copies too.

## Checks that keep the docs honest

`tests/qc_check.py` checks the docs against the code. It checks, for example, that every database table is listed in both schema lists, that every Settings field is both loaded and saved, and that the page has no duplicate IDs. The release script that publishes the public repo runs the tests and checks for personal data before it pushes.
