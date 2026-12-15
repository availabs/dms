'use strict';
/**
 * Fixed-bucket histograms for the telemetry writer (planning/tasks/current/observability-e1-telemetry-foundation.md).
 *
 * Bounds are OpenTelemetry's default explicit bucket boundaries, in milliseconds. Bucket i counts values in
 * (BOUNDS[i-1], BOUNDS[i]]; the last bucket counts everything above the last bound. Two histograms with the same
 * bounds add bucket by bucket, which is what makes per-minute, per-process rows summable into any window.
 * Percentiles are estimated from the buckets at read time (as Prometheus and Datadog do), interpolating linearly
 * inside the bucket and clamping to the observed min and max.
 *
 * BOUNDS_V is stored beside every histogram (`bounds_v`), so the bounds can change later without mixing rows.
 */

const BOUNDS = [0, 5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 7500, 10000];
const BOUNDS_V = 1;
const N = BOUNDS.length + 1;

const create = () => ({ b: new Array(N).fill(0), sum: 0, count: 0, min: null, max: null });

/** Add one value. O(16) comparisons at most; no allocation. */
function add(h, v) {
    let i = 0;
    while (i < BOUNDS.length && v > BOUNDS[i]) i++;
    h.b[i]++;
    h.sum += v;
    h.count++;
    if (h.min === null || v < h.min) h.min = v;
    if (h.max === null || v > h.max) h.max = v;
}

/** Add histogram `src` into `dst` (same bounds). */
function merge(dst, src) {
    for (let i = 0; i < N; i++) dst.b[i] += +src.b[i] || 0;
    dst.sum += +src.sum || 0;
    dst.count += +src.count || 0;
    if (src.min !== null && src.min !== undefined && (dst.min === null || +src.min < dst.min)) dst.min = +src.min;
    if (src.max !== null && src.max !== undefined && (dst.max === null || +src.max > dst.max)) dst.max = +src.max;
    return dst;
}

/** Estimate the q-quantile (0..1). Returns null for an empty histogram. */
function percentile(h, q) {
    if (!h || !h.count) return null;
    const rank = q * h.count;
    let seen = 0;
    for (let i = 0; i < N; i++) {
        const c = +h.b[i] || 0;
        if (!c) continue;
        if (seen + c >= rank) {
            let lo = i === 0 ? (h.min ?? 0) : BOUNDS[i - 1];
            let hi = i < BOUNDS.length ? BOUNDS[i] : (h.max ?? BOUNDS[BOUNDS.length - 1]);
            if (h.min !== null && lo < h.min) lo = h.min;
            if (h.max !== null && hi > h.max) hi = h.max;
            const frac = c ? (rank - seen) / c : 0;
            return lo + (hi - lo) * Math.min(1, Math.max(0, frac));
        }
        seen += c;
    }
    return h.max;
}

module.exports = { BOUNDS, BOUNDS_V, N, create, add, merge, percentile };
