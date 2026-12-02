# Generates docs/setup-steps.svg, docs/features.svg, docs/do-more.svg
import html, os, sys
OUT = sys.argv[1]
FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
BG = "#0b0d0e"; CARD = "#15181b"; LINE = "#262b30"; INK = "#f2f4f5"; MUTED = "#9aa4ad"
def e(s): return html.escape(s, quote=True)

# Simple line icons drawn in a 24x24 box (stroke = currentColor-like param)
ICONS = {
 "cloud": "M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18Z",
 "key":   "M14.5 9.5a4 4 0 1 1-1.3 2.9L4 21.5v-3h3v-3h3l1.2-1.2M15.5 8.5h.01",
 "car":   "M3 15l1.6-4.6A2 2 0 0 1 6.5 9h11a2 2 0 0 1 1.9 1.4L21 15v3h-2.5M3 15v3h2.5M3 15h18M7.5 18a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0Zm6 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0",
 "check": "M5 12.5l4.5 4.5L19 7.5",
 "battery":"M3 8h15a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Zm18 3v2M5 11v2M8 11v2M11 11v2",
 "route": "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 15V9a3 3 0 0 1 3-3h4M18 9v6a3 3 0 0 1-3 3h-4",
 "bolt":  "M13 3 5 14h6l-1 7 8-11h-6l1-7Z",
 "dollar":"M12 3v18M16.5 7.5C16 6 14.3 5 12 5c-2.8 0-4.5 1.4-4.5 3.3 0 4.4 9 2.5 9 7 0 1.9-1.9 3.7-4.5 3.7-2.4 0-4.2-1.1-4.8-2.8",
 "calendar":"M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3",
 "heart": "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z",
 "gauge": "M4 15a8 8 0 1 1 16 0M12 15l4-5M7 15h.01M17 15h.01",
 "pin":   "M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11Zm0-9a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
 "chat":  "M4 5h16v11H9l-5 4V5Zm4 5h8M8 13h5",
 "globe": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z",
 "shield":"M12 3 5 6v6c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6l-7-3Zm-3 9 2 2 4-4",
 "mail":  "M4 6h16v12H4zM4 7l8 6 8-6",
 "phone": "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm3 15h2",
 "stream":"M3 12h3l3-7 4 14 3-7h5",
 "lock":  "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6zM12 15v2",
}
def icon(name, x, y, size, color, sw=1.8):
    s = size / 24
    return f'<g transform="translate({x},{y}) scale({s})" fill="none" stroke="{color}" stroke-width="{sw/s*s:.2f}" stroke-linecap="round" stroke-linejoin="round"><path d="{ICONS[name]}"/></g>'

def svg(w, h, body, title, desc):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-labelledby="t d" font-family="{FONT}">
<title id="t">{e(title)}</title><desc id="d">{e(desc)}</desc>
<rect width="{w}" height="{h}" fill="{BG}"/>
{body}
</svg>
'''

# ---------- 1. Setup in 4 steps ----------
steps = [
  ("cloud", "#f6821f", "1", "Deploy", ["One click into your free", "Cloudflare account.", "Make up a password."]),
  ("key",   "#4c9aff", "2", "Sign in", ["Open /dashboard. The", "Setup card has every", "value ready to copy."]),
  ("car",   "#e82127", "3", "Connect Tesla", ["Make a Tesla dev app,", "paste its keys, tap", "Connect. Region auto."]),
  ("check", "#3fb950", "4", "Done", ["Check my setup turns", "green. Wake the car", "once — data flows."]),
]
W, H = 960, 330
b = [f'<text x="40" y="52" fill="{INK}" font-size="26" font-weight="800">Set up in about 10 minutes</text>',
     f'<text x="40" y="80" fill="{MUTED}" font-size="15">No code, no domain, no credit card. Everything runs in your own accounts.</text>']
cw, gap, top = 200, 20, 110
for i, (ic, col, n, ttl, lines) in enumerate(steps):
    x = 40 + i * (cw + gap)
    b.append(f'<rect x="{x}" y="{top}" width="{cw}" height="180" rx="16" fill="{CARD}" stroke="{LINE}"/>')
    b.append(f'<rect x="{x}" y="{top}" width="{cw}" height="6" rx="3" fill="{col}"/>')
    b.append(f'<circle cx="{x+40}" cy="{top+48}" r="22" fill="{col}" fill-opacity="0.16"/>')
    b.append(icon(ic, x+28, top+36, 24, col, 2))
    b.append(f'<text x="{x+cw-22}" y="{top+56}" fill="{col}" font-size="30" font-weight="800" text-anchor="end" opacity="0.9">{n}</text>')
    b.append(f'<text x="{x+20}" y="{top+98}" fill="{INK}" font-size="17" font-weight="700">{e(ttl)}</text>')
    for j, ln in enumerate(lines):
        b.append(f'<text x="{x+20}" y="{top+124+j*19}" fill="{MUTED}" font-size="13.5">{e(ln)}</text>')
    if i < 3:
        ax = x + cw + 2
        b.append(f'<path d="M{ax} {top+90} l{gap-6} 0" stroke="{MUTED}" stroke-width="2" stroke-linecap="round"/><path d="M{ax+gap-10} {top+85} l5 5 -5 5" fill="none" stroke="{MUTED}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>')
open(os.path.join(OUT, "setup-steps.svg"), "w").write(svg(W, H, "\n".join(b), "Set up Winslow in 4 steps",
  "1 Deploy to your free Cloudflare account. 2 Open your dashboard and sign in. 3 Make a Tesla developer app, paste its keys, connect. 4 Check my setup turns green; wake the car once."))

# ---------- 2. Features ----------
feats = [
  ("battery","#3fb950","Battery & range","Live %, range, charging"),
  ("route",  "#4c9aff","Every trip","Auto-detected, taggable"),
  ("bolt",   "#f6c343","Charging cost","Home vs Supercharger"),
  ("dollar", "#e82127","True cost per mile","Payment, insurance, power"),
  ("calendar","#a371f7","Lease pacing","On pace? Projected overage"),
  ("heart",  "#f778ba","Battery health","Degradation & range trend"),
  ("gauge",  "#f6821f","Tires & alerts","Low tire, battery, Sentry"),
  ("pin",    "#39c5cf","Location & weather","Where it's parked + weather"),
  ("chat",   "#7ee787","Ask your car","Chat here + your AI via MCP"),
]
W, H = 960, 470
b = [f'<text x="40" y="52" fill="{INK}" font-size="26" font-weight="800">What Winslow shows you</text>',
     f'<text x="40" y="80" fill="{MUTED}" font-size="15">The history and money math the Tesla app doesn’t keep — read-only, never wakes the car.</text>']
cw, ch, gx, gy, top = 280, 104, 20, 16, 106
for i, (ic, col, ttl, sub) in enumerate(feats):
    r, c = divmod(i, 3)
    x, y = 40 + c * (cw + gx), top + r * (ch + gy)
    b.append(f'<rect x="{x}" y="{y}" width="{cw}" height="{ch}" rx="16" fill="{CARD}" stroke="{LINE}"/>')
    b.append(f'<rect x="{x+18}" y="{y+22}" width="56" height="56" rx="14" fill="{col}" fill-opacity="0.15"/>')
    b.append(icon(ic, x+32, y+36, 28, col, 2))
    b.append(f'<text x="{x+92}" y="{y+48}" fill="{INK}" font-size="17" font-weight="700">{e(ttl)}</text>')
    b.append(f'<text x="{x+92}" y="{y+71}" fill="{MUTED}" font-size="13.5">{e(sub)}</text>')
open(os.path.join(OUT, "features.svg"), "w").write(svg(W, H, "\n".join(b), "What Winslow shows you",
  "Battery and range, every trip, charging cost, true cost per mile, lease pacing, battery health, tires and alerts, location and weather, and a built-in chat plus MCP for your AI."))

# ---------- 3. Do more ----------
more = [
  ("shield","#3fb950","Two-factor sign-in","Cloudflare Access, free up to 50 users","Recommended", "5 min"),
  ("phone", "#4c9aff","Home-screen app","Safari or Chrome → Add to Home Screen","Recommended", "1 min"),
  ("mail",  "#f6c343","Email alerts","Free Resend key → low tire, plug-in, Sentry","Nice to have", "5 min"),
  ("globe", "#a371f7","Your own domain","Cloudflare Registrar, about $5–10/yr","Nice to have", "10 min"),
  ("chat",  "#7ee787","Ask your AI","Claude or ChatGPT via built-in MCP","Nice to have", "2 min"),
  ("stream","#f6821f","Live streaming","Fleet Telemetry on an always-on VM","Advanced", "an evening"),
  ("lock",  "#e82127","Vehicle commands","Off by default · needs Tesla proxy","Advanced", "see COMMANDS.md"),
]
W, H = 960, 520
b = [f'<text x="40" y="52" fill="{INK}" font-size="26" font-weight="800">Do more (all optional)</text>',
     f'<text x="40" y="80" fill="{MUTED}" font-size="15">Winslow works out of the box. These level it up — roughly in the order we’d do them.</text>']
cw, ch, gx, gy, top = 430, 82, 20, 14, 104
tagcol = {"Recommended": "#3fb950", "Nice to have": "#4c9aff", "Advanced": "#f6821f"}
for i, (ic, col, ttl, sub, tag, t) in enumerate(more):
    r, c = divmod(i, 2)
    x, y = 40 + c * (cw + gx), top + r * (ch + gy)
    if i == 6: x = 40 + (cw + gx) // 2  # center the last card
    b.append(f'<rect x="{x}" y="{y}" width="{cw}" height="{ch}" rx="16" fill="{CARD}" stroke="{LINE}"/>')
    b.append(f'<rect x="{x+16}" y="{y+17}" width="48" height="48" rx="12" fill="{col}" fill-opacity="0.15"/>')
    b.append(icon(ic, x+28, y+29, 24, col, 2))
    b.append(f'<text x="{x+80}" y="{y+37}" fill="{INK}" font-size="16.5" font-weight="700">{e(ttl)}</text>')
    b.append(f'<text x="{x+80}" y="{y+60}" fill="{MUTED}" font-size="13">{e(sub)}</text>')
    tc = tagcol[tag]; tw = 20 + len(tag) * 7.4
    b.append(f'<rect x="{x+cw-tw-16}" y="{y+18}" width="{tw}" height="22" rx="11" fill="{tc}" fill-opacity="0.15" stroke="{tc}" stroke-opacity="0.6"/>')
    b.append(f'<text x="{x+cw-16-tw/2}" y="{y+33}" fill="{tc}" font-size="11.5" font-weight="700" text-anchor="middle">{e(tag)}</text>')
    b.append(f'<text x="{x+cw-16}" y="{y+62}" fill="{MUTED}" font-size="12" text-anchor="end">{e(t)}</text>')
open(os.path.join(OUT, "do-more.svg"), "w").write(svg(W, H, "\n".join(b), "Do more with Winslow",
  "Optional upgrades: two-factor sign-in with Cloudflare Access (free up to 50 users), home-screen app, email alerts, your own domain, ask your AI via MCP, live streaming with Fleet Telemetry (advanced), vehicle commands (advanced)."))
print("ok")
