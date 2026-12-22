'use strict';
/**
 * Telemetry jobs: hourly rollup and retention (planning/tasks/current/observability-e1-telemetry-foundation.md §3).
 *
 *  - A timer ticks every 10 minutes (unref'd); work runs only when due: the rollup each tick (cheap when no hour
 *    has closed), retention once a day.
 *  - One runner per database: a lease row in job_state (`runner`), taken with one conditional UPDATE, so several
 *    dms-server processes on one Postgres don't repeat the work. (A lease rather than pg_advisory_lock: the jobs
 *    pause between batches, and a session lock would pin a pooled connection for the whole run.)
 *  - Rollup: each closed hour's minute rows of an aggregate table with `retention.hourly`, all hosts and pids
 *    together, summed in JS (histogram buckets add element by element, the same code in both dialects) into
 *    <table>_hourly. The insert and the table's high-water mark (`rollup:<table>`) commit in one transaction, so a
 *    rerun never doubles an hour. At most MAX_HOURS hours per table per tick.
 *  - pg_stat_statements: each tick, a snapshot of every open Postgres database that has the extension
 *    (pgStatements.js; E3).
 *  - Usage (E5): each closed UTC day's anonymous totals from user_events (usage.js dailyTotals).
 *  - Capacity (E9): once a day, every database's size and the disk's (capacity.js snapshot).
 *  - Retention: rows older than the table's period are deleted in batches of BATCH, with a pause between batches,
 *    so no delete holds a long lock. A table holding a user id is never kept longer than DMS_TELEMETRY_USER_ID_DAYS
 *    (90; D7, owner 2026-12-19).
 */

const H = require('./histogram');
const T = require('./index');
const pgStatements = require('./pgStatements');   // defines its table before any tick ensures and prunes tables
require('./errors');                              // E4: its tables rolled up and pruned with the rest
const usage = require('./usage');                 // E5: user_events, and the daily totals step
require('./vitals');                              // E9: web_vitals, rolled up and pruned with the rest
const capacity = require('./capacity');           // E9: capacity_daily, a snapshot once a day
require('./alerts');                              // E9: alert_events, pruned with the rest

const TICK_MS = 10 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const LEASE_MS = 15 * 60 * 1000;
const MAX_HOURS = 48;
const BATCH = 10000;
const PAUSE_MS = 50;

const UNITS = { m: 60 * 1000, h: HOUR, d: DAY, y: 365 * DAY };
/** '30d' → ms. */
function parseDuration(s) {
    const m = /^(\d+)\s*([mhdy])$/.exec(String(s || '').trim());
    if (!m) throw new Error(`telemetry: bad retention ${JSON.stringify(s)} (use e.g. 30d, 12h, 1y)`);
    return +m[1] * UNITS[m[2]];
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const iso = (ms) => new Date(ms).toISOString();
const ms = (v) => (v instanceof Date ? v.getTime() : Date.parse(v));
const owner = () => `${T.HOST}:${T.PID}`;

let timer = null;
let running = null;
let lastRun = null;

async function getState(db, name) {
    const { rows } = await db.query(`SELECT value FROM ${T.tableOf(db, 'job_state')} WHERE name = $1`, [name]);
    return rows.length ? rows[0].value : null;
}
async function setState(executor, db, name, value) {
    await executor.query(
        `INSERT INTO ${T.tableOf(db, 'job_state')} (name, value, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
        [name, value, iso(Date.now())]);
}

/** Take or renew the runner lease. True when this process holds it. */
async function takeLease(db, now) {
    const tbl = T.tableOf(db, 'job_state');
    await db.query(`INSERT INTO ${tbl} (name, updated_at) VALUES ('runner', $1) ON CONFLICT (name) DO NOTHING`, [iso(now)]);
    const r = await db.query(
        `UPDATE ${tbl} SET owner = $1, lease_until = $2, updated_at = $3
         WHERE name = 'runner' AND (owner = $1 OR lease_until IS NULL OR lease_until < $3)`,
        [owner(), iso(now + LEASE_MS), iso(now)]);
    return (r.rowCount || 0) === 1;
}

/** Roll one table's closed hours into <table>_hourly. Returns the number of hours rolled. */
async function rollupTable(db, def, now) {
    const raw = T.tableOf(db, def.name);
    const hourly = T.tableOf(db, `${def.name}_hourly`);
    const stateKey = `rollup:${def.name}`;
    const endExclusive = now - (now % HOUR);           // the current hour is still open
    let next = await getState(db, stateKey);
    let from;
    if (next) from = ms(next);
    else {
        const { rows } = await db.query(`SELECT MIN(minute) AS first_minute FROM ${raw}`);
        if (!rows[0] || rows[0].first_minute === null || rows[0].first_minute === undefined) return 0;
        const first = ms(rows[0].first_minute);
        from = first - (first % HOUR);
    }
    const keyNames = def.key.map(k => k.name);
    const cols = T.columnsOf(db, def, 'hourly').map(c => c[0]);
    let hours = 0;
    for (let h = from; h + HOUR <= endExclusive && hours < MAX_HOURS; h += HOUR, hours++) {
        const { rows } = await db.query(
            `SELECT * FROM ${raw} WHERE minute >= $1 AND minute < $2`, [iso(h), iso(h + HOUR)]);
        const groups = new Map();
        for (const r of rows) {
            const kv = keyNames.map(k => (r[k] === undefined ? null : r[k]));
            const ks = JSON.stringify(kv);
            let g = groups.get(ks);
            if (!g) {
                g = { k: kv, m: {}, h: {} };
                for (const m of def.measures) g.m[m.name] = m.agg === 'sum' ? 0 : null;
                groups.set(ks, g);
            }
            for (const m of def.measures) {
                const v = r[m.name];
                if (v === null || v === undefined) continue;
                const n = +v;
                if (m.agg === 'sum') g.m[m.name] += n;
                else if (m.agg === 'max') { if (g.m[m.name] === null || n > g.m[m.name]) g.m[m.name] = n; }
                else if (g.m[m.name] === null || n < g.m[m.name]) g.m[m.name] = n;
            }
            for (const name of def.histograms) {
                if (r[`${name}_count`] === null || r[`${name}_count`] === undefined) continue;
                const src = { b: T.parseBuckets(r[`${name}_buckets`]), sum: r[`${name}_sum`], count: r[`${name}_count`],
                    min: r[`${name}_min`], max: r[`${name}_max`] };
                H.merge(g.h[name] || (g.h[name] = H.create()), src);
            }
        }
        const values = [...groups.values()].map(g => {
            const v = [iso(h), ...g.k];
            for (const m of def.measures) v.push(g.m[m.name]);
            for (const name of def.histograms) {
                const hist = g.h[name];
                if (hist && hist.count) v.push(hist.b, hist.sum, hist.count, hist.min, hist.max);
                else v.push(null, null, null, null, null);
            }
            if (def.histograms.length) v.push(H.BOUNDS_V);
            return v;
        });
        await db.withTransaction(async (tx) => {
            for (let i = 0; i < values.length; i += 200) {
                const chunk = values.slice(i, i + 200);
                let p = 1;
                const tuples = chunk.map(() => `(${cols.map(() => `$${p++}`).join(', ')})`);
                await tx.query(`INSERT INTO ${hourly} (${cols.join(', ')}) VALUES ${tuples.join(', ')}`, chunk.flat());
            }
            await setState(tx, db, stateKey, iso(h + HOUR));
        });
        await new Promise(setImmediate);
    }
    return hours;
}

/** Delete rows past a table's period, in batches. Returns the number deleted. */
async function pruneTable(db, table, timeCol, cutoff) {
    const rowid = db.type === 'postgres' ? 'ctid' : 'rowid';
    let deleted = 0;
    for (;;) {
        const r = await db.query(
            `DELETE FROM ${table} WHERE ${rowid} IN (SELECT ${rowid} FROM ${table} WHERE ${timeCol} < $1 LIMIT ${BATCH})`,
            [iso(cutoff)]);
        const n = r.rowCount || 0;
        deleted += n;
        if (n < BATCH) return deleted;
        await sleep(PAUSE_MS);
    }
}

/**
 * One tick. `force` runs retention even if it ran within the day. Resolves to a summary; never rejects.
 * `db`, `now` and `pgDatabases` ([[config name, adapter]] for the pg_stat_statements snapshot) are for tests, and
 * `capacity` ({ dbs: { name: adapter } }): the databases the daily capacity snapshot measures.
 */
function runJobs({ db = null, now = Date.now(), force = false, pgDatabases = null, capacity: capacityOpts = null } = {}) {
    // a caller that passes its own db (a test) gets no capacity snapshot unless it says which databases to measure:
    // the default is every configured database, which on a dev machine can be production
    const measure = capacityOpts || (db ? null : {});
    if (running) return running;
    running = require('./db').quiet(async () => {     // untimed: telemetry's own statements
        const summary = { at: iso(now), lease: false, rolled: {}, pruned: {}, pg: {}, error: null };
        try {
            db = db || T.getDmsDb();
            await T.ensureTables(db);
            summary.lease = await takeLease(db, now);
            if (!summary.lease) return summary;
            for (const def of T.tables.values()) {
                if (def.kind === 'aggregate' && def.retention.hourly) {
                    const n = await rollupTable(db, def, now);
                    if (n) summary.rolled[def.name] = n;
                }
            }
            summary.pg = await pgStatements.snapshot({ databases: pgDatabases, now });
            summary.usage = await usage.dailyTotals(db, now);
            // E9: database and disk sizes, once a day
            const snap = await getState(db, 'capacity:last');
            if (measure && (force || !snap || now - ms(snap) >= DAY)) {
                try {
                    const c = await capacity.snapshot(measure);
                    summary.capacity = c.databases.length;
                } catch (e) { console.warn(`[telemetry] capacity snapshot failed: ${e.message}`); }
                await setState(db, db, 'capacity:last', iso(now));
            }
            const last = await getState(db, 'retention:last');
            if (force || !last || now - ms(last) >= DAY) {
                for (const def of T.tables.values()) {
                    const keep = { raw: parseDuration(def.retention.raw), hourly: def.retention.hourly && parseDuration(def.retention.hourly) };
                    // rows with a user id: never past the id period (an hourly rollup keeps the key, so it too)
                    if ((def.identAt && def.identAt.length) || (def.identCols && def.identCols.length)) {
                        const cap = usage.idDays() * DAY;
                        keep.raw = Math.min(keep.raw, cap);
                        if (keep.hourly) keep.hourly = Math.min(keep.hourly, cap);
                    }
                    for (const p of T.physicalTables(db, def)) {
                        const period = p.variant === 'hourly' ? keep.hourly : keep.raw;
                        if (!period) continue;
                        const n = await pruneTable(db, p.table, p.time, now - period);
                        if (n) summary.pruned[p.name] = n;
                    }
                }
                await setState(db, db, 'retention:last', iso(now));
            }
        } catch (e) {
            summary.error = e.message;
            console.warn(`[telemetry] jobs failed: ${e.message}`);
        } finally {
            running = null;
            lastRun = summary;
        }
        return summary;
    });
    return running;
}

/** Start the timer (the server calls this once, after telemetry.activate()). */
function start() {
    if (timer) return;
    if (String(process.env.DMS_TELEMETRY || 'on').toLowerCase() === 'off') return;
    timer = setInterval(() => { runJobs(); }, TICK_MS);
    if (timer.unref) timer.unref();
}
function stop() { if (timer) { clearInterval(timer); timer = null; } }

/** The job_state rows, for the status route. */
async function jobState(db) {
    const { rows } = await db.query(`SELECT name, value, owner, lease_until, updated_at FROM ${T.tableOf(db, 'job_state')} ORDER BY name`);
    return rows;
}

module.exports = { runJobs, start, stop, parseDuration, jobState, lastRun: () => lastRun, _sleep: sleep };
