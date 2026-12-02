-- Winslow D1 schema. (A self-hosted tracker for your Tesla, via the Tesla Fleet API.)
-- Snapshots are one row per poll while the car is online.
-- Trips and charges are derived from snapshot transitions.

CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  odometer REAL,
  battery_level INTEGER,
  battery_range REAL,
  charging_state TEXT,
  charge_rate REAL,
  charge_energy_added REAL,
  latitude REAL,
  longitude REAL,
  state TEXT,
  raw TEXT,
  vin TEXT,
  exterior_color TEXT,
  car_version TEXT,
  vehicle_name TEXT,
  tpms_fl REAL,
  tpms_fr REAL,
  tpms_rl REAL,
  tpms_rr REAL,
  locked INTEGER,
  sentry_mode INTEGER,
  inside_temp REAL,
  outside_temp REAL,
  time_to_full_charge REAL,
  software_update_status TEXT
);

CREATE TABLE IF NOT EXISTS service_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visit_id TEXT UNIQUE,
  completed_at TEXT,
  description TEXT,
  cost REAL,
  odometer REAL
);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  start_ts TEXT NOT NULL UNIQUE,
  end_ts TEXT,
  distance_mi REAL,
  start_odo REAL,
  end_odo REAL,
  start_lat REAL,
  start_lng REAL,
  end_lat REAL,
  end_lng REAL,
  duration_min REAL,
  energy_kwh REAL,
  avg_wh_mi REAL
);

CREATE TABLE IF NOT EXISTS charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  start_ts TEXT NOT NULL UNIQUE,
  end_ts TEXT,
  location TEXT,
  energy_kwh REAL,
  cost REAL,
  cost_estimated INTEGER DEFAULT 1,
  start_level INTEGER,
  end_level INTEGER,
  kind TEXT
);

-- Single-row token store (id always 1). Refresh tokens rotate; the worker
-- persists the newest pair here.
CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  access_token TEXT,
  refresh_token TEXT,
  expires_at INTEGER
);

-- Lease + pricing settings. The dashboard edits these; the worker reads them.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_snapshots_ts ON snapshots(ts);

-- Alerts: one row per alert sent (or recorded). Dedup key is
-- (type, dedup_key) — e.g. ("tire_low", "2026-11-27") so the same
-- alert fires at most once a day per condition.
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning',
  dedup_key TEXT,
  created_at TEXT NOT NULL,
  emailed INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_alerts_type_dedup ON alerts(type, dedup_key);
-- One row per (type, dedup_key): two checks at once can't record an alert twice.
CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_unique ON alerts(type, dedup_key);

-- Custom cost log: user-entered expenses (tires, service, tolls,
-- washes, accessories) that roll into the true cost per mile.
CREATE TABLE IF NOT EXISTS costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  amount REAL NOT NULL,
  odometer REAL
);

CREATE INDEX IF NOT EXISTS idx_costs_date ON costs(date);

-- Trip tags: one tag per trip (work, personal, road trip, ...).
-- Separate table so existing trips rows need no migration.
CREATE TABLE IF NOT EXISTS trip_tags (
  trip_id INTEGER PRIMARY KEY,
  tag TEXT NOT NULL
);

-- Guest tokens: a random token that grants a limited read-only view
-- (battery, range, charging state, locked, odometer — no location,
-- no costs, no VIN, no trips). Deleting the row revokes the link.
-- Web Push: one row per browser or phone that turned notifications on.
-- The keys are the device's public encryption key and auth secret.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS guest_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);

-- Wrong-password counts per IP, for the /api/login limit (10 per 15 min).
CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
