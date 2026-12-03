#!/usr/bin/env node
// Feature tests — runs the real worker.js against a real (in-memory)
// SQLite database through a small D1 shim, with a fake Tesla Fleet API.
// No network, no real secrets, never talks to a car.
//
// The shim enforces Cloudflare's Workers Free limit: 50 subrequests
// (D1 queries + fetch calls) per invocation; a D1 batch() counts as one.
// Going over throws, exactly like production does.
//
//   node tests/test_features.mjs        (exit code = number of failures)
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';

let FAILS = 0;
function check(label, ok, detail = '') {
  if (ok) console.log(`PASS: ${label}`);
  else { console.log(`FAIL: ${label}${detail !== '' ? ' — ' + detail : ''}`); FAILS++; }
}

// --- Subrequest budget (per invocation) ------------------------------------
const LIMIT = 50;
let used = 0, peak = 0;
let budgetRuns = 1; // two overlapping runs share the one counter, so they get two budgets
function spend(what) {
  used++; if (budgetRuns === 1) peak = Math.max(peak, used);
  if (used > LIMIT * budgetRuns) throw new Error(`Too many subrequests (${used} > ${LIMIT * budgetRuns}) at ${what}`);
}
function resetBudget() { used = 0; }

// --- D1 shim over node:sqlite ----------------------------------------------
function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const norm = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v);
  function stmt(sql, args = []) {
    const exec = (mode) => {
      for (const a of args) if (a === undefined) throw new Error('D1_TYPE_ERROR: undefined bind in ' + sql.slice(0, 60));
      const p = db.prepare(sql);
      const vals = args.map(norm);
      if (mode === 'first') return p.get(...vals) ?? null;
      if (mode === 'all') return { results: p.all(...vals), success: true, meta: {} };
      const r = p.run(...vals);
      return { success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } };
    };
    return {
      sql, args,
      bind: (...a) => stmt(sql, a),
      async first(col) { spend('D1 ' + sql.slice(0, 40)); const r = exec('first'); return col && r ? r[col] : r; },
      async all() { spend('D1 ' + sql.slice(0, 40)); return exec('all'); },
      async run() { spend('D1 ' + sql.slice(0, 40)); return exec('run'); },
      _exec: exec,
    };
  }
  return {
    raw: db,
    prepare: (sql) => stmt(sql),
    async batch(list) {
      spend('D1 batch');
      db.exec('BEGIN');
      try { const out = list.map((s) => (/^\s*select/i.test(s.sql) ? s._exec('all') : s._exec('run'))); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    async exec(sql) { spend('D1 exec'); db.exec(sql); return { count: 1 }; },
  };
}

// --- Fake Tesla + other services -------------------------------------------
const car = {
  state: 'online', odometer: 1000, battery_level: 80, battery_range: 260,
  charging_state: 'Disconnected', charge_rate: 0, charge_energy_added: 0,
  shift_state: 'P', sentry_mode: false, tpms: 2.9, lat: 40.0, lng: -75.0,
};
let tokenResponse = { access_token: 'AT', refresh_token: 'RT', expires_in: 28800 };
let partnerStatus = 200;
let regionBase = null; // what GET /api/1/users/region reports (null = 404)
const calls = [];
const teslaDown = { service: false, nearby: false, notes: false };
const upstream = { version: 999, down: false };
const nhtsa = { down: false, results: [] };
const pushSvc = { status: 201, got: [] }; // a fake push service (FCM / Apple / Mozilla)
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  spend('fetch ' + url.slice(0, 60));
  calls.push(url);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.includes('/oauth2/v3/token')) return json(tokenResponse);
  if (url.endsWith('/api/1/partner_accounts')) return json({ error: 'nope' }, partnerStatus);
  if (url.endsWith('/api/1/users/region')) return regionBase ? json({ response: { region: 'x', fleet_api_base_url: regionBase } }) : json({ error: 'not found' }, 404);
  if (url.endsWith('/api/1/vehicles')) return json({ response: [{ id: 1, vin: 'TESTVIN0000000001', display_name: 'Testy', state: car.state }] });
  if (url.includes('/vehicle_data')) {
    return json({ response: {
      vehicle_state: { odometer: car.odometer, vin: 'TESTVIN0000000001', sentry_mode: car.sentry_mode, locked: true,
        tpms_pressure_fl: car.tpms, tpms_pressure_fr: car.tpms, tpms_pressure_rl: car.tpms, tpms_pressure_rr: car.tpms },
      charge_state: { battery_level: car.battery_level, battery_range: car.battery_range, charging_state: car.charging_state,
        charge_rate: car.charge_rate, charge_energy_added: car.charge_energy_added },
      // Like real firmware 2023.38+: no location unless location_data is asked for.
      drive_state: /location_data/.test(decodeURIComponent(url)) ? { latitude: car.lat, longitude: car.lng, shift_state: car.shift_state } : { shift_state: car.shift_state },
      climate_state: { inside_temp: 20, outside_temp: 10 }, vehicle_config: { exterior_color: 'Grey' },
    } });
  }
  if (url.includes('/service_history')) return teslaDown.service ? json({ error: 'nope' }, 404) : json({ response: [] });
  if (url.includes('/nearby_charging_sites')) return teslaDown.nearby ? json({ error: 'vehicle unavailable' }, 408) : json({ response: { superchargers: [{ name: 'SC One', distance_miles: 2 }], destination_charging: [] } });
  if (url.includes('/release_notes')) return teslaDown.notes ? json({ error: 'vehicle unavailable' }, 408) : json({ response: { release_notes: [{ title: 'New' }], version: '2026.1' } });
  if (url.includes('raw.githubusercontent.com')) {
    if (upstream.down) return new Response('nope', { status: 500 });
    if (upstream.label) return new Response('# Changelog\n\n<!-- Update check: newest build.\n## v' + upstream.version + '\n-->\n\n## ' + upstream.label + '\n- stuff\n\n## Before 1.0\n### Build 1\n', { status: 200 });
    return new Response('# Changelog\n\n## v' + upstream.version + '\n- stuff\n\n## v1\n', { status: 200 });
  }
  if (url.startsWith('https://fcm.googleapis.com/') || url.startsWith('https://web.push.apple.com/')) {
    pushSvc.got.push({ url, headers: Object.fromEntries(new Headers(init.headers || {})), body: init.body ? new Uint8Array(await new Response(init.body).arrayBuffer()) : null });
    return new Response('', { status: pushSvc.status });
  }
  if (url.includes('api.nhtsa.gov')) {
    if (nhtsa.down) return new Response('nope', { status: 503 });
    const q = new URL(url).searchParams;
    return json({ Count: nhtsa.results.length, Message: 'Results returned successfully', results: nhtsa.results.map((r) => ({ ...r, Make: q.get('make'), Model: q.get('model'), ModelYear: q.get('modelYear') })) });
  }
  if (url.includes('api.resend.com')) return json({ id: 'x' });
  if (url.includes('nominatim')) return json({ address: { town: 'Town', state: 'PA' } });
  if (url.includes('open-meteo')) return json({ current: { temperature_2m: 50, weather_code: 1, wind_speed_10m: 3 } });
  return json({ error: 'unexpected ' + url }, 404);
};

// --- Helpers ---------------------------------------------------------------
const SECRET = 'a-very-long-random-secret-1234567890';
function freshEnv() {
  const DB = makeD1();
  DB.raw.prepare('INSERT INTO tokens (id, access_token, refresh_token, expires_at) VALUES (1, ?, ?, ?)')
    .run('AT', 'RT', Math.floor(Date.now() / 1000) + 3600);
  return { DASHBOARD_SECRET: SECRET, DB };
}
const AUTH = { Authorization: 'Bearer ' + SECRET };
async function hit(env, path, { method = 'GET', body, headers = {}, access = null } = {}) {
  resetBudget();
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p), passThroughOnException() {} };
  if (access) ctx.access = access;
  const init = { method, headers: { ...AUTH, ...headers } };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
  let res, text, err = null;
  try {
    res = await worker.fetch(new Request('https://winslow.example.com' + path, init), env, ctx);
    text = await res.text();
    await Promise.all(waits);
  } catch (e) { err = e; }
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res ? res.status : 0, text, json, err, used, headers: res ? res.headers : null };
}
async function cron(env) {
  resetBudget();
  const waits = [];
  let err = null;
  try {
    await worker.scheduled({ cron: '*/15 * * * *' }, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  } catch (e) { err = e; }
  return { err, used };
}
const setting = (env, k) => { const r = env.DB.raw.prepare('SELECT value FROM settings WHERE key = ?').get(k); return r ? r.value : undefined; };
const put = (env, k, v) => env.DB.raw.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));
// Manual poll, clearing the 60-second throttle first (tests poll back to back).
// Waits a few ms first so two polls never share a snapshot timestamp (real
// polls are at least a minute apart; equal timestamps sort in any order).
const pollNow = async (env) => { await new Promise((r) => setTimeout(r, 3)); put(env, 'last_poll_ts', 0); put(env, 'manual_poll_ts', 0); return hit(env, '/api/poll', { method: 'POST' }); };
function seedSnapshots(env, n, startOdo = 100) {
  const t0 = Date.now() - n * 3600000;
  const ins = env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, state) VALUES (?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < n; i++) ins.run(new Date(t0 + i * 3600000).toISOString(), startOdo + i * 5, 80, 260, 'Disconnected', 'online');
}

// === 1. Poll: a basic online poll stores a snapshot and completes ===========
{
  const env = freshEnv();
  const r = await pollNow(env);
  check('poll on a fresh database succeeds', r.status === 200 && !r.err, r.err ? r.err.message : `status=${r.status} ${r.text}`);
  check('poll stores a snapshot', env.DB.raw.prepare('SELECT COUNT(*) c FROM snapshots').get().c === 1);
  check('poll marks last_poll_ts', !!setting(env, 'last_poll_ts'));
}

// === 2. Poll stays under the Free-plan limit as history grows ===============
// 60 stored snapshots, each 5 mi apart = 59 trips to derive. Every poll
// used to run one INSERT per historical trip, blowing the 50 limit after
// a couple of weeks of driving — then last_poll_ts never got written and
// the cron re-polled Tesla every 15 minutes.
{
  const env = freshEnv();
  seedSnapshots(env, 60);
  car.odometer = 100 + 60 * 5;
  const r = await pollNow(env);
  check('poll with 60 snapshots of history stays within 50 subrequests', r.status === 200 && !r.err, r.err ? r.err.message : `status=${r.status} used=${r.used} ${r.text}`);
  check('poll with history derives every trip', env.DB.raw.prepare('SELECT COUNT(*) c FROM trips').get().c === 60,
    'trips=' + env.DB.raw.prepare('SELECT COUNT(*) c FROM trips').get().c);
  check('poll with history still marks last_poll_ts', !!setting(env, 'last_poll_ts'));
  // A second poll a while later must not redo all the work.
  car.odometer += 5;
  const r2 = await pollNow(env);
  check('second poll with history stays within 50 subrequests', r2.status === 200 && !r2.err, r2.err ? r2.err.message : `status=${r2.status} ${r2.text}`);
}

// === 3. Cron path completes with history (the real production path) =========
{
  const env = freshEnv();
  seedSnapshots(env, 80);
  car.odometer = 100 + 80 * 5;
  put(env, 'last_poll_ts', 0);
  const r = await cron(env);
  check('cron poll with 80 snapshots of history completes', !r.err && !!setting(env, 'last_poll_ts') && setting(env, 'last_poll_ts') !== '0',
    r.err ? r.err.message : 'last_poll_ts=' + setting(env, 'last_poll_ts'));
}

// === 4. Settings round-trip within the limit ================================
{
  const env = freshEnv();
  const g = await hit(env, '/api/settings');
  check('GET /api/settings works', g.status === 200 && g.json, g.err ? g.err.message : g.text);
  const all = { ...(g.json || {}) };
  Object.assign(all, {
    poll_interval_minutes: 120, home_rate: '0.2', supercharger_rate: '0.5', odo_at_lease_start: '20', ownership_type: 'lease',
    loan_balance: '1', loan_payment: '2', loan_term_months: '3', owner_name: 'Pat', lease_start: '2025-01-01', lease_end: '2028-01-01',
    lease_term_months: '36', allowance_miles_per_year: '12000', overage_fee_per_mile: '0.3', monthly_payment: '400', down_payment: '1000',
    residual_value: '30000', disposition_fee: '350', odo_jan1: '50', insurance_monthly: '150', sections_hidden: 'weather',
    car_photo: '', profile_photo: '', background_image: '', alerts_enabled: '1', notify_email: 'a@example.com', notify_from: 'b@example.com',
    session_days: '7', setup_done: '1', background_preset: 'midnight', alert_tire_psi: '39', alert_battery_pct: '25',
    alert_plug_reminder: '0', alert_sentry: '0', alert_charge_done: '0', home_lat: '40.1', home_lng: '-75.1',
    units_distance: 'km', units_temp: 'C', currency: 'EUR', accent_color: '#112233', card_order: 'trips,overview',
    privacy_hide: 'vin', guest_enabled: '1',
  });
  const p = await hit(env, '/api/settings', { method: 'POST', body: all });
  check('POST /api/settings with every field stays within 50 subrequests', p.status === 200 && !p.err, p.err ? p.err.message : `status=${p.status} used=${p.used} ${p.text}`);
  const g2 = await hit(env, '/api/settings');
  const bad = Object.keys(all).filter((k) => g2.json && String(g2.json[k]) !== String(all[k]));
  check('every settings field saves and loads back', g2.json && bad.length === 0, 'mismatched: ' + bad.join(', '));
}

// === 5. Settings validation =================================================
{
  const env = freshEnv();
  await hit(env, '/api/settings', { method: 'POST', body: { home_rate: 'abc', supercharger_rate: '-1' } });
  check('non-numeric home_rate is rejected', setting(env, 'home_rate') === undefined, 'stored=' + setting(env, 'home_rate'));
  check('negative supercharger_rate is rejected', setting(env, 'supercharger_rate') === undefined, 'stored=' + setting(env, 'supercharger_rate'));
  await hit(env, '/api/settings', { method: 'POST', body: { home_rate: '0' } });
  check('home_rate 0 (free charging) is accepted', setting(env, 'home_rate') === '0', 'stored=' + setting(env, 'home_rate'));
}

// === 6. Charging cost honors a $0 home rate =================================
{
  const env = freshEnv();
  put(env, 'home_rate', '0');
  car.odometer = 2000; car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 5;
  await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0; car.charge_energy_added = 10;
  await pollNow(env);
  const c = env.DB.raw.prepare('SELECT cost FROM charges').get();
  check('home_rate 0 gives a $0 charge, not $0.17/kWh', c && c.cost === 0, 'cost=' + (c && c.cost));
  car.charging_state = 'Disconnected'; car.charge_energy_added = 0;
}

// === 7. A charge seen mid-session is updated when it finishes ===============
{
  const env = freshEnv();
  put(env, 'home_rate', '0.2');
  car.odometer = 3000; car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 4;
  await pollNow(env);
  await pollNow(env);
  car.charge_energy_added = 20;
  await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0;
  await pollNow(env);
  const rows = env.DB.raw.prepare('SELECT energy_kwh, end_ts, cost FROM charges').all();
  check('one charging session is one row', rows.length === 1, 'rows=' + rows.length);
  check('charge energy is the session total (20 kWh), not the first reading', rows[0] && rows[0].energy_kwh === 20, 'energy=' + (rows[0] && rows[0].energy_kwh));
  check('finished charge has an end time', rows[0] && rows[0].end_ts != null, 'end_ts=' + (rows[0] && rows[0].end_ts));
  car.charging_state = 'Disconnected'; car.charge_energy_added = 0;
}

// === 7b. Incremental derive never duplicates a finished charge =============
// The re-read window can start on a snapshot in the middle of an already
// stored charge; that run must be skipped, not stored again.
{
  const env = freshEnv();
  const t = (h) => new Date(Date.now() - (10 - h) * 3600000).toISOString();
  const ins = env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, charge_rate, charge_energy_added, state) VALUES (?,?,?,?,?,?,?,?)');
  ins.run(t(1), 500, 40, 130, 'Charging', 30, 5, 'online');
  ins.run(t(2), 500, 60, 200, 'Charging', 30, 15, 'online');
  ins.run(t(3), 500, 70, 230, 'Charging', 30, 20, 'online');
  ins.run(t(4), 500, 72, 235, 'Complete', 0, 20, 'online');
  ins.run(t(5), 530, 62, 200, 'Disconnected', 0, 0, 'online');
  car.odometer = 560; car.charging_state = 'Disconnected'; car.charge_energy_added = 0;
  await pollNow(env); // first derive: full scan
  await pollNow(env); // incremental: window starts mid-way through stored history
  car.odometer = 590;
  await pollNow(env);
  const n = env.DB.raw.prepare('SELECT COUNT(*) c FROM charges').get().c;
  const tripN = env.DB.raw.prepare('SELECT COUNT(*) c FROM trips').get().c;
  check('incremental derive keeps one row for one finished charge', n === 1, 'charges=' + n);
  check('incremental derive records each drive once', tripN === 3, 'trips=' + tripN);
}

// === 8. Lease pace uses the odometer-at-lease-start setting =================
{
  const env = freshEnv();
  seedSnapshots(env, 1, 5000);
  put(env, 'lease_start', '2025-01-01'); put(env, 'lease_end', '2028-01-01');
  put(env, 'odo_at_lease_start', '1000');
  const r = await hit(env, '/api/status');
  check('lease pace subtracts odo_at_lease_start (5000 - 1000 = 4000)', r.json && r.json.pace && r.json.pace.leaseMiles === 4000,
    'leaseMiles=' + (r.json && r.json.pace && r.json.pace.leaseMiles));
}

// === 9. Dashboard alerts follow the user's thresholds =======================
{
  const env = freshEnv();
  put(env, 'alert_battery_pct', '50');
  put(env, 'alert_tire_psi', '30');
  env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, state, tpms_fl, tpms_fr, tpms_rl, tpms_rr) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(new Date().toISOString(), 100, 40, 130, 'Disconnected', 'online', 38, 38, 38, 38);
  const r = await hit(env, '/api/status');
  const kinds = (r.json && r.json.alerts || []).map((a) => a.kind);
  check('battery 40% alerts when the threshold is 50%', kinds.includes('battery_low'), 'alerts=' + kinds.join(','));
  check('tire 38 PSI does not alert when the threshold is 30 PSI', !kinds.includes('tire_pressure'), 'alerts=' + kinds.join(','));
}

// === Tire alerts: default line is 38 PSI (10% under Tesla's 42 cold), not 40,
// so normal cold-weather readings (39.9) don't warn; an old reading says when.
{
  const ins = (env, ts, psi) => env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, state, tpms_fl, tpms_fr, tpms_rl, tpms_rr) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(ts, 100, 80, 250, 'Disconnected', 'online', psi, 40.2, 40.2, 40.2);
  const tireMsgs = (r) => (r.json && r.json.alerts || []).filter((a) => a.kind === 'tire_pressure').map((a) => a.message);
  let env = freshEnv(); ins(env, new Date().toISOString(), 39.9);
  check('39.9 PSI does not warn with the default line', tireMsgs(await hit(env, '/api/status')).length === 0);
  env = freshEnv(); ins(env, new Date().toISOString(), 37.5);
  let m = tireMsgs(await hit(env, '/api/status'));
  check('37.5 PSI warns with the default line', m.length === 1 && !/last reading/.test(m[0]), m.join(' | '));
  env = freshEnv(); ins(env, new Date(Date.now() - 3 * 86400000).toISOString(), 37.5);
  m = tireMsgs(await hit(env, '/api/status'));
  check('a 3-day-old low reading says when it was taken', m.length === 1 && /last reading/.test(m[0]), m.join(' | '));
  // The poll's alert log (email / phone) uses the same default line.
  env = freshEnv(); const tp = car.tpms;
  car.state = 'online'; car.tpms = 2.751; put(env, 'last_poll_ts', 0); await pollNow(env);
  let rows = env.DB.raw.prepare("SELECT message FROM alerts WHERE type = 'tire_low'").all();
  check('a 39.9 PSI poll records no low-tire alert', rows.length === 0, JSON.stringify(rows));
  car.tpms = 2.55; put(env, 'last_poll_ts', 0); env.DB.raw.prepare("DELETE FROM alerts").run(); await pollNow(env);
  rows = env.DB.raw.prepare("SELECT message FROM alerts WHERE type = 'tire_low'").all();
  check('a 37 PSI poll records a low-tire alert below 38', rows.length === 1 && /below 38/.test(rows[0].message), JSON.stringify(rows));
  car.tpms = tp;
  const dash = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  check('the dashboard defaults the tire line to 38 too', /id="alertTirePsi" value="38"/.test(dash) && !/alert_tire_psi\)\s*\|\|\s*40/.test(dash) && !/: 40;/.test(dash.match(/var tire = [^\n]*/)?.[0] || ''));
}

// === Checks: a quick "is it awake?" look every 15 min by default (the
// vehicle list never wakes the car); the full data read at most every 30
// min; a saved slower choice is kept; the page can say "car asleep".
{
  const tesla = () => calls.filter((u) => /\/api\/1\/vehicles/.test(u));
  const ago = (m) => Date.now() - m * 60000;
  const st0 = car.state;
  let env = freshEnv();
  put(env, 'last_online_ts', ago(3 * 1440)); put(env, 'last_poll_ts', ago(20));
  car.state = 'asleep'; calls.length = 0; await cron(env);
  check('default: not looked at again 20 min after the last check', tesla().length === 0, tesla().join(' '));
  put(env, 'last_poll_ts', ago(35)); calls.length = 0; await cron(env);
  check('default: an asleep car is looked at 35 min after the last check', tesla().length === 1 && !tesla().some((u) => /vehicle_data/.test(u)), tesla().join(' '));
  check('the check records that the car was asleep', setting(env, 'last_check_state') === 'asleep', setting(env, 'last_check_state'));
  let r = await hit(env, '/api/status');
  check('status says when it last checked and that the car was asleep', r.json && r.json.last_check && r.json.last_check.state === 'asleep' && r.json.last_check.ts > ago(2), JSON.stringify(r.json && r.json.last_check));
  car.state = 'online'; put(env, 'last_poll_ts', ago(35)); calls.length = 0; await cron(env);
  check('default: a car that woke up is read on the next 30-min check', tesla().some((u) => /vehicle_data/.test(u)), tesla().join(' '));
  // Awake: read at most every 30 min, so Winslow doesn't keep the car up.
  env = freshEnv(); car.state = 'online';
  put(env, 'last_online_ts', ago(10)); put(env, 'last_poll_ts', ago(31)); calls.length = 0; await cron(env);
  check('an awake car read 10 min ago is not read again yet', !tesla().some((u) => /vehicle_data/.test(u)), tesla().join(' '));
  put(env, 'last_online_ts', ago(31)); put(env, 'last_poll_ts', ago(31)); calls.length = 0; await cron(env);
  check('an awake car read 31 min ago is read again', tesla().some((u) => /vehicle_data/.test(u)), tesla().join(' '));
  // A saved slower choice is kept.
  env = freshEnv(); car.state = 'asleep';
  put(env, 'poll_interval_minutes', 360); put(env, 'last_online_ts', ago(3 * 1440)); put(env, 'last_poll_ts', ago(20));
  calls.length = 0; await cron(env);
  check('a saved "4 times a day" still waits 6 hours', tesla().length === 0, tesla().join(' '));
  r = await hit(env, '/api/settings', { method: 'POST', body: { poll_interval_minutes: 15 } });
  check('Settings accepts every 15 min', setting(env, 'poll_interval_minutes') === '15', setting(env, 'poll_interval_minutes'));
  r = await hit(freshEnv(), '/api/settings');
  check('the default check interval is 30 min', r.json && r.json.poll_interval_minutes === 30, JSON.stringify(r.json && r.json.poll_interval_minutes));
  const dash = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  check('the dashboard offers 15 min and can say the car is asleep', /<option value="15"/.test(dash) && /car asleep/.test(dash));
  check('each check choice shows its estimated monthly cost', /<option value="15">15 min · about \$6 a month</.test(dash) && /<option value="30">30 min · about \$3 a month</.test(dash) && /<option value="60">1 hr · about \$1\.50 a month</.test(dash));
  // The Worker's own schedule (wrangler.toml cron) caps how often the setting can
  // work. The cron tick records it so Settings can say so.
  const tickWith = async (e, expr) => { const w = []; await worker.scheduled({ cron: expr }, e, { waitUntil: (p) => w.push(p) }); await Promise.all(w); };
  env = freshEnv();
  for (const [expr, mins] of [['0 2,8,14,20 * * *', 360], ['*/15 * * * *', 15], ['*/30 * * * *', 30], ['0 * * * *', 60], ['0 */2 * * *', 120]]) {
    await tickWith(env, expr);
    r = await hit(env, '/api/settings');
    check(`the schedule "${expr}" reads as every ${mins} min`, r.json && r.json.schedule_every_min === mins, JSON.stringify(r.json && r.json.schedule_every_min));
  }
  check('Settings explains the check choice and warns when the schedule is slower', /id="pollHint"/.test(dash) && /never wakes/.test(dash) && /schedule_every_min/.test(dash));
  // The top bar: never "LIVE" for old data; say the car is asleep and how old the reading is.
  const fm = dash.match(/<script id="freshLogic">([\s\S]*?)<\/script>/);
  check('the dashboard has the top-bar freshness logic', !!fm);
  if (fm) {
    const win = {}; new Function('window', fm[1])(win);
    const f = win.winslowFreshness, now = Date.parse('2026-12-03T15:00:00Z');
    const old = '2026-11-30T20:00:00Z', fresh = '2026-12-03T14:40:00Z';
    let t = f(old, { ts: now - 60000, state: 'asleep' }, now);
    check('asleep with an old reading: says asleep and the reading date', /^ASLEEP · /.test(t.short) && /NOV 30/.test(t.short) && /last reading/i.test(t.full) && /Checked/.test(t.full), JSON.stringify(t));
    t = f(old, { ts: now - 60000, state: 'offline' }, now);
    check('offline says offline', /^OFFLINE · /.test(t.short), t.short);
    t = f(old, null, now);
    check('an old reading is never called LIVE', !/LIVE/.test(t.short) && /NOV 30/.test(t.short), t.short);
    t = f(fresh, { ts: now - 60000, state: 'online' }, now);
    check('a reading from today is LIVE with its time', /^LIVE · /.test(t.short) && !/DEC/.test(t.short), t.short);
    // The phone top bar has room for about 16 characters (measured at 375 and 402 pt wide).
    const longest = [f(old, { ts: now - 60000, state: 'asleep' }, now), f(old, { ts: now - 60000, state: 'offline' }, now), f(old, null, now),
      f('2026-12-03T23:59:00Z', null, Date.parse('2026-12-03T23:59:30Z')), f('2026-09-30T20:00:00Z', { ts: now, state: 'asleep' }, now), f('bad', null, now)]
      .map(x => x.short).sort((a, b) => b.length - a.length)[0];
    check('top-bar status fits on a phone (16 characters or fewer)', longest.length <= 16, longest);
  }
  // Every fixed top-bar message fits a phone too.
  const tooLong = [...dash.matchAll(/statusLine\((?:[^"(),]*\?\s*)?"([^"]*)"/g)].map(m => m[1]).filter(x => x.length > 16);
  check('every fixed top-bar message is 16 characters or fewer', tooLong.length === 0, JSON.stringify(tooLong));
  // Phones: the privacy button drops its second word so the status text has room.
  const bx = [...dash.matchAll(/@media\(max-width:(\d+)px\)\{[^@]*?\.privacy-btn \.btn-extra\{display:none\}/g)].map(m => +m[1]);
  check('phone top bar: "Hide private" shortens to "Hide" on every phone width', bx.some(w => w >= 440), JSON.stringify(bx));
  car.state = st0;
}

// === 10. Stats: MCP and dashboard agree; no negative degradation ============
{
  const env = freshEnv();
  const ins = env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, state) VALUES (?,?,?,?,?,?)');
  ins.run(new Date(Date.now() - 7200000).toISOString(), 100, 90, 340, 'Disconnected', 'online');
  ins.run(new Date(Date.now() - 3600000).toISOString(), 130, 80, 300, 'Disconnected', 'online');
  const mcp = await hit(env, '/api/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_stats', arguments: {} } } });
  let st = null; try { st = JSON.parse(mcp.json.result.content[0].text); } catch {}
  check('MCP get_stats returns efficiency for a drive', st && st.efficiency_wh_per_mi != null && st.efficiency_wh_per_mi > 0, 'stats=' + JSON.stringify(st));
  check('MCP get_stats degradation is never negative', st && (st.degradation_pct == null || st.degradation_pct >= 0), 'degradation=' + (st && st.degradation_pct));
}

// === 10b. Efficiency stays blank when charging happened but no energy is known
{
  const env = freshEnv();
  const ins = env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, state) VALUES (?,?,?,?,?,?)');
  ins.run(new Date(Date.now() - 7200000).toISOString(), 100, 80, 260, 'Charging', 'online');
  ins.run(new Date(Date.now() - 3600000).toISOString(), 130, 50, 160, 'Disconnected', 'online');
  const r = await hit(env, '/api/stats');
  check('efficiency is null when charging energy is unknown', r.json && r.json.efficiency_wh_per_mi === null, 'eff=' + (r.json && r.json.efficiency_wh_per_mi));
}

// === 11. OAuth callback stores tokens even without expires_in ===============
{
  const env = freshEnv();
  env.DB.raw.prepare('DELETE FROM tokens').run();
  env.TESLA_CLIENT_ID = 'cid'; env.TESLA_CLIENT_SECRET = 'csecret';
  put(env, 'oauth_state', 'abc123:' + Date.now());
  tokenResponse = { access_token: 'AT2', refresh_token: 'RT2' };
  const r = await hit(env, '/auth/callback?code=xyz&state=abc123', { headers: {} });
  const t = env.DB.raw.prepare('SELECT access_token, expires_at FROM tokens WHERE id = 1').get();
  check('OAuth callback without expires_in still stores the token', t && t.access_token === 'AT2' && t.expires_at > 0,
    'token=' + JSON.stringify(t) + ' auth_error=' + setting(env, 'auth_error'));
  tokenResponse = { access_token: 'AT', refresh_token: 'RT', expires_in: 28800 };
}

// === 12. History endpoint tolerates a bad days value ========================
{
  const env = freshEnv();
  seedSnapshots(env, 3);
  const r = await hit(env, '/api/history?days=abc');
  check('/api/history?days=abc falls back to 30 days', Array.isArray(r.json) && r.json.length === 3, 'rows=' + (Array.isArray(r.json) ? r.json.length : r.text));
}

// === 13. Errors are honest HTTP statuses (rule 8) ===========================
{
  const env = freshEnv();
  env.TESLA_CLIENT_ID = 'cid'; env.TESLA_CLIENT_SECRET = 'csecret';
  partnerStatus = 400;
  const r = await hit(env, '/api/register-partner', { method: 'POST' });
  check('failed partner registration is not HTTP 200', r.status >= 400, `status=${r.status}`);
  partnerStatus = 200;
}

// === 14. Manual poll is throttled =============================================
{
  const env = freshEnv();
  await pollNow(env);
  const before = calls.length;
  const r = await hit(env, '/api/poll', { method: 'POST' });
  check('a second manual poll within a minute does not call Tesla again', calls.length === before && r.status === 429,
    `status=${r.status} newTeslaCalls=${calls.length - before}`);
}

// === 14b. GET /api/poll is refused (cross-site links must not trigger polls)
{
  const env = freshEnv();
  const r = await hit(env, '/api/poll');
  check('GET /api/poll is 405, not a poll', r.status === 405, `status=${r.status}`);
}

// === 14c. Cost delete works with the path form the dashboard uses ==========
{
  const env = freshEnv();
  const c = await hit(env, '/api/costs', { method: 'POST', body: { amount: 12.5, category: 'wash', date: '2026-11-01' } });
  const id = c.json && c.json.id;
  const d = await hit(env, '/api/costs/' + id, { method: 'DELETE' });
  const left = env.DB.raw.prepare('SELECT COUNT(*) c FROM costs').get().c;
  check('DELETE /api/costs/<id> removes the cost', d.status === 200 && left === 0, `status=${d.status} left=${left}`);
}

// === 14d. Settings: clearing hidden sections and saving dashboard card ids ==
{
  const env = freshEnv();
  await hit(env, '/api/settings', { method: 'POST', body: { sections_hidden: 'trips,costs' } });
  await hit(env, '/api/settings', { method: 'POST', body: { sections_hidden: '' } });
  check('sections_hidden can be cleared to show every card', setting(env, 'sections_hidden') === '', 'stored=' + JSON.stringify(setting(env, 'sections_hidden')));
  await hit(env, '/api/settings', { method: 'POST', body: { card_order: 'vehicle-live,trips-live,charging-live,tiresBlock,weatherLine,efficiency' } });
  check('card_order keeps the dashboard card ids', setting(env, 'card_order') === 'vehicle-live,trips-live,charging-live,tiresBlock,weatherLine,efficiency', 'stored=' + setting(env, 'card_order'));
}

// === 14e. /api/status carries the settings the dashboard reads ==============
{
  const env = freshEnv();
  for (const [k, v] of [['supercharger_rate', '0.5'], ['setup_done', '1'], ['background_preset', 'midnight'], ['alert_tire_psi', '38'], ['loan_payment', '300']]) put(env, k, v);
  const r = await hit(env, '/api/status');
  const s = (r.json && r.json.settings) || {};
  const missing = ['supercharger_rate', 'setup_done', 'background_preset', 'alert_tire_psi', 'loan_payment'].filter((k) => s[k] == null);
  check('/api/status settings include supercharger_rate, setup_done, background_preset, alert thresholds, loan fields', missing.length === 0, 'missing: ' + missing.join(','));
  check('/api/status tells whether a home rate was really set', s.home_rate_set === '0', 'home_rate_set=' + s.home_rate_set);
}

// === 14f. Lease pace with no end date uses the term, never NaN ==============
{
  const env = freshEnv();
  seedSnapshots(env, 1, 5000);
  put(env, 'lease_start', '2025-01-01'); put(env, 'lease_term_months', '36');
  const r = await hit(env, '/api/status');
  const pace = r.json && r.json.pace;
  check('lease pace without lease_end has no NaN', pace && Object.values(pace).every((v) => Number.isFinite(v)), 'pace=' + JSON.stringify(pace));
}

// === 14g. Background photos are served on demand, not in the page =======
{
  const env = freshEnv();
  const r = await hit(env, '/api/bg/pines', { headers: {} });
  check('GET /api/bg/pines serves a WebP', r.status === 200 && r.text.startsWith('RIFF'), `status=${r.status}`);
  const bad = await hit(env, '/api/bg/__proto__', { headers: {} });
  check('unknown background name is 404', bad.status === 404, `status=${bad.status}`);
  const page = await hit(env, '/dashboard');
  check('dashboard page is under 600 KB (photos not inlined)', page.text.length < 600000, `bytes=${page.text.length}`);
}

// === 16. v49: region, per-car stats, time zone, login limit, sign-out, guest
{
  // Region: TESLA_REGION=eu sends Fleet API calls to the EU host.
  const env = freshEnv(); env.TESLA_REGION = 'eu';
  const before = calls.length;
  await pollNow(env);
  const fleetCalls = calls.slice(before).filter((u) => u.includes('fleet-api'));
  check('TESLA_REGION=eu calls the EU Fleet API host', fleetCalls.length > 0 && fleetCalls.every((u) => u.startsWith('https://fleet-api.prd.eu.vn.cloud.tesla.com')), fleetCalls.join(' '));
}
{
  const env = freshEnv();
  const ins = env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, state) VALUES (?,?,?,?,?,?)');
  ins.run(new Date().toISOString(), 100, 50, 150, 'Disconnected', 'online');
  put(env, 'epa_range_mi', '300');
  const r = await hit(env, '/api/stats');
  check('degradation uses the EPA range setting (300 mi new, 300 now = 0%)', r.json && r.json.degradation_pct === 0, 'deg=' + (r.json && r.json.degradation_pct));
  await hit(env, '/api/settings', { method: 'POST', body: { battery_kwh: '5', epa_range_mi: 'abc', timezone: 'Mars/Olympus' } });
  check('out-of-range battery_kwh, bad epa range and bad time zone are rejected',
    setting(env, 'battery_kwh') === undefined && setting(env, 'epa_range_mi') === '300' && setting(env, 'timezone') === undefined,
    `kwh=${setting(env, 'battery_kwh')} epa=${setting(env, 'epa_range_mi')} tz=${setting(env, 'timezone')}`);
  await hit(env, '/api/settings', { method: 'POST', body: { battery_kwh: '82', timezone: 'Europe/Berlin' } });
  check('valid battery_kwh and time zone are saved', setting(env, 'battery_kwh') === '82' && setting(env, 'timezone') === 'Europe/Berlin');
}
{
  // Plug-in reminder follows the user's time zone: find one zone where it
  // is evening right now and one where it is not.
  const zones = ['Pacific/Honolulu', 'America/Los_Angeles', 'America/New_York', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'America/Sao_Paulo', 'Asia/Dubai', 'Asia/Bangkok'];
  const hour = (z) => parseInt(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: z }).format(new Date()), 10);
  const evening = zones.find((z) => hour(z) >= 19 && hour(z) <= 22);
  const morning = zones.find((z) => hour(z) >= 6 && hour(z) <= 17);
  for (const [z, want] of [[evening, true], [morning, false]]) {
    if (!z) continue;
    const env = freshEnv();
    put(env, 'home_lat', '40'); put(env, 'home_lng', '-75'); put(env, 'timezone', z);
    car.lat = 40; car.lng = -75; car.charging_state = 'Disconnected'; car.shift_state = 'P';
    await pollNow(env);
    const n = env.DB.raw.prepare("SELECT COUNT(*) c FROM alerts WHERE type = 'plug_reminder'").get().c;
    check(`plug-in reminder ${want ? 'fires' : 'stays quiet'} at ${hour(z)}:00 in ${z}`, (n > 0) === want, 'alerts=' + n);
  }
  car.lat = 40.0; car.lng = -75.0;
}
{
  // Login limit: 10 wrong passwords per IP per 15 min, then 429.
  const env = freshEnv();
  const login = (pw, ip = '203.0.113.9') => hit(env, '/api/login', { method: 'POST', body: { password: pw }, headers: { Authorization: '', 'CF-Connecting-IP': ip } });
  for (let i = 0; i < 10; i++) await login('nope');
  const r11 = await login(SECRET);
  check('after 10 wrong passwords even the right one is refused (429)', r11.status === 429, `status=${r11.status}`);
  const other = await login(SECRET, '198.51.100.7');
  check('another IP can still sign in', other.status === 200, `status=${other.status}`);
  env.DB.raw.prepare('UPDATE login_attempts SET window_start = ?').run(Date.now() - 16 * 60000);
  // Parallel guesses must not slip under the limit.
  const env2 = freshEnv();
  const burst = await Promise.all(Array.from({ length: 15 }, () => hit(env2, '/api/login', { method: 'POST', body: { password: 'nope' }, headers: { Authorization: '', 'CF-Connecting-IP': '192.0.2.50' } })));
  const let_through = burst.filter((x) => x.status === 401).length;
  check('15 parallel wrong passwords: at most 10 get a password check', let_through <= 10, `checked=${let_through}`);
  // IPv6: addresses in one /64 share a limit.
  const env3 = freshEnv();
  for (let i = 0; i < 10; i++) await hit(env3, '/api/login', { method: 'POST', body: { password: 'nope' }, headers: { Authorization: '', 'CF-Connecting-IP': '2001:db8:1:2::' + (i + 1).toString(16) } });
  const v6 = await hit(env3, '/api/login', { method: 'POST', body: { password: 'nope' }, headers: { Authorization: '', 'CF-Connecting-IP': '2001:db8:1:2:ffff::9' } });
  check('a new IPv6 address in the same /64 is still limited', v6.status === 429, `status=${v6.status}`);
  const later = await login(SECRET);
  check('after the window the right password works again', later.status === 200, `status=${later.status}`);
}
{
  // Sign out everywhere invalidates existing session cookies.
  const env = freshEnv();
  resetBudget();
  const res = await worker.fetch(new Request('https://winslow.example.com/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: SECRET }) }), env, { waitUntil() {} });
  const cookie = (res.headers.get('Set-Cookie') || '').split(';')[0];
  const ok1 = await hit(env, '/api/status', { headers: { Authorization: '', Cookie: cookie } });
  await hit(env, '/api/logout-all', { method: 'POST' });
  const ok2 = await hit(env, '/api/status', { headers: { Authorization: '', Cookie: cookie } });
  check('a session cookie works before "sign out everywhere"', ok1.status === 200, `status=${ok1.status}`);
  check('the same cookie is refused after "sign out everywhere"', ok2.status === 401, `status=${ok2.status}`);
}
{
  // Guest: creating a link turns guest view on; a browser gets a page.
  const env = freshEnv();
  seedSnapshots(env, 1, 4321);
  const mk = await hit(env, '/api/guest/token', { method: 'POST' });
  const link = mk.json && mk.json.url ? new URL(mk.json.url) : null;
  const j = link ? await hit(env, link.pathname + link.search, { headers: { Authorization: '', Accept: 'application/json' } }) : {};
  check('a new guest link works right away (guest view switched on)', j.status === 200 && j.json && j.json.odometer === 4321, `status=${j.status}`);
  const h = link ? await hit(env, link.pathname + link.search, { headers: { Authorization: '', Accept: 'text/html,application/xhtml+xml' } }) : {};
  check('a browser opening the guest link gets a page, with no car data in it', h.status === 200 && /<html/i.test(h.text) && !h.text.includes('4321'), `status=${h.status}`);
  await hit(env, '/api/guest/token', { method: 'DELETE' });
  const gone = link ? await hit(env, link.pathname + link.search, { headers: { Authorization: '', Accept: 'application/json' } }) : {};
  check('revoking the guest link turns it off', gone.status === 404, `status=${gone.status}`);
}

// === 17. v50: setup on autopilot + setup check + public key from the card
{
  // Sign-in detects an EU account, registers the domain on the EU host,
  // and later polls go to the EU host.
  const env = freshEnv();
  env.DB.raw.prepare('DELETE FROM tokens').run();
  env.TESLA_CLIENT_ID = 'cid'; env.TESLA_CLIENT_SECRET = 'csecret';
  put(env, 'oauth_state', 'st8:' + Date.now());
  regionBase = 'https://fleet-api.prd.eu.vn.cloud.tesla.com'; partnerStatus = 200;
  const before = calls.length;
  await hit(env, '/auth/callback?code=c&state=st8', { headers: {} });
  const during = calls.slice(before);
  check('sign-in detects the account region and saves it', setting(env, 'fleet_base') === regionBase, 'fleet_base=' + setting(env, 'fleet_base'));
  check('sign-in registers the domain with Tesla on that region', during.some((u) => u === regionBase + '/api/1/partner_accounts') && setting(env, 'partner_registered') === '1',
    during.filter((u) => u.includes('partner')).join(' ') + ' registered=' + setting(env, 'partner_registered'));
  const b2 = calls.length;
  await pollNow(env);
  const fleetCalls = calls.slice(b2).filter((u) => u.includes('fleet-api'));
  check('polls after sign-in use the detected region', fleetCalls.length > 0 && fleetCalls.every((u) => u.startsWith(regionBase)), fleetCalls.join(' '));
  regionBase = null;
}
{
  // A refused registration is recorded and shown by the setup check.
  const env = freshEnv();
  env.DB.raw.prepare('DELETE FROM tokens').run();
  env.TESLA_CLIENT_ID = 'cid'; env.TESLA_CLIENT_SECRET = 'csecret';
  put(env, 'oauth_state', 'st9:' + Date.now());
  partnerStatus = 424;
  await hit(env, '/auth/callback?code=c&state=st9', { headers: {} });
  partnerStatus = 200;
  check('a refused registration is recorded', /424/.test(setting(env, 'partner_error') || ''), 'partner_error=' + setting(env, 'partner_error'));
  const r = await hit(env, '/api/setup-check');
  const partner = ((r.json && r.json.checks) || []).find((c) => c.id === 'partner');
  check('setup check shows the registration failure and how to fix it', partner && partner.ok === false && /424/.test(partner.detail), JSON.stringify(partner));
}
{
  // Setup check on a bare install: says what's missing.
  const env = freshEnv();
  env.DB.raw.prepare('DELETE FROM tokens').run();
  const r = await hit(env, '/api/setup-check');
  const by = Object.fromEntries(((r.json && r.json.checks) || []).map((c) => [c.id, c]));
  check('setup check on a bare install is not ok', r.status === 200 && r.json.ok === false, `status=${r.status}`);
  check('setup check names the missing Tesla keys', by.client && by.client.ok === false && /Client ID/.test(by.client.detail));
  check('before Connect, later steps wait instead of failing', by.data && by.data.ok === false && by.data.waiting === true && /Connect Tesla account/.test(by.data.detail) && !/asleep/.test(by.data.detail) && by.partner && by.partner.waiting === true, JSON.stringify([by.data, by.partner]));
  check('a missing step is not marked waiting', by.client && !by.client.waiting && by.connect && !by.connect.waiting);
  check('the check interval reads plainly (every 30 minutes by default)', by.polling && /Every 30 minutes/.test(by.polling.detail), by.polling && by.polling.detail);
  put(env, 'poll_interval_minutes', 360);
  const r6 = await hit(env, '/api/setup-check'); const by6 = Object.fromEntries(((r6.json && r6.json.checks) || []).map((c) => [c.id, c]));
  check('a saved 360 reads in hours', by6.polling && /Every 6 hours/.test(by6.polling.detail), by6.polling && by6.polling.detail);
  env.DB.raw.prepare("DELETE FROM settings WHERE key = 'poll_interval_minutes'").run();
  const unauth = await worker.fetch(new Request('https://winslow.example.com/api/setup-check'), env, { waitUntil() {} });
  check('setup check needs sign-in', unauth.status === 401, `status=${unauth.status}`);
}
{
  // Public key saved from the Setup card: validated, then served to Tesla.
  const env = freshEnv();
  const bad = await hit(env, '/api/settings', { method: 'POST', body: { tesla_public_key: '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----' } });
  check('a garbage public key is rejected (400)', bad.status === 400 && setting(env, 'tesla_public_key') === undefined, `status=${bad.status}`);
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-384' }, true, ['sign', 'verify']);
  const p384 = '-----BEGIN PUBLIC KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('spki', kp.publicKey)).toString('base64') + '\n-----END PUBLIC KEY-----';
  const wrongCurve = await hit(env, '/api/settings', { method: 'POST', body: { tesla_public_key: p384 } });
  check('a public key on the wrong curve (P-384) is rejected', wrongCurve.status === 400, `status=${wrongCurve.status}`);
  const kp2 = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const b64 = Buffer.from(await crypto.subtle.exportKey('spki', kp2.publicKey)).toString('base64');
  const good = await hit(env, '/api/settings', { method: 'POST', body: { tesla_public_key: '-----BEGIN PUBLIC KEY-----\n' + b64 + '\n-----END PUBLIC KEY-----' } });
  const served = await hit(env, '/.well-known/appspecific/com.tesla.3p.public-key.pem', { headers: {} });
  check('a P-256 public key saved from the card is served to Tesla', good.status === 200 && served.status === 200 && served.text.replace(/\s/g, '').includes(b64), `save=${good.status} serve=${served.status}`);
  const chk = await hit(env, '/api/setup-check');
  const key = ((chk.json && chk.json.checks) || []).find((c) => c.id === 'key');
  check('setup check confirms the saved key', key && key.ok === true, JSON.stringify(key));
}

// === 18. v51: Tesla app keys pasted in the dashboard (no secrets needed)
{
  const env = freshEnv();
  env.DB.raw.prepare('DELETE FROM tokens').run();
  const none = await hit(env, '/api/auth-url', { method: 'POST' });
  check('Connect without Tesla keys explains what to do (409)', none.status === 409 && /Client ID/.test(none.text), `status=${none.status}`);
  const SECRET_VAL = 'tesla-secret-ZZZ-should-never-leak-123';
  const save = await hit(env, '/api/settings', { method: 'POST', body: { tesla_client_id: 'cid-from-dashboard', tesla_client_secret: SECRET_VAL } });
  check('Tesla Client ID + Secret save from the dashboard', save.status === 200 && setting(env, 'tesla_client_id') === 'cid-from-dashboard');
  const au = await hit(env, '/api/auth-url', { method: 'POST' });
  check('Connect uses the dashboard Client ID', au.status === 200 && au.json && au.json.url.includes('client_id=cid-from-dashboard'), `status=${au.status}`);
  // The secret must never come back out of any endpoint or page.
  seedSnapshots(env, 2);
  const outs = [];
  for (const p of ['/api/settings', '/api/status', '/api/setup-check', '/dashboard', '/api/stats', '/api/history']) outs.push((await hit(env, p)).text || '');
  const mcp = await hit(env, '/api/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_vehicle_status', arguments: {} } } });
  outs.push(mcp.text || '');
  check('the Tesla Client Secret never appears in any response', outs.every((t) => !t.includes(SECRET_VAL)));
  const st = await hit(env, '/api/settings');
  check('settings say the secret is saved without showing it', st.json && st.json.tesla_client_secret_set === '1' && !('tesla_client_secret' in st.json));
  // The code exchange uses the dashboard credentials.
  put(env, 'oauth_state', 'stA:' + Date.now());
  let sentSecret = null;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => { const u = typeof input === 'string' ? input : input.url; if (u.includes('/oauth2/v3/token') && init && init.body) { const b = new URLSearchParams(String(init.body)); if (b.get('grant_type') === 'authorization_code') sentSecret = b.get('client_secret'); } return realFetch(input, init); };
  await hit(env, '/auth/callback?code=c&state=stA', { headers: {} });
  globalThis.fetch = realFetch;
  check('sign-in sends the dashboard Client Secret to Tesla', sentSecret === SECRET_VAL);
  const chk = await hit(env, '/api/setup-check');
  const c = ((chk.json && chk.json.checks) || []).find((x) => x.id === 'client');
  check('setup check sees the dashboard keys', c && c.ok === true && /Setup card/.test(c.detail), JSON.stringify(c));
  const bad = await hit(env, '/api/settings', { method: 'POST', body: { tesla_client_id: 'has spaces in it' } });
  check('a Client ID with spaces is rejected', bad.status === 400);
}

// === 15. Unauthenticated access still blocked everywhere =====================
{
  const env = freshEnv();
  for (const p of ['/api/status', '/api/settings', '/api/trips', '/api/charges', '/api/stats', '/api/costs', '/api/history']) {
    resetBudget();
    const res = await worker.fetch(new Request('https://winslow.example.com' + p), env, { waitUntil() {} });
    check(`unauthenticated ${p} is 401`, res.status === 401, `status=${res.status}`);
  }
}

// === 19. Two requests refreshing the Tesla token at once ===================
// Tesla rotates refresh tokens: once one is used, it's dead. If the cron
// and a dashboard request both see an expired token, only ONE may refresh;
// the other must wait and use the new token, or it burns the old refresh
// token and signs the user out.
{
  const env = freshEnv();
  env.DB.raw.prepare('UPDATE tokens SET expires_at = 0 WHERE id = 1').run();
  let live = 'RT', n = 0, refreshes = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const u = typeof input === 'string' ? input : input.url;
    if (u.includes('/oauth2/v3/token') && init && init.body) {
      const b = new URLSearchParams(String(init.body));
      if (b.get('grant_type') === 'refresh_token') {
        spend('fetch token'); refreshes++;
        await new Promise((r) => setTimeout(r, 80)); // Tesla is slow
        if (b.get('refresh_token') !== live) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 401 });
        n++; live = 'RT' + n;
        return new Response(JSON.stringify({ access_token: 'AT' + n, refresh_token: live, expires_in: 28800 }), { status: 200 });
      }
    }
    return realFetch(input, init);
  };
  const [a, b] = await Promise.all([hit(env, '/api/release-notes'), hit(env, '/api/release-notes')]);
  globalThis.fetch = realFetch;
  check('two requests at once refresh the token only once', refreshes === 1, `refreshes=${refreshes}`);
  check('both requests still succeed', a.status === 200 && b.status === 200, `${a.status}/${b.status} ${a.text && a.text.slice(0, 80)} ${b.text && b.text.slice(0, 80)}`);
  const row = env.DB.raw.prepare('SELECT refresh_token FROM tokens WHERE id = 1').get();
  check('the stored refresh token is the newest one', row.refresh_token === live, `${row.refresh_token} vs ${live}`);
}

// === 20. Tesla's token server has a hiccup: refresh retries once =========
{
  const env = freshEnv();
  env.DB.raw.prepare('UPDATE tokens SET expires_at = 0 WHERE id = 1').run();
  let tries = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const u = typeof input === 'string' ? input : input.url;
    if (u.includes('/oauth2/v3/token') && init && init.body && new URLSearchParams(String(init.body)).get('grant_type') === 'refresh_token') {
      spend('fetch token'); tries++;
      if (tries === 1) return new Response('busy', { status: 503 });
      return new Response(JSON.stringify({ access_token: 'AT2', refresh_token: 'RT2', expires_in: 28800 }), { status: 200 });
    }
    return realFetch(input, init);
  };
  const r = await hit(env, '/api/release-notes');
  globalThis.fetch = realFetch;
  check('a 503 from Tesla\'s token server is retried', tries === 2 && r.status === 200, `tries=${tries} status=${r.status}`);
}

// === 21. The public key endpoint never serves a private key ===============
{
  const env = freshEnv();
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const b64 = (buf) => Buffer.from(buf).toString('base64').match(/.{1,64}/g).join('\n');
  const priv = '-----BEGIN PRIVATE KEY-----\n' + b64(await crypto.subtle.exportKey('pkcs8', kp.privateKey)) + '\n-----END PRIVATE KEY-----\n';
  const pub = '-----BEGIN PUBLIC KEY-----\n' + b64(await crypto.subtle.exportKey('spki', kp.publicKey)) + '\n-----END PUBLIC KEY-----\n';
  const KEY = '/.well-known/appspecific/com.tesla.3p.public-key.pem';
  let r = await hit({ ...env, TESLA_PUBLIC_KEY_PEM: priv }, KEY, { headers: {} });
  check('a private key pasted as TESLA_PUBLIC_KEY_PEM is never served', r.status === 404 && !/PRIVATE/.test(r.text), `status=${r.status}`);
  r = await hit({ ...env, TESLA_PUBLIC_KEY_PEM: pub + priv }, KEY, { headers: {} });
  check('a public + private bundle serves only the public part', r.status === 200 && /BEGIN PUBLIC KEY/.test(r.text) && !/PRIVATE/.test(r.text), `status=${r.status}`);
  r = await hit({ ...env, TESLA_PUBLIC_KEY_PEM: pub }, KEY, { headers: {} });
  check('a real public key is served', r.status === 200 && /BEGIN PUBLIC KEY/.test(r.text));
}


// === 22. v53: the car's location is asked for by name ======================
{
  const env = freshEnv();
  car.lat = 41.5; car.lng = -73.25;
  await pollNow(env);
  const snap = env.DB.raw.prepare('SELECT latitude, longitude FROM snapshots ORDER BY ts DESC LIMIT 1').get();
  check('poll stores the location (vehicle_data asks for location_data)', snap && snap.latitude === 41.5 && snap.longitude === -73.25, JSON.stringify(snap));
  car.lat = 40.0; car.lng = -75.0;
}

// === 23. v53: failed Tesla calls back off instead of retrying every time ===
{
  const env = freshEnv();
  teslaDown.service = true;
  await pollNow(env);
  const n1 = calls.filter((u) => u.includes('/service_history')).length;
  await pollNow(env);
  const n2 = calls.filter((u) => u.includes('/service_history')).length;
  check('a failed service-history call is not retried on the next poll', n2 === n1, `calls ${n1} -> ${n2}`);
  teslaDown.service = false;

  teslaDown.nearby = true;
  const before = calls.length;
  const a = await hit(env, '/api/nearby-chargers');
  const afterFirst = calls.length;
  const b = await hit(env, '/api/nearby-chargers');
  check('car asleep: nearby chargers answers 503, not 200 with an error', a.status === 503 && a.json && Array.isArray(a.json.sites), `status=${a.status}`);
  check('car asleep: a second dashboard load makes no Tesla call', calls.length === afterFirst && b.status === 503, `calls ${before} -> ${afterFirst} -> ${calls.length}`);
  check('the saved VIN names the car (no extra vehicle-list call)', calls.slice(before).every((u) => !u.endsWith('/api/1/vehicles')), calls.slice(before).join(' '));
  teslaDown.nearby = false;
  put(env, 'nearby_chargers_err_ts', Date.now() - 2 * 3600000);
  const c = await hit(env, '/api/nearby-chargers');
  check('after the back-off, nearby chargers loads again', c.status === 200 && c.json && c.json.sites.length === 1, `status=${c.status}`);

  teslaDown.notes = true;
  const d = await hit(env, '/api/release-notes');
  check('car asleep: release notes answers 503', d.status === 503, `status=${d.status}`);
  teslaDown.notes = false;
}

// === 24. v53: all-time charging totals don't stop at 100 sessions ==========
{
  const env = freshEnv();
  const ins = env.DB.raw.prepare('INSERT INTO charges (start_ts, end_ts, energy_kwh, cost, cost_estimated, kind) VALUES (?, ?, 10, 2, 1, ?)');
  for (let i = 0; i < 150; i++) { const t = new Date(Date.now() - (i + 1) * 86400000).toISOString(); ins.run(t, t, 'home'); }
  const r = await hit(env, '/api/charges');
  check('charges list still holds the newest 100', r.json && r.json.charges.length === 100);
  check('all-time charging total counts all 150 sessions ($300)', r.json && r.json.totals && r.json.totals.cost_usd === 300 && r.json.totals.count === 150, JSON.stringify(r.json && r.json.totals));
  const tr = env.DB.raw.prepare('INSERT INTO trips (start_ts, end_ts, distance_mi, start_odo, end_odo) VALUES (?, ?, 5, ?, ?)');
  for (let i = 0; i < 130; i++) { const t = new Date(Date.now() - (i + 1) * 3600000).toISOString(); tr.run(t, t, i * 5, i * 5 + 5); }
  const t1 = await hit(env, '/api/trips');
  const t2 = await hit(env, '/api/trips?all=1');
  check('trip list shows 100, the mileage export gets all 130', t1.json.trips.length === 100 && t2.json.trips.length === 130, `${t1.json.trips.length}/${t2.json.trips.length}`);
}

// === 25. v53: alerts don't nag ==============================================
{
  const env = freshEnv();
  const count = (type) => env.DB.raw.prepare('SELECT COUNT(*) c FROM alerts WHERE type = ?').get(type).c;
  car.battery_level = 12; car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 3;
  await pollNow(env);
  check('no "charge soon" alert while the car is already charging', count('battery_low') === 0, 'battery_low=' + count('battery_low'));
  car.battery_level = 80; car.charging_state = 'Complete'; car.charge_rate = 0;
  await pollNow(env);
  check('charge finished alerts once', count('charge_done') === 1, 'charge_done=' + count('charge_done'));
  // Next day, still plugged in at Complete: no second alert.
  env.DB.raw.prepare("UPDATE alerts SET dedup_key = 'charge_done_yesterday', created_at = ?").run(new Date(Date.now() - 86400000).toISOString());
  await pollNow(env);
  await pollNow(env);
  check('sitting at Complete the next day does not alert again', count('charge_done') === 1, 'charge_done=' + count('charge_done'));
  // A new session that finishes does alert.
  car.charging_state = 'Disconnected'; car.charge_energy_added = 0;
  await pollNow(env);
  car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 4;
  await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0;
  await pollNow(env);
  check('the next finished charge alerts again', count('charge_done') === 2, 'charge_done=' + count('charge_done'));
  car.charging_state = 'Disconnected'; car.charge_energy_added = 0; car.battery_level = 80;
}

// === 26. v53: a charge that resumes without unplugging isn't double-counted
{
  const env = freshEnv();
  put(env, 'home_rate', '0.2');
  car.odometer = 7000;
  car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 10; await pollNow(env);
  car.charge_energy_added = 20; await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0; await pollNow(env);
  // Limit raised: charging resumes, and Tesla's counter keeps counting up.
  car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 22; await pollNow(env);
  car.charge_energy_added = 25; await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0; await pollNow(env);
  const rows = env.DB.raw.prepare('SELECT energy_kwh FROM charges ORDER BY start_ts').all().map((r) => r.energy_kwh);
  check('resumed session counts only its own 5 kWh (20 + 5, not 20 + 25)', rows.length === 2 && rows[0] === 20 && rows[1] === 5, JSON.stringify(rows));
  // A fresh plug-in resets the counter: the full amount counts.
  car.charging_state = 'Disconnected'; car.charge_energy_added = 25; await pollNow(env);
  car.charging_state = 'Complete'; await pollNow(env);
  car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 2; await pollNow(env);
  car.charge_energy_added = 12; await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0; await pollNow(env);
  const last = env.DB.raw.prepare('SELECT energy_kwh FROM charges ORDER BY start_ts DESC LIMIT 1').get();
  check('a new session after the counter reset counts in full (12 kWh)', last && last.energy_kwh === 12, JSON.stringify(last));
  car.charging_state = 'Disconnected'; car.charge_energy_added = 0;
}

// === 27. v53: emptied settings fields clear the setting =====================
{
  const env = freshEnv();
  await hit(env, '/api/settings', { method: 'POST', body: { monthly_payment: '499', insurance_monthly: '120', lease_end: '2028-01-01', home_lat: '40', home_lng: '-75' } });
  check('settings saved first', setting(env, 'monthly_payment') === '499' && setting(env, 'home_lat') === '40');
  const r = await hit(env, '/api/settings', { method: 'POST', body: { monthly_payment: '', insurance_monthly: '', lease_end: '' } });
  check('emptying lease payment, insurance and lease end clears them', r.status === 200 && setting(env, 'monthly_payment') === undefined && setting(env, 'insurance_monthly') === undefined && setting(env, 'lease_end') === undefined,
    `${setting(env, 'monthly_payment')}/${setting(env, 'insurance_monthly')}/${setting(env, 'lease_end')}`);
  await hit(env, '/api/settings', { method: 'POST', body: { home_lat: '', home_lng: '' } });
  check('Forget home clears the home location', setting(env, 'home_lat') === undefined && setting(env, 'home_lng') === undefined);
  await hit(env, '/api/settings', { method: 'POST', body: { down_payment: '2000' } });
  await hit(env, '/api/settings', { method: 'POST', body: { residual_value: '30000' } });
  check('a save that leaves a field out keeps it', setting(env, 'down_payment') === '2000');
}

// === 28. v53: the tire-rotation reminder can be set and fires ===============
{
  const env = freshEnv();
  const r = await hit(env, '/api/settings', { method: 'POST', body: { last_tire_rotation_odo: '1000' } });
  check('last tire rotation odometer saves', r.status === 200 && setting(env, 'last_tire_rotation_odo') === '1000');
  const g = await hit(env, '/api/settings');
  check('and reads back for the dashboard', g.json && g.json.last_tire_rotation_odo === '1000', JSON.stringify(g.json && g.json.last_tire_rotation_odo));
  car.odometer = 7400;
  await pollNow(env);
  const n = env.DB.raw.prepare("SELECT COUNT(*) c FROM alerts WHERE type = 'service_due'").get().c;
  check('tire rotation alert fires 6,400 mi after the last one', n === 1, 'service_due=' + n);
}

// === 29. A 6-hour interval doesn't skip every other 6-hourly cron tick =======
// last_poll_ts is written when the poll ends (up to a minute after the tick
// starts), so a tick exactly 6 h later saw 5 h 59 m and skipped: a 4-a-day
// cron polled only twice a day. A few minutes of slack fixes it.
{
  const env = freshEnv();
  put(env, 'poll_interval_minutes', 360);
  put(env, 'last_online_ts', 0);
  const before = Date.now() - (360 * 60000 - 60000); // 5 h 59 m ago
  put(env, 'last_poll_ts', before);
  let r = await cron(env);
  check('6-hourly tick polls when the last poll finished a minute late', !r.err && Number(setting(env, 'last_poll_ts')) > before,
    'last_poll_ts unchanged');
  const recent = Date.now() - 3 * 3600000;
  put(env, 'last_poll_ts', recent);
  put(env, 'last_online_ts', Date.now() - 5 * 3600000); // seen awake 5 h ago: out of 30-min mode (0 now means never seen)
  r = await cron(env);
  check('a tick 3 h after the last poll still waits', Number(setting(env, 'last_poll_ts')) === recent);
}

// === 30. v56: daily new-version check (version-agnostic) =======================================
{
  const env = freshEnv();
  const ghCalls = () => calls.filter((u) => u.includes('raw.githubusercontent.com')).length;
  let n0 = ghCalls();
  let r = await hit(env, '/api/status');
  check('first status load checks GitHub once', ghCalls() === n0 + 1);
  const V = r.json && r.json.version;
  check('first load reports this version, no update yet', Number.isInteger(V) && V >= 56 && r.json.update === null);
  r = await hit(env, '/api/status');
  check('a newer upstream version shows as an update', r.json && r.json.update && r.json.update.latest === 999 && r.json.update.current === V && /^https:\/\//.test(r.json.update.how));
  check('no second GitHub check within a day', ghCalls() === n0 + 1);
  const h = await hit(env, '/api/health');
  check('/api/health reports the same version', h.json && h.json.v === V);
  // Turned off: no notice, no fetch.
  await hit(env, '/api/settings', { method: 'POST', body: { update_check: '0' } });
  check('update_check saves as 0', setting(env, 'update_check') === '0');
  put(env, 'update_checked_ts', 0);
  n0 = ghCalls();
  r = await hit(env, '/api/status');
  check('turned off: no update shown', r.json && r.json.update === null);
  check('turned off: GitHub is not contacted', ghCalls() === n0);
  // Same version upstream: nothing to show. A failed check waits a day too.
  const env2 = freshEnv();
  upstream.version = V;
  await hit(env2, '/api/status');
  r = await hit(env2, '/api/status');
  check('same version upstream: no update shown', r.json && r.json.update === null);
  upstream.down = true; put(env2, 'update_checked_ts', 0);
  n0 = ghCalls();
  await hit(env2, '/api/status'); await hit(env2, '/api/status');
  check('a failed check is not retried on every load', ghCalls() === n0 + 1);
  upstream.down = false; upstream.version = 999;
}

// === Release numbers (1.0, 1.1, ...) shown instead of the build number ======
{
  const env = freshEnv();
  const h = await hit(env, '/api/health');
  const R = h.json && h.json.release;
  check('/api/health reports a release number like 1.0', typeof R === 'string' && /^\d+\.\d+(\.\d+)?$/.test(R), `release=${R}`);
  let r = await hit(env, '/api/status');
  check('/api/status reports the same release number', !!R && r.json && r.json.release === R);
  upstream.version = 999; upstream.label = '9.9';
  put(env, 'update_checked_ts', 0);
  await hit(env, '/api/status');
  r = await hit(env, '/api/status');
  const u = r.json && r.json.update;
  check('an update reads the release number from the upstream CHANGELOG', u && u.latest === 999 && u.latest_label === '9.9' && u.current_label === R, JSON.stringify(u));
  upstream.label = null;
  const dash = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  check('dashboard shows release numbers, not "v" + build', !dash.includes('"Winslow v" + u.latest') && !dash.includes('"v" + h.v') && dash.includes('u.latest_label') && dash.includes('h.release'));
}

// === Two-factor tip: a nudge to put the dashboard behind Cloudflare Access ==
// Shown once the car is connected (Tesla registration is done, so Access
// can't block it), hidden behind Access, and dismissible for good.
{
  const env = freshEnv();
  let r = await hit(env, '/api/status');
  check('status says the request did not come through Access', r.json && r.json.access_protected === false, JSON.stringify(r.json && r.json.access_protected));
  r = await hit(env, '/api/status', { access: { aud: 'test-aud', async getIdentity() { return null; } } });
  check('status says the request came through Access', r.json && r.json.access_protected === true);
  r = await hit(env, '/api/settings');
  const s0 = r.json && (r.json.settings || r.json);
  check('the tip starts not dismissed', s0 && s0.tip_2fa_dismissed === '0', JSON.stringify(s0 && s0.tip_2fa_dismissed));
  await hit(env, '/api/settings', { method: 'POST', body: { tip_2fa_dismissed: '1' } });
  r = await hit(env, '/api/status');
  check('dismissing the tip is saved', r.json && r.json.settings && r.json.settings.tip_2fa_dismissed === '1');
  await hit(env, '/api/settings', { method: 'POST', body: { tip_2fa_dismissed: 'yes please' } });
  r = await hit(env, '/api/status');
  check('only 0 or 1 is accepted for the tip', r.json.settings.tip_2fa_dismissed === '1');
  const html = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  const m = html.match(/<script id="tip2faLogic">([\s\S]*?)<\/script>/);
  check('the dashboard has the two-factor tip logic', !!m);
  if (m) {
    const win = {}; new Function('window', m[1])(win);
    const show = win.winslowShow2faTip;
    const base = { latest: { odometer: 1 }, access_protected: false, settings: { tip_2fa_dismissed: '0' } };
    check('tip shows once the car is connected', show(base) === true);
    check('tip waits until the car is connected', show({ ...base, latest: null }) === false);
    check('tip hides behind Access', show({ ...base, access_protected: true }) === false);
    check('tip stays hidden once dismissed', show({ ...base, settings: { tip_2fa_dismissed: '1' } }) === false);
  }
  check('the dashboard has the tip card with a dismiss button', /id="tip2fa"[^>]*hidden/.test(html) && /id="tip2faDismiss"/.test(html));
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const row = readme.split('\n').find(l => l.includes('**Two-factor sign-in**')) || '';
  check('README gives two-factor setup a few minutes, not 15', row && !row.includes('15 min') && /5 min/.test(row), row.slice(0, 120));
}

// === 31. v57: editing the home rate prices new charging only ================
// The Edit buttons send people to change their rate. A changed rate must not
// reprice sessions already recorded, and the all-time total is their sum.
{
  const env = freshEnv();
  put(env, 'home_rate', '0.2');
  car.odometer = 4000; car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 5;
  await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0; car.charge_energy_added = 10;
  await pollNow(env);
  car.charging_state = 'Disconnected'; car.charge_energy_added = 0;
  await pollNow(env);
  await hit(env, '/api/settings', { method: 'POST', body: { home_rate: '0.3' } });
  car.odometer = 4100; await pollNow(env);
  car.charging_state = 'Charging'; car.charge_rate = 30; car.charge_energy_added = 5;
  await pollNow(env);
  car.charging_state = 'Complete'; car.charge_rate = 0; car.charge_energy_added = 10;
  await pollNow(env);
  const rows = env.DB.raw.prepare('SELECT energy_kwh, cost FROM charges ORDER BY start_ts').all();
  check('two sessions recorded', rows.length === 2, 'rows=' + rows.length);
  check('first session keeps the old rate ($2.00)', rows[0] && Math.abs(rows[0].cost - 2) < 0.001, 'cost=' + (rows[0] && rows[0].cost));
  check('second session uses the new rate ($3.00)', rows[1] && Math.abs(rows[1].cost - 3) < 0.001, 'cost=' + (rows[1] && rows[1].cost));
  const r = await hit(env, '/api/charges');
  check('all-time charging total is the sum ($5.00)', r.json && r.json.totals && Math.abs(r.json.totals.cost_usd - 5) < 0.001, JSON.stringify(r.json && r.json.totals));
  car.charging_state = 'Disconnected'; car.charge_energy_added = 0;
}

// === 32. v58: renewal dates, warranty countdown, daily reminders ============
{
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const yearsAgo = (y) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - y); return d.toISOString().slice(0, 10); };
  const env = freshEnv();
  seedSnapshots(env, 1, 49500);
  // Days left are whole calendar days in the owner's time zone, at any hour.
  // Two zones 25 hours apart always sit on different dates, so this can't
  // pass by luck of the clock.
  const localDay = (tz, n) => { const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    put(env, 'timezone', tz);
    put(env, 'insurance_renewal', localDay(tz, 5));
    const s = await hit(env, '/api/status');
    const ins = ((s.json && s.json.reminders) || []).find((x) => x.key === 'insurance_renewal');
    check(`5 calendar days away in ${tz} shows 5 days left`, ins && ins.days_left === 5, JSON.stringify(ins));
  }
  put(env, 'timezone', 'UTC');
  env.DB.raw.prepare("DELETE FROM settings WHERE key = 'insurance_renewal'").run();
  // Settings: dates validated, "" clears, warranty terms are positive numbers.
  let r = await hit(env, '/api/settings', { method: 'POST', body: { insurance_renewal: 'next tuesday' } });
  check('a non-date renewal is refused (400)', r.status === 400 && setting(env, 'insurance_renewal') === undefined, 'status=' + r.status);
  await hit(env, '/api/settings', { method: 'POST', body: { insurance_renewal: day(5), registration_renewal: day(25), in_service_date: yearsAgo(3) } });
  check('renewal and in-service dates save', setting(env, 'insurance_renewal') === day(5) && setting(env, 'in_service_date') === yearsAgo(3));
  r = await hit(env, '/api/settings', { method: 'POST', body: { warranty_basic_miles: '-5' } });
  check('a negative warranty term is refused', r.status === 400);
  // Status: one list, soonest first, with warranty miles from the odometer.
  r = await hit(env, '/api/status');
  const rem = (r.json && r.json.reminders) || [];
  const by = Object.fromEntries(rem.map((x) => [x.key, x]));
  check('status lists the reminders soonest first', rem.length >= 4 && rem[0].key === 'insurance_renewal' && rem[0].days_left === 5, JSON.stringify(rem.map((x) => x.key + ':' + x.days_left)));
  check('basic warranty: 4 years from in-service, 500 miles left at 49,500', by.warranty_basic && by.warranty_basic.miles_left === 500 && by.warranty_basic.days_left > 300 && by.warranty_basic.days_left < 400, JSON.stringify(by.warranty_basic));
  check('battery warranty: 8 years / 120,000 by default', by.warranty_battery && by.warranty_battery.miles === 120000 && by.warranty_battery.days_left > 1700);
  // Daily reminders run from the cron even when the car is asleep and polling is manual.
  car.state = 'asleep';
  put(env, 'poll_interval_minutes', 0);
  await cron(env);
  const rows = () => env.DB.raw.prepare("SELECT message, dedup_key FROM alerts WHERE type = 'renewal' ORDER BY id").all();
  let a = rows();
  check('car asleep, manual polling: the 7-day insurance reminder still fires', a.some((x) => x.dedup_key === `insurance_renewal_${day(5)}_7` && /Insurance renews in 5 days/.test(x.message)), JSON.stringify(a));
  check('registration in 25 days gets its 30-day reminder', a.some((x) => x.dedup_key === `registration_renewal_${day(25)}_30`));
  check('warranty within 1,000 miles is flagged once', a.filter((x) => x.dedup_key === 'warranty_basic_miles_50000').length === 1);
  const n1 = a.length;
  await cron(env);
  check('a second run the same day adds nothing', rows().length === n1);
  put(env, 'reminders_checked_day', '2000-01-01');
  await cron(env);
  check('the next day, the same stage does not repeat', rows().length === n1, 'rows=' + rows().length);
  // Lease end 80 days out: the 90-day "decide" reminder.
  await hit(env, '/api/settings', { method: 'POST', body: { lease_end: day(80), ownership_type: 'lease' } });
  put(env, 'reminders_checked_day', '2000-01-01');
  await cron(env);
  check('lease ending in 80 days asks to decide buy or return', rows().some((x) => x.dedup_key === `lease_end_${day(80)}_90` && /decide/.test(x.message)));
  // Cleared date: gone from the list.
  await hit(env, '/api/settings', { method: 'POST', body: { insurance_renewal: '' } });
  r = await hit(env, '/api/status');
  check('a cleared renewal date leaves the list', !(r.json.reminders || []).some((x) => x.key === 'insurance_renewal'));
  // Turned off: no new reminders.
  await hit(env, '/api/settings', { method: 'POST', body: { alert_renewals: '0', registration_renewal: day(3) } });
  put(env, 'reminders_checked_day', '2000-01-01');
  const n2 = rows().length;
  await cron(env);
  check('renewal reminders off: nothing new', rows().length === n2);
  // Never on the guest view.
  const mk = await hit(env, '/api/guest/token', { method: 'POST' });
  const link = mk.json && mk.json.url ? new URL(mk.json.url) : null;
  const g = link ? await hit(env, link.pathname + link.search, { headers: { Authorization: '', Accept: 'application/json' } }) : {};
  check('guest view shows no renewal or warranty dates', g.status === 200 && !/renew|warranty|in_service/i.test(g.text || ''), g.text);
  car.state = 'online';
}

// === 33. v59: recall check (NHTSA, by model and year, never the VIN) ======
{
  // A made-up VIN: character 4 'Y' = Model Y, character 10 'P' = 2023.
  const FAKE_VIN = 'XXXY00000P0000000';
  const rc = (id, date, ota, extra = {}) => ({ NHTSACampaignNumber: id, ReportReceivedDate: date, Component: 'PART ' + id, Summary: 'Summary ' + id, Consequence: 'C', Remedy: 'Remedy ' + id, overTheAirUpdate: ota, parkIt: false, parkOutSide: false, ...extra });
  nhtsa.results = [rc('22V001000', '15/11/2022', true), rc('24V002000', '03/02/2024', false)];
  const nCalls = () => calls.filter((u) => u.includes('api.nhtsa.gov'));
  const env = freshEnv();
  seedSnapshots(env, 1, 20000);
  put(env, 'vehicle_vin', FAKE_VIN);
  put(env, 'poll_interval_minutes', 0); // the fake car's own VIN must not replace FAKE_VIN
  let before = nCalls().length;
  let r = await hit(env, '/api/status');
  const first = nCalls().slice(before);
  check('first status load asks NHTSA once', first.length === 1, JSON.stringify(first));
  const q = first[0] ? new URL(first[0]).searchParams : new URLSearchParams();
  check('it asks by make, model and year decoded from the VIN', q.get('make') === 'TESLA' && q.get('model') === 'MODEL Y' && q.get('modelYear') === '2023', first[0]);
  check('the VIN is never sent to NHTSA', first.every((u) => !u.includes(FAKE_VIN) && !u.includes('vin')));
  r = await hit(env, '/api/status');
  const rec = r.json && r.json.recalls;
  check('status lists the recalls newest first', rec && rec.list && rec.list.length === 2 && rec.list[0].id === '24V002000' && rec.list[0].date === '2024-02-03', JSON.stringify(rec));
  check('each recall says whether a software update fixes it', rec && rec.list[1].ota === true && rec.list[0].ota === false);
  check('the card names the model and year and links to NHTSA', rec && rec.model === 'Model Y' && rec.year === 2023 && /^https:\/\/www\.nhtsa\.gov\//.test(rec.lookup_url));
  check('no second NHTSA call within a week', nCalls().length === before + 1);
  const recallAlerts = () => env.DB.raw.prepare("SELECT message, dedup_key FROM alerts WHERE type = 'recall'").all();
  check('the first lookup emails nothing (no flood of old recalls)', recallAlerts().length === 0);
  // A recall NHTSA adds later: one alert, once.
  nhtsa.results.push(rc('26V003000', '01/11/2026', true));
  put(env, 'recalls_checked_ts', 0);
  await cron(env);
  let ra = recallAlerts();
  check('a new recall is flagged once, with "may not apply"', ra.length === 1 && ra[0].dedup_key === '26V003000' && /may not apply/i.test(ra[0].message), JSON.stringify(ra));
  put(env, 'recalls_checked_ts', 0);
  await cron(env);
  check('the same recall is not flagged twice', recallAlerts().length === 1);
  // NHTSA down: keep the last list, try again in about a day, not every load.
  nhtsa.down = true;
  put(env, 'recalls_checked_ts', 0);
  r = await hit(env, '/api/status');
  before = nCalls().length;
  r = await hit(env, '/api/status');
  check('NHTSA down: the last list stays', r.json.recalls && r.json.recalls.list.length === 3, JSON.stringify(r.json.recalls && r.json.recalls.list.map((x) => x.id)) + ' for=' + setting(env, 'recalls_for'));
  check('NHTSA down: no retry on the next page load', nCalls().length === before);
  const ts = parseInt(setting(env, 'recalls_checked_ts') || '0', 10);
  check('NHTSA down: next try in about a day', Date.now() - ts > 5.5 * 86400000 && Date.now() - ts < 6.5 * 86400000, 'ts=' + ts);
  nhtsa.down = false;
  // Model and year can be set by hand; bad values are refused.
  r = await hit(env, '/api/settings', { method: 'POST', body: { recall_year: '1900' } });
  check('a year before Tesla made cars is refused', r.status === 400);
  r = await hit(env, '/api/settings', { method: 'POST', body: { recall_model: 'Corolla' } });
  check('a model Tesla does not make is refused', r.status === 400);
  await hit(env, '/api/settings', { method: 'POST', body: { recall_model: 'Model 3', recall_year: '2021' } });
  before = nCalls().length;
  await hit(env, '/api/status');
  const q2 = nCalls().slice(before)[0];
  check('a new model or year looks up again at once', q2 && /model=MODEL(\+|%20)3/.test(q2) && /modelYear=2021/.test(q2), q2);
  check('switching cars emails nothing for the old recalls', recallAlerts().length === 1);
  // No VIN and nothing set: ask for model and year, call nobody.
  const env2 = freshEnv();
  before = nCalls().length;
  r = await hit(env2, '/api/status');
  check('no VIN, nothing set: no NHTSA call, the card asks for model and year', nCalls().length === before && r.json.recalls && r.json.recalls.model === null);
  // Turned off: nothing shown, nobody called.
  await hit(env, '/api/settings', { method: 'POST', body: { recall_check: '0' } });
  put(env, 'recalls_checked_ts', 0);
  before = nCalls().length;
  r = await hit(env, '/api/status');
  await cron(env);
  check('recall check off: nothing shown, NHTSA not called', r.json.recalls === null && nCalls().length === before);
  // Never on the guest view.
  await hit(env, '/api/settings', { method: 'POST', body: { recall_check: '1' } });
  const mk = await hit(env, '/api/guest/token', { method: 'POST' });
  const link = mk.json && mk.json.url ? new URL(mk.json.url) : null;
  const g = link ? await hit(env, link.pathname + link.search, { headers: { Authorization: '', Accept: 'application/json' } }) : {};
  check('guest view shows no recalls', g.status === 200 && !/recall|nhtsa/i.test(g.text || ''), g.text);
}

// === 34. v61: Web Push (alerts straight to the phone, no email needed) =====
{
  const subtle = globalThis.crypto.subtle;
  const b64u = (buf) => Buffer.from(buf).toString('base64url');
  const unb64u = (t) => new Uint8Array(Buffer.from(t, 'base64url'));
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
  const hkdf = async (salt, ikm, info, bytes) => new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bytes * 8));
  // A phone: its own ECDH key pair and auth secret, as a browser makes them.
  async function makePhone(endpoint) {
    const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pub = new Uint8Array(await subtle.exportKey('raw', kp.publicKey));
    const auth = crypto.getRandomValues(new Uint8Array(16));
    return { kp, pub, auth, sub: { endpoint, keys: { p256dh: b64u(pub), auth: b64u(auth) } } };
  }
  // RFC 8291 / 8188 receiver side, written from the RFC, not from worker.js.
  async function decrypt(phone, body) { const d = await decryptRaw(phone, body); return { rs: d.rs, delimiter: d.delimiter, json: JSON.parse(d.text) }; }
  async function decryptRaw(phone, body) {
    const salt = body.slice(0, 16), rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0), idlen = body[20];
    const asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
    const asKey = await subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const ecdh = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, phone.kp.privateKey, 256));
    const enc = new TextEncoder();
    const ikm = await hkdf(phone.auth, ecdh, cat(enc.encode('WebPush: info\0'), phone.pub, asPub), 32);
    const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
    const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
    const pt = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct));
    let end = pt.length - 1; while (end > 0 && pt[end] === 0) end--;
    return { rs, delimiter: pt[end], text: new TextDecoder().decode(pt.slice(0, end)) };
  }
  async function verifyVapid(headers, endpoint, publicKeyB64) {
    const m = /^vapid t=([^,]+),\s*k=(.+)$/.exec(headers['authorization'] || '');
    if (!m || m[2] !== publicKeyB64) return null;
    const [h, c, sig] = m[1].split('.');
    const key = await subtle.importKey('raw', unb64u(publicKeyB64), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64u(sig), new TextEncoder().encode(h + '.' + c));
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
    return ok && claims.aud === new URL(endpoint).origin && claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86400 && /^(https:|mailto:)/.test(claims.sub) ? claims : null;
  }

  // First prove decrypt() itself against RFC 8291 Appendix A (the RFC's own
  // keys, salt and message), so the round trip below really tests worker.js.
  {
    const w = (t) => t.replace(/\s+/g, '');
    const uaPub = unb64u(w('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'));
    const jwk = { kty: 'EC', crv: 'P-256', x: b64u(uaPub.slice(1, 33)), y: b64u(uaPub.slice(33)), d: w('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'), ext: true };
    const priv = await subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const msg = cat(unb64u(w('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z 9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml mlMoZIIgDll6e3vCYLocInmYWAmS6Tlz AC8wEqKK6PBru3jl7A8')),
                    unb64u(w('8pfeW0KbunFT06SuDKoJH9Ql87S1QUrd irN6GcG7sFz1y1sqLgVi1VhjVkHsUoEs bI_0LpXMuGvnzQ')));
    const rfcPhone = { kp: { privateKey: priv }, pub: uaPub, auth: unb64u('BTBZMqHH6r4Tts7J_aSIgg') };
    const out = await decryptRaw(rfcPhone, msg).catch((e) => ({ err: e.message }));
    check('the test decryptor opens RFC 8291\'s own example message', out.text === 'When I grow up, I want to be a watermelon' && out.rs === 4096, JSON.stringify(out));
  }
  const env = freshEnv();
  seedSnapshots(env, 1, 1000);
  let r = await hit(env, '/api/push/key');
  const pk = r.json && r.json.public_key;
  check('push key: a P-256 public key for the browser', r.status === 200 && typeof pk === 'string' && unb64u(pk).length === 65 && unb64u(pk)[0] === 4, JSON.stringify(r.json));
  r = await hit(env, '/api/push/key');
  check('the push key stays the same across loads', r.json && r.json.public_key === pk);
  const anon = await hit(env, '/api/push/subscribe', { method: 'POST', headers: { Authorization: '' }, body: {} });
  check('subscribing needs a sign-in', anon.status === 401);
  // The private half never leaves the Worker.
  const priv = env.DB.raw.prepare("SELECT value FROM settings WHERE key LIKE 'vapid%' AND value LIKE '%\"d\"%'").get();
  const d = priv ? JSON.parse(priv.value).d : 'missing';
  const owner = [await hit(env, '/api/settings'), await hit(env, '/api/status'), await hit(env, '/api/push/key'), await hit(env, '/api/setup-check')];
  check('the push private key is in no API response', !!priv && owner.every((x) => !(x.text || '').includes(d)));
  // A phone subscribes; a non-push address is refused.
  r = await hit(env, '/api/push/subscribe', { method: 'POST', body: { endpoint: 'https://evil.example.com/x', keys: { p256dh: pk, auth: 'AAAAAAAAAAAAAAAAAAAAAA' } } });
  check('only real push services are accepted', r.status === 400);
  const phone = await makePhone('https://fcm.googleapis.com/fcm/send/phone-one');
  r = await hit(env, '/api/push/subscribe', { method: 'POST', body: phone.sub });
  check('a phone subscribes', r.status === 200 && r.json && r.json.ok);
  await hit(env, '/api/push/subscribe', { method: 'POST', body: phone.sub });
  check('subscribing twice keeps one row', env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n === 1);
  // Test notification: encrypted for that phone, signed with the VAPID key.
  pushSvc.got = [];
  r = await hit(env, '/api/push/test', { method: 'POST' });
  const sent = pushSvc.got[0];
  check('test push reaches the push service', r.status === 200 && r.json && r.json.sent === 1 && pushSvc.got.length === 1, JSON.stringify(r.json));
  const dec = sent ? await decrypt(phone, sent.body).catch((e) => ({ err: e.message })) : {};
  check('the phone can decrypt it (RFC 8291 aes128gcm)', dec.json && dec.delimiter === 2 && /Winslow/.test(dec.json.title) && /test/i.test(dec.json.body), JSON.stringify(dec));
  check('it opens the dashboard when tapped', dec.json && /^\/dashboard/.test(dec.json.url));
  check('headers: aes128gcm, a TTL, and a VAPID signature that verifies', sent && sent.headers['content-encoding'] === 'aes128gcm' && parseInt(sent.headers['ttl'], 10) > 0 && !!(await verifyVapid(sent.headers, phone.sub.endpoint, pk)));
  // Real alerts go to the phone too, with no email set up.
  pushSvc.got = [];
  car.state = 'online'; const tp = car.tpms; car.tpms = 2.0; // about 29 PSI: a low-tire alert
  put(env, 'last_poll_ts', 0); put(env, 'poll_interval_minutes', 360);
  await cron(env);
  car.tpms = tp;
  const alertsNow = env.DB.raw.prepare('SELECT COUNT(*) n FROM alerts').get().n;
  const decs = [];
  for (const g of pushSvc.got) decs.push(await decrypt(phone, g.body).catch(() => null));
  check('a new alert is pushed to the phone (no email needed)', alertsNow > 0 && decs.some((x) => x && x.json && x.json.body && x.json.body.length > 0), `alerts=${alertsNow} pushes=${pushSvc.got.length}`);
  // Turned off: nothing pushed.
  await hit(env, '/api/settings', { method: 'POST', body: { push_enabled: '0' } });
  pushSvc.got = [];
  r = await hit(env, '/api/push/test', { method: 'POST' });
  check('push off: nothing is sent', pushSvc.got.length === 0);
  await hit(env, '/api/settings', { method: 'POST', body: { push_enabled: '1' } });
  // A phone that unsubscribed (410 Gone) is removed.
  pushSvc.status = 410;
  await hit(env, '/api/push/test', { method: 'POST' });
  pushSvc.status = 201;
  check('a gone subscription is deleted', env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n === 0);
  // Unsubscribe from this device.
  await hit(env, '/api/push/subscribe', { method: 'POST', body: phone.sub });
  r = await hit(env, '/api/push/unsubscribe', { method: 'POST', body: { endpoint: phone.sub.endpoint } });
  check('unsubscribe removes it', r.status === 200 && env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n === 0);
  // At most 5 devices, so a busy cron run stays well inside the 50-subrequest limit.
  for (let i = 0; i < 12; i++) { const ph = await makePhone('https://web.push.apple.com/dev-' + i); await hit(env, '/api/push/subscribe', { method: 'POST', body: ph.sub }); }
  check('at most 5 devices are kept', env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n === 5);
  // Worst case: a car check that finds an alert, pushed to all 5 devices.
  env.DB.raw.prepare('DELETE FROM alerts').run();
  // last read an hour ago, so this check does the full read.
  pushSvc.got = []; car.tpms = 2.0; put(env, 'last_poll_ts', 0); put(env, 'last_online_ts', Date.now() - 3600000);
  const worst = await cron(env);
  car.tpms = tp;
  check('an alert to 5 devices stays inside the 50-call limit', !worst.err && pushSvc.got.length === 5 && worst.used <= 50, `err=${worst.err && worst.err.message} pushes=${pushSvc.got.length} used=${worst.used}`);
  // The service worker is served, with no car data in it.
  // Many setups send only /api/*, /dashboard* and /auth/* to the Worker (the
  // live one does), so the page registers /api/sw.js; it must work signed
  // out and may control the whole site.
  {
    const res = await worker.fetch(new Request('https://winslow.example.com/api/sw.js'), env, { waitUntil() {}, passThroughOnException() {} });
    const body = await res.text();
    check('the service worker is also served at /api/sw.js, signed out', res.status === 200 && /javascript/.test(res.headers.get('Content-Type') || '') && /notificationclick/.test(body), 'status=' + res.status);
    check('it may control the whole site (Service-Worker-Allowed: /)', res.headers.get('Service-Worker-Allowed') === '/');
  }
  r = await hit(env, '/sw.js', { headers: { Authorization: '' } });
  check('the service worker is served without sign-in, as JavaScript', r.status === 200 && /addEventListener\(\s*["']push["']/.test(r.text || '') && /notificationclick/.test(r.text || ''));
}

// === 35. v62: monthly reports (home charging statement, mileage by purpose) =
{
  const env = freshEnv();
  seedSnapshots(env, 1, 1000);
  put(env, 'timezone', 'America/Los_Angeles');
  put(env, 'home_lat', '40.0'); put(env, 'home_lng', '-75.0');
  const ch = (ts, loc, kwh, cost, kind = 'home') => env.DB.raw.prepare("INSERT INTO charges (start_ts, end_ts, location, energy_kwh, cost, cost_estimated, start_level, end_level, kind) VALUES (?, ?, ?, ?, ?, 1, 40, 80, ?)").run(ts, ts, loc, kwh, cost, kind);
  ch('2026-10-15T18:00:00.000Z', '40.0005,-75.0005', 10, 1.5);           // home
  ch('2026-11-01T05:00:00.000Z', '40.0002,-74.9998', 20, 3.0);           // home; Oct 31, 10 pm in Los Angeles
  ch('2026-10-20T18:00:00.000Z', '41.0,-74.0', 15, 2.25);                // away (a hotel charger)
  ch('2026-10-21T18:00:00.000Z', '40.0001,-75.0001', 30, 12, 'supercharger'); // a Supercharger, not home power
  ch('2026-10-22T18:00:00.000Z', null, 8, 1.2);                          // no location saved
  ch('2026-09-29T18:00:00.000Z', '40.0,-75.0', 9, 1.35);                 // September
  const trip = (ts, mi, tag) => { const r = env.DB.raw.prepare("INSERT INTO trips (start_ts, end_ts, distance_mi, start_odo, end_odo, duration_min) VALUES (?, ?, ?, 1000, ?, 20)").run(ts, ts, mi, 1000 + mi); if (tag) env.DB.raw.prepare('INSERT INTO trip_tags (trip_id, tag) VALUES (?, ?)').run(r.lastInsertRowid, tag); };
  trip('2026-10-03T16:00:00.000Z', 10, 'Business');
  trip('2026-10-04T16:00:00.000Z', 5, 'commute');
  trip('2026-10-05T16:00:00.000Z', 7, 'Personal');
  trip('2026-10-06T16:00:00.000Z', 3, null);
  trip('2026-10-07T16:00:00.000Z', 20, 'road trip');
  trip('2026-11-01T06:30:00.000Z', 4, 'work');      // Oct 31 in Los Angeles: October, and "work" counts as business
  trip('2026-10-01T03:00:00.000Z', 6, 'Business');  // Sep 30 in Los Angeles: not October
  let r = await hit(env, '/api/reports?month=2026-10');
  const rep = r.json || {};
  const c = rep.charging || {}, m = rep.mileage || {};
  check('reports: home charging lists only sessions at Home, in your time zone', r.status === 200 && c.sessions && c.sessions.length === 2 && c.sessions.every((x) => x.kind !== 'supercharger'), JSON.stringify(c));
  check('home charging totals: 30 kWh, $4.50', c.total_kwh === 30 && Math.abs(c.total_cost - 4.5) < 1e-9);
  check('it counts what it left out: 2 away, 1 with no location', c.away_count === 2 && c.unknown_location_count === 1, JSON.stringify({ away: c.away_count, unknown: c.unknown_location_count }));
  check('each session carries its local date', c.sessions && c.sessions.some((x) => x.local_date === '2026-10-31'));
  check('mileage by purpose: business 14, commute 5, personal 7, other 20, untagged 3', m.business === 14 && m.commute === 5 && m.personal === 7 && m.other === 20 && m.untagged === 3 && m.total === 49, JSON.stringify(m));
  check('the trip list carries each purpose', m.trips && m.trips.length === 6 && m.trips.some((x) => x.purpose === 'business' && x.tag === 'work'));
  check('no rate set: no deduction figure', m.rate == null && m.deduction == null);
  check('months with data are listed, newest first', Array.isArray(rep.months) && rep.months[0] === '2026-10' && rep.months.includes('2026-09'), JSON.stringify(rep.months));
  // The same data read in UTC: the Oct 31 evening session moves to November.
  put(env, 'timezone', 'UTC');
  r = await hit(env, '/api/reports?month=2026-10');
  check('month edges follow the time zone (UTC: one home session in October)', r.json && r.json.charging.sessions.length === 1 && r.json.mileage.business === 10 + 6, JSON.stringify(r.json && r.json.mileage));
  put(env, 'timezone', 'America/Los_Angeles');
  // A mileage rate gives a deduction estimate; bad rates are refused.
  r = await hit(env, '/api/settings', { method: 'POST', body: { mileage_rate: '-1' } });
  check('a negative mileage rate is refused', r.status === 400);
  await hit(env, '/api/settings', { method: 'POST', body: { mileage_rate: '0.70' } });
  r = await hit(env, '/api/reports?month=2026-10');
  check('with a rate: business miles x rate', r.json && r.json.mileage.rate === 0.7 && Math.abs(r.json.mileage.deduction - 9.8) < 1e-9, JSON.stringify(r.json && r.json.mileage));
  // No Home saved: no statement, and it says why.
  env.DB.raw.prepare("DELETE FROM settings WHERE key IN ('home_lat', 'home_lng')").run();
  r = await hit(env, '/api/reports?month=2026-10');
  check('no Home saved: no home-charging statement', r.json && r.json.charging.home_set === false && r.json.charging.sessions.length === 0);
  r = await hit(env, '/api/reports?month=October');
  check('a bad month is refused', r.status === 400);
  r = await hit(env, '/api/reports?month=2026-10', { headers: { Authorization: '' } });
  check('reports need a sign-in', r.status === 401);
  // Custom card order keeps the newer cards (it dropped unknown ids).
  await hit(env, '/api/settings', { method: 'POST', body: { card_order: 'reports,renewals,recalls,overview' } });
  check('card order keeps Reports, Renewals and Recalls', setting(env, 'card_order') === 'reports,renewals,recalls,overview', setting(env, 'card_order'));
}

// === 36. v63: slow-leak warning and software history =======================
{
  const DAY = 86400000;
  // Snapshots every 6 hours for `days` days; tires(i, frac) gives [fl, fr, rl, rr] in bar.
  function seedTires(env, days, tires, version = () => null) {
    const ins = env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer, battery_level, state, tpms_fl, tpms_fr, tpms_rl, tpms_rr, car_version) VALUES (?, ?, 80, ?, ?, ?, ?, ?, ?)');
    const n = days * 4;
    for (let i = 0; i < n; i++) {
      const t = Date.now() - (n - i) * 6 * 3600000;
      const [a, b, c, d] = tires(i / (n - 1));
      ins.run(new Date(t).toISOString(), 5000 + i, 'asleep', a, b, c, d, version(t));
    }
  }
  const leakRows = (env) => env.DB.raw.prepare("SELECT message, dedup_key FROM alerts WHERE type = 'tire_leak'").all();
  async function daily(env) { put(env, 'poll_interval_minutes', 0); put(env, 'tire_leak_checked_day', '2000-01-01'); await cron(env); }
  // Front left loses about 2.6 PSI over two weeks; the others hold.
  let env = freshEnv();
  seedTires(env, 14, (f) => [2.9 - 0.18 * f, 2.9, 2.9, 2.9]);
  await daily(env);
  let a = leakRows(env);
  check('slow leak: one tire dropping against the other three is flagged', a.length === 1 && /Front left/.test(a[0].message) && /slow leak/i.test(a[0].message), JSON.stringify(a));
  let r = await hit(env, '/api/status');
  check('status shows which tire', r.json && r.json.tire_leak && r.json.tire_leak.tire === 'fl' && r.json.tire_leak.drop_psi >= 2, JSON.stringify(r.json && r.json.tire_leak));
  await daily(env);
  check('the same leak is not flagged again this month', leakRows(env).length === 1);
  // A cold snap: all four drop together. Not a leak.
  env = freshEnv();
  seedTires(env, 14, (f) => [2.9 - 0.25 * f, 2.9 - 0.25 * f, 2.9 - 0.24 * f, 2.9 - 0.25 * f]);
  await daily(env);
  check('all four dropping together (cold weather) is not a leak', leakRows(env).length === 0);
  // A dead sensor and a short history: no alert, no crash.
  env = freshEnv();
  seedTires(env, 14, (f) => [null, 2.9, 2.9, 2.9 - 0.01 * f]);
  const c1 = await (async () => { await daily(env); return leakRows(env).length; })();
  check('a missing sensor reading causes no false alarm', c1 === 0);
  env = freshEnv();
  seedTires(env, 3, (f) => [2.9 - 0.18 * f, 2.9, 2.9, 2.9]);
  await daily(env);
  check('under a week of data: no verdict yet', leakRows(env).length === 0);
  // Turned off.
  env = freshEnv();
  seedTires(env, 14, (f) => [2.9 - 0.18 * f, 2.9, 2.9, 2.9]);
  await hit(env, '/api/settings', { method: 'POST', body: { alert_slow_leak: '0' } });
  await daily(env);
  check('slow-leak alert off: nothing', leakRows(env).length === 0 && setting(env, 'alert_slow_leak') === '0');

  // Software history: each version with when it arrived and efficiency while it ran.
  env = freshEnv();
  const switchAt = Date.now() - 10 * DAY;
  seedTires(env, 20, () => [2.9, 2.9, 2.9, 2.9], (t) => (t < switchAt ? '2026.20.1 abc123' : '2026.26.3 def456'));
  const trip = (daysAgo, mi, kwh) => { const ts = new Date(Date.now() - daysAgo * DAY).toISOString(); env.DB.raw.prepare('INSERT INTO trips (start_ts, end_ts, distance_mi, energy_kwh, avg_wh_mi) VALUES (?, ?, ?, ?, ?)').run(ts, ts, mi, kwh, kwh * 1000 / mi); };
  trip(15, 10, 3); trip(14, 30, 9);   // old version: 300 Wh/mi
  trip(5, 20, 5); trip(4, 20, 5);     // new version: 250 Wh/mi
  r = await hit(env, '/api/firmware');
  const v = (r.json && r.json.versions) || [];
  check('software history lists versions newest first', r.status === 200 && v.length === 2 && v[0].version === '2026.26.3' && v[1].version === '2026.20.1', JSON.stringify(v));
  check('each version has when it arrived', v[0] && Math.abs(Date.parse(v[0].first_seen) - switchAt) < DAY / 2);
  check('and efficiency on its trips (distance-weighted)', v[0] && v[0].wh_per_mi === 250 && v[0].trips === 2 && v[1].wh_per_mi === 300 && v[1].miles === 40, JSON.stringify(v));
  r = await hit(env, '/api/firmware', { headers: { Authorization: '' } });
  check('software history needs a sign-in', r.status === 401);
  // Worst morning: a renewal, a new recall, a slow leak and a low tire all at
  // once, with 5 phones. One combined push per phone, inside 50 calls.
  {
    const e2 = freshEnv();
    seedTires(e2, 14, (f) => [2.9 - 0.18 * f, 2.9, 2.9, 2.9]);
    put(e2, 'vehicle_vin', 'XXXY00000P0000000');
    put(e2, 'insurance_renewal', new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10));
    nhtsa.results = [{ NHTSACampaignNumber: '26V900000', ReportReceivedDate: '01/11/2026', Component: 'X', Summary: 'S', Remedy: 'R', overTheAirUpdate: true }];
    put(e2, 'recalls_for', 'MODEL Y|2023'); put(e2, 'recalls_json', '[]'); put(e2, 'recalls_checked_ts', 0);
    const subtle = globalThis.crypto.subtle;
    for (let i = 0; i < 5; i++) {
      const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const pub = Buffer.from(await subtle.exportKey('raw', kp.publicKey)).toString('base64url');
      await hit(e2, '/api/push/subscribe', { method: 'POST', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/m-' + i, keys: { p256dh: pub, auth: 'AAAAAAAAAAAAAAAAAAAAAA' } } });
    }
    car.state = 'online'; const tp2 = car.tpms; car.tpms = 2.0;
    put(e2, 'poll_interval_minutes', 360); put(e2, 'last_poll_ts', 0);
    pushSvc.got = [];
    const w = await cron(e2);
    car.tpms = tp2; nhtsa.results = [];
    const types = e2.DB.raw.prepare('SELECT DISTINCT type FROM alerts').all().map((x) => x.type).sort();
    check('worst morning: 4 kinds of alert, one push per phone, inside 50 calls', !w.err && types.length >= 4 && pushSvc.got.length === 5 && w.used <= 45, `types=${types} pushes=${pushSvc.got.length} used=${w.used} err=${w.err && w.err.message}`);
  }
}

// === 37. v65: first data without a "wake the car" step ======================
{
  const vCalls = () => calls.filter((u) => u.endsWith('/api/1/vehicles')).length;
  const env = freshEnv();
  put(env, 'poll_interval_minutes', 360);
  car.state = 'asleep';
  put(env, 'last_poll_ts', Date.now() - 20 * 60000);   // checked 20 minutes ago
  let n = vCalls();
  await cron(env);
  check('no data yet: the next tick checks the car again (not 6 hours later)', vCalls() === n + 1);
  check('it never asks a sleeping car for data (no wake)', !calls.slice(-3).some((u) => u.includes('vehicle_data')));
  check('first-data checking remembers when it started', !!setting(env, 'first_data_since'));
  // The car wakes on its own (a drive, the Tesla app): data lands, no Refresh needed.
  car.state = 'online';
  put(env, 'last_poll_ts', Date.now() - 20 * 60000);
  await cron(env);
  check('the first time the car is awake, the first data arrives', env.DB.raw.prepare('SELECT COUNT(*) c FROM snapshots').get().c === 1);
  // After that, normal pacing: asleep and seen online 3 hours ago -> no check 20 minutes later.
  car.state = 'asleep';
  put(env, 'last_online_ts', Date.now() - 3 * 3600000);
  put(env, 'last_poll_ts', Date.now() - 20 * 60000);
  n = vCalls();
  await cron(env);
  check('with data in hand, it goes back to your check interval', vCalls() === n);
  // Fast first-data checking stops after 3 days, so a car parked for weeks costs little.
  const e2 = freshEnv();
  put(e2, 'poll_interval_minutes', 360);
  put(e2, 'first_data_since', Date.now() - 4 * 86400000);
  put(e2, 'last_poll_ts', Date.now() - 20 * 60000);
  n = vCalls();
  await cron(e2);
  check('after 3 days without data it falls back to the normal interval', vCalls() === n);
  // Manual checking stays manual.
  const e3 = freshEnv();
  put(e3, 'poll_interval_minutes', 0);
  put(e3, 'last_poll_ts', Date.now() - 20 * 60000);
  n = vCalls();
  await cron(e3);
  check('manual checking (interval 0) is left alone', vCalls() === n);
  car.state = 'online';
}

// === v84: backgrounds with no recorded source are gone; old picks map to a kept one
const DASH = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
{
  const env = freshEnv();
  const GONE = { mountains: 'pass', woods: 'pines', snow: 'aurora', coast: 'cliffs', nature: 'pines' };
  const bad = [];
  for (const [name, to] of Object.entries(GONE)) {
    const res = await worker.fetch(new Request('https://winslow.example.com/api/bg/' + name, { headers: AUTH }), env, { waitUntil() {}, passThroughOnException() {} });
    if (res.status === 200) bad.push(name + ' still served');
    if (!new RegExp(name + ":'" + to + "'").test(DASH)) bad.push(name + ' not mapped to ' + to);
    if (DASH.includes('data-bg="' + name + '"')) bad.push(name + ' still offered');
  }
  check('retired backgrounds are not served or offered, and old picks map to a kept one', bad.length === 0, bad.join(', '));
}

// === 38. v65: eight new original backgrounds =================================
{
  const env = freshEnv();
  const NEW = ['desert', 'citynight', 'aurora', 'cliffs', 'pines', 'pass', 'saltflats', 'chargers'];
  const bad = [];
  for (const name of NEW) {
    const res = await worker.fetch(new Request('https://winslow.example.com/api/bg/' + name, { headers: AUTH }), env, { waitUntil() {}, passThroughOnException() {} });
    const buf = new Uint8Array(await res.arrayBuffer());
    if (res.status !== 200 || !/webp/.test(res.headers.get('Content-Type') || '') || String.fromCharCode(...buf.slice(8, 12)) !== 'WEBP') bad.push(name + ':' + res.status);
    await hit(env, '/api/settings', { method: 'POST', body: { background_preset: name } });
    if (setting(env, 'background_preset') !== name) bad.push(name + ':not saved');
  }
  check('each new background is served as WebP and can be picked', bad.length === 0, bad.join(', '));
}

// === 39. v66: audit fixes ====================================================
// Wrong passwords sent as a Bearer token count toward the same 10-per-15-min
// limit as the sign-in page (before, API and MCP guessing was unlimited).
{
  const env = freshEnv();
  const ipA = { 'CF-Connecting-IP': '203.0.113.7' }, ipB = { 'CF-Connecting-IP': '203.0.113.8' };
  for (let i = 0; i < 10; i++) await hit(env, '/api/settings', { headers: { ...ipA, Authorization: 'Bearer wrong-guess-' + i } });
  let r = await hit(env, '/api/settings', { headers: { ...ipA, Authorization: 'Bearer ' + SECRET } });
  check('after 10 wrong Bearer tries, even the right one is refused for a while', r.status === 401 || r.status === 429, 'status=' + r.status);
  const m = await hit(env, '/api/mcp', { method: 'POST', headers: { ...ipA, Authorization: 'Bearer ' + SECRET }, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  check('MCP is locked out the same way', m.status === 401 || m.status === 429, 'status=' + m.status);
  r = await hit(env, '/api/settings', { headers: { ...ipB, Authorization: 'Bearer ' + SECRET } });
  check('another address is unaffected', r.status === 200, 'status=' + r.status);
  r = await hit(env, '/api/login', { method: 'POST', headers: { ...ipA, Authorization: '' }, body: { password: SECRET } });
  check('the sign-in page shares the same limit', r.status === 429, 'status=' + r.status);
}

// A burst of alerts with email on: one email and one push per phone per run,
// every alert recorded, the car check still saved, nothing re-sent next run.
{
  const env = freshEnv();
  env.RESEND_API_KEY = 're_test';
  put(env, 'notify_email', 'me@example.com'); put(env, 'notify_from', 'Winslow <a@example.com>');
  put(env, 'vehicle_vin', 'XXXY00000P0000000');
  put(env, 'recalls_for', 'MODEL Y|2023'); put(env, 'recalls_json', '[]'); put(env, 'recalls_checked_ts', 0);
  nhtsa.results = Array.from({ length: 20 }, (_, i) => ({ NHTSACampaignNumber: '26V' + String(800 + i) + '000', ReportReceivedDate: '01/11/2026', Component: 'PART ' + i, Summary: 'S', Remedy: 'R', overTheAirUpdate: true }));
  const subtle = globalThis.crypto.subtle;
  for (let i = 0; i < 5; i++) {
    const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pub = Buffer.from(await subtle.exportKey('raw', kp.publicKey)).toString('base64url');
    await hit(env, '/api/push/subscribe', { method: 'POST', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/b-' + i, keys: { p256dh: pub, auth: 'AAAAAAAAAAAAAAAAAAAAAA' } } });
  }
  car.state = 'online'; put(env, 'poll_interval_minutes', 360); put(env, 'last_poll_ts', 0);
  const mails = () => calls.filter((u) => u.includes('api.resend.com')).length;
  let m0 = mails(); pushSvc.got = [];
  const w = await cron(env);
  const recallRows = env.DB.raw.prepare("SELECT COUNT(*) c FROM alerts WHERE type = 'recall'").get().c;
  check('20 new alerts at once: one email, one push per phone', mails() - m0 === 1 && pushSvc.got.length === 5, `emails=${mails() - m0} pushes=${pushSvc.got.length}`);
  check('every alert is recorded and the car check is still saved', recallRows === 20 && env.DB.raw.prepare('SELECT COUNT(*) c FROM snapshots').get().c >= 1 && w.used <= 50, `rows=${recallRows} used=${w.used} err=${w.err && w.err.message}`);
  check('they are marked as emailed', env.DB.raw.prepare("SELECT COUNT(*) c FROM alerts WHERE type = 'recall' AND emailed = 1").get().c === 20);
  m0 = mails(); put(env, 'recalls_checked_ts', 0); put(env, 'last_poll_ts', 0);
  await cron(env);
  check('the next run sends nothing again', mails() === m0, 'emails=' + (mails() - m0));
  nhtsa.results = [];
}

// The 3-day first-data window starts when Tesla is connected, not at deploy.
{
  const env = freshEnv();
  env.DB.raw.prepare('DELETE FROM tokens').run();           // deployed, Tesla not connected yet
  put(env, 'poll_interval_minutes', 360);
  await cron(env);
  check('before Tesla is connected, the first-data clock does not start', !setting(env, 'first_data_since'), setting(env, 'first_data_since'));
  put(env, 'first_data_since', Date.now() - 5 * 86400000);  // an old clock from a previous connection
  env.DB.raw.prepare('INSERT INTO tokens (id, access_token, refresh_token, expires_at) VALUES (1, ?, ?, ?)').run('AT', 'RT', Math.floor(Date.now() / 1000) + 3600);
  put(env, 'oauth_state', 'st8:' + Date.now()); put(env, 'auth_callback_last_ts', 0);
  const before = Date.now();
  await hit(env, '/auth/callback?code=abc&state=st8', { headers: { Authorization: '' } });
  const since = parseInt(setting(env, 'first_data_since') || '0', 10);
  check('connecting Tesla restarts the first-data clock', !since || since >= before, 'since=' + since);
}
// A forged callback can't wipe the owner's pending Tesla connection.
{
  const env = freshEnv();
  put(env, 'oauth_state', 'realstate:' + Date.now()); put(env, 'auth_callback_last_ts', 0);
  const r = await hit(env, '/auth/callback?code=x&state=forged', { headers: { Authorization: '' } });
  check('a wrong state is refused and the real one survives', r.status === 400 && /^realstate:/.test(setting(env, 'oauth_state') || ''), setting(env, 'oauth_state'));
}

// Daily alerts count local days: 7:30 pm and 8:30 pm the same New York
// evening fall on different UTC dates, but it's one evening, so one reminder.
{
  const RealDate = Date;
  let FIXED = RealDate.parse('2026-07-10T23:30:00Z');   // 7:30 pm EDT
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [FIXED])); } static now() { return FIXED; } }
  globalThis.Date = FakeDate;
  try {
    const env = freshEnv();
    put(env, 'timezone', 'America/New_York'); put(env, 'home_lat', '40.0'); put(env, 'home_lng', '-75.0');
    put(env, 'alert_plug_reminder', '1'); put(env, 'poll_interval_minutes', 360);
    car.state = 'online'; car.charging_state = 'Disconnected'; car.lat = 40.0; car.lng = -75.0; car.shift_state = 'P';
    const plugs = () => env.DB.raw.prepare("SELECT COUNT(*) c FROM alerts WHERE type = 'plug_reminder'").get().c;
    put(env, 'last_poll_ts', 0); await cron(env);
    const first = plugs();
    FIXED = RealDate.parse('2026-07-11T00:30:00Z');      // 8:30 pm EDT, same evening
    put(env, 'last_poll_ts', 0); await cron(env);
    check('one plug-in reminder per local evening (not per UTC day)', first === 1 && plugs() === 1, `first=${first} after=${plugs()}`);
  } finally { globalThis.Date = RealDate; }
}

// A $ pattern in a car name ($` $' $&) must not splice the page into itself.
{
  const env = freshEnv();
  env.DB.raw.prepare("INSERT INTO snapshots (ts, odometer, battery_level, state, vehicle_name) VALUES (?, 1000, 80, 'online', ?)").run(new Date().toISOString(), "My $` car $' $&");
  const r = await hit(env, '/dashboard');
  const n = (r.text.match(/window\.__INITIAL__ = /g) || []).length;
  check('a $ in the car name leaves the page intact', r.status === 200 && n === 1 && r.text.includes("My $` car $' $\\u0026") && (r.text.match(/<\/html>/gi) || []).length === 1, `initial=${n} len=${r.text.length}`);
}

// Setup's "your numbers" step is done once the wizard is finished or
// skipped, or for a car you own outright (no lease or loan to enter).
{
  const env = freshEnv();
  let r = await hit(env, '/api/setup-status');
  check('a fresh install: numbers step not done yet', r.json && r.json.settings_complete === false);
  put(env, 'setup_done', '1');
  r = await hit(env, '/api/setup-status');
  check('finishing or skipping the wizard completes it', r.json && r.json.settings_complete === true);
  const e2 = freshEnv(); put(e2, 'ownership_type', 'buy');
  r = await hit(e2, '/api/setup-status');
  check('a car you own outright needs no lease or loan', r.json && r.json.settings_complete === true);
}

// §40 v68: photos are served by URL, not inside every settings/status JSON.
{
  const env = freshEnv();
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  put(env, 'car_photo', 'data:image/png;base64,' + PNG);
  let r = await hit(env, '/api/settings');
  const u = r.json && r.json.car_photo;
  check('settings give the car photo as a URL', typeof u === 'string' && u.startsWith('/api/photo?k=car_photo&v='), String(u).slice(0, 60));
  check('settings JSON no longer carries the photo data', !r.text.includes(PNG), `len=${r.text.length}`);
  check('no photo set: empty string', r.json && r.json.profile_photo === '' && r.json.background_image === '');
  r = await hit(env, '/api/status');
  check('status gives the same photo URL', r.json && r.json.settings && r.json.settings.car_photo === u && !r.text.includes(PNG));
  const res = await worker.fetch(new Request('https://winslow.example.com' + u, { headers: AUTH }), env, { waitUntil() {} });
  const bytes = new Uint8Array(await res.arrayBuffer());
  check('the photo URL returns the image', res.status === 200 && res.headers.get('Content-Type') === 'image/png' && bytes.length === Buffer.from(PNG, 'base64').length && bytes[1] === 0x50, `status=${res.status} type=${res.headers.get('Content-Type')}`);
  check('the photo URL is cached privately', /private/.test(res.headers.get('Cache-Control') || ''));
  r = await hit(env, u, { headers: { Authorization: '' } });
  check('the photo URL needs sign-in', r.status === 401, `status=${r.status}`);
  r = await hit(env, '/api/photo?k=tesla_client_secret');
  check('only photo keys can be read', r.status === 404, `status=${r.status}`);
  put(env, 'tesla_client_secret', 'data:image/png;base64,' + PNG);
  r = await hit(env, '/api/photo?k=tesla_client_secret');
  check('even when another key holds image data', r.status === 404, `status=${r.status}`);
  r = await hit(env, '/api/settings', { method: 'POST', body: { car_photo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' } });
  check('an SVG photo is not stored', setting(env, 'car_photo') === 'data:image/png;base64,' + PNG);
  r = await hit(env, '/api/settings', { method: 'POST', body: { profile_photo: 'javascript:alert(1)' } });
  check('a non-image photo is not stored', !setting(env, 'profile_photo'));
  r = await hit(env, '/api/settings', { method: 'POST', body: { car_photo: '' } });
  check('an empty value still clears the photo', setting(env, 'car_photo') === '');
  r = await hit(env, '/api/settings');
  check('cleared photo: empty string', r.json && r.json.car_photo === '');
}

// §41 v68: weather and place lookups send a rounded location, are cached,
// and back off after a failure.
{
  const env = freshEnv();
  env.DB.raw.prepare("INSERT INTO snapshots (ts, odometer, latitude, longitude, state) VALUES (?, 1000, 40.123456, -75.654321, 'online')").run(new Date().toISOString());
  const before = calls.length;
  let r = await hit(env, '/api/weather');
  const out = calls.slice(before).filter((u) => /open-meteo|nominatim/.test(u));
  check('weather works', r.json && r.json.weather && r.json.weather.temp_f === 50 && r.json.place === 'Town, PA');
  check('outside lookups get a rounded location, not the exact spot', out.length === 2 && out.every((u) => u.includes('40.12') && u.includes('-75.65') && !u.includes('40.1234') && !u.includes('75.6543')), out.join(' | '));
  const b2 = calls.length;
  r = await hit(env, '/api/weather');
  check('a second load within minutes uses the cache', calls.slice(b2).filter((u) => /open-meteo|nominatim/.test(u)).length === 0 && r.json.weather && r.json.weather.temp_f === 50);
  // A failing weather service: one try, then a pause.
  put(env, 'weather_cache', '');
  const realFetch = globalThis.fetch; let meteo = 0;
  globalThis.fetch = async (input, init) => { const u = typeof input === 'string' ? input : input.url; if (u.includes('open-meteo')) { meteo++; return new Response('down', { status: 503 }); } return realFetch(input, init); };
  r = await hit(env, '/api/weather'); r = await hit(env, '/api/weather'); r = await hit(env, '/api/weather');
  globalThis.fetch = realFetch;
  check('a failing weather service is tried once, then left alone for a while', meteo === 1, `tries=${meteo}`);
  check('the page still gets an answer while it is down', r.status === 200 && r.json && 'weather' in r.json);
}

// §42 v68: manual and AI polls share a limit that holds after a failure;
// token refresh keeps the app's own scopes and re-reads after the lock;
// one alert is sent once even when two checks overlap; raw car data stays
// out of pages and AI answers.
{
  const env = freshEnv();
  env.DB.raw.prepare('DELETE FROM tokens').run();          // every poll fails: not connected
  let r = await hit(env, '/api/poll', { method: 'POST' });
  check('a failed Refresh is an honest error', r.status === 500, `status=${r.status}`);
  r = await hit(env, '/api/poll', { method: 'POST' });
  check('a second Refresh right after a failed one waits a minute', r.status === 429, `status=${r.status}`);
  const e2 = freshEnv(); e2.MCP_WRITE_ENABLED = '1'; car.state = 'online';
  const mcpPoll = () => hit(e2, '/api/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'poll_now', arguments: {} } } });
  await mcpPoll();
  r = await mcpPoll();
  check('an AI asking to poll twice in a minute is told to wait', /minute/i.test(r.text || ''), (r.text || '').slice(0, 120));
  r = await hit(e2, '/api/poll', { method: 'POST' });
  check('the AI poll and Refresh share the same limit', r.status === 429, `status=${r.status}`);
  r = await hit(e2, '/api/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_vehicle_status', arguments: {} } } });
  check('the AI gets no raw car data', r.status === 200 && !/\\"raw\\"|"raw"/.test(r.text || ''), (r.text || '').slice(0, 80));
  r = await hit(e2, '/api/status');
  check('status sends no raw car data', r.json && r.json.latest && !('raw' in r.json.latest));
  r = await hit(e2, '/dashboard');
  check('the page carries no raw car data', r.status === 200 && !/"raw":/.test(r.text || ''));
}
{
  // Token refresh: no fixed scope list (it would drop vehicle_cmds for
  // someone who turned commands on), and the token is re-read after
  // winning the lock, in case another check just rotated it.
  const env = freshEnv();
  env.DB.raw.prepare("UPDATE tokens SET access_token = 'OLDAT', refresh_token = 'OLD', expires_at = ?").run(Math.floor(Date.now() / 1000) - 10);
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    if (/token_refresh_lock/.test(sql) && /INSERT/.test(sql)) {
      // Another check finished refreshing just before this one got the lock.
      env.DB.raw.prepare("UPDATE tokens SET access_token = 'NEWAT', refresh_token = 'NEW', expires_at = ?").run(Math.floor(Date.now() / 1000) + 3600);
    }
    return realPrepare(sql);
  };
  const bodies = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => { const u = typeof input === 'string' ? input : input.url; if (u.includes('/oauth2/v3/token') && init && init.body) bodies.push(String(init.body)); return realFetch(input, init); };
  car.state = 'online';
  await pollNow(env);
  globalThis.fetch = realFetch; env.DB.prepare = realPrepare;
  check('a refresh that loses the race does not spend the old, rotated token', !bodies.some((b) => b.includes('refresh_token=OLD')), bodies.join(' | '));
  const e3 = freshEnv();
  e3.DB.raw.prepare("UPDATE tokens SET expires_at = ?").run(Math.floor(Date.now() / 1000) - 10);
  const b3 = []; globalThis.fetch = async (input, init) => { const u = typeof input === 'string' ? input : input.url; if (u.includes('/oauth2/v3/token') && init && init.body) b3.push(String(init.body)); return realFetch(input, init); };
  await pollNow(e3);
  globalThis.fetch = realFetch;
  check('a refresh keeps the scopes the person granted (no fixed list)', b3.length === 1 && !/(^|&)scope=/.test(b3[0]), b3.join(' | '));
}
{
  // Two checks at once that find the same new alerts: one email, one row each.
  const env = freshEnv();
  env.RESEND_API_KEY = 're_test';
  put(env, 'notify_email', 'me@example.com'); put(env, 'notify_from', 'Winslow <a@example.com>');
  put(env, 'vehicle_vin', 'XXXY00000P0000000');
  put(env, 'recalls_for', 'MODEL Y|2023'); put(env, 'recalls_json', '[]'); put(env, 'recalls_checked_ts', 0);
  nhtsa.results = Array.from({ length: 3 }, (_, i) => ({ NHTSACampaignNumber: '26V' + String(900 + i) + '000', ReportReceivedDate: '01/11/2026', Component: 'PART ' + i, Summary: 'S', Remedy: 'R', overTheAirUpdate: true }));
  const mails = () => calls.filter((u) => u.includes('api.resend.com')).length;
  const m0 = mails();
  budgetRuns = 2;
  const both = await Promise.all([cron(env), cron(env)]);
  budgetRuns = 1; if (both.some((x) => x.err)) console.log("cron errs:", both.map((x) => x.err && x.err.message));
  const rows = env.DB.raw.prepare("SELECT COUNT(*) c FROM alerts WHERE type = 'recall'").get().c;
  check('overlapping checks record each alert once', rows === 3, `rows=${rows}`);
  check('overlapping checks send one email', mails() - m0 === 1, `emails=${mails() - m0}`);
  nhtsa.results = [];
}

// §43 v69: a failed scheduled check backs off for an hour instead of
// retrying at every 15-minute tick; /api/history's day boundary.
{
  const env = freshEnv();
  put(env, 'poll_interval_minutes', 15); put(env, 'last_online_ts', Date.now() - 60000);
  const realFetch = globalThis.fetch; let tries = 0;
  globalThis.fetch = async (input, init) => { const u = typeof input === 'string' ? input : input.url; if (u.endsWith('/api/1/vehicles')) { tries++; return new Response('{"error":"down"}', { status: 503 }); } return realFetch(input, init); };
  await cron(env); await cron(env); await cron(env);
  globalThis.fetch = realFetch;
  check('a failing scheduled check is not retried at every tick', tries === 1, `tries=${tries}`);
  put(env, 'poll_fail_ts', Date.now() - 61 * 60000); car.state = 'asleep';
  const before = calls.filter((u) => u.endsWith('/api/1/vehicles')).length;
  await cron(env);
  check('it tries again after an hour', calls.filter((u) => u.endsWith('/api/1/vehicles')).length === before + 1);
}
{
  const env = freshEnv();
  const ins = env.DB.raw.prepare('INSERT INTO snapshots (ts, odometer) VALUES (?, ?)');
  const day = (d, h) => new Date(Date.now() - d * 86400000 + h * 3600000).toISOString();
  ins.run(day(2, 1), 1); ins.run(day(1, -1), 2); ins.run(day(0, -1), 3);
  const r = await hit(env, '/api/history?days=1');
  check('history?days=1 covers the last 24 hours only', Array.isArray(r.json) && r.json.length === 1 && r.json[0].odometer === 3, JSON.stringify(r.json && r.json.map((x) => x.odometer)));
}

// === 44. v73: security review hardening ======================================
{
  const env = freshEnv();
  put(env, 'tesla_client_id', 'cid-x'); put(env, 'tesla_client_secret', 'sec-x');
  // A cross-site page can make the owner's browser GET a URL with the cookie
  // (SameSite=Lax). That must not overwrite a sign-in already in progress.
  put(env, 'oauth_state', 'inprogress:' + Date.now());
  const g = await hit(env, '/api/auth-url');
  check('GET /api/auth-url changes nothing (405)', g.status === 405 && String(setting(env, 'oauth_state')).startsWith('inprogress:'), `status=${g.status} state=${setting(env, 'oauth_state')}`);
  const p = await hit(env, '/api/auth-url', { method: 'POST' });
  check('POST /api/auth-url starts the Tesla sign-in', p.status === 200 && p.json && /client_id=cid-x/.test(p.json.url) && !String(setting(env, 'oauth_state')).startsWith('inprogress:'), `status=${p.status}`);
  const x = await hit(env, '/api/auth-url', { method: 'POST', headers: { Authorization: '', Origin: 'https://evil.example' } });
  check('a cross-site POST to /api/auth-url is refused (403)', x.status === 403, `status=${x.status}`);
  const page = await hit(env, '/dashboard');
  const csp = page.headers ? page.headers.get('content-security-policy') : '';
  check('CSP allows only the pinned Leaflet folder on unpkg', /script-src [^;]*https:\/\/unpkg\.com\/leaflet@1\.9\.4\//.test(csp || '') && !/https:\/\/unpkg\.com[ ;]/.test((csp || '') + ';'), csp);
}

{
  // The plain address opens the dashboard, so people can share a short link.
  const env = freshEnv();
  const r = await hit(env, '/', { headers: { Authorization: '' } });
  check('the plain address redirects to /dashboard', r.status === 302 && /\/dashboard$/.test(r.headers.get('location') || ''), `status=${r.status} location=${r.headers && r.headers.get('location')}`);
}

// === 45. v74: newcomer polish from the test copy ==============================
{
  // Connected but no data yet: now the sleeping-car hint is right.
  const env = freshEnv();
  const r = await hit(env, '/api/setup-check');
  const by = Object.fromEntries(((r.json && r.json.checks) || []).map((c) => [c.id, c]));
  check('once connected, no data says the car is probably asleep', by.data && by.data.ok === false && !by.data.waiting && /Tesla app/.test(by.data.detail), JSON.stringify(by.data));
  const login = await worker.fetch(new Request('https://winslow.example.com/dashboard'), env, { waitUntil() {} });
  const html = await login.text();
  check('sign-in page says which password and how to reset it', /chose when you deployed/.test(html) && /Variables and Secrets/.test(html), html.slice(0, 120));
  check('sign-in button uses the blue accent, not warning red', !/button\{[^}]*#e82127/.test(html) && /button\{[^}]*#5b8def/.test(html));
}

// === 46. v75: a padded "maskable" icon for Android home screens ===============
{
  const env = freshEnv();
  const m = await hit(env, '/api/manifest.json', { headers: { Authorization: '' } });
  const icons = (m.json && m.json.icons) || [];
  const mask = icons.find((i) => /maskable/.test(i.purpose || ''));
  check('manifest offers a maskable icon and keeps the plain one', !!mask && icons.some((i) => i.purpose === 'any'), JSON.stringify(icons));
  const r = await worker.fetch(new Request('https://winslow.example.com' + (mask ? mask.src : '/api/icon-maskable.png')), env, { waitUntil() {} });
  const b = new Uint8Array(await r.arrayBuffer());
  check('the maskable icon is a 512x512 PNG', r.status === 200 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) === 512, `status=${r.status}`);
  // The icons embedded in worker.js must be the PNG files in the repo (rendered from icon.svg).
  for (const [route, file] of [['/api/icon.png', 'icon.png'], ['/api/icon-maskable.png', 'icon-maskable.png']]) {
    const res = await worker.fetch(new Request('https://winslow.example.com' + route), env, { waitUntil() {} });
    const served = Buffer.from(await res.arrayBuffer());
    check(`${route} serves the current ${file}`, served.equals(readFileSync(new URL('../' + file, import.meta.url))), `served ${served.length} bytes`);
  }
}

// === 47. v76: icon URLs carry the version, so phones fetch a new icon after an update ===
{
  const env = freshEnv();
  const page = await hit(env, '/dashboard');
  const v = (worker.fetch && (await (await worker.fetch(new Request('https://winslow.example.com/api/health'), env, { waitUntil() {} })).json()).v);
  check('dashboard icon links carry ?v=<version>', new RegExp('href="/api/icon\\.png\\?v=' + v + '"').test(page.text || '') && !/href="\/api\/icon\.png"/.test(page.text || ''), `v=${v}`);
  const m = await hit(env, '/api/manifest.json', { headers: { Authorization: '' } });
  const srcs = ((m.json && m.json.icons) || []).map((i) => i.src);
  check('manifest icon URLs carry ?v=<version>', srcs.length > 0 && srcs.every((s) => s.endsWith('?v=' + v)), JSON.stringify(srcs));
  const r = await worker.fetch(new Request('https://winslow.example.com/api/icon.png?v=' + v), env, { waitUntil() {} });
  check('a versioned icon URL still serves the icon', r.status === 200 && (r.headers.get('content-type') || '').startsWith('image/png'));
}

// === 48. v77: Android details: a see-through notification badge, a manifest id ===
{
  const env = freshEnv();
  const sw = await (await worker.fetch(new Request('https://winslow.example.com/api/sw.js'), env, { waitUntil() {} })).text();
  const badge = (sw.match(/badge:\s*"([^"]+)"/) || [])[1] || '';
  check('push notifications use a separate badge image, not the full-colour app icon', badge && !/\/api\/icon\.png/.test(badge), badge);
  const r = await worker.fetch(new Request('https://winslow.example.com' + (badge || '/api/badge.png')), env, { waitUntil() {} });
  const b = new Uint8Array(await r.arrayBuffer());
  // PNG colour type 6 = RGBA: Android draws the status-bar badge from its alpha channel.
  check('the badge is a PNG with transparency', r.status === 200 && b[1] === 0x50 && b[25] === 6, `status=${r.status} colortype=${b[25]}`);
  check('/api/badge.png serves the current badge.png', Buffer.from(b).equals(readFileSync(new URL('../badge.png', import.meta.url))));
  const m = await hit(env, '/api/manifest.json', { headers: { Authorization: '' } });
  check('the manifest names a stable app id', m.json && m.json.id === '/dashboard', JSON.stringify(m.json && m.json.id));
}

// The hero offers to add your own car photo, and an uploaded photo is marked
// so nothing replaces it.
{
  const html = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  // The default car is tinted to the paint colour Tesla reports.
  const code = (html.match(/<script id="carArt">([\s\S]*?)<\/script>/) || [])[1];
  check('the dashboard has the car tint script', !!code);
  if (code) {
    const img = { attrs: {}, src: 'data:image/webp;base64,BASE', getAttribute(k) { return this.attrs[k] ?? null; }, setAttribute(k, v) { this.attrs[k] = String(v); } };
    const win = {};
    new Function('window', 'document', 'Image', code)(win, { getElementById: id => (id === 'heroCar' ? img : null) }, function () {});
    for (const [name, hex] of [['PearlWhite', '#e9eaec'], ['SolidBlack', '#2a2d33'], ['DeepBlue', '#1f3d73'], ['UltraRed', '#a8141c'], ['MidnightCherryRed', '#5a1420'], ['MidnightSilver', '#5c5f66'], ['QuicksilverMetallic', '#8e9399'], ['Stealth Grey', '#4f535a'], ['GlacierBlue', '#7f9fb8']]) {
      check(`${name} paints the car ${hex}`, win.winslowPaintHex(name) === hex, String(win.winslowPaintHex(name)));
    }
    check('an unknown paint keeps the drawing as it is', win.winslowPaintHex('SomethingNew') === null && win.winslowPaintHex('') === null);
    img.setAttribute('data-photo', '1'); img.src = 'data:image/jpeg;base64,MINE';
    win.winslowPaintCar('UltraRed');
    check("the user's own photo is never repainted", img.src === 'data:image/jpeg;base64,MINE' && img.getAttribute('data-paint') === null);
  }
  check('the hero offers "Add a photo of your car"', /<a[^>]*id="heroAddPhoto"[^>]*href="#carPhotoInput"[^>]*>Add a photo of your car</.test(html));
  check('an uploaded photo marks the hero as a photo', /setAttribute\("data-photo", "1"\)/.test(html));
}

console.log(`\npeak subrequests in one invocation: ${peak} (limit ${LIMIT})`);
console.log(FAILS === 0 ? '== ALL PASS ==' : `== ${FAILS} FAILURE(S) ==`);
process.exit(FAILS);
