'use strict';
/**
 * GET|HEAD /_dms/health: for an external uptime monitor (plat_observability E7;
 * planning/tasks/current/observability-e7-health-endpoint.md).
 *
 * 200 {"status":"ok"} when every database it checks answers `SELECT 1` within the timeout, else 503
 * {"status":"unavailable"}. No sign-in, and nothing else in the answer: no version, host, database name or error.
 * Which database failed is logged once per change of state. The result is cached for `cacheMs` and concurrent
 * requests share one check, so any polling rate costs at most one round of checks per `cacheMs`.
 */

const PATH = '/_dms/health';

/**
 * @param {Object} opts
 * @param {() => Array<[string, {query: Function}]>} opts.databases  [name, adapter] pairs, read at check time
 * @param {number} [opts.timeoutMs=2000]
 * @param {number} [opts.cacheMs=5000]
 * @param {() => number} [opts.now]
 * @param {(msg: string) => void} [opts.log]
 */
function createHealthRoute({ databases, timeoutMs = 2000, cacheMs = 5000, now = Date.now, log = (m) => console.warn(m) }) {
    let last = null;        // { ok, at }
    let inFlight = null;
    let failing = new Set();

    async function checkOne([name, db]) {
        let timer;
        try {
            await Promise.race([
                Promise.resolve().then(() => db.query('SELECT 1')),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs); }),
            ]);
            return [name, null];
        } catch (e) {
            return [name, e && e.message ? e.message : String(e)];
        } finally { clearTimeout(timer); }
    }

    async function check() {
        let list;
        try { list = databases() || []; } catch (e) { list = [['databases', { query: () => { throw e; } }]]; }
        const results = await Promise.all(list.map(checkOne));
        const nowFailing = new Set(results.filter(([, err]) => err).map(([name]) => name));
        for (const [name, err] of results) {
            if (err && !failing.has(name)) log(`[health] ${name} failing: ${err}`);
            if (!err && failing.has(name)) log(`[health] ${name} answering again`);
        }
        failing = nowFailing;
        return { ok: nowFailing.size === 0, at: now() };
    }

    function current() {
        if (last && now() - last.at < cacheMs) return Promise.resolve(last);
        if (!inFlight) {
            inFlight = check().then((r) => { last = r; return r; }).finally(() => { inFlight = null; });
        }
        return inFlight;
    }

    function handler(req, res) {
        current().then((r) => {
            res.set('Cache-Control', 'no-store');
            res.status(r.ok ? 200 : 503).json({ status: r.ok ? 'ok' : 'unavailable' });
        }, () => {
            res.set('Cache-Control', 'no-store');
            res.status(503).json({ status: 'unavailable' });
        });
    }

    return { handler, check: current, _reset: () => { last = null; inFlight = null; failing = new Set(); } };
}

/** Mount on an Express app: GET (HEAD follows GET in Express). */
function mountHealth(app, opts) {
    const route = createHealthRoute(opts);
    app.get(PATH, route.handler);
    return route;
}

module.exports = { createHealthRoute, mountHealth, PATH };
