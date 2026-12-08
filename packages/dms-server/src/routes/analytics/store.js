'use strict';
/**
 * The app's analytics table and its settings (src/dms/planning/tasks/current/platform-web-analytics.md).
 *
 *     insertRows(app, rows)          one multi-row INSERT into the app's table (created on first use)
 *     readSettings(app)              { siteId, settings } — the site row's `analytics_settings`, cached 60 s
 *     writeSettings(app, patch, user)   merge enabled / do_not_track / allowed_hosts / exposures
 *     summary(app, { days, type })   totals, by day, the excluded (flagged) count and the bots among them, the site types seen
 *     newestChromeFor(app)           the newest Chrome in the app's last 30 days, cached an hour (bot_stale)
 *     top(app, { dim, days, type, limit })   top pages / referrers / hosts / devices / browsers / flags
 *     appsWithAnalytics()            the apps that have a table (the copy job walks them)
 *
 * Settings live on the app's site row as `analytics_settings`, NOT in `app_settings` (whose presence
 * switches the page head to the app's manifest): { enabled, do_not_track, allowed_hosts, exposures }.
 * The site row is public (every visitor's browser loads it, and DmsSite reads `enabled` from it), so
 * nothing private goes in here: no emails, no credentials.
 * Counts in reports leave out flagged rows (`flags <> ''`, decision D3) and say how many. `bot` (true when any
 * flag is a bot_ reason) separates the automated traffic from the rest of what is left out (hosts not known,
 * developer machines, runaway imports), for the Analytics page's bot card and for reports in a DataManager.
 */
const { getDb, loadConfig } = require('../../db');
const { ensureAnalyticsTable, resolveAnalyticsTable, resolveSplitMode } = require('../../db/table-resolver');
const { INSERT_COLUMNS } = require('./collect');

const dmsDbEnv = () => process.env.DMS_DB_ENV || 'dms-sqlite';
const dmsDb = () => getDb(dmsDbEnv());
const splitModeOf = () => { try { return loadConfig(dmsDbEnv()).splitMode; } catch { return resolveSplitMode(); } };
// Day boundaries for the by-day counts. Postgres can use a zone; SQLite works in UTC.
const reportZone = () => process.env.DMS_ANALYTICS_TZ || 'America/New_York';

const DEFAULT_SETTINGS = { enabled: true, do_not_track: false, allowed_hosts: [], exposures: [] };
const parseJson = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
const refuse = (status, message) => Object.assign(new Error(message), { status });

async function tableFor(app) {
  const db = dmsDb();
  const t = await ensureAnalyticsTable(db, app, db.type, splitModeOf());
  return { db, table: t.fullName };
}

async function insertRows(app, rows) {
  if (!rows.length) return 0;
  const { db, table } = await tableFor(app);
  const values = [];
  const tuples = rows.map((row) => {
    const start = values.length;
    for (const c of INSERT_COLUMNS) {
      if (c === 'bot') values.push(db.type === 'postgres' ? Boolean(row.bot) : (row.bot ? 1 : 0));
      else values.push(c === 'data' && row.data ? JSON.stringify(row.data) : row[c] ?? (c === 'flags' ? '' : null));
    }
    return `(${INSERT_COLUMNS.map((_, i) => `$${start + i + 1}`).join(', ')})`;
  });
  await db.query(`INSERT INTO ${table} (${INSERT_COLUMNS.join(', ')}) VALUES ${tuples.join(', ')}`, values);
  return rows.length;
}

// ── settings ────────────────────────────────────────────────────────────────────────────────────

async function siteRowOf(app) {
  return require('../appSettings/store').siteRowOf(app);
}

const TTL = 60 * 1000;
const cache = new Map();   // app -> { at, value }

async function readSettings(app, { fresh = false } = {}) {
  const hit = cache.get(app);
  if (!fresh && hit && Date.now() - hit.at < TTL) return hit.value;
  const row = await siteRowOf(app);
  const stored = row ? parseJson(row.data.analytics_settings) || {} : {};
  const value = {
    siteId: row ? row.id : null,
    types: row ? await siteTypesOf(app) : [],
    settings: { ...DEFAULT_SETTINGS, ...stored },
  };
  cache.set(app, { at: Date.now(), value });
  return value;
}

/** The app's site instance types: `prod` for a `prod:site` row. */
async function siteTypesOf(app) {
  const { resolveTable } = require('../../db/table-resolver');
  const db = dmsDb();
  const tbl = resolveTable(app, '', db.type, splitModeOf()).fullName;
  try {
    const { rows } = await db.query(`SELECT type FROM ${tbl} WHERE app = $1 AND type LIKE '%:site'`, [app]);
    return rows.map(r => r.type.slice(0, -':site'.length)).filter(Boolean);
  } catch (e) {
    if (/no such table|does not exist/i.test(e.message)) return [];
    throw e;
  }
}

async function writeSettings(app, patch = {}, user) {
  const { parseHostList } = require('./collect');
  const { siteId, settings } = await readSettings(app, { fresh: true });
  if (!siteId) throw refuse(404, 'This site has no site row');
  const next = { ...settings };
  if ('enabled' in patch) next.enabled = Boolean(patch.enabled);
  if ('do_not_track' in patch) next.do_not_track = Boolean(patch.do_not_track);
  if ('allowed_hosts' in patch) {
    try { next.allowed_hosts = parseHostList(patch.allowed_hosts); } catch (e) { throw refuse(400, e.message); }
  }
  if ('exposures' in patch) next.exposures = Array.isArray(patch.exposures) ? patch.exposures : [];
  const ctl = require('../dms/dms.controller').createController(dmsDbEnv());
  await ctl.setDataById(siteId, { analytics_settings: next }, user, app);
  cache.delete(app);
  if ('allowed_hosts' in patch) await reverifyHosts(app, next.allowed_hosts);
  return next;
}

/**
 * Rows already stored from a host the app now lists lose their `unverified_host` flag, so listing a
 * site's hosts also counts the visits it had before (MitigateNY's first days on the new collector).
 * Patterns as hostMatches: `*.example.gov` matches its subdomains, not the bare name. Returns the count.
 */
async function reverifyHosts(app, patterns = []) {
  if (!patterns.length) return 0;
  const { db, table } = await tableFor(app);
  const values = [app];
  const match = patterns.map((p) => {
    const pat = String(p).trim().toLowerCase();
    values.push(pat.startsWith('*.') ? `%${pat.slice(1)}` : pat);
    return pat.startsWith('*.') ? `lower(host) LIKE $${values.length}` : `lower(host) = $${values.length}`;
  });
  const wrapped = `',' || flags || ','`;
  const stripped = `replace(${wrapped}, ',unverified_host,', ',')`;
  const trimmed = db.type === 'postgres' ? `btrim(${stripped}, ',')` : `trim(${stripped}, ',')`;
  const res = await db.query(
    `UPDATE ${table} SET flags = ${trimmed}
      WHERE app = $1 AND ${wrapped} LIKE '%,unverified_host,%' AND (${match.join(' OR ')})`,
    values,
  );
  const n = res.rowCount ?? res.changes ?? 0;
  if (n) console.log(`[analytics] ${app}: ${n} rows from newly listed hosts are no longer flagged unverified_host`);
  return n;
}

function forgetSettings(app) {
  if (app) { cache.delete(app); chromeCache.delete(app); } else { cache.clear(); chromeCache.clear(); }
}

// ── the newest Chrome in an app's traffic (collect.js bot_stale) ────────────────────────────────
const chromeCache = new Map();   // app -> { at, value }
const CHROME_TTL_MS = 60 * 60 * 1000;

/** The newest Chrome major in real use in the app's last 30 days (collect.newestChromeMajor), cached an hour. */
async function newestChromeFor(app) {
  const hit = chromeCache.get(app);
  if (hit && Date.now() - hit.at < CHROME_TTL_MS) return hit.value;
  let value = null;
  try {
    const { db, table } = await tableFor(app);
    const { rows } = await db.query(
      `SELECT user_agent, count(*) AS n FROM ${table} WHERE app = $1 AND created_at >= $2 AND user_agent LIKE '%Chrome/%' GROUP BY user_agent`,
      [app, sinceIso(30)]);
    value = require('./collect').newestChromeMajor(rows.map(r => [r.user_agent, r.n]));
  } catch (e) {
    console.warn(`[analytics] ${app}: newest Chrome unknown (${e.message})`);
  }
  chromeCache.set(app, { at: Date.now(), value });
  return value;
}

// ── reports ─────────────────────────────────────────────────────────────────────────────────────

const clampDays = (d) => Math.min(Math.max(parseInt(d, 10) || 30, 1), 3650);
const clampOffset = (o) => Math.min(Math.max(parseInt(o, 10) || 0, 0), 1000);
const sinceIso = (days) => new Date(Date.now() - days * 86400000).toISOString();

/**
 * The report window: `days` long, ending now (offset 0) or `offset` windows earlier, so the Analytics page's
 * back / forward buttons step one window at a time. { from, to } as ISO strings; `to` is exclusive.
 */
function windowOf(days, offset = 0) {
  const to = Date.now() - clampOffset(offset) * days * 86400000;
  return { from: new Date(to - days * 86400000).toISOString(), to: new Date(to).toISOString() };
}

/** The WHERE clause every report shares: the app, the window, and optionally one site type. */
function scope(app, { days, type, offset = 0 }, values = []) {
  const { from, to } = windowOf(days, offset);
  values.push(app, from, to);
  let where = `app = $${values.length - 2} AND created_at >= $${values.length - 1} AND created_at < $${values.length}`;
  if (type) { values.push(type); where += ` AND type = $${values.length}`; }
  return { where, values };
}

const STACK_HOSTS = 6;   // hosts the daily chart stacks by; the rest are "other"

/**
 * The hosts the daily chart stacks by: the app's busiest over the last year (clean pageviews), not the
 * window's, so a host keeps its place and colour as the window steps back and forward.
 */
async function stackHostsOf(db, table, app, type) {
  const values = [app, sinceIso(365)];
  let where = 'app = $1 AND created_at >= $2';
  if (type) { values.push(type); where += ' AND type = $3'; }
  const { rows } = await db.query(
    `SELECT host, count(*) AS n FROM ${table}
      WHERE ${where} AND flags = '' AND event_name = 'pageview' AND host IS NOT NULL AND host <> ''
      GROUP BY host ORDER BY n DESC LIMIT ${STACK_HOSTS}`, values);
  return rows.map(r => r.host);
}

async function summary(app, { days = 30, type = '', offset = 0 } = {}) {
  const d = clampDays(days);
  const off = clampOffset(offset);
  const { db, table } = await tableFor(app);
  const isPg = db.type === 'postgres';
  const { where, values } = scope(app, { days: d, type, offset: off });
  const day = isPg ? `to_char(created_at AT TIME ZONE '${reportZone().replace(/'/g, "''")}', 'YYYY-MM-DD')` : 'substr(created_at, 1, 10)';

  const [totals] = (await db.query(`
    SELECT count(*) FILTER (WHERE flags = '') AS events,
           count(*) FILTER (WHERE flags = '' AND event_name = 'pageview') AS pageviews,
           count(DISTINCT CASE WHEN flags = '' THEN session_id END) AS sessions,
           count(*) FILTER (WHERE flags <> '') AS flagged,
           count(*) FILTER (WHERE bot) AS bots,
           count(*) AS everything,
           max(created_at) AS last_event
      FROM ${table} WHERE ${where}`, values)).rows;

  const byDay = (await db.query(`
    SELECT ${day} AS day,
           count(*) FILTER (WHERE flags = '' AND event_name = 'pageview') AS pageviews,
           count(DISTINCT CASE WHEN flags = '' THEN session_id END) AS sessions,
           count(*) FILTER (WHERE flags <> '') AS flagged,
           count(*) FILTER (WHERE bot) AS bots
      FROM ${table} WHERE ${where}
     GROUP BY 1 ORDER BY 1`, values)).rows;

  const types = (await db.query(`
    SELECT type, count(*) FILTER (WHERE flags = '') AS events FROM ${table} WHERE ${scope(app, { days: d, offset: off }).where}
     GROUP BY 1 ORDER BY 2 DESC`, scope(app, { days: d, offset: off }).values)).rows;

  // the daily pageviews again, split by host, for the stacked chart
  const hosts = await stackHostsOf(db, table, app, type);
  const hostValues = [...values];
  const hostList = hosts.map((h) => { hostValues.push(h); return `$${hostValues.length}`; });
  const byDayHost = (await db.query(`
    SELECT ${day} AS day, ${hosts.length ? `CASE WHEN host IN (${hostList.join(', ')}) THEN host ELSE '' END` : `''`} AS host, count(*) AS n
      FROM ${table} WHERE ${where} AND flags = '' AND event_name = 'pageview'
     GROUP BY 1, 2`, hostValues)).rows;
  const hostsByDay = new Map();
  for (const r of byDayHost) {
    if (!hostsByDay.has(r.day)) hostsByDay.set(r.day, {});
    hostsByDay.get(r.day)[r.host || '(other)'] = Number(r.n) || 0;
  }

  const num = (v) => Number(v) || 0;
  const win = windowOf(d, off);
  return {
    days: d,
    offset: off,
    from: win.from,
    to: win.to,
    type: type || null,
    hosts,   // the stacked chart's hosts, in colour order; '(other)' is everything else
    totals: {
      events: num(totals.events), pageviews: num(totals.pageviews), sessions: num(totals.sessions),
      flagged: num(totals.flagged), bots: num(totals.bots), all_events: num(totals.everything), last_event: totals.last_event || null,
    },
    by_day: byDay.map(r => ({ day: r.day, pageviews: num(r.pageviews), sessions: num(r.sessions), flagged: num(r.flagged), bots: num(r.bots), hosts: hostsByDay.get(r.day) || {} })),
    types: types.map(r => ({ type: r.type, events: num(r.events) })),
  };
}

// What a "top" list can be grouped by: the dimension name → its SQL expression (columns only).
const DIMENSIONS = {
  pages: 'url_path',
  referrers: 'referrer_domain',
  hosts: 'host',
  devices: 'device',
  browsers: 'browser',
  os: 'os',
  events: 'event_name',
};

async function top(app, { dim = 'pages', days = 30, type = '', limit = 10, offset = 0 } = {}) {
  const d = clampDays(days);
  const lim = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
  const { db, table } = await tableFor(app);
  if (dim === 'flags') {
    // the excluded rows, by flag (a row can carry several)
    const { where, values } = scope(app, { days: d, type, offset });
    const rows = (await db.query(`SELECT flags, count(*) AS n FROM ${table} WHERE ${where} AND flags <> '' GROUP BY 1`, values)).rows;
    const counts = {};
    for (const r of rows) for (const f of String(r.flags).split(',')) counts[f] = (counts[f] || 0) + Number(r.n);
    return { dim, days: d, rows: Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([value, n]) => ({ value, events: n })) };
  }
  const col = DIMENSIONS[dim];
  if (!col) throw refuse(400, `dim must be one of: ${[...Object.keys(DIMENSIONS), 'flags'].join(', ')}`);
  const { where, values } = scope(app, { days: d, type, offset });
  values.push(lim);
  const rows = (await db.query(`
    SELECT ${col} AS value, count(*) AS events, count(DISTINCT session_id) AS sessions
      FROM ${table} WHERE ${where} AND flags = '' AND ${col} IS NOT NULL AND ${col} <> ''
     GROUP BY 1 ORDER BY 2 DESC LIMIT $${values.length}`, values)).rows;
  return { dim, days: d, rows: rows.map(r => ({ value: r.value, events: Number(r.events), sessions: Number(r.sessions) })) };
}

/** Every app with an analytics table in the DMS database, by the `app` value its rows carry. */
async function appsWithAnalytics() {
  const db = dmsDb();
  const splitMode = splitModeOf();
  const tables = [];
  if (splitMode === 'legacy') {
    tables.push(resolveAnalyticsTable('', db.type, splitMode).fullName);
  } else if (db.type === 'postgres') {
    const { rows } = await db.query(`SELECT table_schema FROM information_schema.tables WHERE table_name = 'analytics' AND table_schema LIKE 'dms\\_%'`);
    for (const r of rows) tables.push(`${r.table_schema}.analytics`);
  } else {
    const { rows } = await db.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'analytics\\_\\_%' ESCAPE '\\'`);
    for (const r of rows) tables.push(r.name);
  }
  const apps = new Set();
  for (const t of tables) {
    try {
      // a per-app table holds one app: its first row says which (DISTINCT would read the whole table)
      const { rows } = await db.query(splitMode === 'legacy' ? `SELECT DISTINCT app FROM ${t}` : `SELECT app FROM ${t} LIMIT 1`);
      for (const r of rows) apps.add(r.app);
    } catch (e) {
      if (!/no such table|does not exist/i.test(e.message)) throw e;
    }
  }
  return [...apps];
}

module.exports = {
  dmsDb,
  dmsDbEnv,
  splitModeOf,
  tableFor,
  insertRows,
  readSettings,
  writeSettings,
  reverifyHosts,
  forgetSettings,
  newestChromeFor,
  siteRowOf,
  summary,
  top,
  DIMENSIONS,
  appsWithAnalytics,
  refuse,
};
