'use strict';
/**
 * GET /dms-admin/_telemetry/status — the telemetry writer's own state, for holders of `all-sites` only
 * (planning/tasks/current/observability-e1-telemetry-foundation.md §5). The first thing the Ops page (E6) shows,
 * and how the D4 budget is checked on a live server: this process's settings and current minute, the last flush,
 * the last 60 writer_stats rows of this process, the job runner's state, and the row count of every table.
 */

const T = require('./index');
const jobs = require('./jobs');

async function readStatus(db) {
    const out = { ...T.status(), lastJobs: jobs.lastRun(), writerStats: [], jobState: [], rows: {} };
    try {
        await T.ensureTables(db);
        const ws = T.tableOf(db, 'writer_stats');
        out.writerStats = (await db.query(
            `SELECT * FROM ${ws} WHERE host = $1 AND pid = $2 ORDER BY minute DESC LIMIT 60`, [T.HOST, T.PID])).rows;
        out.jobState = await jobs.jobState(db);
        for (const def of T.tables.values()) {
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

// Platform-wide data, so a holder of `all-sites` on the site the request names (`dms_app` / X-DMS-App), as the
// access log's no-app view; until 2026-12-11 this was membership of a group named AVAIL (permissions.js
// allSitesAuthority). `holdsAllSites(site, user)` / `db`: tests; otherwise the site row of the request's app and the
// DMS db. `authDbEnv` is no longer read; the option is accepted so older callers keep working.
function registerTelemetryRoutes(app, { holdsAllSites = null, db = null } = {}) {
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
    app.get('/dms-admin/_telemetry/status', platformOnly((req, d) => readStatus(d)));
    // The golden signals (E2 §4): ?minutes=60 (≤ 1 year) &app= &kind= &route= &by=route|app|kind|status|all|minute|hour
    //   or one E3 / E4 section: &section=queries|falcor|load|sync|slow|pg|errors
    app.get('/dms-admin/_telemetry/health', platformOnly(async (req, d) => {
        const read = require('./read');
        const q = req.query || {};
        const minutes = Math.min(525600, Math.max(1, Math.floor(+q.minutes || 60)));
        const to = Date.now();
        const from = to - minutes * 60 * 1000;
        const str = (v) => (typeof v === 'string' && v.length <= 300 ? v : null);
        const range = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
        // E3: one inefficiency section instead of the golden signals (&by= sorts queries / falcor / pg; &db= &limit=)
        const SECTIONS = {
            queries: () => read.topQueries(d, { from, to, by: str(q.by) || 'total', dbName: str(q.db), limit: q.limit }),
            falcor: () => read.topFalcor(d, { from, to, app: str(q.app), by: str(q.by) || 'total', limit: q.limit }),
            load: () => read.requestLoad(d, { from, to, app: str(q.app), limit: q.limit }),
            sync: () => read.syncLoad(d, { from, to, app: str(q.app) }),
            slow: () => read.slowSamples(d, { from, to, app: str(q.app), limit: q.limit }),
            pg: () => read.pgStatements(d, { from, to, dbName: str(q.db), by: str(q.by) || 'total', limit: q.limit }),
            // E4: error groups (&app= &source= &release=), or one group's samples with &fingerprint=
            errors: () => (str(q.fingerprint)
                ? read.errorSamples(d, { from, to, fingerprint: str(q.fingerprint), limit: q.limit })
                : read.topErrors(d, { from, to, app: str(q.app), source: str(q.source), release: str(q.release), limit: q.limit })),
        };
        if (q.section !== undefined) {
            if (!SECTIONS[q.section]) return { ...range, error: `section must be one of ${Object.keys(SECTIONS).join(', ')}` };
            return { ...range, section: q.section, rows: await SECTIONS[q.section]() };
        }
        const by = ['route', 'app', 'kind', 'status', 'all', 'minute', 'hour'].includes(q.by) ? q.by : 'route';
        const golden = await read.golden(d, { from, to, app: str(q.app), kind: str(q.kind), route: str(q.route), by });
        const saturation = await read.saturation(d, { from, to, by: by === 'minute' || by === 'hour' ? by : null });
        return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), by, golden, saturation };
    }));
}

module.exports = { registerTelemetryRoutes, readStatus };
