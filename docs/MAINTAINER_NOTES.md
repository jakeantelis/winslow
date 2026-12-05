# Winslow — Maintainer notes

Winslow is a self-hosted Tesla tracker: a Cloudflare Worker + D1 database + a
single-page dashboard. Read-only by default. Free tier: Cloudflare free tier
(Workers, D1, Cron Triggers; Access free for up to 50 users) + Tesla's $10/mo API credit with a $0 billing
limit. A domain (~$5–10/yr) is the only optional cost. One car per deployment.

## File map

- `worker.js` — the whole backend: Fleet API polling (15-min cron, adaptive),
  snapshots → D1, trips/charges derivation, alerts, auth (HMAC-signed session
  cookie), settings API, guest view, MCP server, PWA manifest + icon.
- `dashboard.html` — the dashboard, all in this one file. `build.py` embeds
  it (and `backgrounds/`) in `worker.js`; nothing else is injected. NOTE: the
  page's scripts are TWO layers in the same file: an older layer (calculator,
  navigation, the first fetches) and the live layer (`loadStatus`,
  `wireLeaseSettings` and friends) that loads and saves settings. **A field
  added to the HTML does nothing until the live layer loads AND saves it**
  (add it to `wireLeaseSettings`'s MAP). There is a QC check for this: every
  Settings field must appear in both the load path and the save map.
- `schema.sql` — D1 schema (12 tables: snapshots, trips, charges, alerts,
  costs, trip_tags, guest_tokens, settings, service_visits, tokens,
  login_attempts, push_subscriptions). The Worker's `SCHEMA_SQL` must match
  it; `tests/qc_check.py` checks that every table is in both.
- `wrangler.toml` — name "winslow", cron `*/15 * * * *`, D1 binding DB.
- `build.py` / `tests/qc_check.py` / `setup.sh` — build + QC. (`build_template.py`,
  which strips personal data and asserts no leaks, lives only in the
  author's private live workspace and is NOT in this repo.) `tests/qc_check.py`
  is the heavy QC pass (0 failures required); `tests/test_security.sh` is the
  live security test (ALL PASS required); `tests/test_runtime_auth.mjs` is the
  offline auth regression test (mocked D1, `node tests/test_runtime_auth.mjs`,
  0 failures required); `tests/test_features.mjs` runs the real Worker against
  SQLite with a fake Tesla and enforces the Workers Free limit of 50
  subrequests (D1 queries + fetches; a `batch()` counts once) per
  invocation (ALL PASS required). Any new per-row or per-setting query
  loop will trip it: read settings with `allSettings()`, write with
  `runBatch()`. `tests/test_demo_seed.mjs` runs the live demo's made-up
  car generator (`demo/shim.js`) for every day of a year against
  `schema.sql`, since that data depends on today's date. The template `tests/test_security.sh` is a placeholder
  version generated from the live one by sed-swapping the real domain/VIN.
- `README.md` — what it is, quick start, features. `EASY_START.md` — the
  10-minute no-code setup guide. `SETUP.md` — the full checklist (incl. step
  0: Cloudflare Access + two-factor, the recommended setup). `DOMAIN.md` —
  buying a domain from Cloudflare Registrar + security precautions.
  `MULTI_CAR.md` — how to expand to a car switcher (not shipped by
  default). `COMMANDS.md` — optional vehicle commands. `AI-PROMPT.md` — a prompt a user can paste to an AI to drive
  browser setup while they watch.
- `icon.svg` — source of the app icon: an outlined W with a lightning bolt
  and a car roofline, in a cyan-to-green gradient on navy `#0B1320`. The
  mark keeps 20% padding on every side, so it already fits Android's
  maskable safe circle: `icon.png` and `icon-maskable.png` are both 512x512
  renders of it. `python3 build.py` embeds both in `worker.js`
  (`/api/icon.png`, `/api/icon-maskable.png`); the dashboard's
  apple-touch-icon and favicon point at `/api/icon.png`. Changing the icon:
  edit `icon.svg`, render the PNGs (for example headless Chrome at 512x512),
  then run `python3 build.py`.
- `badge.svg` / `badge.png` — 96x96 white W and bolt on transparent, served at
  `/api/badge.png` as the push notification badge (Android draws badges
  from the alpha channel only). `build.py` embeds it too.

## How Update Winslow works (copies of the repo)

- `.github/workflows/update-winslow.yml` in each copy fetches the original
  repo and runs the original's newest `scripts/update.sh`. GitHub's token
  can't change workflow files, so the workflow in a copy never updates
  itself; keep the logic in `scripts/update.sh`, which does reach copies.
- `.winslow-manifest` (written by `scripts/manifest.py` when a release is
  published) lists every released file's git blob id. The update compares
  base (manifest), the copy's file and the new release's file: release
  unchanged -> leave it; copy unedited -> take the new one; both changed ->
  stop and list. `.winslow-keep` paths are always left alone; `overwrite`
  takes every changed file. `wrangler.toml` and `.github/workflows/` are
  never touched. `tests/test_update.sh` covers each case.

## Setup paths for users (in order of easiness)

1. Cloudflare Deploy button (creates the D1 database; prompts for 1 secret (DASHBOARD_SECRET) via
   `.dev.vars.example` + package.json descriptions) or `./setup.sh` → Setup card:
   generate + save the public key (or TESLA_PUBLIC_KEY_PEM secret) → Connect Tesla
   (region auto-detected via /api/1/users/region, partner registration automatic)
   → Check my setup (/api/setup-check) → first-run setup wizard (4 steps:
   ownership → numbers → rates → done; skippable; re-runnable from
   Settings). The Deploy button only works while the repo is public.
2. `AI-PROMPT.md` — paste to an AI that drives the browser while the user
   watches and approves.
3. Manual: `SETUP.md` checklist.

Settings (lease/finance numbers, rates, customization) are stored in the
user's own D1 database — they persist across browsers and devices. Only
small UI state (which Settings groups are collapsed) lives in localStorage.

## What it can do / how to expand it

- Trips + charging history, true cost per mile, lease/finance pacing,
  tire + battery + service alerts (email via Resend if wired), guest view
  (off by default), full dashboard customization (cards, order, accent,
  units, privacy, backgrounds, session length), optional vehicle commands.
- Expand: multi-car switcher (`MULTI_CAR.md`), Fleet Telemetry live
  streaming (separate project — needs an always-on receiver), custom alert
  rules (add to `checkAlerts` in `worker.js`), MCP server (`/api/mcp`,
  advanced, optional).

## Commands — read before touching

`POST /api/command` is gated by `COMMANDS_ENABLED=1` and a 14-command
allowlist. The Fleet API call it makes is UNSIGNED: it works only on
vehicles that do not require the Vehicle Command Protocol (pre-2021 S/X,
most B2B/fleet). A modern consumer car REJECTS unsigned commands; the
Vehicle Command Proxy (`tesla-http-proxy`) is REQUIRED to sign them. See
`COMMANDS.md`. Never send a real command to a user's car in a test.

## Security rules (apply to every change, no exceptions)

1. Auth before data — checks BEFORE any DB read, HTML assembly, or secret
   injection; enumerate every route/path variant incl. trailing slashes.
2. Fail closed — missing/empty config, secrets, or identity claims deny
   access; never a guessable value like "Bearer undefined".
3. Secrets never travel to the browser or logs — no secrets in HTML, window
   globals, API responses, error messages, or console output; inject only
   after auth succeeds; prefer HttpOnly/Secure/SameSite cookies.
4. Trust no client-supplied identity — verify JWT signatures; ignore auth
   headers unless a real auth layer is configured; escape JSON embedded in
   `<script>` (`<`, `>`, `&`, U+2028/2029).
5. OAuth: crypto-random state, stored, required and consumed on callback
   before exchanging the code; rate-limit the callback.
6. All external calls have timeouts and bounded retries; retry only
   transient failures.
7. Persist before claiming success — write status/timestamps only after the
   data write succeeds; guard concurrent runs with an atomic claim.
8. Errors are structured and honest — correct HTTP status codes, no stack
   traces, never HTTP 200 with `{"error": ...}` for a failed operation.
9. SQL uses bound parameters only — no string-concatenated user input.
10. Verify behavior, not strings — tests must hit endpoints unauthenticated
    and assert no data/secrets leak.
11. Docs describe the code as shipped — if you reference a file or build
    step, confirm it exists in the repo; don't document a plan as if it is
    real.

When fixing a security bug: state the vulnerability + exact files/lines,
show the minimal diff and why each change closes the hole, add a regression
test that FAILS before the fix and PASSES after, do not say "done" until test
output is shown, call out explicitly anything you could not verify.

## Known issues (Nov 30, 2026, v66)

- Finance "Left to pay" is loan payment × months left (the Settings field
  is labelled "Months left"); there is no amortization or loan start date.
- Per-car settings: battery_kwh / epa_range_mi (defaults: Model Y Long
  Range) drive efficiency + degradation; `timezone` (auto-filled from the
  browser) drives the evening plug-in reminder; Worker var TESLA_REGION=eu
  for EMEA accounts (China is not supported).
- Not done: vehicle commands are unsigned (Vehicle Command Proxy needed on
  modern cars).
- Token refresh is single-flight: an atomic `token_refresh_lock` claim in
  settings (60 s timeout); others wait for the new token. The public-key
  endpoint serves only a checked P-256 public key, never a private one.
- GitHub Actions CI (`.github/workflows/test.yml`) is skipped while the repo
  is private and runs free once it's public. Before every push, run
  `npm test` locally (same checks).
- `vehicle_data` must keep `endpoints=...location_data`: without it,
  firmware 2023.38+ returns no latitude/longitude. The test fake Tesla
  behaves the same way.
- Charges are priced when they're recorded; changing `home_rate` later
  doesn't reprice old sessions. A failed poll doesn't write
  `last_poll_ts`, so the cron retries every 15 minutes until it works.
- Updates: `WINSLOW_VERSION` (the build) in worker.js must match the hidden
  `## vNN` line in the comment at the top of CHANGELOG.md (copies compare the
  two). `WINSLOW_RELEASE` must match the newest `## 1.x` heading; that's the
  number people see. Older copies read only the hidden build line. The Update Winslow workflow keeps
  the copy's wrangler.toml and .github/workflows, so changes to those reach
  existing users only if the changelog tells them.
- MCP CORS is `Access-Control-Allow-Origin: *` (assessed low risk — the
  endpoint requires auth; cross-origin sites can't send the session cookie).
