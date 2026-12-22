#!/usr/bin/env node
/**
 * Inefficiency telemetry (planning/tasks/current/observability-e3-inefficiencies.md): query fingerprints and timing
 * (src/telemetry/db.js), database work per request, slow samples, Falcor route timing (falcor.js), sync payloads
 * (sync.js), pg_stat_statements deltas (pgStatements.js), the reads (read.js) and the health route's sections.
 *
 *   node tests/test-telemetry-db.js                                    temp SQLite
 *   node tests/postgres-docker.js run tests/test-telemetry-db-pg.js    Postgres (Docker harness)
 *
 * The harness's Postgres has no pg_stat_statements (it needs shared_preload_libraries), so the snapshot logic runs
 * against a stand-in adapter on both; the real extension is checked on the real-data rig.
 */
'use strict';

const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync } = require('fs');
const os = require('os');
const http = require('http');
const express = require('express');

const T = require('../src/telemetry');
const TDB = require('../src/telemetry/db');
const telemetryHttp = require('../src/telemetry/http');
const falcor = require('../src/telemetry/falcor');
const syncTelemetry = require('../src/telemetry/sync');
const pgStatements = require('../src/telemetry/pgStatements');
const read = require('../src/telemetry/read');
const { registerTelemetryRoutes } = require('../src/telemetry/routes');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 6).join('\n      ')}`); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const MIN = 60 * 1000;
const START = Date.UTC(2026, 11, 16, 10, 0, 5);
const TABLES = ['db_metrics', 'slow_queries', 'falcor_metrics', 'sync_metrics', 'pg_statements', 'http_metrics'];
const SECRET = 'secret-value-7f3a9';

async function sqliteDb() {
    const { SqliteAdapter } = require('../src/db/adapters/sqlite');
    const { runMigrationFile } = require('../src/db');
    const dir = mkdtempSync(join(os.tmpdir(), 'telemetry-db-'));
    const db = new SqliteAdapter({ filename: join(dir, 'dms.sqlite') });
    const run = async (file) => { for (const s of readFileSync(join(__dirname, '../src/db/sql/dms', file), 'utf8').split(';').filter(x => x.trim())) await db.query(s + ';'); };
    await run('dms.sqlite.sql');
    await run('change_log.sqlite.sql');
    await runMigrationFile(db, 'sql/dms', 'migrate_dms_core');
    return db;
}

async function main(db, dbName = 'test-db') {
    let now = START;
    const clock = () => now;
    const tbl = (n) => T.tableOf(db, n);
    const rows = async (n, where = '') => (await db.query(`SELECT * FROM ${tbl(n)} ${where}`)).rows;
    TDB.instrument(db, dbName);                       // getDb has done this already on Postgres; idempotent
    const probe = db.type === 'postgres' ? 'public.e3_probe' : 'e3_probe';
    await db.query(`CREATE TABLE IF NOT EXISTS ${probe} (id INTEGER, name TEXT)`);

    async function fresh(env = {}) {
        T._reset({ db, now: clock, env: { DMS_TELEMETRY: 'on', ...env } });
        TDB._reset({ env: { DMS_TELEMETRY: 'on', ...env } });
        falcor.configure({ DMS_TELEMETRY: 'on', ...env });
        telemetryHttp._reset({ env: { DMS_TELEMETRY_HTTP: 'on', ...env }, resolve: async () => '' });
        pgStatements._reset();
        await T.ensureTables(db);
        for (const n of TABLES) {
            for (const p of T.physicalTables(db, T.tables.get(n))) await db.query(`DELETE FROM ${p.table}`);
        }
        await db.query(`DELETE FROM ${probe}`);
    }
    const dbRows = async () => {
        await T.flushNow();
        return (await rows('db_metrics')).map(r => ({ ...r, calls: +r.calls, errors: +r.errors, rows: +r.rows, slow: +r.slow, total_ms: +r.total_ms }));
    };
    const allTelemetryText = async () => {
        let out = '';
        for (const n of TABLES) for (const p of T.physicalTables(db, T.tables.get(n))) out += JSON.stringify((await db.query(`SELECT * FROM ${p.table}`)).rows);
        return out;
    };

    console.log('fingerprints:');
    await t('literals, numbers, $N, IN and VALUES lists, comments and whitespace collapse to one shape', async () => {
        const fp = (s) => TDB.fingerprint(s).fp;
        assert.strictEqual(fp(`SELECT * FROM t WHERE a = 'x' AND b = 42`), 'SELECT * FROM t WHERE a = ? AND b = ?');
        assert.strictEqual(fp(`SELECT * FROM t WHERE a = $1 AND b = $2`), 'SELECT * FROM t WHERE a = ? AND b = ?');
        assert.strictEqual(fp(`select id\n  from t -- note; with a semicolon\n where id in (1, 2, 3)`), 'select id from t where id in (?)');
        assert.strictEqual(fp(`SELECT 1 /* block */ FROM t WHERE x IN ('a','b')`), 'SELECT ? FROM t WHERE x IN (?)');
        assert.strictEqual(fp(`INSERT INTO t (a, b) VALUES ($1, $2), ($3, $4), ($5, $6)`), 'INSERT INTO t (a, b) VALUES (?)');
        assert.strictEqual(fp(`SELECT * FROM t WHERE x = ANY(ARRAY[1, 2, 3])`), 'SELECT * FROM t WHERE x = ANY(ARRAY[?])');
        assert.strictEqual(fp(`SELECT 'it''s' , -1.5e3`), 'SELECT ? , ?');
    });
    await t('two UDA-style filters on different values share a fingerprint; tables in identifiers are kept', async () => {
        const fp = (s) => TDB.fingerprint(s).fp;
        const a = fp(`SELECT count(1) FROM gis_datasets.s12_v34 WHERE geoid IN ('36001','36003') AND year = 2020`);
        const b = fp(`SELECT count(1) FROM gis_datasets.s99_v7 WHERE geoid IN ('36005') AND year = 2021`);
        assert.strictEqual(a, b);
        assert.strictEqual(fp(`SELECT * FROM dms_mitigat_ny_prod.data_items WHERE id = 5`), fp(`SELECT * FROM dms_npmrdsv5.data_items WHERE id = 9`));
        assert.strictEqual(fp(`SELECT * FROM data_items__traffic_10_data`), fp(`SELECT * FROM data_items__other_22_data`));
        assert.notStrictEqual(fp(`SELECT * FROM t1 WHERE a = 1`), fp(`SELECT * FROM t2 WHERE a = 1`));
        assert.strictEqual(fp(`SELECT col_2020 FROM t`), 'SELECT col_2020 FROM t');      // digits in identifiers stay
    });
    await t('ops; cut at 300 with a hash; telemetry statements are marked to skip', async () => {
        const f = (s) => TDB.fingerprint(s);
        assert.deepStrictEqual(['SELECT 1', 'insert into t values (1)', 'UPDATE t SET a = 1', 'DELETE FROM t', 'WITH x AS (SELECT 1) SELECT * FROM x',
            'WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x', 'CREATE TABLE z (a int)', 'BEGIN'].map(s => f(s).op),
            ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'SELECT', 'INSERT', 'DDL', 'OTHER']);
        const long = `SELECT ${Array.from({ length: 200 }, (_, i) => `col_${i}`).join(', ')} FROM t`;
        const lf = f(long).fp;
        assert.ok(lf.length <= 300 && / #[0-9a-f]{10}$/.test(lf), lf);
        assert.notStrictEqual(lf, f(long.replace('col_199', 'col_x')).fp);
        assert.strictEqual(f('INSERT INTO telemetry.http_metrics (a) VALUES (1)').skip, true);
        assert.strictEqual(f('SELECT * FROM telemetry_db_metrics').skip, true);
        assert.strictEqual(f('SELECT * FROM my_telemetry_view').skip, false);
    });

    console.log('\nquery timing:');
    await t('adapter query / promise and tx.query / tx.promise are each timed once; errors counted without their message', async () => {
        await fresh();
        await db.query(`INSERT INTO ${probe} (id, name) VALUES ($1, $2)`, [1, SECRET]);
        await db.promise(`SELECT * FROM ${probe} WHERE name = $1`, [SECRET]);
        await db.withTransaction(async (tx) => {
            await tx.query(`INSERT INTO ${probe} (id, name) VALUES ($1, $2)`, [2, SECRET]);
            await tx.promise(`SELECT * FROM ${probe} WHERE name = $1`, [SECRET]);
        });
        await db.query(`SELECT * FROM ${probe} WHERE name = '${SECRET}'`);
        await assert.rejects(db.query(`SELECT * FROM e3_no_such_table WHERE name = '${SECRET}'`));
        const list = await dbRows();
        const sel = list.filter(r => r.fingerprint === `SELECT * FROM ${probe} WHERE name = ?`);
        assert.strictEqual(sel.reduce((a, r) => a + r.calls, 0), 3, JSON.stringify(list.map(r => [r.fingerprint, r.calls])));
        assert.ok(sel.every(r => r.db === dbName && r.op === 'SELECT'));
        assert.strictEqual(sel.reduce((a, r) => a + r.rows, 0), 1 + 2 + 2);                // rows seen by each select
        const ins = list.filter(r => r.op === 'INSERT' && r.fingerprint.includes('e3_probe'));
        assert.strictEqual(ins.reduce((a, r) => a + r.calls, 0), 2);
        const bad = list.filter(r => r.fingerprint.includes('e3_no_such_table'));
        assert.strictEqual(bad.reduce((a, r) => a + r.errors, 0), 1);
        assert.ok(!list.some(r => /telemetry[._]/.test(r.fingerprint)), 'the writer\'s own statements are not counted');
        assert.ok(!list.some(r => /information_schema/.test(r.fingerprint)), 'nor its column lookups (quiet)');
        assert.ok(!(await allTelemetryText()).includes(SECRET), 'no parameter or literal value reaches telemetry');
        assert.ok(list.every(r => r.total_ms >= 0 && r.duration_count !== undefined));
    });
    await t('DMS_TELEMETRY_DB=off (and DMS_TELEMETRY=off) leave statements untimed', async () => {
        for (const env of [{ DMS_TELEMETRY_DB: 'off' }]) {
            await fresh(env);
            await db.promise(`SELECT * FROM ${probe} WHERE id = 1`);
            assert.strictEqual((await dbRows()).length, 0, JSON.stringify(env));
        }
        TDB._reset({ env: { DMS_TELEMETRY: 'off' } });
        const before = TDB.cacheStats().misses;
        await db.promise(`SELECT * FROM ${probe} WHERE id = 2`);
        assert.strictEqual(TDB.cacheStats().misses, before, 'off: not even fingerprinted');
    });

    // An Express app with the middleware first, as src/index.js mounts it.
    async function serve(setup) {
        const app = express();
        app.use(telemetryHttp.middleware());
        setup(app);
        const server = http.createServer(app).listen(0);
        await new Promise(r => server.once('listening', r));
        const base = `http://127.0.0.1:${server.address().port}`;
        const get = (p, headers = {}) => new Promise((resolve, reject) => {
            http.get(base + p, { headers }, (res) => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }).on('error', reject);
        });
        return { get, close: () => new Promise(r => server.close(r)) };
    }

    console.log('\nper request:');
    await t('a route doing 5 queries records db_queries 5; concurrent requests keep their own counts; queries outside a request count in db_metrics only', async () => {
        await fresh();
        const s = await serve(app => {
            app.get('/five', async (req, res) => { for (let i = 0; i < 5; i++) { await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [i]); await sleep(2); } res.send('ok'); });
            app.get('/two', async (req, res) => { for (let i = 0; i < 2; i++) { await sleep(3); await db.promise(`SELECT name FROM ${probe} WHERE id = $1`, [i]); } res.send('ok'); });
        });
        try { await Promise.all([s.get('/five'), s.get('/two'), s.get('/two')]); } finally { await s.close(); }
        await db.promise(`SELECT count(1) FROM ${probe}`);                       // no request around it
        await T.flushNow();
        const h = (await rows('http_metrics')).map(r => ({ route: r.route, requests: +r.requests, q: +r.db_queries, ms: +r.db_ms, qmax: +r.db_queries_max, qcount: +r.db_queries_count }));
        const five = h.find(r => r.route === '/five'), two = h.find(r => r.route === '/two');
        assert.deepStrictEqual([five.requests, five.q, five.qmax], [1, 5, 5], JSON.stringify(h));
        assert.deepStrictEqual([two.requests, two.q, two.qmax], [2, 4, 2], JSON.stringify(h));
        assert.ok(five.ms > 0 && five.qcount === 1);
        const outside = (await dbRows()).find(r => r.fingerprint === `SELECT count(?) FROM ${probe}`);
        assert.strictEqual(outside.calls, 1);
    });
    await t('slow statements are sampled with the request\'s route and app, capped per minute; db_metrics.slow counts them all', async () => {
        await fresh({ DMS_TELEMETRY_SLOW_MS: '1', DMS_TELEMETRY_SLOW_MAX: '2' });
        const slowSql = db.type === 'postgres'
            ? `SELECT pg_sleep(0.005), $1::text AS tag`
            : `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 300000) SELECT count(1), $1 AS tag FROM n`;
        const s = await serve(app => app.get('/dms-admin/:app/heavy', async (req, res) => { for (let i = 0; i < 4; i++) await db.promise(slowSql, [SECRET]); res.send('ok'); }));
        try { await s.get('/dms-admin/siteS/heavy'); } finally { await s.close(); }
        await T.flushNow();
        const samples = await rows('slow_queries');
        assert.strictEqual(samples.length, 2, JSON.stringify(samples));
        assert.ok(samples.every(r => r.db === dbName && r.app === 'siteS' && r.kind === 'api' && r.route === '/dms-admin/:app/heavy' && +r.ms >= 1), JSON.stringify(samples));
        const m = (await dbRows()).find(r => r.slow > 0);
        assert.strictEqual(m.slow, 4);
        assert.ok(!(await allTelemetryText()).includes(SECRET));
    });

    await t('every statement keeps its caller: the Falcor route, the route template, the middleware before routing, a background function; a route\'s statements still count for its request; queryCallers and slow samples name it', async () => {
        await fresh({ DMS_TELEMETRY_SLOW_MS: '100000' });
        const [byId] = falcor.wrapRoutes([
            { route: 'dms.data[{keys:app}].byId[{keys:ids}]', get: async function () { await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [1]); await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [2]); return []; } },
        ]);
        const s = await serve(app => {
            app.use((req, res, next) => { db.promise(`SELECT name FROM ${probe} WHERE id = $1`, [9]).then(() => next(), next); });   // like the sign-in check
            app.use('/graph', async (req, res) => {
                req._falcorContext = { method: 'get' };
                await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [3]);                     // in /graph, outside any route
                await byId.get.call({ requestApp: 'siteC' }, ['dms', 'data', ['siteC'], 'byId', [1]]);
                res.json({});
            });
            app.get('/plain/:id', async (req, res) => { await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [4]); res.send('ok'); });
        });
        try { await s.get('/graph?method=get'); await s.get('/plain/7'); } finally { await s.close(); }
        await (async function pollTheQueue() { await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [5]); })();
        await T.flushNow();
        const shape = `SELECT * FROM ${probe} WHERE id = ?`;
        const callers = (await dbRows()).filter(r => r.fingerprint === shape).map(r => [r.caller, r.calls]).sort();
        assert.deepStrictEqual(callers, [
            ['/graph, outside a Falcor route', 1],
            ['/plain/:id', 1],
            ['[background] tests/test-telemetry-db.js:pollTheQueue', 1],
            ['falcor get dms.data[{keys:app}].byId[{keys:ids}]', 2],
        ]);
        const mw = (await dbRows()).filter(r => r.fingerprint === `SELECT name FROM ${probe} WHERE id = ?`).map(r => r.caller).sort();
        assert.deepStrictEqual(mw, ['/graph, outside a Falcor route', '[before a route]']);
        const g = (await rows('http_metrics')).find(r => r.route === '/graph:get');
        assert.strictEqual(+g.db_queries, 4, 'the middleware, /graph and the route\'s two all count for the request');
        const c = await read.queryCallers(db, { from: START - 60 * MIN, to: START + 60 * MIN, fingerprint: shape, now: START + MIN });
        assert.strictEqual(c.length, 4);
        assert.deepStrictEqual(c.map(x => x.calls).reduce((a, b) => a + b, 0), 5);
        assert.ok(c.every(x => x.mean_ms !== null && x.p95 !== undefined), JSON.stringify(c));
    });
    await t('a slow sample names its caller', async () => {
        await fresh({ DMS_TELEMETRY_SLOW_MS: '1' });
        const slowSql = db.type === 'postgres' ? `SELECT pg_sleep(0.005) AS slept`
            : `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 300000) SELECT count(1) AS slept FROM n`;
        const [route] = falcor.wrapRoutes([{ route: 'uda[{keys:env}].sources.length', get: async () => { await db.promise(slowSql); return []; } }]);
        await route.get.call({}, ['uda', ['e'], 'sources', 'length']);
        await T.flushNow();
        const fp = (await dbRows()).find(r => r.slow > 0).fingerprint;
        const samples = await read.slowSamples(db, { from: START - 60 * MIN, to: START + 60 * MIN, fingerprint: fp });
        assert.ok(samples.length >= 1 && samples.every(x => x.caller === 'falcor get uda[{keys:env}].sources.length'), JSON.stringify(samples));
    });

    console.log('\nfalcor routes:');
    await t('get, set and call keyed by pattern with paths and returned values; a throwing handler counts an error and still throws', async () => {
        await fresh();
        const [get, set, call, bad] = falcor.wrapRoutes([
            { route: 'dms.data[{keys:app}].byId[{keys:ids}][{keys:attrs}]', get: async function (pathSet) { return pathSet[4].map(id => ({ path: ['x', id], value: this.requestApp })); } },
            { route: 'dms.data.edit', set: (jsonGraph) => ({ jsonGraph }) },
            { route: 'dms.data.create', call: async () => [{ path: ['a'], value: 1 }, { path: ['b'], value: 2 }] },
            { route: 'dms.data.broken', get: () => { throw new Error('boom'); } },
        ]);
        const self = { requestApp: 'siteF' };
        const r = await get.get.call(self, ['dms', 'data', ['siteF'], 'byId', [1, 2, 3], ['data', 'type']]);
        assert.strictEqual(r.length, 3);
        assert.strictEqual(r[0].value, 'siteF', 'handlers keep their `this`');
        assert.deepStrictEqual(set.set.call(self, { a: 1 }), { jsonGraph: { a: 1 } });
        assert.strictEqual((await call.call.call(self, ['dms', 'data', 'create'], [])).length, 2);
        assert.throws(() => bad.get.call(self, ['dms', 'data', 'broken']), /boom/);
        await T.flushNow();
        const f = (await rows('falcor_metrics')).map(x => ({ route: x.route, method: x.method, app: x.app, calls: +x.calls, errors: +x.errors, paths: +x.paths, returned: +x.returned }));
        const by = (route) => f.find(x => x.route === route);
        assert.deepStrictEqual(by('dms.data[{keys:app}].byId[{keys:ids}][{keys:attrs}]'), { route: 'dms.data[{keys:app}].byId[{keys:ids}][{keys:attrs}]', method: 'get', app: 'siteF', calls: 1, errors: 0, paths: 6, returned: 3 });
        assert.deepStrictEqual([by('dms.data.edit').method, by('dms.data.edit').returned], ['set', 1]);
        assert.deepStrictEqual([by('dms.data.create').method, by('dms.data.create').returned], ['call', 2]);
        assert.deepStrictEqual([by('dms.data.broken').errors, by('dms.data.broken').returned], [1, 0]);
        assert.strictEqual(falcor.pathCount(['a', { from: 0, to: 9 }, ['x', 'y']]), 20);
    });

    console.log('\nsync:');
    await t('bootstrap, delta, a tooLarge delta and push: changes, changes_max, too_large and behind_max', async () => {
        await fresh();
        syncTelemetry.record('siteY', 'bootstrap', { changes: 120, ms: 40 });
        syncTelemetry.record('siteY', 'delta', { changes: 3, behind: 3, ms: 5 });
        syncTelemetry.record('siteY', 'delta', { changes: 9000, tooLarge: true, behind: 9000, ms: 8 });
        syncTelemetry.record('siteY', 'push', { changes: 1, ms: 12 });
        await T.flushNow();
        const s = (await rows('sync_metrics')).map(x => ({ op: x.op, calls: +x.calls, changes: +x.changes, changes_max: +x.changes_max, too_large: +x.too_large, behind_max: x.behind_max === null ? null : +x.behind_max }));
        const op = (o) => s.find(x => x.op === o);
        assert.deepStrictEqual(op('delta'), { op: 'delta', calls: 2, changes: 9003, changes_max: 9000, too_large: 1, behind_max: 9000 });
        assert.deepStrictEqual([op('bootstrap').changes, op('push').calls, op('push').behind_max], [120, 1, null]);
    });

    console.log('\npg_stat_statements:');
    await t('deltas between snapshots; a stats reset never gives a negative delta; a missing extension records nothing', async () => {
        await fresh();
        let stats = [{ queryid: '11', query: 'SELECT  * FROM a WHERE id = $1', calls: 10, total_ms: 100, rows: 10, shared_blks_hit: 50, shared_blks_read: 5, temp_blks_written: 0 }];
        const fake = (ext) => ({
            type: 'postgres', config: { host: 'h', port: 5432, database: ext ? 'withext' : 'noext' },
            query: async (sql) => ({ rows: /pg_extension/.test(sql) ? (ext ? [{ '?column?': 1 }] : []) : stats.map(r => ({ ...r })) }),
        });
        const dbs = [['dms-main', fake(true)], ['dms-alias', fake(true)], ['dama-x', fake(false)]];
        const s1 = await pgStatements.snapshot({ databases: dbs });
        assert.deepStrictEqual(s1, { 'dms-main': 0 }, 'baseline records nothing; the alias of the same database is skipped; no extension: nothing');
        stats = [{ ...stats[0], calls: 25, total_ms: 160, rows: 25, shared_blks_hit: 80, shared_blks_read: 6 },
                 { queryid: '22', query: 'SELECT 2', calls: 4, total_ms: 1, rows: 4, shared_blks_hit: 0, shared_blks_read: 0, temp_blks_written: 0 }];
        assert.deepStrictEqual(await pgStatements.snapshot({ databases: dbs }), { 'dms-main': 1 });
        now += MIN;                                                    // the next tick, a minute row of its own
        stats = [{ ...stats[0], calls: 3, total_ms: 9, rows: 3, shared_blks_hit: 2, shared_blks_read: 1 }];   // pg_stat_statements_reset()
        await pgStatements.snapshot({ databases: dbs });
        await T.flushNow();
        const p = (await rows('pg_statements')).map(x => ({ q: x.query, calls: +x.calls, total_ms: +x.total_ms, hit: +x.shared_blks_hit, read: +x.shared_blks_read }));
        assert.deepStrictEqual(p.filter(x => x.q === 'SELECT * FROM a WHERE id = $1').map(x => x.calls).sort((a, b) => a - b), [3, 15]);
        assert.ok(p.every(x => x.calls >= 0 && x.total_ms >= 0 && x.hit >= 0 && x.read >= 0));
        assert.ok(!p.some(x => x.q === 'SELECT 2'), 'a statement seen once is only a baseline');
        const top = await read.pgStatements(db, { from: START - MIN, to: START + 5 * MIN });
        assert.strictEqual(top[0].calls, 18);
        assert.strictEqual(top[0].cache_hit_pct, round(32 / 34 * 100));
    });

    console.log('\nreads and the health route:');
    await t('topQueries, topFalcor, requestLoad, syncLoad and slowSamples; section= on the health route', async () => {
        await fresh({ DMS_TELEMETRY_SLOW_MS: '1' });
        for (let i = 0; i < 6; i++) await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [i]);
        await db.promise(`SELECT name FROM ${probe}`);
        const s = await serve(app => app.get('/many', async (req, res) => { for (let i = 0; i < 12; i++) await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [i]); res.send('ok'); }));
        try { await s.get('/many'); await s.get('/many'); } finally { await s.close(); }
        T.count('falcor_metrics', { app: 'a', method: 'get', route: 'r1' }, { calls: 2, paths: 10, returned: 10 });
        T.observe('falcor_metrics', { app: 'a', method: 'get', route: 'r1' }, 'duration', 40);
        T.count('falcor_metrics', { app: 'b', method: 'get', route: 'r2' }, { calls: 1, paths: 1, returned: 1 });
        T.observe('falcor_metrics', { app: 'b', method: 'get', route: 'r2' }, 'duration', 5);
        syncTelemetry.record('a', 'delta', { changes: 2, behind: 2 });
        await T.flushNow();
        const range = { from: START - MIN, to: START + 5 * MIN };
        const q = await read.topQueries(db, { ...range, by: 'calls' });
        assert.strictEqual(q[0].fingerprint, `SELECT * FROM ${probe} WHERE id = ?`);
        assert.strictEqual(q[0].calls, 30);
        assert.ok(Number.isFinite(q[0].mean_ms) && Number.isFinite(q[0].p95) && Number.isFinite(q[0].max), JSON.stringify(q[0]));
        const f = await read.topFalcor(db, { ...range });
        assert.deepStrictEqual(f.map(x => [x.route, x.total_ms, x.paths_per_call]), [['r1', 40, 5], ['r2', 5, 1]]);
        assert.deepStrictEqual((await read.topFalcor(db, { ...range, app: 'b' })).map(x => x.route), ['r2']);
        const load = await read.requestLoad(db, { ...range });
        const many = load.find(x => x.route === '/many');
        assert.deepStrictEqual([many.requests, many.queries_per_request, many.queries_max], [2, 12, 12], JSON.stringify(load));
        assert.ok(many.db_share > 0 && many.db_share <= 1.5, `db_share ${many.db_share}`);
        assert.deepStrictEqual((await read.syncLoad(db, { ...range })).map(x => [x.app, x.op, x.changes, x.behind_max]), [['a', 'delta', 2, 2]]);

        const app = express();
        app.use((req, res, next) => { req.availAuthContext = { user: { email: req.get('x-email') || 'ops@avail.test' } }; next(); });
        registerTelemetryRoutes(app, { db, holdsAllSites: async (site, user) => user.email === 'ops@avail.test' });
        const server = http.createServer(app).listen(0);
        await new Promise(r => server.once('listening', r));
        const get = async (qs, email) => {
            const r = await fetch(`http://127.0.0.1:${server.address().port}/dms-admin/_telemetry/health${qs}`, { headers: email ? { 'x-email': email } : {} });
            return { status: r.status, body: await r.json() };
        };
        try {
            // the health route reads its window from the real clock: these rows are at the writer's fixed clock
            now = Date.now();
            T._reset({ db, now: clock, env: { DMS_TELEMETRY: 'on' } });
            for (let i = 0; i < 3; i++) await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [i]);
            await T.flushNow();
            const r = await get('?minutes=5&section=queries&by=calls');
            assert.strictEqual(r.status, 200);
            assert.strictEqual(r.body.section, 'queries');
            assert.ok(r.body.rows.some(x => x.fingerprint === `SELECT * FROM ${probe} WHERE id = ?` && x.calls === 3), JSON.stringify(r.body));
            assert.ok(/section must be one of/.test((await get('?section=nope')).body.error));
            assert.strictEqual((await get('?section=slow', 'someone@site.test')).status, 403);
            assert.ok(Array.isArray((await get('?minutes=5&section=load')).body.rows));
        } finally { server.close(); now = START; }
    });

    await t('change_log is untouched by timed statements, requests and a flush', async () => {
        await fresh();
        const changeLog = db.type === 'postgres' ? 'dms.change_log' : 'change_log';
        const before = (await db.query(`SELECT COALESCE(MAX(revision), 0) AS r, COUNT(1) AS n FROM ${changeLog}`)).rows[0];
        for (let i = 0; i < 20; i++) await db.promise(`SELECT * FROM ${probe} WHERE id = $1`, [i]);
        await T.flushNow();
        const after = (await db.query(`SELECT COALESCE(MAX(revision), 0) AS r, COUNT(1) AS n FROM ${changeLog}`)).rows[0];
        assert.deepStrictEqual([+after.r, +after.n], [+before.r, +before.n]);
    });

    await db.query(`DROP TABLE IF EXISTS ${probe}`);
    T._reset(); TDB._reset();
    console.log(`\n${pass} passed, ${fail} failed`);
    return fail;
}
const round = (v) => Math.round(v * 100) / 100;

if (require.main === module) {
    (async () => {
        const db = await sqliteDb();
        process.exit(await main(db) ? 1 : 0);
    })().catch(e => { console.error(e); process.exit(1); });
}

module.exports = { main };
