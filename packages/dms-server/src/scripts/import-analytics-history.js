#!/usr/bin/env node
'use strict';
/**
 * IMPORT WEB ANALYTICS HISTORY — copy an older DAMA analytics view (the 36-column table the avail-falcor
 * collector and dms-template's data-types/analytics wrote) into an app's own analytics table
 * (`dms_<app>.analytics`; src/dms/planning/tasks/current/platform-web-analytics.md §7, decision D7).
 *
 *     node import-analytics-history.js --pg-env <dama config> --view <view_id> --app <app> [--type prod]
 *         [--db <dms config, default DMS_DB_ENV>] [--batch 5000] [--apply]
 *
 * Dry run by default: reads the source, prints the row count, the flags the rows would get and a sample,
 * and writes nothing. `--apply` writes. Re-runnable: each row carries `import_key` =
 * `<pgEnv>:<view_id>:<event_id>` and a repeat skips rows already imported.
 *
 * Column mapping: gclid → session_id, useragent → user_agent, ip as text; event_type, tag, website_id,
 * distinct_id, the click ids, domain/subdomain and the never-filled geo columns are dropped (the click
 * ids stay in url_query). Flags, by the live collector's rules where the old rows allow (decision D3):
 *   bot_ua          the user agent names a crawler, or is missing
 *   bot_viewport    device 'mobile' on a desktop OS (the old collector derived 'mobile' from a screen
 *                   under 479 px wide; the 2026-11 crawler's signature)
 *   dev_host        localhost / *.localhost / an IP address
 *   import_runaway  a session with more than 1,000 events (the old tracker's replaceState loop: the July
 *                   2026 TransportNY flood)
 * `bot` is set when any flag is a bot_ reason. The stale-browser rule (bot_stale) needs the traffic around
 * each row: run scripts/reclassify-analytics-bots.js after an import.
 *
 * The side-by-side days: while the tracker posted to both collectors, each event reached the app's table
 * live AND the old view. An old row is skipped when its live twin is already there: a row the collector
 * wrote (no import_key) with the same session, path and event name, stamped within TWIN_SECONDS. Each live
 * row stands in for one old row. Old rows with no twin (visits a blocklist kept from the new endpoint)
 * are imported, so the overlap is counted once and nothing seen by either collector is lost.
 *
 * Used for: MitigateNY (`--pg-env hazmit_dama --view 1985 --app mitigat-ny-prod`) and TransportNY
 * (`--pg-env npmrds2 --view 2539 --app npmrdsv5 --type dev2`). Run once the tracker posts to the new
 * collector only; a repeat run imports only what came after.
 */
const { getDb, awaitReady, loadConfig } = require('../db');
const { ensureAnalyticsTable, resolveSplitMode } = require('../db/table-resolver');
const { isBotAgent, isDevHost, hasBotFlag } = require('../routes/analytics/collect');

const RUNAWAY_SESSION = 1000;
const TWIN_SECONDS = 10;
const DESKTOP_OS = ['Windows', 'Mac OS', 'Linux', 'Chrome OS'];
const TARGET_COLUMNS = [
  'app', 'type', 'created_at', 'session_id', 'event_name', 'url_path', 'url_query', 'page_title', 'host',
  'referrer_domain', 'referrer_path', 'referrer_query', 'browser', 'os', 'device', 'ip', 'user_agent',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'flags', 'bot', 'import_key',
];
const ROWS_PER_INSERT = Math.floor(65535 / TARGET_COLUMNS.length);

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { apply: false, type: 'prod', batch: 5000, db: process.env.DMS_DB_ENV || null };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--pg-env') o.pgEnv = a[++i];
    else if (a[i] === '--view') o.view = parseInt(a[++i], 10);
    else if (a[i] === '--app') o.app = a[++i];
    else if (a[i] === '--type') o.type = a[++i];
    else if (a[i] === '--db') o.db = a[++i];
    else if (a[i] === '--batch') o.batch = Math.max(100, parseInt(a[++i], 10) || 5000);
    else if (a[i] === '--apply') o.apply = true;
    else { console.error(`Unknown argument: ${a[i]}`); process.exit(1); }
  }
  if (!o.pgEnv || !Number.isFinite(o.view) || !o.app || !o.db) {
    console.error('Usage: --pg-env <dama config> --view <view_id> --app <app> [--type prod] [--db <dms config>] [--batch 5000] [--apply]');
    process.exit(1);
  }
  return o;
}

/** One old row → a row for the app's table (TARGET_COLUMNS order). */
function mapRow(r, { app, type, pgEnv, view, runaway, isPg = true }) {
  const flags = [];
  if (isBotAgent(r.useragent)) flags.push('bot_ua');
  if (r.device === 'mobile' && DESKTOP_OS.includes(r.os)) flags.push('bot_viewport');
  if (isDevHost(r.host)) flags.push('dev_host');
  if (r.gclid && runaway.has(r.gclid)) flags.push('import_runaway');
  const row = {
    app, type,
    created_at: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    session_id: r.gclid || null,
    event_name: r.event_name || 'pageview',
    url_path: r.url_path, url_query: r.url_query, page_title: r.page_title, host: r.host,
    referrer_domain: r.referrer_domain, referrer_path: r.referrer_path, referrer_query: r.referrer_query,
    browser: r.browser, os: r.os, device: r.device, ip: r.ip || null, user_agent: r.useragent,
    utm_source: r.utm_source, utm_medium: r.utm_medium, utm_campaign: r.utm_campaign, utm_term: r.utm_term, utm_content: r.utm_content,
    flags: flags.join(','),
    bot: isPg ? hasBotFlag(flags.join(',')) : (hasBotFlag(flags.join(',')) ? 1 : 0),
    import_key: `${pgEnv}:${view}:${r.event_id}`,
  };
  return TARGET_COLUMNS.map(c => row[c] ?? (c === 'flags' ? '' : null));
}

async function main() {
  const o = parseArgs();
  const src = getDb(o.pgEnv);
  const dms = getDb(o.db);
  await awaitReady();

  const { rows: [view] } = await src.query('SELECT data_table, table_schema, table_name FROM data_manager.views WHERE view_id = $1', [o.view]);
  if (!view) throw new Error(`No view ${o.view} in ${o.pgEnv}`);
  if (view.table_schema !== 'analytics' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(view.table_name || '')) {
    throw new Error(`View ${o.view}'s table (${view.data_table}) is not an analytics table`);
  }
  const source = `analytics."${view.table_name}"`;
  const total = Number((await src.query(`SELECT count(*) AS n FROM ${source}`)).rows[0].n);
  const runaway = new Set((await src.query(`SELECT gclid FROM ${source} WHERE gclid IS NOT NULL GROUP BY gclid HAVING count(*) > $1`, [RUNAWAY_SESSION])).rows.map(r => r.gclid));

  let splitMode;
  try { splitMode = loadConfig(o.db).splitMode; } catch { splitMode = resolveSplitMode(); }
  const target = (o.apply ? await ensureAnalyticsTable(dms, o.app, dms.type, splitMode) : require('../db/table-resolver').resolveAnalyticsTable(o.app, dms.type, splitMode)).fullName;

  console.log(`${o.apply ? 'IMPORTING' : 'DRY RUN'}: ${o.pgEnv} view ${o.view} (${source}, ${total} rows) → ${o.db} ${target} as app ${o.app}, type ${o.type}`);
  console.log(`  sessions over ${RUNAWAY_SESSION} events (flagged import_runaway): ${runaway.size}`);

  // where live collection began: old rows from then on may have a live twin
  let liveSince = null;
  try {
    const { rows: [r] } = await dms.query(`SELECT min(created_at) AS t FROM ${target} WHERE app = $1 AND type = $2 AND import_key IS NULL`, [o.app, o.type]);
    if (r && r.t) liveSince = new Date(r.t).getTime() - TWIN_SECONDS * 1000;
  } catch { /* no table yet (a dry run before the first pageview): nothing live */ }
  console.log(`  live rows since: ${liveSince ? new Date(liveSince + TWIN_SECONDS * 1000).toISOString() : 'none (every row is imported)'}`);
  const timeOf = (t) => (t instanceof Date ? t.getTime() : new Date(t).getTime());

  /** The live twins of a batch's old rows: a Map of `session|path|event` → [times], each used once. */
  async function liveTwinsOf(oldRows) {
    const sessions = [...new Set(oldRows.filter(r => r.gclid && timeOf(r.created_at) >= liveSince).map(r => r.gclid))];
    const twins = new Map();
    for (let i = 0; i < sessions.length; i += 500) {
      const chunk = sessions.slice(i, i + 500);
      const { rows } = await dms.query(
        `SELECT session_id, url_path, event_name, created_at FROM ${target}
          WHERE app = $1 AND type = $2 AND import_key IS NULL AND session_id IN (${chunk.map((_, j) => `$${j + 3}`).join(', ')})`,
        [o.app, o.type, ...chunk]);
      for (const l of rows) {
        const key = `${l.session_id}|${l.url_path}|${l.event_name}`;
        if (!twins.has(key)) twins.set(key, []);
        twins.get(key).push(timeOf(l.created_at));
      }
    }
    return twins;
  }
  function takeTwin(twins, r) {
    const times = twins.get(`${r.gclid}|${r.url_path}|${r.event_name || 'pageview'}`);
    if (!times) return false;
    const t = timeOf(r.created_at);
    const i = times.findIndex(x => Math.abs(x - t) <= TWIN_SECONDS * 1000);
    if (i < 0) return false;
    times.splice(i, 1);
    return true;
  }

  const ctx = { app: o.app, type: o.type, pgEnv: o.pgEnv, view: o.view, runaway, isPg: dms.type === 'postgres' };
  const flagCounts = {};
  let read = 0, written = 0, twinned = 0, sample = null;
  let after = null;   // keyset: (created_at, event_id)
  for (;;) {
    // the cursor is the timestamp as Postgres prints it: a JS Date would drop the microseconds and re-read rows
    const { rows } = after
      ? await src.query(`SELECT *, created_at::text AS cursor_at FROM ${source} WHERE (created_at, event_id) > ($1::timestamptz, $2) ORDER BY created_at, event_id LIMIT ${o.batch}`, [after.cursor_at, after.event_id])
      : await src.query(`SELECT *, created_at::text AS cursor_at FROM ${source} ORDER BY created_at, event_id LIMIT ${o.batch}`);
    if (!rows.length) break;
    read += rows.length;
    after = rows[rows.length - 1];
    let fresh = rows;
    if (liveSince && rows.some(r => timeOf(r.created_at) >= liveSince)) {
      const twins = await liveTwinsOf(rows);
      fresh = rows.filter(r => !(timeOf(r.created_at) >= liveSince && takeTwin(twins, r)));
      twinned += rows.length - fresh.length;
    }
    process.stdout.write(`\r  read ${read} / ${total}${twinned ? `, ${twinned} already there live` : ''}${o.apply ? `, written ${written}` : ''}`);
    if (!fresh.length) { if (rows.length < o.batch) break; continue; }
    const mapped = fresh.map(r => mapRow({ ...r, ip: r.ip == null ? null : String(r.ip) }, ctx));
    for (const m of mapped) {
      const flags = m[TARGET_COLUMNS.indexOf('flags')];
      for (const f of (flags ? flags.split(',') : ['(clean)'])) flagCounts[f] = (flagCounts[f] || 0) + 1;
    }
    if (!sample) sample = Object.fromEntries(TARGET_COLUMNS.map((c, i) => [c, mapped[0][i]]));
    if (o.apply) {
      // one INSERT per chunk: Postgres takes at most 65,535 parameters a statement (5,000 rows × 24 columns
      // overflowed it on the first production run, 2026-12-08)
      for (let c = 0; c < mapped.length; c += ROWS_PER_INSERT) {
        const values = [];
        const tuples = mapped.slice(c, c + ROWS_PER_INSERT).map((m) => {
          const start = values.length;
          values.push(...m);
          return `(${m.map((_, i) => `$${start + i + 1}`).join(', ')})`;
        });
        const res = await dms.query(`INSERT INTO ${target} (${TARGET_COLUMNS.join(', ')}) VALUES ${tuples.join(', ')} ON CONFLICT (import_key) WHERE import_key IS NOT NULL DO NOTHING`, values);
        written += res.rowCount ?? res.changes ?? 0;
      }
    }
    if (rows.length < o.batch) break;
  }
  process.stdout.write('\n');
  console.log('  rows by flag:', flagCounts);
  if (sample) console.log('  first row:', sample);
  console.log(`  skipped, a live twin already in ${target}: ${twinned}`);
  console.log(o.apply ? `Done: ${written} rows written (${read - twinned - written} imported before, ${twinned} live twins).` : `Would write up to ${read - twinned} rows. Nothing written. Add --apply to import.`);
  process.exit(0);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { mapRow, TARGET_COLUMNS };
