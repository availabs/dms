'use strict';
/**
 * Identified product events: what signed-in users do, per app (planning/tasks/current/observability-e5-product-events.md;
 * plat_observability E5; documentation/telemetry.md).
 *
 *   user_events          (aggregate, identified)  app, user_id, event, kind → count, per minute per process.
 *                        Kept DMS_TELEMETRY_USER_ID_DAYS (90); no hourly rollup (it would keep the ids a year).
 *   usage_daily          (anonymous, 1 y)  day × app × event × kind → events, distinct users
 *   active_users_daily   (anonymous, 1 y)  day × app → DAU, WAU, MAU, new users (not seen in the id period before)
 *   cohorts_weekly       (anonymous, 1 y)  cohort week × app × week offset (0–12) → users, cohort size
 *
 * EVENTS are named by the formats: a row write by the verbs its rule needs, joined with `+` (routes/auth judge.js
 * verbsFor: whoever writes, so an `<app> Admin`'s publish and an editor's are both `publish-page`, and a save that
 * edits and publishes is `edit-page+publish-page`), else by its op (`create`, `edit`, `delete`); `kind` is the row
 * kind, a label. One event per write.
 * The write guard notes them on the request (`note`, routes/auth assertDataWrite) and they are counted when the
 * write commits (`commit`, from appendChangeLog's / sync push's afterCommit): a rolled-back write isn't counted, and
 * neither is a row a cascade wrote. Three events that aren't row writes: `sign-in` (auth/handlers/auth.js login),
 * `session` (a token renewal, auth/handlers/auth.js auth: the client renews on each load, so readers count as active)
 * and `upload` (the DMS file upload route).
 *
 * The anonymous tables are written by the telemetry job (jobs.js), once per closed UTC day, while the ids still
 * exist: distinct users can't be added up afterwards. They are `append` tables to the writer (its retention, tenant
 * purge and backup exclusion), written here with plain SQL, one day at a time, idempotently.
 *
 * DMS_TELEMETRY_USAGE=off stops recording; DMS_TELEMETRY_USER_IDS=off blanks the user id (counts kept, users 0).
 */

const T = require('./index');

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const COHORT_WEEKS = 12;
const MAX_DAYS_PER_TICK = 31;

function idDays(env = process.env) {
    const n = Math.floor(+env.DMS_TELEMETRY_USER_ID_DAYS);
    return Number.isFinite(n) && n >= 1 ? n : 90;
}

const EVENTS = 'user_events';
T.defineTable(EVENTS, {
    kind: 'aggregate',
    key: ['app', { name: 'user_id', type: 'int' }, 'event', 'kind'],
    measures: ['count'],
    retention: { raw: `${idDays()}d` },
});
// The identify step (observability-design.md, owner 2026-12-15): which signed-in user an analytics session
// (public/analytics.js, `session_id` in the app's analytics table) belongs to, so the app's pageviews and UI events
// can be read per user. A `links: true` table: with DMS_TELEMETRY_USER_IDS=off it stores nothing at all. Kept for
// the id period, like every row holding a user id. Linked by the server from a verified token, never from an id the
// browser claims: at sign-in and at each token renewal, which send the tracker's session id.
const LINKS = 'session_links';
T.defineTable(LINKS, {
    kind: 'append',
    columns: ['app', 'session_id', { name: 'user_id', type: 'int' }],
    links: true,
    retention: { raw: `${idDays()}d` },
});
T.defineTable('usage_daily', {
    kind: 'append',
    columns: ['app', 'event', 'kind', { name: 'events', type: 'int' }, { name: 'users', type: 'int' }],
    retention: { raw: '1y' },
});
T.defineTable('active_users_daily', {
    kind: 'append',
    columns: ['app', { name: 'dau', type: 'int' }, { name: 'wau', type: 'int' }, { name: 'mau', type: 'int' },
        { name: 'new_users', type: 'int' }],
    retention: { raw: '1y' },
});
T.defineTable('cohorts_weekly', {
    kind: 'append',
    columns: ['app', { name: 'week_offset', type: 'int' }, { name: 'users', type: 'int' }, { name: 'cohort_size', type: 'int' }],
    retention: { raw: '1y' },
});

let enabled = true;
function configure(env = process.env) {
    const off = (v) => String(v ?? 'on').toLowerCase() === 'off';
    enabled = !off(env.DMS_TELEMETRY) && !off(env.DMS_TELEMETRY_USAGE);
}
configure();
/** Whether events are being recorded: the write guard works out a write's verbs only then (routes/auth). */
const on = () => enabled;

// ── recording ──────────────────────────────────────────────────────────────────────────────────────
/** Count one event now. Never throws. */
function record(app, userId, event, kind = '') {
    if (!enabled || !event) return;
    try {
        const id = userId === null || userId === undefined || userId === '' || !Number.isFinite(+userId) ? null : +userId;
        T.count(EVENTS, { app: app || '', user_id: id, event: String(event), kind: kind || '' }, { count: 1 });
    } catch { /* never breaks a request */ }
}

// One link per app, session and user per process per hour: a renewal on every page load would repeat it.
const linked = new Map();
const LINKED_MAX = 20000, HOUR = 60 * 60 * 1000;
const SESSION_RE = /^[\w-]{8,64}$/;
/** Link an analytics session to the user whose token was just verified. Never throws. */
function link(app, userId, sessionId) {
    if (!enabled || !app || typeof sessionId !== 'string' || !SESSION_RE.test(sessionId)) return;
    if (userId === null || userId === undefined || !Number.isFinite(+userId)) return;
    try {
        const k = `${app}\u0000${sessionId}\u0000${+userId}`, now = Date.now();
        if (now - (linked.get(k) || -Infinity) < HOUR) return;
        if (linked.size >= LINKED_MAX) linked.clear();
        linked.set(k, now);
        T.append(LINKS, { app, session_id: sessionId, user_id: +userId });
    } catch { /* never breaks a sign-in */ }
}

/**
 * A write the guard allowed: held on the request until it commits. Without a request (a script, the owner-delete
 * planner's own caller) it is counted now.
 */
function note(reqMeta, { app, userId, kind = '', op, needs }) {
    if (!enabled) return;
    // one event per write: the verbs it needed, joined (a publish also edits: `edit-page+publish-page`)
    const events = [needs && needs.length ? needs.join('+') : op];
    if (!reqMeta) { for (const e of events) record(app, userId, e, kind); return; }
    (reqMeta.usage || (reqMeta.usage = [])).push({ app, userId, kind, events });
}

/** The noted writes have committed: count them, once. */
function commit(reqMeta) {
    const list = reqMeta && reqMeta.usage;
    if (!list || !list.length) return;
    reqMeta.usage = [];
    for (const w of list) for (const e of w.events) record(w.app, w.userId, e, w.kind);
}

// ── daily totals (the telemetry job, under its lease) ──────────────────────────────────────────────
const iso = (ms) => new Date(ms).toISOString();
const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v));
const dayOf = (ms) => ms - (ms % DAY);
// ISO weeks start on Monday; 1970-01-01 was a Thursday
const weekOf = (ms) => { const d = dayOf(ms); return d - ((Math.floor(d / DAY) + 3) % 7) * DAY; };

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

/** Distinct users per app in [from, to). */
async function distinctUsers(db, from, to) {
    const { rows } = await db.query(
        `SELECT app, COUNT(DISTINCT user_id) AS n FROM ${T.tableOf(db, EVENTS)}
         WHERE minute >= $1 AND minute < $2 AND user_id IS NOT NULL GROUP BY app`, [iso(from), iso(to)]);
    return new Map(rows.map(r => [r.app, +r.n]));
}

/** One closed day's usage_daily and active_users_daily rows, replacing any written before. */
async function totalsForDay(db, d) {
    const ev = T.tableOf(db, EVENTS);
    const { rows: byEvent } = await db.query(
        `SELECT app, event, kind, SUM(count) AS events, COUNT(DISTINCT user_id) AS users FROM ${ev}
         WHERE minute >= $1 AND minute < $2 GROUP BY app, event, kind`, [iso(d), iso(d + DAY)]);
    const dau = await distinctUsers(db, d, d + DAY);
    const wau = await distinctUsers(db, d - 6 * DAY, d + DAY);
    const mau = await distinctUsers(db, d - 29 * DAY, d + DAY);
    // new: active that day, and not in any minute still kept before it
    const { rows: fresh } = await db.query(
        `SELECT a.app, COUNT(DISTINCT a.user_id) AS n FROM ${ev} a
         WHERE a.minute >= $1 AND a.minute < $2 AND a.user_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM ${ev} b WHERE b.app = a.app AND b.user_id = a.user_id AND b.minute < $1)
         GROUP BY a.app`, [iso(d), iso(d + DAY)]);
    const newUsers = new Map(fresh.map(r => [r.app, +r.n]));
    const apps = new Set([...byEvent.map(r => r.app), ...dau.keys()]);
    const usage = T.tableOf(db, 'usage_daily'), active = T.tableOf(db, 'active_users_daily');
    await db.withTransaction(async (tx) => {
        await tx.query(`DELETE FROM ${usage} WHERE ts = $1`, [iso(d)]);
        await tx.query(`DELETE FROM ${active} WHERE ts = $1`, [iso(d)]);
        for (const r of byEvent) {
            await tx.query(`INSERT INTO ${usage} (ts, host, pid, app, event, kind, events, users) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                [iso(d), T.HOST, T.PID, r.app, r.event, r.kind, +r.events || 0, +r.users || 0]);
        }
        for (const app of apps) {
            await tx.query(`INSERT INTO ${active} (ts, host, pid, app, dau, wau, mau, new_users) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                [iso(d), T.HOST, T.PID, app, dau.get(app) || 0, wau.get(app) || 0, mau.get(app) || 0, newUsers.get(app) || 0]);
        }
        await setState(tx, db, 'usage:day', iso(d));
    });
}

/**
 * Cohort rows for every week that starts inside the id period (older weeks keep what was last written): a user's
 * cohort is the week of their first minute still kept; offset k counts those active in week cohort + k.
 */
async function rebuildCohorts(db, today, keepMs) {
    const ev = T.tableOf(db, EVENTS);
    const dayExpr = db.type === 'postgres' ? `to_char(minute AT TIME ZONE 'UTC', 'YYYY-MM-DD')` : `substr(minute, 1, 10)`;
    const { rows } = await db.query(
        `SELECT app, user_id, ${dayExpr} AS day FROM ${ev} WHERE user_id IS NOT NULL AND minute < $1
         GROUP BY app, user_id, ${dayExpr}`, [iso(today)]);
    const users = new Map();      // app\0user → { first, weeks: Set }
    for (const r of rows) {
        const k = `${r.app}\u0000${r.user_id}`;
        const t = Date.parse(`${r.day}T00:00:00Z`);
        let u = users.get(k);
        if (!u) users.set(k, u = { app: r.app, first: t, weeks: new Set() });
        if (t < u.first) u.first = t;
        u.weeks.add(weekOf(t));
    }
    const from = weekOf(today - keepMs) + WEEK;   // the first week wholly inside the id period
    const cells = new Map();      // app\0cohort\0offset → users
    const sizes = new Map();      // app\0cohort → size
    for (const u of users.values()) {
        const cohort = weekOf(u.first);
        if (cohort < from) continue;
        sizes.set(`${u.app}\u0000${cohort}`, (sizes.get(`${u.app}\u0000${cohort}`) || 0) + 1);
        for (const w of u.weeks) {
            const k = Math.round((w - cohort) / WEEK);
            if (k < 0 || k > COHORT_WEEKS) continue;
            const key = `${u.app}\u0000${cohort}\u0000${k}`;
            cells.set(key, (cells.get(key) || 0) + 1);
        }
    }
    const tbl = T.tableOf(db, 'cohorts_weekly');
    await db.withTransaction(async (tx) => {
        await tx.query(`DELETE FROM ${tbl} WHERE ts >= $1`, [iso(from)]);
        for (const [key, size] of sizes) {
            const [app, cohort] = key.split('\u0000');
            for (let k = 0; k <= COHORT_WEEKS && +cohort + k * WEEK < today; k++) {
                await tx.query(`INSERT INTO ${tbl} (ts, host, pid, app, week_offset, users, cohort_size) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                    [iso(+cohort), T.HOST, T.PID, app, k, cells.get(`${app}\u0000${cohort}\u0000${k}`) || 0, size]);
            }
        }
    });
}

/** The job's step: every closed day not yet totalled (at most a month a tick), then the cohorts. */
async function dailyTotals(db, now = Date.now()) {
    const today = dayOf(now);
    let next;
    const last = await getState(db, 'usage:day');
    if (last) next = toMs(last) + DAY;
    else {
        const { rows } = await db.query(`SELECT MIN(minute) AS first_minute FROM ${T.tableOf(db, EVENTS)}`);
        if (!rows[0] || rows[0].first_minute === null || rows[0].first_minute === undefined) return { days: 0 };
        next = dayOf(toMs(rows[0].first_minute));
    }
    let days = 0;
    for (let d = next; d + DAY <= today && days < MAX_DAYS_PER_TICK; d += DAY, days++) await totalsForDay(db, d);
    if (days) await rebuildCohorts(db, today, idDays() * DAY);
    return { days };
}

// ── reads ──────────────────────────────────────────────────────────────────────────────────────────
/**
 * One app's usage in [from, to): `active` (per day), `events` (per event over the window: events summed; users
 * distinct when the window is inside the id period, else null), `cohorts`, and with `names` (all-sites) `users`:
 * the most active users over the window with their email (`emailOf(ids)` → Map). Only closed days are in `active`.
 */
async function report(db, { app, from, to, now = Date.now(), emailOf = null, limit = 50 }) {
    from = toMs(from); to = toMs(to);
    await T.ensureTables(db);
    const q = async (tbl, cols, order) => (await db.query(
        `SELECT ${cols} FROM ${T.tableOf(db, tbl)} WHERE app = $1 AND ts >= $2 AND ts < $3 ORDER BY ${order}`, [app, iso(from), iso(to)])).rows;
    const active = (await q('active_users_daily', 'ts, dau, wau, mau, new_users', 'ts'))
        .map(r => ({ day: iso(toMs(r.ts)).slice(0, 10), dau: +r.dau, wau: +r.wau, mau: +r.mau, new_users: +r.new_users }));
    const daily = await q('usage_daily', 'event, kind, events', 'ts');
    const byEvent = new Map();
    for (const r of daily) {
        const k = `${r.event}\u0000${r.kind}`;
        byEvent.set(k, { event: r.event, kind: r.kind, events: (byEvent.get(k)?.events || 0) + (+r.events || 0), users: null });
    }
    const inIdPeriod = from >= now - idDays() * DAY;
    const ev = T.tableOf(db, EVENTS);
    if (inIdPeriod) {
        const { rows } = await db.query(
            `SELECT event, kind, SUM(count) AS events, COUNT(DISTINCT user_id) AS users FROM ${ev}
             WHERE app = $1 AND minute >= $2 AND minute < $3 GROUP BY event, kind`, [app, iso(from), iso(to)]);
        for (const r of rows) byEvent.set(`${r.event}\u0000${r.kind}`, { event: r.event, kind: r.kind, events: +r.events || 0, users: +r.users || 0 });
    }
    const events = [...byEvent.values()].sort((a, b) => b.events - a.events);
    const cohorts = (await db.query(
        `SELECT ts, week_offset, users, cohort_size FROM ${T.tableOf(db, 'cohorts_weekly')} WHERE app = $1 AND ts >= $2 AND ts < $3 ORDER BY ts, week_offset`,
        [app, iso(weekOf(from)), iso(to)])).rows
        .map(r => ({ week: iso(toMs(r.ts)).slice(0, 10), offset: +r.week_offset, users: +r.users, size: +r.cohort_size }));
    // `live`: distinct people so far today (UTC), and in the last 7 and 30 days, from the raw rows; days not closed yet
    // aren't in `active`. Only while those windows are inside the id period.
    const live = {};
    for (const [name, since] of [['today', Math.floor(now / DAY) * DAY], ['week', now - 7 * DAY], ['month', now - 30 * DAY]]) {
        if (since < now - idDays() * DAY) { live[name] = null; continue; }
        const { rows } = await db.query(`SELECT COUNT(DISTINCT user_id) AS n FROM ${ev} WHERE app = $1 AND minute >= $2 AND user_id IS NOT NULL`,
            [app, iso(since)]);
        live[name] = +rows[0].n || 0;
    }
    const out = { app, from: iso(from), to: iso(to), live, active, events, cohorts };
    if (emailOf && inIdPeriod) {
        const { rows } = await db.query(
            `SELECT user_id, SUM(count) AS events, COUNT(DISTINCT event) AS kinds, MAX(minute) AS last_minute FROM ${ev}
             WHERE app = $1 AND minute >= $2 AND minute < $3 AND user_id IS NOT NULL GROUP BY user_id ORDER BY SUM(count) DESC LIMIT ${Math.max(1, Math.min(500, +limit || 50))}`,
            [app, iso(from), iso(to)]);
        const emails = rows.length ? await emailOf(rows.map(r => +r.user_id)) : new Map();
        out.users = rows.map(r => ({ user_id: +r.user_id, email: emails.get(+r.user_id) || null, events: +r.events,
            distinct_events: +r.kinds, last_seen: iso(toMs(r.last_minute)) }));
    }
    return out;
}

/** Emails of user ids, from the auth database. */
async function emailsFromAuth(authDb, ids) {
    if (!ids.length) return new Map();
    const { rows } = await authDb.query(`SELECT id, email FROM users WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(', ')})`, ids);
    return new Map(rows.map(r => [+r.id, r.email]));
}

function _reset({ env = null } = {}) { configure(env || process.env); linked.clear(); }

module.exports = { record, link, on, note, commit, dailyTotals, report, emailsFromAuth, idDays, weekOf, configure, EVENTS, LINKS, _reset };
