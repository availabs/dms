'use strict';
/**
 * Background jobs: the DAMA task queue and its schedules, read where they live (plat_observability E9,
 * planning/tasks/current/observability-e9-ops-dashboard-round-2.md). Nothing is recorded for this: every DAMA database
 * this server knows (configs with role `dama`) is read when the Ops page or the alert check asks.
 *
 * Per database:
 *  - the queue: queued and running now, the oldest queued task's wait;
 *  - stuck: running longer than DMS_ALERT_TASK_STUCK (6h), the 20 newest;
 *  - both only for tasks queued / started within DMS_ALERT_TASK_MAX_AGE (30d): an older one was left behind (its host is
 *    gone, or it came with the old etl_contexts), nothing will run it, and it would alert for good and crowd out the
 *    new ones. Those are only counted (`old`);
 *  - the window: tasks that finished in it, done and failed, by worker, with run times; the latest failures;
 *  - schedules that should have fired more than DMS_ALERT_SCHEDULE_LATE (15m) ago and haven't (a claimed schedule has
 *    no next fire time while its run is going, so it never counts).
 * Not by app: a task names a source, not a site.
 *
 * Times: task times are written by the database's clock (Postgres NOW() into a `timestamp`, in the session's zone;
 * SQLite datetime('now'), UTC), schedule times as UTC wall-clock. Every comparison and age is computed in SQL against the
 * same clock, so neither zone matters here. These reads are telemetry's own: not timed into db_metrics.
 */

const MINUTE = 60 * 1000;
const UNITS = { m: MINUTE, h: 60 * MINUTE, d: 24 * 60 * MINUTE };
const MAX_FAILURES = 10;

function parse(v, dflt) {
    const m = /^(\d+)\s*([mhd])$/.exec(String(v || '').trim());
    return m ? +m[1] * UNITS[m[2]] : dflt;
}
function limits(env = process.env) {
    return {
        stuckMs: parse(env.DMS_ALERT_TASK_STUCK, 6 * UNITS.h),
        queuedMs: parse(env.DMS_ALERT_TASK_QUEUED, 30 * MINUTE),
        lateMs: parse(env.DMS_ALERT_SCHEDULE_LATE, 15 * MINUTE),
        maxAgeMs: parse(env.DMS_ALERT_TASK_MAX_AGE, 30 * UNITS.d),
    };
}

/** The DAMA config names, read once (a server's configs don't change while it runs). Tests replace them. */
let envs = null;
function damaEnvs() {
    if (envs) return envs;
    try { envs = require('../db/config').findConfigsByRole('dama'); } catch { envs = []; }
    return envs;
}

// SQL that differs by dialect: "seconds ago" as a timestamp, and seconds between two timestamps
const ago = (db, p, utc = false) => (db.type === 'postgres'
    ? `(${utc ? "(NOW() AT TIME ZONE 'UTC')" : 'LOCALTIMESTAMP'} - make_interval(secs => ${p}))`
    : `datetime('now', '-' || CAST(${p} AS INTEGER) || ' seconds')`);
const secsBetween = (db, a, b) => (db.type === 'postgres'
    ? `EXTRACT(EPOCH FROM (${b} - ${a}))`
    : `((julianday(${b}) - julianday(${a})) * 86400)`);
const nowSql = (db, utc = false) => (db.type === 'postgres' ? (utc ? "(NOW() AT TIME ZONE 'UTC')" : 'LOCALTIMESTAMP') : "datetime('now')");
const tasksTable = (db) => (db.type === 'postgres' ? 'data_manager.tasks' : 'tasks');
const schedulesTable = (db) => (db.type === 'postgres' ? 'data_manager.schedules' : 'schedules');

const pctl = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null);
const round = (v) => (v === null || v === undefined ? null : Math.round(+v));

/** One DAMA database. `from` / `to` in ms, against `now`; ages, and the times shown, are the database clock's. */
async function readOne(db, { from, to, now, lim }) {
    const T = tasksTable(db);
    const fromAgo = Math.max(0, Math.round((now - from) / 1000));
    const toAgo = Math.max(0, Math.round((now - to) / 1000));
    const out = { queued: 0, running: 0, oldest_queued_s: null, old: { queued: 0, running: 0 }, stuck: [], done: 0, failed: 0, workers: [], failures: [], missed: [] };

    const maxAge = ago(db, Math.round(lim.maxAgeMs / 1000));
    const { rows: q } = await db.query(
        `SELECT status, CASE WHEN COALESCE(started_at, queued_at) >= ${maxAge} THEN 1 ELSE 0 END AS recent,
                COUNT(1) AS n, MAX(${secsBetween(db, 'queued_at', nowSql(db))}) AS oldest FROM ${T}
         WHERE status IN ('queued', 'running') GROUP BY 1, 2`);
    for (const r of q) {
        if (!+r.recent) out.old[r.status] = +r.n;
        else if (r.status === 'queued') { out.queued = +r.n; out.oldest_queued_s = round(r.oldest); } else out.running = +r.n;
    }
    const { rows: stuck } = await db.query(
        `SELECT task_id, worker_path, source_id, host_id, ${secsBetween(db, 'started_at', nowSql(db))} AS running_s FROM ${T}
         WHERE status = 'running' AND started_at < ${ago(db, '$1')} AND started_at >= ${maxAge}
         ORDER BY started_at DESC LIMIT 20`, [Math.round(lim.stuckMs / 1000)]);
    out.stuck = stuck.map(r => ({ task_id: +r.task_id, worker_path: r.worker_path, source_id: r.source_id === null ? null : +r.source_id, host: r.host_id, running_s: round(r.running_s) }));

    const { rows: fin } = await db.query(
        `SELECT task_id, worker_path, status, source_id, schedule_id, error, ${secsBetween(db, 'started_at', 'completed_at')} AS run_s,
                ${secsBetween(db, 'completed_at', nowSql(db))} AS ago_s
         FROM ${T} WHERE status IN ('done', 'error') AND completed_at >= ${ago(db, '$1')} AND completed_at < ${ago(db, '$2')}
         ORDER BY completed_at DESC LIMIT 5000`, [fromAgo, toAgo]);
    const byWorker = new Map();
    for (const r of fin) {
        const w = byWorker.get(r.worker_path) || { worker_path: r.worker_path, done: 0, failed: 0, runs: [] };
        if (r.status === 'done') { w.done++; out.done++; } else { w.failed++; out.failed++; }
        if (r.run_s !== null && r.run_s !== undefined) w.runs.push(+r.run_s);
        byWorker.set(r.worker_path, w);
        if (r.status === 'error' && out.failures.length < MAX_FAILURES) {
            out.failures.push({ task_id: +r.task_id, worker_path: r.worker_path, source_id: r.source_id === null ? null : +r.source_id,
                scheduled: r.schedule_id !== null && r.schedule_id !== undefined, error: String(r.error || '').slice(0, 300),
                at: new Date(Date.now() - (+r.ago_s || 0) * 1000).toISOString() });
        }
    }
    out.workers = [...byWorker.values()].map(w => {
        const s = w.runs.sort((a, b) => a - b);
        return { worker_path: w.worker_path, done: w.done, failed: w.failed, p50_s: round(pctl(s, 0.5)), max_s: round(s[s.length - 1] ?? null) };
    }).sort((a, b) => b.failed - a.failed || (b.done + b.failed) - (a.done + a.failed));

    try {
        const { rows: missed } = await db.query(
            `SELECT schedule_id, worker_path, source_id, cron, ${db.type === 'postgres' ? 'next_fire_at::text' : 'next_fire_at'} AS due, ${secsBetween(db, 'next_fire_at', nowSql(db, true))} AS late_s FROM ${schedulesTable(db)}
             WHERE enabled = ${db.type === 'postgres' ? 'TRUE' : '1'} AND next_fire_at IS NOT NULL AND next_fire_at < ${ago(db, '$1', true)}
             ORDER BY next_fire_at LIMIT 20`, [Math.round(lim.lateMs / 1000)]);
        out.missed = missed.map(r => ({ schedule_id: +r.schedule_id, worker_path: r.worker_path, source_id: r.source_id === null ? null : +r.source_id,
            cron: r.cron, late_s: round(r.late_s), due: String(r.due), due_at: new Date(Date.now() - (+r.late_s || 0) * 1000).toISOString() }));
    } catch { out.missed = []; }   // a database from before the scheduler: no schedules table
    return out;
}

/**
 * Every DAMA database: [{ env, type, ...readOne, error? }], plus the limits. `dbs` (tests): { name: adapter }.
 * A database that can't be read is listed with its error, not dropped.
 */
async function report({ from, to, now = Date.now(), dbs = null } = {}) {
    const lim = limits();
    const names = dbs ? Object.keys(dbs) : damaEnvs();
    const out = [];
    for (const env of names) {
        try {
            const db = dbs ? dbs[env] : require('../db').getDb(env);
            const one = await require('./db').quiet(() => readOne(db, { from, to, now, lim }));
            out.push({ env, type: db.type, ...one });
        } catch (e) {
            out.push({ env, error: e.message });
        }
    }
    return { databases: out, limits: { stuck_ms: lim.stuckMs, queued_ms: lim.queuedMs, late_ms: lim.lateMs, max_age_ms: lim.maxAgeMs } };
}

module.exports = { report, limits, _setEnvs: (list) => { envs = list; } };
