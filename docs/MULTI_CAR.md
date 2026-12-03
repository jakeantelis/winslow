# Winslow — Adding a second car (multi-car expansion guide)

Winslow ships **one car per deployment** by default. That is a
deliberate choice: it keeps the code, the settings, and the costs
simple, and most people have one car. Nothing in the default stops you
from expanding it — this page is the map for doing that, including a
car switcher in the dashboard. No code in this file is shipped; it is
instructions for changing the template yourself.

## How the one-car model works now

- **Polling:** `poll()` in `worker.js` lists your vehicles from the
  Fleet API and takes `vehicles[0]` only. Every other vehicle on the
  account is ignored.
- **Snapshots:** the `snapshots` table already has a `vin` column, so
  each snapshot knows which car it came from — but with one car, every
  row has the same VIN and nothing filters on it.
- **Trips and charges:** the `trips` and `charges` tables have **no**
  `vin` column. They are derived from odometer/battery changes, and
  with one car there is nothing to distinguish.
- **Settings:** all settings are global — one lease, one owner, one
  home rate, one set of alert thresholds.
- **Dashboard:** no car picker. Every API call returns the one car's data.
- **Auth:** the Tesla app's token already covers every vehicle on that
  Tesla account. No new scope or re-authorization is needed to read a
  second car on the same account. If the second car is on a **different**
  Tesla account, that is a separate deployment (see below), not a code
  change.

## Option 1 — Two cars, two deployments (no code changes)

If the cars are on different Tesla accounts, or you just want them
fully separate, deploy the same code twice: two Workers, two D1
databases, two Tesla developer apps (or one app per account). Each
deployment is independent, each has its own settings, and each stays
on the free tier. This is the recommended path when the cars belong to
different people (for example, you and a partner), because each person
keeps their own login and their own data.

## Option 2 — Two cars, one deployment, with a switcher (code changes)

If both cars are on the **same** Tesla account and you want one
dashboard with a car switcher, here is the work, in order. It is a
real change to the data model, so do it on a copy first and test with
the second car before you rely on it.

### 1. Poll every vehicle, not just the first

In `worker.js`, find `poll()`. It does roughly:

```js
const list = await fleet(env, "/api/1/vehicles");
const vehicle = (list.response || [])[0];
```

Change it to loop over the whole list and poll each vehicle by VIN:

```js
const list = await fleet(env, "/api/1/vehicles");
for (const vehicle of (list.response || [])) {
  const vin = vehicle.vin;
  // ... the existing vehicle_data fetch + snapshot insert, per VIN
}
```

Keep the "only poll when online, never wake" rule for each car. Cost:
polling N cars costs N times the calls. Two cars at four polls a day
is still a few cents a month, well inside the $10 free credit — but
check `/api/stats` after a week to confirm.

### 2. Tag trips and charges with the VIN

Add a `vin` column to both tables (in `schema.sql` and in the Worker's
`SCHEMA_SQL` array):

```sql
ALTER TABLE trips ADD COLUMN vin TEXT;
ALTER TABLE charges ADD COLUMN vin TEXT;
CREATE INDEX IF NOT EXISTS idx_trips_vin ON trips(vin);
CREATE INDEX IF NOT EXISTS idx_charges_vin ON charges(vin);
```

When the poller derives a trip or a charge, write the VIN of the car
it came from. Existing rows (from before the change) have a NULL VIN —
backfill them with your first car's VIN once, or leave them and treat
NULL as "the first car" in queries.

### 3. Filter every read by VIN

Every API endpoint that reads car data needs an optional `vin`
parameter and a `WHERE vin = ?` clause when it is present:

- `/api/status` — latest snapshot for that VIN
- `/api/history`, `/api/trips`, `/api/charges`, `/api/stats` — rows for that VIN
- `/api/alerts` — alerts are per car once you have two; include the VIN
  in the alert's `dedup_key` so a tire alert on one car does not
  suppress the same alert on the other

If no `vin` is passed, default to the first car (the existing
behavior), so old bookmarks and the MCP tools keep working.

### 4. Settings per car

Lease terms, insurance, home rate, and alert thresholds are per car,
not global — and so is the **ownership type**. One car can be a lease
and the other owned outright or financed. The simplest approach is to
prefix the setting key with the VIN: `ownership_type_<vin>`,
`lease_start_<vin>`, `monthly_payment_<vin>`, `loan_balance_<vin>`,
and so on, and have `/api/settings` read/write the keys for the
currently selected car. The fields differ by type: a lease needs
start/end dates, term, allowance, overage, monthly payment, down
payment, residual, disposition fee; finance needs payment, balance,
term; outright ownership needs only what was paid (as the down
payment) — no monthly payment, no lease pacing. A cleaner approach is
a `cars` table (`vin`, `name`, `ownership_type`, `lease_start`, …)
and a `car_settings` table — more work up front, easier to keep
straight with three or more cars.

### 5. Add the switcher to the dashboard

Add a car picker to the top bar (a `<select>` next to the profile
avatar is the natural spot). On load it fetches the car list — add a
`GET /api/cars` endpoint that returns each vehicle's VIN, name, and
color from the latest snapshots — and stores the selected VIN in
`localStorage`. Every dashboard fetch then passes `?vin=<selected>`,
and the Settings form loads/saves the selected car's settings. The
car photo, profile photo, and background image are per deployment, not
per car — if you want a different hero photo per car, store it under a
`car_photo_<vin>` setting key.

### 6. Alerts and commands per car

- **Alerts:** `checkAlerts` runs per snapshot, so it already sees one
  car at a time once polling loops over vehicles. Make sure the
  `dedup_key` includes the VIN (see step 3), or an alert on car A will
  suppress the same alert on car B for the day.
- **Commands:** `POST /api/command` already takes the VIN from the
  `vehicle_vin` setting. With two cars it must take the VIN from the
  request (the selected car) instead, and validate it against the list
  of vehicles on the account — never trust a caller-supplied VIN
  without checking it belongs to this deployment's account.

### 7. Test it

- Deploy to a test Worker first (or use the `workers.dev` URL of a
  second deployment) and confirm both cars appear, the switcher
  changes the data, and trips/charges land on the right car.
- Run `python3 tests/qc_check.py` and `tests/test_security.sh` — add a check that
  `/api/status?vin=<other-car>` returns the other car's data and that
  a VIN that is not on the account returns 404, not the first car's data.
- Check the API usage meter: two cars double the calls, and the cost
  math in `/api/stats` should still be under the free credit.

## What not to do

- Do not share one D1 database across two deployments to fake
  multi-car. The settings keys collide (one lease, one owner) and the
  trips/charges tables have no VIN to separate them. If you want two
  cars in one place, do the proper expansion above.
- Do not add a second car by deploying the same Worker twice against
  the same D1. The cron pollers will race and double-count trips.
- Do not expose the VIN picker to the guest view. The guest link shows
  one car only — the car it was created for — and never lists the other
  cars on the account.
