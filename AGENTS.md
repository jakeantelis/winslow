# AGENTS.md: for AI coding agents working on Winslow

Winslow is a self-hosted, read-only Tesla tracker. It's one Cloudflare Worker (`worker.js`) plus one D1 database. People deploy their own copy with the Deploy to Cloudflare button. This file is the short version; [MAINTAINER_NOTES.md](docs/MAINTAINER_NOTES.md) has the full file map and the security rules.

**Helping someone *set up* Winslow (not change the code)?** Use [AI-PROMPT.md](docs/AI-PROMPT.md) instead. Don't write code for a setup. Working from a terminal with no browser? [SETUP.md](docs/SETUP.md) has the command-line steps.

## Build and test

- Node 22+ and Python 3. No dependencies to install.
- `npm test` runs everything:
  - `tests/test_features.mjs`: a SQLite D1 shim and a fake Tesla. It enforces Cloudflare's 50-subrequests-per-request limit.
  - `tests/test_runtime_auth.mjs`: sign-in and auth.
  - `tests/test_demo_seed.mjs`: the live demo's made-up car loads on every day of the year.
  - `tests/qc_check.py`: docs and code consistency, including no duplicate ids on the page.
  - `tests/test_update.sh`: the Update Winslow script never overwrites a copy's own changes.
- **Edited `dashboard.html` or `backgrounds/`?** Run `python3 build.py`. It embeds them in `worker.js`, and CI fails if you forget.
- `tests/test_security.sh` runs against a *live* deployment. Run it only on your own.

## Making a change

1. Work on a branch, not `main`, and open a pull request.
2. Prove it red first: write the test, run it on the old code, and see it fail.
3. Keep `npm test` green.
4. User-visible change? Raise the build number `WINSLOW_VERSION` in `worker.js` and the hidden `## vNN` line in the comment at the top of `CHANGELOG.md` together: the update check compares those. Add your notes under the newest release heading (`## 1.0`, `## 1.1`…); for a new release, add a new heading and set `WINSLOW_RELEASE` in `worker.js` to match. Users see the release number, not the build.
5. Adding a database table or index? Add it to `SCHEMA_SQL` in `worker.js` and to `schema.sql`, with `CREATE … IF NOT EXISTS`: existing users get it on their next run with no migration step, and `qc_check.py` checks both list the same tables. **A new column on an existing table won't reach existing users this way:** `CREATE TABLE IF NOT EXISTS` never adds columns, and there is no column migration yet. Prefer a new table (as `trip_tags` does). If you must add a column, write a migration that checks `PRAGMA table_info` first, outside the `SCHEMA_SQL` batch (one failing statement there stops the whole batch).
6. Adding a setting? Add it to `SETTINGS_DEFAULTS`, and to the POST `/api/settings` handler if users can change it.

## Hard rules

- **Never wake the car or send it a command** in code paths that run on their own, or in tests against a real car. Polling reads the vehicle list first and asks for data only while the car is already online.
- **Commands stay off by default.** `COMMANDS_ENABLED=1` and `MCP_WRITE_ENABLED=1` are opt-in.
- **Secrets never reach the browser, logs, or API responses.** That covers `DASHBOARD_SECRET`, Tesla tokens and the Client Secret.
- **Auth fails closed.** Missing or short secrets deny access. A Cloudflare Access header counts only when `TRUST_ACCESS_HEADER=1` *and* `ctx.access` proves Cloudflare verified the request.
- **No personal data in the repo:** no VINs, domains, emails, account IDs or lease numbers. Use placeholders like `YOUR-DOMAIN`.
- **Stay inside the Workers Free plan.** At most 50 outside calls per request (a D1 `batch()` counts as one). Cache anything you fetch from the internet.
- **Every outside fetch has a timeout.** A failure backs off instead of retrying on every page load.
- **Docs describe what the code does today**, never a plan.

## Deploying

Deploy only when the person who owns that deployment says so. Each copy deploys from its own repo: through Workers Builds when it came from the Deploy button, or with `npx wrangler deploy`. Copies get updates through the **Update Winslow** workflow (`.github/workflows/update-winslow.yml`). It keeps the copy's own `wrangler.toml`, so don't move anything a user needs into that file unless the changelog tells them.
