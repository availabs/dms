#!/usr/bin/env node
/**
 * The telemetry writer against budget D4 (planning/tasks/current/observability-e1-telemetry-foundation.md):
 *   record (count + observe, as E2's middleware will call them) ≤ 0.1 ms p99, with 10,000 live keys;
 *   one flush of 10,000 keys keeps the event loop busy ≤ 50 ms in total (wall time, mostly waiting on the db, isn't
 *   the budget: requests run meanwhile), with no synchronous slice over 5 ms.
 *
 *   node tests/bench-telemetry.js                 temp SQLite
 *   DMS_DB_ENV=dms-postgres-test node tests/bench-telemetry.js --pg     a running Docker harness (port 5499)
 *
 * Exits 1 when a budget is missed. Not part of npm test (timings vary by machine); run it when the writer changes.
 */
'use strict';
const { join } = require('path');
const { mkdtempSync } = require('fs');
const os = require('os');
const T = require('../src/telemetry');

const KEYS = 10000, CALLS = 200000;

(async () => {
    let db;
    if (process.argv.includes('--pg')) {
        const { getDb, awaitReady } = require('../src/db');
        db = getDb(process.env.DMS_DB_ENV || 'dms-postgres-test');
        await awaitReady();
    } else {
        const { SqliteAdapter } = require('../src/db/adapters/sqlite');
        db = new SqliteAdapter({ filename: join(mkdtempSync(join(os.tmpdir(), 'telemetry-bench-')), 'dms.sqlite') });
        await db.query(`CREATE TABLE IF NOT EXISTS telemetry_job_state (name TEXT PRIMARY KEY, value TEXT, owner TEXT, lease_until TEXT, updated_at TEXT)`);
    }
    const NAME = `bench_${Date.now().toString(36)}`;
    T.defineTable(NAME, { key: ['app', 'method', 'route', 'status_class'], measures: ['requests', 'errors'], histograms: ['duration'] });
    let now = Date.UTC(2026, 11, 15, 10, 0, 1);
    T._reset({ db, now: () => now, env: { DMS_TELEMETRY: 'on' } });
    await T.ensureTables(db);

    const keys = Array.from({ length: KEYS }, (_, i) => ({ app: `app${i % 40}`, method: i % 2 ? 'GET' : 'POST', route: `/route/${i}`, status_class: '2xx' }));
    for (const k of keys) T.count(NAME, k, { requests: 1 });          // warm: 10,000 live keys

    const lat = new Float64Array(CALLS);
    for (let i = 0; i < CALLS; i++) {
        const k = keys[(i * 7919) % KEYS];
        const t0 = process.hrtime.bigint();
        T.count(NAME, k, { requests: 1, errors: 0 });
        T.observe(NAME, k, 'duration', (i % 900) + 0.5);
        lat[i] = Number(process.hrtime.bigint() - t0) / 1e6;
    }
    lat.sort();
    const p = (q) => lat[Math.min(CALLS - 1, Math.floor(q * CALLS))];
    const rec = { p50: p(0.5), p99: p(0.99), max: lat[CALLS - 1] };

    now += 60 * 1000;
    // The event loop's longest stall during the flush, measured from outside it (a 1 ms ticker).
    let last = process.hrtime.bigint(), stall = 0;
    const ticker = setInterval(() => { const n = process.hrtime.bigint(); stall = Math.max(stall, Number(n - last) / 1e6 - 1); last = n; }, 1);
    const written = await T.flush();
    clearInterval(ticker);
    const f = T.status().lastFlush;

    // SQLite runs in-process, so its inserts are event-loop time by nature; it's dev and tests only. The flush budget
    // is judged on Postgres, and reported for SQLite.
    const ok = { record: rec.p99 <= 0.1, flush: db.type !== 'postgres' || f.busyMs <= 50, block: f.maxBlockMs <= 5 };
    console.log(`${db.type}: ${CALLS.toLocaleString()} record calls (count + observe) over ${KEYS.toLocaleString()} keys`);
    console.log(`  record   p50 ${(rec.p50 * 1000).toFixed(2)} µs · p99 ${(rec.p99 * 1000).toFixed(2)} µs · max ${(rec.max * 1000).toFixed(1)} µs   budget p99 ≤ 100 µs  ${ok.record ? 'OK' : 'MISSED'}`);
    console.log(`  flush    ${written.toLocaleString()} rows: event loop busy ${f.busyMs.toFixed(1)} ms (wall ${f.ms.toFixed(1)} ms, the rest waiting on the db)   budget busy ≤ 50 ms  ${db.type !== 'postgres' ? (f.busyMs <= 50 ? 'OK' : 'over (SQLite: reported, not judged)') : ok.flush ? 'OK' : 'MISSED'}`);
    console.log(`  longest synchronous slice ${f.maxBlockMs.toFixed(2)} ms (event-loop stall seen from outside: ${stall.toFixed(1)} ms)   budget ≤ 5 ms  ${ok.block ? 'OK' : 'MISSED'}`);
    if (db.pool) await db.pool.end().catch(() => {});
    process.exit(Object.values(ok).every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
