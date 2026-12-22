'use strict';
/**
 * Service-level objectives over http_metrics (plat_observability E9,
 * planning/tasks/current/observability-e9-ops-dashboard-round-2.md).
 *
 * An objective, per app or `*` for every app together: "`target` of requests succeed within `latency_ms`, over 30
 * days". A request counts against it when it is a server error (5xx) or slower than `latency_ms`; only the kinds that
 * are answered by code (api, graph, sync, ssr) count, as for the latency alert, never static files. `latency_ms` is one
 * of the histogram's bounds (histogram.js BOUNDS from 250 ms), so "slower than" is an exact count of buckets, not an
 * estimate. A slow 5xx is counted once.
 *
 *  - Stored in job_state as `slo:<app>` = { target, latency_ms }. Set from the Ops page (all-sites).
 *  - report(db): each objective over 30 days: requests, bad, availability, error budget used, each day's numbers, and
 *    the burn rates the alerts use.
 *  - burns(db, objectives): burn rates over 5 min, 30 min, 1 h and 6 h. A burn rate is the share of bad requests
 *    divided by the share the objective allows: 1 spends the budget in exactly 30 days, 14.4 spends 2% of it in an
 *    hour. The alert (alerts.js) fires on the Google SRE workbook's two pairs: 1 h and 5 min both over 14.4 (fast), or
 *    6 h and 30 min both over 6 (slow); a pair needs its short window too, so it resolves soon after the burning stops.
 *
 * Reads take the hourly rollup for closed hours and the minute rows for the last hour or two, so a 30-day report is
 * ~720 rows per route, and the per-minute alert check reads 6 hours the same way.
 */

const H = require('./histogram');
const T = require('./index');
require('./http');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WINDOW_DAYS = 30;
const KINDS = ['api', 'graph', 'sync', 'ssr'];
const LATENCY_CHOICES = H.BOUNDS.filter(b => b >= 250);
const FAST = 14.4, SLOW = 6;
const APP_RE = /^(\*|[A-Za-z0-9_.-]{1,200})$/;

const iso = (ms) => new Date(ms).toISOString();
const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v));
const stateTable = (db) => T.tableOf(db, 'job_state');

/** The objectives: [{ app, target, latency_ms, by, updated }]. */
async function list(db) {
    await T.ensureTables(db);
    const { rows } = await db.query(`SELECT name, value, updated_at FROM ${stateTable(db)} WHERE name LIKE 'slo:%'`);
    const out = [];
    for (const r of rows) {
        try {
            const v = JSON.parse(r.value);
            if (v && v.target) out.push({ app: r.name.slice(4), target: +v.target, latency_ms: +v.latency_ms, by: v.by || null, updated: iso(toMs(r.updated_at)) });
        } catch { /* skip a bad row */ }
    }
    return out.sort((a, b) => (a.app === '*' ? -1 : b.app === '*' ? 1 : a.app.localeCompare(b.app)));
}

/** Check an objective from a request: { app, target, latency_ms } or { error }. */
function validate({ app, target, latency_ms }) {
    if (typeof app !== 'string' || !APP_RE.test(app)) return { error: 'app must be an app name, or * for every app' };
    const tg = +target;
    if (!(tg >= 0.5 && tg < 1)) return { error: 'target must be between 0.5 and 1 (e.g. 0.995)' };
    const lat = +latency_ms;
    if (!LATENCY_CHOICES.includes(lat)) return { error: `latency_ms must be one of ${LATENCY_CHOICES.join(', ')}` };
    return { app, target: Math.round(tg * 100000) / 100000, latency_ms: lat };
}

async function set(db, input, { by = null, now = Date.now() } = {}) {
    const v = validate(input || {});
    if (v.error) return v;
    await T.ensureTables(db);
    await db.query(
        `INSERT INTO ${stateTable(db)} (name, value, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
        [`slo:${v.app}`, JSON.stringify({ target: v.target, latency_ms: v.latency_ms, by }), iso(now)]);
    return { ok: true, slo: v };
}

async function remove(db, app) {
    if (typeof app !== 'string' || !APP_RE.test(app)) return { error: 'app must be an app name, or *' };
    await T.ensureTables(db);
    await db.query(`DELETE FROM ${stateTable(db)} WHERE name = $1`, [`slo:${app}`]);
    return { ok: true };
}

/**
 * http_metrics rows for [from, to): the hourly rollup up to the rollup's mark (never later than the hour before the
 * last full hour, so the last hour always comes from minute rows), minute rows after it. Only the columns the
 * objectives need, only the counted kinds.
 */
async function rowsFor(db, from, to, now) {
    await T.ensureTables(db);
    let mark = null;
    try {
        const { rows } = await db.query(`SELECT value FROM ${stateTable(db)} WHERE name = $1`, ['rollup:http_metrics']);
        mark = rows.length && rows[0].value ? Date.parse(rows[0].value) : null;
    } catch { mark = null; }
    const lastHour = now - HOUR - ((now - HOUR) % HOUR);
    const split = Math.max(from, Math.min(to, mark ?? from, lastHour));
    const kinds = KINDS.map((_, i) => `$${i + 3}`).join(', ');
    const cols = 'app, requests, errors, duration_buckets, duration_count';
    const out = [];
    const take = async (table, col, a, b) => {
        if (a >= b) return;
        const { rows } = await db.query(`SELECT ${col} AS t, ${cols} FROM ${table} WHERE ${col} >= $1 AND ${col} < $2 AND kind IN (${kinds})`,
            [iso(a), iso(b), ...KINDS]);
        for (const r of rows) out.push({ t: toMs(r.t), app: r.app, requests: +r.requests || 0, errors: +r.errors || 0,
            b: r.duration_count === null || r.duration_count === undefined ? null : T.parseBuckets(r.duration_buckets) });
    };
    await take(T.tableOf(db, 'http_metrics_hourly'), 'hour', from, split);
    await take(T.tableOf(db, 'http_metrics'), 'minute', split, to);
    return out;
}

/** One row's bad requests under an objective: 5xx plus those slower than its latency, never more than the row. */
function badOf(r, latency) {
    let slow = 0;
    if (r.b) {
        const idx = H.BOUNDS.indexOf(latency);
        for (let i = idx + 1; i < r.b.length; i++) slow += +r.b[i] || 0;
    }
    return Math.min(r.requests, r.errors + slow);
}
const appliesTo = (slo, r) => slo.app === '*' || r.app === slo.app;
const burn = (total, bad, target) => (total ? (bad / total) / (1 - target) : null);
const round = (v, d = 2) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);

/** Burn rates of each objective: [{ app, requests_1h, burn_5m, burn_30m, burn_1h, burn_6h, fast, slow }]. */
async function burns(db, objectives, { now = Date.now() } = {}) {
    if (!objectives.length) return [];
    const to = now - (now % MINUTE);
    const rows = await rowsFor(db, to - 6 * HOUR, to, now);
    return objectives.map(slo => {
        const w = { '5m': [0, 0], '30m': [0, 0], '1h': [0, 0], '6h': [0, 0] };
        const spans = { '5m': 5 * MINUTE, '30m': 30 * MINUTE, '1h': HOUR, '6h': 6 * HOUR };
        for (const r of rows) {
            if (!appliesTo(slo, r)) continue;
            const bad = badOf(r, slo.latency_ms);
            for (const k of Object.keys(w)) if (r.t >= to - spans[k]) { w[k][0] += r.requests; w[k][1] += bad; }
        }
        const b = Object.fromEntries(Object.entries(w).map(([k, [n, bad]]) => [k, burn(n, bad, slo.target)]));
        return {
            app: slo.app, target: slo.target, latency_ms: slo.latency_ms, requests_1h: w['1h'][0], bad_1h: w['1h'][1],
            burn_5m: round(b['5m']), burn_30m: round(b['30m']), burn_1h: round(b['1h']), burn_6h: round(b['6h']),
            fast: b['1h'] !== null && b['5m'] !== null && b['1h'] > FAST && b['5m'] > FAST,
            slow: b['6h'] !== null && b['30m'] !== null && b['6h'] > SLOW && b['30m'] > SLOW,
        };
    });
}

/** Each objective over 30 days, with its days and burn rates. */
async function report(db, { now = Date.now() } = {}) {
    const objectives = await list(db);
    if (!objectives.length) return { objectives: [], latency_choices: LATENCY_CHOICES, window_days: WINDOW_DAYS };
    const to = now - (now % MINUTE);
    const from = to - WINDOW_DAYS * DAY;
    const rows = await rowsFor(db, from, to, now);
    const rates = await burns(db, objectives, { now });
    const dayStart = from - (from % DAY);
    const out = objectives.map((slo, i) => {
        let total = 0, bad = 0;
        const days = new Map();
        for (const r of rows) {
            if (!appliesTo(slo, r)) continue;
            const b = badOf(r, slo.latency_ms);
            total += r.requests; bad += b;
            const d = r.t - ((r.t - dayStart) % DAY);
            const cur = days.get(d) || { requests: 0, bad: 0 };
            cur.requests += r.requests; cur.bad += b;
            days.set(d, cur);
        }
        const allowed = (1 - slo.target) * total;
        return {
            ...slo, requests: total, bad,
            availability: total ? round(1 - bad / total, 6) : null,
            budget_used_pct: allowed ? round((bad / allowed) * 100, 1) : (bad ? 100 : 0),
            days: [...days.entries()].sort((a, b) => a[0] - b[0]).map(([d, v]) => ({ day: iso(d), ...v })),
            ...rates[i],
        };
    });
    return { objectives: out, latency_choices: LATENCY_CHOICES, window_days: WINDOW_DAYS, from: iso(from), to: iso(to) };
}

module.exports = { list, set, remove, validate, report, burns, badOf, LATENCY_CHOICES, KINDS, FAST, SLOW };
