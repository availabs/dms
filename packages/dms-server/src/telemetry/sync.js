'use strict';
/**
 * Sync payloads (planning/tasks/current/observability-e3-inefficiencies.md §5; documentation/telemetry.md):
 * routes/sync/sync.js calls record() where /sync/bootstrap, /sync/delta and /sync/push answer.
 *
 *   changes      items (bootstrap), changes (delta, or the count a tooLarge delta refused), 1 (push)
 *   too_large    deltas answered `tooLarge` (past maxChanges)
 *   behind_max   the most revisions a delta's `since` was behind the current revision that minute
 */

const T = require('./index');

const TABLE = 'sync_metrics';
T.defineTable(TABLE, {
    kind: 'aggregate',
    key: ['app', 'op'],
    measures: ['calls', 'changes', { name: 'changes_max', agg: 'max' }, 'too_large', { name: 'behind_max', agg: 'max' }],
    histograms: ['duration'],
    retention: { raw: '30d', hourly: '1y' },
});

/** op: 'bootstrap' | 'delta' | 'push'. Never throws. */
function record(app, op, { changes = 0, tooLarge = false, behind = null, ms = 0 } = {}) {
    try {
        const key = { app: app ? String(app) : '', op };
        const m = { calls: 1, changes: +changes || 0, changes_max: +changes || 0, too_large: tooLarge ? 1 : 0 };
        if (behind !== null && Number.isFinite(+behind)) m.behind_max = Math.max(0, +behind);
        T.count(TABLE, key, m);
        T.observe(TABLE, key, 'duration', +ms || 0);
    } catch { /* telemetry never breaks a sync call */ }
}

module.exports = { record, TABLE };
