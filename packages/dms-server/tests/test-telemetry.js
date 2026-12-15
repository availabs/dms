#!/usr/bin/env node
/**
 * Telemetry writer, jobs and status route (src/telemetry; planning/tasks/current/observability-e1-telemetry-foundation.md).
 *
 *   node tests/test-telemetry.js                                          temp SQLite, the server's init + migrations
 *   node tests/postgres-docker.js run tests/test-telemetry-pg.js          the same checks on Postgres (Docker harness)
 *
 * A fake clock drives minutes and hours; tables are declared per run with a unique suffix, so a Postgres test
 * database can be reused.
 */
'use strict';

const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync } = require('fs');
const os = require('os');
const http = require('http');
const express = require('express');

const T = require('../src/telemetry');
const jobs = require('../src/telemetry/jobs');
const H = require('../src/telemetry/histogram');
const { registerTelemetryRoutes } = require('../src/telemetry/routes');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 4).join('\n      ')}`); }
};
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const START = Date.UTC(2026, 11, 15, 10, 0, 5);
const SUFFIX = `t${Date.now().toString(36)}`;
const HTTP = `http_${SUFFIX}`;
const EVENTS = `events_${SUFFIX}`;

async function sqliteDb() {
    const { SqliteAdapter } = require('../src/db/adapters/sqlite');
    const { runMigrationFile } = require('../src/db');
    const dir = mkdtempSync(join(os.tmpdir(), 'telemetry-'));
    const db = new SqliteAdapter({ filename: join(dir, 'dms.sqlite') });
    const run = async (file) => { for (const s of readFileSync(join(__dirname, '../src/db/sql/dms', file), 'utf8').split(';').filter(x => x.trim())) await db.query(s + ';'); };
    await run('dms.sqlite.sql');
    await run('change_log.sqlite.sql');
    await run('dms_tasks.sqlite.sql');
    await runMigrationFile(db, 'sql/dms', 'migrate_dms_core');
    await runMigrationFile(db, 'sql/dms', 'migrate_dms_core');   // twice: every boot re-runs it
    return db;
}

async function main(db) {
    const tbl = (n) => T.tableOf(db, n);
    const rows = async (n, where = '') => (await db.query(`SELECT * FROM ${tbl(n)} ${where}`)).rows;
    const env = (extra = {}) => ({ DMS_TELEMETRY: 'on', DMS_TELEMETRY_USER_IDS: 'on', ...extra });
    let now = START;
    const clock = () => now;

    T.defineTable(HTTP, {
        kind: 'aggregate',
        key: ['app', 'route', { name: 'user_id', type: 'int' }],
        measures: ['requests', { name: 'peak', type: 'real', agg: 'max' }],
        histograms: ['duration'],
        retention: { raw: '30d', hourly: '1y' },
    });
    T.defineTable(EVENTS, { kind: 'append', columns: ['app', { name: 'user_id', type: 'int' }, 'name', 'props'], retention: { raw: '90d' } });
    if (db.type === 'postgres') await db.query(`DELETE FROM telemetry.job_state WHERE name = 'runner'`);

    console.log('histogram:');
    await t('buckets follow the bounds; merge adds; the p95 estimate is within one bucket', async () => {
        const h = H.create();
        const vals = Array.from({ length: 1000 }, (_, i) => i);         // 0..999 ms, uniform
        vals.forEach(v => H.add(h, v));
        assert.strictEqual(h.count, 1000);
        assert.strictEqual(h.b[0], 1);                                  // exactly 0
        assert.strictEqual(h.b[1], 5);                                  // 1..5
        const p95 = H.percentile(h, 0.95);
        assert.ok(p95 >= 750 && p95 <= 1000, `p95 ${p95}`);               // true 949, bucket (750, 1000]
        const m = H.merge(H.create(), h); H.merge(m, h);
        assert.strictEqual(m.count, 2000); assert.strictEqual(m.b[1], 10);
        assert.strictEqual(H.percentile(H.create(), 0.5), null);
    });

    console.log('\nwriter:');
    await t('nothing touches a database before activate(); memory stays bounded', async () => {
        T._reset({ now: clock, env: env() });
        for (let i = 0; i < 5; i++) { now += MIN; T.count(HTTP, { app: 'a', route: '/x' }, { requests: 1 }); }
        assert.strictEqual(await T.flush(), 0);
        assert.ok(T._state().closed.length <= 2);
        await T.ensureTables(db);
        assert.strictEqual((await rows(HTTP)).length, 0);
        now = START;
    });

    await t('one row per key per minute: sums, maxes and histograms; written at the minute boundary', async () => {
        T._reset({ db, now: clock, env: env() });
        T.count(HTTP, { app: 'siteA', route: '/graph', user_id: 7 }, { requests: 1, peak: 3 });
        T.count(HTTP, { app: 'siteA', route: '/graph', user_id: 7 }, { requests: 2, peak: 9 });
        T.observe(HTTP, { app: 'siteA', route: '/graph', user_id: 7 }, 'duration', 12);
        T.observe(HTTP, { app: 'siteA', route: '/graph', user_id: 7 }, 'duration', 480);
        T.count(HTTP, { app: 'siteB', route: '/graph' }, { requests: 5 });
        assert.strictEqual(await T.flush(), 0, 'the open minute is not written');
        now += MIN;
        T.count(HTTP, { app: 'siteA', route: '/graph', user_id: 7 }, { requests: 1 });    // next minute
        assert.ok(await T.flush() >= 2);
        const r = await rows(HTTP, `ORDER BY app`);
        assert.strictEqual(r.length, 2);
        const a = r[0];
        assert.strictEqual(a.app, 'siteA'); assert.strictEqual(+a.user_id, 7);
        assert.strictEqual(+a.requests, 3); assert.strictEqual(+a.peak, 9);
        assert.strictEqual(+a.duration_count, 2); assert.strictEqual(+a.duration_sum, 492);
        const b = T.parseBuckets(a.duration_buckets);
        assert.strictEqual(b.length, H.N); assert.strictEqual(b[3], 1); assert.strictEqual(b[8], 1);  // 12 → (10,25], 480 → (250,500]
        assert.strictEqual(+a.bounds_v, H.BOUNDS_V);
        assert.strictEqual(r[1].user_id, null); assert.strictEqual(r[1].duration_count, null);
        assert.strictEqual(+a.pid, process.pid);
        assert.strictEqual(new Date(a.minute).getTime(), START - (START % MIN));
    });

    await t('flushNow writes the minute in progress; the rest of that minute is a second row that sums', async () => {
        T._reset({ db, now: clock, env: env() });
        now = START + 10 * MIN;
        T.count(HTTP, { app: 'siteC', route: '/r' }, { requests: 4 });
        await T.flushNow();
        T.count(HTTP, { app: 'siteC', route: '/r' }, { requests: 6 });
        await T.flushNow();
        const r = await rows(HTTP, `WHERE app = 'siteC'`);
        assert.strictEqual(r.length, 2);
        assert.strictEqual(r.reduce((n, x) => n + +x.requests, 0), 10);
    });

    await t('append: one row each, objects as JSON text, capped per minute', async () => {
        T._reset({ db, now: clock, env: env({ DMS_TELEMETRY_MAX_APPEND: '3' }) });
        now = START + 20 * MIN;
        for (let i = 0; i < 5; i++) T.append(EVENTS, { app: 'siteA', user_id: 7, name: 'page_published', props: { page: i } });
        assert.strictEqual(T._state().meta.dropped, 2);
        await T.flushNow();
        const r = await rows(EVENTS);
        assert.strictEqual(r.length, 3);
        assert.deepStrictEqual(JSON.parse(r[0].props).page !== undefined, true);
    });

    await t('key cap: further keys fold into __overflow__ and count as dropped', async () => {
        T._reset({ db, now: clock, env: env({ DMS_TELEMETRY_MAX_KEYS: '3' }) });
        now = START + 30 * MIN;
        for (let i = 0; i < 6; i++) T.count(HTTP, { app: 'capped', route: `/r${i}` }, { requests: 1 });
        const s = T._state();
        assert.strictEqual(s.cur.tables.get(HTTP).keys.size, 4);      // 3 + the overflow key
        assert.strictEqual(s.meta.dropped, 3);
        await T.flushNow();
        const ov = await rows(HTTP, `WHERE route = '${T.OVERFLOW}'`);
        assert.strictEqual(ov.length, 1); assert.strictEqual(+ov[0].requests, 3);
    });

    await t('DMS_TELEMETRY_USER_IDS=off: user_id is blanked before the row is held, in both kinds of table', async () => {
        T._reset({ db, now: clock, env: env({ DMS_TELEMETRY_USER_IDS: 'off' }) });
        now = START + 40 * MIN;
        T.count(HTTP, { app: 'anon', route: '/a', user_id: 9 }, { requests: 1 });
        T.append(EVENTS, { app: 'anon', user_id: 9, name: 'x' });
        const held = [...T._state().cur.tables.get(HTTP).keys.values()][0];
        assert.strictEqual(held.k[2], null);
        await T.flushNow();
        assert.strictEqual((await rows(HTTP, `WHERE app = 'anon'`))[0].user_id, null);
        assert.strictEqual((await rows(EVENTS, `WHERE app = 'anon'`))[0].user_id, null);
    });

    await t('an int measure fed a fraction is rounded, not a failed flush (Postgres BIGINT)', async () => {
        T._reset({ db, now: clock, env: env() });
        now = START + 50 * MIN;
        T.count(HTTP, { app: 'frac', route: '/f' }, { requests: 2.6 });
        T.count(HTTP, { app: 'frac', route: '/f' }, { requests: 0.2 });
        await T.flushNow();
        const r = await rows(HTTP, `WHERE app = 'frac'`);
        assert.deepStrictEqual(r.map(x => +x.requests), [3]);
        assert.strictEqual(T.status().lastFlush.error, null);
    });

    await t('user ids off: the session id stays, the session-to-user link is not stored, declared identifying columns blank', async () => {
        const visits = `visits_${SUFFIX}`, ident = `identify_${SUFFIX}`;
        T.defineTable(visits, { kind: 'append', columns: ['app', 'session_id', { name: 'user_id', type: 'int' }, { name: 'login', identifying: true }, 'name'] });
        T.defineTable(ident, { kind: 'append', links: true, columns: ['app', 'session_id', { name: 'user_id', type: 'int' }] });
        T._reset({ db, now: clock, env: env({ DMS_TELEMETRY_USER_IDS: 'off' }) });
        now = START + 45 * MIN;
        T.append(visits, { app: 'v', session_id: 's-1', user_id: 9, login: 'pat', name: 'pageview' });
        T.append(ident, { app: 'v', session_id: 's-1', user_id: 9 });
        assert.strictEqual(T._state().meta.dropped, 0, 'withheld, not dropped');
        await T.flushNow();
        const [v] = await rows(visits);
        assert.deepStrictEqual([v.session_id, v.user_id, v.login], ['s-1', null, null]);
        await T.ensureTables(db);
        assert.strictEqual((await rows(ident)).length, 0);
        T._reset({ db, now: clock, env: env() });                       // on: the link is kept
        T.append(ident, { app: 'v', session_id: 's-2', user_id: 9 });
        await T.flushNow();
        assert.deepStrictEqual((await rows(ident)).map(r => [r.session_id, +r.user_id]), [['s-2', 9]]);
    });

    await t('DMS_TELEMETRY=off: nothing held, nothing written', async () => {
        T._reset({ db, now: clock, env: env({ DMS_TELEMETRY: 'off' }) });
        T.count(HTTP, { app: 'off', route: '/a' }, { requests: 1 });
        T.append(EVENTS, { app: 'off', name: 'x' });
        assert.strictEqual(T._state().cur.tables.size, 0);
        assert.strictEqual(await T.flushNow(), 0);
    });

    await t('a failed flush is retried once, then dropped and counted; memory stays bounded', async () => {
        const broken = { type: db.type, query: (...a) => db.query(...a), withTransaction: async () => { throw new Error('db down'); } };
        T._reset({ db: broken, now: clock, env: env() });
        now = START + 50 * MIN;
        T.count(HTTP, { app: 'lost', route: '/a' }, { requests: 1 });
        await quiet(() => T.flushNow());
        assert.strictEqual(T._state().retry.length, 1, 'kept for one retry');
        await quiet(() => T.flushNow());
        const s = T._state();
        assert.ok(s.meta.dropped >= 1, 'the twice-failed minute is counted as dropped');
        for (let i = 0; i < 200; i++) { now += MIN; T.count(HTTP, { app: 'lost', route: '/a' }, { requests: 1 }); await quiet(() => T.flush()); }
        assert.ok(T._state().retry.length <= 2, `retry ${T._state().retry.length}`);
        assert.strictEqual(T.status().lastFlush.error, 'db down');
    });

    await t('writer_stats records each minute: calls, flush cost, rows written', async () => {
        T._reset({ db, now: clock, env: env() });
        now = START + 2 * DAY;
        for (let i = 0; i < 50; i++) T.count(HTTP, { app: 'ws', route: '/a' }, { requests: 1 });
        await T.flushNow();
        now += MIN;
        await T.flushNow();       // writes the minute the first flush recorded itself in
        const r = await rows('writer_stats', `WHERE pid = ${process.pid} AND minute >= '${new Date(START + 2 * DAY - MIN).toISOString()}'`);
        assert.ok(r.length >= 1);
        assert.strictEqual(r.reduce((n, x) => n + +x.recorded, 0), 50);
        assert.ok(r.some(x => +x.flushes >= 1 && x.flush_ms !== null && +x.rows_written >= 1));
    });

    await t('a measure added to an existing table: the column is added, older rows keep NULL (found by the benchmark)', async () => {
        const name = `grow_${SUFFIX}`;
        T.defineTable(name, { key: ['app'], measures: ['a'] });
        T._reset({ db, now: clock, env: env() });
        now = START + 4 * DAY;
        T.count(name, { app: 'g' }, { a: 1 });
        await T.flushNow();
        T.defineTable(name, { key: ['app'], measures: ['a', { name: 'b', type: 'real', agg: 'max' }], histograms: ['lat'] });
        T.count(name, { app: 'g' }, { a: 2, b: 1.5 });
        T.observe(name, { app: 'g' }, 'lat', 30);
        await T.flushNow();
        const r = await rows(name, 'ORDER BY a');
        assert.strictEqual(T.status().lastFlush.error, null);
        const got = r.map(x => [+x.a, x.b === null ? null : +x.b, x.lat_count === null ? null : +x.lat_count]);
        assert.deepStrictEqual(got, [[1, null, null], [2, 1.5, 1]], JSON.stringify(r));
    });

    await t('writes never touch change_log (sync)', async () => {
        const rev = async () => +(await db.query(`SELECT COALESCE(MAX(revision), 0) AS r FROM ${db.type === 'postgres' ? 'dms.change_log' : 'change_log'}`)).rows[0].r;
        const before = await rev();
        T._reset({ db, now: clock, env: env() });
        now = START + 3 * DAY;
        T.count(HTTP, { app: 'sync', route: '/a' }, { requests: 1 });
        T.append(EVENTS, { app: 'sync', name: 'x' });
        await T.flushNow();
        await jobs.runJobs({ db, now: now + 2 * HOUR, force: true });
        assert.strictEqual(await rev(), before);
    });

    console.log('\njobs:');
    await t('rollup sums an hour of minute rows from every process into _hourly; a rerun adds nothing', async () => {
        T._reset({ db, now: clock, env: env() });
        const base = Date.UTC(2026, 11, 20, 14, 0, 0);
        for (let m = 0; m < 3; m++) {
            now = base + m * MIN;
            T.count(HTTP, { app: 'roll', route: '/g' }, { requests: 10, peak: m });
            T.observe(HTTP, { app: 'roll', route: '/g' }, 'duration', 100 * (m + 1));
        }
        await T.flushNow();
        // a second process's row for the same key and hour
        await db.query(`INSERT INTO ${tbl(HTTP)} (minute, host, pid, app, route, requests, peak) VALUES ($1, 'other', 1, 'roll', '/g', 5, 7)`,
            [new Date(base + 30 * MIN).toISOString()]);
        await db.query(`DELETE FROM ${tbl('job_state')} WHERE name = $1`, [`rollup:${HTTP}`]);
        await db.query(`DELETE FROM ${tbl(HTTP)} WHERE minute < $1`, [new Date(base).toISOString()]);
        const s1 = await jobs.runJobs({ db, now: base + HOUR + 5 * MIN });
        assert.strictEqual(s1.lease, true, JSON.stringify(s1));
        const h = await rows(`${HTTP}_hourly`, `WHERE app = 'roll'`);
        assert.strictEqual(h.length, 1);
        assert.strictEqual(+h[0].requests, 35);
        assert.strictEqual(+h[0].peak, 7);
        assert.strictEqual(+h[0].duration_count, 3);
        assert.strictEqual(+h[0].duration_sum, 600);
        await jobs.runJobs({ db, now: base + HOUR + 15 * MIN });
        assert.strictEqual((await rows(`${HTTP}_hourly`, `WHERE app = 'roll'`)).length, 1);
    });

    await t('retention deletes only rows past each table\'s period (raw 30d, hourly 1y, append 90d)', async () => {
        const at = Date.UTC(2027, 3, 1, 0, 0, 0);
        const ins = (n, col, ts, extra = {}) => {
            const cols = [col, ...Object.keys(extra)];
            const vals = [new Date(ts).toISOString(), ...Object.values(extra)];
            return db.query(`INSERT INTO ${tbl(n)} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, vals);
        };
        await ins(HTTP, 'minute', at - 31 * DAY, { host: 'h', pid: 1, app: 'old' });
        await ins(HTTP, 'minute', at - 29 * DAY, { host: 'h', pid: 1, app: 'young' });
        await ins(`${HTTP}_hourly`, 'hour', at - 400 * DAY, { app: 'old' });
        await ins(`${HTTP}_hourly`, 'hour', at - 300 * DAY, { app: 'young' });
        await ins(EVENTS, 'ts', at - 91 * DAY, { host: 'h', pid: 1, app: 'old' });
        await ins(EVENTS, 'ts', at - 89 * DAY, { host: 'h', pid: 1, app: 'young' });
        const s = await jobs.runJobs({ db, now: at, force: true });
        assert.strictEqual(s.error, null);
        for (const n of [HTTP, `${HTTP}_hourly`, EVENTS]) {
            const apps = (await rows(n, `WHERE app IN ('old', 'young')`)).map(r => r.app);
            assert.deepStrictEqual(apps, ['young'], `${n}: ${apps}`);
        }
    });

    await t('another process holding the lease: the jobs do nothing', async () => {
        await db.query(`UPDATE ${tbl('job_state')} SET owner = 'elsewhere:1', lease_until = $1 WHERE name = 'runner'`,
            [new Date(Date.UTC(2030, 0, 1)).toISOString()]);
        const s = await jobs.runJobs({ db, now: Date.UTC(2027, 3, 2) });
        assert.strictEqual(s.lease, false);
        await db.query(`UPDATE ${tbl('job_state')} SET lease_until = NULL WHERE name = 'runner'`);
    });

    console.log('\ntenant delete:');
    await t('purgeApp removes an app\'s rows from every table and from memory, nothing else', async () => {
        T._reset({ db, now: clock, env: env() });
        now = START + 5 * DAY;
        T.count(HTTP, { app: 'gone', route: '/a' }, { requests: 1 });
        T.count(HTTP, { app: 'stays', route: '/a' }, { requests: 1 });
        T.append(EVENTS, { app: 'gone', name: 'x' });
        await T.flushNow();
        T.count(HTTP, { app: 'gone', route: '/b' }, { requests: 1 });      // still in memory
        const n = await db.withTransaction(tx => T.purgeApp(tx, 'gone', { db }));
        assert.ok(n >= 2);
        await T.flushNow();
        assert.strictEqual((await rows(HTTP, `WHERE app = 'gone'`)).length, 0);
        assert.strictEqual((await rows(EVENTS, `WHERE app = 'gone'`)).length, 0);
        assert.strictEqual((await rows(HTTP, `WHERE app = 'stays'`)).length, 1);
    });

    console.log('\nstatus route:');
    await t('401 signed out, 403 for an app admin, 200 with the writer state for AVAIL', async () => {
        const app = express();
        app.use((req, res, next) => { const e = req.get('x-email'); req.availAuthContext = e ? { user: { email: e } } : {}; next(); });
        const { SqliteAdapter } = require('../src/db/adapters/sqlite');
        const authDb = new SqliteAdapter({ filename: join(mkdtempSync(join(os.tmpdir(), 'telemetry-auth-')), 'auth.sqlite') });
        for (const s of readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8').split(';').filter(x => x.trim())) await authDb.query(s + ';');
        await authDb.query(`INSERT INTO users (email, password) VALUES ('ops@avail.test', 'x')`);
        await authDb.query(`INSERT INTO users_in_groups (user_email, group_name, created_by) VALUES ('ops@avail.test', 'AVAIL', 'test')`);
        registerTelemetryRoutes(app, { authDb, db });
        const server = http.createServer(app).listen(0);
        const port = server.address().port;
        const get = (email) => fetch(`http://127.0.0.1:${port}/dms-admin/_telemetry/status`, { headers: email ? { 'x-email': email } : {} });
        try {
            assert.strictEqual((await get()).status, 401);
            assert.strictEqual((await get('admin@site.test')).status, 403);
            const r = await get('ops@avail.test');
            assert.strictEqual(r.status, 200);
            const body = await r.json();
            assert.ok(!body.readError, body.readError);
            assert.strictEqual(body.enabled, true);
            assert.strictEqual(body.userIds, true);
            assert.ok(body.tables.some(x => x.name === 'writer_stats'));
            assert.ok(HTTP in body.rows && `${HTTP}_hourly` in body.rows);
            assert.ok(body.jobState.some(x => x.name === 'runner'));
        } finally { server.close(); }
    });

    T._reset();
    console.log(`\n${pass} passed, ${fail} failed`);
    return fail;
}

if (require.main === module) {
    (async () => {
        const db = await sqliteDb();
        process.exit(await main(db) ? 1 : 0);
    })().catch(e => { console.error(e); process.exit(1); });
}

module.exports = { main };
