'use strict';
/**
 * Falcor route timing (planning/tasks/current/observability-e3-inefficiencies.md §4; documentation/telemetry.md).
 *
 * `wrapRoutes(definitions)` wraps each route definition's `get` / `set` / `call` once, before routes/index.js
 * builds the router class, so every route is timed with its PATTERN string as the key (never the values in it).
 * Per call: one hrtime read and, when the handler settles, one count + one observe. The handler's result and
 * errors pass through untouched; a throw or rejection counts an error and is rethrown.
 *
 *   paths   for a get, the paths the matched path set expands to (`byId[1,2,3]['data']` = 3); 1 for set / call
 *   returned  path values returned (an array's length; 1 for a single value or a jsonGraph envelope). Nothing is
 *           serialized to measure it: response bytes stay E2's `bytes_out` on `/graph`.
 *   app     the request's site (`this.requestApp`, from dms_app), '' when it names none.
 */

const T = require('./index');
const dbTelemetry = require('./db');

const TABLE = 'falcor_metrics';
T.defineTable(TABLE, {
    kind: 'aggregate',
    key: ['app', 'method', 'route'],
    measures: ['calls', 'errors', 'paths', 'returned'],   // not `values`: an SQL keyword
    histograms: ['duration'],
    retention: { raw: '30d', hourly: '1y' },
});

let enabled = true;
function configure(env = process.env) {
    const off = (v) => String(v ?? 'on').toLowerCase() === 'off';
    enabled = !off(env.DMS_TELEMETRY) && !off(env.DMS_TELEMETRY_FALCOR);
}
configure();

const MAX_PATHS = 1e9;
function pathCount(pathSet) {
    if (!Array.isArray(pathSet)) return 1;
    let n = 1;
    for (const k of pathSet) {
        if (Array.isArray(k)) {
            let m = 0;
            for (const x of k) m += (x && typeof x === 'object' && 'from' in x) ? rangeSize(x) : 1;
            n *= Math.max(m, 1);
        } else if (k && typeof k === 'object' && ('from' in k || 'to' in k || 'length' in k)) {
            n *= rangeSize(k);
        }
        if (n > MAX_PATHS) return MAX_PATHS;
    }
    return n;
}
const rangeSize = (r) => {
    const from = +r.from || 0;
    const to = r.to !== undefined ? +r.to : from + (+r.length || 1) - 1;
    return Number.isFinite(to - from) ? Math.max(0, to - from + 1) : 1;
};
const valueCount = (r) => (Array.isArray(r) ? r.length : r === undefined || r === null ? 0 : 1);

function recordCall(app, method, route, t0, paths, result, error) {
    try {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        const key = { app: app || '', method, route };
        T.tally(TABLE, key, { calls: 1, errors: error ? 1 : 0, paths, returned: error ? 0 : valueCount(result) }, { duration: ms });
        if (error) require('./errors').record(error, { source: 'falcor', kind: method, app: key.app, route });   // E4
    } catch { /* telemetry never breaks a route */ }
}

function wrapHandler(fn, method, route) {
    const caller = `falcor ${method} ${route}`;
    return function timedRoute(...args) {
        // the route's statements are counted under it in db_metrics (E3's caller), whatever falcor_metrics' switch
        const run = () => dbTelemetry.withCaller(caller, () => fn.apply(this, args));
        if (!enabled) return run();
        const t0 = process.hrtime.bigint();
        const paths = method === 'get' ? pathCount(args[0]) : 1;
        const app = this && typeof this.requestApp === 'string' ? this.requestApp : '';
        let r;
        try { r = run(); } catch (e) { recordCall(app, method, route, t0, paths, null, e || new Error(String(e))); throw e; }
        if (r && typeof r.then === 'function') {
            return r.then(
                (v) => { recordCall(app, method, route, t0, paths, v, false); return v; },
                (e) => { recordCall(app, method, route, t0, paths, null, e || new Error(String(e))); throw e; },
            );
        }
        recordCall(app, method, route, t0, paths, r, false);
        return r;
    };
}

/** Wrap every definition's handlers in place of the originals; returns new definition objects. */
function wrapRoutes(definitions) {
    return definitions.map((def) => {
        if (!def || typeof def.route !== 'string') return def;
        const out = { ...def };
        for (const method of ['get', 'set', 'call']) {
            if (typeof def[method] === 'function') out[method] = wrapHandler(def[method], method, def.route);
        }
        return out;
    });
}

module.exports = { wrapRoutes, pathCount, configure, TABLE };
