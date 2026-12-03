#!/usr/bin/env bash
# Winslow — one-command setup (easy mode).
#
# Sets up everything Cloudflare-side: creates the D1 database, applies
# the schema, stores your four secrets, and deploys the Worker.
#
# What it does NOT do (you do these by hand, once):
#   1. Create the Tesla developer app at developer.tesla.com
#      (the README + docs/AI-PROMPT.md walk through it — name it anything
#      WITHOUT "Tesla" in the name, scopes vehicle_device_data +
#      vehicle_location).
#   2. Connect your Tesla account (open the authorization URL, approve).
#   3. Register the partner account (POST /api/register-partner).
#   4. Fill in Settings on the dashboard (lease/loan, home rate, insurance).
#
# Usage:
#   ./setup.sh
#
# Requirements: node + npx wrangler (logged in: `npx wrangler login`),
# and openssl if you want it to generate the Tesla keypair for you.
set -euo pipefail

cd "$(dirname "$0")"

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\n!! %s\n' "$*" >&2; exit 1; }

command -v npx >/dev/null || die "npx not found — install Node.js first (https://nodejs.org)."
npx wrangler --version >/dev/null 2>&1 || die "wrangler not found — run: npm install -g wrangler"

# --- 1. D1 database -------------------------------------------------------
say "D1 database"
DB_NAME="winslow"
if npx wrangler d1 list 2>/dev/null | grep -q "│ $DB_NAME "; then
  echo "Database '$DB_NAME' already exists — reusing it."
else
  echo "Creating D1 database '$DB_NAME'..."
  npx wrangler d1 create "$DB_NAME"
fi
DB_ID="$(npx wrangler d1 list --json 2>/dev/null | python3 -c "import json,sys; print(next((d['uuid'] for d in json.load(sys.stdin) if d['name']=='$DB_NAME'), ''))")"
[ -n "$DB_ID" ] || die "Could not find the '$DB_NAME' database id. Create it in the Cloudflare dashboard and re-run."
echo "Database id: $DB_ID"

# Point wrangler.toml at it (adds database_id under the D1 binding).
if grep -q '^database_id' wrangler.toml; then
  echo "wrangler.toml already has a database id — leaving it."
else
  python3 - "$DB_ID" <<'PY'
import sys
p = "wrangler.toml"; s = open(p).read()
s = s.replace('database_name = "winslow"', 'database_name = "winslow"\ndatabase_id = "%s"' % sys.argv[1], 1)
open(p, "w").write(s)
PY
  echo "wrangler.toml updated with the database id."
fi

say "Applying schema.sql"
npx wrangler d1 execute "$DB_NAME" --file=./schema.sql --remote

# --- 2. Secrets ------------------------------------------------------------
say "Secrets (stored in Cloudflare, never in this repo)"
echo "Required: DASHBOARD_SECRET (a long random password for your dashboard)."
echo "Optional here (or paste them into the dashboard's Setup card later):"
echo "  TESLA_CLIENT_ID, TESLA_CLIENT_SECRET (from developer.tesla.com)"
echo "  TESLA_PUBLIC_KEY_PEM (or Generate keypair -> Save in the Setup card)"
echo

prompt_secret() { # $1 = name, $2 = "hidden" or "visible"; blank = skip
  local name="$1" mode="$2" val=""
  if [ "$mode" = "hidden" ]; then
    printf '%s: ' "$name"
    IFS= read -rs val; echo
  else
    printf '%s: ' "$name"
    IFS= read -r val
  fi
  if [ -z "$val" ]; then echo "  skipped $name — paste it into the dashboard's Setup card later."; return 0; fi
  printf '%s' "$val" | npx wrangler secret put "$name"
}

prompt_secret TESLA_CLIENT_ID visible
prompt_secret TESLA_CLIENT_SECRET hidden

printf 'DASHBOARD_SECRET (leave blank to generate one): '
IFS= read -rs DASHBOARD_SECRET; echo
if [ -z "$DASHBOARD_SECRET" ]; then
  DASHBOARD_SECRET="$(openssl rand -hex 24 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  echo "Generated a random dashboard secret — SAVE IT, it is your dashboard password:"
  echo "  $DASHBOARD_SECRET"
fi
printf '%s' "$DASHBOARD_SECRET" | npx wrangler secret put DASHBOARD_SECRET

# Public key: a file, not typed text (it is a multi-line PEM block).
if [ -n "${TESLA_PUBLIC_KEY_PEM_FILE:-}" ]; then
  PEM_FILE="$TESLA_PUBLIC_KEY_PEM_FILE"
else
  printf 'Tesla public key: path to tesla_public.pem, "gen" to generate one, or blank to do it in the dashboard: '
  IFS= read -r PEM_FILE
fi
if [ -z "$PEM_FILE" ]; then
  echo "  skipped — use Setup card -> Generate keypair -> Save public key to my tracker."
elif [ "$PEM_FILE" = "gen" ]; then
  command -v openssl >/dev/null || die "openssl not found — generate the keypair by hand (see docs/DOMAIN.md) and re-run with TESLA_PUBLIC_KEY_PEM_FILE=tesla_public.pem"
  echo "Generating a Tesla keypair (~/.config/winslow/tesla_private.pem + tesla_public.pem)..."
  mkdir -p "$HOME/.config/winslow"
  openssl ecparam -genkey -name prime256v1 -noout -out "$HOME/.config/winslow/tesla_private.pem"
  openssl ec -in "$HOME/.config/winslow/tesla_private.pem" -pubout -out "$HOME/.config/winslow/tesla_public.pem"
  echo "KEEP $HOME/.config/winslow/tesla_private.pem SAFE and never share it. It is NOT uploaded, and it lives outside the repo so it can never be committed by accident."
  PEM_FILE="$HOME/.config/winslow/tesla_public.pem"
fi
if [ -n "$PEM_FILE" ]; then
  [ -f "$PEM_FILE" ] || die "Public key file not found: $PEM_FILE"
  npx wrangler secret put TESLA_PUBLIC_KEY_PEM < "$PEM_FILE"
  echo "Public key stored."
fi

# --- 3. Deploy --------------------------------------------------------------
say "Deploying the Worker"
npx wrangler deploy

say "Done. Finish in your dashboard:"
echo "  Open https://YOUR-WORKER-URL/dashboard (the workers.dev address wrangler"
echo "  printed above, + /dashboard) and sign in with your DASHBOARD_SECRET."
echo "  The Setup card walks you through the rest with copy buttons:"
echo "    1. Make the Tesla developer app (developer.tesla.com, name without 'Tesla')."
echo "    2. Paste its Client ID + Secret into the Setup card (if you skipped them here)."
echo "    3. Generate keypair -> Save public key (if you skipped it here)."
echo "    4. Connect Tesla account. Region + Tesla registration happen on their own."
echo "    5. Check my setup. Open the Tesla app once, then tap Refresh."
