'use strict';
/**
 * Telemetry writer: the base every observability metric and event writes through
 * (planning/tasks/current/observability-e1-telemetry-foundation.md; initiative plat_observability).
 *
 *     defineTable(name, spec)                      declare a table once, at require time
 *     count(table, key, measures)                  aggregate: add measures to this minute's row for `key`
 *     observe(table, key, histogram, value)        aggregate: add a value to a fixed-bucket histogram
 *     append(table, row)                           one row each (error samples, product events), capped
 *     activate({ db })  flush()  flushNow()  purgeApp(executor, app)  status()
 *
 * Rules that keep requests fast (budget D4: ≤ 0.1 ms p99 added per request, flush ≤ 50 ms a minute):
 *  - count / observe / append are synchronous and O(1): a key string, a Map lookup, a few additions. No I/O, no
 *    await, and they never throw. Settings are read once (activate / configure), never per call.
 *  - Rows are per minute, per process, insert-only: at a minute boundary the closed minute is written as plain
 *    INSERTs keyed by (minute, host, pid, …key). No two processes write the same row, so there is no upsert and
 *    no lock contention; reports SUM over processes. Raw tables have no primary key on purpose: a shutdown flush
 *    of a partial minute and the rest of that minute are two rows that sum to the same answer.
 *  - Memory is bounded: at most DMS_TELEMETRY_MAX_KEYS keys per table per minute (more fold into one
 *    `__overflow__` key) and DMS_TELEMETRY_MAX_APPEND appended rows per table per minute; both count as dropped.
 *  - One flush writes everything closed in one transaction, in chunks; a failed flush is retried once at the
 *    next flush, then dropped and counted. Telemetry may lose data; it must never pile up.
 *  - Nothing touches a database until activate() (the server) or _reset({ db }) (a test): a script or test that
 *    loads a module which records only counts in memory, capped. The local fallback config `dms-sqlite` can name
 *    production (as in src/access-log).
 *  - Writes are plain SQL on the DMS adapter: never the controller, the dms.data guards, change_log or sync.
 *  - DMS_TELEMETRY_USER_IDS=off blanks every identifying column (`user_id`, `user_email`, or one declared
 *    `identifying: true`) before the row is held, for every table, and a table declared `links: true` (one that
 *    records which user a session belongs to) stores nothing at all. Anonymous session ids are kept: they group a
 *    visit's events but can't be traced to a person once the session-to-user link is gone (owner 2026-12-15).
 *
 * Postgres: tables in the `telemetry` schema (created by sql/dms/migrate_dms_core.sql). SQLite: `telemetry_`
 * prefixed tables. A table's DDL comes from its defineTable() spec, created on first flush.
 */

const os = require('os');
const H = require('./histogram');

const MINUTE = 60 * 1000;
const HOST = os.hostname();
const PID = process.pid;
const NAME_RE = /^[a-z_][a-z0-9_]*$/;
const OVERFLOW = '__overflow__';
const CHUNK = 200;                 // SQLite: rows per INSERT ($N parameters)
const PG_CHUNK = 500;              // Postgres: rows per INSERT (one jsonb parameter)
const SAMPLE_MASK = 1023;          // time one record call in 1024 for record_us_*

// ── settings (read by configure(), never on the hot path) ─────────────────────────────────────────
let on = true;
let userIds = true;
let maxKeys = 10000;
let maxAppend = 5000;
let flushMs = MINUTE;
function configure(env = process.env) {
    const flag = (v, d) => String(v ?? d).toLowerCase() !== 'off';
    on = flag(env.DMS_TELEMETRY, 'on');
    userIds = flag(env.DMS_TELEMETRY_USER_IDS, 'on');
    maxKeys = Math.max(1, +env.DMS_TELEMETRY_MAX_KEYS || 10000);
    maxAppend = Math.max(1, +env.DMS_TELEMETRY_MAX_APPEND || 5000);
    flushMs = Math.max(50, +env.DMS_TELEMETRY_FLUSH_MS || MINUTE);
}
configure();

const sqlCache = new Map();  // INSERT text by table + columns (+ row count)
const ensured = new Set();   // physical tables created on this db (cleared when a table is defined)

// ── tables ────────────────────────────────────────────────────────────────────────────────────────
const tables = new Map();

const IDENTIFYING = new Set(['user_id', 'user_email']);
const isIdentifying = (c) => c.identifying === true || IDENTIFYING.has(c.name);

const asCol = (c, defaults) => {
    const col = typeof c === 'string' ? { name: c } : { ...c };
    if (!NAME_RE.test(col.name || '')) throw new Error(`telemetry: bad column name ${JSON.stringify(col.name)}`);
    return { ...defaults, ...col };
};

/**
 * Declare a table. spec:
 *   { kind: 'aggregate', key: [col], measures: [col], histograms: [name], retention: { raw: '30d', hourly: '1y' } }
 *   { kind: 'append', columns: [col], retention: { raw: '90d' } }
 * A col is a name or { name, type: 'text' | 'int' | 'real', agg: 'sum' | 'max' | 'min' } (measures default to int
 * sums; keys and columns to text). A key or column named `user_id` or `user_email`, or declared
 * `identifying: true`, is identifying. An append table declared `links: true` holds the session-to-user link
 * (an identify step). With DMS_TELEMETRY_USER_IDS=off identifying values are blanked and link tables store nothing.
 */
function defineTable(name, spec = {}) {
    if (!NAME_RE.test(name)) throw new Error(`telemetry: bad table name ${JSON.stringify(name)}`);
    const kind = spec.kind === 'append' ? 'append' : 'aggregate';
    const def = { name, kind, retention: { ...(spec.retention || {}) } };
    if (kind === 'aggregate') {
        def.key = (spec.key || []).map(c => asCol(c, { type: 'text' }));
        def.measures = (spec.measures || []).map(c => asCol(c, { type: 'int', agg: 'sum' }));
        def.histograms = (spec.histograms || []).map(h => asCol(h, {}).name);
        def.measureMap = Object.fromEntries(def.measures.map(m => [m.name, m]));
        def.histSet = new Set(def.histograms);
        def.identAt = def.key.map((k, i) => (isIdentifying(k) ? i : -1)).filter(i => i >= 0);
        def.hasApp = def.key.some(k => k.name === 'app');
        if (!def.retention.raw) def.retention.raw = '30d';
    } else {
        def.columns = (spec.columns || []).map(c => asCol(c, { type: 'text' }));
        def.identCols = def.columns.filter(isIdentifying).map(c => c.name);
        def.links = !!spec.links;
        def.hasApp = def.columns.some(c => c.name === 'app');
        if (!def.retention.raw) def.retention.raw = '90d';
    }
    tables.set(name, def);
    ensured.clear();
    sqlCache.clear();
    return def;
}

// The writer's own health, one row per process per minute. The first table, and the proof of the budget.
defineTable('writer_stats', {
    kind: 'aggregate',
    key: [],
    measures: ['recorded', 'dropped', 'rows_written', 'flushes', 'failed_flushes',
        { name: 'keys', agg: 'max' },
        { name: 'flush_ms', type: 'real', agg: 'max' },        // wall time, mostly waiting on the db
        { name: 'busy_ms', type: 'real', agg: 'max' },         // event-loop time of the flush (budget D4)
        { name: 'max_block_ms', type: 'real', agg: 'max' },
        { name: 'record_us_max', type: 'real', agg: 'max' },
        { name: 'record_us_sum', type: 'real' },
        'record_samples'],
    retention: { raw: '30d', hourly: '1y' },
});

// ── in-memory state ───────────────────────────────────────────────────────────────────────────────
let clock = () => Date.now();
const newBucket = (minute) => ({ minute, tables: new Map() });
let cur = newBucket(0);
let closed = [];                 // buckets waiting for a flush
let retry = [];                  // buckets whose flush failed once
let meta = { recorded: 0, dropped: 0, usMax: 0, usSum: 0, samples: 0 };
let lastFlush = null;            // { at, ms, maxBlockMs, rows, error }
let active = false;
let dbOverride = null;
let timer = null;
let flushing = null;

function tableState(bucket, name) {
    let s = bucket.tables.get(name);
    if (!s) bucket.tables.set(name, s = { keys: new Map(), rows: [], appendDropped: 0 });
    return s;
}

/** Move the current minute to `closed` when the clock has passed it; folds the meta counters into it. */
function roll(now) {
    const minute = now - (now % MINUTE);
    if (minute === cur.minute) return;
    if (cur.minute) closeCurrent(minute);
    else cur.minute = minute;
}
function closeCurrent(nextMinute) {
    const ws = tables.get('writer_stats');
    const e = entry(cur, ws, []);
    e.m.recorded += meta.recorded;
    e.m.dropped += meta.dropped;
    e.m.record_us_sum += meta.usSum;
    e.m.record_samples += meta.samples;
    if (meta.usMax > (e.m.record_us_max ?? 0)) e.m.record_us_max = meta.usMax;
    meta = { recorded: 0, dropped: 0, usMax: 0, usSum: 0, samples: 0 };
    closed.push(cur);
    cur = newBucket(nextMinute);
    if (!active) trimInactive();
}
// Not activated (a script, a test without a db): keep a bounded amount, never write.
function trimInactive() { if (closed.length > 2) closed.splice(0, closed.length - 2); }

const keyOf = (vals) => {
    let s = '';
    for (let i = 0; i < vals.length; i++) { const v = vals[i]; s += (v === null || v === undefined ? '\u0002' : v) + '\u0001'; }
    return s;
};

function newEntry(def, vals) {
    const m = {};
    for (const ms of def.measures) m[ms.name] = ms.agg === 'sum' ? 0 : null;
    return { k: vals, m, h: {} };
}

function entry(bucket, def, vals) {
    const s = tableState(bucket, def.name);
    const ks = keyOf(vals);
    let e = s.keys.get(ks);
    if (e) return e;
    if (s.keys.size >= maxKeys) {
        meta.dropped++;
        const ov = def.key.map(k => (k.type === 'text' ? OVERFLOW : null));
        const oks = keyOf(ov);
        e = s.keys.get(oks);
        if (!e) s.keys.set(oks, e = newEntry(def, ov));
        return e;
    }
    s.keys.set(ks, e = newEntry(def, vals));
    return e;
}

function keyValues(def, key) {
    const vals = new Array(def.key.length);
    for (let i = 0; i < def.key.length; i++) {
        const v = key ? key[def.key[i].name] : undefined;
        vals[i] = v === undefined ? null : v;
    }
    if (!userIds) for (const i of def.identAt) vals[i] = null;
    return vals;
}

function addMeasures(def, e, measures) {
    for (const name in measures) {
        const spec = def.measureMap[name];
        if (!spec) continue;
        const v = +measures[name];
        if (!Number.isFinite(v)) continue;
        if (spec.agg === 'sum') e.m[name] += v;
        else if (spec.agg === 'max') { if (e.m[name] === null || v > e.m[name]) e.m[name] = v; }
        else if (e.m[name] === null || v < e.m[name]) e.m[name] = v;
    }
}

function sampled(fn) {
    if ((++meta.recorded & SAMPLE_MASK) !== 0) return fn();
    const t0 = process.hrtime.bigint();
    const r = fn();
    const us = Number(process.hrtime.bigint() - t0) / 1000;
    meta.usSum += us; meta.samples++;
    if (us > meta.usMax) meta.usMax = us;
    return r;
}

// ── the hot path ──────────────────────────────────────────────────────────────────────────────────
function count(name, key, measures) {
    if (!on) return;
    try {
        sampled(() => {
            const def = tables.get(name);
            if (!def || def.kind !== 'aggregate') { meta.dropped++; return; }
            roll(clock());
            addMeasures(def, entry(cur, def, keyValues(def, key)), measures);
            scheduleFlush();
        });
    } catch (e) { meta.dropped++; }
}

function observe(name, key, histogram, value) {
    if (!on) return;
    try {
        sampled(() => {
            const def = tables.get(name);
            const v = +value;
            if (!def || def.kind !== 'aggregate' || !def.histSet.has(histogram) || !Number.isFinite(v)) { meta.dropped++; return; }
            roll(clock());
            const e = entry(cur, def, keyValues(def, key));
            H.add(e.h[histogram] || (e.h[histogram] = H.create()), v);
            scheduleFlush();
        });
    } catch (e) { meta.dropped++; }
}

/** count + observe on one key in a single lookup: `observations` is { histogram: value }. For a hot caller (one
 *  call per database statement) whose key is long: the key string is built once instead of twice. */
function tally(name, key, measures, observations) {
    if (!on) return;
    try {
        sampled(() => {
            const def = tables.get(name);
            if (!def || def.kind !== 'aggregate') { meta.dropped++; return; }
            roll(clock());
            const e = entry(cur, def, keyValues(def, key));
            if (measures) addMeasures(def, e, measures);
            for (const h in observations) {
                const v = +observations[h];
                if (!def.histSet.has(h) || !Number.isFinite(v)) { meta.dropped++; continue; }
                H.add(e.h[h] || (e.h[h] = H.create()), v);
            }
            scheduleFlush();
        });
    } catch (e) { meta.dropped++; }
}

function append(name, row) {
    if (!on) return;
    try {
        sampled(() => {
            const def = tables.get(name);
            if (!def || def.kind !== 'append' || !row) { meta.dropped++; return; }
            if (def.links && !userIds) return;      // the session-to-user link: not kept at all with user ids off
            const now = clock();
            roll(now);
            const s = tableState(cur, name);
            if (s.rows.length >= maxAppend) { meta.dropped++; return; }
            const out = { ts: row.ts ? new Date(row.ts).toISOString() : new Date(now).toISOString() };
            for (const c of def.columns) {
                const v = row[c.name];
                out[c.name] = v === undefined ? null : (c.type === 'text' && v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
            }
            if (!userIds) for (const c of def.identCols) out[c] = null;
            s.rows.push(out);
            scheduleFlush();
        });
    } catch (e) { meta.dropped++; }
}

function scheduleFlush() {
    if (!active || timer) return;
    timer = setInterval(() => { flush().catch(() => {}); }, flushMs);
    if (timer.unref) timer.unref();
}

// ── SQL ───────────────────────────────────────────────────────────────────────────────────────────
const tableOf = (db, name) => (db.type === 'postgres' ? `telemetry.${name}` : `telemetry_${name}`);
const sqlType = (db, t) => (db.type === 'postgres'
    ? ({ text: 'TEXT', int: 'BIGINT', real: 'DOUBLE PRECISION' }[t] || 'TEXT')
    : ({ text: 'TEXT', int: 'INTEGER', real: 'REAL' }[t] || 'TEXT'));
const timeType = (db) => (db.type === 'postgres' ? 'TIMESTAMPTZ' : 'TEXT');
const bucketsType = (db) => (db.type === 'postgres' ? 'BIGINT[]' : 'TEXT');

/** Column list (name → SQL type) of a table; `variant` 'raw' | 'hourly'. */
function columnsOf(db, def, variant = 'raw') {
    const cols = [];
    if (def.kind === 'append') {
        cols.push(['ts', `${timeType(db)} NOT NULL`], ['host', 'TEXT NOT NULL'], ['pid', 'INTEGER NOT NULL']);
        for (const c of def.columns) cols.push([c.name, sqlType(db, c.type)]);
        return cols;
    }
    if (variant === 'hourly') cols.push(['hour', `${timeType(db)} NOT NULL`]);
    else cols.push(['minute', `${timeType(db)} NOT NULL`], ['host', 'TEXT NOT NULL'], ['pid', 'INTEGER NOT NULL']);
    for (const k of def.key) cols.push([k.name, sqlType(db, k.type)]);
    for (const m of def.measures) cols.push([m.name, sqlType(db, m.type)]);
    for (const h of def.histograms) {
        cols.push([`${h}_buckets`, bucketsType(db)], [`${h}_sum`, sqlType(db, 'real')], [`${h}_count`, sqlType(db, 'int')],
            [`${h}_min`, sqlType(db, 'real')], [`${h}_max`, sqlType(db, 'real')]);
    }
    if (def.histograms.length) cols.push(['bounds_v', 'INTEGER']);
    return cols;
}

/** Every physical table of a definition: [{ table, variant, time }]. */
function physicalTables(db, def) {
    if (def.kind === 'append') return [{ table: tableOf(db, def.name), name: def.name, variant: 'raw', time: 'ts' }];
    const out = [{ table: tableOf(db, def.name), name: def.name, variant: 'raw', time: 'minute' }];
    if (def.retention.hourly) out.push({ table: tableOf(db, `${def.name}_hourly`), name: `${def.name}_hourly`, variant: 'hourly', time: 'hour' });
    return out;
}

/** CREATE TABLE / INDEX IF NOT EXISTS for every defined table. Outside any transaction (the cache must not
 *  record a CREATE that rolls back). `executor` defaults to the db. */
async function ensureTables(db, executor = db) {
    return require('./db').quiet(() => ensureTablesNow(db, executor));   // untimed: telemetry's own statements
}
async function ensureTablesNow(db, executor) {
    for (const def of tables.values()) {
        for (const p of physicalTables(db, def)) {
            const cacheKey = `${db.type}:${p.table}`;
            if (ensured.has(cacheKey)) continue;
            const cols = columnsOf(db, def, p.variant).map(([n, t]) => `${n} ${t}`).join(', ');
            await executor.query(`CREATE TABLE IF NOT EXISTS ${p.table} (${cols})`);
            // A table that already exists gains the columns its spec has added since (a new measure, say).
            // New columns are nullable: rows written before simply have NULL there.
            const have = new Set((await existingColumns(executor, db, p.table)).map(c => String(c).toLowerCase()));
            for (const [n, type] of columnsOf(db, def, p.variant)) {
                if (have.has(n)) continue;
                const t = type.replace(/\s+NOT NULL$/, '');
                await executor.query(db.type === 'postgres'
                    ? `ALTER TABLE ${p.table} ADD COLUMN IF NOT EXISTS ${n} ${t}`
                    : `ALTER TABLE ${p.table} ADD COLUMN ${n} ${t}`);
            }
            const ix = `idx_telemetry_${p.name}`;
            await executor.query(`CREATE INDEX IF NOT EXISTS ${ix}_${p.time} ON ${p.table} (${p.time})`);
            if (def.hasApp) await executor.query(`CREATE INDEX IF NOT EXISTS ${ix}_app_${p.time} ON ${p.table} (app, ${p.time})`);
            if (executor === db) ensured.add(cacheKey);
        }
    }
}

const parseBuckets = (v) => {
    if (Array.isArray(v)) return v.map(Number);
    if (typeof v === 'string') { try { return JSON.parse(v).map(Number); } catch { return new Array(H.N).fill(0); } }
    return new Array(H.N).fill(0);
};

/** One aggregate entry → values in columnsOf order (after the time/host/pid columns the caller supplies). */
function entryValues(def, e) {
    const vals = [...e.k];
    // An int measure fed a fraction would fail the whole Postgres insert (BIGINT), losing the minute: round it.
    for (const m of def.measures) vals.push(m.type === 'int' && e.m[m.name] !== null ? Math.round(e.m[m.name]) : e.m[m.name]);
    for (const h of def.histograms) {
        const hist = e.h[h];
        if (hist && hist.count) vals.push(hist.b, hist.sum, hist.count, hist.min, hist.max);
        else vals.push(null, null, null, null, null);
    }
    if (def.histograms.length) vals.push(H.BOUNDS_V);
    return vals;
}

/**
 * Rows of a closed bucket, CHUNK at a time: { table, cols, rows: [[…values]] }. Built lazily, so a flush never
 * builds 10,000 rows in one synchronous slice.
 */
function* chunksOf(db, bucket) {
    const minuteIso = new Date(bucket.minute).toISOString();
    const size = db.type === 'postgres' ? PG_CHUNK : CHUNK;
    for (const [name, s] of bucket.tables) {
        const def = tables.get(name);
        if (!def) continue;
        const table = tableOf(db, name);
        const colDefs = columnsOf(db, def);
        const cols = colDefs.map(c => c[0]);
        let rows = [];
        const src = def.kind === 'aggregate' ? s.keys.values() : s.rows;
        for (const x of src) {
            rows.push(def.kind === 'aggregate'
                ? [minuteIso, HOST, PID, ...entryValues(def, x)]
                : [x.ts, HOST, PID, ...def.columns.map(c => x[c.name])]);
            if (rows.length === size) { yield { table, cols, colDefs, rows }; rows = []; }
        }
        if (rows.length) yield { table, cols, colDefs, rows };
    }
}

/**
 * The INSERT for one chunk: [sql, params]. Postgres gets the whole chunk as ONE jsonb parameter, unpacked by
 * jsonb_to_recordset (JSON arrays become BIGINT[]): serialising 30 parameters per row through pg costs about 6 µs
 * a row of event-loop time, JSON.stringify a fraction of that. SQLite (in-process, dev and tests) keeps $N
 * parameters.
 */
function insertOf(db, c) {
    if (db.type !== 'postgres') return [insertSql(c.table, c.cols, c.rows.length), c.rows.flat()];
    const k = `${c.table}|json|${c.cols.join(',')}`;
    let sql = sqlCache.get(k);
    if (!sql) {
        const record = c.colDefs.map(([n, t]) => `${n} ${t.replace(/\s+NOT NULL$/, '')}`).join(', ');
        sql = `INSERT INTO ${c.table} (${c.cols.join(', ')}) SELECT ${c.cols.join(', ')} FROM jsonb_to_recordset($1::jsonb) AS x(${record})`;
        sqlCache.set(k, sql);
    }
    const objs = c.rows.map(r => { const o = {}; for (let i = 0; i < c.cols.length; i++) o[c.cols[i]] = r[i]; return o; });
    return [sql, [JSON.stringify(objs)]];
}

const insertSql = (table, cols, n) => {
    const k = `${table}|${cols.join(',')}|${n}`;
    let sql = sqlCache.get(k);
    if (sql) return sql;
    const tuples = [];
    for (let r = 0, p = 1; r < n; r++) tuples.push(`(${cols.map(() => `$${p++}`).join(', ')})`);
    sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES ${tuples.join(', ')}`;
    if (sqlCache.size > 500) sqlCache.clear();
    sqlCache.set(k, sql);
    return sql;
};

function getDmsDb() {
    if (dbOverride) return dbOverride;
    const { getDb } = require('../db');
    return getDb(process.env.DMS_DB_ENV || 'dms-sqlite');
}

// ── flush ─────────────────────────────────────────────────────────────────────────────────────────
/**
 * Write every closed minute (and, with includeCurrent, the minute in progress) in one transaction. Concurrent
 * calls share one flush. Resolves to the number of rows written; never rejects.
 */
function flush({ includeCurrent = false } = {}) {
    if (flushing) return flushing;
    if (!active) return Promise.resolve(0);
    roll(clock());
    if (includeCurrent && cur.tables.size) closeCurrent(cur.minute);
    if (!closed.length && !retry.length) return Promise.resolve(0);
    const fresh = closed; closed = [];
    const again = retry; retry = [];
    const batch = again.concat(fresh);
    flushing = require('./db').quiet(async () => {      // untimed: the writer's own statements
        const db = getDmsDb();
        const t0 = process.hrtime.bigint();
        // busy: time the event loop was ours (building rows, serialising parameters); the rest is waiting on the db.
        let slice = t0, busy = 0n, maxBlock = 0n;
        const mark = () => { const d = process.hrtime.bigint() - slice; busy += d; if (d > maxBlock) maxBlock = d; };
        const resume = () => { slice = process.hrtime.bigint(); };
        let rows = 0;
        let keys = 0;
        try {
            mark(); await ensureTables(db); resume();
            for (const b of batch) for (const st of b.tables.values()) keys = Math.max(keys, st.keys.size + st.rows.length);
            mark();                                  // connecting and BEGIN are waiting, not work
            await db.withTransaction(async (tx) => {
                resume();
                if (tx.type === 'postgres') { mark(); await tx.query(`SET LOCAL statement_timeout = '5s'`); resume(); }
                for (const b of batch) {
                    for (const c of chunksOf(db, b)) {
                        const [sql, params] = insertOf(db, c);
                        const pending = tx.query(sql, params);
                        mark();
                        await pending;
                        resume();
                        rows += c.rows.length;
                    }
                }
                mark();                              // COMMIT is waiting, not work
            });
            resume();
            mark();
            const ms = Number(process.hrtime.bigint() - t0) / 1e6;
            lastFlush = { at: new Date(clock()).toISOString(), ms, busyMs: Number(busy) / 1e6, maxBlockMs: Number(maxBlock) / 1e6, rows, error: null };
            recordFlush({ rows_written: rows, flushes: 1, keys, flush_ms: ms, busy_ms: lastFlush.busyMs, max_block_ms: lastFlush.maxBlockMs });
            return rows;
        } catch (e) {
            // Fresh buckets get one more try at the next flush; buckets that already failed once are dropped.
            retry = fresh;
            const lost = again.reduce((n, b) => n + bucketSize(b), 0);
            meta.dropped += lost;
            lastFlush = { at: new Date(clock()).toISOString(), ms: Number(process.hrtime.bigint() - t0) / 1e6, busyMs: Number(busy) / 1e6, maxBlockMs: Number(maxBlock) / 1e6, rows: 0, error: e.message };
            recordFlush({ failed_flushes: 1 });
            console.warn(`[telemetry] flush failed (${fresh.length} minute(s) kept for one retry, ${lost} rows dropped): ${e.message}`);
            return 0;
        } finally {
            flushing = null;
        }
    });
    return flushing;
}

const bucketSize = (b) => { let n = 0; for (const s of b.tables.values()) n += s.keys.size + s.rows.length; return n; };

/** The flush's own cost, into this minute's writer_stats row (not counted as a record call). */
function recordFlush(measures) {
    roll(clock());
    const ws = tables.get('writer_stats');
    addMeasures(ws, entry(cur, ws, []), measures);
}

/** Flush everything, including the minute in progress, within `capMs` (shutdown). */
function flushNow(capMs = 3000) {
    return Promise.race([flush({ includeCurrent: true }), new Promise(r => setTimeout(() => r(0), capMs).unref?.())]);
}

// ── lifecycle ─────────────────────────────────────────────────────────────────────────────────────
/** Start writing (the server calls this once). */
function activate({ db = null } = {}) {
    configure();
    if (db) dbOverride = db;
    active = true;
    scheduleFlush();
}

/** Delete an app's rows from every telemetry table with an `app` column, and drop its rows still in memory.
 *  `executor` is the db or a transaction handle (routes/tenants/delete.js passes its tx). */
async function purgeApp(executor, app, { db = executor } = {}) {
    const drop = (b) => {
        for (const [name, s] of b.tables) {
            const def = tables.get(name);
            if (!def || !def.hasApp) continue;
            if (def.kind === 'aggregate') {
                const at = def.key.findIndex(k => k.name === 'app');
                for (const [ks, e] of s.keys) if (e.k[at] === app) s.keys.delete(ks);
            } else s.rows = s.rows.filter(r => r.app !== app);
        }
    };
    [cur, ...closed, ...retry].forEach(drop);
    let deleted = 0;
    for (const def of tables.values()) {
        if (!def.hasApp) continue;
        for (const p of physicalTables(db, def)) {
            const exists = await tableExists(executor, db, p.table);
            if (!exists) continue;
            const r = await executor.query(`DELETE FROM ${p.table} WHERE app = $1`, [app]);
            deleted += r.rowCount || 0;
        }
    }
    return deleted;
}

async function existingColumns(executor, db, table) {
    if (db.type === 'postgres') {
        const [schema, name] = table.split('.');
        const { rows } = await executor.query(
            `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2`, [schema, name]);
        return rows.map(r => r.column_name);
    }
    const { rows } = await executor.query(`SELECT name FROM pragma_table_info('${table}')`);
    return rows.map(r => r.name);
}

async function tableExists(executor, db, table) {
    if (db.type === 'postgres') {
        const [schema, name] = table.split('.');
        const { rows } = await executor.query(
            `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2`, [schema, name]);
        return rows.length > 0;
    }
    const { rows } = await executor.query(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = $1`, [table]);
    return rows.length > 0;
}

/** The writer's state, for the status route. */
function status() {
    const keys = {};
    for (const [name, s] of cur.tables) keys[name] = s.keys.size + s.rows.length;
    return {
        enabled: on, userIds, active, host: HOST, pid: PID,
        limits: { maxKeys, maxAppend, flushMs },
        current: { minute: cur.minute ? new Date(cur.minute).toISOString() : null, keys, recorded: meta.recorded, dropped: meta.dropped },
        waiting: { closed: closed.length, retry: retry.length },
        lastFlush,
        tables: [...tables.values()].map(d => ({ name: d.name, kind: d.kind, retention: d.retention })),
    };
}

// tests
function _reset({ db = null, now = null, env = null } = {}) {
    if (timer) { clearInterval(timer); timer = null; }
    configure(env || process.env);
    clock = now || (() => Date.now());
    cur = newBucket(0);
    closed = []; retry = [];
    meta = { recorded: 0, dropped: 0, usMax: 0, usSum: 0, samples: 0 };
    lastFlush = null; flushing = null;
    dbOverride = db;
    active = !!db;
    ensured.clear();
}

module.exports = {
    defineTable, count, observe, tally, append, flush, flushNow, activate, configure, purgeApp, status, ensureTables,
    tableOf, columnsOf, physicalTables, parseBuckets, getDmsDb, tableExists,
    tables, HOST, PID, MINUTE, OVERFLOW, _reset,
    _state: () => ({ cur, closed, retry, meta }),
};
