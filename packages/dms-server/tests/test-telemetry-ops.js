#!/usr/bin/env node
/**
 * The Ops page's second round (plat_observability E9; planning/tasks/current/observability-e9-ops-dashboard-round-2.md):
 * server starts and releases (releases.js), objectives and burn rates (slo.js), the DAMA task queues and schedules
 * (damaTasks.js), failed sign-ins (security.js), Core Web Vitals (vitals.js, and the collector's `vitals`), capacity
 * (capacity.js), and the alerts' new conditions, events, silences, acknowledgements, history and what-to-do lines
 * (alerts.js), with the routes. A fake clock and a stub mailer; the auth and DAMA databases are temp ones (SQLite) or
 * tables made in the test database (Postgres): never a configured one.
 *
 *   node tests/test-telemetry-ops.js                                     temp SQLite
 *   node tests/postgres-docker.js run tests/test-telemetry-ops-pg.js     Postgres (Docker harness)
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
const releases = require('../src/telemetry/releases');
const slo = require('../src/telemetry/slo');
const damaTasks = require('../src/telemetry/damaTasks');
const security = require('../src/telemetry/security');
const vitals = require('../src/telemetry/vitals');
const capacity = require('../src/telemetry/capacity');
const collect = require('../src/routes/analytics/collect');
const { registerTelemetryRoutes } = require('../src/telemetry/routes');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 6).join('\n      ')}`); }
};
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 19, 12, 0);   // a minute boundary

async function sqliteDb(name = 'dms') {
    const { SqliteAdapter } = require('../src/db/adapters/sqlite');
    const { runMigrationFile } = require('../src/db');
    const dir = mkdtempSync(join(os.tmpdir(), 'telemetry-ops-'));
    const db = new SqliteAdapter({ filename: join(dir, `${name}.sqlite`) });
    if (name !== 'dms') return db;
    const run = async (file) => { for (const s of readFileSync(join(__dirname, '../src/db/sql/dms', file), 'utf8').split(';').filter(x => x.trim())) await db.query(s + ';'); };
    await run('dms.sqlite.sql');
    await run('change_log.sqlite.sql');
    await runMigrationFile(db, 'sql/dms', 'migrate_dms_core');
    return db;
}

// A DAMA task queue: SQLite from the create script; Postgres the same tables in the test database
async function damaDb(db) {
    if (db.type === 'sqlite') {
        const d = await sqliteDb('dama');
        for (const f of ['create_dama_task_tables.sqlite.sql', 'create_dama_schedule_tables.sqlite.sql']) {
            for (const s of readFileSync(join(__dirname, '../src/db/sql/dama', f), 'utf8').split(';').filter(x => x.trim() && !/^\s*--[^\n]*$/.test(x.trim()))) await d.query(s + ';');
        }
        return d;
    }
    await db.query('CREATE SCHEMA IF NOT EXISTS data_manager');
    await db.query(readFileSync(join(__dirname, '../src/db/sql/dama/create_dama_task_tables.sql'), 'utf8'));
    await db.query(`CREATE TABLE IF NOT EXISTS data_manager.schedules (schedule_id SERIAL PRIMARY KEY, source_id INTEGER, worker_path TEXT NOT NULL,
        cron TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT true, next_fire_at TIMESTAMP)`);
    await db.query('DELETE FROM data_manager.task_events'); await db.query('DELETE FROM data_manager.tasks'); await db.query('DELETE FROM data_manager.schedules');
    return db;
}

// The auth tables the security read uses
async function authDb(db) {
    const d = db.type === 'sqlite' ? await sqliteDb('auth') : db;
    const ts = d.type === 'sqlite' ? "TEXT DEFAULT (datetime('now')) NOT NULL" : 'timestamp with time zone DEFAULT now() NOT NULL';
    await d.query(`CREATE TABLE IF NOT EXISTS failed_logins (ip text NOT NULL, attempted_at ${ts}, user_email text, reason text)`);
    await d.query(`CREATE TABLE IF NOT EXISTS logins (user_email text NOT NULL, project_name text NOT NULL, created_at ${ts})`);
    await d.query('CREATE TABLE IF NOT EXISTS users (email text NOT NULL, password text NOT NULL)');
    await d.query('DELETE FROM failed_logins'); await d.query('DELETE FROM logins'); await d.query("DELETE FROM users WHERE email LIKE '%@x.test'");
    return d;
}
const authTime = (db, ms) => (db.type === 'sqlite' ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : new Date(ms).toISOString());

async function main(db) {
    let clock = T0;
    let mail = [];
    const mailer = { configured: () => true, send: async (to, subject, text) => { mail.push({ to, subject, text }); return true; } };
    const ENV = { DMS_TELEMETRY: 'on', DMS_ALERT_EMAILS: 'ops@example.org', DMS_ALERT_NAME: 'test-server' };
    damaTasks._setEnvs([]);   // never a configured DAMA database

    async function fresh(env = {}, sources = {}) {
        T._reset({ db, now: () => clock, env: { DMS_TELEMETRY: 'on' } });
        E._reset({ env: { DMS_TELEMETRY: 'on', DMS_RELEASE: 'r1' } });
        A._reset({ env: { ...ENV, ...env }, mail: mailer, authDb: null, damaDbs: {}, ...sources });
        await T.ensureTables(db);
        for (const n of ['http_metrics', 'process_metrics', 'pool_metrics', 'web_vitals', 'alert_events', 'capacity_daily', E.METRICS, E.SAMPLES]) {
            for (const p of T.physicalTables(db, T.tables.get(n))) await db.query(`DELETE FROM ${p.table}`);
        }
        await db.query(`DELETE FROM ${T.tableOf(db, 'job_state')} WHERE name LIKE 'alert%' OR name LIKE 'slo:%' OR name LIKE 'silence:%' OR name LIKE 'start:%' OR name LIKE 'rollup:%'`);
        mail = [];
    }
    async function requests(m, { n, ms = 20, errors = 0, kind = 'graph', app = 'site_a' }) {
        clock = T0 + m * MIN + 1000;
        for (let i = 0; i < n; i++) {
            const err = i < errors;
            const key = { app, kind, method: 'GET', route: '/graph:get', status_class: err ? '5xx' : '2xx' };
            T.count('http_metrics', key, { requests: 1, errors: err ? 1 : 0 });
            T.observe('http_metrics', key, 'duration', ms);
        }
        await T.flushNow();
    }
    const tick = async (m) => { clock = T0 + m * MIN + 20 * 1000; return A.evaluate({ db, now: clock, owner: 'test:1' }); };
    const setState = (name, value, at) => db.query(
        `INSERT INTO ${T.tableOf(db, 'job_state')} (name, value, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`, [name, JSON.stringify(value), new Date(at).toISOString()]);

    console.log('releases:');
    await t('noteStart records this process; starts() tells a new release from a restart, with the hour before and after', async () => {
        await fresh();
        const prevName = process.env.DMS_ALERT_NAME;
        process.env.DMS_ALERT_NAME = 'dev-server';
        try { await releases.noteStart({ db, now: T0 }); } finally { if (prevName === undefined) delete process.env.DMS_ALERT_NAME; else process.env.DMS_ALERT_NAME = prevName; }
        const { rows } = await db.query(`SELECT name, value FROM ${T.tableOf(db, 'job_state')} WHERE name LIKE 'start:%'`);
        assert.strictEqual(rows.length, 1);
        assert.strictEqual(JSON.parse(rows[0].value).server, 'dev-server');
        await db.query(`DELETE FROM ${T.tableOf(db, 'job_state')} WHERE name LIKE 'start:%'`);
        await setState('start:h1:1', { host: 'h1', pid: 1, release: 'r1', at: T0 - 5 * HOUR }, T0);
        await setState('start:h1:2', { host: 'h1', pid: 2, release: 'r2', at: T0 - 90 * MIN }, T0);
        await setState('start:h1:3', { host: 'h1', pid: 3, release: 'r2', at: T0 - 30 * MIN }, T0);
        await requests(-100, { n: 50 });
        await requests(-80, { n: 20, errors: 5 });
        // a deploy: a new container (new host name), same server name; another server on the same database apart
        await setState('start:c2:4', { server: 'prod', host: 'c2', pid: 1, release: 'r3', at: T0 - 20 * MIN }, T0);
        await setState('start:c1:5', { server: 'prod', host: 'c1', pid: 1, release: 'r2', at: T0 - 3 * HOUR }, T0);
        await setState('start:laptop:6', { server: 'laptop', host: 'laptop', pid: 9, release: 'r9', at: T0 - 25 * MIN }, T0);
        const list = await releases.starts(db, { from: T0 - 2 * HOUR, to: T0, now: T0 });
        assert.deepStrictEqual(list.map(s => s.pid), [2, 3, 9, 1], 'oldest first');
        const by = Object.fromEntries(list.map(s => [`${s.server}:${s.pid}`, [s.changed, s.previous_release]]));
        assert.deepStrictEqual(by, { 'h1:2': [true, 'r1'], 'h1:3': [false, 'r2'], 'prod:1': [true, 'r2'], 'laptop:9': [null, null] });
        assert.strictEqual(list[0].before.requests, 50);
        assert.strictEqual(list[0].after.requests, 20);
        assert.strictEqual(list[0].after.errors, 5);
    });

    console.log('objectives:');
    await t('validate: an app or *, a target in [0.5, 1), a latency that is a histogram bound', async () => {
        assert.ok(slo.validate({ app: 'x y', target: 0.99, latency_ms: 1000 }).error);
        assert.ok(slo.validate({ app: 'a', target: 1, latency_ms: 1000 }).error);
        assert.ok(slo.validate({ app: 'a', target: 0.99, latency_ms: 900 }).error);
        assert.deepStrictEqual(slo.validate({ app: '*', target: '0.995', latency_ms: '1000' }), { app: '*', target: 0.995, latency_ms: 1000 });
    });
    await t('bad requests: 5xx plus slower than the limit, a slow 5xx once, never more than the row', async () => {
        const H = require('../src/telemetry/histogram');
        const h = H.create();
        for (let i = 0; i < 50; i++) H.add(h, 700);
        for (let i = 0; i < 50; i++) H.add(h, 20);
        assert.strictEqual(slo.badOf({ requests: 100, errors: 0, b: h.b }, 500), 50);
        assert.strictEqual(slo.badOf({ requests: 100, errors: 0, b: h.b }, 750), 0);
        assert.strictEqual(slo.badOf({ requests: 100, errors: 80, b: h.b }, 500), 100);
    });
    await t('set, list, report over 30 days, burn rates; files never count; remove', async () => {
        await fresh();
        assert.ok((await slo.set(db, { app: '*', target: 2, latency_ms: 1000 })).error);
        await slo.set(db, { app: '*', target: 0.99, latency_ms: 500 }, { by: 'ops@avail.test', now: T0 });
        await slo.set(db, { app: 'site_b', target: 0.9, latency_ms: 1000 }, { now: T0 });
        assert.deepStrictEqual((await slo.list(db)).map(o => o.app), ['*', 'site_b']);
        await requests(-3, { n: 100, errors: 20 });
        await requests(-2, { n: 50, ms: 700 });
        await requests(-2, { n: 1000, kind: 'static' });
        const r = await slo.report(db, { now: T0 });
        const all = r.objectives.find(o => o.app === '*');
        assert.deepStrictEqual([all.requests, all.bad], [150, 70]);
        assert.strictEqual(all.availability, +(1 - 70 / 150).toFixed(6));
        assert.ok(all.budget_used_pct > 100);
        assert.strictEqual(all.days.length, 1);
        assert.ok(all.burn_1h > 14.4 && all.burn_5m > 14.4 && all.fast && all.slow);
        assert.strictEqual(r.objectives.find(o => o.app === 'site_b').requests, 0);
        await slo.remove(db, 'site_b');
        assert.deepStrictEqual((await slo.list(db)).map(o => o.app), ['*']);
    });
    await t('an objective burning fast is emailed with what to do, and resolves', async () => {
        await fresh({ DMS_ALERT_MIN_REQUESTS: '50' });
        await slo.set(db, { app: 'site_a', target: 0.99, latency_ms: 1000 }, { now: T0 });
        await requests(1, { n: 100, errors: 30 });
        const s = await tick(2);
        assert.ok(s.notes.some(n => n.key === 'slo:site_a' && n.change === 'firing'), JSON.stringify(s.notes.map(n => n.key)));
        assert.match(mail[0].text, /error budget burning fast/);
        assert.match(mail[0].text, /What to do: An objective/);
        await requests(70, { n: 200 });
        const r = await tick(72);
        assert.ok(r.notes.some(n => n.key === 'slo:site_a' && n.change === 'resolved'));
    });

    console.log('alert actions:');
    await t('a silenced alert is recorded, not emailed; acknowledging; unsilencing; the history', async () => {
        await fresh();
        assert.ok((await A.silence(db, { key: 'error_rate', minutes: 99999 })).error);
        clock = T0;
        await A.silence(db, { key: 'error_rate', minutes: 60, by: 'ops@avail.test', now: T0 });
        await requests(1, { n: 100, errors: 50 });
        const s = await tick(2);
        assert.deepStrictEqual(s.silenced, ['error_rate']);
        assert.strictEqual(mail.length, 0);
        await T.flushNow();
        assert.ok((await A.ack(db, { key: 'latency', by: 'x' })).error, 'not firing: refused');
        assert.ok((await A.ack(db, { key: 'error_rate', by: 'ops@avail.test', now: clock })).ok);
        const st = await A.status(db, clock);
        const a = st.alerts.find(x => x.key === 'error_rate');
        assert.strictEqual(a.firing, true);
        assert.strictEqual(a.acked_by, 'ops@avail.test');
        assert.ok(a.silenced_until && a.runbook);
        assert.deepStrictEqual(st.silences.map(x => x.key), ['error_rate']);
        const h = await A.history(db, { from: T0 - HOUR, to: T0 + HOUR });
        assert.deepStrictEqual(h.map(x => [x.key, x.change, x.silenced]), [['error_rate', 'firing', true]]);
        await A.silence(db, { key: 'error_rate', minutes: 0 });
        assert.strictEqual((await A.status(db, clock)).silences.length, 0);
    });

    console.log('background jobs:');
    const dama = await damaDb(db);
    const pg = dama.type === 'postgres';
    const agoSql = (s, utc = false) => (pg ? `${utc ? "(NOW() AT TIME ZONE 'UTC')" : 'LOCALTIMESTAMP'} - interval '${s} seconds'` : `datetime('now', '-${s} seconds')`);
    const tbl = (n) => (pg ? `data_manager.${n}` : n);
    await dama.query(`INSERT INTO ${tbl('tasks')} (host_id, worker_path, status, queued_at) VALUES ('h', 'w/load', 'queued', ${agoSql(7200)})`);
    await dama.query(`INSERT INTO ${tbl('tasks')} (host_id, worker_path, status, queued_at, started_at) VALUES ('h', 'w/load', 'running', ${agoSql(30000)}, ${agoSql(29000)})`);
    await dama.query(`INSERT INTO ${tbl('tasks')} (host_id, worker_path, status, queued_at, started_at, completed_at) VALUES ('h', 'w/load', 'done', ${agoSql(1000)}, ${agoSql(900)}, ${agoSql(600)})`);
    await dama.query(`INSERT INTO ${tbl('tasks')} (host_id, worker_path, status, queued_at, started_at, completed_at, error, schedule_id, source_id) VALUES ('h', 'w/publish', 'error', ${agoSql(300)}, ${agoSql(200)}, ${agoSql(100)}, 'boom', 1, 7)`);
    await dama.query(`INSERT INTO ${tbl('schedules')} (worker_path, cron, enabled, next_fire_at) VALUES ('w/publish', '0 * * * *', ${pg ? 'true' : '1'}, ${agoSql(3600, true)})`);
    await dama.query(`INSERT INTO ${tbl('schedules')} (worker_path, cron, enabled, next_fire_at) VALUES ('w/load', '0 * * * *', ${pg ? 'true' : '1'}, ${pg ? "(NOW() AT TIME ZONE 'UTC') + interval '1 hour'" : "datetime('now', '+3600 seconds')"})`);
    await t('the queue, stuck tasks, the window by worker, failures and late schedules', async () => {
        const now = Date.now();
        const r = await damaTasks.report({ from: now - HOUR, to: now, now, dbs: { d1: dama } });
        const d = r.databases[0];
        assert.ok(!d.error, d.error);
        assert.deepStrictEqual([d.queued, d.running, d.done, d.failed], [1, 1, 1, 1]);
        assert.ok(Math.abs(d.oldest_queued_s - 7200) < 120, String(d.oldest_queued_s));
        assert.strictEqual(d.stuck.length, 1);
        assert.ok(Math.abs(d.stuck[0].running_s - 29000) < 120);
        assert.deepStrictEqual(d.workers.map(w => [w.worker_path, w.done, w.failed]), [['w/publish', 0, 1], ['w/load', 1, 0]]);
        assert.ok(Math.abs(d.workers[1].p50_s - 300) < 5);
        assert.deepStrictEqual([d.failures[0].error, d.failures[0].scheduled, d.failures[0].source_id], ['boom', true, 7]);
        assert.strictEqual(d.missed.length, 1);
        assert.ok(Math.abs(d.missed[0].late_s - 3600) < 120);
        const before = await damaTasks.report({ from: now - 2 * HOUR, to: now - HOUR, now, dbs: { d1: dama } });
        assert.strictEqual(before.databases[0].done + before.databases[0].failed, 0, 'the window bounds what finished');
    });
    await t('tasks past the age limit are counted, not alerted; the newest stuck come first, 20 at most', async () => {
        const now = Date.now();
        const read = async () => (await damaTasks.report({ from: now - HOUR, to: now, now, dbs: { d1: dama } })).databases[0];
        const D31 = 31 * 86400;
        const before = await read();
        await dama.query(`INSERT INTO ${tbl('tasks')} (host_id, worker_path, status, queued_at) VALUES ('gone', 'w/old', 'queued', ${agoSql(D31)})`);
        for (let i = 0; i < 25; i++) await dama.query(`INSERT INTO ${tbl('tasks')} (host_id, worker_path, status, queued_at, started_at) VALUES ('gone', 'w/old', 'running', ${agoSql(D31 + i)}, ${agoSql(D31 + i)})`);
        const d = await read();
        assert.deepStrictEqual(d.old, { queued: 1, running: 25 });
        assert.deepStrictEqual([d.queued, d.running, d.stuck.length], [before.queued, before.running, before.stuck.length]);
        assert.ok(Math.abs(d.oldest_queued_s - before.oldest_queued_s) < 120, String(d.oldest_queued_s));
        for (let i = 0; i < 25; i++) await dama.query(`INSERT INTO ${tbl('tasks')} (host_id, worker_path, status, queued_at, started_at) VALUES ('h', 'w/many', 'running', ${agoSql(90000 + i * 600)}, ${agoSql(90000 + i * 600)})`);
        const many = (await read()).stuck.map(s => s.running_s);
        assert.strictEqual(many.length, 20);
        assert.ok(many.every((s, i) => !i || s >= many[i - 1]) && many[0] < 30000, String(many));
        await dama.query(`DELETE FROM ${tbl('tasks')} WHERE worker_path IN ('w/old', 'w/many')`);
    });
    await t('alerts: a waiting queue fires; stuck, failed and missed are emailed once each', async () => {
        await fresh({}, { damaDbs: { d1: dama } });
        const s = await tick(1);
        const keys = s.notes.map(n => n.key).sort();
        assert.ok(keys.includes('task_queue:d1'), keys.join(' '));
        assert.ok(keys.some(k => /^task_stuck:d1:\d+$/.test(k)));
        assert.ok(keys.some(k => /^task_failed:d1:\d+$/.test(k)));
        assert.ok(keys.some(k => /^schedule_missed:d1:\d+:/.test(k)));
        assert.match(mail[0].text, /What to do: A DAMA task failed/);
        const again = await tick(2);
        assert.ok(!again.notes.some(n => /^task_(stuck|failed)|^schedule_missed/.test(n.key)), 'events once');
    });

    console.log('sign-in security:');
    const auth = await authDb(db);
    const base = T0 - 2 * MIN;
    for (let i = 0; i < 40; i++) await auth.query('INSERT INTO failed_logins (ip, user_email, reason, attempted_at) VALUES ($1, $2, $3, $4)', ['10.0.0.1', `u${i % 3}@x.test`, 'bad_password', authTime(auth, base + i * 1000)]);
    for (let i = 0; i < 5; i++) await auth.query('INSERT INTO failed_logins (ip, user_email, reason, attempted_at) VALUES ($1, $2, $3, $4)', ['10.0.0.1', 'u0@x.test', 'locked_ip', authTime(auth, base + 50000)]);
    for (let i = 0; i < 2; i++) await auth.query('INSERT INTO failed_logins (ip, user_email, reason, attempted_at) VALUES ($1, $2, $3, $4)', ['10.0.0.2', 'nobody@x.test', 'unknown_user', authTime(auth, base - HOUR)]);
    await auth.query('INSERT INTO logins (user_email, project_name, created_at) VALUES ($1, $2, $3)', ['u1@x.test', 'site_a', authTime(auth, base)]);
    for (const e of ['u0@x.test', 'U1@x.test']) await auth.query('INSERT INTO users (email, password) VALUES ($1, $2)', [e, 'x']);   // u2 and nobody aren't accounts
    await t('failures by reason and bucket, addresses, accounts counted not listed, locked, sign-ins', async () => {
        const r = await security.report(auth, { from: T0 - 2 * HOUR, to: T0, step: HOUR, now: T0 });
        assert.strictEqual(r.failed, 47);
        assert.deepStrictEqual([r.by_reason.bad_password, r.by_reason.locked_ip, r.by_reason.unknown_user], [40, 5, 2]);
        assert.deepStrictEqual([r.addresses, r.accounts, r.locked.addresses, r.signed_in], [2, 4, 1, 1]);
        assert.deepStrictEqual([r.top_addresses[0].ip, r.top_addresses[0].failed, r.top_addresses[0].accounts], ['10.0.0.1', 45, 3]);
        // real accounts only, most tried first, and the lockout's state now; what else was typed is only counted
        assert.deepStrictEqual(r.top_accounts.map(a => [a.account, a.failed, a.addresses, a.locked_now]), [['u0@x.test', 19, 1, true], ['u1@x.test', 13, 1, true]]);
        assert.deepStrictEqual(r.top_accounts[0].reasons, { bad_password: 14, locked_ip: 5 });
        assert.ok(!JSON.stringify(r).includes('u2@x.test') && !JSON.stringify(r).includes('nobody@x.test'), 'not an account: never shown');
        assert.deepStrictEqual(r.top_addresses.map(a => [a.ip, a.locked_now]), [['10.0.0.1', true], ['10.0.0.2', false]]);
        assert.deepStrictEqual(r.top_addresses[1].reasons, { unknown_user: 2 });
        assert.strictEqual(r.series.reduce((s, b) => s + b.failed, 0), 47);
    });
    await t('attempts: one address or one real account, newest first, what isn\'t an account hidden', async () => {
        const w = { from: T0 - 2 * HOUR, to: T0 };
        const byIp = await security.attempts(auth, { ...w, ip: '10.0.0.1', limit: 10 });
        assert.strictEqual(byIp.rows.length, 10); assert.strictEqual(byIp.more, true);
        assert.strictEqual(byIp.rows[0].reason, 'locked_ip');
        assert.ok(byIp.rows.every((x, i) => i === 0 || x.at <= byIp.rows[i - 1].at), 'newest first');
        const other = await security.attempts(auth, { ...w, ip: '10.0.0.2' });
        assert.deepStrictEqual(other.rows.map(x => [x.account, x.typed, x.reason]), [[null, true, 'unknown_user'], [null, true, 'unknown_user']]);
        const acct = await security.attempts(auth, { ...w, account: 'U0@x.test', limit: 200 });
        assert.strictEqual(acct.rows.length, 19); assert.strictEqual(acct.more, false);
        assert.ok(acct.rows.every(x => x.account === 'u0@x.test' && x.ip === '10.0.0.1'));
        assert.deepStrictEqual(await security.attempts(auth, { ...w, account: 'nobody@x.test' }), { error: 'no such account' });
        assert.deepStrictEqual(await security.attempts(auth, { ...w, account: 'u2@x.test' }), { error: 'no such account' });
        assert.ok((await security.attempts(auth, w)).error, 'one of ip / account');
    });
    await t('alerts: failed sign-ins over the threshold in 5 minutes, with the busiest address', async () => {
        await fresh({ DMS_ALERT_FAILED_LOGINS: '30' }, { authDb: auth });
        const s = await tick(0);
        const n = s.notes.find(x => x.key === 'failed_logins');
        assert.ok(n && n.change === 'firing', JSON.stringify(s.notes.map(x => x.key)));
        assert.match(n.title, /45 in 5 minutes from 1 address/);
        assert.match(n.detail[0], /^45 from 10\.0\.0\.1/);
    });

    console.log('page speed:');
    await t('pages folded, devices; the collector keeps a vitals object; p75 and verdicts', async () => {
        assert.strictEqual(vitals.pageOf('/list/12345/edit?x=1#y'), '/list/:id/edit');
        assert.strictEqual(vitals.pageOf('/a/0f9c2b1e-1111-4222-8333-444455556666'), '/a/:id');
        assert.strictEqual(vitals.deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile'), 'mobile');
        const body = collect.parseBody(JSON.stringify({ app: 'a', type: 'prod', events: [], vitals: { path: '/x', lcp: 1200, inp: 80, cls: 0.05, ttfb: 300, host: 'h' } }));
        assert.deepStrictEqual(body.vitals, { path: '/x', host: 'h', lcp: 1200, inp: 80, cls: 0.05, ttfb: 300 });
        assert.strictEqual(collect.parseBody(JSON.stringify({ app: 'a', type: 'prod', events: [] })).vitals, null);
        await fresh();
        clock = T0 + 1000;
        for (let i = 0; i < 8; i++) vitals.record({ path: '/list/1', lcp: 1000, inp: 100, cls: 0.02, ttfb: 200 }, { app: 'site_a', userAgent: 'Firefox' });
        for (let i = 0; i < 4; i++) vitals.record({ path: '/list/2', lcp: 6000, inp: 900, cls: 0.5 }, { app: 'site_a', userAgent: 'Firefox' });
        assert.strictEqual(vitals.record({ path: '/', lcp: -1 }, { app: 'site_a' }), false);
        assert.strictEqual(vitals.record({ path: '/', lcp: null, inp: null, cls: null, ttfb: null }, { app: 'site_a' }), false, 'missing is not 0');
        await T.flushNow();
        const r = await vitals.report(db, { from: T0 - HOUR, to: T0 + HOUR, now: T0 + MIN });
        assert.strictEqual(r.all.loads, 12);
        assert.deepStrictEqual(r.pages.map(p => [p.page, p.loads]), [['/list/:id', 12]]);
        assert.strictEqual(r.all.lcp_verdict, 'poor');
        assert.strictEqual(r.all.ttfb_n, 8);
        assert.strictEqual(r.all.lcp_n, 12);
        assert.ok(r.all.cls > 0.1);
        assert.strictEqual(r.devices[0].device, 'desktop');
        assert.strictEqual((await vitals.report(db, { from: T0 - HOUR, to: T0 + HOUR, app: 'other', now: T0 + MIN })).all, null);
    });

    console.log('capacity:');
    await t('sizes now, a daily snapshot, history and growth', async () => {
        await fresh();
        const m = await capacity.measure({ dbs: { main: db } });
        assert.strictEqual(m.databases[0].engine, db.type);
        assert.ok(m.databases[0].bytes > 0);
        assert.ok(m.disk === null || m.disk.total > 0);
        clock = Date.now() - 2 * 24 * HOUR;
        await capacity.snapshot({ dbs: { main: db } });
        await T.flushNow();
        const r = await capacity.report(db, { opts: { dbs: { main: db } } });
        assert.strictEqual(r.databases[0].history.length, 1);
        assert.strictEqual(typeof r.databases[0].growth_per_day, 'number');
        assert.strictEqual(capacity.growth([{ t: 0, bytes: 100 }]), null);
        assert.strictEqual(capacity.growth([{ t: 0, bytes: 100 }, { t: 2 * 24 * HOUR, bytes: 300 }]), 100);
    });
    await t('the daily jobs take no snapshot for a caller with its own db unless told which databases', async () => {
        await fresh();
        const jobs = require('../src/telemetry/jobs');
        const s1 = await jobs.runJobs({ db, now: T0, force: true, pgDatabases: [] });
        assert.strictEqual(s1.capacity, undefined);
        const s2 = await jobs.runJobs({ db, now: T0 + 2 * 24 * HOUR, force: true, pgDatabases: [], capacity: { dbs: { main: db } } });
        assert.strictEqual(s2.capacity, 1);
    });

    console.log('routes:');
    await t('the E9 routes need all-sites; objectives and silences are written; a bad body is refused', async () => {
        await fresh();
        const app = express();
        app.use(express.json());
        app.use((req, res, next) => { const e = req.headers['x-email']; if (e) req.availAuthContext = { user: { email: e } }; next(); });
        registerTelemetryRoutes(app, { db, holdsAllSites: async (site, user) => user.email === 'ops@avail.test' });
        const server = http.createServer(app);
        await new Promise(r => server.listen(0, r));
        const base = `http://127.0.0.1:${server.address().port}/dms-admin/_telemetry`;
        const ok = { 'x-email': 'ops@avail.test', 'content-type': 'application/json' };
        const post = (p, body, headers = ok) => fetch(`${base}/${p}`, { method: 'POST', headers, body: JSON.stringify(body) });
        try {
            assert.strictEqual((await post('slo', { app: '*', target: 0.99, latency_ms: 1000 }, { 'x-email': 'someone@site.test', 'content-type': 'application/json' })).status, 403);
            assert.strictEqual((await fetch(`${base}/slo`)).status, 401);
            // the security routes read the configured auth database, so here only their refusals (never reaching it)
            assert.strictEqual((await fetch(`${base}/security/attempts?ip=10.0.0.1`)).status, 401);
            assert.strictEqual((await fetch(`${base}/security/attempts?ip=10.0.0.1`, { headers: { 'x-email': 'someone@site.test' } })).status, 403);
            assert.match((await (await post('slo', { app: '*', target: 0.99, latency_ms: 999 })).json()).error, /latency_ms/);
            assert.ok((await (await post('slo', { app: '*', target: 0.99, latency_ms: 1000 })).json()).ok);
            const rep = await (await fetch(`${base}/slo`, { headers: ok })).json();
            assert.deepStrictEqual([rep.objectives[0].app, rep.objectives[0].by], ['*', 'ops@avail.test']);
            assert.ok((await (await post('slo/remove', { app: '*' })).json()).ok);
            const sil = await (await post('alerts/silence', { key: 'latency', minutes: 30 })).json();
            assert.ok(sil.until);
            assert.match((await (await post('alerts/ack', { key: 'latency' })).json()).error, /not firing/);
            assert.ok(Array.isArray((await (await fetch(`${base}/alerts/history?minutes=60`, { headers: ok })).json()).rows));
            assert.ok(Array.isArray((await (await fetch(`${base}/releases?minutes=60`, { headers: ok })).json()).rows));
            assert.deepStrictEqual((await (await fetch(`${base}/jobs?minutes=60`, { headers: ok })).json()).databases, []);
            assert.strictEqual((await (await fetch(`${base}/vitals?minutes=60`, { headers: ok })).json()).all, null);
            assert.match((await (await fetch(`${base}/releases?from=x&to=1`, { headers: ok })).json()).error, /from and to/);
        } finally { server.close(); }
    });

    T._reset(); E._reset(); A._reset({ env: {}, authDb: null, damaDbs: {} });
    if (dama !== db && dama.close) dama.close();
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
