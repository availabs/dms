'use strict';
/**
 * The golden signals from telemetry rows (planning/tasks/current/observability-e2-server-health.md §4).
 *
 *   golden(db, { from, to, app?, kind?, route?, by })   → [{ …group, requests, rate_per_min, errors, error_rate,
 *                                                           refused, timeouts, aborted, bytes_out, p50, p95, p99, max }]
 *   saturation(db, { from, to, by? })                    → { processes: […], pools: […], series?: […] }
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

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const RAW_SPAN_MS = 48 * HOUR;
const RAW_KEEP_MS = 30 * 24 * HOUR;
const SAMPLE_MS = 10 * 1000;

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
        out.series = [...byT.keys()].sort((a, b) => a - b).map(t => ({ t: iso(t), ...summarize(byT.get(t)) }));
    }
    return out;
}

module.exports = { golden, saturation, rowsOf };
