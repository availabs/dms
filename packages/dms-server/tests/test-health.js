#!/usr/bin/env node
/**
 * GET /_dms/health (src/health; planning/tasks/current/observability-e7-health-endpoint.md) over HTTP with stub
 * databases: ok / unavailable, a slow database, nothing leaked, the cache and the shared in-flight check, state-change
 * logging, HEAD, no-store, and that it answers ahead of a catch-all that would take any path (as hosted sites do).
 *
 *   node tests/test-health.js        (no database)
 */
'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const { mountHealth } = require('../src/health');

let pass = 0, fail = 0;
const t = async (name, fn) => {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); }
    catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 5).join('\n      ')}`); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// A stub adapter: `mode` ok | fail | slow; counts its queries.
const stub = (mode = 'ok') => {
    const db = { mode, queries: 0, async query(sql) {
        db.queries++;
        assert.strictEqual(sql, 'SELECT 1');
        if (db.mode === 'fail') throw new Error('connect ECONNREFUSED 10.0.0.5:5432 password for user "dms_secret_user"');
        if (db.mode === 'slow') await sleep(300);
        return { rows: [{ '?column?': 1 }] };
    } };
    return db;
};

async function serve(opts, extra = () => {}) {
    const app = express();
    const route = mountHealth(app, opts);
    extra(app);
    const server = http.createServer(app).listen(0);
    await new Promise(r => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = async (path = '/_dms/health', init = {}) => {
        const r = await fetch(base + path, init);
        return { status: r.status, body: await r.text(), cache: r.headers.get('cache-control') };
    };
    return { route, get, close: () => new Promise(r => server.close(r)) };
}

(async () => {
    await t('200 {status:ok} when both databases answer; no-store; HEAD has the status and no body', async () => {
        const dms = stub(), auth = stub();
        const s = await serve({ databases: () => [['dms', dms], ['auth', auth]], log: () => {} });
        try {
            const r = await s.get();
            assert.deepStrictEqual([r.status, JSON.parse(r.body), r.cache], [200, { status: 'ok' }, 'no-store']);
            const h = await s.get('/_dms/health', { method: 'HEAD' });
            assert.deepStrictEqual([h.status, h.body], [200, '']);
        } finally { await s.close(); }
    });

    await t('503 {status:unavailable} when one database fails or is slower than the timeout; the body names nothing', async () => {
        const dms = stub(), auth = stub('fail');
        const s = await serve({ databases: () => [['dms', dms], ['auth', auth]], cacheMs: 0, timeoutMs: 100, log: () => {} });
        try {
            const r = await s.get();
            assert.deepStrictEqual([r.status, JSON.parse(r.body)], [503, { status: 'unavailable' }]);
            assert.ok(!/auth|ECONNREFUSED|10\.0\.0\.5|dms_secret|5432/.test(r.body));
            auth.mode = 'ok'; dms.mode = 'slow';
            const t0 = Date.now();
            const slow = await s.get();
            assert.strictEqual(slow.status, 503);
            assert.ok(Date.now() - t0 < 280, 'answered at the timeout, not when the slow database finished');
            dms.mode = 'ok';
            assert.strictEqual((await s.get()).status, 200);
        } finally { await s.close(); }
    });

    await t('cached: 50 polls inside the window run one check; concurrent polls share it; a new check after the window', async () => {
        let clock = 1000;
        const dms = stub('slow'), auth = stub();
        const s = await serve({ databases: () => [['dms', dms], ['auth', auth]], cacheMs: 5000, timeoutMs: 1000, now: () => clock, log: () => {} });
        try {
            const all = await Promise.all(Array.from({ length: 20 }, () => s.get()));     // concurrent, while the slow check runs
            assert.ok(all.every(r => r.status === 200));
            assert.deepStrictEqual([dms.queries, auth.queries], [1, 1]);
            for (let i = 0; i < 30; i++) await s.get();
            assert.deepStrictEqual([dms.queries, auth.queries], [1, 1]);
            clock += 5001;
            await s.get();
            assert.deepStrictEqual([dms.queries, auth.queries], [2, 2]);
        } finally { await s.close(); }
    });

    await t('a state change is logged once (failing, answering again), never once per poll', async () => {
        const lines = [];
        const auth = stub('fail');
        const s = await serve({ databases: () => [['dms', stub()], ['auth', auth]], cacheMs: 0, log: (m) => lines.push(m) });
        try {
            for (let i = 0; i < 5; i++) await s.get();
            auth.mode = 'ok';
            for (let i = 0; i < 5; i++) await s.get();
        } finally { await s.close(); }
        assert.strictEqual(lines.length, 2, JSON.stringify(lines));
        assert.ok(/auth failing/.test(lines[0]) && /auth answering again/.test(lines[1]));
    });

    await t('a databases() that throws answers 503, not a crash', async () => {
        const s = await serve({ databases: () => { throw new Error('no config'); }, cacheMs: 0, log: () => {} });
        try { assert.strictEqual((await s.get()).status, 503); } finally { await s.close(); }
    });

    await t('mounted first, it answers on any Host ahead of a catch-all that takes every path (as a hosted site does)', async () => {
        const s = await serve({ databases: () => [['dms', stub()]], log: () => {} },
            (app) => app.use((req, res) => res.status(200).send('<html>site index</html>')));
        try {
            const r = await s.get('/_dms/health', { headers: { Host: 'www.somesite.org' } });
            assert.deepStrictEqual([r.status, JSON.parse(r.body)], [200, { status: 'ok' }]);
        } finally { await s.close(); }
    });

    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
