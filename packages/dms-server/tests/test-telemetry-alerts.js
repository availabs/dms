#!/usr/bin/env node
/**
 * Alerts (planning/tasks/current/observability-e8-alerts.md; src/telemetry/alerts.js): the conditions over telemetry
 * rows (error rate, p99 latency, event loop, heap, pool waits), unclean restarts and new error groups, one email per
 * tick, the cool-down, the hourly cap, a failed send retried, the lease, the off states and the routes. A fake clock
 * and a stub mailer; nothing is sent.
 *
 *   node tests/test-telemetry-alerts.js                                     temp SQLite
 *   node tests/postgres-docker.js run tests/test-telemetry-alerts-pg.js     Postgres (Docker harness)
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
const A = require('../src/telemetry/alerts');
const { registerTelemetryRoutes } = require('../src/telemetry/routes');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 6).join('\n      ')}`); }
};
const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 19, 12, 0);   // a minute boundary

async function sqliteDb() {
    const { SqliteAdapter } = require('../src/db/adapters/sqlite');
    const { runMigrationFile } = require('../src/db');
    const dir = mkdtempSync(join(os.tmpdir(), 'telemetry-alerts-'));
    const db = new SqliteAdapter({ filename: join(dir, 'dms.sqlite') });
    const run = async (file) => { for (const s of readFileSync(join(__dirname, '../src/db/sql/dms', file), 'utf8').split(';').filter(x => x.trim())) await db.query(s + ';'); };
    await run('dms.sqlite.sql');
    await run('change_log.sqlite.sql');
    await runMigrationFile(db, 'sql/dms', 'migrate_dms_core');
    return db;
}

async function main(db) {
    let clock = T0;
    let mail = [];
    let mailOk = true;
    const mailer = { configured: () => true, send: async (to, subject, text) => { if (mailOk) mail.push({ to, subject, text }); return mailOk; } };
    const ENV = { DMS_TELEMETRY: 'on', DMS_ALERT_EMAILS: 'ops@example.org, second@example.org', DMS_ALERT_NAME: 'test-server' };

    async function fresh(env = {}) {
        T._reset({ db, now: () => clock, env: { DMS_TELEMETRY: 'on' } });
        E._reset({ env: { DMS_TELEMETRY: 'on', DMS_RELEASE: 'r1' } });
        A._reset({ env: { ...ENV, ...env }, mail: mailer, authDb: null, damaDbs: {} });
        await T.ensureTables(db);
        for (const n of ['http_metrics', 'process_metrics', 'pool_metrics', E.METRICS, E.SAMPLES]) {
            for (const p of T.physicalTables(db, T.tables.get(n))) await db.query(`DELETE FROM ${p.table}`);
        }
        await db.query(`DELETE FROM ${T.tableOf(db, 'job_state')} WHERE name LIKE 'alert%' OR name LIKE 'stopped:%'`);
        mail = []; mailOk = true;
    }
    // n requests in minute m (minutes after T0) on one route, each `ms` long, `errors` of them 5xx
    async function requests(m, { n, ms = 20, errors = 0, route = '/graph:get', kind = 'graph', app = 'site_a' }) {
        clock = T0 + m * MIN + 1000;
        for (let i = 0; i < n; i++) {
            const err = i < errors;
            const key = { app, kind, method: 'GET', route, status_class: err ? '5xx' : '2xx' };
            T.count('http_metrics', key, { requests: 1, errors: err ? 1 : 0 });
            T.observe('http_metrics', key, 'duration', ms);
        }
        await T.flushNow();
    }
    async function processSample(m, measures, pool = null) {
        clock = T0 + m * MIN + 1000;
        T.count('process_metrics', {}, { samples: 1, ...measures });
        if (pool) T.count('pool_metrics', { pool: pool.name }, { samples: 1, total: 10, idle_min: 0, waiting: pool.waiting, waiting_samples: pool.waiting ? 1 : 0 });
        await T.flushNow();
    }
    // evaluate as of minute m + 20 s
    const tick = (m, opts = {}) => { clock = T0 + m * MIN + 20000; return A.evaluate({ db, now: clock, ...opts }); };

    console.log('conditions:');
    await t('error rate over 5% with enough requests fires once, says which route, keeps its title, then resolves', async () => {
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, errors: 4, route: '/graph:call' });
        const s = await tick(5);
        assert.ok(s.lease && s.sent, JSON.stringify(s));
        assert.strictEqual(mail.length, 1);
        assert.match(mail[0].subject, /^\[DMS alert\] test-server: 1 firing$/);
        assert.strictEqual(mail[0].to, 'ops@example.org, second@example.org');
        assert.match(mail[0].text, /FIRING {2}Server errors: 20% of 100 requests/);
        assert.match(mail[0].text, /20 of 80 {2}site_a GET \/graph:call|20 of 100 {2}site_a GET \/graph:call/);
        const st = await A.status(db);                     // the Ops page shows the stored state with its title (E6)
        const er = st.alerts.find(a => a.key === 'error_rate');
        assert.ok(er && er.firing && /^Server errors: 20% of 100 requests/.test(er.title), JSON.stringify(st.alerts));
        await tick(5);                                     // same window again: still firing, nothing new
        assert.strictEqual(mail.length, 1);
        for (let m = 5; m < 11; m++) await requests(m, { n: 20 });
        await tick(11);
        assert.strictEqual(mail.length, 2);
        assert.match(mail[1].subject, /1 resolved/);
        assert.match(mail[1].text, /RESOLVED {2}Server errors: 0%/);
    });

    await t('under the threshold, or under the request minimum, nothing fires', async () => {
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, errors: 1 });   // 5%: not over
        await tick(5);
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 2, errors: 2 });    // 100% of 10 requests
        await tick(5);
        assert.strictEqual(mail.length, 0);
    });

    await t('p99 over 5 s on api / graph / sync / ssr fires; slow static files do not count', async () => {
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, ms: 9000, route: '[static js]', kind: 'static' });
        await tick(5);
        assert.strictEqual(mail.length, 0);
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, ms: 9000, route: '/dama-admin/:pgEnv/x', kind: 'api' });
        await tick(5);
        assert.strictEqual(mail.length, 1);
        assert.match(mail[0].text, /Slow responses: p99 \d+ ms over 100 requests \(threshold 5000 ms\)/);
        assert.match(mail[0].text, /site_a GET \/dama-admin\/:pgEnv\/x/);
    });

    await t('event-loop delay, heap and pool waits fire per process / pool', async () => {
        await fresh();
        for (let m = 0; m < 5; m++) {
            await processSample(m, { loop_p99_ms: 900, heap_used_mb: 950, heap_limit_mb: 1000, rss_mb: 1200 }, { name: 'dms', waiting: 4 });
        }
        await tick(5);
        assert.strictEqual(mail.length, 1);
        assert.match(mail[0].subject, /3 firing/);
        const who = `${T.HOST}:${T.PID}`;
        assert.ok(mail[0].text.includes(`Event loop blocked on ${who}: p99 delay 900 ms`), mail[0].text);
        assert.ok(mail[0].text.includes(`Memory on ${who}: heap 95% of its limit`), mail[0].text);
        assert.ok(mail[0].text.includes('Database pool dms: clients waiting in 100% of samples'), mail[0].text);
        // the process stops reporting: its conditions resolve
        await tick(12);
        assert.strictEqual(mail.length, 2);
        assert.match(mail[1].subject, /3 resolved/);
    });

    console.log('cool-down and delivery:');
    await t('firing again within the cool-down waits, and is sent once the cool-down ends if still firing', async () => {
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, errors: 10 });
        await tick(5);                                                         // fires (email 1)
        for (let m = 5; m < 11; m++) await requests(m, { n: 20 });
        await tick(11);                                                        // resolves (email 2)
        for (let m = 11; m < 16; m++) await requests(m, { n: 20, errors: 10 });
        const held = await tick(16);                                           // 11 min after firing: held
        assert.deepStrictEqual(held.held, ['error_rate']);
        assert.strictEqual(mail.length, 2);
        for (let m = 16; m < 36; m++) await requests(m, { n: 20, errors: 10 });
        await tick(30);                                                        // 25 min: still held
        assert.strictEqual(mail.length, 2);
        await tick(36);                                                        // 31 min: sent
        assert.strictEqual(mail.length, 3);
        assert.match(mail[2].subject, /1 firing/);
    });

    await t('a flap that resolves inside the cool-down sends nothing more', async () => {
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, errors: 10 });
        await tick(5);
        for (let m = 5; m < 11; m++) await requests(m, { n: 20 });
        await tick(11);
        for (let m = 11; m < 16; m++) await requests(m, { n: 20, errors: 10 });
        await tick(16);                                                        // held
        for (let m = 16; m < 22; m++) await requests(m, { n: 20 });
        await tick(22);                                                        // resolves while held: silent
        assert.strictEqual(mail.length, 2);
    });

    await t('all of a tick in one email; a failed send is retried the next tick; the hourly cap holds the rest', async () => {
        await fresh({ DMS_ALERT_MAX_PER_HOUR: '2' });
        for (let m = 0; m < 5; m++) {
            await requests(m, { n: 20, errors: 10, ms: 9000, kind: 'api', route: '/x' });
            await processSample(m, { loop_p99_ms: 900 });
        }
        mailOk = false;
        const failed = await tick(5);
        assert.ok(!failed.sent && /send failed/.test(failed.error), JSON.stringify(failed));
        mailOk = true;
        await tick(5);
        assert.strictEqual(mail.length, 1);
        assert.match(mail[0].subject, /3 firing/);
        for (let m = 5; m < 11; m++) await requests(m, { n: 20 });
        await tick(11);                                                         // email 2: resolved
        for (let m = 11; m < 67; m++) await requests(m, { n: 20, errors: 10 });
        const capped = await tick(45);                                          // past the cool-down, 40 min after the first: cap of 2 an hour
        assert.match(capped.error || '', /hourly cap/);
        assert.strictEqual(mail.length, 2);
        await tick(66);                                                         // the first email left the hour
        assert.strictEqual(mail.length, 3);
    });

    await t('only the lease holder evaluates; a dry run sends and records nothing', async () => {
        await fresh();
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, errors: 10 });
        const dry = await tick(5, { dryRun: true });
        assert.strictEqual(dry.notes.length, 1);
        assert.strictEqual(mail.length, 0);
        const other = await tick(5, { owner: 'elsewhere:1' });
        assert.strictEqual(other.lease, false);
        assert.strictEqual(mail.length, 0);
        await tick(5);
        assert.strictEqual(mail.length, 1);
    });

    await t('off: no recipients, no SMTP, or DMS_ALERTS=off — nothing sent, nothing recorded', async () => {
        for (const env of [{ DMS_ALERT_EMAILS: '' }, { DMS_ALERTS: 'off' }]) {
            await fresh(env);
            for (let m = 0; m < 5; m++) await requests(m, { n: 20, errors: 10 });
            const s = await tick(5);
            assert.match(s.error || '', /alerts off/);
        }
        await fresh();
        A._reset({ env: ENV, mail: { configured: () => false, send: mailer.send } });
        for (let m = 0; m < 5; m++) await requests(m, { n: 20, errors: 10 });
        await tick(5);
        assert.strictEqual(mail.length, 0);
        A._reset({ env: ENV, mail: mailer });
        await tick(5);                                                          // turned on: the firing goes out now
        assert.strictEqual(mail.length, 1);
    });

    console.log('events:');
    const procRow = async (m, host, pid, started) => db.query(
        `INSERT INTO ${T.tableOf(db, 'process_metrics')} (minute, host, pid, samples, started_ms) VALUES ($1, $2, $3, 6, $4)`,
        [new Date(T0 + m * MIN).toISOString(), host, pid, started]);
    await t('a restart after an unclean stop is reported once; a clean one is not; same host and pid told apart', async () => {
        await fresh();
        const s1 = T0 - 3 * 60 * MIN, s2 = T0 + 2 * MIN;
        for (let m = -20; m < 1; m++) await procRow(m, 'box', 1, s1);          // a container: pid 1 both times
        for (let m = 2; m < 5; m++) await procRow(m, 'box', 1, s2);
        await tick(5);
        assert.strictEqual(mail.length, 1);
        assert.match(mail[0].text, /NEW {2}Restarted on box after an unclean stop/);
        assert.match(mail[0].text, /previous process 1, started/);
        await tick(6);
        assert.strictEqual(mail.length, 1);
        // the next restart follows a clean SIGTERM: the marker; DMS_ALERT_RESTARTS=all would still report it
        const s3 = T0 + 7 * MIN;
        const tbl = T.tableOf(db, 'job_state');
        await db.query(`INSERT INTO ${tbl} (name, value, updated_at) VALUES ($1, '{}', $2)`, [`stopped:box:1:${s2}`, new Date(T0 + 6 * MIN).toISOString()]);
        for (let m = 7; m < 9; m++) await procRow(m, 'box', 1, s3);
        await tick(9);
        assert.strictEqual(mail.length, 1);
        A._reset({ env: { ...ENV, DMS_ALERT_RESTARTS: 'all' }, mail: mailer });
        await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'alert:restart:%'`);
        await tick(9);
        assert.strictEqual(mail.length, 2);
        assert.match(mail[1].text, /Restarted on box \(clean shutdown\)/);
    });

    await t('markStopped writes the marker this process is matched by, and hands the lease on', async () => {
        await fresh();
        assert.strictEqual((await tick(5)).lease, true);
        assert.strictEqual((await tick(5, { owner: 'next:2' })).lease, false);
        await A.markStopped({ db, now: T0 });
        assert.strictEqual((await tick(5, { owner: 'next:2' })).lease, true);
        const { rows } = await db.query(`SELECT name FROM ${T.tableOf(db, 'job_state')} WHERE name LIKE 'stopped:%'`);
        assert.deepStrictEqual(rows.map(r => r.name), [`stopped:${T.HOST}:${T.PID}:${require('../src/telemetry/process').STARTED_MS}`]);
    });

    function crashAt(where) { return new TypeError(`cannot read property of undefined at ${where}`); }
    function otherCrash() { return new RangeError('bad range 12'); }
    await t('a new error group is reported once, with no stack; one seen before the window is not', async () => {
        await fresh();
        clock = T0 - 10 * 24 * 60 * MIN;                                       // ten days ago
        E.record(otherCrash(), { source: 'server', kind: 'uncaughtException' });
        await T.flushNow();
        clock = T0 + 2 * MIN;
        E.record(crashAt('x'), { source: 'falcor', kind: 'get', route: 'dms.data' });
        E.record(otherCrash(), { source: 'server', kind: 'uncaughtException' });
        // a browser's (E4): any visitor's page sends one, with its own text, so it is never mailed
        E.recordClient({ kind: 'onerror', type: 'Error', message: 'visit evil.example now' }, { app: 'siteA' });
        await T.flushNow();
        await tick(5);
        assert.strictEqual(mail.length, 1);
        assert.ok(!/evil/.test(mail[0].text), 'a browser error is not mailed');
        assert.match(mail[0].text, /NEW {2}New error: TypeError: cannot read property of undefined at x/);
        assert.ok(!/RangeError/.test(mail[0].text), mail[0].text);
        assert.ok(!/at crashAt|\.js:\d+/.test(mail[0].text), 'no stack in the mail');
        await tick(6);
        assert.strictEqual(mail.length, 1);
    });

    console.log('routes:');
    await t('GET alerts and POST alerts/test need all-sites; the test mail goes to the list', async () => {
        await fresh();
        const app = express();
        app.use((req, res, next) => { const e = req.headers['x-email']; if (e) req.availAuthContext = { user: { email: e } }; next(); });
        registerTelemetryRoutes(app, { db, holdsAllSites: async (site, user) => user.email === 'ops@avail.test' });
        const server = http.createServer(app);
        await new Promise(r => server.listen(0, r));
        const base = `http://127.0.0.1:${server.address().port}/dms-admin/_telemetry/alerts`;
        try {
            const ok = { headers: { 'x-email': 'ops@avail.test' } };
            const st = await (await fetch(base, ok)).json();
            assert.strictEqual(st.enabled, true); assert.strictEqual(st.recipients, 2);
            assert.strictEqual(st.thresholds.p99Ms, 5000);
            assert.ok(!JSON.stringify(st).includes('ops@example.org'), 'addresses not shown');
            const sent = await (await fetch(`${base}/test`, { method: 'POST', ...ok })).json();
            assert.deepStrictEqual([sent.sent, sent.recipients], [true, 2]);
            assert.match(mail[0].subject, /test-server: test/);
            assert.strictEqual((await fetch(base, { headers: { 'x-email': 'someone@site.test' } })).status, 403);
            assert.strictEqual((await fetch(`${base}/test`, { method: 'POST' })).status, 401);
        } finally { server.close(); }
    });

    T._reset(); E._reset(); A._reset({ env: {}, authDb: null, damaDbs: {} });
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
