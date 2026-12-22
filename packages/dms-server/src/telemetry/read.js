'use strict';
/**
 * The golden signals from telemetry rows (planning/tasks/current/observability-e2-server-health.md §4).
 *
 *   golden(db, { from, to, app?, kind?, route?, by })   → [{ …group, requests, rate_per_min, errors, error_rate,
 *                                                           refused, timeouts, aborted, bytes_out, p50, p95, p99, max }]
 *   saturation(db, { from, to, by? })                    → { processes: […], pools: […], series?: […] }
 *
 * E3 (planning/tasks/current/observability-e3-inefficiencies.md §8), each sorted most costly first, `limit` rows:
 *   topQueries(db, { from, to, by: 'total'|'calls'|'p95'|'rows', dbName? })   db_metrics by fingerprint
 *   topFalcor(db, { from, to, app?, by: 'total'|'calls'|'p95' })              falcor_metrics by route pattern
 *   requestLoad(db, { from, to, app? })        http_metrics routes by p95 queries per request, with DB-time share
 *   syncLoad(db, { from, to, app? })           sync_metrics by app and op
 *   slowSamples(db, { from, to, app?, fingerprint? })  slow_queries, slowest first
 *   queryCallers(db, { from, to, fingerprint, dbName? })  one query shape's callers, by total time
 *   pgStatements(db, { from, to, dbName? })    pg_statements deltas by statement (empty without the extension)
 *
 * `from` / `to`: ms or anything Date parses; `to` exclusive. A window within the raw period and up to 48 hours
 * reads minute rows; a longer or older one reads the `_hourly` rollup plus the minute rows the rollup hasn't
 * reached yet (job_state `rollup:<table>`). Histograms add bucket by bucket; percentiles are estimated from the
 * buckets (histogram.percentile). Per-app filters keep reports per app (T0 D3).
 */

const H = require('./histogram');
const T = require('./index');
require('./http');
require('./process');
require('./db');
require('./falcor');
require('./sync');
require('./pgStatements');
require('./errors');      // E4: its tables defined before any read ensures them

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const RAW_SPAN_MS = 48 * HOUR;
const RAW_KEEP_MS = 30 * 24 * HOUR;
const SAMPLE_MS = 10 * 1000;

/**
 * The bucket a series read of http_metrics answers in: an hour for `by: 'hour'`, and for `by: 'minute'` whenever the
 * window reads the hourly rollup (longer than 48 hours, or older than the raw period). The Ops page places its points
 * by it and shows a bucket with no rows as a gap.
 */
function seriesStep(by, from, to, now = Date.now()) {
    if (by === 'hour') return HOUR;
    return to - from > RAW_SPAN_MS || from < now - RAW_KEEP_MS ? HOUR : MINUTE;
}

const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v));
const iso = (ms) => new Date(ms).toISOString();

async function rollupMark(db, table) {
    try {
        const { rows } = await db.query(`SELECT value FROM ${T.tableOf(db, 'job_state')} WHERE name = $1`, [`rollup:${table}`]);
        return rows.length && rows[0].value ? Date.parse(rows[0].value) : null;
    } catch { return null; }
}

/** Rows of an aggregate table in [from, to), each with `t` (ms of its minute or hour). */
async function rowsOf(db, table, { from, to, where = [], params = [], now = Date.now() }) {
    await T.ensureTables(db);
    const raw = T.tableOf(db, table);
    const def = T.tables.get(table);
    const filter = (first) => where.map((w, i) => ` AND ${w.replace('?', `$${first + i}`)}`).join('');
    const read = async (tbl, col, a, b) => {
        if (a >= b) return [];
        const { rows } = await db.query(
            `SELECT * FROM ${tbl} WHERE ${col} >= $1 AND ${col} < $2${filter(3)}`, [iso(a), iso(b), ...params]);
        for (const r of rows) r.t = toMs(r[col]);
        return rows;
    };
    const useHourly = def.retention.hourly && (to - from > RAW_SPAN_MS || from < now - RAW_KEEP_MS);
    if (!useHourly) return { rows: await read(raw, 'minute', from, to), grain: 'minute' };
    const mark = (await rollupMark(db, table)) ?? from;
    const split = Math.max(from, Math.min(to, mark));
    const hourly = await read(T.tableOf(db, `${table}_hourly`), 'hour', from, split);
    const tail = await read(raw, 'minute', split, to);
    return { rows: hourly.concat(tail), grain: 'hour' };
}

const histOf = (r, name) => (r[`${name}_count`] === null || r[`${name}_count`] === undefined ? null : {
    b: T.parseBuckets(r[`${name}_buckets`]), sum: +r[`${name}_sum`] || 0, count: +r[`${name}_count`] || 0,
    min: r[`${name}_min`] === null ? null : +r[`${name}_min`], max: r[`${name}_max`] === null ? null : +r[`${name}_max`],
});

const GROUPS = {
    route: (r) => [r.app, r.kind, r.method, r.route],
    app: (r) => [r.app],
    kind: (r) => [r.kind],
    status: (r) => [r.status_class],
    all: () => [],
};
const GROUP_NAMES = { route: ['app', 'kind', 'method', 'route'], app: ['app'], kind: ['kind'], status: ['status_class'], all: [] };

async function golden(db, { from, to, app = null, kind = null, route = null, by = 'route', now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = [], params = [];
    if (app !== null && app !== undefined) { where.push('app = ?'); params.push(app); }
    if (kind) { where.push('kind = ?'); params.push(kind); }
    if (route) { where.push('route = ?'); params.push(route); }
    const { rows, grain } = await rowsOf(db, 'http_metrics', { from, to, where, params, now });
    const series = by === 'minute' || by === 'hour';
    const step = by === 'hour' || grain === 'hour' ? HOUR : MINUTE;
    const keyFn = series ? (r) => [r.t - (r.t % step)] : (GROUPS[by] || GROUPS.route);
    const names = series ? ['t'] : (GROUP_NAMES[by] || GROUP_NAMES.route);
    const groups = new Map();
    for (const r of rows) {
        const k = keyFn(r);
        const ks = JSON.stringify(k);
        let g = groups.get(ks);
        if (!g) groups.set(ks, g = { k, requests: 0, errors: 0, refused: 0, timeouts: 0, aborted: 0, bytes_out: 0, h: H.create() });
        for (const m of ['requests', 'errors', 'refused', 'timeouts', 'aborted', 'bytes_out']) g[m] += +r[m] || 0;
        const h = histOf(r, 'duration');
        if (h) H.merge(g.h, h);
    }
    const minutes = Math.max(1, (to - from) / MINUTE);
    const out = [...groups.values()].map(g => {
        const o = {};
        names.forEach((n, i) => { o[n] = n === 't' ? iso(g.k[i]) : g.k[i]; });
        const span = series ? step / MINUTE : minutes;
        Object.assign(o, {
            requests: g.requests,
            rate_per_min: +(g.requests / span).toFixed(3),
            errors: g.errors,
            error_rate: g.requests ? +(g.errors / g.requests).toFixed(5) : 0,
            refused: g.refused, timeouts: g.timeouts, aborted: g.aborted, bytes_out: g.bytes_out,
            p50: round(H.percentile(g.h, 0.5)), p95: round(H.percentile(g.h, 0.95)), p99: round(H.percentile(g.h, 0.99)),
            max: round(g.h.max),
        });
        return o;
    });
    out.sort(series ? (a, b) => (a.t < b.t ? -1 : 1) : (a, b) => b.requests - a.requests);
    return out;
}

const round = (v) => (v === null || v === undefined ? null : Math.round(v * 100) / 100);

async function saturation(db, { from, to, by = null, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const proc = (await rowsOf(db, 'process_metrics', { from, to, now })).rows;
    const pools = (await rowsOf(db, 'pool_metrics', { from, to, now })).rows;
    const summarize = (rows) => {
        const s = { samples: 0, cpu_ms: 0, gc_ms: 0, gc_count: 0, gc_major_count: 0, ws_broadcasts: 0,
            rss_mb: null, heap_used_mb: null, heap_limit_mb: null, loop_p99_ms: null, loop_max_ms: null,
            active_handles: null, ws_clients: null, sync_rooms: null, first: null, last: null };
        const mx = (a, b) => (b === null || b === undefined ? a : a === null ? +b : Math.max(a, +b));
        for (const r of rows) {
            s.samples += +r.samples || 0;
            s.cpu_ms += (+r.cpu_user_ms || 0) + (+r.cpu_system_ms || 0);
            s.gc_ms += +r.gc_ms || 0; s.gc_count += +r.gc_count || 0; s.gc_major_count += +r.gc_major_count || 0;
            s.ws_broadcasts += +r.ws_broadcasts || 0;
            for (const k of ['rss_mb', 'heap_used_mb', 'heap_limit_mb', 'loop_p99_ms', 'loop_max_ms', 'active_handles', 'ws_clients', 'sync_rooms']) s[k] = mx(s[k], r[k]);
            s.first = s.first === null ? r.t : Math.min(s.first, r.t);
            s.last = s.last === null ? r.t : Math.max(s.last, r.t);
        }
        const covered = s.samples * SAMPLE_MS;
        return {
            cpu_pct: covered ? round((s.cpu_ms / covered) * 100) : null,
            gc_ms_per_min: covered ? round(s.gc_ms / (covered / MINUTE)) : null,
            gc_count: s.gc_count, gc_major_count: s.gc_major_count,
            rss_mb: round(s.rss_mb), heap_used_mb: round(s.heap_used_mb),
            heap_pct: s.heap_limit_mb ? round((s.heap_used_mb / s.heap_limit_mb) * 100) : null,
            loop_p99_ms: round(s.loop_p99_ms), loop_max_ms: round(s.loop_max_ms),
            active_handles: s.active_handles, ws_clients: s.ws_clients, sync_rooms: s.sync_rooms, ws_broadcasts: s.ws_broadcasts,
            first: s.first === null ? null : iso(s.first), last: s.last === null ? null : iso(s.last),
        };
    };
    const byProc = new Map();
    for (const r of proc) {
        const k = `${r.host}\u0000${r.pid ?? ''}`;
        if (!byProc.has(k)) byProc.set(k, []);
        byProc.get(k).push(r);
    }
    const processes = [...byProc.entries()].map(([k, rows]) => {
        const [host, pid] = k.split('\u0000');
        return { host, pid: pid === '' ? null : +pid, ...summarize(rows) };
    });
    const byPool = new Map();
    for (const r of pools) {
        let p = byPool.get(r.pool);
        if (!p) byPool.set(r.pool, p = { pool: r.pool, samples: 0, total_max: 0, idle_min: null, waiting_max: 0, waiting_samples: 0 });
        p.samples += +r.samples || 0;
        p.total_max = Math.max(p.total_max, +r.total || 0);
        if (r.idle_min !== null && r.idle_min !== undefined) p.idle_min = p.idle_min === null ? +r.idle_min : Math.min(p.idle_min, +r.idle_min);
        p.waiting_max = Math.max(p.waiting_max, +r.waiting || 0);
        p.waiting_samples += +r.waiting_samples || 0;
    }
    const poolsOut = [...byPool.values()].map(p => ({ ...p, waiting_pct: p.samples ? round((p.waiting_samples / p.samples) * 100) : 0 }));
    const out = { processes, pools: poolsOut };
    if (by === 'minute' || by === 'hour') {
        const step = by === 'hour' ? HOUR : MINUTE;
        const byT = new Map();
        for (const r of proc) {
            const t = r.t - (r.t % step);
            if (!byT.has(t)) byT.set(t, []);
            byT.get(t).push(r);
        }
        // pool waits per bucket: the busiest pool's share of samples that found a client waiting
        const poolT = new Map();
        for (const r of pools) {
            const k = `${r.t - (r.t % step)}\u0000${r.pool}`;
            const p = poolT.get(k) || { samples: 0, waiting: 0 };
            p.samples += +r.samples || 0; p.waiting += +r.waiting_samples || 0;
            poolT.set(k, p);
        }
        const waitAt = new Map();
        for (const [k, p] of poolT) {
            const t = +k.split('\u0000')[0];
            const v = p.samples ? round((p.waiting / p.samples) * 100) : 0;
            waitAt.set(t, Math.max(waitAt.get(t) ?? 0, v));
        }
        out.series = [...byT.keys()].sort((a, b) => a - b)
            .map(t => ({ t: iso(t), ...summarize(byT.get(t)), pool_waiting_pct: waitAt.has(t) ? waitAt.get(t) : null }));
    }
    return out;
}

// ── E3 ────────────────────────────────────────────────────────────────────────────────────────────

/** Group rows by `names`, summing `sums`, taking the max of `maxes`, merging histogram `hist`. */
function groupRows(rows, names, { sums = [], maxes = [], hist = 'duration' } = {}) {
    const groups = new Map();
    for (const r of rows) {
        const k = names.map(n => r[n]);
        const ks = JSON.stringify(k);
        let g = groups.get(ks);
        if (!g) {
            g = { k, h: H.create() };
            for (const m of sums) g[m] = 0;
            for (const m of maxes) g[m] = null;
            groups.set(ks, g);
        }
        for (const m of sums) g[m] += +r[m] || 0;
        for (const m of maxes) if (r[m] !== null && r[m] !== undefined && (g[m] === null || +r[m] > g[m])) g[m] = +r[m];
        if (hist) { const h = histOf(r, hist); if (h) H.merge(g.h, h); }
    }
    return [...groups.values()].map(g => {
        const o = {};
        names.forEach((n, i) => { o[n] = g.k[i]; });
        for (const m of sums) o[m] = round(g[m]);
        for (const m of maxes) o[m] = g[m];
        if (hist) Object.assign(o, { p50: round(H.percentile(g.h, 0.5)), p95: round(H.percentile(g.h, 0.95)), max: round(g.h.max), hist_sum: g.h.sum, hist_count: g.h.count });
        return o;
    });
}

const SORTS = { total: 'total_ms', calls: 'calls', p95: 'p95', rows: 'rows' };
const take = (list, by, limit) => {
    const f = SORTS[by] || by;
    list.sort((a, b) => (+b[f] || 0) - (+a[f] || 0));
    return list.slice(0, Math.max(1, Math.min(1000, +limit || 50)));
};
const strip = (o) => { delete o.hist_sum; delete o.hist_count; return o; };

async function topQueries(db, { from, to, by = 'total', dbName = null, limit = 50, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = [], params = [];
    if (dbName) { where.push('db = ?'); params.push(dbName); }
    const { rows } = await rowsOf(db, 'db_metrics', { from, to, where, params, now });
    const list = groupRows(rows, ['db', 'fingerprint', 'op'], { sums: ['calls', 'errors', 'rows', 'total_ms', 'slow'] })
        .map(o => strip({ ...o, mean_ms: o.calls ? round(o.total_ms / o.calls) : null }));
    return take(list, by, limit);
}

/** One query shape's callers (db_metrics' `caller`), by total time: calls, errors, rows, total, mean and p95 each.
 *  Rows from before the caller was recorded come back as caller null. */
async function queryCallers(db, { from, to, fingerprint, dbName = null, by = 'total', limit = 20, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = ['fingerprint = ?'], params = [fingerprint];
    if (dbName) { where.push('db = ?'); params.push(dbName); }
    const { rows } = await rowsOf(db, 'db_metrics', { from, to, where, params, now });
    const list = groupRows(rows, ['caller'], { sums: ['calls', 'errors', 'rows', 'total_ms', 'slow'] })
        .map(o => strip({ ...o, caller: o.caller ?? null, mean_ms: o.calls ? round(o.total_ms / o.calls) : null }));
    return take(list, by, limit);
}

async function topFalcor(db, { from, to, app = null, by = 'total', limit = 50, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = [], params = [];
    if (app !== null && app !== undefined) { where.push('app = ?'); params.push(app); }
    const { rows } = await rowsOf(db, 'falcor_metrics', { from, to, where, params, now });
    const list = groupRows(rows, ['app', 'method', 'route'], { sums: ['calls', 'errors', 'paths', 'returned'] })
        .map(o => strip({ ...o, total_ms: round(o.hist_sum), mean_ms: o.calls ? round(o.hist_sum / o.calls) : null,
            paths_per_call: o.calls ? round(o.paths / o.calls) : null }));
    return take(list, by, limit);
}

async function requestLoad(db, { from, to, app = null, limit = 50, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = [], params = [];
    if (app !== null && app !== undefined) { where.push('app = ?'); params.push(app); }
    const { rows } = await rowsOf(db, 'http_metrics', { from, to, where, params, now });
    const byQueries = groupRows(rows, ['app', 'kind', 'method', 'route'], { sums: ['requests', 'db_queries', 'db_ms'], hist: 'db_queries' });
    const byTime = new Map(groupRows(rows, ['app', 'kind', 'method', 'route'], { hist: 'duration' }).map(o => [JSON.stringify([o.app, o.kind, o.method, o.route]), o.hist_sum]));
    const list = byQueries.filter(o => o.db_queries > 0).map(o => {
        const totalMs = byTime.get(JSON.stringify([o.app, o.kind, o.method, o.route])) || 0;
        return {
            app: o.app, kind: o.kind, method: o.method, route: o.route, requests: o.requests,
            queries_per_request: o.requests ? round(o.db_queries / o.requests) : null,
            queries_p95: o.p95, queries_max: o.max,
            db_ms: o.db_ms, db_ms_per_request: o.requests ? round(o.db_ms / o.requests) : null,
            db_share: totalMs ? round(o.db_ms / totalMs) : null,
        };
    });
    list.sort((a, b) => (b.queries_p95 || 0) - (a.queries_p95 || 0) || (b.queries_per_request || 0) - (a.queries_per_request || 0));
    return list.slice(0, Math.max(1, Math.min(1000, +limit || 50)));
}

async function syncLoad(db, { from, to, app = null, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = [], params = [];
    if (app !== null && app !== undefined) { where.push('app = ?'); params.push(app); }
    const { rows } = await rowsOf(db, 'sync_metrics', { from, to, where, params, now });
    return take(groupRows(rows, ['app', 'op'], { sums: ['calls', 'changes', 'too_large'], maxes: ['changes_max', 'behind_max'] }).map(strip), 'calls', 1000);
}

async function slowSamples(db, { from, to, app = null, fingerprint = null, limit = 100 } = {}) {
    from = toMs(from); to = toMs(to);
    await T.ensureTables(db);
    const params = [iso(from), iso(to)];
    let sql = `SELECT ts, host, pid, db, fingerprint, op, ms, rows, app, kind, route, caller FROM ${T.tableOf(db, 'slow_queries')} WHERE ts >= $1 AND ts < $2`;
    if (app !== null && app !== undefined) { params.push(app); sql += ` AND app = $${params.length}`; }
    if (fingerprint) { params.push(fingerprint); sql += ` AND fingerprint = $${params.length}`; }
    sql += ` ORDER BY ms DESC LIMIT ${Math.max(1, Math.min(1000, +limit || 100))}`;
    const { rows } = await db.query(sql, params);
    return rows.map(r => ({ ...r, ms: +r.ms, rows: r.rows === null ? null : +r.rows, pid: +r.pid }));
}

async function pgStatements(db, { from, to, dbName = null, by = 'total', limit = 50, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = [], params = [];
    if (dbName) { where.push('db = ?'); params.push(dbName); }
    const { rows } = await rowsOf(db, 'pg_statements', { from, to, where, params, now });
    const list = groupRows(rows, ['db', 'queryid', 'query'], { sums: ['calls', 'total_ms', 'rows', 'shared_blks_hit', 'shared_blks_read', 'temp_blks_written'], hist: null })
        .map(o => ({ ...o, mean_ms: o.calls ? round(o.total_ms / o.calls) : null,
            cache_hit_pct: o.shared_blks_hit + o.shared_blks_read ? round((o.shared_blks_hit / (o.shared_blks_hit + o.shared_blks_read)) * 100) : null }));
    return take(list, by, limit);
}

// ── E4 ────────────────────────────────────────────────────────────────────────────────────────────

const SAMPLE_COLS = 'ts, host, pid, app, source, kind, fingerprint, release, type, message, stack, route, user_id, browser, client_ip, user_agent, referer, request';
const sampleRow = (r) => ({ ...r, pid: +r.pid, user_id: r.user_id === null || r.user_id === undefined ? null : +r.user_id });

/**
 * Error groups in a window, most frequent first: fingerprint, source, kind, count, first_seen / last_seen (the first
 * and last minute or hour it was counted), the releases it appeared in, and its latest sample (type, message, stack,
 * route) when one is still kept. By app, source or release when given.
 */
async function topErrors(db, { from, to, app = null, source = null, release = null, limit = 50, detail = false, now = Date.now() } = {}) {
    from = toMs(from); to = toMs(to);
    const where = [], params = [];
    if (app !== null && app !== undefined) { where.push('app = ?'); params.push(app); }
    if (source) { where.push('source = ?'); params.push(source); }
    if (release) { where.push('release = ?'); params.push(release); }
    const { rows } = await rowsOf(db, 'error_metrics', { from, to, where, params, now });
    const groups = new Map();
    for (const r of rows) {
        const ks = JSON.stringify([r.app, r.source, r.kind, r.fingerprint]);
        let g = groups.get(ks);
        if (!g) groups.set(ks, g = { app: r.app, source: r.source, kind: r.kind, fingerprint: r.fingerprint, count: 0, first: r.t, last: r.t, releases: new Set() });
        g.count += +r.count || 0;
        if (r.t < g.first) g.first = r.t;
        if (r.t > g.last) g.last = r.t;
        if (r.release) g.releases.add(r.release);
        (g.rows || (g.rows = [])).push(r);
    }
    const list = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, Math.max(1, Math.min(1000, +limit || 50)));
    const latest = new Map();
    if (list.length) {
        const fps = [...new Set(list.map(g => g.fingerprint))];
        const { rows: samples } = await db.query(
            `SELECT ${SAMPLE_COLS} FROM ${T.tableOf(db, 'error_samples')} WHERE ts >= $1 AND ts < $2 AND fingerprint IN (${fps.map((_, i) => `$${i + 3}`).join(', ')}) ORDER BY ts DESC`,
            [iso(from), iso(to), ...fps]);
        for (const r of samples) if (!latest.has(r.fingerprint)) latest.set(r.fingerprint, sampleRow(r));
    }
    // `detail` (the Ops page): each group's count per bucket over the window, and whether its fingerprint was counted
    // before the window began (in the raw or the hourly rows still kept), so a new bug can be told from an old one
    let before = null;
    if (detail && list.length) {
        const fps = [...new Set(list.map(g => g.fingerprint))];
        before = new Set();
        for (const [table, col] of [['error_metrics', 'minute'], ['error_metrics_hourly', 'hour']]) {
            try {
                const { rows: seen } = await db.query(
                    `SELECT DISTINCT fingerprint FROM ${T.tableOf(db, table)} WHERE ${col} < $1 AND fingerprint IN (${fps.map((_, i) => `$${i + 2}`).join(', ')})`,
                    [iso(from), ...fps]);
                for (const r of seen) before.add(r.fingerprint);
            } catch { /* the hourly table may not exist yet */ }
        }
    }
    const trendStep = to - from > 6 * HOUR ? HOUR : MINUTE;
    const trendFrom = from - (from % trendStep);
    const trendOf = (g) => {
        const counts = new Array(Math.max(1, Math.ceil((to - trendFrom) / trendStep))).fill(0);
        for (const r of g.rows) {
            const i = Math.floor((r.t - trendFrom) / trendStep);
            if (i >= 0 && i < counts.length) counts[i] += +r.count || 0;
        }
        return { from: iso(trendFrom), step_ms: trendStep, counts };
    };
    return list.map(g => {
        const s = latest.get(g.fingerprint);
        const o = { app: g.app, source: g.source, kind: g.kind, fingerprint: g.fingerprint, count: g.count,
            first_seen: iso(g.first), last_seen: iso(g.last), releases: [...g.releases].sort(),
            type: s ? s.type : null, message: s ? s.message : null, route: s ? s.route : null, stack: s ? s.stack : null };
        if (detail) Object.assign(o, { seen_before: before.has(g.fingerprint), trend: trendOf(g) });
        return o;
    });
}

/** One error group's kept samples, newest first. */
async function errorSamples(db, { from, to, fingerprint, limit = 50 } = {}) {
    from = toMs(from); to = toMs(to);
    await T.ensureTables(db);
    const { rows } = await db.query(
        `SELECT ${SAMPLE_COLS} FROM ${T.tableOf(db, 'error_samples')} WHERE ts >= $1 AND ts < $2 AND fingerprint = $3 ORDER BY ts DESC LIMIT ${Math.max(1, Math.min(1000, +limit || 50))}`,
        [iso(from), iso(to), String(fingerprint)]);
    return rows.map(sampleRow);
}

/** Every error sample in [from, to), newest first: what happened in a narrowed window. */
async function recentErrorSamples(db, { from, to, app = null, limit = 50 } = {}) {
    from = toMs(from); to = toMs(to);
    await T.ensureTables(db);
    const params = [iso(from), iso(to)];
    let sql = `SELECT ${SAMPLE_COLS} FROM ${T.tableOf(db, 'error_samples')} WHERE ts >= $1 AND ts < $2`;
    if (app !== null && app !== undefined) { sql += ' AND app = $3'; params.push(app); }
    sql += ` ORDER BY ts DESC LIMIT ${Math.max(1, Math.min(500, +limit || 50))}`;
    const { rows } = await db.query(sql, params);
    return rows.map(sampleRow);
}

module.exports = { recentErrorSamples, seriesStep, golden, saturation, rowsOf, topQueries, queryCallers, topFalcor, requestLoad, syncLoad, slowSamples, pgStatements,
    topErrors, errorSamples };
