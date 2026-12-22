'use strict';
/**
 * RED per route: every HTTP request counted per minute through the telemetry writer
 * (planning/tasks/current/observability-e2-server-health.md §1–2; documentation/telemetry.md).
 *
 * Mounted first in src/index.js, so static files, the analytics collector, SSR and the 404 are timed too. Per
 * request: one hrtime read, a `finish` and a `close` listener; on the first of the two, a key and one count + one
 * observe. Nothing awaits, nothing throws.
 *
 * Keys are never raw URLs:
 *  - a matched Express route: its template, `(req.baseUrl) + req.route.path` (kind `api`, or `sync` for /sync/…);
 *  - `/graph`: `/graph:<falcor method>` (the paths inside are E3's); a /graph 5xx is also an error sample, with the
 *    caller's IP, user agent, referring page and the paths it asked for (`graphFault`, below);
 *  - a middleware that serves without a route marks the request: `req.telemetryRoute = { kind, route }`
 *    (documentation/extension-points.md). `static` / `site` / `ssr` paths with a file extension are keyed by the
 *    extension's class (`[static js]`), never the file;
 *  - anything else: `[unmatched]`.
 *
 * Database work (E3): each request runs in telemetry/db.js `context()`, so the statements it causes add to its
 * `db_queries` / `db_ms` (and the `db_queries` histogram, for "p95 queries per request").
 *
 * App: `requestApp(req)` (dms_app / X-DMS-App), a matched route's `:app` parameter, else the Host's app from a
 * cache filled off the request path (appSettings/store.js appForHost). A miss records '' and starts the lookup,
 * so the host's later requests are attributed.
 */

const T = require('./index');
const dbTelemetry = require('./db');

const TABLE = 'http_metrics';
T.defineTable(TABLE, {
    kind: 'aggregate',
    key: ['app', 'kind', 'method', 'route', 'status_class'],
    measures: ['requests', 'errors', 'refused', 'timeouts', 'aborted', 'bytes_out',
        'db_queries', { name: 'db_ms', type: 'real' }],   // the most in one request: the db_queries histogram's max
    histograms: ['duration', 'db_queries'],
    retention: { raw: '30d', hourly: '1y' },
});

const APP_RE = /^[A-Za-z0-9_.-]{1,200}$/;
const HOST_TTL_MS = 10 * 60 * 1000;
const HOST_MAX = 1000;

let enabled = true;
function configure(env = process.env) { enabled = String(env.DMS_TELEMETRY_HTTP ?? 'on').toLowerCase() !== 'off'; }
configure();

// ── host → app ────────────────────────────────────────────────────────────────────────────────────
const hosts = new Map();         // host → { app, at }
const pending = new Set();
let resolveHost = (host) => require('../routes/appSettings/store').appForHost(host);

function appOfHost(host, now) {
    if (!host) return '';
    const hit = hosts.get(host);
    if (hit && now - hit.at < HOST_TTL_MS) return hit.app;
    if (!pending.has(host) && pending.size < 100) {
        pending.add(host);
        Promise.resolve().then(() => resolveHost(host))
            .then(app => {
                if (hosts.size >= HOST_MAX && !hosts.has(host)) hosts.delete(hosts.keys().next().value);
                hosts.set(host, { app: typeof app === 'string' && APP_RE.test(app) ? app : '', at: Date.now() });
            })
            .catch(() => hosts.set(host, { app: '', at: Date.now() }))
            .finally(() => pending.delete(host));
    }
    return hit ? hit.app : '';
}

// After a route passes an error to next(), Express puts req.params back to the parent's ({}), but req.route stays:
// read `:app` from the path against the matched template, so a 500 keeps its app. Only for templates naming :app.
function appFromTemplate(req) {
    const tpl = req.route && typeof req.route.path === 'string' ? (req.baseUrl || '') + req.route.path : '';
    if (!tpl.includes(':app')) return null;
    const segs = tpl.split('/'), parts = String(req.originalUrl || req.url || '').split('?')[0].split('/');
    const i = segs.findIndex(s => s === ':app' || s === ':app?');
    const v = i >= 0 && parts.length === segs.length ? decodeURIComponent(parts[i] || '') : null;
    return v && APP_RE.test(v) ? v : null;
}

function appOf(req, now) {
    if (typeof req.telemetryApp === 'string' && APP_RE.test(req.telemetryApp)) return req.telemetryApp;   // a handler that knows it
    const named = (req.query && req.query.dms_app) || req.headers['x-dms-app'];
    if (typeof named === 'string' && APP_RE.test(named)) return named;
    const p = req.route && req.params && req.params.app;
    if (typeof p === 'string' && APP_RE.test(p)) return p;
    const fromPath = appFromTemplate(req);
    if (fromPath) return fromPath;
    return appOfHost(String(req.headers.host || '').toLowerCase().replace(/:\d+$/, ''), now);
}

// ── route template ────────────────────────────────────────────────────────────────────────────────
const EXT_CLASS = {
    js: 'js', mjs: 'js', css: 'css', map: 'map', html: 'html', json: 'json', wasm: 'wasm',
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', svg: 'image', webp: 'image', avif: 'image', ico: 'image',
    woff: 'font', woff2: 'font', ttf: 'font', otf: 'font', eot: 'font',
    pbf: 'tile', mvt: 'tile', pmtiles: 'tile',
};
function extClass(path) {
    const m = /\.([A-Za-z0-9]{1,8})$/.exec(path);
    return m ? (EXT_CLASS[m[1].toLowerCase()] || 'other') : null;
}

function routeOf(req) {
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    if (path === '/graph' || path.startsWith('/graph/')) {
        const m = req._falcorContext && req._falcorContext.method;
        return { kind: 'graph', route: `/graph:${typeof m === 'string' && /^(get|set|call)$/i.test(m) ? m.toLowerCase() : 'unknown'}` };
    }
    if (req.route && req.route.path !== undefined && req.route.path !== '*' && req.route.path !== '/*') {
        const route = (req.baseUrl || '') + String(req.route.path);
        return { kind: route.startsWith('/sync/') ? 'sync' : 'api', route };
    }
    const mark = req.telemetryRoute;
    if (mark && typeof mark.kind === 'string') {
        if (mark.route) return { kind: mark.kind, route: String(mark.route) };
        const ext = extClass(path);
        if (ext) return { kind: mark.kind === 'ssr' ? 'static' : mark.kind, route: `[static ${ext}]` };
        if (mark.kind === 'site') return { kind: 'site', route: '[site page]' };
        return { kind: mark.kind, route: `[${mark.kind}]` };
    }
    return { kind: 'unmatched', route: '[unmatched]' };
}

const statusClass = (s) => (s >= 500 ? '5xx' : s >= 400 ? '4xx' : s >= 300 ? '3xx' : s >= 200 ? '2xx' : '1xx');

// ── the middleware ────────────────────────────────────────────────────────────────────────────────
function record(req, res, t0, aborted, ctx) {
    try {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        const { kind, route } = routeOf(req);
        const status = aborted && !res.headersSent ? 499 : res.statusCode;
        const key = { app: appOf(req, Date.now()), kind, method: req.method, route, status_class: aborted ? 'aborted' : statusClass(status) };
        const len = +res.getHeader('content-length') || 0;
        T.count(TABLE, key, {
            requests: 1,
            errors: status >= 500 ? 1 : 0,
            refused: status === 401 || status === 403 ? 1 : 0,
            timeouts: status === 408 ? 1 : 0,
            aborted: aborted ? 1 : 0,
            bytes_out: len,
            db_queries: ctx.queries,
            db_ms: ctx.dbMs,
        });
        T.observe(TABLE, key, 'duration', ms);
        T.observe(TABLE, key, 'db_queries', ctx.queries);
        if (kind === 'graph' && !aborted && status >= 500) graphFault(req, status, key);
    } catch { /* telemetry never breaks a request */ }
}

// A /graph answered with a 5xx: one error group per reason (source `graph`, kind the Falcor method), and a sample
// a minute per group with who sent it and what it asked for. The reason is what utils/falcor-express put on the
// request; a route's own throw is also its `falcor` group, with the stack.
const REQUEST_SHOWN = 2000;
function graphRequest(req) {
    const c = req._falcorContext;
    if (c && c.method) {
        const what = c.method === 'call' ? { callPath: c.callPath }
            : c.method === 'set' ? { paths: c.jsonGraph && c.jsonGraph.paths }
            : { paths: c.paths };
        let text;
        try { text = JSON.stringify(what); } catch { text = '(unreadable paths)'; }
        return `${c.method} ${String(text).slice(0, REQUEST_SHOWN)}`;
    }
    // unparsed (the paths weren't JSON, or no method): the request as sent
    const body = req.method === 'POST' && req.body && typeof req.body === 'object' ? ` ${JSON.stringify(req.body).slice(0, REQUEST_SHOWN)}` : '';
    return `${req.method} ${String(req.originalUrl || req.url || '').slice(0, REQUEST_SHOWN)}${body}`;
}
function graphFault(req, status, key) {
    const err = new Error(typeof req.telemetryGraphError === 'string' && req.telemetryGraphError ? req.telemetryGraphError : `HTTP ${status}`);
    err.name = `HTTP ${status}`;
    err.stack = '';   // the fingerprint is the status and the reason; the stack here is only telemetry's own
    require('./errors').record(err, {
        source: 'graph', kind: key.route.replace(/^\/graph:/, ''), app: key.app, route: '/graph', req,
        client_ip: String(req.clientIp || req.ip || (req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '') || null,
        user_agent: req.headers['user-agent'] || null,
        referer: req.headers.referer || req.headers.origin || null,
        request: graphRequest(req),
    });
}

function middleware() {
    return function telemetryHttp(req, res, next) {
        if (!enabled) return next();
        const t0 = process.hrtime.bigint();
        let done = false;
        dbTelemetry.context(req, () => {
            const ctx = dbTelemetry.currentContext();
            res.once('finish', () => { if (!done) { done = true; record(req, res, t0, false, ctx); } });
            res.once('close', () => { if (!done) { done = true; record(req, res, t0, !res.writableFinished, ctx); } });
            next();
        });
    };
}

/** For a middleware that serves without an Express route (SSR, mounted where every request still unanswered is
 *  its own): `mark(kind)` sets the request's telemetry kind; a file extension in the path is then keyed by its
 *  class. A middleware that serves only some requests sets `req.telemetryRoute` itself, when it does. */
const mark = (kind, route = null) => (req, res, next) => { req.telemetryRoute = { kind, route }; next(); };

// tests
function _reset({ env = null, resolve = null } = {}) {
    configure(env || process.env);
    hosts.clear(); pending.clear();
    if (resolve) resolveHost = resolve;
}

module.exports = { middleware, mark, routeOf, appOf, configure, TABLE, _reset, _hosts: hosts };
