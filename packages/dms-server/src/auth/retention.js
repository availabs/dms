'use strict';

/**
 * Log retention for the sign-in tables and the request log (ITS #9; src/dms/planning/tasks/current/its-log-retention-90-days.md).
 *
 * Off unless `DMS_LOG_RETENTION_DAYS` is set to a whole number of days (owner, 2026-12-20: default unset, so a deploy
 * deletes nothing). When set, once a minute after start and then every 24 hours:
 *   - `failed_logins` rows older than the window are deleted;
 *   - `logins` rows older than the window are deleted, except each user's latest per site (the last sign-in the
 *     access reports and the dormant-account sweep read);
 *   - the opt-in request log's files (`requests-*.jsonl`, DMS_LOG_REQUESTS=1) older than the window are removed.
 * Deletes go in batches of BATCH rows, so no statement holds a long lock. Every process may run it: a delete of old
 * rows is the same whoever runs it, so no lease is needed.
 *
 * The other stores keep their own periods: access_log (DMS_ACCESS_LOG_DAYS), change_log (DMS_SYNC_COMPACT_DAYS),
 * telemetry (per table, documentation/telemetry.md).
 */

const fs = require('fs');
const path = require('path');

const BATCH = 5000;
const MAX_BATCHES = 400;          // at most 2,000,000 rows a table a run; the rest waits for the next run
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_RUN_MS = 60 * 1000;

/** DMS_LOG_RETENTION_DAYS as a whole number of days, or null (off). */
function retentionDays() {
  const raw = `${process.env.DMS_LOG_RETENTION_DAYS ?? ''}`.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : NaN;
}

// days is a validated positive integer, so interpolating it carries no injection risk
const cutoffSql = (db, days) => (db.type === 'sqlite' ? `datetime('now', '-${days} days')` : `NOW() - INTERVAL '${days} days'`);
const rowKey = (db) => (db.type === 'sqlite' ? 'rowid' : 'ctid');

async function inBatches(db, sql) {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const { rowCount } = await db.query(sql, []);
    total += rowCount || 0;
    if (!rowCount || rowCount < BATCH) break;
    await new Promise(r => setImmediate(r));   // let requests in between batches
  }
  return total;
}

function pruneFailedLogins(db, days) {
  const k = rowKey(db);
  return inBatches(db, `
    DELETE FROM failed_logins WHERE ${k} IN (
      SELECT ${k} FROM failed_logins WHERE attempted_at < ${cutoffSql(db, days)} LIMIT ${BATCH}
    )`);
}

function pruneLogins(db, days) {
  const k = rowKey(db);
  // a row older than the window goes unless it is the user's latest sign-in to that site
  return inBatches(db, `
    DELETE FROM logins WHERE ${k} IN (
      SELECT ${k} FROM (
        SELECT ${k}, created_at,
               ROW_NUMBER() OVER (PARTITION BY user_email, project_name ORDER BY created_at DESC) AS rn
          FROM logins
      ) ranked
      WHERE rn > 1 AND created_at < ${cutoffSql(db, days)}
      LIMIT ${BATCH}
    )`);
}

function pruneRequestLogs(dir, days, now = Date.now()) {
  let removed = 0;
  let names;
  try { names = fs.readdirSync(dir); } catch { return 0; }   // no logs folder: nothing logged
  for (const name of names) {
    if (!/^requests-.*\.jsonl$/.test(name)) continue;
    const file = path.join(dir, name);
    try {
      if (now - fs.statSync(file).mtimeMs > days * DAY_MS) { fs.unlinkSync(file); removed++; }
    } catch { /* gone meanwhile */ }
  }
  return removed;
}

/** One run. @returns {Promise<{days, failed_logins, logins, request_logs}|null>} null when off */
async function runRetention({ authDb, logsDir }) {
  const days = retentionDays();
  if (!days) return null;
  const out = { days, failed_logins: 0, logins: 0, request_logs: 0 };
  out.failed_logins = await pruneFailedLogins(authDb, days);
  out.logins = await pruneLogins(authDb, days);
  if (logsDir) out.request_logs = pruneRequestLogs(logsDir, days);
  return out;
}

/**
 * Starts the daily job. @param {{ getAuthDb: () => object, logsDir?: string }} options
 * @returns {() => void} stop
 */
function startLogRetention({ getAuthDb, logsDir }) {
  const days = retentionDays();
  if (days === null) return () => {};
  if (Number.isNaN(days)) {
    console.warn(`[retention] DMS_LOG_RETENTION_DAYS=${process.env.DMS_LOG_RETENTION_DAYS} is not a whole number of days: nothing is deleted`);
    return () => {};
  }
  console.log(`[retention] sign-in logs and request log files kept ${days} days`);
  const run = async () => {
    try {
      const r = await runRetention({ authDb: getAuthDb(), logsDir });
      if (r && (r.failed_logins || r.logins || r.request_logs)) {
        console.log(`[retention] removed ${r.failed_logins} failed_logins, ${r.logins} logins, ${r.request_logs} request log files older than ${r.days} days`);
      }
    } catch (e) {
      console.warn(`[retention] run failed: ${e.message}`);
    }
  };
  const first = setTimeout(run, FIRST_RUN_MS);
  const every = setInterval(run, DAY_MS);
  first.unref?.(); every.unref?.();
  return () => { clearTimeout(first); clearInterval(every); };
}

module.exports = { startLogRetention, runRetention, retentionDays, pruneRequestLogs, BATCH };
