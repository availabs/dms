'use strict';
/**
 * Query timing: every statement through a database adapter, counted per minute by its fingerprint
 * (planning/tasks/current/observability-e3-inefficiencies.md §1–3; documentation/telemetry.md).
 *
 * `instrument(adapter, name)` is applied once per adapter, in db/index.js getDb:
 *  - SQLite: every statement, on the adapter or a `tx`, ends in the synchronous `_execute`; that one method is
 *    wrapped, so each statement is timed once (lock waits are not database time and are left out).
 *  - Postgres: `query` and `promise` (each goes to the pool on its own) and each transaction handle's `query`
 *    (`_makeTx`; `tx.promise` calls `tx.query`, so it is counted once).
 *
 * Per statement: one hrtime read, a fingerprint (a Map lookup once seen), one count + one observe. Statements on
 * telemetry's own tables are skipped (the writer would otherwise count its own flushes). Parameter values are never
 * read, and error messages never stored (E4 owns errors).
 *
 * Per request: the E2 middleware runs each request in `context()` (an AsyncLocalStorage store); a statement adds
 * to its query count and DB ms, which `http_metrics` records at `finish`. A statement outside any request (jobs,
 * startup) counts in `db_metrics` only.
 *
 * Caller: every statement is counted under who ran it (`callerOf`), so a query shape can be traced to its code:
 *  - inside a Falcor route: `falcor <method> <route pattern>` (telemetry/falcor.js runs each route in `withCaller`);
 *  - elsewhere in a request: the route template, as http_metrics keys it (`/graph, outside a Falcor route` for the
 *    sign-in check and router set-up of a /graph request; `[before a route]` for any other middleware);
 *  - outside any request (task polling, schedules, retention, startup): `[background] <file:function>`, the first
 *    frame on the stack outside the database layer. That costs one stack read per such statement; background
 *    statements are few next to requests'.
 *
 * Slow statements (≥ DMS_TELEMETRY_SLOW_MS, default 500) are sampled into `slow_queries` with the request's route and
 * app, at most DMS_TELEMETRY_SLOW_MAX (default 100) a minute per process; `db_metrics.slow` counts them all.
 */

const crypto = require('crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const T = require('./index');

T.defineTable('db_metrics', {
    kind: 'aggregate',
    key: ['db', 'fingerprint', 'op', 'caller'],
    measures: ['calls', 'errors', 'rows', { name: 'total_ms', type: 'real' }, 'slow'],
    histograms: ['duration'],
    retention: { raw: '30d', hourly: '1y' },
});

T.defineTable('slow_queries', {
    kind: 'append',
    columns: ['db', 'fingerprint', 'op', { name: 'ms', type: 'real' }, { name: 'rows', type: 'int' }, 'app', 'kind', 'route', 'caller'],
    retention: { raw: '30d' },
});

let enabled = true;
let slowMs = 500;
let slowMax = 100;
function configure(env = process.env) {
    const off = (v) => String(v ?? 'on').toLowerCase() === 'off';
    enabled = !off(env.DMS_TELEMETRY) && !off(env.DMS_TELEMETRY_DB);
    slowMs = Math.max(1, +env.DMS_TELEMETRY_SLOW_MS || 500);
    slowMax = Math.max(0, Number.isFinite(+env.DMS_TELEMETRY_SLOW_MAX) && env.DMS_TELEMETRY_SLOW_MAX !== undefined && env.DMS_TELEMETRY_SLOW_MAX !== '' ? +env.DMS_TELEMETRY_SLOW_MAX : 100);
}
configure();

// ── fingerprints ──────────────────────────────────────────────────────────────────────────────────
const FP_MAX = 300;
const NORMALIZE_MAX = 8000;      // a statement longer than this is fingerprinted on its first 8,000 characters
const CACHE_MAX = 5000;
const cache = new Map();         // raw SQL text → { fp, op, skip }
let cacheHits = 0, cacheMisses = 0;

const WRITE_RE = /\b(INSERT|UPDATE|DELETE)\b/i;
function opOf(s) {
    const m = /^\s*\(?\s*([A-Za-z]+)/.exec(s);
    const w = m ? m[1].toUpperCase() : '';
    if (w === 'SELECT' || w === 'INSERT' || w === 'UPDATE' || w === 'DELETE') return w;
    if (w === 'WITH') { const k = WRITE_RE.exec(s); return k ? k[1].toUpperCase() : 'SELECT'; }   // a CTE that writes
    if (w === 'CREATE' || w === 'ALTER' || w === 'DROP' || w === 'TRUNCATE') return 'DDL';
    return 'OTHER';
}

/** The SQL with its literals stripped: one shape per query builder (PgHero / Datadog style). */
function normalize(sql) {
    let s = sql.length > NORMALIZE_MAX ? sql.slice(0, NORMALIZE_MAX) : sql;
    s = s.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
    s = s.replace(/'(?:[^']|'')*'/g, '?');                         // string literals
    s = s.replace(/\$\d+/g, '?');                                   // $N parameters
    s = s.replace(/\bdms_[a-z0-9_]+\./gi, 'dms_?.');                // per-app schemas (the app comes from the request)
    s = s.replace(/\bdata_items__[a-z0-9_]+/gi, 'data_items__?');   // split tables, one per dataset
    s = s.replace(/\bs\d+_v\d+\b/gi, 's?_v?');                       // DAMA view tables
    s = s.replace(/(?<![\w.])-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/gi, '?'); // numbers (not inside identifiers)
    s = s.replace(/\s+/g, ' ');
    s = s.replace(/\(\s*\?(?:\s*,\s*\?)+\s*\)/g, '(?)');            // IN (?, ?, …) and ( ?, ? ) tuples
    s = s.replace(/\[\s*\?(?:\s*,\s*\?)+\s*\]/g, '[?]');            // ARRAY[?, ?]
    s = s.replace(/\(\?\)(?:\s*,\s*\(\?\))+/g, '(?)');              // VALUES (?), (?), …
    return s.trim();
}

function fingerprint(sql) {
    let f = cache.get(sql);
    if (f) { cacheHits++; return f; }
    cacheMisses++;
    const n = normalize(sql);
    const fp = n.length > FP_MAX ? `${n.slice(0, FP_MAX - 12)} #${crypto.createHash('sha1').update(n).digest('hex').slice(0, 10)}` : n;
    f = { fp, op: opOf(n), skip: /\btelemetry[._]/i.test(n) };
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(sql, f);
    return f;
}

// ── recording ─────────────────────────────────────────────────────────────────────────────────────
const als = new AsyncLocalStorage();
/** Run `fn` with a fresh per-request context ({ queries, dbMs, req }). */
const context = (req, fn) => als.run({ queries: 0, dbMs: 0, req }, fn);
/** Run `fn` untimed: telemetry's own work (the writer's flush and table setup, the jobs), whose statements name
 *  telemetry tables only in parameters sometimes (information_schema lookups). */
const QUIET = Object.freeze({ quiet: true });
const quiet = (fn) => als.run(QUIET, fn);
const currentContext = () => als.getStore();
/** Run `fn` with its statements counted under `caller` (still adding to the enclosing request's query count). */
function withCaller(caller, fn) {
    const parent = als.getStore();
    if (parent === QUIET) return fn();
    return als.run({ root: (parent && (parent.root || parent)) || null, req: parent ? parent.req : null, caller: String(caller).slice(0, CALLER_MAX) }, fn);
}

const CALLER_MAX = 200;
let http = null;
function callerOf(ctx) {
    if (ctx && ctx.caller) return ctx.caller;
    if (ctx && ctx.req) {
        if (!http) http = require('./http');
        const { kind, route } = http.routeOf(ctx.req);
        if (kind === 'graph') return '/graph, outside a Falcor route';
        if (kind === 'unmatched') return '[before a route]';
        return String(route).slice(0, CALLER_MAX);
    }
    return `[background] ${backgroundFrame()}`;
}
// The first frame outside the database layer, telemetry and node_modules, as `dir/file.js:function`.
const SKIP_FRAME = /\/(telemetry|db\/adapters|node_modules)\/|\/db\/index\.js:|^node:|\(node:|internal\//;
function backgroundFrame() {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 12;
    const stack = new Error().stack || '';
    Error.stackTraceLimit = limit;
    for (const line of stack.split('\n').slice(1)) {
        if (SKIP_FRAME.test(line)) continue;
        const m = /^\s*at (?:async )?(?:(.*?) \()?(.*?):\d+:\d+\)?\s*$/.exec(line);
        if (!m) continue;
        const file = m[2].replace(/^file:\/\//, '').split(/[\\/]/).slice(-2).join('/');
        return `${file}:${String(m[1] || '?').replace(/^Object\./, '').replace(/^new /, '')}`.slice(0, CALLER_MAX - 13);
    }
    return 'unknown';
}

let slowMinute = 0, slowTaken = 0;

function record(dbName, sql, ms, rows, error) {
    try {
        const ctx = als.getStore();
        if (ctx === QUIET) return;
        const text = typeof sql === 'string' ? sql : (sql && sql.text) || '';
        const f = fingerprint(text);
        if (f.skip) return;
        const slow = ms >= slowMs;
        const key = { db: dbName, fingerprint: f.fp, op: f.op, caller: callerOf(ctx) };
        T.tally('db_metrics', key, { calls: 1, errors: error ? 1 : 0, rows: +rows || 0, total_ms: ms, slow: slow ? 1 : 0 }, { duration: ms });
        const counts = ctx && (ctx.root === undefined ? ctx : ctx.root);
        if (counts) { counts.queries++; counts.dbMs += ms; }
        if (slow) sample(key, ms, rows, ctx);
    } catch { /* telemetry never breaks a query */ }
}

function sample(key, ms, rows, ctx) {
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== slowMinute) { slowMinute = minute; slowTaken = 0; }
    if (slowTaken >= slowMax) return;
    slowTaken++;
    let app = null, kind = null, route = null;
    if (ctx && ctx.req) {
        if (!http) http = require('./http');
        ({ kind, route } = http.routeOf(ctx.req));
        app = http.appOf(ctx.req, Date.now()) || null;
    }
    T.append('slow_queries', { ...key, ms, rows: +rows || 0, app, kind, route });
}

const elapsed = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;
const rowsOf = (r) => (Array.isArray(r) ? r.length : r && typeof r.rowCount === 'number' ? r.rowCount : r && Array.isArray(r.rows) ? r.rows.length : 0);

function wrapAsync(obj, method, dbName) {
    const orig = obj[method];
    if (typeof orig !== 'function') return;
    obj[method] = function timedQuery(sql, values) {
        if (!enabled) return orig.call(this, sql, values);
        const t0 = process.hrtime.bigint();
        let p;
        try { p = orig.call(this, sql, values); } catch (e) { record(dbName, sql, elapsed(t0), 0, true); throw e; }
        if (!p || typeof p.then !== 'function') { record(dbName, sql, elapsed(t0), rowsOf(p), false); return p; }
        return p.then(
            (r) => { record(dbName, sql, elapsed(t0), rowsOf(r), false); return r; },
            (e) => { record(dbName, sql, elapsed(t0), 0, true); throw e; },
        );
    };
}

/** Time every statement of `adapter` under the config name `dbName`. Idempotent; returns the adapter. */
function instrument(adapter, dbName) {
    if (!adapter || adapter.__telemetryDb) return adapter;
    Object.defineProperty(adapter, '__telemetryDb', { value: true });
    if (adapter.type === 'sqlite' && typeof adapter._execute === 'function') {
        const exec = adapter._execute;
        adapter._execute = function timedExecute(sql, values) {
            if (!enabled) return exec.call(this, sql, values);
            const t0 = process.hrtime.bigint();
            let r;
            try { r = exec.call(this, sql, values); } catch (e) { record(dbName, sql, elapsed(t0), 0, true); throw e; }
            record(dbName, sql, elapsed(t0), rowsOf(r), false);
            return r;
        };
    } else if (adapter.type === 'postgres') {
        wrapAsync(adapter, 'query', dbName);
        wrapAsync(adapter, 'promise', dbName);
        const makeTx = adapter._makeTx;
        if (typeof makeTx === 'function') {
            adapter._makeTx = function timedMakeTx(...args) {
                const tx = makeTx.apply(this, args);
                wrapAsync(tx, 'query', dbName);
                return tx;
            };
        }
    }
    return adapter;
}

const cacheStats = () => ({ size: cache.size, hits: cacheHits, misses: cacheMisses });

// tests
function _reset({ env = null } = {}) {
    configure(env || process.env);
    cache.clear(); cacheHits = 0; cacheMisses = 0;
    slowMinute = 0; slowTaken = 0;
}

module.exports = { instrument, fingerprint, normalize, context, currentContext, withCaller, callerOf, quiet, configure, cacheStats, _reset };
