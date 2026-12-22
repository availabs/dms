'use strict';
/**
 * Server starts and their releases, for the Ops page's release markers (plat_observability E9,
 * planning/tasks/current/observability-e9-ops-dashboard-round-2.md).
 *
 *  - noteStart(): once per process, a job_state row `start:<host>:<started_ms>` = { server, host, pid, release, at }.
 *    `server` is DMS_SERVER_NAME (deploy/hub_deploy.sh passes the hub's name), else DMS_ALERT_NAME, else the host
 *    name. Rows older than a year are
 *    dropped by the same call.
 *  - starts(db, { from, to }): the starts in a window, oldest first, each marked `changed` when its release differs
 *    from the start before it of the same server (a deploy rather than a restart), and with `before` / `after`: the
 *    golden signals of the hour before the start and the hour after it (the after hour is cut at now), so the page
 *    can say what a deploy did. A server is matched by name, not host: a deploy makes a new container, whose host
 *    name is new (deploy/hub_deploy.sh sets no --hostname, on purpose: two containers alive at once during a deploy,
 *    often both pid 1, would share one identity for the job and alert leases). Starts noted before the name was
 *    recorded match by host. Each start also says
 *    its server. At most MAX_COMPARED starts get the comparison (the latest).
 */

const T = require('./index');
const read = require('./read');
const proc = require('./process');
const errors = require('./errors');

const HOUR = 60 * 60 * 1000;
const YEAR = 365 * 24 * HOUR;
const MAX_COMPARED = 12;
const iso = (ms) => new Date(ms).toISOString();

const serverName = () => process.env.DMS_SERVER_NAME || process.env.DMS_ALERT_NAME || T.HOST;

async function noteStart({ db = null, now = Date.now() } = {}) {
    if (String(process.env.DMS_TELEMETRY || 'on').toLowerCase() === 'off') return;
    try {
        db = db || T.getDmsDb();
        await T.ensureTables(db);
        const tbl = T.tableOf(db, 'job_state');
        const value = { server: serverName(), host: T.HOST, pid: T.PID, release: errors.release() || '', at: proc.STARTED_MS };
        await db.query(
            `INSERT INTO ${tbl} (name, value, updated_at) VALUES ($1, $2, $3)
             ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
            [`start:${T.HOST}:${proc.STARTED_MS}`, JSON.stringify(value), iso(now)]);
        await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'start:%' AND updated_at < $1`, [iso(now - YEAR)]);
    } catch (e) {
        console.warn(`[telemetry] couldn't note this start: ${e.message}`);
    }
}

async function allStarts(db) {
    await T.ensureTables(db);
    const { rows } = await db.query(`SELECT value FROM ${T.tableOf(db, 'job_state')} WHERE name LIKE 'start:%'`);
    const out = [];
    for (const r of rows) {
        try { const v = JSON.parse(r.value); if (v && Number.isFinite(+v.at)) out.push({ server: v.server || v.host, host: v.host, pid: +v.pid, release: v.release || '', at: +v.at }); } catch { /* skip */ }
    }
    return out.sort((a, b) => a.at - b.at);
}

async function starts(db, { from, to, compare = true, now = Date.now() } = {}) {
    const list = await allStarts(db);
    const lastByServer = new Map();
    for (const s of list) {
        const prev = lastByServer.get(s.server);
        s.changed = prev ? prev.release !== s.release : null;   // null: the first start this server has noted
        s.previous_release = prev ? prev.release : null;
        lastByServer.set(s.server, s);
    }
    const inWindow = list.filter(s => s.at >= from && s.at < to);
    if (compare) {
        const summary = async (a, b) => (b - a < 60 * 1000 ? null : (await read.golden(db, { from: a, to: b, by: 'all', now }))[0] || null);
        for (const s of inWindow.slice(-MAX_COMPARED)) {
            s.before = await summary(s.at - HOUR, s.at);
            s.after = await summary(s.at, Math.min(now, s.at + HOUR));
        }
    }
    return inWindow.map(s => ({ ...s, at: iso(s.at) }));
}

module.exports = { noteStart, starts };
