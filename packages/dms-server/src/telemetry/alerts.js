'use strict';
/**
 * Alerts by email on the telemetry E2–E4 write (planning/tasks/current/observability-e8-alerts.md; plat_observability
 * E8, NYS ITS #11 for the MitigateNY remediation).
 *
 *  - A timer every minute, 20 s past the boundary (the closed minute is flushed by then), unref'd. It reads the
 *    DATABASE, so with several processes on one Postgres the numbers cover all of them; one process sends, the holder
 *    of the `alerts:runner` lease in job_state.
 *  - Conditions over the last 5 closed minutes: `error_rate`, `latency`, `loop:<host>:<pid>`, `heap:<host>:<pid>`,
 *    `pool:<name>`. Each sends when it fires and when it resolves; firing again within the cool-down of its last
 *    "firing" email is the same incident flapping and waits (sent once the cool-down ends, if still firing).
 *  - Events, sent once: `restart:<host>:<started_ms>` (a process started where the one before it stopped without a
 *    clean shutdown: no `stopped:` marker, which `markStopped()` writes on SIGTERM) and `new_error:<fingerprint>` (an
 *    error group seen in the window and never in the 90 days before).
 *  - All of one tick's changes go in one email; at most DMS_ALERT_MAX_PER_HOUR an hour. The state (`alert:<key>`) is
 *    written only after a send succeeds, so a failed or held send is recomputed and retried the next tick.
 *  - Recipients: DMS_ALERT_EMAILS (comma list). Off when it's empty, when SMTP isn't configured, or DMS_ALERTS=off.
 *  - The mail carries route templates, app names, host names and scrubbed error messages: no stacks, no user ids.
 *
 * The server being down can't be alerted from inside it: the external uptime monitor on /_dms/health (E7) covers that.
 *
 * E9 (observability-e9-ops-dashboard-round-2.md) adds:
 *  - `slo:<app>`: an objective (slo.js) burning its error budget, on the SRE workbook's pairs (1 h and 5 min over 14.4,
 *    or 6 h and 30 min over 6); with at least DMS_ALERT_MIN_REQUESTS requests in the hour.
 *  - `failed_logins`: more than DMS_ALERT_FAILED_LOGINS (30) failed sign-ins in the 5 minutes (security.js), with the
 *    busiest addresses; `task_queue:<db>`: a DAMA task waiting longer than DMS_ALERT_TASK_QUEUED (30m).
 *  - Events: `task_stuck:<db>:<id>` (running longer than DMS_ALERT_TASK_STUCK, 6h), `task_failed:<db>:<id>` (folded
 *    like new errors past 10), `schedule_missed:<db>:<id>:<due>` (DMS_ALERT_SCHEDULE_LATE, 15m) (damaTasks.js).
 *  - Silences: `silence:<key>` in job_state until a time; a silenced alert's changes are still recorded, not emailed.
 *    Acknowledgement: the person and time on the alert's state, until it resolves or fires again.
 *  - History: every change (firing, resolved, new; silenced or not) appended to `alert_events` (kept a year).
 *  - What to do: one line per kind of alert (RUNBOOK), in the email and on the Ops page; DMS_ALERT_RUNBOOK_URL, when
 *    set, is linked after it.
 */

const os = require('os');
const H = require('./histogram');
const T = require('./index');
const read = require('./read');
const proc = require('./process');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WINDOW_MIN = 5;
const TICK_OFFSET_MS = 20 * 1000;
const LEASE_MS = 90 * 1000;          // renewed each minute; a killed holder delays the next sender by ≤ 90 s
const RESTART_LOOKBACK_MS = DAY;
const NEW_ERROR_LOOKBACK_MS = 90 * DAY;
const EVENT_KEEP_MS = 7 * DAY;
const LATENCY_KINDS = new Set(['api', 'graph', 'sync', 'ssr']);
const MAX_NEW_ERRORS = 10;
const TOP = 5;

T.defineTable('alert_events', {
    kind: 'append',
    columns: ['key', 'change', 'title', { name: 'silenced', type: 'int' }],
    retention: { raw: '365d' },
});

// What to do first, by kind of alert: the key up to its first ':'. Shown in the email and on the Ops page.
const RUNBOOK = {
    error_rate: 'Open Ops → What is breaking? for the error groups in the window; a new group after a release points at the deploy (Ops → the release markers). Roll back if the release is the cause.',
    latency: 'Ops → Where is the time going?: the routes by total time and the slow queries. A slow query shape is in Database queries; a busy pool shows as DB pool waits.',
    loop: 'The event loop is blocked: a long synchronous job (a big JSON parse, a sync file read, a large export). Ops → Processes names the process; its slow routes are in Routes. Restart it if it stays blocked.',
    heap: 'Memory near the limit: a restart frees it, but find the growth first (Processes, over 7 days). Raise --max-old-space-size only if the load grew, not if memory only climbs.',
    pool: 'Requests wait for a database connection: look for long queries holding them (Database queries, as Postgres sees them) before raising the pool size.',
    restart: 'The process stopped without a clean shutdown: check the host log for an out-of-memory kill or a crash around that time, and Ops → What is breaking? for uncaught errors.',
    new_error: 'A new error group: open it in Ops → What is breaking? for its stack and the route; it is new since this release if the release markers show a deploy just before.',
    slo: 'An objective is spending its error budget fast: Ops → Objectives shows which, then What is breaking? (5xx) or Where is the time going? (slow). A fast burn is worth action now; a slow one, today.',
    failed_logins: 'Many failed sign-ins: Ops → Sign-in security lists the addresses. The lockout already stops each address and account after 5 tries; block an address that keeps going at the firewall.',
    task_queue: 'A DAMA task has waited too long to start: is a worker host running (Ops → Background jobs, running now)? A task stuck running holds its place.',
    task_stuck: 'A DAMA task has run far longer than usual: check its log in the DataManager task view; cancel it if its worker is gone.',
    task_failed: 'A DAMA task failed: its error is in the DataManager task view; a scheduled one runs again at its next time.',
    schedule_missed: 'A schedule did not fire: the scheduler runs in the DAMA host process; check it is up and the schedule is enabled.',
};
const runbookOf = (key) => RUNBOOK[String(key).split(':')[0]] || null;

const iso = (ms) => new Date(ms).toISOString();
const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v));
const round = (v, d = 2) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);

// ── settings (read once: configure / _reset) ───────────────────────────────────────────────────────
let cfg = null;
function configure(env = process.env) {
    const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(+v) ? d : +v);
    const restarts = String(env.DMS_ALERT_RESTARTS || 'unclean').toLowerCase();
    let cooldownMs = 30 * MINUTE;
    if (env.DMS_ALERT_COOLDOWN) {
        try { cooldownMs = require('./jobs').parseDuration(env.DMS_ALERT_COOLDOWN); } catch (e) { console.warn(`[alerts] ${e.message}; using 30m`); }
    }
    cfg = {
        off: String(env.DMS_ALERTS || 'on').toLowerCase() === 'off' || String(env.DMS_TELEMETRY || 'on').toLowerCase() === 'off',
        emails: String(env.DMS_ALERT_EMAILS || '').split(',').map(s => s.trim()).filter(s => /^[^\s@]+@[^\s@]+$/.test(s)),
        name: env.DMS_ALERT_NAME || env.DMS_SERVER_NAME || os.hostname(),
        errorRate: num(env.DMS_ALERT_ERROR_RATE, 0.05),
        minRequests: num(env.DMS_ALERT_MIN_REQUESTS, 50),
        p99Ms: num(env.DMS_ALERT_P99_MS, 5000),
        loopMs: num(env.DMS_ALERT_LOOP_MS, 500),
        heapPct: num(env.DMS_ALERT_HEAP_PCT, 85),
        poolWaitingPct: num(env.DMS_ALERT_POOL_WAITING_PCT, 25),
        cooldownMs,
        maxPerHour: Math.max(1, num(env.DMS_ALERT_MAX_PER_HOUR, 12)),
        restarts: ['all', 'off', 'unclean'].includes(restarts) ? restarts : 'unclean',
        failedLogins: num(env.DMS_ALERT_FAILED_LOGINS, 30),
        runbookUrl: /^https?:\/\//.test(env.DMS_ALERT_RUNBOOK_URL || '') ? env.DMS_ALERT_RUNBOOK_URL : null,
    };
    return cfg;
}
configure();

// The mail transport: auth/utils/email.js (SMTP_*). Tests replace it.
let mailer = {
    configured: () => require('../auth/utils/email').mailConfigured(),
    send: (to, subject, text, html) => require('../auth/utils/email').sendEmail(to, subject, text, html),
};
const enabled = () => !cfg.off && cfg.emails.length > 0 && mailer.configured();

// The auth database (failed sign-ins) and the DAMA databases (tasks). Tests replace them.
let sources = {
    authDb: () => require('../db').getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite'),
    damaDbs: null,
};

// ── job_state ──────────────────────────────────────────────────────────────────────────────────────
const stateTable = (db) => T.tableOf(db, 'job_state');
async function setState(db, name, value, now) {
    await db.query(
        `INSERT INTO ${stateTable(db)} (name, value, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
        [name, value === null ? null : JSON.stringify(value), iso(now)]);
}
async function readStates(db, prefix) {
    const { rows } = await db.query(`SELECT name, value, updated_at FROM ${stateTable(db)} WHERE name LIKE $1`, [`${prefix}%`]);
    const out = new Map();
    for (const r of rows) {
        let v = null;
        try { v = r.value ? JSON.parse(r.value) : null; } catch { v = null; }
        out.set(r.name, { value: v, updated: toMs(r.updated_at) });
    }
    return out;
}
async function takeLease(db, now, owner) {
    const tbl = stateTable(db);
    await db.query(`INSERT INTO ${tbl} (name, updated_at) VALUES ('alerts:runner', $1) ON CONFLICT (name) DO NOTHING`, [iso(now)]);
    const r = await db.query(
        `UPDATE ${tbl} SET owner = $1, lease_until = $2, updated_at = $3
         WHERE name = 'alerts:runner' AND (owner = $1 OR lease_until IS NULL OR lease_until < $3)`,
        [owner, iso(now + LEASE_MS), iso(now)]);
    return (r.rowCount || 0) === 1;
}

// ── what the data says ─────────────────────────────────────────────────────────────────────────────
/** The window's conditions: [{ key, firing, value, title, detail }]. */
async function conditions(db, from, to, now) {
    const out = [];
    const { rows } = await read.rowsOf(db, 'http_metrics', { from, to, now });
    let requests = 0, errors = 0, slowCount = 0;
    const slow = H.create();
    const routes = new Map();
    for (const r of rows) {
        const n = +r.requests || 0, e = +r.errors || 0;
        requests += n; errors += e;
        const ks = `${r.app || '-'} ${r.method} ${r.route}`;
        let g = routes.get(ks);
        if (!g) routes.set(ks, g = { route: ks, kind: r.kind, requests: 0, errors: 0, h: H.create() });
        g.requests += n; g.errors += e;
        if (LATENCY_KINDS.has(r.kind) && r.duration_count !== null && r.duration_count !== undefined) {
            const hist = { b: T.parseBuckets(r.duration_buckets), sum: +r.duration_sum || 0, count: +r.duration_count || 0,
                min: r.duration_min === null ? null : +r.duration_min, max: r.duration_max === null ? null : +r.duration_max };
            H.merge(slow, hist); H.merge(g.h, hist);
            slowCount += n;
        }
    }
    const list = [...routes.values()];
    const rate = requests ? errors / requests : 0;
    out.push({
        key: 'error_rate', firing: requests >= cfg.minRequests && rate > cfg.errorRate, value: round(rate * 100),
        title: `Server errors: ${round(rate * 100)}% of ${requests} requests (threshold ${round(cfg.errorRate * 100)}%)`,
        detail: list.filter(g => g.errors).sort((a, b) => b.errors - a.errors).slice(0, TOP)
            .map(g => `${g.errors} of ${g.requests}  ${g.route}`),
    });
    const p99 = slowCount ? H.percentile(slow, 0.99) : null;
    out.push({
        key: 'latency', firing: slowCount >= cfg.minRequests && p99 !== null && p99 > cfg.p99Ms, value: round(p99, 0),
        title: `Slow responses: p99 ${round(p99, 0)} ms over ${slowCount} requests (threshold ${cfg.p99Ms} ms)`,
        detail: list.filter(g => g.h.count >= 5).map(g => ({ g, p: H.percentile(g.h, 0.99) })).sort((a, b) => b.p - a.p)
            .slice(0, TOP).map(({ g, p }) => `p99 ${round(p, 0)} ms over ${g.h.count}  ${g.route}`),
    });

    const sat = await read.saturation(db, { from, to, now });
    for (const p of sat.processes) {
        const who = `${p.host}:${p.pid}`;
        if (p.loop_p99_ms !== null) out.push({
            key: `loop:${who}`, firing: p.loop_p99_ms > cfg.loopMs, value: p.loop_p99_ms,
            title: `Event loop blocked on ${who}: p99 delay ${p.loop_p99_ms} ms (threshold ${cfg.loopMs} ms)`, detail: [],
        });
        if (p.heap_pct !== null) out.push({
            key: `heap:${who}`, firing: p.heap_pct > cfg.heapPct, value: p.heap_pct,
            title: `Memory on ${who}: heap ${p.heap_pct}% of its limit (threshold ${cfg.heapPct}%; RSS ${p.rss_mb} MB)`, detail: [],
        });
    }
    for (const p of sat.pools) {
        out.push({
            key: `pool:${p.pool}`, firing: p.waiting_pct > cfg.poolWaitingPct, value: p.waiting_pct,
            title: `Database pool ${p.pool}: clients waiting in ${p.waiting_pct}% of samples (threshold ${cfg.poolWaitingPct}%; up to ${p.waiting_max} waiting)`,
            detail: [],
        });
    }

    // E9: objectives burning their budget
    const slo = require('./slo');
    for (const b of await slo.burns(db, await slo.list(db), { now })) {
        const enough = b.requests_1h >= cfg.minRequests;
        const which = b.fast ? 'fast' : 'slow';
        out.push({
            key: `slo:${b.app}`, firing: enough && (b.fast || b.slow), value: b.burn_1h,
            title: `Objective ${b.app === '*' ? 'for every app' : b.app}: error budget burning ${which} (${b.burn_1h}× over 1 h, ${b.burn_6h}× over 6 h; target ${b.target * 100}% within ${b.latency_ms} ms)`,
            detail: [`${b.bad_1h} of ${b.requests_1h} requests in the last hour were server errors or slower than ${b.latency_ms} ms`],
        });
    }
    // E9: failed sign-ins (the auth database; no condition when it can't be read)
    try {
        const sec = await require('./security').recent(sources.authDb(), { minutes: WINDOW_MIN, now: to });
        out.push({
            key: 'failed_logins', firing: sec.failed > cfg.failedLogins, value: sec.failed,
            title: `Failed sign-ins: ${sec.failed} in ${WINDOW_MIN} minutes from ${sec.addresses} address${sec.addresses === 1 ? '' : 'es'}, ${sec.accounts} account${sec.accounts === 1 ? '' : 's'} tried (threshold ${cfg.failedLogins})`,
            detail: sec.top_addresses.slice(0, TOP).map(a => `${a.failed} from ${a.ip} (${a.accounts} account${a.accounts === 1 ? '' : 's'}; ${Object.entries(a.reasons).map(([k, v]) => `${k} ${v}`).join(', ')})`),
        });
    } catch (e) { /* no auth database to read */ }
    // E9: a DAMA queue that isn't moving
    for (const d of (await damaRead(from, to, now)).databases) {
        if (d.error) continue;
        const limit = require('./damaTasks').limits().queuedMs;
        out.push({
            key: `task_queue:${d.env}`, firing: d.oldest_queued_s !== null && d.oldest_queued_s * 1000 > limit, value: d.oldest_queued_s,
            title: `DAMA tasks waiting on ${d.env}: ${d.queued} queued, the oldest for ${Math.round((d.oldest_queued_s || 0) / 60)} min (threshold ${Math.round(limit / 60000)} min); ${d.running} running`,
            detail: [],
        });
    }
    return out;
}

// One read of the DAMA databases per tick, shared by the queue condition and the task events.
let damaCache = null;
async function damaRead(from, to, now) {
    if (damaCache && damaCache.at === to) return damaCache.value;
    const value = await require('./damaTasks').report({ from, to, now, dbs: sources.damaDbs });
    damaCache = { at: to, value };
    return value;
}

/** E9: DAMA tasks stuck or failed in the window, schedules that didn't fire: [{ key, title, detail }]. */
async function taskEvents(from, to, now) {
    const out = [];
    for (const d of (await damaRead(from, to, now)).databases) {
        if (d.error) continue;
        for (const s of d.stuck) out.push({
            key: `task_stuck:${d.env}:${s.task_id}`,
            title: `DAMA task ${s.task_id} on ${d.env} running for ${Math.round(s.running_s / 3600)} h: ${s.worker_path}`,
            detail: [`host ${s.host}${s.source_id === null ? '' : `, source ${s.source_id}`}`],
        });
        for (const f of d.failures) out.push({
            key: `task_failed:${d.env}:${f.task_id}`,
            title: `DAMA task ${f.task_id} on ${d.env} failed: ${f.worker_path}${f.scheduled ? ' (scheduled)' : ''}`,
            detail: [f.error || '(no error message)'].concat(f.source_id === null ? [] : [`source ${f.source_id}`]),
        });
        for (const m of d.missed) out.push({
            key: `schedule_missed:${d.env}:${m.schedule_id}:${m.due.slice(0, 16)}`,
            title: `Schedule ${m.schedule_id} on ${d.env} didn't fire: ${m.worker_path} (${m.cron}), due ${Math.round(m.late_s / 60)} min ago`,
            detail: m.source_id === null ? [] : [`source ${m.source_id}`],
        });
    }
    return out;
}

/** Processes that started after one that stopped without a clean shutdown: [{ key, title, detail }]. */
async function restarts(db, from, to) {
    if (cfg.restarts === 'off') return [];
    const tbl = T.tableOf(db, 'process_metrics');
    const { rows } = await db.query(
        `SELECT host, pid, started_ms, MIN(minute) AS first_minute, MAX(minute) AS last_minute FROM ${tbl}
         WHERE minute >= $1 AND minute < $2 AND started_ms IS NOT NULL GROUP BY host, pid, started_ms`,
        [iso(to - RESTART_LOOKBACK_MS), iso(to)]);
    const byHost = new Map();
    for (const r of rows) {
        const inst = { host: r.host, pid: +r.pid, started: +r.started_ms, first: toMs(r.first_minute), last: toMs(r.last_minute) };
        if (!byHost.has(inst.host)) byHost.set(inst.host, []);
        byHost.get(inst.host).push(inst);
    }
    const stopped = await readStates(db, 'stopped:');
    const out = [];
    for (const list of byHost.values()) {
        list.sort((a, b) => a.started - b.started);
        for (let i = 1; i < list.length; i++) {
            const cur = list[i];
            if (cur.first < from - WINDOW_MIN * MINUTE) continue;         // seen long ago: already judged
            // the process it replaced: the latest earlier one that had stopped reporting by the time this one started
            const prev = list.slice(0, i).filter(p => p.last <= cur.first).pop();
            if (!prev) continue;
            const clean = stopped.has(`stopped:${prev.host}:${prev.pid}:${prev.started}`);
            if (clean && cfg.restarts !== 'all') continue;
            out.push({
                key: `restart:${cur.host}:${cur.started}`,
                title: clean
                    ? `Restarted on ${cur.host} (clean shutdown) at ${iso(cur.started)}`
                    : `Restarted on ${cur.host} after an unclean stop (crash, kill or out of memory) at ${iso(cur.started)}`,
                detail: [`previous process ${prev.pid}, started ${iso(prev.started)}, last reported in the minute of ${iso(prev.last)}`,
                    `new process ${cur.pid}`],
            });
        }
    }
    return out;
}

/**
 * Error groups in the window never seen in the 90 days before it. The server's only: a browser error (source `client`,
 * E4) is sent by any visitor's page, with whatever text the page sends, so it would put a stranger's words in the alert
 * mail; browser errors are read on the Ops page.
 */
async function newErrors(db, from, to, now) {
    const groups = (await read.topErrors(db, { from, to, limit: 200, now })).filter(g => g.source !== 'client');
    if (!groups.length) return [];
    const fps = [...new Set(groups.map(g => g.fingerprint))];
    const { rows } = await db.query(
        `SELECT DISTINCT fingerprint FROM ${T.tableOf(db, 'error_metrics')}
         WHERE minute >= $1 AND minute < $2 AND fingerprint IN (${fps.map((_, i) => `$${i + 3}`).join(', ')})`,
        [iso(from - NEW_ERROR_LOOKBACK_MS), iso(from), ...fps]);
    const seen = new Set(rows.map(r => r.fingerprint));
    return groups.filter(g => !seen.has(g.fingerprint)).map(g => ({
        key: `new_error:${g.fingerprint}`,
        title: `New error: ${g.type || 'Error'}: ${g.message || '(no sample)'}`,
        detail: [`${g.count}× from ${g.source}${g.kind ? ` (${g.kind})` : ''}, app ${g.app || '-'}${g.route ? `, route ${g.route}` : ''}`,
            `fingerprint ${g.fingerprint}${g.releases.length ? `, release ${g.releases.join(', ')}` : ''}`],
    }));
}

// ── one tick ───────────────────────────────────────────────────────────────────────────────────────
function compose(notes, window) {
    const firing = notes.filter(n => n.change === 'firing').length;
    const resolved = notes.filter(n => n.change === 'resolved').length;
    const events = notes.filter(n => n.change === 'event').length;
    const counts = [firing && `${firing} firing`, resolved && `${resolved} resolved`, events && `${events} new`].filter(Boolean);
    const subject = `[DMS alert] ${cfg.name}: ${counts.join(', ')}`;
    const label = { firing: 'FIRING', resolved: 'RESOLVED', event: 'NEW' };
    const lines = [`${cfg.name}, ${window.from} to ${window.to} (UTC)`, ''];
    for (const n of notes) {
        lines.push(`${label[n.change]}  ${n.title}`);
        for (const d of n.detail || []) lines.push(`    ${d}`);
        const what = n.change !== 'resolved' && runbookOf(n.key);
        if (what) lines.push(`    What to do: ${what}`);
        lines.push('');
    }
    lines.push('Details: the admin\'s Ops page, or GET /dms-admin/_telemetry/health (all-sites). Thresholds: DMS_ALERT_* (documentation/dms-server-env.md).');
    if (cfg.runbookUrl) lines.push(`Runbook: ${cfg.runbookUrl}`);
    const text = lines.join('\n');
    const esc = (s) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return { subject, text, html: `<pre style="font: 13px/1.4 monospace">${esc(text)}</pre>` };
}

let running = null;
let lastRun = null;

/**
 * Evaluate once. Resolves to a summary; never rejects. `db`, `now` and `owner` are for tests; `dryRun` says what
 * would be sent and changes no state.
 */
function evaluate({ db = null, now = Date.now(), owner = `${T.HOST}:${T.PID}`, dryRun = false } = {}) {
    if (running) return running;
    running = require('./db').quiet(async () => {
        const to = now - (now % MINUTE);
        const from = to - WINDOW_MIN * MINUTE;
        const summary = { at: iso(now), from: iso(from), to: iso(to), lease: false, notes: [], sent: false, held: [], error: null };
        try {
            db = db || T.getDmsDb();
            await T.ensureTables(db);
            summary.lease = await takeLease(db, now, owner);
            if (!summary.lease) return summary;
            const states = await readStates(db, 'alert:');
            const writes = [];          // [name, value] once sent
            const notes = [];
            const evaluated = new Set();
            for (const c of await conditions(db, from, to, now)) {
                evaluated.add(c.key);
                const name = `alert:${c.key}`;
                const prev = states.get(name)?.value || { firing: false };
                if (c.firing && !prev.firing) {
                    const inCooldown = prev.fired_at && now - prev.fired_at < cfg.cooldownMs;
                    if (inCooldown) {
                        writes.push([name, { ...prev, firing: true, since: now, held: true, value: c.value, title: c.title }]);
                        summary.held.push(c.key);
                    } else {
                        notes.push({ change: 'firing', key: c.key, title: c.title, detail: c.detail });
                        writes.push([name, { firing: true, since: now, fired_at: now, held: false, value: c.value, title: c.title }]);
                    }
                } else if (c.firing && prev.held) {
                    if (now - (prev.fired_at || 0) >= cfg.cooldownMs) {
                        notes.push({ change: 'firing', key: c.key, title: c.title, detail: c.detail });
                        writes.push([name, { ...prev, fired_at: now, held: false, value: c.value, title: c.title }]);
                    } else summary.held.push(c.key);
                } else if (!c.firing && prev.firing) {
                    if (!prev.held) notes.push({ change: 'resolved', key: c.key, title: c.title, detail: [] });
                    writes.push([name, { ...prev, firing: false, held: false, resolved_at: now, value: c.value }]);
                }
            }
            // a condition no longer reported (its process went away, traffic stopped): resolved
            for (const [name, s] of states) {
                const key = name.slice('alert:'.length);
                if (!s.value || !s.value.firing || evaluated.has(key) || /^(restart|new_error|task_stuck|task_failed|schedule_missed):/.test(key)) continue;
                if (!s.value.held) notes.push({ change: 'resolved', key, title: `${key}: no longer reported`, detail: [] });
                writes.push([name, { ...s.value, firing: false, held: false, resolved_at: now }]);
            }
            const events = [...await restarts(db, from, to), ...await newErrors(db, from, to, now), ...await taskEvents(from, to, now)]
                .filter(e => !states.has(`alert:${e.key}`));
            const failedTasks = events.filter(e => e.key.startsWith('task_failed:'));
            const errorEvents = events.filter(e => e.key.startsWith('new_error:'));
            for (const e of events) {
                if ((e.key.startsWith('new_error:') && errorEvents.indexOf(e) >= MAX_NEW_ERRORS)
                    || (e.key.startsWith('task_failed:') && failedTasks.indexOf(e) >= MAX_NEW_ERRORS)) {
                    writes.push([`alert:${e.key}`, { event: true, at: now, folded: true, title: e.title }]);
                    continue;
                }
                notes.push({ change: 'event', key: e.key, title: e.title, detail: e.detail });
                writes.push([`alert:${e.key}`, { event: true, at: now, title: e.title }]);
            }
            if (errorEvents.length > MAX_NEW_ERRORS) {
                notes.push({ change: 'event', key: 'new_error:more', title: `…and ${errorEvents.length - MAX_NEW_ERRORS} more new error groups`, detail: [] });
            }
            if (failedTasks.length > MAX_NEW_ERRORS) {
                notes.push({ change: 'event', key: 'task_failed:more', title: `…and ${failedTasks.length - MAX_NEW_ERRORS} more failed DAMA tasks`, detail: [] });
            }
            // silenced alerts: recorded in the history and their state, never emailed
            const silences = await activeSilences(db, now);
            const silencedNote = (n) => silences.has(n.key);
            summary.silenced = notes.filter(silencedNote).map(n => n.key);
            const history = notes.map(n => ({ key: n.key, change: n.change, title: n.title, silenced: silencedNote(n) ? 1 : 0 }));
            summary.notes = notes.filter(n => !silencedNote(n));
            if (!dryRun && !summary.notes.length) for (const h of history) T.append('alert_events', h);

            if (summary.notes.length && !dryRun) {
                if (!enabled()) { summary.error = 'alerts off: no DMS_ALERT_EMAILS, no SMTP, or DMS_ALERTS=off'; return summary; }
                const sentLog = ((await readStates(db, 'alerts:sent')).get('alerts:sent')?.value || []).filter(t => now - t < HOUR);
                if (sentLog.length >= cfg.maxPerHour) { summary.error = `hourly cap (${cfg.maxPerHour}) reached; waiting`; return summary; }
                const mail = compose(summary.notes, summary);
                const ok = await mailer.send(cfg.emails.join(', '), mail.subject, mail.text, mail.html);
                if (!ok) { summary.error = 'send failed; retried next tick'; return summary; }
                summary.sent = true;
                await setState(db, 'alerts:sent', [...sentLog, now], now);
                for (const h of history) T.append('alert_events', h);
            }
            if (dryRun) return summary;
            for (const [name, value] of writes) await setState(db, name, value, now);
            // events and stop markers are kept a week, then dropped
            await db.query(`DELETE FROM ${stateTable(db)} WHERE (name LIKE 'alert:restart:%' OR name LIKE 'alert:new_error:%' OR name LIKE 'stopped:%'
                OR name LIKE 'alert:task_stuck:%' OR name LIKE 'alert:task_failed:%' OR name LIKE 'alert:schedule_missed:%') AND updated_at < $1`,
                [iso(now - EVENT_KEEP_MS)]);
        } catch (e) {
            summary.error = e.message;
            console.warn(`[alerts] evaluation failed: ${e.message}`);
        } finally {
            running = null;
            lastRun = summary;
        }
        return summary;
    });
    return running;
}

/** On a clean shutdown (SIGTERM): say so, so the next process's start isn't reported as a crash. Never rejects. */
async function markStopped({ db = null, now = Date.now() } = {}) {
    try {
        db = db || T.getDmsDb();
        await setState(db, `stopped:${T.HOST}:${T.PID}:${proc.STARTED_MS}`, { at: now }, now);
        // hand the sender's lease on at once rather than after it runs out
        await db.query(`UPDATE ${stateTable(db)} SET lease_until = NULL WHERE name = 'alerts:runner' AND owner = $1`, [`${T.HOST}:${T.PID}`]);
    } catch { /* best effort */ }
}

/** One test email to the list, now: whether SMTP took it. */
async function sendTest() {
    if (cfg.off) return { sent: false, error: 'DMS_ALERTS=off' };
    if (!cfg.emails.length) return { sent: false, error: 'no DMS_ALERT_EMAILS' };
    if (!mailer.configured()) return { sent: false, error: 'SMTP not configured (SMTP_HOST, SMTP_FROM)' };
    const text = `A test alert from ${cfg.name} at ${iso(Date.now())}. Alerts from this server reach this address.`;
    const ok = await mailer.send(cfg.emails.join(', '), `[DMS alert] ${cfg.name}: test`, text);
    return { sent: !!ok, recipients: cfg.emails.length, error: ok ? null : 'SMTP refused or failed (see the server log)' };
}

/** Silences in force: Map key → { until, by }. */
async function activeSilences(db, now = Date.now()) {
    const out = new Map();
    for (const [name, s] of await readStates(db, 'silence:')) {
        if (s.value && +s.value.until > now) out.set(name.slice('silence:'.length), s.value);
    }
    return out;
}

const KEY_RE = /^[A-Za-z0-9_.:*@/ -]{1,300}$/;
/** Silence an alert key for `minutes` (1 min to 7 days); 0 lifts it. */
async function silence(db, { key, minutes, by = null, now = Date.now() } = {}) {
    if (typeof key !== 'string' || !KEY_RE.test(key)) return { error: 'key must be an alert key' };
    const m = +minutes;
    if (!Number.isFinite(m) || m < 0 || m > 7 * 24 * 60) return { error: 'minutes must be between 0 and 10080 (7 days)' };
    await T.ensureTables(db);
    if (m === 0) {
        await db.query(`DELETE FROM ${stateTable(db)} WHERE name = $1`, [`silence:${key}`]);
        return { ok: true, key, until: null };
    }
    const until = now + m * MINUTE;
    await setState(db, `silence:${key}`, { until, by }, now);
    // an expired silence is cleaned by the next silence call: they are few
    await db.query(`DELETE FROM ${stateTable(db)} WHERE name LIKE 'silence:%' AND updated_at < $1`, [iso(now - 8 * DAY)]);
    return { ok: true, key, until: iso(until) };
}

/** Acknowledge a firing alert: the person and the time, kept until it resolves or fires again. */
async function ack(db, { key, by = null, now = Date.now() } = {}) {
    if (typeof key !== 'string' || !KEY_RE.test(key)) return { error: 'key must be an alert key' };
    await T.ensureTables(db);
    const s = (await readStates(db, `alert:${key}`)).get(`alert:${key}`);
    if (!s || !s.value || !s.value.firing) return { error: 'that alert is not firing' };
    await setState(db, `alert:${key}`, { ...s.value, acked_by: by, acked_at: now }, now);
    return { ok: true, key };
}

/** The alerts' history in a window, newest first. */
async function history(db, { from, to, limit = 200 } = {}) {
    await T.ensureTables(db);
    const { rows } = await db.query(
        `SELECT ts, key, change, title, silenced FROM ${T.tableOf(db, 'alert_events')} WHERE ts >= $1 AND ts < $2 ORDER BY ts DESC LIMIT ${Math.max(1, Math.min(1000, +limit || 200))}`,
        [iso(from), iso(to)]);
    return rows.map(r => ({ at: iso(toMs(r.ts)), key: r.key, change: r.change, title: r.title, silenced: !!+r.silenced }));
}

/** Settings, the last tick and every alert's state, for the route. */
async function status(db, now = Date.now()) {
    const states = await readStates(db, 'alert:');
    const silences = await activeSilences(db, now);
    return {
        enabled: enabled(), recipients: cfg.emails.length, name: cfg.name, restarts: cfg.restarts,
        thresholds: { errorRate: cfg.errorRate, minRequests: cfg.minRequests, p99Ms: cfg.p99Ms, loopMs: cfg.loopMs,
            heapPct: cfg.heapPct, poolWaitingPct: cfg.poolWaitingPct, failedLogins: cfg.failedLogins },
        runbookUrl: cfg.runbookUrl,
        silences: [...silences].map(([key, v]) => ({ key, until: iso(+v.until), by: v.by || null })),
        cooldownMs: cfg.cooldownMs, maxPerHour: cfg.maxPerHour, lastRun,
        alerts: [...states].map(([name, s]) => {
            const key = name.slice('alert:'.length);
            const sil = silences.get(key);
            return { key, ...s.value, updated: iso(s.updated), runbook: runbookOf(key), silenced_until: sil ? iso(+sil.until) : null };
        }),
    };
}

let timer = null;
let first = null;
/** Start the minute timer (the server calls this once, after telemetry.activate()). Quietly nothing when off. */
function start() {
    if (timer || first) return;
    if (!enabled()) {
        if (!cfg.off) console.log(`[alerts] off: ${cfg.emails.length ? 'SMTP not configured' : 'no DMS_ALERT_EMAILS'}`);
        return;
    }
    const now = Date.now();
    first = setTimeout(() => {
        first = null;
        evaluate();
        timer = setInterval(() => { evaluate(); }, MINUTE);
        if (timer.unref) timer.unref();
    }, MINUTE - (now % MINUTE) + TICK_OFFSET_MS);
    if (first.unref) first.unref();
    console.log(`[alerts] on: ${cfg.emails.length} recipient(s), checked every minute`);
}
function stop() {
    if (first) { clearTimeout(first); first = null; }
    if (timer) { clearInterval(timer); timer = null; }
}

// tests
function _reset({ env = null, mail = null, authDb = undefined, damaDbs = undefined } = {}) {
    stop();
    configure(env || process.env);
    running = null; lastRun = null; damaCache = null;
    if (mail) mailer = mail;
    if (authDb !== undefined) sources.authDb = typeof authDb === 'function' ? authDb : () => { if (!authDb) throw new Error('no auth db'); return authDb; };
    if (damaDbs !== undefined) sources.damaDbs = damaDbs;
}

module.exports = { evaluate, markStopped, sendTest, status, silence, ack, history, activeSilences, start, stop, configure, compose, RUNBOOK,
    lastRun: () => lastRun, _reset };
