#!/usr/bin/env python3
"""Re-embed dashboard.html into worker.js after editing the dashboard.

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

with open("worker.js", "w", encoding="utf-8") as f:
    f.write(src2)
print(f"worker.js updated with dashboard.html ({len(html)} bytes) + {len(bgs)} backgrounds")
