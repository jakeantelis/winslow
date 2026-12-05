// Winslow live demo: runs the real Worker code in the browser, on an
// in-memory SQLite database (sql.js) filled with a made-up car.
// build.mjs puts this file after the Worker code inside one script, so
// __WORKER and WINSLOW_VERSION are in scope. The Worker's outside calls (Tesla, weather,
// recalls, the update check) are answered locally. The page still loads the
// map library from unpkg and map tiles from OpenStreetMap, as a real install does.
/* global __WORKER, WINSLOW_VERSION, initSqlJs, __DEMO_BASE */
(function () {
  "use strict";
  var BASE = __DEMO_BASE;
  var SECRET = "demo-only-password-not-a-real-secret";
  var STORE = "winslow-demo-db-v" + WINSLOW_VERSION;
  var realFetch = window.fetch.bind(window);

  // --- Small browser gaps (older Safari) ---------------------------------
  if (typeof Response.json !== "function") {
    Response.json = function (data, init) {
      init = init || {};
      var h = new Headers(init.headers || {});
      if (!h.has("Content-Type")) h.set("Content-Type", "application/json");
      return new Response(JSON.stringify(data), { status: init.status || 200, headers: h });
    };
  }
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout !== "function") {
    AbortSignal.timeout = function () { return new AbortController().signal; };
  }

  // --- Made-up data -------------------------------------------------------
  // Deterministic random numbers, so every visitor sees the same car.
  var seed = 20261202;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  function between(a, b) { return a + (b - a) * rnd(); }
  function r2(x) { return Math.round(x * 100) / 100; }
  function r1(x) { return Math.round(x * 10) / 10; }

  var HOME = [39.7392, -104.9903];          // a generic downtown Denver spot
  var WORK = [39.6517, -104.9177];
  var SHOPS = [[39.7146, -104.9561], [39.7605, -104.9808], [39.6911, -104.9409], [39.7284, -105.0212]];
  var TRIPS_AWAY = [
    { name: "Vail", to: [39.6403, -106.3742], miles: 98, sc: [39.6290, -106.0700], scName: "Silverthorne, CO" },
    { name: "Colorado Springs", to: [38.8339, -104.8214], miles: 70, sc: [39.3722, -104.8561], scName: "Castle Rock, CO" },
    { name: "Fort Collins", to: [40.5853, -105.0844], miles: 65, sc: [40.1672, -105.1019], scName: "Longmont, CO" },
  ];
  var BATTERY_KWH = 75;
  var HOME_RATE = 0.14, SC_RATE = 0.45;

  function seedDb(db, now, pem) {
    var DAY = 86400000;
    var TZ_OFF = 7 * 3600000; // Denver, winter (UTC-7)
    var todayLocal = Math.floor((now - TZ_OFF) / DAY) * DAY + TZ_OFF; // local midnight, in UTC ms
    var iso = function (ms) { return new Date(ms).toISOString(); };
    var at = function (day, h, m) { return todayLocal + day * DAY + h * 3600000 + (m || 0) * 60000; };
    var DAYS = 120;
    var odo = 9862.4, level = 78;
    var trips = [], charges = [], snaps = [];
    var version = function (ms) {
      var d = (now - ms) / DAY;
      return d > 75 ? "2026.26.6" : d > 30 ? "2026.32.7" : "2026.38.4";
    };
    var tires = function (ms) {
      var cold = (now - ms) / DAY < 50 ? -1.2 : 0; // colder weeks read a little lower
      // The rear left tire has been slowly losing air for the last 12 days,
      // so Winslow's own checks flag a slow leak and a low tire.
      var ago = (now - ms) / DAY, leak = ago < 12 ? (12 - ago) / 12 * 3.6 : 0;
      return [r1(42.4 + cold + between(-0.3, 0.3)), r1(42.3 + cold + between(-0.3, 0.3)), r1(42.1 + cold - leak + between(-0.2, 0.2)), r1(42.0 + cold + between(-0.3, 0.3))];
    };
    var whPerMi = function (ms) { return (now - ms) / DAY < 50 ? between(300, 345) : between(245, 285); };
    var outside = function (ms) { var d = (now - ms) / DAY; return r1(d > 70 ? between(14, 26) : d > 35 ? between(4, 15) : between(-6, 7)); };
    function snap(ms, lat, lng, state, extra) {
      var t = tires(ms);
      snaps.push(Object.assign({
        ts: iso(ms), odometer: r1(odo), battery_level: Math.round(level), battery_range: r1(level / 100 * (310 + 4 * Math.min(1, (now - ms) / (120 * DAY)) + between(-0.8, 0.8))),
        charging_state: "Disconnected", charge_rate: 0, charge_energy_added: 0, latitude: lat, longitude: lng,
        state: state || "online", vin: "DEMO0000000000000", exterior_color: "MidnightSilver", car_version: version(ms),
        vehicle_name: "Winslow", tpms_fl: t[0], tpms_fr: t[1], tpms_rl: t[2], tpms_rr: t[3], locked: 1, sentry_mode: 0,
        inside_temp: r1(between(17, 22)), outside_temp: outside(ms), time_to_full_charge: 0, software_update_status: "",
      }, extra || {}));
    }
    function drive(start, from, to, miles, tag) {
      if (start > now - 20 * 60000) return null;
      var mins = Math.round(miles / between(28, 42) * 60 + between(4, 10));
      var end = start + mins * 60000;
      var wh = whPerMi(start), kwh = miles * wh / 1000;
      var startOdo = odo;
      odo += miles; level = Math.max(5, level - kwh / BATTERY_KWH * 100);
      trips.push({ start_ts: iso(start), end_ts: iso(end), distance_mi: r2(miles), start_odo: r1(startOdo), end_odo: r1(odo),
        start_lat: from[0], start_lng: from[1], end_lat: to[0], end_lng: to[1], duration_min: mins, energy_kwh: r2(kwh), avg_wh_mi: Math.round(wh), tag: tag });
      snap(end, to[0], to[1], "online");
      return end;
    }
    function charge(start, where, target, kind) {
      if (start > now - 20 * 60000) return null;
      var from = level, kwh = (target - from) / 100 * BATTERY_KWH;
      if (kwh <= 1) return start;
      var rate = kind === "supercharger" ? between(120, 170) : 11;
      var end = start + kwh / (kind === "supercharger" ? rate * 0.7 : rate) * 3600000;
      snap(start + 5 * 60000, where[0], where[1], "online", { charging_state: "Charging", charge_rate: Math.round(rate), charge_energy_added: r2(kwh * 0.1), time_to_full_charge: r2((end - start) / 3600000) });
      level = target;
      var cost = r2(kwh * (kind === "supercharger" ? SC_RATE : HOME_RATE));
      charges.push({ start_ts: iso(start), end_ts: iso(end), location: where[0] + "," + where[1], energy_kwh: r2(kwh), cost: cost, start_level: Math.round(from), end_level: Math.round(target), kind: kind });
      snap(end, where[0], where[1], "online", { charging_state: "Complete", charge_energy_added: r2(kwh) });
      return end;
    }
    var awayIdx = 0;
    for (var d = -DAYS; d <= 0; d++) {
      var weekday = new Date(todayLocal + d * DAY + 12 * 3600000).getUTCDay();
      var isWeekend = weekday === 0 || weekday === 6;
      if (!isWeekend) {
        var commute = between(13.6, 15.1);
        drive(at(d, 7, Math.floor(between(30, 55))), HOME, WORK, commute, "commute");
        drive(at(d, 17, Math.floor(between(5, 50))), WORK, HOME, commute + between(-0.4, 0.6), "commute");
        if (rnd() < 0.18) { var w = between(9, 14); drive(at(d, 12, 10), WORK, SHOPS[3], w, "work"); drive(at(d, 13, 20), SHOPS[3], WORK, w, "work"); }
        if (rnd() < 0.35) { var s = SHOPS[Math.floor(rnd() * 3)], m = between(2.5, 6.5); drive(at(d, 18, 40), HOME, s, m, "errands"); drive(at(d, 19, 25), s, HOME, m, "errands"); }
      } else if (weekday === 6 && d % 21 === 0 && d < -2) {
        var t = TRIPS_AWAY[awayIdx++ % TRIPS_AWAY.length];
        var leg = t.miles * 0.62;
        drive(at(d, 8, 30), HOME, t.sc, leg, "road trip");
        charge(at(d, 10, 5), t.sc, Math.min(85, level + 30), "supercharger");
        drive(at(d, 10, 40), t.sc, t.to, t.miles - leg, "road trip");
        drive(at(d, 13, 15), t.to, t.to, between(4, 9), "road trip");
        drive(at(d + 1, 15, 0), t.to, t.sc, t.miles - leg, "road trip");
        if (level < 45) charge(at(d + 1, 16, 50), t.sc, 70, "supercharger");
        drive(at(d + 1, 17, 30), t.sc, HOME, leg, "road trip");
      } else {
        var n = 1 + Math.floor(rnd() * 3);
        for (var i = 0; i < n; i++) { var s2 = SHOPS[Math.floor(rnd() * SHOPS.length)], m2 = between(2, 9); drive(at(d, 10 + i * 3, 15), HOME, s2, m2, rnd() < 0.8 ? "errands" : ""); drive(at(d, 11 + i * 3, 20), s2, HOME, m2, rnd() < 0.8 ? "errands" : ""); }
      }
      // The night before a road trip, charge to 90% (once, so two sessions
      // never start at the same minute).
      var tripTomorrow = weekday === 5 && (d + 1) % 21 === 0 && d + 1 < -2;
      if (tripTomorrow && level < 85) charge(at(d, 22, 0), HOME, 90, "home");
      else if (level < 62) charge(at(d, 22, 0), HOME, 80, "home");
      else if (d !== 0) snap(at(d, 23, 30), HOME[0], HOME[1], "online");
    }
    // Right now: parked where the last drive ended, checked a few minutes ago.
    var lastTrip = trips[trips.length - 1];
    snap(now - 9 * 60000, lastTrip.end_lat, lastTrip.end_lng, "online", { inside_temp: 15.5 });

    var run = function (sql, args) { db.run(sql, args || []); };
    run("BEGIN");
    snaps.forEach(function (s) {
      run("INSERT INTO snapshots (ts, odometer, battery_level, battery_range, charging_state, charge_rate, charge_energy_added, latitude, longitude, state, vin, exterior_color, car_version, vehicle_name, tpms_fl, tpms_fr, tpms_rl, tpms_rr, locked, sentry_mode, inside_temp, outside_temp, time_to_full_charge, software_update_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [s.ts, s.odometer, s.battery_level, s.battery_range, s.charging_state, s.charge_rate, s.charge_energy_added, s.latitude, s.longitude, s.state, s.vin, s.exterior_color, s.car_version, s.vehicle_name, s.tpms_fl, s.tpms_fr, s.tpms_rl, s.tpms_rr, s.locked, s.sentry_mode, s.inside_temp, s.outside_temp, s.time_to_full_charge, s.software_update_status]);
    });
    trips.forEach(function (t) {
      run("INSERT INTO trips (start_ts, end_ts, distance_mi, start_odo, end_odo, start_lat, start_lng, end_lat, end_lng, duration_min, energy_kwh, avg_wh_mi) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        [t.start_ts, t.end_ts, t.distance_mi, t.start_odo, t.end_odo, t.start_lat, t.start_lng, t.end_lat, t.end_lng, t.duration_min, t.energy_kwh, t.avg_wh_mi]);
      if (t.tag) run("INSERT INTO trip_tags (trip_id, tag) VALUES (last_insert_rowid(), ?)", [t.tag]);
    });
    charges.forEach(function (c) {
      run("INSERT INTO charges (start_ts, end_ts, location, energy_kwh, cost, cost_estimated, start_level, end_level, kind) VALUES (?,?,?,?,?,1,?,?,?)",
        [c.start_ts, c.end_ts, c.location, c.energy_kwh, c.cost, c.start_level, c.end_level, c.kind]);
    });
    var dayIso = function (n) { return iso(todayLocal + n * DAY).slice(0, 10); };
    [[-96, "wash", "Car wash, monthly plan", 19.99], [-66, "wash", "Car wash, monthly plan", 19.99], [-36, "wash", "Car wash, monthly plan", 19.99], [-6, "wash", "Car wash, monthly plan", 19.99],
     [-88, "tolls", "E-470 tolls", 14.60], [-47, "tolls", "E-470 tolls", 9.85], [-12, "tolls", "E-470 tolls", 11.20],
     [-58, "tires", "Winter tire swap", 120.00], [-23, "accessories", "All-weather floor mats", 89.00], [-74, "parking", "Airport parking", 64.00]]
      .forEach(function (c) { run("INSERT INTO costs (date, category, description, amount) VALUES (?,?,?,?)", [dayIso(c[0]), c[1], c[2], c[3]]); });
    run("INSERT INTO service_visits (visit_id, completed_at, description, cost, odometer) VALUES (?,?,?,?,?)", ["demo-1", iso(at(-58, 11, 0)), "Tire rotation, winter tire install", 0, 11204]);
    run("INSERT INTO service_visits (visit_id, completed_at, description, cost, odometer) VALUES (?,?,?,?,?)", ["demo-2", iso(at(-112, 9, 30)), "Cabin air filter replacement", 0, 9930]);
    [["charge_done", "Charging complete: 80% (Home)", "info", at(-1, 23, 40)],
     ["sentry", "Sentry Mode has been on for 2 hours", "warning", at(-9, 14, 0)],
     ["plug_reminder", "Battery is 41% and the car isn't plugged in", "info", at(-17, 21, 0)]]
      .forEach(function (a, i) { run("INSERT INTO alerts (type, message, severity, dedup_key, created_at, emailed) VALUES (?,?,?,?,?,0)", [a[0], a[1], a[2], "demo-" + i, iso(a[3])]); });
    run("INSERT INTO tokens (id, access_token, refresh_token, expires_at) VALUES (1, 'demo', 'demo', ?)", [Math.floor(now / 1000) + 10 * 365 * 86400]);
    var leaseStart = new Date(now - 425 * DAY).toISOString().slice(0, 10);
    var leaseEnd = new Date(new Date(leaseStart + "T12:00:00Z").getTime() + 1095 * DAY).toISOString().slice(0, 10);
    var month = new Date(now).toISOString().slice(0, 7);
    var settings = {
      owner_name: "Winslow", vehicle_display_name: "Winslow", vehicle_vin: "DEMO0000000000000", timezone: "America/Denver",
      home_lat: String(HOME[0]), home_lng: String(HOME[1]), home_rate: String(HOME_RATE), supercharger_rate: String(SC_RATE),
      ownership_type: "lease", lease_start: leaseStart, lease_end: leaseEnd, lease_term_months: "36",
      allowance_miles_per_year: "12000", overage_fee_per_mile: "0.25", monthly_payment: "549", down_payment: "2995",
      residual_value: "31480", disposition_fee: "395", odo_at_lease_start: "15", odo_jan1: "1980", insurance_monthly: "168",
      in_service_date: leaseStart, insurance_renewal: dayIso(23), registration_renewal: dayIso(71), last_tire_rotation_odo: "11204",
      recall_model: "Model Y", recall_year: "2025", battery_kwh: String(BATTERY_KWH), epa_range_mi: "320", mileage_rate: "0.70",
      setup_done: "1", background_preset: "mountains", partner_registered: "1", tesla_client_id: "demo-client-id",
      tesla_client_secret: "demo", tesla_public_key: pem, poll_interval_minutes: "30", fleet_base: "https://fleet-api.prd.na.vn.cloud.tesla.com",
      last_poll_ts: iso(now - 9 * 60000), last_online_ts: iso(now - 9 * 60000),
    };
    settings["api_calls_" + month] = "38";
    Object.keys(settings).forEach(function (k) { run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [k, settings[k]]); });
    run("COMMIT");
  }

  async function makePem() {
    try {
      var kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      var der = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey));
      var b64 = btoa(String.fromCharCode.apply(null, der));
      return "-----BEGIN PUBLIC KEY-----\n" + b64.match(/.{1,64}/g).join("\n") + "\n-----END PUBLIC KEY-----\n";
    } catch (e) { return ""; }
  }

  // --- D1 over sql.js -----------------------------------------------------
  function makeD1(db, onWrite) {
    var norm = function (v) { return typeof v === "boolean" ? (v ? 1 : 0) : v === undefined ? null : v; };
    function rows(sql, args) {
      var st = db.prepare(sql); var out = [];
      try { st.bind(args.map(norm)); while (st.step()) out.push(st.getAsObject()); } finally { st.free(); }
      return out;
    }
    function exec(sql, args, mode) {
      if (mode === "first") { var r = rows(sql, args); return r.length ? r[0] : null; }
      if (mode === "all") return { results: rows(sql, args), success: true, meta: {} };
      db.run(sql, args.map(norm));
      var id = db.exec("SELECT last_insert_rowid() AS id, changes() AS n")[0].values[0];
      if (!/^\s*select/i.test(sql)) onWrite();
      return { success: true, meta: { last_row_id: id[0], changes: id[1] } };
    }
    function stmt(sql, args) {
      args = args || [];
      return {
        sql: sql, args: args,
        bind: function () { return stmt(sql, Array.prototype.slice.call(arguments)); },
        first: async function (col) { var r = exec(sql, args, "first"); return col && r ? r[col] : r; },
        all: async function () { return exec(sql, args, "all"); },
        run: async function () { return exec(sql, args, "run"); },
        _exec: function (m) { return exec(sql, args, m); },
      };
    }
    return {
      prepare: function (sql) { return stmt(sql); },
      batch: async function (list) {
        db.run("BEGIN");
        try {
          var out = list.map(function (s) { return /^\s*select/i.test(s.sql) ? s._exec("all") : s._exec("run"); });
          db.run("COMMIT"); return out;
        } catch (e) { db.run("ROLLBACK"); throw e; }
      },
      exec: async function (sql) { db.exec(sql); onWrite(); return { count: 1 }; },
    };
  }

  // --- Outside services, answered locally ----------------------------------
  function json(o, status) { return new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json" } }); }
  function outside(url) {
    var u = String(url);
    if (u.indexOf("/oauth2/v3/token") >= 0) return json({ access_token: "demo", refresh_token: "demo", expires_in: 28800 });
    if (/\/api\/1\/vehicles$/.test(u)) return json({ response: [{ id: 1, vin: "DEMO0000000000000", display_name: "Winslow", state: "asleep" }] });
    if (u.indexOf("/nearby_charging_sites") >= 0) return json({ response: {
      superchargers: [
        { name: "Denver, CO - Colfax Avenue", distance_miles: 1.4, available_stalls: 9, total_stalls: 12, location: { lat: 39.7402, long: -104.9626 } },
        { name: "Denver, CO - Cherry Creek", distance_miles: 3.2, available_stalls: 4, total_stalls: 8, location: { lat: 39.7181, long: -104.9531 } },
        { name: "Lakewood, CO", distance_miles: 6.8, available_stalls: 14, total_stalls: 16, location: { lat: 39.7105, long: -105.0815 } },
      ],
      destination_charging: [{ name: "Union Station Garage", distance_miles: 1.1, location: { lat: 39.7527, long: -105.0002 } }] } });
    if (u.indexOf("/release_notes") >= 0) return json({ response: { version: "2026.38.4", release_notes: [
      { title: "Dashcam Viewer", description: "Browse and play back Dashcam and Sentry clips by date and time." },
      { title: "Charging Stats", description: "See home and Supercharger energy use by month." } ] } });
    if (u.indexOf("/service_history") >= 0) return json({ response: [] });
    if (u.indexOf("/vehicle_data") >= 0) return json({ error: "vehicle unavailable: asleep" }, 408);
    if (u.indexOf("raw.githubusercontent.com") >= 0) return new Response("# Changelog\n\n## v" + WINSLOW_VERSION + "\n", { status: 200 });
    if (u.indexOf("api.nhtsa.gov") >= 0) {
      var d = new Date(Date.now() - 19 * 86400000);
      var mdY = String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear();
      return json({ Count: 1, Message: "Results returned successfully", results: [{
        NHTSACampaignNumber: "DEMO-EXAMPLE", ReportReceivedDate: mdY, Component: "DEMO EXAMPLE: NOT A REAL RECALL",
        Summary: "This made-up recall shows how Winslow lists recalls for your model and year, newest first, with an email or phone alert when a new one appears.",
        Remedy: "A real recall says here whether it's a software update or a service visit, and links to NHTSA's VIN lookup.",
        overTheAirUpdate: true, parkIt: false, parkOutSide: false }] });
    }
    if (u.indexOf("nominatim.openstreetmap.org") >= 0) return json({ address: { city: "Denver", state: "Colorado" } });
    if (u.indexOf("api.open-meteo.com") >= 0) return json({ current: { time: new Date().toISOString().slice(0, 16), temperature_2m: 41, weather_code: 2, wind_speed_10m: 7 } });
    return json({ error: "Not available in the demo." }, 503);
  }

  // Things a demo can't do, with a plain answer instead of an error page.
  var NOT_IN_DEMO = {
    "/api/auth-url": "Connecting a Tesla account isn't part of the demo. Set up your own copy to connect yours.",
    "/api/command": "The demo has no real car to send commands to.",
    "/api/push/subscribe": "Phone notifications aren't part of the demo.",
    "/api/push/test": "Phone notifications aren't part of the demo.",
    "/api/register-partner": "Not part of the demo.",
    "/api/logout": "You're in the demo, so there's nothing to sign out of.",
    "/api/logout-all": "You're in the demo, so there's nothing to sign out of.",
  };

  var engine = null;
  var ready = (async function () {
    var SQL = await initSqlJs({ locateFile: function (f) { return BASE + f; } });
    var saved = null;
    try { saved = sessionStorage.getItem(STORE); } catch (e) { saved = null; }
    var db;
    if (saved) {
      try { db = new SQL.Database(Uint8Array.from(atob(saved), function (c) { return c.charCodeAt(0); })); } catch (e) { db = null; }
    }
    if (!db) {
      db = new SQL.Database();
      var pem = await makePem();
      var env0 = { DB: makeD1(db, function () {}), DASHBOARD_SECRET: SECRET };
      // Let the Worker create its own tables, exactly as on a real first run.
      await __WORKER.fetch(new Request(location.origin + "/api/health"), env0, { waitUntil: function () {} });
      await __WORKER.fetch(new Request(location.origin + "/api/setup-status", { headers: { Authorization: "Bearer " + SECRET } }), env0, { waitUntil: function () {} });
      seedDb(db, Date.now(), pem);
      // Run Winslow's own daily job once, so the slow-leak check, renewal
      // reminders and recall check raise their alerts the same way they
      // would on a real car.
      var jobs = [];
      try { await __WORKER.scheduled({ cron: "*/15 * * * *", scheduledTime: Date.now() }, env0, { waitUntil: function (p) { jobs.push(Promise.resolve(p).catch(function () {})); } }); } catch (e) { /* the demo still works without its alerts */ }
      await Promise.all(jobs);
    }
    var saveTimer = null;
    function save() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        try {
          var bytes = db.export(), s = "";
          for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          sessionStorage.setItem(STORE, btoa(s));
        } catch (e) { /* storage full or blocked: the demo still works, it just won't survive a reload */ }
      }, 400);
    }
    engine = { env: { DB: makeD1(db, save), DASHBOARD_SECRET: SECRET } };
    save();
  })();

  async function callWorker(input, init, url) {
    await ready;
    init = init || {};
    var method = (init.method || (input && input.method) || "GET").toUpperCase();
    if (NOT_IN_DEMO[url.pathname] && method !== "GET" || url.pathname === "/api/auth-url") return json({ ok: false, error: NOT_IN_DEMO[url.pathname] }, 403);
    var headers = new Headers(init.headers || (input && input.headers) || {});
    headers.set("Authorization", "Bearer " + SECRET);
    var req = new Request(url.toString(), { method: method, headers: headers, body: method === "GET" || method === "HEAD" ? undefined : init.body });
    var waits = [];
    var res = await __WORKER.fetch(req, engine.env, { waitUntil: function (p) { waits.push(Promise.resolve(p).catch(function () {})); } });
    return res;
  }

  window.fetch = function (input, init) {
    var url;
    try { url = new URL(typeof input === "string" ? input : input.url, location.href); } catch (e) { return realFetch(input, init); }
    if (url.origin === location.origin && url.pathname.indexOf("/api/") === 0) return callWorker(input, init, url);
    if (url.origin === location.origin) return realFetch(input, init);
    return Promise.resolve(outside(url));
  };

  // The demo installs nothing: no service worker, no push.
  if (navigator.serviceWorker) {
    try { navigator.serviceWorker.register = function () { return Promise.reject(new Error("Not in the demo")); }; } catch (e) { /* read-only in some browsers */ }
  }

  window.winslowDemoReset = function () {
    try { sessionStorage.removeItem(STORE); } catch (e) { /* ignore */ }
    location.reload();
  };
})();
