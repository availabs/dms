'use strict';
/**
 * Capacity: how big the databases are, how fast they grow, and the server's disk (plat_observability E9,
 * planning/tasks/current/observability-e9-ops-dashboard-round-2.md).
 *
 *   capacity_daily   (append)  db, engine, bytes, telemetry_bytes, tables (the largest ten, JSON); and one row
 *                               db = 'disk' with bytes used and `free`
 *
 *  - measure(): every database this server opens (the DMS database, the auth database, each DAMA database; one row per
 *    physical database when two configs name the same one): Postgres pg_database_size and its ten largest tables
 *    (picked by the catalog's page count, then sized), plus the `telemetry` schema's size; SQLite the file and its WAL.
 *    The disk is the one holding DMS_VAR_DIR (uploads, plugins, logs), and only that: a Postgres on another machine has
 *    its own disk, which this can't see.
 *  - snapshot(db): once a day from the telemetry jobs (jobs.js), into capacity_daily (kept 400 days).
 *  - report(db): now, the last 90 days of snapshots, growth per day over the last 30 and, for the disk, the days until
 *    it is full at that rate.
 * These are telemetry's own statements: not timed into db_metrics.
 */

const fs = require('fs');
const T = require('./index');

T.defineTable('capacity_daily', {
    kind: 'append',
    columns: ['db', 'engine', { name: 'bytes', type: 'real' }, { name: 'telemetry_bytes', type: 'real' }, { name: 'free', type: 'real' }, 'tables'],
    retention: { raw: '400d' },
});

const DAY = 24 * 60 * 60 * 1000;
const TOP = 10;

function configNames() {
    const cfg = require('../db/config');
    const names = [process.env.DMS_DB_ENV || 'dms-sqlite', process.env.DMS_AUTH_DB_ENV || 'auth-sqlite'];
    try { names.push(...cfg.findConfigsByRole('dama')); } catch { /* none */ }
    return [...new Set(names)];
}

async function measureOne(db, config) {
    if (db.type === 'postgres') {
        const size = await db.query('SELECT pg_database_size(current_database()) AS bytes, current_database() AS name');
        const { rows: top } = await db.query(
            `SELECT n.nspname AS schema, c.relname AS name, pg_total_relation_size(c.oid) AS bytes
             FROM (SELECT oid, relname, relnamespace FROM pg_class WHERE relkind IN ('r', 'm', 'p') ORDER BY relpages DESC LIMIT ${TOP * 3}) c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
             ORDER BY bytes DESC LIMIT ${TOP}`);
        let tel = null;
        try {
            const { rows } = await db.query(
                `SELECT COALESCE(SUM(pg_total_relation_size(c.oid)), 0) AS bytes FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = 'telemetry' AND c.relkind = 'r'`);
            tel = +rows[0].bytes || null;
        } catch { tel = null; }
        return { engine: 'postgres', physical: `pg:${config.host || ''}:${config.port || 5432}:${size.rows[0].name}`, label: size.rows[0].name,
            bytes: +size.rows[0].bytes, telemetry_bytes: tel, tables: top.map(r => ({ name: `${r.schema}.${r.name}`, bytes: +r.bytes })) };
    }
    const file = db.filename || config.filename;
    const stat = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
    let tel = null;
    let tables = [];
    try {
        const { rows } = await db.query("SELECT name, SUM(pgsize) AS bytes FROM dbstat GROUP BY name ORDER BY bytes DESC");
        tables = rows.slice(0, TOP).map(r => ({ name: r.name, bytes: +r.bytes }));
        tel = rows.filter(r => /^telemetry_/.test(r.name)).reduce((s, r) => s + (+r.bytes || 0), 0) || null;
    } catch { /* SQLite built without dbstat */ }
    return { engine: 'sqlite', physical: `sqlite:${file}`, label: require('path').basename(String(file || '')),
        bytes: stat(file) + stat(`${file}-wal`), telemetry_bytes: tel, tables };
}

function disk() {
    try {
        const dir = require('../utils/var-dir').varRoot();
        const at = fs.existsSync(dir) ? dir : require('path').resolve(__dirname, '../..');
        const s = fs.statfsSync(at);
        const total = s.blocks * s.bsize, free = s.bavail * s.bsize;
        return { path: at, bytes: total - s.bfree * s.bsize, free, total };
    } catch { return null; }
}

/** Every database now: [{ env, ...measureOne }] (one per physical database), and the disk. */
async function measure({ names = null, dbs = null } = {}) {
    const out = [];
    const seen = new Set();
    const list = dbs ? Object.keys(dbs) : names || configNames();
    for (const env of list) {
        try {
            const db = dbs ? dbs[env] : require('../db').getDb(env);
            const config = dbs ? (db.config || {}) : require('../db/config').loadConfig(env);
            const m = await require('./db').quiet(() => measureOne(db, config));
            if (seen.has(m.physical)) { out.find(o => o.physical === m.physical).envs.push(env); continue; }
            seen.add(m.physical);
            out.push({ env, envs: [env], ...m });
        } catch (e) {
            out.push({ env, envs: [env], error: e.message });
        }
    }
    return { databases: out, disk: disk() };
}

/** The daily snapshot: one capacity_daily row per database, one for the disk. */
async function snapshot(opts = {}) {
    const now = await measure(opts);
    for (const d of now.databases) {
        if (d.error) continue;
        T.append('capacity_daily', { db: d.envs.join(','), engine: d.engine, bytes: d.bytes, telemetry_bytes: d.telemetry_bytes, free: null, tables: d.tables });
    }
    if (now.disk) T.append('capacity_daily', { db: 'disk', engine: 'disk', bytes: now.disk.bytes, telemetry_bytes: null, free: now.disk.free, tables: null });
    return now;
}

/** Bytes per day over the snapshots of the last 30 days: (last − first) / days, or null with under two days. */
function growth(points) {
    const recent = points.filter(p => p.t >= points[points.length - 1].t - 30 * DAY);
    if (recent.length < 2) return null;
    const a = recent[0], b = recent[recent.length - 1];
    const days = (b.t - a.t) / DAY;
    return days >= 0.9 ? (b.bytes - a.bytes) / days : null;
}

async function report(db, { now = Date.now(), opts = {} } = {}) {
    const current = await measure(opts);
    await T.ensureTables(db);
    const { rows } = await db.query(
        `SELECT ts, db, bytes, telemetry_bytes, free FROM ${T.tableOf(db, 'capacity_daily')} WHERE ts >= $1 ORDER BY ts`,
        [new Date(now - 90 * DAY).toISOString()]);
    const hist = new Map();
    for (const r of rows) {
        const list = hist.get(r.db) || [];
        list.push({ t: Date.parse(r.ts instanceof Date ? r.ts.toISOString() : r.ts), bytes: +r.bytes || 0, free: r.free === null ? null : +r.free });
        hist.set(r.db, list);
    }
    const days = (list) => list.map(p => ({ day: new Date(p.t).toISOString().slice(0, 10), bytes: p.bytes }));
    const databases = current.databases.map(d => {
        const list = hist.get(d.envs.join(',')) || [];
        const pts = d.error ? list : [...list, { t: now, bytes: d.bytes }];
        return { ...d, history: days(list), growth_per_day: pts.length ? growth(pts) : null };
    });
    let diskOut = null;
    if (current.disk) {
        const list = hist.get('disk') || [];
        const g = growth([...list, { t: now, bytes: current.disk.bytes }]);
        diskOut = { ...current.disk, history: days(list), growth_per_day: g, days_left: g && g > 0 ? Math.floor(current.disk.free / g) : null };
    }
    return { databases, disk: diskOut, snapshots: rows.length };
}

module.exports = { measure, snapshot, report, growth };
