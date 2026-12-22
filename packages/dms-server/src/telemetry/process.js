'use strict';
/**
 * USE per process: a 10-second sampler of this dms-server process's saturation, through the telemetry writer
 * (planning/tasks/current/observability-e2-server-health.md §3).
 *
 *  - CPU: process.cpuUsage() deltas, ms of user and system time per minute.
 *  - Memory: RSS, heap used / total, external (max of the minute's samples, MB).
 *  - Event-loop delay: monitorEventLoopDelay, p99 and max per sample (minus its 100 ms timer interval, so an idle
 *    loop reads ~0), then reset. 100 ms, not Node's usual 10: at 10 ms the monitor's own wake-ups cost ~6 ms of CPU a
 *    second (0.6% of a core, measured on the real-data rig; 100 ms costs ~0.7 ms a second). A stall still reads to
 *    the nanosecond; there are just 10 readings a second, plenty for the 50 / 100 ms thresholds (E2 §6). Node's saturation signal: over ~100 ms, every request waits behind the work in progress.
 *  - GC: a PerformanceObserver on `gc` entries (count, ms, major collections).
 *  - Handles: process.getActiveResourcesInfo().length.
 *  - Sync: routes/sync/ws.js stats() (WebSocket clients, rooms, broadcasts since the last sample).
 *  - Pools: db/index.js listPools(): each open Postgres pool's total, idle and waiting clients.
 *
 * One sample costs microseconds; the timer is unref'd. DMS_TELEMETRY_PROCESS=off (or DMS_TELEMETRY=off) stops it.
 */

const { monitorEventLoopDelay, PerformanceObserver, constants: perfConstants } = require('perf_hooks');
const T = require('./index');

const SAMPLE_MS = 10 * 1000;
const MB = 1048576;
const LOOP_RESOLUTION_MS = 100;  // monitorEventLoopDelay's readings include its own timer interval: subtracted
// When this process started (ms): a container's host name and pid can repeat across restarts, so E8's restart
// alert tells processes apart by this.
const STARTED_MS = Math.round(Date.now() - process.uptime() * 1000);

T.defineTable('process_metrics', {
    kind: 'aggregate',
    key: [],
    measures: [
        'samples', { name: 'cpu_user_ms', type: 'real' }, { name: 'cpu_system_ms', type: 'real' }, 'gc_count', 'gc_major_count',
        { name: 'gc_ms', type: 'real' },
        { name: 'rss_mb', type: 'real', agg: 'max' }, { name: 'heap_used_mb', type: 'real', agg: 'max' },
        { name: 'heap_total_mb', type: 'real', agg: 'max' }, { name: 'heap_limit_mb', type: 'real', agg: 'max' },
        { name: 'external_mb', type: 'real', agg: 'max' },
        { name: 'loop_p99_ms', type: 'real', agg: 'max' }, { name: 'loop_max_ms', type: 'real', agg: 'max' },
        { name: 'active_handles', agg: 'max' }, { name: 'started_ms', agg: 'max' },
        { name: 'ws_clients', agg: 'max' }, { name: 'sync_rooms', agg: 'max' }, 'ws_broadcasts', { name: 'ws_broadcast_kb', type: 'real' },
        // the dataset result cache (routes/uda/resultCache.js), deltas since the last sample (E3)
        'uda_cache_queries', 'uda_cache_hits', 'uda_cache_misses', 'uda_cache_evictions',
    ],
    retention: { raw: '30d', hourly: '1y' },
});

T.defineTable('pool_metrics', {
    kind: 'aggregate',
    key: ['pool'],
    measures: ['samples', { name: 'total', agg: 'max' }, { name: 'idle_min', agg: 'min' },
        { name: 'waiting', agg: 'max' }, 'waiting_samples'],
    retention: { raw: '30d', hourly: '1y' },
});

let timer = null;
let loop = null;
let gcObs = null;
let prevCpu = null;
let gc = { count: 0, major: 0, ms: 0 };
let heapLimitMb = null;

// injectable for tests
let sources = {
    ws: () => { try { return require('../routes/sync/ws').stats(); } catch { return null; } },
    pools: () => { try { return require('../db').listPools(); } catch { return []; } },
    udaCache: () => { try { return require('../routes/uda/resultCache').resultCache().stats(); } catch { return null; } },
};
let prevUda = null;

function sample() {
    try {
        const cpu = process.cpuUsage(prevCpu || undefined);
        const first = !prevCpu;
        prevCpu = process.cpuUsage();
        const mem = process.memoryUsage();
        if (heapLimitMb === null) {
            try { heapLimitMb = require('v8').getHeapStatistics().heap_size_limit / MB; } catch { heapLimitMb = 0; }
        }
        const m = {
            samples: 1, started_ms: STARTED_MS,
            cpu_user_ms: first ? 0 : cpu.user / 1000,
            cpu_system_ms: first ? 0 : cpu.system / 1000,
            gc_count: gc.count, gc_major_count: gc.major, gc_ms: gc.ms,
            rss_mb: mem.rss / MB, heap_used_mb: mem.heapUsed / MB, heap_total_mb: mem.heapTotal / MB,
            heap_limit_mb: heapLimitMb, external_mb: mem.external / MB,
            active_handles: typeof process.getActiveResourcesInfo === 'function' ? process.getActiveResourcesInfo().length : 0,
        };
        gc = { count: 0, major: 0, ms: 0 };
        if (loop) {
            m.loop_p99_ms = Math.max(0, loop.percentile(99) / 1e6 - LOOP_RESOLUTION_MS);
            m.loop_max_ms = Math.max(0, loop.max / 1e6 - LOOP_RESOLUTION_MS);
            loop.reset();
        }
        const ws = sources.ws();
        if (ws) Object.assign(m, { ws_clients: ws.clients, sync_rooms: ws.rooms, ws_broadcasts: ws.broadcasts, ws_broadcast_kb: ws.broadcastKB });
        const uda = sources.udaCache();
        if (uda && uda.mode !== 'off') {
            const d = (k) => Math.max(0, (+uda[k] || 0) - (prevUda ? +prevUda[k] || 0 : 0));
            Object.assign(m, { uda_cache_queries: d('queries'), uda_cache_hits: d('hits'), uda_cache_misses: d('misses'), uda_cache_evictions: d('evictions') });
            prevUda = { queries: uda.queries, hits: uda.hits, misses: uda.misses, evictions: uda.evictions };
        }
        T.count('process_metrics', {}, m);
        for (const p of sources.pools() || []) {
            const waiting = +p.waiting || 0;
            T.count('pool_metrics', { pool: p.name }, {
                samples: 1, total: +p.total || 0, idle_min: +p.idle || 0, waiting, waiting_samples: waiting > 0 ? 1 : 0,
            });
        }
    } catch { /* never breaks the server */ }
}

function start(env = process.env) {
    if (timer) return;
    const off = (v) => String(v ?? 'on').toLowerCase() === 'off';
    if (off(env.DMS_TELEMETRY) || off(env.DMS_TELEMETRY_PROCESS)) return;
    try { loop = monitorEventLoopDelay({ resolution: LOOP_RESOLUTION_MS }); loop.enable(); } catch { loop = null; }
    try {
        gcObs = new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
                gc.count++;
                gc.ms += e.duration;
                const kind = e.detail ? e.detail.kind : e.kind;
                if (kind === perfConstants.NODE_PERFORMANCE_GC_MAJOR) gc.major++;
            }
        });
        gcObs.observe({ entryTypes: ['gc'] });
    } catch { gcObs = null; }
    prevCpu = null;
    sample();
    timer = setInterval(sample, SAMPLE_MS);
    if (timer.unref) timer.unref();
}

function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (loop) { loop.disable(); loop = null; }
    if (gcObs) { gcObs.disconnect(); gcObs = null; }
}

// tests
function _setSources(s) { sources = { ...sources, ...s }; }

module.exports = { start, stop, sample, _setSources, SAMPLE_MS, STARTED_MS };
