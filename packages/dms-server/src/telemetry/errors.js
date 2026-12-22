'use strict';
/**
 * Error tracking (planning/tasks/current/observability-e4-errors.md; documentation/telemetry.md).
 *
 * Every error is grouped by a FINGERPRINT: its type, its message with the values taken out, and its top three
 * in-app frames as `file:function` (no line numbers: they move with every edit; node_modules, Node internals and
 * telemetry's own wrappers skipped). Two tables, through the E1 writer:
 *
 *   error_metrics   (aggregate)  app, source, kind, fingerprint, release → count
 *   error_samples   (append)     one per fingerprint per minute per process: type, message and stack (scrubbed,
 *                                capped), route, user_id (blanked by DMS_TELEMETRY_USER_IDS=off)
 *
 * Sources: `server` (uncaught exception / unhandled rejection, from utils/process-safety.js), `falcor` (a route that
 * threw, from telemetry/falcor.js; a `$error` value a route returns on purpose is not an exception), `express` (an
 * error passed to next(), SSR's included: `middleware()`, mounted last; not one with a 4xx status, the client's), and
 * `client` (a browser's, sent by the tracker with its pageviews: routes/analytics; `recordClient`), and `graph` (a
 * /graph request answered with a 5xx, from telemetry/http.js: its sample also keeps the caller's IP, user agent and
 * referring page, and the method and paths it asked for, which is how a 500 from a script or a stale tab is traced). `record(err, opts)`
 * is the server's entry point, `recordClient(e, opts)` the browser's; neither throws. Recording is O(1) on a fingerprint cache hit; an error loop costs one hash per distinct
 * stack and one count per throw.
 */

const crypto = require('crypto');
const T = require('./index');

const METRICS = 'error_metrics';
const SAMPLES = 'error_samples';
T.defineTable(METRICS, {
    kind: 'aggregate',
    key: ['app', 'source', 'kind', 'fingerprint', 'release'],
    measures: ['count'],
    retention: { raw: '90d', hourly: '1y' },
});
T.defineTable(SAMPLES, {
    kind: 'append',
    columns: ['app', 'source', 'kind', 'fingerprint', 'release', 'type', 'message', 'stack', 'route',
        { name: 'user_id', type: 'int' }, 'browser',
        // a /graph 5xx response's (source `graph`): who sent it and what it asked for
        'client_ip', 'user_agent', 'referer', 'request'],
    retention: { raw: '90d' },
});

const MESSAGE_MAX = 500, REQUEST_MAX = 2000, STACK_MAX = 4096, STACK_FRAMES = 30, FP_FRAMES = 3;
const CACHE_MAX = 1000;

let enabled = true;
let release = '';
function configure(env = process.env) {
    const off = (v) => String(v ?? 'on').toLowerCase() === 'off';
    enabled = !off(env.DMS_TELEMETRY) && !off(env.DMS_TELEMETRY_ERRORS);
    release = env.DMS_RELEASE || defaultRelease();
}
// The server's version, plus its commit when the checkout has one (read once, at start).
function defaultRelease() {
    let version = '';
    try { version = require('../../package.json').version || ''; } catch { /* no package.json */ }
    let commit = '';
    try {
        commit = require('child_process').execFileSync('git', ['rev-parse', '--short', 'HEAD'],
            { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).toString().trim();
    } catch { /* not a git checkout (an npm install, a container) */ }
    return [version, commit].filter(Boolean).join('+');
}
configure();

// ── fingerprint ───────────────────────────────────────────────────────────────────────────────────
/** A message with its values taken out, for grouping (never stored as such: the sample is scrubbed instead). */
function normalizeMessage(m) {
    return String(m)
        .slice(0, 2000)
        .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '?')                              // emails
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '?')                          // URLs
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '?')
        .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '?')  // quoted values
        .replace(/\b0x[0-9a-f]+\b|\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi, '?')        // hex ids (8+ chars with a digit)
        .replace(/(^|[^\w])-?\d+(\.\d+)?/g, '$1?')                               // numbers not inside identifiers
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 300);
}

// "    at fn (file:line:col)" | "    at file:line:col" | "    at async fn (file:line:col)"
const FRAME_RE = /^\s*at (?:(.*?) \()?(.*?):\d+:\d+\)?\s*$/;
function frames(stack) {
    const out = [];
    for (const line of String(stack || '').split('\n')) {
        const m = FRAME_RE.exec(line);
        if (!m) continue;
        const file = m[2];
        if (!file || file.startsWith('node:') || file.startsWith('internal/') || file.includes('/node_modules/')) continue;
        if (/\/telemetry\/[^/]+\.js$/.test(file) || file.includes('/utils/falcor-router/')) continue;
        // the last two path segments: the same on every host, whatever the checkout's location
        const short = file.replace(/^file:\/\//, '').split(/[\\/]/).slice(-2).join('/');
        const fn = String(m[1] || '?').replace(/^async /, '').replace(/^new /, '').replace(/^Object\./, '') || '?';
        out.push(`${short}:${fn}`);
        if (out.length >= FP_FRAMES) break;
    }
    return out;
}

// A browser stack's frames. Chrome: "    at fn (https://host/assets/index-3f9aB2cd.js:1:48213)"; Firefox and Safari:
// "fn@https://host/assets/index-3f9aB2cd.js:1:48213". Builds are minified and carry no source maps (D-E4-4), so a
// frame is the file's name without its content hash, and the function's name when the bundle kept one: errors group
// within a build and mostly across builds. Frames from extensions and from the tracker itself are skipped.
const CLIENT_FRAME_RE = /^\s*(?:at (?:(.*?) \()?|(.*?)@)?(\S+?):\d+(?::\d+)?\)?\s*$/;
function clientFrames(stack) {
    const out = [];
    for (const line of String(stack || '').split('\n')) {
        const m = CLIENT_FRAME_RE.exec(line);
        if (!m || !/[/.]/.test(m[3])) continue;
        const url = m[3];
        if (/-extension:\/\/|^extensions::/.test(url) || /\/analytics\.js(\?|$)/.test(url)) continue;
        const file = url.split(/[?#]/)[0].split('/').pop().replace(/-[\w-]{8}(?=\.m?js$)/, '');
        const fn = String(m[1] || m[2] || '?').replace(/^async /, '').replace(/^new /, '') || '?';
        out.push(`${file}:${fn}`);
        if (out.length >= FP_FRAMES) break;
    }
    return out;
}

const typeOf = (err) => (err instanceof Error ? (err.name || err.constructor?.name || 'Error')
    : err === null ? 'null' : typeof err);
const messageOf = (err) => {
    if (err instanceof Error) return String(err.message ?? '');
    if (typeof err === 'string') return err;
    if (err && typeof err.message === 'string') return err.message;
    try { return JSON.stringify(err)?.slice(0, 200) ?? String(err); } catch { return String(err); }
};

// Two caches, both capped: the frames part of a stack (everything from its first "    at ") → its in-app frames,
// and type + normalized message + frames → fingerprint. A stack's first line repeats the message, which usually
// carries a value (an id), so keying on the whole stack would miss on every occurrence of an error loop.
const frameCache = new Map(), fpCache = new Map();
const remember = (m, k, v) => { if (m.size >= CACHE_MAX) m.delete(m.keys().next().value); m.set(k, v); return v; };
function fingerprint(err) {
    const type = typeOf(err);
    const message = messageOf(err);
    const stack = err && typeof err.stack === 'string' ? err.stack : '';
    const at = stack.indexOf('\n    at ');
    const framesText = at >= 0 ? stack.slice(at) : '';
    const fr = frameCache.get(framesText) ?? remember(frameCache, framesText, frames(framesText).join('\n'));
    return hashOf(`${type}\n${normalizeMessage(message)}\n${fr}`);
}
const hashOf = (key) => fpCache.get(key) ?? remember(fpCache, key, crypto.createHash('sha1').update(key).digest('hex').slice(0, 16));
/** A browser error's fingerprint: the same rule, with the browser's frames (and `client` in it, apart from the server's). */
function clientFingerprint(type, message, stack) {
    const framesText = String(stack || '');
    const fr = frameCache.get(`c\n${framesText}`) ?? remember(frameCache, `c\n${framesText}`, clientFrames(framesText).join('\n'));
    return hashOf(`client\n${type}\n${normalizeMessage(message)}\n${fr}`);
}

// ── scrubbing (D-E4-2) ────────────────────────────────────────────────────────────────────────────
function scrub(s) {
    return String(s)
        .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
        .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')                            // JWTs
        .replace(/\b(Bearer|Basic|token)\s+[\w.~+/-]+=*/gi, '$1 [token]')
        .replace(/([?&][^=\s&#]+=)[^\s&#)'"]*/g, '$1[value]')                          // query string values
        .replace(/\d{6,}/g, '[n]');                                                     // long digit runs
}
const cap = (v, max) => (v === null || v === undefined || v === '' ? null : String(v).slice(0, max));
// A request's method and paths: emails and tokens out, but ids kept (they say which rows the caller wanted).
const scrubRequest = (s) => String(s)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]');
function sampleStack(stack) {
    if (!stack) return null;
    const lines = String(stack).split('\n');
    return scrub(lines.slice(0, STACK_FRAMES + 1).join('\n')).slice(0, STACK_MAX);
}

// ── recording ─────────────────────────────────────────────────────────────────────────────────────
let dbCtx = null, http = null;
let sampledMinute = 0;
const sampledThisMinute = new Set();

/**
 * Record one error. `opts`: source ('server' | 'falcor' | 'express' | 'graph' | ...), kind, and optionally app, route,
 * req, user_id, and for a sample only client_ip, user_agent, referer, request (each capped; never read off `req` here,
 * so only the callers that mean to keep them do); whatever is missing comes from the current request (E3's request context) when there is one.
 */
function record(err, opts = {}) {
    if (!enabled) return null;
    try {
        if (!dbCtx) { dbCtx = require('./db'); http = require('./http'); }   // lazily: both require this module's peers
        const ctx = dbCtx.currentContext();
        const req = opts.req || (ctx && ctx.req) || null;
        const app = opts.app ?? (req ? http.appOf(req) : '') ?? '';
        const route = opts.route ?? (req ? http.routeOf(req).route : null);
        const source = opts.source || 'server';
        const kind = opts.kind || 'error';
        const fp = fingerprint(err);
        T.count(METRICS, { app: app || '', source, kind, fingerprint: fp, release }, { count: 1 });

        const minute = Math.floor(Date.now() / 60000);
        if (minute !== sampledMinute) { sampledMinute = minute; sampledThisMinute.clear(); }
        if (!sampledThisMinute.has(fp)) {
            sampledThisMinute.add(fp);
            const user = req && req.availAuthContext && req.availAuthContext.user;
            T.append(SAMPLES, {
                app: app || '', source, kind, fingerprint: fp, release,
                type: typeOf(err),
                message: scrub(messageOf(err)).slice(0, MESSAGE_MAX),
                stack: sampleStack(err && err.stack),
                route: route ? String(route).split('?')[0] : null,
                user_id: opts.user_id ?? (user ? (user.id ?? null) : null),
                client_ip: cap(opts.client_ip, 64),
                user_agent: cap(opts.user_agent, 300),
                referer: opts.referer ? cap(scrub(String(opts.referer).split(/[?#]/)[0]), 300) : null,
                request: opts.request ? cap(scrubRequest(opts.request), REQUEST_MAX) : null,
            });
        }
        return fp;
    } catch { return null; }   // telemetry never breaks error handling
}

const CLIENT_KINDS = new Set(['onerror', 'rejection', 'render', 'route']);
/**
 * One browser error, as the analytics collector received it: `e` = { kind, type, message, stack, route } from the
 * tracker (untrusted: every field is cut to size and scrubbed like a server sample); `opts` = { app, release,
 * browser } from the collector. No user: the collector doesn't know who is signed in.
 */
function recordClient(e, { app = '', release: rel = '', browser = null } = {}) {
    if (!enabled || !e || typeof e !== 'object') return null;
    try {
        const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
        const kind = CLIENT_KINDS.has(e.kind) ? e.kind : 'onerror';
        const type = str(e.type, 100) || 'Error';
        const message = str(e.message, 2000);
        const stack = str(e.stack, 8000);
        const releaseOf = str(rel, 100);
        const fp = clientFingerprint(type, message, stack);
        T.count(METRICS, { app, source: 'client', kind, fingerprint: fp, release: releaseOf }, { count: 1 });
        const minute = Math.floor(Date.now() / 60000);
        if (minute !== sampledMinute) { sampledMinute = minute; sampledThisMinute.clear(); }
        if (!sampledThisMinute.has(fp)) {
            sampledThisMinute.add(fp);
            T.append(SAMPLES, {
                app, source: 'client', kind, fingerprint: fp, release: releaseOf, type,
                message: scrub(message).slice(0, MESSAGE_MAX),
                stack: stack ? sampleStack(stack) : null,
                route: str(e.route, 500).split(/[?#]/)[0] || null,
                user_id: null,
                browser: browser ? String(browser).slice(0, 40) : null,
            });
        }
        return fp;
    } catch { return null; }
}

/** Express error middleware, mounted last: records `next(err)` and passes it on unchanged. */
function middleware() {
    return function telemetryErrors(err, req, res, next) {
        // An error carrying a 4xx status is the client's (a malformed body, a refused call): E2 counts the response,
        // and it isn't a fault to fix here.
        const status = err && (err.status || err.statusCode);
        if (Number.isInteger(status) && status >= 400 && status < 500) return next(err);
        record(err, { source: 'express', kind: req.telemetryRoute && req.telemetryRoute.kind === 'ssr' && !req.route ? 'ssr' : 'route', req });
        next(err);
    };
}

// tests
function _reset({ env = null } = {}) {
    configure(env || process.env);
    frameCache.clear(); fpCache.clear();
    sampledMinute = 0; sampledThisMinute.clear();
}

module.exports = { record, recordClient, middleware, fingerprint, clientFingerprint, normalizeMessage, frames, clientFrames, scrub, configure, release: () => release,
    METRICS, SAMPLES, _reset };
