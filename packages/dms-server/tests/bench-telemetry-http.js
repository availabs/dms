#!/usr/bin/env node
/**
 * The request middleware's cost against budget D4 (≤ 0.1 ms p99 added per request;
 * planning/tasks/current/observability-e2-server-health.md, Testing).
 *
 *   node tests/bench-telemetry-http.js
 *
 * 1. Added work per request, isolated: the middleware call plus its `finish` handler (key, count, observe) on
 *    fake request/response objects, 200,000 requests over 2,000 keys (100 routes × 5 apps × 4 status classes),
 *    timed one by one. This is what a request pays; HTTP noise would hide microseconds.
 * 2. End to end, for scale: 5,000 sequential keep-alive requests to a local Express app with and without the
 *    middleware. Reported, not judged (run-to-run noise is larger than the effect).
 * No database: the writer is never activated, so nothing is flushed.
 */
'use strict';

const { EventEmitter } = require('events');
const http = require('http');
const express = require('express');
const T = require('../src/telemetry');
const telemetryHttp = require('../src/telemetry/http');

const BUDGET_US = 100;
T._reset({ env: { DMS_TELEMETRY: 'on' } });
telemetryHttp._reset({ env: { DMS_TELEMETRY_HTTP: 'on' }, resolve: async () => '' });

const pct = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

function fakeReq(i) {
    const req = new EventEmitter();
    const r = i % 100, a = Math.floor(i / 100) % 5;
    req.method = 'GET';
    req.originalUrl = `/dms-admin/app${a}/thing${r}/${i}?q=1`;
    req.headers = { host: 'api.test', 'x-dms-app': `app${a}` };
    req.query = {};
    req.route = { path: `/dms-admin/:app/thing${r}/:id` };
    req.baseUrl = '';
    req.params = { app: `app${a}` };
    return req;
}
function fakeRes(i) {
    const res = new EventEmitter();
    res.statusCode = [200, 304, 404, 500][Math.floor(i / 500) % 4];
    res.headersSent = true;
    res.writableFinished = true;
    res.getHeader = () => '1234';
    return res;
}

const mw = telemetryHttp.middleware();
const N = 200000;
const times = new Float64Array(N);
const noop = () => {};
for (let i = 0; i < 20000; i++) { const req = fakeReq(i), res = fakeRes(i); mw(req, res, noop); res.emit('finish'); }   // warm up
for (let i = 0; i < N; i++) {
    const req = fakeReq(i), res = fakeRes(i);
    const t0 = process.hrtime.bigint();
    mw(req, res, noop);
    res.emit('finish');
    times[i] = Number(process.hrtime.bigint() - t0) / 1000;
}
const p50 = pct(times, 0.5), p99 = pct(times, 0.99), max = pct(times, 1);
const keys = T._state().cur.tables.get('http_metrics').keys.size;
console.log(`added per request: p50 ${p50.toFixed(2)} µs, p99 ${p99.toFixed(2)} µs, max ${max.toFixed(0)} µs (${keys} keys held)  budget p99 ${BUDGET_US} µs  ${p99 <= BUDGET_US ? 'OK' : 'OVER'}`);

async function endToEnd(withMw) {
    const app = express();
    if (withMw) app.use(telemetryHttp.middleware());
    app.get('/dms-admin/:app/x', (req, res) => res.json({ ok: 1 }));
    const server = http.createServer(app).listen(0);
    await new Promise(r => server.once('listening', r));
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const get = () => new Promise((resolve, reject) => http.get({ port: server.address().port, path: '/dms-admin/a/x', agent }, (res) => { res.resume(); res.on('end', resolve); }).on('error', reject));
    for (let i = 0; i < 500; i++) await get();
    const lat = [];
    for (let i = 0; i < 5000; i++) { const t0 = process.hrtime.bigint(); await get(); lat.push(Number(process.hrtime.bigint() - t0) / 1000); }
    agent.destroy(); server.close();
    return { p50: pct(lat, 0.5), p99: pct(lat, 0.99) };
}

(async () => {
    const off = await endToEnd(false), on = await endToEnd(true);
    console.log(`end to end (5,000 local requests, reported only): without p50 ${off.p50.toFixed(0)} µs p99 ${off.p99.toFixed(0)} µs; with p50 ${on.p50.toFixed(0)} µs p99 ${on.p99.toFixed(0)} µs`);
    process.exit(p99 <= BUDGET_US ? 0 : 1);
})();
