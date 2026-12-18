'use strict';
/**
 * pg_stat_statements snapshots (planning/tasks/current/observability-e3-inefficiencies.md §6, D-E3-1;
 * documentation/telemetry.md). Optional: everything else in E3 works without the extension.
 *
 * Each jobs tick (10 minutes, under the runner lease, so one process per database does it), for every Postgres
 * database the server has open (one per host / port / database, however many config names point at it) where the
 * extension is installed: read the statements of THAT database (the view is server-wide) with the most total time,
 * subtract the previous snapshot held in memory, and record the deltas in `pg_statements`. The first snapshot of a
 * database is the baseline and records nothing; a statement seen for the first time is baselined too. A stats
 * reset or a server restart (a counter lower than before) records the current value as the delta, never a negative
 * one. The server never creates or installs the extension: that is an operator step.
 *
 * What it adds over db_metrics: statements from outside dms-server (DAMA workers in their own processes, ETL
 * scripts, psql, other apps), buffer and temp-file counts per statement, and time inside Postgres alone.
 */

const T = require('./index');

const TABLE = 'pg_statements';
T.defineTable(TABLE, {
    kind: 'aggregate',
    key: ['db', 'queryid', 'query'],
    measures: ['calls', { name: 'total_ms', type: 'real' }, 'rows', 'shared_blks_hit', 'shared_blks_read', 'temp_blks_written'],
    retention: { raw: '30d', hourly: '1y' },
});

const TOP = 500;
const QUERY_MAX = 300;
const PREV_MAX = 5000;           // statements remembered per database between snapshots
const FIELDS = ['calls', 'total_ms', 'rows', 'shared_blks_hit', 'shared_blks_read', 'temp_blks_written'];

const prev = new Map();          // database identity → Map(queryid → counters)
const missing = new Set();       // database identities without the extension (checked again after an hour)
const missingAt = new Map();

const identity = (db) => {
    const c = db.config || {};
    return `${c.host || 'localhost'}:${c.port || 5432}/${c.database || db.database || ''}`;
};

async function hasExtension(db, id, now) {
    if (missing.has(id) && now - (missingAt.get(id) || 0) < 60 * 60 * 1000) return false;
    const { rows } = await db.query(`SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'`);
    if (rows.length) { missing.delete(id); return true; }
    missing.add(id); missingAt.set(id, now);
    return false;
}

async function readTop(db) {
    const { rows } = await db.query(
        `SELECT queryid::text AS queryid, left(query, ${QUERY_MAX}) AS query, calls, total_exec_time AS total_ms, rows,
                shared_blks_hit, shared_blks_read, temp_blks_written
           FROM pg_stat_statements
          WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) AND queryid IS NOT NULL
          ORDER BY total_exec_time DESC
          LIMIT ${TOP}`);
    return rows;
}

/**
 * One snapshot of every database. `databases`: [[config name, adapter]] (tests); otherwise db/index.js
 * listDatabases(). Resolves to { [config name]: statements recorded } and never rejects.
 */
async function snapshot({ databases = null, now = Date.now() } = {}) {
    const out = {};
    const seen = new Set();
    let list = databases;
    if (!list) { try { list = require('../db').listDatabases(); } catch { list = []; } }
    for (const [name, db] of list) {
        if (!db || db.type !== 'postgres') continue;
        const id = identity(db);
        if (seen.has(id)) continue;
        seen.add(id);
        try {
            if (!(await hasExtension(db, id, now))) continue;
            const rows = await readTop(db);
            const before = prev.get(id);
            const after = new Map(before || []);
            let recorded = 0;
            for (const r of rows) {
                const cur = {};
                for (const f of FIELDS) cur[f] = +r[f] || 0;
                const old = before && before.get(r.queryid);
                after.delete(r.queryid);
                after.set(r.queryid, cur);
                if (!old) continue;                                  // baseline: first time this statement is seen
                const reset = cur.calls < old.calls;
                const d = {};
                for (const f of FIELDS) d[f] = reset ? cur[f] : Math.max(0, cur[f] - old[f]);
                if (!d.calls) continue;
                T.count(TABLE, { db: name, queryid: r.queryid, query: String(r.query || '').replace(/\s+/g, ' ').trim() }, d);
                recorded++;
            }
            while (after.size > PREV_MAX) after.delete(after.keys().next().value);
            prev.set(id, after);
            out[name] = recorded;
        } catch (e) {
            out[name] = `error: ${e.message}`;
        }
    }
    return out;
}

// tests
function _reset() { prev.clear(); missing.clear(); missingAt.clear(); }

module.exports = { snapshot, TABLE, _reset };
