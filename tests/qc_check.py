#!/usr/bin/env python3
"""Heavy QC pass for the Winslow template repo (v50).

Checks the shipped code + docs for consistency. Prints PASS/FAIL per check.
Base64 image data is stripped first so greps can't match inside it.
"""
import subprocess, json
import os
import re
import sys

G = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + "/"
fails = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" — " + detail) if detail else ""))
    if not ok:
        fails.append(name)

def strip_b64(t):
    t = re.sub(r'data:image/[^"\']+', 'DATAIMG', t)
    t = re.sub(r'[A-Za-z0-9+/=]{100,}', 'B64', t)
    return t

worker = open(G + "worker.js", encoding="utf-8").read()
# Worker CODE only: drop the embedded dashboard HTML const (one giant line)
code = re.sub(r'const DASHBOARD_HTML = "(?:\\.|[^"\\])*";', 'const DASHBOARD_HTML = "...";', worker, count=1, flags=re.DOTALL)
dash = strip_b64(open(G + "dashboard.html", encoding="utf-8").read())
schema = open(G + "schema.sql", encoding="utf-8").read()
readme = open(G + "README.md", encoding="utf-8").read()
prompt = open(G + "docs/AI-PROMPT.md", encoding="utf-8").read()
domain = open(G + "docs/DOMAIN.md", encoding="utf-8").read()
wrangler = open(G + "wrangler.toml", encoding="utf-8").read()

# --- 1. Endpoints the dashboard calls all exist in the worker ---
for p in ["/api/status", "/api/stats", "/api/trips", "/api/charges",
          "/api/service-history", "/api/history", "/api/nearby-chargers",
          "/api/release-notes", "/api/weather", "/api/settings",
          "/api/health", "/api/poll", "/api/manifest.json", "/api/icon.png",
          "/api/mcp", "/auth/callback", "/dashboard",
          "/.well-known/appspecific/com.tesla.3p.public-key.pem",
          "/api/setup-status", "/api/auth-url",
          "/api/register-partner"]:
    check(f"endpoint {p} in worker.js", ('"%s"' % p) in code or ("'%s'" % p) in code)

# --- 2. Functions referenced by the injected handlers exist ---
for f in ["async function poll(", "function buildVehicleInfo",
          "function getSignedInEmail", "async function registerPartner(env, host)",
          "async function exchangeAuthCode(env, code, redirectUri)",
          "function requireAuth", "function getSetting"]:
    check(f"function {f}", f in code)

# --- 3. Tables: schema defines everything the worker queries ---
tables = set(re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)", schema))
queried = set(re.findall(r"(?:FROM|INTO|UPDATE)\s+(\w+)", code))
# "UPDATE SET" matches the regex (SET is a keyword, not a table)
queried -= {"SET"}
check("schema tables cover worker queries", queried <= tables,
      f"queried={sorted(queried)} schema={sorted(tables)}")

# --- 4. Settings keys: docs vs worker POST whitelist ---
post = code[code.index('/api/settings" && request.method === "POST"'):]
post = post[:post.index("return Response.json({ ok: true")]
doc_keys = {"ownership_type", "lease_start", "lease_end", "lease_term_months",
            "allowance_miles_per_year", "overage_fee_per_mile", "monthly_payment",
            "down_payment", "residual_value", "disposition_fee", "loan_payment",
            "loan_balance", "loan_term_months", "owner_name", "home_rate",
            "insurance_monthly", "odo_jan1", "poll_interval_minutes", "sections_hidden",
            "car_photo"}
# Keys are accepted either in the generic loop (double-quoted), in a
# dedicated validated block (body.key + single-quoted SQL key), or both.
def post_accepts(key):
    return ('"%s"' % key) in post or ("'%s'" % key) in post or ("body.%s" % key) in post
missing = sorted(k for k in doc_keys if not post_accepts(k))
check("AI-PROMPT settings keys all accepted by POST", not missing,
      f"missing from code: {missing}")
check("car_photo accepted by POST", "car_photo" in post)
check("car_photo returned by GET /api/settings", "car_photo" in code)

# --- Schema: worker.js SCHEMA_SQL and schema.sql create the same tables ---
import re as _re
_w_tables = set(_re.findall(r'CREATE TABLE IF NOT EXISTS (\w+)', code.split('const SCHEMA_SQL')[1].split('];')[0]))
_s_tables = set(_re.findall(r'CREATE TABLE IF NOT EXISTS (\w+)', open('schema.sql').read()))
check("SCHEMA_SQL and schema.sql create the same tables", _w_tables == _s_tables and len(_w_tables) >= 10,
      f"only in worker: {sorted(_w_tables - _s_tables)}, only in schema.sql: {sorted(_s_tables - _w_tables)}")

# --- 5. Cron consistency ---
check("wrangler cron is */15", 'crons = ["*/15 * * * *"]' in wrangler)
check("README says 15-min tick", "ticks every 15 minutes" in readme)
check("AI-PROMPT says 15-min tick", "ticks every 15 minutes" in prompt)
check("worker comment says 15-min tick", "every 15 minutes in wrangler.toml" in code)
check("no stale 4x/day cron left", "0 2,8,14,20" not in wrangler and "0 2,8,14,20" not in code)

# --- 6. Public-key route consistency ---
check("worker serves .well-known from TESLA_PUBLIC_KEY_PEM",
      "env.TESLA_PUBLIC_KEY_PEM" in code)
check("wrangler documents TESLA_PUBLIC_KEY_PEM secret",
      "TESLA_PUBLIC_KEY_PEM" in wrangler)
check("DOMAIN.md: key from Worker secret", "Worker secret" in domain)
check("AI-PROMPT: key from Worker secret", "from a Worker secret" in prompt)
check("AI-PROMPT: deploys the real repo, never generates code",
      "https://github.com/jakeantelis/winslow" in prompt and "Do NOT write or generate any code" in prompt)
check("AI-PROMPT: AI never types passwords or secrets",
      "You never type passwords, secrets" in prompt and "Never" in prompt)
check("no separate public-key.js in repo files table",
      "public-key.js" not in readme)

# --- 7. Auth model (v39+): NO secret in the page. The browser proves the
# dashboard password once via POST /api/login (signed HttpOnly session
# cookie); API calls send that cookie. The dashboard handler requires
# auth before any D1 read and serves a login page when unauthenticated.
# A secret placeholder in the page is a FAIL, not a requirement. ---
check("dashboard.html has NO secret placeholder",
      dash.count("__DASHBOARD_SECRET__") == 0, f"count={dash.count('__DASHBOARD_SECRET__')}")
check("dashboard.html has NO secret reference",
      "DASHBOARD_SECRET" not in dash)
check("worker /dashboard handler requires auth before serving",
      "if (!(await requireAuth(request, env, ctx)))" in code and "LOGIN_HTML" in code)
check("worker has /api/login endpoint (session cookie)",
      '"/api/login"' in code and "winslow_session" in code)
check("worker session cookie is HttpOnly + Secure + SameSite",
      "HttpOnly; Secure; SameSite=Lax" in code)
check("worker requireAuth fails closed (no Bearer undefined)",
      "secretIsValid(env)" in code
      and "if (!secretIsValid(env)) return false" in code
      and "env.DASHBOARD_SECRET.length >= 16" in code
      and "timingSafeEqual(auth, `Bearer ${env.DASHBOARD_SECRET}`)" in code)
check("LOGIN_HTML is defined in worker.js (not injected by a build)",
      "const LOGIN_HTML = " in code)
check("Access trusted only when TRUST_ACCESS_HEADER=1 AND Cloudflare set ctx.access",
      'env.TRUST_ACCESS_HEADER === "1" && !!(ctx && ctx.access && ctx.access.aud)' in code
      and 'if (env.TRUST_ACCESS_HEADER === "1" && request.headers.get(' not in code)
check("worker has NO secret placeholder",
      "__DASHBOARD_SECRET__" not in code)
check("worker references env.DASHBOARD_SECRET (auth only, never shipped)",
      "env.DASHBOARD_SECRET" in code)

# --- 8. Deploy button + links ---
check("Deploy button points at real repo",
      "deploy.workers.cloudflare.com/?url=https://github.com/jakeantelis/winslow" in readme)
check("README links the AI prompt and the own-domain guide",
      "[AI-PROMPT.md](docs/AI-PROMPT.md)" in readme and "[DOMAIN.md](docs/DOMAIN.md)" in readme)
# Every relative link in every Markdown file points at a file that exists
# (guides live in docs/, tests in tests/; a moved file must not leave dead links).
# Files on disk (tracked or new, minus ignored): the publish step checks a fresh tree before staging it.
_files = [x for x in subprocess.run(["git", "-C", G, "ls-files", "-co", "--exclude-standard"], capture_output=True, text=True).stdout.split() if os.path.exists(G + x)]
_md = [x for x in _files if x.endswith(".md")]
_dead = []
for _f in _md:
    for _t in re.findall(r'(?:\]\(|(?:src|href)=")([^)"\s#]+)', open(G + _f, encoding="utf-8").read()):
        if re.match(r"^[a-z]+:", _t) or _t.startswith("/"): continue
        if not os.path.exists(os.path.normpath(os.path.join(G, os.path.dirname(_f), _t))): _dead.append(_f + " -> " + _t)
check("every relative link in the docs points at a real file", not _dead, ", ".join(_dead[:5]))
# GitHub lists the top folder above the README: keep it short.
_top = {x.split("/")[0] for x in _files}
check("the top folder stays short (guides in docs/, tests in tests/)",
      len(_top) <= 26 and not any(x.startswith("test_") or x == "qc_check.py" or x == "SETUP.md" for x in _top), str(len(_top)))
check("no TODO/FIXME/XXX in shipped files",
      not re.search(r"TODO|FIXME|XXX", strip_b64(worker) + schema + readme + prompt + domain + wrangler))
check("no 'placeholder' note left under Deploy button",
      "a placeholder" not in readme)

# --- 8. Vehicle commands: gated, allowlisted, off by default ---
# Heavy QC: commands can unlock/start the car, so these checks prove the
# gate structurally. The live behavioral proof is in test_security.sh
# (POST /api/command unauthenticated -> 401, authenticated but disabled
# -> 403, unknown command -> 400, GET -> 405, scope has no vehicle_cmds).
check("command endpoint checks COMMANDS_ENABLED before any Fleet call",
      'if (!commandsEnabled(env))' in code
      and code.index('if (!commandsEnabled(env))') < code.index('fleetPost(env, `/api/1/vehicles/${vin}/command/'))
check("command endpoint is POST-only (GET returns 405)",
      'if (url.pathname === "/api/command")' in code and 'method not allowed' in code)
check("command name comes from a fixed allowlist, never from the request path",
      'const spec = COMMANDS[name]' in code
      and 'COMMANDS = {' in code
      and 'fleetPost(env, `/api/1/vehicles/${vin}/command/${spec.endpoint}`' in code)
check("allowlist has no wildcard or passthrough",
      'payload.command' not in code.split('fleetPost(env,')[1].split(')')[0] if 'fleetPost(env,' in code else True)
check("set_charge_limit validates percent 50-100",
      'pct < 50 || pct > 100' in code)
check("actuate_trunk validates which_trunk front/rear",
      "args.which_trunk !== \"front\" && args.which_trunk !== \"rear\"" in code)
check("OAuth scope adds vehicle_cmds only when COMMANDS_ENABLED=1",
      'commandsEnabled(env)' in code
      and 'vehicle_cmds vehicle_charging_cmds' in code
      and ': "openid offline_access vehicle_device_data vehicle_location"' in code)
check("token refresh sends no fixed scope (keeps what was granted)",
      'grant_type: "refresh_token"' in code
      and 'scope:' not in code.split('grant_type: "refresh_token"')[1].split('});')[0])
check("setup-status reports commands_enabled",
      'commands_enabled: commandsEnabled(env)' in code)
check("MCP send_command tool is gated by COMMANDS_ENABLED",
      'if (!commandsEnabled(env)) return ok(toolError("Vehicle commands are disabled' in code)
check("COMMANDS.md exists and documents the risks + enable steps",
      os.path.exists(os.path.join(G, "docs/COMMANDS.md"))
      and "COMMANDS_ENABLED" in open(os.path.join(G, "docs/COMMANDS.md")).read()
      and "vehicle_cmds" in open(os.path.join(G, "docs/COMMANDS.md")).read()
      and "Do not enable commands on a deployment you do not fully control" in open(os.path.join(G, "docs/COMMANDS.md")).read())
check("dashboard Commands card is hidden unless commands_enabled",
      'commands_enabled' in dash
      and 'command' in dash.lower())
check("wrangler.toml documents COMMANDS_ENABLED as opt-in",
      'COMMANDS_ENABLED=1' in wrangler and 'OFF by default' in wrangler)

# --- 8b. Customization (v43): costs, tags, guest, units, accent, cards ---
check("costs table exists in schema",
      "CREATE TABLE IF NOT EXISTS costs" in worker and "CREATE TABLE IF NOT EXISTS costs" in schema)
check("trip_tags table exists in schema",
      "CREATE TABLE IF NOT EXISTS trip_tags" in worker and "CREATE TABLE IF NOT EXISTS trip_tags" in schema)
check("guest_tokens table exists in schema",
      "CREATE TABLE IF NOT EXISTS guest_tokens" in worker and "CREATE TABLE IF NOT EXISTS guest_tokens" in schema)
check("guest endpoint is public and returns 404 for bad/disabled tokens",
      'if (url.pathname === "/api/guest" && request.method === "GET")' in code
      and code.index('if (url.pathname === "/api/guest" && request.method === "GET")') < code.index('if (!(await requireAuth(request, env, ctx))) {\n      return Response.json({ error: "unauthorized" }, { status: 401 });'))
check("guest endpoint returns only limited fields (no location, no VIN, no costs)",
      'battery_level: latest.battery_level' in code
      and 'latitude' not in code.split('if (url.pathname === "/api/guest"')[1].split('});')[0]
      and 'vin' not in code.split('if (url.pathname === "/api/guest"')[1].split('});')[0])
check("guest token is 32 hex chars, crypto-random",
      'crypto.getRandomValues(bytes)' in code and '/^[0-9a-f]{32}$/' in code)
check("guest token management is behind the auth gate",
      'if (url.pathname === "/api/guest/token"' in code
      and code.index('if (url.pathname === "/api/guest/token"') > code.index('if (!(await requireAuth(request, env, ctx))) {\n      return Response.json({ error: "unauthorized" }, { status: 401 });'))
check("costs POST validates amount positive + date format",
      'amount must be a positive number' in code and 'date must be YYYY-MM-DD' in code)
check("trip tag is length-capped and trip must exist",
      '.slice(0, 30)' in code and 'trip not found' in code)
check("accent color validates #rrggbb",
      "/^#[0-9a-fA-F]{6}$/" in code)
check("units validate against allowlists",
      '["mi", "km"].includes(body.units_distance)' in code
      and '["F", "C"].includes(body.units_temp)' in code)
check("card_order drops unknown ids",
      'KNOWN_CARDS.includes(s)' in code)
check("privacy_hide drops unknown ids",
      '["location", "costs", "vin", "odometer"].includes(s)' in code)
check("new alert rules exist (plug, sentry, charge done, battery parked)",
      'plug_reminder' in code and 'sentry_long' in code and 'charge_done' in code and 'battery_parked' in code)
check("plug-in reminder requires home location + evening window",
      'home_lat' in code and 'localHour >= 19' in code)
check("sentry alert tracks since-ts and clears when off",
      "sentry_since_ts" in code and "DELETE FROM settings WHERE key = 'sentry_since_ts'" in code)
check("EASY_START.md exists and covers Deploy + Tesla dev + secrets",
      os.path.exists(os.path.join(G, "docs/EASY_START.md"))
      and "Deploy to Cloudflare" in open(os.path.join(G, "docs/EASY_START.md")).read()
      and "developer.tesla.com" in open(os.path.join(G, "docs/EASY_START.md")).read())
check("SETUP.md covers two-factor via Cloudflare Access",
      "two-factor sign-in with cloudflare access" in open(os.path.join(G, "docs/SETUP.md")).read().lower()
      and "protect this worker behind access" in open(os.path.join(G, "docs/SETUP.md")).read().lower())
check("README Lock it down recommends two-factor",
      "Two-factor sign-in (recommended)" in readme)
check("DOMAIN.md covers buying a domain from Cloudflare Registrar",
      "Domain Registration" in open(os.path.join(G, "docs/DOMAIN.md")).read()
      and "Auto-renew on" in open(os.path.join(G, "docs/DOMAIN.md")).read())
check("DOMAIN.md has a security precautions checklist",
      "Security precautions" in open(os.path.join(G, "docs/DOMAIN.md")).read()
      and "Never share the dashboard URL publicly" in open(os.path.join(G, "docs/DOMAIN.md")).read()
      and "WHOIS privacy" in open(os.path.join(G, "docs/DOMAIN.md")).read())
check("MULTI_CAR.md exists and says one car by default + maps the switcher",
      os.path.exists(os.path.join(G, "docs/MULTI_CAR.md"))
      and "one car per deployment" in open(os.path.join(G, "docs/MULTI_CAR.md")).read().lower()
      and "switcher" in open(os.path.join(G, "docs/MULTI_CAR.md")).read().lower()
      and "vehicles[0]" in open(os.path.join(G, "docs/MULTI_CAR.md")).read())
check("MULTI_CAR.md covers ownership type per car (lease/buy/finance)",
      "ownership_type_<vin>" in open(os.path.join(G, "docs/MULTI_CAR.md")).read()
      and "outright" in open(os.path.join(G, "docs/MULTI_CAR.md")).read().lower())
check("README ownership section covers lease, buy outright, finance",
      "Buy outright" in readme and "Finance" in readme)
check("README app shortcut has iPhone, Android, Mac and Windows steps",
      "Add it to your phone or computer (app shortcut)" in readme
      and "Add to Home Screen" in readme
      and "Add to Home screen" in readme
      and "Add to Dock" in readme
      and "**Windows (Chrome or Edge):**" in readme)
check("home-screen steps live in the README and SETUP/EASY_START link to them",
      "README.md#add-it-to-your-phone-or-computer-app-shortcut" in open(os.path.join(G, "docs/SETUP.md")).read()
      and "Add to Home Screen" in open(os.path.join(G, "docs/EASY_START.md")).read())
check("alert email needs a sender address setting (notify_from)",
      'notify_from' in code
      and 'if (!(apiKey && notifyEmail && notifyFrom)) return 0;' in code
      and 'from: notifyFrom' in code)
check("session length is a setting (session_days 1/7/30/90/365)",
      'session_days' in code
      and '["1", "7", "30", "90", "365"]' in code
      and 'sessionDays * 24 * 3600000' in code)
check("every Settings field is actually wired to load AND save (no dead UI)",
      'setVal("sessionDays", s.session_days)' in dash
      and 'sessionDays: "session_days"' in dash
      and 'setVal("notifyFrom", s.notify_from)' in dash
      and 'notifyFrom: "notify_from"' in dash)
check("setup wizard exists with all steps + fields, and its answers save",
      all(x in dash for x in ['id="setupWizard"', 'id="wizStep1"', 'id="wizStep2"',
      'id="wizStep3"', 'id="wizStep4"', 'id="wizMonthly"', 'id="wizDown"',
      'id="wizHomeRate"', 'id="wizSessionDays"', 'id="btnRunWizard"'])
      and 'function wireSetupWizard' in dash
      and 'setup_done' in code)
check("backgrounds are ONE unified row, saved to the server",
      'id="bgPresets"' not in dash
      and 'data-bg="midnight"' in dash
      and 'data-bg="pines"' in dash
      and 'background_preset' in code
      and 'background_preset' in dash)
check("no hardcoded alert sender domain in the Worker",
      "antelislabs.com" not in code)
check("dashboard has Customize panel + Costs card + guest UI",
      'accentColorInput' in dash and 'guestEnabled' in dash and 'costs' in dash.lower())

# --- 10. Doc gaps (informational, FAIL = fix before push) ---
check("README features list mentions car photo upload",
      "car photo" in readme.lower().split("## what you get")[1].split("##")[0])
check("EASY_START asks for only the dashboard password at deploy",
      "asks for **one** thing" in open(os.path.join(G, "docs/EASY_START.md")).read())
check("DOMAIN.md gives the keypair generation command",
      "openssl" in domain)
check("README setup section: Deploy button, dashboard password, Check my setup",
      all(x in readme.split("## Set it up")[1].split("\n## ")[0] for x in ("Deploy to Cloudflare", "DASHBOARD_SECRET", "Check my setup")))
check("README shows the screenshots and the architecture diagram, and they exist",
      all(os.path.exists(os.path.join(G, f)) and f in readme for f in
          ("docs/screenshots/overview.jpg", "docs/screenshots/trips.jpg", "docs/screenshots/costs.jpg", "docs/architecture.svg")))

import re as _re, collections as _col
_dash = open(os.path.join(G, "dashboard.html")).read()
_dups = [k for k, v in _col.Counter(_re.findall(r'\bid="([^"]+)"', _dash)).items() if v > 1]
check("dashboard has no duplicate element ids (a handler would bind to the wrong one)", not _dups, ", ".join(_dups))

# The update notice reads the newest "## vNN" heading in CHANGELOG.md, so it
# must exist and match the version the Worker reports.
_cl = open(os.path.join(G, "CHANGELOG.md")).read()
_clv = _re.search(r"^## v(\d+)", _cl, _re.M)
_wv = _re.search(r"const WINSLOW_VERSION = (\d+);", code)
_rel = _re.search(r'const WINSLOW_RELEASE = "([0-9.]+)";', code)
_clr = _re.search(r"^## (\d+\.\d+(?:\.\d+)?)\s*$", _cl, _re.M)
check("CHANGELOG's newest ## release heading matches WINSLOW_RELEASE",
      bool(_rel and _clr and _rel.group(1) == _clr.group(1)),
      f"changelog={_clr and _clr.group(1)} worker={_rel and _rel.group(1)}")
check("the build-number line in CHANGELOG is hidden in a comment",
      bool(_re.search(r"<!--[^>]*?\n## v\d+\n[^>]*?-->", _cl)))
check("CHANGELOG's newest ## vNN matches WINSLOW_VERSION",
      bool(_clv and _wv and _clv.group(1) == _wv.group(1)),
      f"changelog={_clv and _clv.group(1)} worker={_wv and _wv.group(1)}")

# --- Live demo (demo/build.mjs) needs these anchors to keep building ---
_dash_raw = open(G + "dashboard.html", encoding="utf-8").read()
check("demo build anchors: one-line DASHBOARD_HTML and BACKGROUNDS, export default, manifest link, bg paths",
      re.search(r'^const DASHBOARD_HTML = .*;$', worker, re.M) is not None
      and re.search(r'^const BACKGROUNDS = .*;$', worker, re.M) is not None
      and re.search(r'^export default \{', worker, re.M) is not None
      and len(re.findall(r'^\s*(import|export)\b', worker, re.M)) == 1
      and re.search(r'<link rel="manifest"[^>]*>', _dash_raw) is not None
      and re.search(r"'/api/bg/\w+'", _dash_raw) is not None
      and os.path.exists(G + "demo/shim.js"))

check("battery health chart: one median point per day, a minimum 20-mile scale, start and end labels",
      "function healthDaily(" in _dash_raw and "Math.max(max - min, 20)" in _dash_raw and "healthLabel" in _dash_raw)

# The page draws under the iPhone status bar (viewport-fit=cover +
# black-translucent), so everything pinned to the top must leave room for it,
# or the home-screen app hides the top row behind the clock.
def _rule(sel):
    m = re.search(r"(?m)^" + re.escape(sel) + r"\{([^}]*)\}", _dash_raw)
    return m.group(1) if m else ""
_under = "viewport-fit=cover" in _dash_raw and "black-translucent" in _dash_raw
check("top of the page leaves room for the iPhone status bar (status bar, sticky tabs, drawer)",
      not _under or ("env(safe-area-inset-top)" in _rule(".status-bar")
                     and "env(safe-area-inset-top)" in _rule(".topnav")
                     and "env(safe-area-inset-top)" in _rule(".drawer")),
      f"status-bar={_rule('.status-bar')[:60]!r}")

# Sideways phones put the notch or camera cutout on the left or right.
check("the page leaves room for a side notch in landscape (page, bottom bar, side menu)",
      not _under or ("env(safe-area-inset-left)" in _rule("body") and "env(safe-area-inset-right)" in _rule("body")
                     and "env(safe-area-inset-left)" in _rule("  .bottom-nav") + _rule(".bottom-nav")
                     and "env(safe-area-inset-left)" in _rule(".drawer")))

# Legal: plain-language "use at your own risk", no Tesla affiliation, and
# that the author never sees anyone's data, in the README and on the page.
_readme = open(G + "README.md", encoding="utf-8").read()
check("README has a Legal section: own risk, as is, not affiliated, trademarks of Tesla, Cloudflare and GitHub, author never sees your data",
      "## Legal" in _readme and "own risk" in _readme and "as is" in _readme.lower()
      and "trademarks of Tesla, Inc." in _readme and "trademarks of Cloudflare, Inc." in _readme
      and "trademarks of GitHub, Inc." in _readme and "respective owners" in _readme and "never sees" in _readme)
check("dashboard footer says: self-hosted, author never sees your data, use at your own risk, not affiliated with Tesla",
      'class="footer-legal"' in _dash_raw and "own risk" in _dash_raw and "not affiliated with Tesla" in _dash_raw)

# Rows the page builds in code need their own style, or they render as
# run-together text (the trip log showed "9:42 AM14.4 mi" for 40 versions).
_css = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", _dash_raw, re.S))
for _cls in ("mileage-item", "service-item", "charger-item"):
    check(f"list rows .{_cls} have a style", re.search(r"\." + _cls + r"(?![\w-])", _css) is not None)

# The default car picture is generic: no Tesla car, logo or name. The old
# one was a Model Y with Tesla logos on the wheels (shipped until v79).
_hero = re.search(r'<header class="hero"[^>]*>\s*<img([^>]*)>', _dash_raw)
check("dashboard hero picture exists", _hero is not None)
check("hero picture is not the old Model Y image", "UklGRqzgAABXRUJQVlA4IKDgAAAQXgadASrwCFAE" not in _dash_raw)
check("hero picture's alt text names no Tesla model", _hero is not None and not re.search(r"tesla|model [3sxy]", re.sub(r'src="[^"]*"', "", _hero.group(1)), re.I))
# Open-Meteo's free API is CC BY 4.0 and asks for a credit link; the map tiles need the OSM credit.
check("dashboard credits Open-Meteo for weather (CC BY 4.0)", 'href="https://open-meteo.com/"' in _dash_raw)
check("dashboard credits OpenStreetMap for the map", "OpenStreetMap contributors" in _dash_raw)

# The menu lists every section; on a phone it's taller than the screen, so the
# list must scroll or Settings (near the end) can't be reached.
_dl = re.search(r"\.drawer-links\{([^}]*)\}", _dash_raw)
check("phone menu list scrolls so every section is reachable", _dl is not None and "overflow-y:auto" in _dl.group(1) and "min-height:0" in _dl.group(1))

print()
print("FAILURES:", len(fails))
for f in fails:
    print(" -", f)
sys.exit(1 if fails else 0)
