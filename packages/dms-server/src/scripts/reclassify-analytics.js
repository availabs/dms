#!/usr/bin/env node
'use strict';
/**
 * RECLASSIFY ANALYTICS — apply today's collector rules to the rows already in an app's analytics table
 * (src/dms/planning/tasks/current/platform-web-analytics.md, Phase 6):
 *   1. bot_stale: rows the stale-browser rule would catch (routes/analytics/collect.js);
 *   2. unverified_host: IMPORTED rows from a host that doesn't belong to the app (routes/analytics/hosts.js:
 *      hosted here, or in its Settings hosts list), as the collector flags a live row. The old collectors
 *      stored any host, so dev and design sites' visits came in with the history;
 *   3. the `bot` column in step with the flags.
 *
 *     node reclassify-analytics.js --app <app> [--db <dms config, default DMS_DB_ENV>] [--sites-dir <dir>] [--apply]
 *
 * Dry run by default: prints what each step would change and writes nothing. `--apply` writes. Re-runnable:
 * a row already carrying the flag is left alone. Listing a host in Settings later clears unverified_host on
 * its rows again (store.reverifyHosts), imported ones included.
 *
 * "Newest" is judged per calendar month (UTC) from that month's own traffic, as the collector judges the
 * last 30 days: the highest Chrome major with real use (collect.newestChromeMajor), carried forward to later
 * months, since versions only go up. A plain Chrome / Edge more than STALE_LAG releases behind it is stale.
 * Months before the app has enough traffic to know are skipped.
 *
 * Opening the table (ensureAnalyticsTable) also adds the `bot` column to a table made before 2026-12-08 and
 * sets it from the stored flags; the last step here repeats that for any row the flags and `bot` disagree on.
 */
const { getDb, awaitReady, loadConfig } = require('../db');
const { ensureAnalyticsTable, resolveAnalyticsTable, resolveSplitMode } = require('../db/table-resolver');
const path = require('path');
const fs = require('fs');
const { newestChromeMajor, isStaleBrowser, isDevHost, STALE_LAG } = require('../routes/analytics/collect');

const UA_CHUNK = 500;

function parseArgs() {
  const a = process.argv.slice(2);
  // the hosted sites, where the server finds them (index.js: `${appRoot}-sites`)
  const o = { apply: false, db: process.env.DMS_DB_ENV || null, sitesDir: `${path.resolve(__dirname, '../../../../..')}-sites` };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--app') o.app = a[++i];
    else if (a[i] === '--db') o.db = a[++i];
    else if (a[i] === '--sites-dir') o.sitesDir = a[++i];
    else if (a[i] === '--apply') o.apply = true;
    else { console.error(`Unknown argument: ${a[i]}`); process.exit(1); }
  }
  if (!o.app || !o.db) {
    console.error('Usage: --app <app> [--db <dms config>] [--sites-dir <dir>] [--apply]');
    process.exit(1);
  }
  return o;
}

const nextMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

async function main() {
  const o = parseArgs();
  const db = getDb(o.db);
  await awaitReady();
  const isPg = db.type === 'postgres';
  let splitMode;
  try { splitMode = loadConfig(o.db).splitMode; } catch { splitMode = resolveSplitMode(); }
  const table = (o.apply ? await ensureAnalyticsTable(db, o.app, db.type, splitMode) : resolveAnalyticsTable(o.app, db.type, splitMode)).fullName;

  const month = isPg ? `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM')` : 'substr(created_at, 1, 7)';
  let counts;
  try {
    counts = (await db.query(
      `SELECT ${month} AS month, user_agent, count(*) AS n FROM ${table}
        WHERE app = $1 AND user_agent LIKE '%Chrome/%' GROUP BY 1, 2 ORDER BY 1`, [o.app])).rows;
  } catch (e) {
    console.error(`Cannot read ${table}: ${e.message}`);
    process.exit(1);
  }
  const byMonth = new Map();
  for (const r of counts) {
    if (!byMonth.has(r.month)) byMonth.set(r.month, []);
    byMonth.get(r.month).push([r.user_agent, Number(r.n)]);
  }

  console.log(`${o.apply ? 'RECLASSIFYING' : 'DRY RUN'}: ${o.db} ${table}, app ${o.app}; stale = more than ${STALE_LAG} Chrome releases behind the newest in use`);
  let newest = null, staleRows = 0, written = 0;
  for (const [m, uas] of [...byMonth].sort(([a], [b]) => a.localeCompare(b))) {
    const thisMonth = newestChromeMajor(uas);
    if (thisMonth && (!newest || thisMonth > newest)) newest = thisMonth;
    if (!newest) { console.log(`  ${m}: too little Chrome traffic to judge; skipped`); continue; }
    const stale = uas.filter(([ua]) => isStaleBrowser(ua, newest));
    const n = stale.reduce((sum, [, c]) => sum + c, 0);
    staleRows += n;
    console.log(`  ${m}: newest Chrome ${newest}${thisMonth && thisMonth !== newest ? ` (this month's own: ${thisMonth})` : ''}; ${n} rows from ${stale.length} stale user agents`);
    if (!o.apply || !stale.length) continue;
    for (let i = 0; i < stale.length; i += UA_CHUNK) {
      const chunk = stale.slice(i, i + UA_CHUNK).map(([ua]) => ua);
      const res = await db.query(
        `UPDATE ${table}
            SET flags = CASE WHEN flags = '' THEN 'bot_stale' ELSE flags || ',bot_stale' END,
                bot = ${isPg ? 'true' : '1'}
          WHERE app = $1 AND created_at >= $2 AND created_at < $3
            AND (',' || flags || ',') NOT LIKE '%,bot_stale,%'
            AND user_agent IN (${chunk.map((_, j) => `$${j + 4}`).join(', ')})`,
        [o.app, `${m}-01T00:00:00.000Z`, `${nextMonth(m)}-01T00:00:00.000Z`, ...chunk]);
      written += res.rowCount ?? res.changes ?? 0;
    }
  }

  // 2. imported rows from hosts that don't belong to the app
  const hosts = require('../routes/analytics/hosts');
  hosts.setSitesDir(o.sitesDir && fs.existsSync(o.sitesDir) ? o.sitesDir : null);
  const { settings } = await require('../routes/analytics/store').readSettings(o.app, { fresh: true });
  const imported = (await db.query(
    `SELECT host, count(*) AS n FROM ${table}
      WHERE app = $1 AND import_key IS NOT NULL AND host IS NOT NULL AND host <> ''
        AND (',' || flags || ',') NOT LIKE '%,unverified_host,%'
      GROUP BY host ORDER BY n DESC`, [o.app])).rows;
  const foreign = [];
  for (const r of imported) {
    if (isDevHost(r.host)) continue;   // flagged dev_host already
    if (!(await hosts.hostBelongs(o.app, r.host, settings.allowed_hosts || [])).belongs) foreign.push(r);
  }
  const foreignRows = foreign.reduce((sum, r) => sum + Number(r.n), 0);
  const hostedHere = (hosts.hostedHostsByApp().get(o.app) || []).join(', ') || 'none';
  const listed = (settings.allowed_hosts || []).join(', ') || 'none';
  console.log(`  imported rows from hosts that don't belong to the app (hosted here: ${hostedHere}; listed: ${listed}): ${foreignRows} rows from ${foreign.length} hosts`);
  for (const r of foreign.slice(0, 15)) console.log(`    ${r.host}: ${r.n}`);
  if (foreign.length > 15) console.log(`    … ${foreign.length - 15} more`);
  let hostFlagged = 0;
  if (o.apply) {
    for (let i = 0; i < foreign.length; i += UA_CHUNK) {
      const chunk = foreign.slice(i, i + UA_CHUNK).map(r => r.host);
      const res = await db.query(
        `UPDATE ${table} SET flags = CASE WHEN flags = '' THEN 'unverified_host' ELSE flags || ',unverified_host' END
          WHERE app = $1 AND import_key IS NOT NULL AND (',' || flags || ',') NOT LIKE '%,unverified_host,%'
            AND host IN (${chunk.map((_, j) => `$${j + 2}`).join(', ')})`, [o.app, ...chunk]);
      hostFlagged += res.rowCount ?? res.changes ?? 0;
    }
  }

  // 3. bot in step with the flags
  let synced = 0;
  if (o.apply) {
    const res = await db.query(
      `UPDATE ${table} SET bot = ${isPg ? 'true' : '1'}
        WHERE app = $1 AND bot = ${isPg ? 'false' : '0'} AND (',' || flags) LIKE '%,bot\\_%' ESCAPE '\\'`, [o.app]);
    synced = res.rowCount ?? res.changes ?? 0;
  }
  console.log(o.apply
    ? `Done: ${written} rows flagged bot_stale (of ${staleRows} from stale browsers; the rest were flagged before); ${hostFlagged} imported rows flagged unverified_host; ${synced} more rows marked bot from their flags.`
    : `Would flag up to ${staleRows} rows bot_stale and ${foreignRows} imported rows unverified_host. Nothing written. Add --apply.`);
  process.exit(0);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { nextMonth };
