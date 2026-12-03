#!/usr/bin/env node
// Runtime auth regression tests — no network, no real secrets, mocked D1.
// Verifies behavior, not strings. Exits non-zero on any failure.
//   node tests/test_runtime_auth.mjs
import worker from '../worker.js';

let FAIL = 0;
function check(label, ok, detail = '') {
  if (ok) console.log(`PASS: ${label}`);
  else { console.log(`FAIL: ${label}${detail ? ' — ' + detail : ''}`); FAIL = 1; }
}

function makeDB() {
  const q = {
    bind() { return q; },
    async first() { return null; },
    async all() { return { results: [] }; },
    async run() { return { meta: {} }; },
  };
  return { prepare() { return q; }, async batch() { return []; }, async exec() { return { count: 0 }; } };
}

const SECRET = 'a-very-long-random-secret-1234567890';
// ctx.access is what Cloudflare sets when Access authenticated the request.
const ctx = { waitUntil() {}, passThroughOnException() {}, access: { aud: 'test-aud', async getIdentity() { return { email: 'me@example.com' }; } } };
const ctxNoAccess = { waitUntil() {}, passThroughOnException() {} };

async function hit(env, path, { headers = {}, method = 'GET', body } = {}) {
  const req = new Request('https://winslow.example.com' + path, { method, headers, body });
  const res = await worker.fetch(req, env, ctx);
  return { status: res.status, body: await res.text() };
}

// --- No Cloudflare Access on this deployment (TRUST_ACCESS_HEADER unset) ---
const env = { DASHBOARD_SECRET: SECRET, DB: makeDB() };

// 1. Unauthenticated dashboard serves a login page, not data, not a 500.
for (const p of ['/dashboard', '/dashboard/']) {
  let r;
  try { r = await hit(env, p); } catch (e) { check(`unauth ${p} does not throw`, false, e.message); continue; }
  check(`unauth ${p} returns 200`, r.status === 200, `status=${r.status}`);
  check(`unauth ${p} serves login page`, /password|sign in/i.test(r.body));
  check(`unauth ${p} has no window.__INITIAL__`, !r.body.includes('window.__INITIAL__'));
  check(`unauth ${p} leaks no secret`, !r.body.includes(SECRET));
}

// 2. Unauthenticated / spoofed API access is denied.
let r = await hit(env, '/api/settings');
check('unauth /api/settings returns 401', r.status === 401, `status=${r.status}`);

r = await hit(env, '/api/settings', { headers: { 'Cf-Access-Authenticated-User-Email': 'attacker@example.com' } });
check('spoofed Access header on /api/settings returns 401', r.status === 401, `status=${r.status}`);

r = await hit(env, '/dashboard', { headers: { 'Cf-Access-Authenticated-User-Email': 'attacker@example.com' } });
check('spoofed Access header on /dashboard has no car data', !r.body.includes('window.__INITIAL__'), `status=${r.status}`);

r = await hit(env, '/api/mcp', {
  method: 'POST',
  headers: { 'Cf-Access-Authenticated-User-Email': 'attacker@example.com', 'Content-Type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 1 }),
});
check('spoofed Access header on /api/mcp returns 401', r.status === 401, `status=${r.status}`);

r = await hit(env, '/api/settings', { headers: { Authorization: 'Bearer undefined' } });
check('"Bearer undefined" returns 401', r.status === 401, `status=${r.status}`);

// 3. Fail closed on a missing or too-short secret.
const envShort = { DASHBOARD_SECRET: 'short', DB: makeDB() };
r = await hit(envShort, '/api/settings', { headers: { Authorization: 'Bearer short' } });
check('too-short secret fails closed (401)', r.status === 401, `status=${r.status}`);

const envNone = { DB: makeDB() };
r = await hit(envNone, '/api/settings', { headers: { Authorization: 'Bearer undefined' } });
check('unset secret fails closed (401)', r.status === 401, `status=${r.status}`);

// 4. Valid Bearer still works (fail closed must not break real auth).
r = await hit(env, '/api/settings', { headers: { Authorization: `Bearer ${SECRET}` } });
check('valid Bearer token returns non-401', r.status !== 401, `status=${r.status}`);

// --- Cloudflare Access explicitly enabled: header honored (edge verifies it) ---
const envAccess = { DASHBOARD_SECRET: SECRET, DB: makeDB(), TRUST_ACCESS_HEADER: '1' };
r = await hit(envAccess, '/api/settings', { headers: { 'Cf-Access-Authenticated-User-Email': 'me@example.com' } });
check('TRUST_ACCESS_HEADER=1 + Access-authenticated request honored', r.status !== 401, `status=${r.status}`);

// A forged header is not proof. Cloudflare sets ctx.access only when Access
// really authenticated the request; a path Access doesn't cover (say the
// Access app is on /dashboard only) has no ctx.access, so the header a
// client typed in must be ignored there, on the API, the page and MCP.
async function hitNoAccess(env, path, opts = {}) {
  const req = new Request('https://winslow.example.com' + path, { method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
  const res = await worker.fetch(req, env, ctxNoAccess);
  return { status: res.status, body: await res.text() };
}
const forged = { 'Cf-Access-Authenticated-User-Email': 'attacker@example.com' };
r = await hitNoAccess(envAccess, '/api/settings', { headers: forged });
check('forged Access header without real Access is rejected (API 401)', r.status === 401, `status=${r.status}`);
r = await hitNoAccess(envAccess, '/dashboard', { headers: forged });
check('forged Access header without real Access gets the login page', r.body.includes('<title>Winslow — Sign in</title>') && !r.body.includes('btnSetupCheck'), `status=${r.status}`);
r = await hitNoAccess(envAccess, '/api/mcp', { method: 'POST', headers: { ...forged, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
check('forged Access header without real Access is rejected (MCP 401)', r.status === 401, `status=${r.status}`);


// Access covers /dashboard only on many setups (the live one included):
// the page loads via Access, but /api/* has no ctx.access. So a page the
// Worker serves because Access verified it must also hand the browser a
// session cookie, or every API call on that page 401s ("can't reach the
// API"). A forged header (no real Access) must get no cookie.
{
  const req = new Request('https://winslow.example.com/dashboard');
  const res = await worker.fetch(req, envAccess, ctx);
  const setCookie = res.headers.get('Set-Cookie') || '';
  check('Access-verified /dashboard sets a session cookie', /winslow_session=[^;]+\./.test(setCookie), `Set-Cookie=${setCookie || '(none)'}`);
  check('that cookie is HttpOnly and Secure', /HttpOnly/.test(setCookie) && /Secure/.test(setCookie));
  const m = setCookie.match(/winslow_session=([^;]+)/);
  r = await hitNoAccess(envAccess, '/api/settings', { headers: { Cookie: `winslow_session=${m ? m[1] : 'x'}` } });
  check('that cookie lets /api/* through where Access does not reach', r.status !== 401, `status=${r.status}`);
  const res2 = await worker.fetch(new Request('https://winslow.example.com/dashboard', { headers: { Cookie: `winslow_session=${m ? m[1] : 'x'}` } }), envAccess, ctx);
  check('no new cookie when the browser already has a valid one', !res2.headers.get('Set-Cookie'));
  const res3 = await worker.fetch(new Request('https://winslow.example.com/dashboard', { headers: forged }), envAccess, ctxNoAccess);
  check('forged Access header gets no session cookie', !(res3.headers.get('Set-Cookie') || '').includes('winslow_session=') );
  const res4 = await worker.fetch(new Request('https://winslow.example.com/dashboard'), env, ctx);
  check('ctx.access without TRUST_ACCESS_HEADER=1 gets no session cookie', !(res4.headers.get('Set-Cookie') || '').includes('winslow_session='));
}

// --- v67: a missing or short password says so, and / goes to the dashboard ---
{
  const envTiny = { DASHBOARD_SECRET: 'tiny-pw-9', DB: makeDB() };
  let r2 = await hit(envTiny, '/dashboard');
  check('short DASHBOARD_SECRET: /dashboard explains the 16-character rule', r2.status === 200 && /16 characters/.test(r2.body), `status=${r2.status}`);
  check('short DASHBOARD_SECRET: page does not echo the secret', !r2.body.includes('tiny-pw-9'));
  check('short DASHBOARD_SECRET: page has no car data', !r2.body.includes('window.__INITIAL__'));
  r2 = await hit({ DB: makeDB() }, '/dashboard');
  check('unset DASHBOARD_SECRET: /dashboard says how to add it', r2.status === 200 && /DASHBOARD_SECRET/.test(r2.body) && /Variables and Secrets/.test(r2.body), `status=${r2.status}`);
  r2 = await hit(envTiny, '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'tiny-pw-9' }) });
  check('short DASHBOARD_SECRET: login is still refused', r2.status !== 200, `status=${r2.status}`);
  const res = await worker.fetch(new Request('https://winslow.example.com/'), env, ctx);
  check('/ redirects to /dashboard', res.status === 302 && res.headers.get('Location') === '/dashboard', `status=${res.status} loc=${res.headers.get('Location')}`);
}

// --- v69: cross-site writes are refused (CSRF), unless they carry the token ---
{
  const envA = { DASHBOARD_SECRET: SECRET, DB: makeDB(), TRUST_ACCESS_HEADER: '1' };
  const post = (headers) => worker.fetch(new Request('https://winslow.example.com/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' }), envA, ctx);
  let res = await post({ Origin: 'https://evil.example' });
  check('a cross-site POST signed in by Access is refused', res.status === 403, `status=${res.status}`);
  res = await post({ 'Sec-Fetch-Site': 'cross-site' });
  check('a POST the browser marks cross-site is refused', res.status === 403, `status=${res.status}`);
  res = await post({ Origin: 'https://winslow.example.com', 'Sec-Fetch-Site': 'same-origin' });
  check('a same-site POST still works', res.status !== 403, `status=${res.status}`);
  res = await post({ Origin: 'https://claude.ai', Authorization: `Bearer ${SECRET}` });
  check('a token-carrying client from another site still works', res.status !== 403, `status=${res.status}`);
  res = await worker.fetch(new Request('https://winslow.example.com/api/settings', { headers: { Origin: 'https://evil.example' } }), envA, ctx);
  check('reads are not affected', res.status !== 403, `status=${res.status}`);
}

console.log(FAIL === 0 ? '== ALL PASS ==' : '== FAILURES PRESENT ==');
process.exit(FAIL);
