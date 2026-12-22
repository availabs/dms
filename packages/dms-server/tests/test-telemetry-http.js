#!/usr/bin/env node
/**
 * Server health telemetry (planning/tasks/current/observability-e2-server-health.md): the request middleware
 * (src/telemetry/http.js) over real HTTP, the process sampler (process.js), the read API (read.js) and the
 * health route.
 *
 *   node --expose-gc tests/test-telemetry-http.js                          temp SQLite
 *   node tests/postgres-docker.js run tests/test-telemetry-http-pg.js      Postgres (Docker harness)
 *
 * The writer's clock is fixed per test; every test starts from empty telemetry tables (temp or Docker databases).
 */
'use strict';

const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync } = require('fs');
const os = require('os');
const http = require('http');
const express = require('express');

const T = require('../src/telemetry');
const H = require('../src/telemetry/histogram');
const jobs = require('../src/telemetry/jobs');
const telemetryHttp = require('../src/telemetry/http');
const proc = require('../src/telemetry/process');
const read = require('../src/telemetry/read');
const { registerTelemetryRoutes } = require('../src/telemetry/routes');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 5).join('\n      ')}`); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const MIN = 60 * 1000, HOUR = 60 * MIN;
const START = Date.UTC(2026, 11, 15, 10, 0, 5);
const TABLES = ['http_metrics', 'process_metrics', 'pool_metrics'];

async function sqliteDb() {
    const { SqliteAdapter } = require('../src/db/adapters/sqlite');
    const { runMigrationFile } = require('../src/db');
    const dir = mkdtempSync(join(os.tmpdir(), 'telemetry-http-'));
    const db = new SqliteAdapter({ filename: join(dir, 'dms.sqlite') });
    const run = async (file) => { for (const s of readFileSync(join(__dirname, '../src/db/sql/dms', file), 'utf8').split(';').filter(x => x.trim())) await db.query(s + ';'); };
    await run('dms.sqlite.sql');
    await run('change_log.sqlite.sql');
    await runMigrationFile(db, 'sql/dms', 'migrate_dms_core');
    return db;
}

async function main(db) {
    let now = START;
    const clock = () => now;
    const tbl = (n) => T.tableOf(db, n);
    const rows = async (n, where = '') => (await db.query(`SELECT * FROM ${tbl(n)} ${where}`)).rows;

    async function fresh(env = {}) {
        T._reset({ db, now: clock, env: { DMS_TELEMETRY: 'on', ...env } });
        telemetryHttp._reset({ env: { DMS_TELEMETRY_HTTP: 'on', ...env }, resolve: async () => '' });
        await T.ensureTables(db);
        for (const n of TABLES) { await db.query(`DELETE FROM ${tbl(n)}`); await db.query(`DELETE FROM ${tbl(`${n}_hourly`)}`); }
        await db.query(`DELETE FROM ${tbl('job_state')}`);
    }

    // An Express app with the middleware first, as src/index.js mounts it.
    async function serve(setup) {
        const app = express();
        app.use(telemetryHttp.middleware());
        setup(app);
        app.use((req, res) => res.status(404).send('nope'));
        const server = http.createServer(app).listen(0);
        await new Promise(r => server.once('listening', r));
        const base = `http://127.0.0.1:${server.address().port}`;
        // http.get rather than fetch: fetch won't send a Host header of our choosing
        const get = (p, headers = {}) => new Promise((resolve, reject) => {
            http.get(base + p, { headers }, (res) => { res.resume(); res.on('end', () => resolve(res)); }).on('error', reject);
        });
        return { base, get, close: () => new Promise(r => server.close(r)) };
    }
    const httpRows = async () => {
        await T.flushNow();
        return (await rows('http_metrics')).map(r => ({ ...r, requests: +r.requests, errors: +r.errors, refused: +r.refused, timeouts: +r.timeouts, aborted: +r.aborted }));
    };
    const one = (list, pred, what) => { const m = list.filter(pred); assert.strictEqual(m.length, 1, `${what}: ${JSON.stringify(list.map(r => [r.kind, r.route, r.status_class, r.app]))}`); return m[0]; };

    console.log('request middleware:');
    await t('a matched route is keyed by its template, a router by its mount path too; never the raw URL', async () => {
        await fresh();
        const s = await serve(app => {
            app.get('/dms-admin/:app/access-log', (req, res) => res.json({}));
            const r = express.Router();
            r.get('/items/:id', (req, res) => res.send('ok'));
            app.use('/api', r);
            app.get('/sync/delta', (req, res) => res.json({}));
        });
        try {
            await s.get('/dms-admin/siteA/access-log');
            await s.get('/dms-admin/siteB/access-log');
            await s.get('/api/items/17?x=1');
            await s.get('/api/items/18');
            await s.get('/sync/delta');
        } finally { await s.close(); }
        const list = await httpRows();
        const a = list.filter(r => r.route === '/dms-admin/:app/access-log');
        assert.deepStrictEqual(a.map(r => r.app).sort(), ['siteA', 'siteB']);        // :app is the app
        assert.ok(a.every(r => r.kind === 'api' && r.method === 'GET' && r.status_class === '2xx'));
        assert.strictEqual(one(list, r => r.route === '/api/items/:id', 'router').requests, 2);
        assert.strictEqual(one(list, r => r.route === '/sync/delta', 'sync').kind, 'sync');
        assert.ok(!list.some(r => /siteA|17|18/.test(r.route)));
    });

    await t('/graph by Falcor method; SSR as [ssr], its assets by class; a site page and its files; 200 random paths make one [unmatched] key', async () => {
        await fresh();
        const s = await serve(app => {
            app.use('/graph', (req, res) => { req._falcorContext = { method: req.query.method }; res.json({}); });
            app.use('/site', (req, res, next) => { req.telemetryRoute = { kind: 'site', route: null }; res.send('x'); });
        });
        const ssr = await serve(app => {
            app.use(telemetryHttp.mark('ssr'));
            app.use('*', (req, res) => res.send('<html>'));
        });
        try {
            await s.get('/graph?method=get'); await s.get('/graph?method=call'); await s.get('/graph?method=bogus');
            await s.get('/site/about'); await s.get('/site/assets/app.css');
            for (let i = 0; i < 200; i++) await s.get(`/wp-admin/${i}.php?x=${i}`);
            await ssr.get('/my_docs/page'); await ssr.get('/assets/index-abc.js'); await ssr.get('/img/logo.png');
        } finally { await s.close(); await ssr.close(); }
        const list = await httpRows();
        assert.ok(one(list, r => r.route === '/graph:get', 'graph get').kind === 'graph');
        one(list, r => r.route === '/graph:call', 'graph call');
        one(list, r => r.route === '/graph:unknown', 'graph unknown');
        assert.strictEqual(one(list, r => r.route === '[site page]', 'site page').kind, 'site');
        assert.strictEqual(one(list, r => r.route === '[static css]', 'site css').kind, 'site');
        const un = one(list, r => r.route === '[unmatched]', 'unmatched');
        assert.strictEqual(un.requests, 200); assert.strictEqual(un.status_class, '4xx'); assert.strictEqual(un.kind, 'unmatched');
        assert.strictEqual(one(list, r => r.route === '[ssr]', 'ssr').kind, 'ssr');
        assert.strictEqual(one(list, r => r.route === '[static js]', 'ssr js').kind, 'static');
        one(list, r => r.route === '[static image]', 'ssr image');
    });

    await t('a /graph 5xx keeps a sample with the reason, client IP, user agent, referring page and paths; a 200 keeps none', async () => {
        await fresh();
        const errors = require('../src/telemetry/errors');
        errors._reset({ env: { DMS_TELEMETRY: 'on' } });
        for (const n of ['error_samples', 'error_metrics']) await db.query(`DELETE FROM ${tbl(n)}`);
        const falcorExpress = require('../src/utils/falcor-express/src');
        const observable = (fail) => ({ subscribe: (ok, bad) => { if (fail) bad(new Error('relation "dms_x.data_items" does not exist')); else ok({ jsonGraph: {} }); return { dispose() {} }; } });
        const s = await serve(app => app.use('/graph', falcorExpress.dataSourceRoute(() => ({
            get: (paths) => observable(JSON.stringify(paths).includes('broken')),
        }))));
        const paths = (p) => encodeURIComponent(JSON.stringify(p));
        const ua = { 'user-agent': 'curl/8.5.0', referer: 'https://site.test/docs/page?token=abc' };
        try {
            await s.get(`/graph?method=get&paths=${paths([['dms', 'data', 'broken+page', 'byIndex', { from: 0, to: 9 }, 'id']])}`, ua);
            await s.get('/graph', ua);                                                        // no method: a 500 from falcor-express itself
            await s.get(`/graph?method=get&paths=${paths([['dms', 'data', 'fine+page', 'length']])}`, ua);   // 200: no sample
        } finally { await s.close(); }
        await T.flushNow();
        const samples = (await rows('error_samples', `WHERE source = 'graph'`)).sort((a, b) => String(a.kind).localeCompare(String(b.kind)));
        assert.deepStrictEqual(samples.map(r => [r.type, r.kind, r.route]), [['HTTP 500', 'get', '/graph'], ['HTTP 500', 'unknown', '/graph']]);
        const [routeErr, noMethod] = samples;
        assert.strictEqual(noMethod.message, 'Request not supported');
        assert.match(noMethod.request, /^GET \/graph$/);
        assert.match(routeErr.message, /^relation .* does not exist$/);
        assert.strictEqual(routeErr.request, 'get {"paths":[["dms","data","broken+page","byIndex",{"from":0,"to":9},"id"]]}');
        for (const r of samples) {
            assert.strictEqual(r.client_ip, '127.0.0.1');                                    // ::ffff: dropped
            assert.strictEqual(r.user_agent, 'curl/8.5.0');
            assert.strictEqual(r.referer, 'https://site.test/docs/page');                     // no query string
            assert.strictEqual(r.stack, null);
        }
        const counts = await rows('error_metrics', `WHERE source = 'graph'`);
        assert.strictEqual(counts.reduce((n, r) => n + +r.count, 0), 2);
        assert.strictEqual((await rows('error_samples', `WHERE source <> 'graph'`)).length, 0);
    });

    await t('status classes: errors = 5xx, refused = 401/403, timeouts = 408; a client abort counts once', async () => {
        await fresh();
        let closed;
        const sawClose = new Promise(r => { closed = r; });
        const s = await serve(app => {
            app.get('/s/:code', (req, res) => res.status(+req.params.code).send('x'));
            app.get('/hang', (req, res) => { res.on('close', () => setTimeout(closed, 20)); });   // never answers
        });
        try {
            for (const c of [200, 201, 302, 401, 403, 404, 408, 500, 503]) await s.get(`/s/${c}`);
            const ac = new AbortController();
            const p = fetch(s.base + '/hang', { signal: ac.signal }).catch(() => {});
            await sleep(50); ac.abort(); await p; await sawClose;
        } finally { await s.close(); }
        const list = (await httpRows()).filter(r => r.route === '/s/:code');
        const by = Object.fromEntries(list.map(r => [r.status_class, r]));
        assert.strictEqual(by['2xx'].requests, 2);
        assert.strictEqual(by['3xx'].requests, 1);
        assert.strictEqual(by['4xx'].requests, 4); assert.strictEqual(by['4xx'].refused, 2); assert.strictEqual(by['4xx'].timeouts, 1);
        assert.strictEqual(by['5xx'].requests, 2); assert.strictEqual(by['5xx'].errors, 2);
        const hang = (await rows('http_metrics')).filter(r => r.route === '/hang');
        assert.strictEqual(hang.length, 1); assert.strictEqual(hang[0].status_class, 'aborted');
        assert.strictEqual(+hang[0].requests, 1); assert.strictEqual(+hang[0].aborted, 1);
    });

    await t('duration: a route that sleeps 120 ms lands in the (100, 250] bucket', async () => {
        await fresh();
        const s = await serve(app => app.get('/slow', async (req, res) => { await sleep(120); res.send('ok'); }));
        try { await s.get('/slow'); } finally { await s.close(); }
        const [r] = (await httpRows()).filter(x => x.route === '/slow');
        const b = T.parseBuckets(r.duration_buckets);
        assert.strictEqual(b[H.BOUNDS.indexOf(250)], 1, JSON.stringify(b));
        assert.ok(+r.duration_max >= 119 && +r.duration_max < 250, r.duration_max);
    });

    await t('app: X-DMS-App wins; by Host after the cache fills; tenants never share an app', async () => {
        await fresh();
        const lookups = [];
        telemetryHttp._reset({ resolve: async (host) => { lookups.push(host); return { 'tenant1.hub.test': 'app_one', 'tenant2.hub.test': 'app_two' }[host] || ''; } });
        const s = await serve(app => app.get('/page', (req, res) => res.send('ok')));
        try {
            await s.get('/page', { 'x-dms-app': 'named_app', host: 'tenant1.hub.test' });
            await s.get('/page', { host: 'tenant1.hub.test' });            // miss: '' and the lookup starts
            await sleep(20);
            await s.get('/page', { host: 'tenant1.hub.test' });
            await s.get('/page', { host: 'tenant2.hub.test:443' });
            await sleep(20);
            await s.get('/page', { host: 'tenant2.hub.test' });
        } finally { await s.close(); }
        const list = (await httpRows()).filter(r => r.route === '/page');
        const n = (app) => list.filter(r => r.app === app).reduce((a, r) => a + r.requests, 0);
        assert.strictEqual(n('named_app'), 1);
        assert.strictEqual(n('app_one'), 1);
        assert.strictEqual(n('app_two'), 1);
        assert.strictEqual(n(''), 2);
        assert.strictEqual(lookups.filter(h => h === 'tenant1.hub.test').length, 1, 'one lookup per host');
    });

    await t('DMS_TELEMETRY_HTTP=off and DMS_TELEMETRY=off record nothing', async () => {
        for (const env of [{ DMS_TELEMETRY_HTTP: 'off' }, { DMS_TELEMETRY: 'off' }]) {
            await fresh(env);
            const s = await serve(app => app.get('/x', (req, res) => res.send('ok')));
            try { await s.get('/x'); } finally { await s.close(); }
            assert.strictEqual((await httpRows()).length, 0, JSON.stringify(env));
        }
    });

    console.log('\nprocess sampler:');
    await t('CPU, memory, loop delay, GC, pools and ws stats in one row per minute; off means no sampler', async () => {
        await fresh();
        proc._setSources({
            ws: () => ({ clients: 3, rooms: 2, broadcasts: 5, broadcastKB: 1.5 }),
            pools: () => [{ name: 'dms-postgres', total: 10, idle: 0, waiting: 4 }, { name: 'auth', total: 2, idle: 2, waiting: 0 }],
        });
        proc.start({ DMS_TELEMETRY: 'on' });                          // samples once at start
        try {
            await sleep(120);                                         // the delay monitor measures from its first turn (100 ms)
            const until = Date.now() + 300; while (Date.now() < until) { /* busy: the loop stalls past a whole interval */ }
            await sleep(30);
            if (global.gc) global.gc();
            await sleep(10);
            proc.sample();
        } finally { proc.stop(); }
        await T.flushNow();
        const [p] = await rows('process_metrics');
        assert.strictEqual(+p.samples, 2);
        assert.ok(+p.rss_mb > 10 && +p.heap_used_mb > 1 && +p.heap_limit_mb > +p.heap_used_mb, JSON.stringify(p));
        assert.ok(+p.loop_max_ms >= 150, `loop_max_ms ${p.loop_max_ms}`);
        assert.ok(+p.cpu_user_ms + +p.cpu_system_ms >= 100, `cpu ${p.cpu_user_ms}+${p.cpu_system_ms}`);
        if (global.gc) assert.ok(+p.gc_count >= 1, `gc_count ${p.gc_count}`);
        assert.strictEqual(+p.ws_clients, 3); assert.strictEqual(+p.sync_rooms, 2); assert.strictEqual(+p.ws_broadcasts, 10);
        const pools = Object.fromEntries((await rows('pool_metrics')).map(r => [r.pool, r]));
        assert.strictEqual(+pools['dms-postgres'].waiting, 4); assert.strictEqual(+pools['dms-postgres'].waiting_samples, 2);
        assert.strictEqual(+pools['dms-postgres'].idle_min, 0); assert.strictEqual(+pools.auth.waiting_samples, 0);

        for (const env of [{ DMS_TELEMETRY_PROCESS: 'off' }, { DMS_TELEMETRY: 'off' }]) {
            await fresh();
            proc.start(env);
            proc.stop();
            await T.flushNow();
            assert.strictEqual((await rows('process_metrics')).length, 0, JSON.stringify(env));
        }
    });

    await t('the real ws and pool accessors answer', async () => {
        const ws = require('../src/routes/sync/ws').stats();
        assert.deepStrictEqual(Object.keys(ws).sort(), ['broadcastKB', 'broadcasts', 'clients', 'rooms']);
        assert.ok(Array.isArray(require('../src/db').listPools()));
    });

    console.log('\nread API:');
    await t('rate, error rate and percentiles match hand-computed values; per-app filter; minute series', async () => {
        await fresh();
        const key = (app, status_class = '2xx') => ({ app, kind: 'api', method: 'GET', route: '/r', status_class });
        for (let m = 0; m < 10; m++) {                               // 10 minutes, 10 requests each for app a
            now = START + m * MIN;
            for (let i = 0; i < 10; i++) {
                const err = m === 0 && i < 2;                        // 2 errors in all
                const k = key('a', err ? '5xx' : '2xx');
                T.count('http_metrics', k, { requests: 1, errors: err ? 1 : 0 });
                T.observe('http_metrics', k, 'duration', i === 9 ? 2000 : 8);   // 90 % at 8 ms, 10 % at 2 s
            }
            T.count('http_metrics', key('b'), { requests: 1 });
        }
        await T.flushNow();
        const from = START - 5000, to = START + 10 * MIN - 5000;
        const g = await read.golden(db, { from, to, by: 'app', now: START + 11 * MIN });
        const a = g.find(x => x.app === 'a'), b = g.find(x => x.app === 'b');
        assert.strictEqual(a.requests, 100); assert.strictEqual(a.errors, 2); assert.strictEqual(a.error_rate, 0.02);
        assert.strictEqual(a.rate_per_min, 10);
        assert.ok(a.p50 > 5 && a.p50 <= 10, `p50 ${a.p50}`);
        assert.ok(a.p95 > 1000 && a.p95 <= 2000, `p95 ${a.p95}`);
        assert.strictEqual(a.max, 2000);
        assert.strictEqual(b.requests, 10);
        const onlyB = await read.golden(db, { from, to, app: 'b', by: 'route', now: START + 11 * MIN });
        assert.deepStrictEqual(onlyB.map(x => [x.app, x.requests]), [['b', 10]]);
        const series = await read.golden(db, { from, to, app: 'a', by: 'minute', now: START + 11 * MIN });
        assert.strictEqual(series.length, 10); assert.ok(series.every(x => x.requests === 10 && x.rate_per_min === 10));
        assert.strictEqual(series[0].errors, 2);
    });

    await t('a long window reads the hourly rollup plus the minutes it hasn\'t reached, with the same totals', async () => {
        await fresh();
        const k = { app: 'a', kind: 'api', method: 'GET', route: '/r', status_class: '2xx' };
        const hour0 = START - (START % HOUR);
        for (const off of [5 * MIN, 30 * MIN, HOUR + 10 * MIN, 2 * HOUR + 1 * MIN]) {    // the last is past the rollup
            now = hour0 + off;
            T.count('http_metrics', k, { requests: 3 }); T.observe('http_metrics', k, 'duration', 40);
        }
        await T.flushNow();
        await jobs.runJobs({ db, now: hour0 + 2 * HOUR + 5 * MIN, force: true });
        assert.ok((await rows('http_metrics_hourly')).length >= 2, 'rolled up');
        const opts = { from: hour0 - 3 * 24 * HOUR, to: hour0 + 3 * HOUR, by: 'all', now: hour0 + 2 * HOUR + 5 * MIN };
        const [all] = await read.golden(db, opts);
        assert.strictEqual(all.requests, 12);
        assert.ok(all.p95 > 25 && all.p95 <= 50, `p95 ${all.p95}`);
        const hours = await read.golden(db, { ...opts, by: 'hour' });
        assert.deepStrictEqual(hours.map(x => x.requests), [6, 3, 3]);
    });

    await t('saturation: CPU %, heap %, loop and pools per process', async () => {
        await fresh();
        now = START;
        for (let i = 0; i < 6; i++) T.count('process_metrics', {}, { samples: 1, cpu_user_ms: 2000, cpu_system_ms: 1000, rss_mb: 200 + i, heap_used_mb: 75, heap_limit_mb: 100, loop_p99_ms: 20 + i, loop_max_ms: 90 });
        T.count('pool_metrics', { pool: 'dms' }, { samples: 6, total: 10, idle_min: 0, waiting: 3, waiting_samples: 3 });
        await T.flushNow();
        const s = await read.saturation(db, { from: START - MIN, to: START + MIN, by: 'minute', now: START + MIN });
        assert.strictEqual(s.processes.length, 1);
        const p = s.processes[0];
        assert.strictEqual(p.cpu_pct, 30);                            // 18 s of CPU over 60 s of samples
        assert.strictEqual(p.heap_pct, 75); assert.strictEqual(p.rss_mb, 205); assert.strictEqual(p.loop_p99_ms, 25);
        assert.deepStrictEqual(s.pools.map(x => [x.pool, x.waiting_max, x.waiting_pct]), [['dms', 3, 50]]);
        assert.strictEqual(s.series.length, 1);
    });

    console.log('\nhealth route and sync:');
    await t('GET /dms-admin/_telemetry/health: 401 signed out, 403 for an app admin, 200 with golden + saturation for a holder of all-sites, saturation=0 leaves it out', async () => {
        await fresh();
        T._reset({ db, env: { DMS_TELEMETRY: 'on' } });             // real clock: the route's window is now
        T.count('http_metrics', { app: 'a', kind: 'api', method: 'GET', route: '/r', status_class: '2xx' }, { requests: 4 });
        await T.flushNow();
        const app = express();
        app.use((req, res, next) => { const e = req.get('x-email'); req.availAuthContext = e ? { user: { email: e } } : {}; next(); });
        registerTelemetryRoutes(app, { db, holdsAllSites: async (site, user) => user.email === 'ops@avail.test' });
        const server = http.createServer(app).listen(0);
        await new Promise(r => server.once('listening', r));
        const get = (q, email) => fetch(`http://127.0.0.1:${server.address().port}/dms-admin/_telemetry/health${q}`, { headers: email ? { 'x-email': email } : {} });
        try {
            assert.strictEqual((await get('')).status, 401);
            assert.strictEqual((await get('', 'admin@site.test')).status, 403);
            const r = await get('?minutes=10&by=app', 'ops@avail.test');
            assert.strictEqual(r.status, 200);
            const body = await r.json();
            assert.strictEqual(body.by, 'app');
            assert.deepStrictEqual(body.golden.map(x => [x.app, x.requests]), [['a', 4]]);
            assert.ok(Array.isArray(body.saturation.processes) && Array.isArray(body.saturation.pools));
            const lean = await (await get('?minutes=10&by=app&saturation=0', 'ops@avail.test')).json();
            assert.deepStrictEqual(lean.golden, body.golden);
            assert.ok(!('saturation' in lean) && lean.by === 'app' && lean.from && lean.to);
            // a window by from / to (E6b: the Ops page's narrowed window and previous period), and a series' bucket size
            const now = Date.now();
            const win = await (await get(`?from=${now - 10 * 60000}&to=${now + 60000}&by=minute`, 'ops@avail.test')).json();
            assert.strictEqual(win.step_ms, 60000);
            assert.deepStrictEqual(win.golden.map(x => x.requests), [4]);
            assert.ok(Array.isArray(win.saturation.series) && win.saturation.series.every(x => 'pool_waiting_pct' in x));
            const iso = await (await get(`?from=${new Date(now - 10 * 60000).toISOString()}&to=${new Date(now + 60000).toISOString()}&by=app&saturation=0`, 'ops@avail.test')).json();
            assert.deepStrictEqual(iso.golden.map(x => [x.app, x.requests]), [['a', 4]]);
            const before = await (await get(`?from=${now - 3 * 86400000}&to=${now - 2 * 86400000}&by=hour&saturation=0`, 'ops@avail.test')).json();
            assert.deepStrictEqual([before.step_ms, before.golden.length], [3600000, 0]);
            const longMinutes = await (await get('?minutes=10080&by=minute&saturation=0', 'ops@avail.test')).json();
            assert.strictEqual(longMinutes.step_ms, 3600000, 'a week of minute buckets reads the hourly rollup');
            for (const bad of ['?from=x&to=1', `?from=${now}&to=${now - 1}`, `?from=${now}`]) {
                assert.match((await (await get(bad, 'ops@avail.test')).json()).error, /from and to/, bad);
            }
        } finally { server.close(); }
    });

    await t('change_log is untouched by a burst of requests and a flush', async () => {
        await fresh();
        const changeLog = db.type === 'postgres' ? 'dms.change_log' : 'change_log';
        const before = (await db.query(`SELECT COALESCE(MAX(revision), 0) AS r, COUNT(1) AS n FROM ${changeLog}`)).rows[0];
        const s = await serve(app => app.get('/x', (req, res) => res.send('ok')));
        try { for (let i = 0; i < 50; i++) await s.get('/x'); } finally { await s.close(); }
        await T.flushNow();
        const after = (await db.query(`SELECT COALESCE(MAX(revision), 0) AS r, COUNT(1) AS n FROM ${changeLog}`)).rows[0];
        assert.deepStrictEqual([+after.r, +after.n], [+before.r, +before.n]);
    });

    proc._setSources({ ws: () => null, pools: () => [] });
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
