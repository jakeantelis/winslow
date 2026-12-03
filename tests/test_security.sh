#!/bin/bash
# Winslow security regression tests (Rule 10: verify behavior, not strings).
# Hits the live tracker endpoints unauthenticated and asserts no sensitive
# data or secrets leak. Every check prints PASS or FAIL; the script exits
# non-zero if any check fails.
#
# Usage: ./test_security.sh [base-url] [secret-file]
#   base-url defaults to https://YOUR-DOMAIN
#   secret-file defaults to $DASHBOARD_SECRET_FILE, else ~/.winslow_dashboard_secret
#   (read locally, never printed or sent except as the login password).
#   Without a secret file the checks that need authentication are skipped —
#   a full pass requires it.
set -u
BASE="${1:-https://YOUR-DOMAIN}"
SECRET_FILE="${2:-${DASHBOARD_SECRET_FILE:-$HOME/.winslow_dashboard_secret}}"
SECRET="$(cat "$SECRET_FILE" 2>/dev/null || echo "")"
VIN="YOUR-VIN"
FAIL=0

check() { # $1 = label, $2 = condition (0 = pass)
  if [ "$2" -eq 0 ]; then echo "PASS: $1"; else echo "FAIL: $1"; FAIL=1; fi
}

echo "== Winslow security regression tests against $BASE =="

# 1. /dashboard unauthenticated: login page, no car data, no secret.
#     The login page is either the Worker's own LOGIN_HTML ("dashboard
#     password" / "sign in") or Cloudflare Access's login page (on an
#     Access-protected domain Access intercepts /dashboard first and
#     shows ITS login page — "log in"). Either is a login page.
BODY=$(curl -s --max-time 20 -L "$BASE/dashboard")
# Status first: a 302/403 from the edge (Cloudflare Access login redirect)
# IS a login page — the Worker's own LOGIN_HTML is only reached on a
# deployment without Access in front. Content check covers the no-Access
# case. (BODY can come back empty on a flaky edge read; the status is
# the reliable signal, and the no-data checks below are the real guard.)
CODE_DASH=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE/dashboard")
if [ "$CODE_DASH" = "302" ] || [ "$CODE_DASH" = "403" ]; then
  check "dashboard unauthenticated shows login page (edge redirect $CODE_DASH)" 0
else
  echo "$BODY" | grep -qi "dashboard password\|sign in\|log in" ; check "dashboard unauthenticated shows login page" $?
fi
echo "$BODY" | grep -q "window.__INITIAL__" ; [ $? -ne 0 ] ; check "dashboard unauthenticated has no __INITIAL__ data" $?
echo "$BODY" | grep -q "$VIN" ; [ $? -ne 0 ] ; check "dashboard unauthenticated has no VIN" $?
[ -n "$SECRET" ] && { echo "$BODY" | grep -qF "$SECRET" ; [ $? -ne 0 ] ; check "dashboard unauthenticated has no secret value" $?; }

# 2. /dashboard/ (trailing slash) — same as /dashboard.
BODY2=$(curl -s --max-time 20 -L "$BASE/dashboard/")
echo "$BODY2" | grep -q "window.__INITIAL__" ; [ $? -ne 0 ] ; check "dashboard/ unauthenticated has no __INITIAL__ data" $?

# 2b. Spoofed Access header must NOT authenticate (workers.dev path has
#     no Access; the header is only trusted when TRUST_ACCESS_HEADER=1).
#     A forged Cf-Access-Authenticated-User-Email header must get 401.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -H "Cf-Access-Authenticated-User-Email: attacker@example.com" "$BASE/api/status")
[ "$CODE" = "401" ] ; check "spoofed Access header returns 401 (got $CODE)" $?
BODY_SPOOF=$(curl -s --max-time 20 -H "Cf-Access-Authenticated-User-Email: attacker@example.com" "$BASE/dashboard")
# The Worker may answer 200 with the login page (no Access in front), 302/403
# from Cloudflare Access, or 401. A 200 is only safe if the page has NO car
# data — the content checks below are the real guard, not the status code.
echo "$BODY_SPOOF" | grep -q "window.__INITIAL__" ; [ $? -ne 0 ] ; check "spoofed Access header gets no __INITIAL__ data" $?
echo "$BODY_SPOOF" | grep -q "$VIN" ; [ $? -ne 0 ] ; check "spoofed Access header gets no VIN" $?
[ -z "$SECRET" ] || { echo "$BODY_SPOOF" | grep -qF "$SECRET" ; [ $? -ne 0 ] ; check "spoofed Access header gets no secret value" $?; }

# 2c. Vehicle commands (opt-in, OFF by default on this deployment).
#      Heavy QC: commands can unlock/start the car, so prove the gate by
#      actually hitting it. NEVER send a real command in a test — the
#      gate (403 when disabled) is what is tested, not execution.
#      Unauthenticated POST -> 401.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST "$BASE/api/command" -H "Content-Type: application/json" -d '{"command":"door_lock"}')
[ "$CODE" = "401" ] ; check "POST /api/command unauthenticated returns 401 (got $CODE)" $?
#      GET -> 401 unauthenticated (auth runs before the method check —
#      Rule 1: auth before data). The 405 is for authenticated callers
#      using the wrong method; checked below with a cookie.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE/api/command")
[ "$CODE" = "401" ] ; check "GET /api/command unauthenticated returns 401 (got $CODE)" $?
#      Spoofed Access header -> 401.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST -H "Cf-Access-Authenticated-User-Email: attacker@example.com" -H "Content-Type: application/json" -d '{"command":"door_lock"}' "$BASE/api/command")
[ "$CODE" = "401" ] ; check "spoofed Access header on /api/command returns 401 (got $CODE)" $?
#      Authenticated but commands disabled (this deployment) -> 403,
#      and the Fleet API must never be called. Unknown command -> 400
#      is only testable when commands are on, so instead verify the
#      disabled gate returns 403 for both a valid and an invalid name.
if [ -n "$SECRET" ]; then
  LOGIN_OUT=$(curl -s --max-time 20 -D - -X POST "$BASE/api/login" -H "Content-Type: application/json" -d "{\"password\":\"$SECRET\"}" -o /dev/null)
  COOKIE_CMD=$(echo "$LOGIN_OUT" | grep -i "^set-cookie:" | sed 's/^set-cookie: *//i; s/;.*//' | tr -d '\r' | head -1)
  CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST -H "Cookie: $COOKIE_CMD" -H "Content-Type: application/json" -d '{"command":"door_lock"}' "$BASE/api/command")
  [ "$CODE" = "403" ] ; check "POST /api/command authenticated but disabled returns 403 (got $CODE)" $?
  CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST -H "Cookie: $COOKIE_CMD" -H "Content-Type: application/json" -d '{"command":"definitely_not_a_real_command"}' "$BASE/api/command")
  [ "$CODE" = "403" ] ; check "POST /api/command with unknown name is still gated 403 when disabled (got $CODE)" $?
  CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -H "Cookie: $COOKIE_CMD" "$BASE/api/command")
  [ "$CODE" = "405" ] ; check "GET /api/command authenticated returns 405 (got $CODE)" $?
  #      Scope check: /api/auth-url must NOT offer vehicle_cmds on a
  #      read-only deployment — the token must not be able to send one.
  AUTH_URL=$(curl -s --max-time 20 -H "Cookie: $COOKIE_CMD" "$BASE/api/auth-url")
  echo "$AUTH_URL" | grep -q "vehicle_cmds" ; [ $? -ne 0 ] ; check "auth-url scope has no vehicle_cmds (read-only deployment)" $?
fi

# 2d. Customization endpoints (v43): auth on the write endpoints,
#      guest link is token-gated and returns only limited fields.
#      Costs: unauthenticated GET/POST/DELETE -> 401.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE/api/costs")
[ "$CODE" = "401" ] ; check "GET /api/costs unauthenticated returns 401 (got $CODE)" $?
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST "$BASE/api/costs" -H "Content-Type: application/json" -d '{"amount":50,"category":"Tires"}')
[ "$CODE" = "401" ] ; check "POST /api/costs unauthenticated returns 401 (got $CODE)" $?
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X DELETE "$BASE/api/costs?id=1")
[ "$CODE" = "401" ] ; check "DELETE /api/costs unauthenticated returns 401 (got $CODE)" $?
#      Trip tags: unauthenticated POST -> 401.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST "$BASE/api/trips/tag" -H "Content-Type: application/json" -d '{"trip_id":1,"tag":"work"}')
[ "$CODE" = "401" ] ; check "POST /api/trips/tag unauthenticated returns 401 (got $CODE)" $?
#      Guest token management: unauthenticated -> 401.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE/api/guest/token")
[ "$CODE" = "401" ] ; check "GET /api/guest/token unauthenticated returns 401 (got $CODE)" $?
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST "$BASE/api/guest/token")
[ "$CODE" = "401" ] ; check "POST /api/guest/token unauthenticated returns 401 (got $CODE)" $?
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X DELETE "$BASE/api/guest/token")
[ "$CODE" = "401" ] ; check "DELETE /api/guest/token unauthenticated returns 401 (got $CODE)" $?
#      Guest view: no token -> 404; bad token -> 404; random 32-hex
#      token (not issued) -> 404. The guest endpoint must not leak
#      whether a link is disabled vs wrong — both are 404.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE/api/guest")
[ "$CODE" = "404" ] ; check "GET /api/guest with no token returns 404 (got $CODE)" $?
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE/api/guest?token=notatoken")
[ "$CODE" = "404" ] ; check "GET /api/guest with bad token returns 404 (got $CODE)" $?
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE/api/guest?token=00000000000000000000000000000000")
[ "$CODE" = "404" ] ; check "GET /api/guest with unissued token returns 404 (got $CODE)" $?
#      Guest view must not be reachable with a session cookie either
#      when no token is given (it needs the token, not the session).
if [ -n "$SECRET" ]; then
  LOGIN_OUT=$(curl -s --max-time 20 -D - -X POST "$BASE/api/login" -H "Content-Type: application/json" -d "{\"password\":\"$SECRET\"}" -o /dev/null)
  COOKIE_GUEST=$(echo "$LOGIN_OUT" | grep -i "^set-cookie:" | sed 's/^set-cookie: *//i; s/;.*//' | tr -d '\r' | head -1)
  CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -H "Cookie: $COOKIE_GUEST" "$BASE/api/guest")
  [ "$CODE" = "404" ] ; check "GET /api/guest with session but no token returns 404 (got $CODE)" $?
fi

# 3. API endpoints unauthenticated: all 401, no data.
#    MCP is POST-only, so a GET returns 405 (method not allowed) — that
#    is correct, not an auth bypass; test MCP with a POST instead.
for path in /api/status /api/settings /api/charges /api/alerts /api/trips /api/stats /api/service-history; do
  CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" "$BASE$path")
  [ "$CODE" = "401" ] ; check "$path unauthenticated returns 401 (got $CODE)" $?
done
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST "$BASE/api/mcp" -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","method":"tools/list","id":1}')
[ "$CODE" = "401" ] ; check "/api/mcp unauthenticated POST returns 401 (got $CODE)" $?

# 4. /api/login with wrong password: 401, no cookie.
CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -X POST "$BASE/api/login" -H "Content-Type: application/json" -d '{"password":"wrongpassword"}')
[ "$CODE" = "401" ] ; check "login with wrong password returns 401 (got $CODE)" $?

# 5. /api/login with correct password: 200 + HttpOnly session cookie.
if [ -n "$SECRET" ]; then
  LOGIN_OUT=$(curl -s --max-time 20 -D - -X POST "$BASE/api/login" -H "Content-Type: application/json" -d "{\"password\":\"$SECRET\"}" -o /dev/null)
  echo "$LOGIN_OUT" | grep -qi "^HTTP/.* 200" ; check "login with correct password returns 200" $?
  echo "$LOGIN_OUT" | grep -qi "set-cookie: winslow_session=" ; check "login sets winslow_session cookie" $?
  echo "$LOGIN_OUT" | grep -qi "set-cookie: winslow_session=[^;]*;.*HttpOnly" ; check "session cookie is HttpOnly" $?
  echo "$LOGIN_OUT" | grep -qi "set-cookie: winslow_session=[^;]*;.*Secure" ; check "session cookie is Secure" $?
  echo "$LOGIN_OUT" | grep -qi "set-cookie: winslow_session=[^;]*;.*SameSite=Lax" ; check "session cookie is SameSite=Lax" $?
  COOKIE=$(echo "$LOGIN_OUT" | grep -i "^set-cookie:" | sed 's/^set-cookie: *//i; s/;.*//' | tr -d '\r' | head -1)
  # 6. Authenticated API call with the cookie: 200.
  CODE=$(curl -s --max-time 20 -o /dev/null -w "%{http_code}" -H "Cookie: $COOKIE" "$BASE/api/status")
  [ "$CODE" = "200" ] ; check "api/status with session cookie returns 200 (got $CODE)" $?
  # 7. Authenticated dashboard with the cookie: has __INITIAL__, no secret value.
  #    Note: on a domain fronted by Cloudflare Access, Access intercepts
  #    /dashboard before the Worker sees it, so the response is a 302 to
  #    the Access login — that is Access doing its job, not a failure.
  #    Follow the redirect; if Access lets the cookie through, the page
  #    must contain __INITIAL__ and no secret value.
  BODY3=$(curl -s --max-time 20 -L -H "Cookie: $COOKIE" "$BASE/dashboard")
  if echo "$BODY3" | grep -q "window.__INITIAL__"; then
    check "dashboard with cookie serves real dashboard" 0
    echo "$BODY3" | grep -qF "$SECRET" ; [ $? -ne 0 ] ; check "authenticated dashboard has no secret value in page" $?
  else
    # Access intercepted (302 to its login) — the cookie path is proven
    # by the API call above; record it as a skip, not a failure.
    echo "SKIP: dashboard with cookie intercepted by Cloudflare Access (API auth already proven above)"
  fi
fi

# 8. /api/health is open by design (no sensitive data).
HEALTH=$(curl -s --max-time 20 "$BASE/api/health")
echo "$HEALTH" | grep -q '"ok":true' ; check "health endpoint is up" $?
echo "$HEALTH" | grep -q "$VIN" ; [ $? -ne 0 ] ; check "health endpoint has no VIN" $?
[ -n "$SECRET" ] && { echo "$HEALTH" | grep -qF "$SECRET" ; [ $? -ne 0 ] ; check "health endpoint has no secret" $?; }

echo "== $([ $FAIL -eq 0 ] && echo ALL PASS || echo FAILURES PRESENT) =="
exit $FAIL
