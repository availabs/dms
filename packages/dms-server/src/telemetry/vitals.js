'use strict';
/**
 * Core Web Vitals from visitors' browsers (plat_observability E9,
 * planning/tasks/current/observability-e9-ops-dashboard-round-2.md): what a page load felt like, not what the server
 * took. The tracker (dms-template public/analytics.js) watches the browser's own performance entries, passively, and
 * sends one set per page load with the batch it sends when the page is hidden; the collector (routes/analytics) records
 * it here after the same drops as browser errors.
 *
 *   web_vitals   (aggregate)  app, page, device → loads; histograms lcp, inp, cls, ttfb
 *
 *  - page: the path with ids folded (numbers, uuids and long hex → `:id`), cut to 200 characters; the query and hash
 *    are never kept. device: desktop / mobile / tablet from the user agent.
 *  - lcp, inp, ttfb in ms; cls × 1000 (the histogram's bounds are ms: CLS 0.1 is stored as 100).
 *  - Read as the 75th percentile, Google's rule for a page passing: good LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1,
 *    TTFB ≤ 800 ms; poor over 4 s, 500 ms, 0.25, 1.8 s.
 */

const H = require('./histogram');
const T = require('./index');

const TABLE = 'web_vitals';
T.defineTable(TABLE, {
    kind: 'aggregate',
    key: ['app', 'page', 'device'],
    measures: ['loads'],
    histograms: ['lcp', 'inp', 'cls', 'ttfb'],
    retention: { raw: '30d', hourly: '1y' },
});

const LIMITS = {
    lcp: { good: 2500, poor: 4000 },
    inp: { good: 200, poor: 500 },
    cls: { good: 100, poor: 250 },      // × 1000
    ttfb: { good: 800, poor: 1800 },
};
const MAX = { lcp: 120000, inp: 60000, cls: 10000, ttfb: 120000 };

/** A path as a page key: ids folded, no query or hash. */
function pageOf(path) {
    let p = String(path || '/').split(/[?#]/)[0] || '/';
    p = p.split('/').map(s => (/^\d+$/.test(s) || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(s) || /^[0-9a-f]{16,}$/i.test(s) ? ':id' : s)).join('/');
    return p.slice(0, 200) || '/';
}

function deviceOf(userAgent) {
    const ua = String(userAgent || '');
    if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return 'tablet';
    if (/Mobi|iPhone|Android/i.test(ua)) return 'mobile';
    return 'desktop';
}

/** One page load's vitals ({ path, lcp, inp, cls, ttfb }, any missing). Whether anything was recorded. */
function record(v, { app, userAgent }) {
    if (!v || typeof v !== 'object' || !app) return false;
    const key = { app, page: pageOf(v.path), device: deviceOf(userAgent) };
    const vals = {};
    for (const k of ['lcp', 'inp', 'cls', 'ttfb']) {
        if (v[k] === null || v[k] === undefined || v[k] === '') continue;   // not measured: never a 0
        let n = +v[k];
        if (!Number.isFinite(n) || n < 0) continue;
        if (k === 'cls') n *= 1000;
        if (n > MAX[k]) continue;
        vals[k] = n;
    }
    if (!Object.keys(vals).length) return false;
    T.count(TABLE, key, { loads: 1 });
    for (const [k, n] of Object.entries(vals)) T.observe(TABLE, key, k, n);
    return true;
}

const verdict = (k, p75) => (p75 === null ? null : p75 <= LIMITS[k].good ? 'good' : p75 <= LIMITS[k].poor ? 'needs_work' : 'poor');
const r1 = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);

/** p75 of each vital, overall and per page (most loads first): { all, pages, devices }. */
async function report(db, { from, to, app = null, limit = 25, now = Date.now() } = {}) {
    const read = require('./read');
    const where = [], params = [];
    if (app) { where.push('app = ?'); params.push(app); }
    const { rows } = await read.rowsOf(db, TABLE, { from, to, where, params, now });
    const groups = new Map();
    const add = (key, r) => {
        let g = groups.get(key);
        if (!g) groups.set(key, g = { loads: 0, h: { lcp: H.create(), inp: H.create(), cls: H.create(), ttfb: H.create() } });
        g.loads += +r.loads || 0;
        for (const k of Object.keys(g.h)) {
            if (r[`${k}_count`] === null || r[`${k}_count`] === undefined) continue;
            H.merge(g.h[k], { b: T.parseBuckets(r[`${k}_buckets`]), sum: +r[`${k}_sum`] || 0, count: +r[`${k}_count`] || 0,
                min: r[`${k}_min`] === null ? null : +r[`${k}_min`], max: r[`${k}_max`] === null ? null : +r[`${k}_max`] });
        }
    };
    for (const r of rows) {
        add('all', r);
        add(`page\u0000${r.app}\u0000${r.page}`, r);
        add(`device\u0000${r.device}`, r);
    }
    const shape = (g) => {
        const o = { loads: g.loads };
        for (const k of ['lcp', 'inp', 'cls', 'ttfb']) {
            const p = g.h[k].count ? H.percentile(g.h[k], 0.75) : null;
            o[k] = k === 'cls' ? (p === null ? null : Math.round(p) / 1000) : r1(p);
            o[`${k}_n`] = g.h[k].count;
            o[`${k}_verdict`] = verdict(k, p);
        }
        return o;
    };
    const pages = [], devices = [];
    for (const [k, g] of groups) {
        const [kind, a, b] = k.split('\u0000');
        if (kind === 'page') pages.push({ app: a, page: b, ...shape(g) });
        else if (kind === 'device') devices.push({ device: a, ...shape(g) });
    }
    pages.sort((x, y) => y.loads - x.loads);
    devices.sort((x, y) => y.loads - x.loads);
    return { all: groups.has('all') ? shape(groups.get('all')) : null, pages: pages.slice(0, Math.max(1, Math.min(200, +limit || 25))), devices,
        limits: { lcp: LIMITS.lcp, inp: LIMITS.inp, cls: { good: 0.1, poor: 0.25 }, ttfb: LIMITS.ttfb } };
}

module.exports = { record, report, pageOf, deviceOf, LIMITS, TABLE };
