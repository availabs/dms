#!/usr/bin/env node
/**
 * Identified product events (planning/tasks/current/observability-e5-product-events.md; src/telemetry/usage.js):
 * events named by the verbs a write needs (routes/auth judge.js verbsFor), counted when the write commits, through
 * the real Falcor write path for an editor and an `<app> Admin`; the daily anonymous totals (usage_daily,
 * active_users_daily, cohorts_weekly); the id period (DMS_TELEMETRY_USER_ID_DAYS) on every identified table; the
 * switches; the /usage route.
 *
 *   node tests/test-telemetry-usage.js        (DMS_TEST_DB, default dms-sqlite-test)
 */
'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');

const DB_NAME = process.env.DMS_TEST_DB || 'dms-sqlite-test';
const T = require('../src/telemetry');
const U = require('../src/telemetry/usage');
const jobs = require('../src/telemetry/jobs');
const { verbsFor } = require('../src/routes/auth/judge');
const { fieldMaps } = require('../src/routes/auth/vocabulary');
const RULES = require('../src/routes/auth/rules');
const { registerTelemetryRoutes } = require('../src/telemetry/routes');
const { createTestGraph } = require('./graph');
const { getDb, awaitReady } = require('../src/db');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 6).join('\n      ')}`); }
};
const DAY = 24 * 60 * 60 * 1000;
const APP = `usage-test-${Date.now()}`;

// The page pattern's declared verbs (packages/dms/src/patterns/page/page.format.js permissionDomain), as a pattern row
// stamps them: which fields each governs.
const PAGE_VOCAB = {
    descendants: [
        { value: 'view-page' },
        { value: 'edit-page', fields: ['*', 'filters'] },
        { value: 'create-page' },
        { value: 'edit-page-permissions', fields: ['authPermissions'] },
        { value: 'publish-page', fields: ['sections', 'section_groups', 'dataSources'], when: [{ field: 'published', notValue: 'draft' }] },
        { value: 'edit-page-params', fields: ['filters'] },
    ],
};

async function main() {
    const db = getDb(DB_NAME);
    await awaitReady();
    const rows = async (where = '', params = []) => {
        await T.flushNow();
        return (await db.query(`SELECT app, user_id, event, kind, count FROM ${T.tableOf(db, U.EVENTS)} WHERE app = $1 ${where}`, [APP, ...params])).rows
            .map(r => ({ user_id: r.user_id === null ? null : +r.user_id, event: r.event, kind: r.kind, count: +r.count }));
    };
    const total = (list) => {
        const m = {};
        for (const r of list) { const k = `${r.user_id}:${r.event}:${r.kind}`; m[k] = (m[k] || 0) + r.count; }
        return m;
    };
    async function fresh(env = {}) {
        T._reset({ db, env: { DMS_TELEMETRY: 'on', ...env } });
        U._reset({ env: { DMS_TELEMETRY: 'on', ...env } });
        await T.ensureTables(db);
        for (const n of [U.EVENTS, U.LINKS, 'usage_daily', 'active_users_daily', 'cohorts_weekly']) {
            for (const p of T.physicalTables(db, T.tables.get(n))) await db.query(`DELETE FROM ${p.table} WHERE app = $1`, [APP]);
        }
        await db.query(`DELETE FROM ${T.tableOf(db, 'job_state')} WHERE name = 'usage:day'`);
    }

    console.log('verbsFor:');
    await t('a write is named by the verbs its rule needs, one per requirement, whoever asks', async () => {
        const maps = fieldMaps(PAGE_VOCAB);
        const page = RULES.page;
        const v = (op, patch) => verbsFor(page, { op, keys: Object.keys(patch), patch, maps, scope: 'descendants' });
        assert.deepStrictEqual(v('create', {}), ['create-page']);
        assert.deepStrictEqual(v('edit', { title: 'x' }), ['edit-page']);
        assert.deepStrictEqual(v('edit', { sections: [], published: 'published' }), ['publish-page']);
        assert.deepStrictEqual(v('edit', { title: 'x', sections: [] }), ['edit-page', 'publish-page']);
        assert.deepStrictEqual(v('edit', { authPermissions: {} }), ['edit-page-permissions']);
        assert.deepStrictEqual(v('delete', {}), ['edit-page']);
        assert.deepStrictEqual(verbsFor(RULES.component, { op: 'create' }), ['edit-page'], 'any-of: the first named');
        assert.deepStrictEqual(verbsFor(page, { op: 'edit', keys: [] }), [], 'no change: nothing');
        assert.deepStrictEqual(verbsFor(null, { op: 'edit', keys: ['x'] }), [], 'no rule: nothing (the caller uses the op)');
        assert.deepStrictEqual(verbsFor(page, { op: 'update-source' }), ['update-source'], 'a named verb is itself');
    });

    console.log('the write path:');
    const editor = { id: 501, email: 'editor@usage.test', groups: ['someone'], authed: true };
    const admin = { id: 502, email: 'admin@usage.test', groups: [`${APP} Admin`], authed: true };
    const gEditor = createTestGraph(DB_NAME, { user: editor });
    const gAdmin = createTestGraph(DB_NAME, { user: admin });
    const idOf = (res) => +Object.keys(res.jsonGraph.dms.data.byId)[0];
    let pageId = null;
    await t('create / edit / publish / delete through Falcor, as an editor and as an <app> Admin, named the same', async () => {
        await fresh();
        await gAdmin.callAsync(['dms', 'data', 'create'], [APP, 'prod:site', { site_name: 'usage' }]);
        await gAdmin.callAsync(['dms', 'data', 'create'], [APP, 'prod|docs:pattern', { name: 'docs', authVocabulary: PAGE_VOCAB }]);
        pageId = idOf(await gEditor.callAsync(['dms', 'data', 'create'], [APP, 'docs|page', { title: 'p1', published: 'draft' }]));
        await gEditor.callAsync(['dms', 'data', 'edit'], [APP, pageId, { title: 'p1 edited' }]);
        await gEditor.callAsync(['dms', 'data', 'edit'], [APP, pageId, { sections: [], published: 'published' }]);
        await gAdmin.callAsync(['dms', 'data', 'edit'], [APP, pageId, { title: 'p1 by admin' }]);
        await gAdmin.callAsync(['dms', 'data', 'edit'], [APP, pageId, { sections: [], published: 'published', section_groups: [] }]);
        await gEditor.callAsync(['dms', 'data', 'edit'], [APP, pageId, { title: 'p1 by admin' }]);   // no change: not a write
        const m = total(await rows());
        assert.strictEqual(m['501:create-page:page'], 1, JSON.stringify(m));
        assert.strictEqual(m['501:edit-page:page'], 1, JSON.stringify(m));
        assert.strictEqual(m['501:publish-page:page'], 1, JSON.stringify(m));
        assert.strictEqual(m['502:edit-page:page'], 1, JSON.stringify(m));
        assert.strictEqual(m['502:publish-page:page'], 1, JSON.stringify(m));
        await gEditor.callAsync(['dms', 'data', 'delete'], [APP, 'docs|page', pageId]);
        assert.strictEqual(total(await rows())['501:edit-page:page'], 2, 'a delete needs edit-page');
    });

    await t('noted but not committed is not counted; commit counts once', async () => {
        await fresh();
        const meta = {};
        U.note(meta, { app: APP, userId: 7, kind: 'page', op: 'edit', needs: ['edit-page'] });
        assert.deepStrictEqual(await rows(), []);
        U.commit(meta); U.commit(meta);
        assert.deepStrictEqual(total(await rows()), { '7:edit-page:page': 1 });
        U.note(null, { app: APP, userId: 8, kind: '', op: 'create', needs: [] });     // no request: now, by op
        assert.strictEqual(total(await rows())['8:create:'], 1);
    });

    await t('DMS_TELEMETRY_USER_IDS=off keeps the count, not the user; DMS_TELEMETRY_USAGE=off records nothing', async () => {
        await fresh({ DMS_TELEMETRY_USER_IDS: 'off' });
        U.record(APP, 9, 'sign-in');
        assert.deepStrictEqual(await rows(), [{ user_id: null, event: 'sign-in', kind: '', count: 1 }]);
        await fresh({ DMS_TELEMETRY_USAGE: 'off' });
        U.record(APP, 9, 'sign-in');
        assert.deepStrictEqual(await rows(), []);
    });

    await t('session links (E5): a verified user\'s analytics session, once an hour per process; bad ids refused; nothing at all with user ids off', async () => {
        const links = async () => { await T.flushNow(); return (await db.query(`SELECT app, session_id, user_id FROM ${T.tableOf(db, U.LINKS)} WHERE app = $1 ORDER BY session_id`, [APP])).rows.map(r => `${r.session_id}:${r.user_id === null ? null : +r.user_id}`); };
        await fresh();
        const sid = '0b7c3e2a-1d4f-4a8e-9c6b-2f1e0d9c8b7a';
        U.link(APP, 5, sid); U.link(APP, 5, sid);                    // a renewal on every load: one link
        U.link(APP, 6, 'other-session-1234');
        for (const bad of [undefined, '', 'x', 'a b c d e f g h', 'z'.repeat(65), 42, { id: 1 }]) U.link(APP, 5, bad);
        U.link(APP, null, 'no-user-session');
        assert.deepStrictEqual(await links(), [`${sid}:5`, 'other-session-1234:6']);
        assert.deepStrictEqual(T.tables.get(U.LINKS).identCols, ['user_id'], 'kept no longer than the id period');
        await fresh({ DMS_TELEMETRY_USER_IDS: 'off' });
        U.link(APP, 5, sid);
        assert.deepStrictEqual(await links(), [], 'the link table stores nothing');
        await fresh({ DMS_TELEMETRY_USAGE: 'off' });
        U.link(APP, 5, sid);
        assert.deepStrictEqual(await links(), []);
    });

    console.log('daily totals:');
    // day 0 = a Monday, 40 days ago, so the window is inside the id period
    const today = Date.now() - (Date.now() % DAY);
    const d0 = U.weekOf(today - 40 * DAY);
    const at = (day, user, event = 'edit-page', n = 1) => {
        T._reset({ db, now: () => d0 + day * DAY + 3600 * 1000, env: { DMS_TELEMETRY: 'on' } });
        for (let i = 0; i < n; i++) U.record(APP, user, event, 'page');
        return T.flushNow();
    };
    await t('DAU / WAU / MAU, new users, events and distinct users per event; rerun is idempotent', async () => {
        await fresh();
        await at(0, 1, 'edit-page', 3); await at(0, 2, 'publish-page');
        await at(1, 1); await at(3, 3, 'sign-in');
        await at(8, 1); await at(8, 4);
        await db.query(`DELETE FROM ${T.tableOf(db, 'job_state')} WHERE name = 'usage:day'`);
        // only this app's minutes are the oldest the job sees if run alone: start it at d0
        await db.query(`INSERT INTO ${T.tableOf(db, 'job_state')} (name, value, updated_at) VALUES ('usage:day', $1, $2)`, [new Date(d0 - DAY).toISOString(), new Date().toISOString()]);
        const s = await U.dailyTotals(db, today + 1000);
        assert.ok(s.days >= 9, JSON.stringify(s));
        const act = async () => (await db.query(`SELECT ts, dau, wau, mau, new_users FROM ${T.tableOf(db, 'active_users_daily')} WHERE app = $1 ORDER BY ts`, [APP])).rows
            .map(r => [Math.round((Date.parse(r.ts instanceof Date ? r.ts.toISOString() : r.ts) - d0) / DAY), +r.dau, +r.wau, +r.mau, +r.new_users]);
        const a = await act();
        assert.deepStrictEqual(a.find(r => r[0] === 0), [0, 2, 2, 2, 2]);
        assert.deepStrictEqual(a.find(r => r[0] === 1), [1, 1, 2, 2, 0]);
        assert.deepStrictEqual(a.find(r => r[0] === 3), [3, 1, 3, 3, 1]);
        assert.deepStrictEqual(a.find(r => r[0] === 8), [8, 2, 3, 4, 1], JSON.stringify(a));   // week (days 2–8): users 1, 3, 4; month: 1–4
        const ud = (await db.query(`SELECT ts, event, events, users FROM ${T.tableOf(db, 'usage_daily')} WHERE app = $1 AND ts = $2`, [APP, new Date(d0).toISOString()])).rows
            .map(r => [r.event, +r.events, +r.users]).sort();
        assert.deepStrictEqual(ud, [['edit-page', 3, 1], ['publish-page', 1, 1]]);
        await db.query(`UPDATE ${T.tableOf(db, 'job_state')} SET value = $1 WHERE name = 'usage:day'`, [new Date(d0 - DAY).toISOString()]);
        await U.dailyTotals(db, today + 1000);
        assert.deepStrictEqual(await act(), a, 'rerun: same rows');
    });

    await t('cohorts: users by their first week, active again k weeks later', async () => {
        const c = (await db.query(`SELECT ts, week_offset, users, cohort_size FROM ${T.tableOf(db, 'cohorts_weekly')} WHERE app = $1 AND ts = $2 ORDER BY week_offset`,
            [APP, new Date(d0).toISOString()])).rows.map(r => [+r.week_offset, +r.users, +r.cohort_size]);
        assert.deepStrictEqual(c.slice(0, 3), [[0, 3, 3], [1, 1, 3], [2, 0, 3]]);   // users 1, 2, 3 started in week 0; user 1 back in week 1
        const w1 = (await db.query(`SELECT week_offset, users, cohort_size FROM ${T.tableOf(db, 'cohorts_weekly')} WHERE app = $1 AND ts = $2 ORDER BY week_offset`,
            [APP, new Date(d0 + 7 * DAY).toISOString()])).rows.map(r => [+r.week_offset, +r.users, +r.cohort_size]);
        assert.deepStrictEqual(w1[0], [0, 1, 1]);                                     // user 4
    });

    await t('the id period: user_events and every other identified table pruned at DMS_TELEMETRY_USER_ID_DAYS', async () => {
        await fresh();
        const E = require('../src/telemetry/errors');
        const samples = T.tableOf(db, E.SAMPLES);
        await db.query(`DELETE FROM ${samples} WHERE app = $1`, [APP]);
        await at(0, 1);                                     // 40+ days ago
        T._reset({ db, now: () => d0 + 3600 * 1000, env: { DMS_TELEMETRY: 'on' } });
        E._reset({ env: { DMS_TELEMETRY: 'on' } });
        E.record(new Error('old sample'), { source: 'server', kind: 'x', app: APP, user_id: 1 });   // 40+ days: within its own 90
        await T.flushNow();
        assert.strictEqual((await db.query(`SELECT COUNT(1) AS n FROM ${samples} WHERE app = $1`, [APP])).rows[0].n * 1, 1, 'the old sample is there first');
        await at(39, 2);                                    // within a few days
        const prev = process.env.DMS_TELEMETRY_USER_ID_DAYS;
        process.env.DMS_TELEMETRY_USER_ID_DAYS = '30';
        try {
            T._reset({ db, env: { DMS_TELEMETRY: 'on' } });
            // the shared test database: an earlier test process may still hold the job lease
            await db.query(`UPDATE ${T.tableOf(db, 'job_state')} SET lease_until = NULL WHERE name = 'runner'`);
            const s = await jobs.runJobs({ db, force: true, pgDatabases: [] });
            assert.ok(s.lease && !s.error, JSON.stringify(s));
        } finally { if (prev === undefined) delete process.env.DMS_TELEMETRY_USER_ID_DAYS; else process.env.DMS_TELEMETRY_USER_ID_DAYS = prev; }
        assert.deepStrictEqual((await rows()).map(r => r.user_id), [2]);
        assert.strictEqual((await db.query(`SELECT COUNT(1) AS n FROM ${samples} WHERE app = $1`, [APP])).rows[0].n * 1, 0, 'error sample past 30 days pruned');
    });

    console.log('route:');
    await t('/dms-admin/_telemetry/usage: all-sites only, one app, with users and their emails, live counts', async () => {
        await fresh();
        T._reset({ db, env: { DMS_TELEMETRY: 'on' } });
        U.record(APP, 1, 'edit-page', 'page'); U.record(APP, 1, 'publish-page', 'page'); U.record(APP, 2, 'sign-in');
        U.record('another-app', 3, 'sign-in');
        await T.flushNow();
        const app = express();
        app.use((req, res, next) => { const e = req.headers['x-email']; if (e) req.availAuthContext = { user: { email: e } }; next(); });
        registerTelemetryRoutes(app, { db, holdsAllSites: async (site, user) => user.email === 'ops@avail.test',
            emailOf: async (ids) => new Map(ids.map(i => [i, `user${i}@x.test`])) });
        const server = http.createServer(app);
        await new Promise(r => server.listen(0, r));
        const base = `http://127.0.0.1:${server.address().port}/dms-admin/_telemetry/usage`;
        try {
            const ok = { headers: { 'x-email': 'ops@avail.test' } };
            const r = await (await fetch(`${base}?app=${APP}&days=7`, ok)).json();
            assert.deepStrictEqual(r.events.map(e => [e.event, e.events, e.users]).sort(), [['edit-page', 1, 1], ['publish-page', 1, 1], ['sign-in', 1, 1]]);
            assert.deepStrictEqual(r.users.map(u => [u.user_id, u.email, u.events]), [[1, 'user1@x.test', 2], [2, 'user2@x.test', 1]]);
            assert.ok(!JSON.stringify(r).includes('another-app') && !JSON.stringify(r).includes('user3'), 'another app stays out');
            assert.deepStrictEqual(r.live, { today: 2, week: 2, month: 2 }, 'people so far today / 7 days / 30 days, from the raw rows');
            assert.match((await (await fetch(base, ok)).json()).error, /app is required/);
            assert.strictEqual((await fetch(`${base}?app=${APP}`, { headers: { 'x-email': 'someone@site.test' } })).status, 403);
        } finally { server.close(); }
    });

    await fresh();
    T._reset(); U._reset();
    console.log(`\n${pass} passed, ${fail} failed`);
    return fail;
}

main().then(f => process.exit(f ? 1 : 0)).catch(e => { console.error(e); process.exit(1); });
