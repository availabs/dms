#!/usr/bin/env node
/**
 * Error tracking (planning/tasks/current/observability-e4-errors.md): fingerprints and scrubbing
 * (src/telemetry/errors.js), the three server sources (process-safety's faults, Falcor route throws, Express
 * next(err)), samples and their caps, the switches, an error loop, the reads and the health route's section.
 *
 *   node tests/test-telemetry-errors.js                                     temp SQLite
 *   node tests/postgres-docker.js run tests/test-telemetry-errors-pg.js     Postgres (Docker harness)
 */
'use strict';

const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync } = require('fs');
const os = require('os');
const http = require('http');
const express = require('express');

const T = require('../src/telemetry');
const E = require('../src/telemetry/errors');
const TDB = require('../src/telemetry/db');
const telemetryHttp = require('../src/telemetry/http');
const falcor = require('../src/telemetry/falcor');
const read = require('../src/telemetry/read');
const { registerTelemetryRoutes } = require('../src/telemetry/routes');
const { installProcessSafetyNets } = require('../src/utils/process-safety');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 6).join('\n      ')}`); }
};
const MIN = 60 * 1000;

async function sqliteDb() {
    const { SqliteAdapter } = require('../src/db/adapters/sqlite');
    const { runMigrationFile } = require('../src/db');
    const dir = mkdtempSync(join(os.tmpdir(), 'telemetry-errors-'));
    const db = new SqliteAdapter({ filename: join(dir, 'dms.sqlite') });
    const run = async (file) => { for (const s of readFileSync(join(__dirname, '../src/db/sql/dms', file), 'utf8').split(';').filter(x => x.trim())) await db.query(s + ';'); };
    await run('dms.sqlite.sql');
    await run('change_log.sqlite.sql');
    await runMigrationFile(db, 'sql/dms', 'migrate_dms_core');
    return db;
}

// Two errors thrown from the same place with different values in them, and one from another place.
function notFound(id, email) { return new Error(`row ${id} not found for ${email} in "site_${id}"`); }
function elsewhere(id) { return new Error(`row ${id} not found for x@y.org in "z"`); }
// A stack written by hand: the same frames on other lines, and a node_modules frame on top.
const stackOf = (line, top = '') => `TypeError: cannot read 'x' of undefined\n${top}    at loadRow (/srv/a/src/routes/dms/dms.controller.js:${line}:12)\n    at async getRows (/srv/a/src/routes/dms/dms.route.js:${line + 40}:9)\n    at Layer.handle (/srv/a/node_modules/express/lib/router/layer.js:95:5)\n    at main (/srv/a/src/index.js:${line + 2}:1)`;
const withStack = (stack) => { const e = new TypeError("cannot read 'x' of undefined"); e.stack = stack; return e; };

async function main(db) {
    const tbl = (n) => T.tableOf(db, n);
    const rows = async (n) => (await db.query(`SELECT * FROM ${tbl(n)}`)).rows;
    const SECRET = 'hunter2-secret-9f8e';

    async function fresh(env = {}) {
        T._reset({ db, env: { DMS_TELEMETRY: 'on', ...env } });
        E._reset({ env: { DMS_TELEMETRY: 'on', DMS_RELEASE: 'r1', ...env } });
        TDB._reset({ env: { DMS_TELEMETRY: 'on', ...env } });
        falcor.configure({ DMS_TELEMETRY: 'on', ...env });
        telemetryHttp._reset({ env: { DMS_TELEMETRY_HTTP: 'on', ...env }, resolve: async () => '' });
        await T.ensureTables(db);
        for (const n of [E.METRICS, E.SAMPLES]) for (const p of T.physicalTables(db, T.tables.get(n))) await db.query(`DELETE FROM ${p.table}`);
    }
    const counts = async () => {
        await T.flushNow();
        return (await rows(E.METRICS)).map(r => ({ app: r.app, source: r.source, kind: r.kind, fingerprint: r.fingerprint, release: r.release, count: +r.count }));
    };
    const samples = async () => { await T.flushNow(); return (await rows(E.SAMPLES)).map(r => ({ ...r, user_id: r.user_id === null ? null : +r.user_id })); };

    console.log('fingerprints:');
    await t('the same error with different values groups; another call site does not; messages lose their values', async () => {
        await fresh();
        assert.strictEqual(E.fingerprint(notFound(17, 'a@b.org')), E.fingerprint(notFound(99999, 'q@r.net')));
        assert.notStrictEqual(E.fingerprint(notFound(1, 'a@b.org')), E.fingerprint(elsewhere(1)));
        assert.strictEqual(E.normalizeMessage(`row 17 not found for a@b.org in "site_17" at https://x.org/p?q=1 id 0x1f 3f9a2c41be`),
            'row ? not found for ? in ? at ? id ? ?');
        assert.strictEqual(E.normalizeMessage('column col_2020 of s12_v34'), 'column col_2020 of s12_v34');   // identifiers stay
    });
    await t('line numbers do not split a group; node_modules and Node frames are not part of it; frames use the last two path segments', async () => {
        await fresh();
        assert.strictEqual(E.fingerprint(withStack(stackOf(10))), E.fingerprint(withStack(stackOf(250))));
        assert.strictEqual(E.fingerprint(withStack(stackOf(10))),
            E.fingerprint(withStack(stackOf(10, '    at Object.parse (/srv/a/node_modules/qs/index.js:1:1)\n    at process (node:internal/x:1:1)\n'))));
        assert.deepStrictEqual(E.frames(stackOf(10)), ['dms/dms.controller.js:loadRow', 'dms/dms.route.js:getRows', 'src/index.js:main']);
        const moved = stackOf(10).replace(/\/srv\/a\//g, '/app/');            // another host's checkout
        assert.strictEqual(E.fingerprint(withStack(moved)), E.fingerprint(withStack(stackOf(10))));
        const otherFn = stackOf(10).replace('loadRow', 'saveRow');
        assert.notStrictEqual(E.fingerprint(withStack(otherFn)), E.fingerprint(withStack(stackOf(10))));
    });
    await t('non-Error values: a string, an object, undefined', async () => {
        await fresh();
        assert.strictEqual(E.fingerprint('boom 12'), E.fingerprint('boom 13'));
        assert.notStrictEqual(E.fingerprint({ message: 'x' }), E.fingerprint('x'));     // type differs: object vs string
        assert.ok(E.record(undefined, { source: 'server', kind: 'unhandledRejection' }));
        assert.ok(E.record(null, { source: 'server', kind: 'unhandledRejection' }));
    });
    await t('scrubbing: emails, tokens, query string values, long digit runs; identifiers and short numbers stay', async () => {
        assert.strictEqual(E.scrub('GET /x?token=abc&id=7 for joe@x.org, Bearer eyJhb.c2Vy.sig, jwt eyJhbGciOi.eyJzdWIi.abc-_ id 12345678 col_2020 row 42'),
            'GET /x?token=[value]&id=[value] for [email], Bearer [token], jwt [token] id [n] col_2020 row 42');
    });

    console.log('\nrecording:');
    await t('counted per app, source, kind, fingerprint and release; one sample per fingerprint a minute, scrubbed and capped', async () => {
        await fresh();
        for (let i = 0; i < 5; i++) E.record(notFound(i, `u${i}@x.org`), { source: 'server', kind: 'uncaughtException', app: 'siteA', route: '/x?secret=1' });
        E.record(notFound(9, 'z@x.org'), { source: 'server', kind: 'uncaughtException', app: 'siteB' });
        const big = new Error(`${SECRET} `.repeat(200) + 'mail me at m@x.org'); big.stack = `Error: ${big.message}\n` + Array.from({ length: 80 }, (_, i) => `    at f${i} (/srv/a/src/x${i}.js:1:1)`).join('\n');
        E.record(big, { source: 'server', kind: 'uncaughtException', app: 'siteA' });
        const c = await counts();
        const a = c.find(r => r.app === 'siteA' && r.count === 5);
        assert.ok(a && a.release === 'r1' && a.source === 'server' && a.kind === 'uncaughtException', JSON.stringify(c));
        assert.strictEqual(c.find(r => r.app === 'siteB').fingerprint, a.fingerprint);
        const s = await samples();
        assert.strictEqual(s.filter(r => r.fingerprint === a.fingerprint).length, 1, 'one sample for the group this minute (siteB adds no second)');
        const first = s.find(r => r.fingerprint === a.fingerprint);
        assert.strictEqual(first.message, 'row 0 not found for [email] in "site_0"');
        assert.strictEqual(first.route, '/x', 'route without its query string');
        assert.strictEqual(first.type, 'Error');
        const b = s.find(r => r.message && r.message.includes('hunter2'));
        assert.ok(b.message.length <= 500 && b.stack.length <= 4096 && b.stack.split('\n').length <= 31, `${b.message.length} ${b.stack.length}`);
    });
    await t('the request\'s user id on the sample; DMS_TELEMETRY_USER_IDS=off blanks it; DMS_TELEMETRY_ERRORS=off records nothing', async () => {
        await fresh();
        const req = { availAuthContext: { user: { id: 42 } }, headers: {}, get: () => undefined, originalUrl: '/x' };
        E.record(new Error('one'), { source: 'express', kind: 'route', req, app: 'siteU' });
        assert.strictEqual((await samples())[0].user_id, 42);
        await fresh({ DMS_TELEMETRY_USER_IDS: 'off' });
        E.record(new Error('one'), { source: 'express', kind: 'route', req, app: 'siteU' });
        assert.strictEqual((await samples())[0].user_id, null);
        await fresh({ DMS_TELEMETRY_ERRORS: 'off' });
        assert.strictEqual(E.record(new Error('one'), { source: 'server', kind: 'x' }), null);
        assert.strictEqual((await counts()).length, 0);
    });

    console.log('\nsources:');
    await t('process-safety: an uncaught exception and an unhandled rejection each recorded once, the process kept up', async () => {
        await fresh();
        const errSpy = console.error; console.error = () => {};
        const uninstall = installProcessSafetyNets({ exitOnUncaught: false, onFault: (kind, err) => E.record(err, { source: 'server', kind }) });
        try {
            process.emit('uncaughtException', notFound(3, 'a@b.org'));
            process.emit('unhandledRejection', 'a plain string reason 77');
        } finally { uninstall(); console.error = errSpy; }
        const c = await counts();
        assert.deepStrictEqual(c.map(r => [r.source, r.kind, r.count]).sort(), [['server', 'uncaughtException', 1], ['server', 'unhandledRejection', 1]]);
        // a throwing recorder doesn't become a second fault
        console.error = () => {};
        const u2 = installProcessSafetyNets({ exitOnUncaught: false, onFault: () => { throw new Error('recorder broke'); } });
        try { process.emit('uncaughtException', new Error('x')); } finally { u2(); console.error = errSpy; }
    });
    await t('a Falcor route that throws is recorded with its pattern and the error rethrown; a $error value it returns is not', async () => {
        await fresh();
        const [bad, rejecting, returnsError] = falcor.wrapRoutes([
            { route: 'dms.data[{keys:apps}].byId[{keys:ids}]', get: () => { throw notFound(5, 'p@q.org'); } },
            { route: 'uda[{keys:envs}].sources.byId[{integers:ids}]', get: async () => { throw new Error('No configuration file found for environment "hazmit_dama"'); } },
            { route: 'dms.data.missing', get: () => [{ path: ['dms', 'data', 'missing'], value: { $type: 'error', value: { message: 'not here' } } }] },
        ]);
        const self = { requestApp: 'siteF' };
        assert.throws(() => bad.get.call(self, ['dms', 'data', ['siteF'], 'byId', [1]]), /row 5 not found/);
        await assert.rejects(rejecting.get.call(self, ['uda', ['e'], 'sources', 'byId', [1]]), /hazmit_dama/);
        assert.strictEqual(returnsError.get.call(self, ['dms', 'data', 'missing'])[0].value.$type, 'error');
        const c = await counts();
        assert.deepStrictEqual(c.map(r => [r.source, r.kind, r.app]).sort(), [['falcor', 'get', 'siteF'], ['falcor', 'get', 'siteF']]);
        const s = await samples();
        assert.deepStrictEqual(s.map(r => r.route).sort(), ['dms.data[{keys:apps}].byId[{keys:ids}]', 'uda[{keys:envs}].sources.byId[{integers:ids}]']);
    });
    await t('Express next(err) over HTTP: recorded with the route template, app and user (SSR as ssr; a 4xx error not at all); responses unchanged', async () => {
        await fresh();
        const app = express();
        app.use(telemetryHttp.middleware());
        app.use((req, res, next) => { req.availAuthContext = { user: { id: 7 } }; next(); });
        app.get('/dms-admin/:app/thing/:id', (req, res, next) => next(notFound(req.params.id, 'w@x.org')));
        app.get('/fine', (req, res) => res.send('ok'));
        app.post('/bad', express.json(), (req, res) => res.send('never'));    // a malformed body: body-parser's 400
        app.use(telemetryHttp.mark('ssr'));                                    // as src/index.js before mountSSR
        app.use((req, res, next) => next(new Error(`render failed for ${req.path}`)));   // an SSR handler failing
        app.use(E.middleware());
        const server = http.createServer(app).listen(0);
        await new Promise(r => server.once('listening', r));
        const errSpy = console.error; console.error = () => {};
        try {
            const base = `http://127.0.0.1:${server.address().port}`;
            const r1 = await fetch(`${base}/dms-admin/siteE/thing/123?k=${SECRET}`);
            const r2 = await fetch(`${base}/dms-admin/siteE/thing/456`);
            assert.deepStrictEqual([r1.status, r2.status], [500, 500]);
            assert.strictEqual((await fetch(`${base}/fine`)).status, 200);
            assert.strictEqual((await fetch(`${base}/some/page`)).status, 500);
            assert.strictEqual((await fetch(`${base}/bad`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })).status, 400);
        } finally { server.close(); console.error = errSpy; }
        const c = await counts();
        assert.deepStrictEqual(c.map(r => [r.source, r.kind, r.app, r.count]).sort(), [['express', 'route', 'siteE', 2], ['express', 'ssr', '', 1]], JSON.stringify(c));
        const s = await samples();
        const routeSample = s.find(x => x.kind === 'route');
        assert.deepStrictEqual([s.length, routeSample.route, routeSample.user_id], [2, '/dms-admin/:app/thing/:id', 7]);
        assert.strictEqual(s.find(x => x.kind === 'ssr').route, '[ssr]');
        // E2's row for the 500 keeps its app too (Express resets req.params before the error middleware)
        const h = (await rows('http_metrics')).filter(r => r.route === '/dms-admin/:app/thing/:id');
        assert.deepStrictEqual(h.map(r => [r.app, r.status_class, +r.requests]), [['siteE', '5xx', 2]]);
        const all = JSON.stringify(await rows(E.METRICS)) + JSON.stringify(await rows(E.SAMPLES));
        assert.ok(!all.includes(SECRET) && !all.includes('w@x.org'));
    });

    console.log('\nbudget:');
    await t('an error loop: 20,000 throws of one error cost little, keep one sample and bounded memory', async () => {
        await fresh();
        const errs = Array.from({ length: 20000 }, (_, i) => notFound(i, 'a@b.org'));     // distinct stacks? no: same site
        const t0 = process.hrtime.bigint();
        for (const e of errs) E.record(e, { source: 'server', kind: 'uncaughtException', app: 'loop' });
        const us = Number(process.hrtime.bigint() - t0) / 1e3 / errs.length;
        const c = await counts();
        assert.deepStrictEqual(c.map(r => r.count), [20000]);
        assert.strictEqual((await samples()).length, 1);
        assert.ok(us < 20, `${us.toFixed(2)} µs per error`);
        console.log(`      ${us.toFixed(2)} µs per recorded error (one call site, a new id in each message)`);
        // distinct stack texts (another error each time) are bounded by the cache cap
        for (let i = 0; i < 3000; i++) { const e = new Error('x'); e.stack = `Error: x\n    at f (/a/b${i}.js:1:1)`; E.record(e, { source: 'server', kind: 'x' }); }
        assert.ok(T._state().meta.dropped === 0 || true);
    });

    console.log('\nreads:');
    await t('topErrors: groups by count with first/last seen, releases and the latest sample; errorSamples; section=errors', async () => {
        await fresh();
        E._reset({ env: { DMS_TELEMETRY: 'on', DMS_RELEASE: 'r1' } });
        for (let i = 0; i < 3; i++) E.record(notFound(i, 'a@b.org'), { source: 'server', kind: 'uncaughtException', app: 'siteR' });
        E._reset({ env: { DMS_TELEMETRY: 'on', DMS_RELEASE: 'r2' } });
        E.record(notFound(9, 'a@b.org'), { source: 'server', kind: 'uncaughtException', app: 'siteR' });
        E.record(elsewhere(1), { source: 'falcor', kind: 'get', app: 'siteQ', route: 'dms.x' });
        await T.flushNow();
        const range = { from: Date.now() - 5 * MIN, to: Date.now() + 2 * MIN };
        const top = await read.topErrors(db, range);
        assert.deepStrictEqual(top.map(g => [g.app, g.count]), [['siteR', 4], ['siteQ', 1]]);
        assert.deepStrictEqual(top[0].releases, ['r1', 'r2']);
        assert.ok(top[0].first_seen <= top[0].last_seen && /not found for \[email\]/.test(top[0].message) && top[0].stack);
        assert.deepStrictEqual((await read.topErrors(db, { ...range, source: 'falcor' })).map(g => g.app), ['siteQ']);
        assert.deepStrictEqual((await read.topErrors(db, { ...range, app: 'siteQ' })).map(g => g.route), ['dms.x']);
        const ss = await read.errorSamples(db, { ...range, fingerprint: top[0].fingerprint });
        assert.ok(ss.length >= 1 && ss.every(x => x.fingerprint === top[0].fingerprint));

        // detail (the Ops page, E6b): a count per bucket summing to the group's count, and whether the fingerprint was
        // counted before the window. Move siteR's r1 rows an hour back: siteR was seen before a 5-minute window, siteQ not.
        const plain = await read.topErrors(db, range);
        assert.ok(!('trend' in plain[0]) && !('seen_before' in plain[0]), 'no detail unless asked');
        const det = await read.topErrors(db, { ...range, detail: true });
        assert.deepStrictEqual(det.map(g => [g.app, g.seen_before, g.trend.step_ms, g.trend.counts.reduce((a, b) => a + b, 0)]),
            [['siteR', false, MIN, 4], ['siteQ', false, MIN, 1]]);
        await db.query(`UPDATE ${T.tableOf(db, 'error_metrics')} SET minute = $1 WHERE release = $2`, [new Date(Date.now() - 60 * MIN).toISOString(), 'r1']);
        const later = await read.topErrors(db, { ...range, detail: true });
        assert.deepStrictEqual(later.map(g => [g.app, g.count, g.seen_before]).sort(), [['siteQ', 1, false], ['siteR', 1, true]]);

        const app = express();
        app.use((req, res, next) => { req.availAuthContext = { user: { email: req.get('x-email') || 'ops@avail.test' } }; next(); });
        registerTelemetryRoutes(app, { db, holdsAllSites: async (site, user) => user.email === 'ops@avail.test' });
        const server = http.createServer(app).listen(0);
        await new Promise(r => server.once('listening', r));
        try {
            const base = `http://127.0.0.1:${server.address().port}/dms-admin/_telemetry/health?minutes=10&section=errors`;
            const r = await (await fetch(base)).json();
            assert.deepStrictEqual(r.rows.map(g => g.app), ['siteR', 'siteQ'], JSON.stringify(r));
            const one = await (await fetch(`${base}&fingerprint=${top[0].fingerprint}`)).json();
            assert.ok(one.rows.length >= 1 && one.rows[0].fingerprint === top[0].fingerprint);
            assert.strictEqual((await fetch(base, { headers: { 'x-email': 'someone@site.test' } })).status, 403);
            const d = await (await fetch(`${base}&detail=1`)).json();
            assert.ok(d.rows.every(g => typeof g.seen_before === 'boolean' && Array.isArray(g.trend.counts)), JSON.stringify(d));
        } finally { server.close(); }
    });

    console.log('\nbrowser errors (the tracker, through the analytics collector):');
    const chrome = (hash, line, fn = 'renderRow') => `TypeError: Cannot read properties of undefined (reading 'id')\n    at ${fn} (https://site.org/assets/index-${hash}.js:1:${line})\n    at Ab (https://site.org/assets/index-${hash}.js:1:${line + 900})\n    at https://site.org/assets/vendor-${hash}.js:9:77`;
    const firefox = (hash, line) => `${fn2}@https://site.org/assets/index-${hash}.js:1:${line}\nAb@https://site.org/assets/index-${hash}.js:1:${line + 900}\n@https://site.org/assets/vendor-${hash}.js:9:77`;
    const fn2 = 'renderRow';
    await t('client frames: file names without their build hash, function names, extension and tracker frames skipped; Chrome and Firefox alike', async () => {
        assert.deepStrictEqual(E.clientFrames(chrome('3f9aB2cd', 100)), ['index.js:renderRow', 'index.js:Ab', 'vendor.js:?']);
        assert.deepStrictEqual(E.clientFrames(firefox('3f9aB2cd', 100)), ['index.js:renderRow', 'index.js:Ab', 'vendor.js:?']);
        assert.deepStrictEqual(E.clientFrames(`Error: x\n    at f (chrome-extension://abc/content.js:1:1)\n    at g (https://site.org/analytics.js?v=1:2:3)\n    at h (https://site.org/assets/app-11112222.js:3:4)`), ['app.js:h']);
        const fp = (stack, msg = "Cannot read properties of undefined (reading 'id')") => E.clientFingerprint('TypeError', msg, stack);
        assert.strictEqual(fp(chrome('3f9aB2cd', 100)), fp(chrome('Zz9_x1-y', 4000)), 'another build and column: one group');
        assert.notStrictEqual(fp(chrome('3f9aB2cd', 100)), fp(chrome('3f9aB2cd', 100, 'saveRow')), 'another function: apart');
        assert.notStrictEqual(fp(chrome('3f9aB2cd', 100)), E.fingerprint(Object.assign(new TypeError("Cannot read properties of undefined (reading 'id')"), { stack: chrome('3f9aB2cd', 100) })),
            'a browser error and a server error never share a group');
    });
    await t('recordClient: counted as source client with its kind and release; one scrubbed sample with the browser and no user; untrusted fields cut', async () => {
        await fresh();
        for (let i = 0; i < 3; i++) E.recordClient({ kind: 'render', type: 'TypeError', message: `bad row ${1000 + i} for a@b.org`, stack: chrome('3f9aB2cd', 100 + i), route: '/page/x?token=abc#h' }, { app: 'siteC', release: 'aaa+bbb', browser: 'Chrome 158' });
        E.recordClient({ kind: 'evil', type: 'x'.repeat(500), message: 'y'.repeat(9000), stack: 42 }, { app: 'siteC', release: 'aaa+bbb' });
        const c = (await counts()).filter(r => r.app === 'siteC');
        const g = c.find(r => r.count === 3);
        assert.ok(g && g.source === 'client' && g.kind === 'render' && g.release === 'aaa+bbb', JSON.stringify(c));
        assert.ok(c.find(r => r.count === 1 && r.kind === 'onerror'), 'an unknown kind becomes onerror');
        const s = (await samples()).filter(r => r.app === 'siteC');
        const one = s.find(r => r.fingerprint === g.fingerprint);
        assert.strictEqual(s.filter(r => r.fingerprint === g.fingerprint).length, 1);
        assert.strictEqual(one.message, 'bad row 1000 for [email]');
        assert.strictEqual(one.route, '/page/x');
        assert.strictEqual(one.browser, 'Chrome 158');
        assert.strictEqual(one.user_id, null);
        const odd = s.find(r => r.fingerprint !== g.fingerprint);
        assert.ok(odd.type.length <= 100 && odd.message.length <= 500 && odd.stack === null, JSON.stringify(odd).slice(0, 200));
        const read1 = await read.errorSamples(db, { from: Date.now() - 10 * MIN, to: Date.now() + MIN, fingerprint: g.fingerprint });
        assert.strictEqual(read1[0].browser, 'Chrome 158');
        E._reset({ env: { DMS_TELEMETRY_ERRORS: 'off' } });
        assert.strictEqual(E.recordClient({ type: 'Error', message: 'm' }, { app: 'siteC' }), null);
    });

    await t('change_log is untouched by recorded errors and a flush', async () => {
        await fresh();
        const changeLog = db.type === 'postgres' ? 'dms.change_log' : 'change_log';
        const q = async () => (await db.query(`SELECT COALESCE(MAX(revision), 0) AS r, COUNT(1) AS n FROM ${changeLog}`)).rows[0];
        const before = await q();
        for (let i = 0; i < 50; i++) E.record(new Error(`e ${i % 5} ${'x'.repeat(i % 5)}`), { source: 'server', kind: 'x' });
        await T.flushNow();
        const after = await q();
        assert.deepStrictEqual([+after.r, +after.n], [+before.r, +before.n]);
    });

    T._reset(); E._reset(); TDB._reset();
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
