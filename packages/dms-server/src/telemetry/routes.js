'use strict';
/**
 * GET /dms-admin/_telemetry/status — the telemetry writer's own state, for holders of `all-sites` only
 * (planning/tasks/current/observability-e1-telemetry-foundation.md §5). The first thing the Ops page (E6) shows,
 * and how the D4 budget is checked on a live server: this process's settings and current minute, the last flush,
 * the last 60 writer_stats rows of this process and the job runner's state; with ?rows=1 also the row count of every
 * table (opt-in since 2026-12-19: a count(*) reads a whole Postgres table, and the Ops page doesn't show them).
 */

const T = require('./index');
const jobs = require('./jobs');

async function readStatus(db, { counts = false } = {}) {
    const out = { ...T.status(), lastJobs: jobs.lastRun(), writerStats: [], jobState: [] };
    if (counts) out.rows = {};
    try {
        await T.ensureTables(db);
        const ws = T.tableOf(db, 'writer_stats');
        out.writerStats = (await db.query(
            `SELECT * FROM ${ws} WHERE host = $1 AND pid = $2 ORDER BY minute DESC LIMIT 60`, [T.HOST, T.PID])).rows;
        out.jobState = await jobs.jobState(db);
        if (counts) for (const def of T.tables.values()) {
            for (const p of T.physicalTables(db, def)) {
                const { rows } = await db.query(`SELECT count(1) AS n FROM ${p.table}`);
                out.rows[p.name] = +rows[0].n;
            }
        }
    } catch (e) {
        out.readError = e.message;
    }
    return out;
}

const MINUTE_MS = 60 * 1000;
const YEAR_MS = 525600 * MINUTE_MS;
/**
 * The window a read covers: `from` and `to` (ms or ISO, both or neither; the Ops page's narrowed window and its
 * previous-period read), else the last `minutes` (or `days`) to now. Capped at a year, `to` at most a minute ahead.
 */
function windowOf(q, { defaultMinutes = 60, unitMinutes = 1 } = {}) {
    const now = Date.now();
    const at = (v) => (typeof v !== 'string' || !v || v.length > 40 ? NaN : /^\d+$/.test(v) ? +v : Date.parse(v));
    if (q.from !== undefined || q.to !== undefined) {
        const from = at(q.from), to = Math.min(at(q.to), now + MINUTE_MS);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) return { error: 'from and to must both be times, from before to' };
        return { from: Math.max(from, to - YEAR_MS), to };
    }
    const span = Math.min(YEAR_MS, Math.max(MINUTE_MS, Math.floor(+(q.minutes ?? q.days) || defaultMinutes / unitMinutes) * unitMinutes * MINUTE_MS));
    return { from: now - span, to: now };
}

// Platform-wide data, so a holder of `all-sites` on the site the request names (`dms_app` / X-DMS-App), as the
// access log's no-app view; until 2026-12-11 this was membership of a group named AVAIL (permissions.js
// allSitesAuthority). `holdsAllSites(site, user)` / `db`: tests; otherwise the site row of the request's app and the
// DMS db. `authDbEnv` is no longer read; the option is accepted so older callers keep working.
function registerTelemetryRoutes(app, { holdsAllSites = null, db = null, emailOf = null } = {}) {
    const { ALL_SITES } = require('../routes/auth/grants');
    const platformOnly = (handler) => async (req, res) => {
        try {
            const user = req.availAuthContext && req.availAuthContext.user;
            if (!user) return res.status(401).json({ error: 'authentication required' });
            const site = require('../routes/auth/requestUser').requestApp(req);
            const all = holdsAllSites ? await holdsAllSites(site, user) : await require('../routes/auth').siteHoldsNamed(site, user, ALL_SITES);
            if (!all) return res.status(403).json({ error: 'requires all-sites' });
            res.json(await handler(req, db || T.getDmsDb()));
        } catch (e) {
            console.error('[telemetry]', e.message);
            res.status(500).json({ error: e.message });
        }
    };
    app.get('/dms-admin/_telemetry/status', platformOnly((req, d) => readStatus(d, { counts: (req.query || {}).rows === '1' })));
    // The golden signals (E2 §4): ?minutes=60 (≤ 1 year) or &from= &to= (windowOf) &app= &kind= &route=
    //   &by=route|app|kind|status|all|minute|hour (a series also answers step_ms)
    //   (&saturation=0 leaves out the process and pool stats, for a caller that reads them from another request)
    //   or one E3 / E4 section: &section=queries|callers|falcor|load|sync|slow|pg|errors|samples (errors: &detail=1 adds seen_before, trend)
    app.get('/dms-admin/_telemetry/health', platformOnly(async (req, d) => {
        const read = require('./read');
        const q = req.query || {};
        const win = windowOf({ from: q.from, to: q.to, minutes: q.minutes });
        if (win.error) return { error: win.error };
        const { from, to } = win;
        const str = (v) => (typeof v === 'string' && v.length <= 300 ? v : null);
        const range = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
        // E3: one inefficiency section instead of the golden signals (&by= sorts queries / falcor / pg; &db= &limit=)
        const SECTIONS = {
            queries: () => read.topQueries(d, { from, to, by: str(q.by) || 'total', dbName: str(q.db), limit: q.limit }),
            falcor: () => read.topFalcor(d, { from, to, app: str(q.app), by: str(q.by) || 'total', limit: q.limit }),
            load: () => read.requestLoad(d, { from, to, app: str(q.app), limit: q.limit }),
            sync: () => read.syncLoad(d, { from, to, app: str(q.app) }),
            slow: () => read.slowSamples(d, { from, to, app: str(q.app), fingerprint: str(q.fingerprint), limit: q.limit }),
            // one query shape's callers: &fingerprint= (required) &db=
            callers: () => read.queryCallers(d, { from, to, fingerprint: str(q.fingerprint), dbName: str(q.db), by: str(q.by) || 'total', limit: q.limit }),
            pg: () => read.pgStatements(d, { from, to, dbName: str(q.db), by: str(q.by) || 'total', limit: q.limit }),
            // E4: error groups (&app= &source= &release=), or one group's samples with &fingerprint=
            // E9: every error sample in the window, newest first (&app=), for the narrowed window's evidence
            samples: () => read.recentErrorSamples(d, { from, to, app: str(q.app), limit: q.limit }),
            errors: () => (str(q.fingerprint)
                ? read.errorSamples(d, { from, to, fingerprint: str(q.fingerprint), limit: q.limit })
                : read.topErrors(d, { from, to, app: str(q.app), source: str(q.source), release: str(q.release), limit: q.limit, detail: q.detail === '1' })),
        };
        if (q.section !== undefined) {
            if (!SECTIONS[q.section]) return { ...range, error: `section must be one of ${Object.keys(SECTIONS).join(', ')}` };
            if (q.section === 'callers' && !str(q.fingerprint)) return { ...range, error: 'section=callers needs a fingerprint' };
            return { ...range, section: q.section, rows: await SECTIONS[q.section]() };
        }
        const by = ['route', 'app', 'kind', 'status', 'all', 'minute', 'hour'].includes(q.by) ? q.by : 'route';
        const golden = await read.golden(d, { from, to, app: str(q.app), kind: str(q.kind), route: str(q.route), by });
        // a series answers its bucket size, so a client can place the points by time and show empty buckets as gaps
        const step = by === 'minute' || by === 'hour' ? { step_ms: read.seriesStep(by, from, to) } : {};
        if (q.saturation === '0') return { ...range, by, ...step, golden };
        const saturation = await read.saturation(d, { from, to, by: step.step_ms ? (step.step_ms === MINUTE_MS ? 'minute' : 'hour') : null });
        return { ...range, by, ...step, golden, saturation };
    }));
    // E5 usage, one app at a time (reports stay per app, D3): ?app= (required) &days=30 or &from= &to= (≤ a year) &limit=; with the most
    // active users and their emails (all-sites, D-E5-2) while the window is inside the id period
    app.get('/dms-admin/_telemetry/usage', platformOnly(async (req, d) => {
        const usage = require('./usage');
        const q = req.query || {};
        if (typeof q.app !== 'string' || !q.app || q.app.length > 200) return { error: 'app is required' };
        const win = windowOf({ from: q.from, to: q.to, days: q.days }, { defaultMinutes: 30 * 1440, unitMinutes: 1440 });
        if (win.error) return { error: win.error };
        const { from, to } = win;
        const authDb = () => require('../db').getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite');
        return usage.report(d, { app: q.app, from, to, limit: q.limit,
            emailOf: emailOf || ((ids) => usage.emailsFromAuth(authDb(), ids)) });
    }));
    // E8 alerts: settings, the last tick and every alert's state; and one test email to DMS_ALERT_EMAILS
    app.get('/dms-admin/_telemetry/alerts', platformOnly((req, d) => require('./alerts').status(d)));
    app.post('/dms-admin/_telemetry/alerts/test', platformOnly(() => require('./alerts').sendTest()));

    // ── E9 (observability-e9-ops-dashboard-round-2.md) ──
    const who = (req) => (req.availAuthContext && req.availAuthContext.user && req.availAuthContext.user.email) || null;
    const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});
    const windowed = (fn, opts) => platformOnly(async (req, d) => {
        const q = req.query || {};
        const win = windowOf({ from: q.from, to: q.to, minutes: q.minutes }, opts);
        if (win.error) return { error: win.error };
        return { from: new Date(win.from).toISOString(), to: new Date(win.to).toISOString(), ...await fn(d, win, q, req) };
    });
    // alert history (&from= &to= or &minutes=, default 7 days), acknowledging a firing alert, silencing one ({ key, minutes }; 0 lifts it)
    app.get('/dms-admin/_telemetry/alerts/history', windowed(async (d, w, q) => ({ rows: await require('./alerts').history(d, { ...w, limit: q.limit }) }), { defaultMinutes: 7 * 1440 }));
    app.post('/dms-admin/_telemetry/alerts/ack', platformOnly((req, d) => require('./alerts').ack(d, { key: body(req).key, by: who(req) })));
    app.post('/dms-admin/_telemetry/alerts/silence', platformOnly((req, d) => require('./alerts').silence(d, { key: body(req).key, minutes: body(req).minutes, by: who(req) })));
    // server starts in the window, each with its release and the hour before and after it
    app.get('/dms-admin/_telemetry/releases', windowed(async (d, w) => ({ rows: await require('./releases').starts(d, w) })));
    // objectives: each over 30 days with its burn rates; set one ({ app, target, latency_ms }), remove one ({ app })
    app.get('/dms-admin/_telemetry/slo', platformOnly((req, d) => require('./slo').report(d)));
    app.post('/dms-admin/_telemetry/slo', platformOnly((req, d) => require('./slo').set(d, body(req), { by: who(req) })));
    app.post('/dms-admin/_telemetry/slo/remove', platformOnly((req, d) => require('./slo').remove(d, body(req).app)));
    // the DAMA task queues and schedules (every DAMA database this server knows)
    app.get('/dms-admin/_telemetry/jobs', windowed((d, w) => require('./damaTasks').report(w)));
    // failed sign-ins from the auth database (&by=minute|hour picks the series' bucket, as /health)
    app.get('/dms-admin/_telemetry/security', windowed((d, w, q) => {
        const read = require('./read');
        const authDb = require('../db').getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite');
        return require('./security').report(authDb, { ...w, step: read.seriesStep(q.by === 'hour' ? 'hour' : 'minute', w.from, w.to) });
    }));
    // one address's or one real account's failed sign-ins (&ip= | &account=, &from= &to= or &minutes=)
    app.get('/dms-admin/_telemetry/security/attempts', windowed((d, w, q) => {
        const authDb = require('../db').getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite');
        return require('./security').attempts(authDb, { ...w, ip: q.ip || null, account: q.account || null, limit: q.limit });
    }));
    // Core Web Vitals from visitors' browsers (&app=)
    app.get('/dms-admin/_telemetry/vitals', windowed((d, w, q) => require('./vitals').report(d, { ...w, app: typeof q.app === 'string' && q.app.length <= 200 ? q.app : null, limit: q.limit })));
    // database and disk sizes now, their daily history and growth
    app.get('/dms-admin/_telemetry/capacity', platformOnly((req, d) => require('./capacity').report(d)));
}

module.exports = { registerTelemetryRoutes, readStatus, windowOf };
