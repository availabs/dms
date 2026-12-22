#!/usr/bin/env node
/**
 * The query wrapper's cost against budget D4 (≤ 0.1 ms p99 added per request;
 * planning/tasks/current/observability-e3-inefficiencies.md, Testing).
 *
 *   node tests/bench-telemetry-db.js [queriesPerRequest=30]
 *
 * What a statement pays is the wrapper alone: two hrtime reads, the fingerprint lookup, one count, one observe and
 * the request context's two additions. It is timed on a stand-in adapter whose `_execute` returns at once, so the
 * database's own time doesn't hide microseconds:
 *   1. cache hits: 200 statement shapes with $N parameters (the server's normal case), in a request context;
 *   2. cache misses: every statement new (literals inlined, the worst case: fingerprinting runs every time);
 *   3. per request: N statements from the hit mix inside one context, the request's added total.
 * Reported against the same loop on an unwrapped adapter. No database: the writer is never activated.
 */
'use strict';

const T = require('../src/telemetry');
const TDB = require('../src/telemetry/db');

const BUDGET_US = 100;
const PER_REQUEST = Number(process.argv[2]) || 30;
T._reset({ env: { DMS_TELEMETRY: 'on' } });
TDB._reset({ env: { DMS_TELEMETRY: 'on', DMS_TELEMETRY_SLOW_MS: '1000000' } });

const pct = (arr, q) => { const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const fakeAdapter = () => ({ type: 'sqlite', _execute: () => ({ rows: [1, 2, 3] }) });
const plain = fakeAdapter();
const timed = TDB.instrument(fakeAdapter(), 'bench');

const SHAPES = Array.from({ length: 200 }, (_, i) =>
    `SELECT id, app, type, data FROM dms_site_${i % 7}.data_items WHERE app = $1 AND type = $2 AND (data->>'k${i}') = $3 ORDER BY id LIMIT 100`);

function timeEach(n, run) {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const t0 = process.hrtime.bigint();
        run(i);
        out[i] = Number(process.hrtime.bigint() - t0) / 1e3;   // µs
    }
    return out;
}
const report = (label, base, withT) => {
    const row = (q) => (pct(withT, q) - pct(base, q)).toFixed(2);
    console.log(`${label.padEnd(30)} added µs  p50 ${row(0.5)}  p99 ${row(0.99)}  (plain p99 ${pct(base, 0.99).toFixed(2)})`);
};

// a request as the middleware sees it: a /graph get, its statements inside a Falcor route (the common case), so each
// statement names its caller from the route the way production does; background statements are timed apart
const fakeReq = () => ({ originalUrl: '/graph?method=get', url: '/graph?method=get', method: 'GET', headers: {}, query: {}, _falcorContext: { method: 'get' } });
const inRequest = (fn) => TDB.context(fakeReq(), () => TDB.withCaller('falcor get dms.data[{keys:app}].byId[{keys:ids}]', fn));
const N = 200000;
// warm up both paths and the cache
for (let i = 0; i < 50000; i++) { plain._execute(SHAPES[i % 200], []); inRequest(() => timed._execute(SHAPES[i % 200], [])); }

console.log(`per statement (${N.toLocaleString()} each):`);
const ctxRun = (fn) => (i) => inRequest(() => fn(i));
report('cache hit, in a request', timeEach(N, ctxRun(i => plain._execute(SHAPES[i % 200], []))), timeEach(N, ctxRun(i => timed._execute(SHAPES[i % 200], []))));
const unique = (i) => `SELECT * FROM data_items WHERE id = ${i} AND data->>'title' = 'title number ${i}' AND app = 'site_${i % 50}'`;
const miss = timeEach(N / 4, i => timed._execute(unique(i + 1e6), []));
const missBase = timeEach(N / 4, i => plain._execute(unique(i + 2e6), []));
report('cache miss (literals inlined)', missBase, miss);

// outside any request: the caller is read off the stack, once per statement
report('background (stack read)', timeEach(N / 10, i => plain._execute(SHAPES[i % 200], [])), timeEach(N / 10, i => timed._execute(SHAPES[i % 200], [])));
// in a request but outside a Falcor route: the caller from the route, each statement
report('in a request, no route', timeEach(N / 4, i => TDB.context(fakeReq(), () => plain._execute(SHAPES[i % 200], []))), timeEach(N / 4, i => TDB.context(fakeReq(), () => timed._execute(SHAPES[i % 200], []))));

const R = 20000;
const req = (ad) => (r) => inRequest(() => { for (let q = 0; q < PER_REQUEST; q++) ad._execute(SHAPES[(r * 7 + q) % 200], []); });
const base = timeEach(R, req(plain)), withT = timeEach(R, req(timed));
const addedP99 = pct(withT, 0.99) - pct(base, 0.99);
console.log(`\nper request, ${PER_REQUEST} statements (${R.toLocaleString()} requests):`);
report(`${PER_REQUEST} statements`, base, withT);

const c = TDB.cacheStats();
console.log(`\nfingerprint cache: ${c.size} entries, hit rate ${(100 * c.hits / (c.hits + c.misses)).toFixed(1)}% over this run (the miss pass included)`);
console.log(`budget: ≤ ${BUDGET_US} µs p99 per request → ${addedP99 <= BUDGET_US ? 'PASS' : 'FAIL'} (${addedP99.toFixed(1)} µs)`);
process.exit(addedP99 <= BUDGET_US ? 0 : 1);
