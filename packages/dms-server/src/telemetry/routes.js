'use strict';
/**
 * GET /dms-admin/_telemetry/status — the telemetry writer's own state, for the platform group (AVAIL) only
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

// `authDb` / `db`: tests; otherwise getDb(authDbEnv) and the DMS db.
function registerTelemetryRoutes(app, { authDbEnv = process.env.DMS_AUTH_DB_ENV || 'auth-sqlite', authDb = null, db = null } = {}) {
    const { isPlatformAdmin } = require('../auth/utils/permissions');
    const platformOnly = (handler) => async (req, res) => {
        try {
            const user = req.availAuthContext && req.availAuthContext.user;
            if (!user) return res.status(401).json({ error: 'authentication required' });
            const platform = await isPlatformAdmin(authDb || require('../db').getDb(authDbEnv), user.email);
            if (!platform) return res.status(403).json({ error: 'requires AVAIL membership' });
            res.json(await handler(req, db || T.getDmsDb()));
        } catch (e) {
            console.error('[telemetry]', e.message);
            res.status(500).json({ error: e.message });
        }
    };
    app.get('/dms-admin/_telemetry/status', platformOnly((req, d) => readStatus(d)));
    // The golden signals (E2 §4): ?minutes=60 (≤ 1 year) &app= &kind= &route= &by=route|app|kind|status|all|minute|hour
    app.get('/dms-admin/_telemetry/health', platformOnly(async (req, d) => {
        const read = require('./read');
        const q = req.query || {};
        const minutes = Math.min(525600, Math.max(1, Math.floor(+q.minutes || 60)));
        const to = Date.now();
        const from = to - minutes * 60 * 1000;
        const str = (v) => (typeof v === 'string' && v.length <= 300 ? v : null);
        const by = ['route', 'app', 'kind', 'status', 'all', 'minute', 'hour'].includes(q.by) ? q.by : 'route';
        const golden = await read.golden(d, { from, to, app: str(q.app), kind: str(q.kind), route: str(q.route), by });
        const saturation = await read.saturation(d, { from, to, by: by === 'minute' || by === 'hour' ? by : null });
        return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), by, golden, saturation };
    }));
}

module.exports = { registerTelemetryRoutes, readStatus };
