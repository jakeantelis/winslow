#!/usr/bin/env python3
"""Re-embed dashboard.html, the backgrounds and the app icons into worker.js.

The Worker serves the dashboard from the DASHBOARD_HTML constant, so
after changing dashboard.html, run this to update worker.js, then deploy:

  python3 build.py && npx wrangler deploy

The dashboard secret is in NEITHER file and never reaches the browser:
the dashboard signs in with POST /api/login and an HttpOnly session
cookie, so the page carries no secret and no placeholder for one.
"""
import json
import re

with open("dashboard.html", encoding="utf-8") as f:
    html = f.read()
assert "__DASHBOARD_SECRET__" not in html, "dashboard.html must not carry a secret placeholder"

with open("worker.js", encoding="utf-8") as f:
    src = f.read()

new_const = "const DASHBOARD_HTML = " + json.dumps(html) + ";"
# A JSON string: double-quoted, backslash escapes handled, so the match
# ends at the real closing quote, not at a semicolon inside the HTML.
pattern = r'const DASHBOARD_HTML = "(?:\\.|[^"\\])*";'
src2, n = re.subn(pattern, lambda _: new_const, src, count=1, flags=re.DOTALL)
assert n == 1, "DASHBOARD_HTML constant not found in worker.js"

# Theme background photos: backgrounds/<name>.webp -> BACKGROUNDS in
# worker.js, served at /api/bg/<name> only when a user picks one.
import base64, glob, os
bgs = {}
for path in sorted(glob.glob("backgrounds/*.webp")):
    with open(path, "rb") as f:
        bgs[os.path.splitext(os.path.basename(path))[0]] = base64.b64encode(f.read()).decode("ascii")
src2, n = re.subn(r"const BACKGROUNDS = \{.*?\};", lambda _: "const BACKGROUNDS = " + json.dumps(bgs) + ";", src2, count=1, flags=re.DOTALL)
assert n == 1, "BACKGROUNDS constant not found in worker.js"
for name in re.findall(r"/api/bg/(\w+)", html):
    assert name in bgs, f"dashboard.html uses /api/bg/{name} but backgrounds/{name}.webp is missing"

# App icons: icon.png, icon-maskable.png and badge.png (rendered from
# icon.svg / badge.svg) are embedded base64 in their /api/... routes.
for route, path in (("/api/icon.png", "icon.png"), ("/api/icon-maskable.png", "icon-maskable.png"), ("/api/badge.png", "badge.png")):
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    pat = r'(if \(url\.pathname === "' + re.escape(route) + r'"\) \{\s*const bin = Uint8Array\.from\(atob\(")[A-Za-z0-9+/=]*(")'
    src2, n = re.subn(pat, lambda m: m.group(1) + b64 + m.group(2), src2, count=1)
    assert n == 1, f"{route} icon not found in worker.js"

with open("worker.js", "w", encoding="utf-8") as f:
    f.write(src2)
print(f"worker.js updated with dashboard.html ({len(html)} bytes) + {len(bgs)} backgrounds + 3 icons")
