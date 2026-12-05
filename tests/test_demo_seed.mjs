#!/usr/bin/env node
// The live demo's made-up car is generated from today's date. Run that
// generator for every day (and a few times of day) across a year, against
// the real schema, so a date that makes two rows collide fails here instead
// of leaving the public demo empty.
//
//   node tests/test_demo_seed.mjs        (exit code = number of failures)
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const shim = readFileSync(new URL('../demo/shim.js', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const start = shim.indexOf('  var seed = ');
const end = shim.indexOf('  async function makePem');
if (start < 0 || end < 0) { console.log('FAIL: could not find the demo generator in demo/shim.js'); process.exit(1); }
const body = shim.slice(start, end) + '\nreturn seedDb;';

let fails = 0, runs = 0;
const first = Date.UTC(2026, 0, 1);
for (let day = 0; day < 400 && fails < 5; day++) {
  for (const hour of [1, 9, 15, 21]) {
    const now = first + day * 86400000 + hour * 3600000 + 17 * 60000;
    const seedDb = new Function(body)(); // fresh random seed, like a new page load
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(schema);
    const db = { run: (sql, args) => /^(BEGIN|COMMIT)$/.test(sql) ? sqlite.exec(sql) : sqlite.prepare(sql).run(...(args || [])) };
    runs++;
    try { seedDb(db, now, ''); } catch (e) {
      fails++;
      console.log(`FAIL: demo data for ${new Date(now).toISOString()} — ${e.message}`);
      continue;
    }
    const n = sqlite.prepare('SELECT (SELECT COUNT(*) FROM trips) t, (SELECT COUNT(*) FROM charges) c').get();
    if (!(n.t > 100 && n.c > 5)) { fails++; console.log(`FAIL: demo data for ${new Date(now).toISOString()} is thin (${n.t} trips, ${n.c} charges)`); }
    sqlite.close();
  }
}
if (!fails) console.log(`PASS: the demo's made-up car loads on every day of the year (${runs} runs)`);
process.exit(fails);
