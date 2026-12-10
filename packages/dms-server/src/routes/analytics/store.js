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
 *     dashboard(app, { days, offset, type, filters })   the Analytics page's report: visits, visitors, pageviews,
 *                                    bounce, duration vs the previous window; per-host stacks; top lists; filters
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

// ── the dashboard (src/dms/planning/tasks/current/analytics-page-design-a.md) ───────────────────

/**
 * A visit's channel, from its first row's referrer. Generic rules (no app's names): the first match wins;
 * a referrer that is the visit's own host is Direct, another host of the same app is "Your other sites".
 * The patterns are SQL LIKE patterns over the lower-cased referrer domain.
 */
const CHANNEL_RULES = [
  ['Search', ['google.%', '%.google.%', 'bing.com', '%.bing.com', 'duckduckgo.com', 'search.yahoo.com', '%.search.yahoo.com', 'yahoo.com', 'ecosia.org', 'search.brave.com', 'baidu.com', 'yandex.%', 'startpage.com', 'kagi.com']],
  ['AI assistants', ['chatgpt.com', '%.chatgpt.com', 'chat.openai.com', 'perplexity.ai', '%.perplexity.ai', 'copilot.microsoft.com', 'copilot.com', 'gemini.google.com', 'claude.ai']],
  ['Social', ['facebook.com', '%.facebook.com', 'l.facebook.com', 't.co', 'x.com', 'twitter.com', 'linkedin.com', '%.linkedin.com', 'lnkd.in', 'reddit.com', '%.reddit.com', 'instagram.com', 'youtube.com', '%.youtube.com', 'bsky.app', 'threads.net', 'nextdoor.com']],
  ['Email and work apps', ['mail.%', '%.mail.%', 'outlook.%', '%.outlook.%', '%.office.net', '%.office.com', '%officeapps.live.com', 'teams.%', '%.teams.%', 'com.google.android.gm', 'app.slack.com', 'zoom.us', '%.zoom.us', 'app.goto.com']],
  ['Government', ['%.gov', '%.mil', '%.us', '%.gov.%']],
  ['Education', ['%.edu', '%.edu.%', 'canvas.%', '%.instructure.com', '%brightspace%']],
];
const CHANNELS = ['Direct', 'Your other sites', ...CHANNEL_RULES.map(r => r[0]), 'Other sites'];
const sqlText = (s) => `'${String(s).replace(/'/g, "''")}'`;
const channelCase = (ref, host, hostsSql) => `CASE
      WHEN coalesce(${ref}, '') = '' OR lower(${ref}) = lower(${host}) THEN 'Direct'
      WHEN lower(${ref}) IN (${hostsSql}) THEN 'Your other sites'
${CHANNEL_RULES.map(([name, pats]) => `      WHEN ${pats.map(p => `lower(${ref}) LIKE ${sqlText(p)}`).join(' OR ')} THEN ${sqlText(name)}`).join('\n')}
      ELSE 'Other sites' END`;

/**
 * What a filter can select visits by. `page` = the visit viewed it; every other dimension is the visit's first
 * row (`entry` its first page, `exit` its last). The value '(none)' matches an empty one.
 */
const FILTER_COLUMNS = {
  page: null, entry: 'entry', exit: 'exit_path', host: 'host', referrer: 'referrer', channel: 'channel',
  device: 'device', browser: 'browser', os: 'os', language: 'language', campaign: 'utm_campaign',
};

/** `f=dim:value` / `f=dim:!value` strings → [{ dim, value, not }]; an unknown dimension is a 400. */
function parseFilters(f) {
  const list = (Array.isArray(f) ? f : f ? [f] : []).slice(0, 10);
  return list.map((s) => {
    const i = String(s).indexOf(':');
    const dim = i > 0 ? String(s).slice(0, i) : '';
    if (!(dim in FILTER_COLUMNS)) throw refuse(400, `filter dimension must be one of: ${Object.keys(FILTER_COLUMNS).join(', ')}`);
    let value = String(s).slice(i + 1);
    const not = value.startsWith('!');
    if (not) value = value.slice(1);
    return { dim, value: value.slice(0, 2000), not };
  });
}

/**
 * The visits of one window as SQL: `ev` = its clean rows, numbered within each visit; `vs` = one row per visit
 * (first row's host, referrer, device, …; entry and exit page; events, pageviews, start and end); `m` = the
 * visits the filters select. Returns { sql (the WITH clause), values }.
 */
function visitsSql(app, isPg, table, { days, offset, type, filters }) {
  const { where, values } = scope(app, { days, type, offset });
  const day = isPg ? `to_char(created_at AT TIME ZONE '${reportZone().replace(/'/g, "''")}', 'YYYY-MM-DD')` : 'substr(created_at, 1, 10)';
  const first = (col, as) => `max(CASE WHEN rn = 1 THEN ${col} END) AS ${as || col}`;
  const conds = filters.map(({ dim, value, not }) => {
    if (dim === 'page') {
      values.push(value);
      return `session_id ${not ? 'NOT IN' : 'IN'} (SELECT session_id FROM ev WHERE event_name = 'pageview' AND url_path = $${values.length})`;
    }
    const col = FILTER_COLUMNS[dim];
    if (value === '(none)') return not ? `coalesce(${col}, '') <> ''` : `coalesce(${col}, '') = ''`;
    values.push(value);
    return not ? `coalesce(${col}, '') <> $${values.length}` : `${col} = $${values.length}`;
  });
  const sql = `WITH ev AS (
    SELECT session_id, created_at, event_name, url_path, host, referrer_domain, device, browser, os, language,
           utm_source, utm_medium, utm_campaign, ${isPg ? 'host(ip)' : 'ip'} AS ip, user_agent, ${day} AS day,
           row_number() OVER (PARTITION BY session_id ORDER BY created_at, id) AS rn,
           row_number() OVER (PARTITION BY session_id ORDER BY created_at DESC, id DESC) AS rn_last
      FROM ${table}
     WHERE ${where} AND flags = '' AND session_id IS NOT NULL AND session_id <> ''
  ), vs AS (
    SELECT session_id, count(*) AS events, count(*) FILTER (WHERE event_name = 'pageview') AS pageviews,
           min(created_at) AS started, max(created_at) AS ended,
           ${first('day')}, ${first('host')}, ${first('referrer_domain', 'referrer')}, ${first('device')}, ${first('browser')},
           ${first('os')}, ${first('language')}, ${first('utm_source')}, ${first('utm_medium')}, ${first('utm_campaign')},
           ${first('url_path', 'entry')}, max(CASE WHEN rn_last = 1 THEN url_path END) AS exit_path
      FROM ev GROUP BY session_id
  ), vc AS (
    SELECT vs.*, ${channelCase('referrer', 'host', 'SELECT DISTINCT lower(host) FROM ev WHERE host IS NOT NULL')} AS channel FROM vs
  ), m AS (
    SELECT * FROM vc${conds.length ? ` WHERE ${conds.join(' AND ')}` : ''}
  )`;
  return { sql, values };
}

/** The calendar days a window touches, as the report's day strings (Postgres: the report zone; SQLite: UTC). */
function daysOf(win, isPg) {
  const fmt = isPg
    ? new Intl.DateTimeFormat('en-CA', { timeZone: reportZone(), year: 'numeric', month: '2-digit', day: '2-digit' })
    : null;
  const key = (t) => (fmt ? fmt.format(new Date(t)) : new Date(t).toISOString().slice(0, 10));
  const out = [];
  const end = new Date(win.to).getTime() - 1;
  for (let t = new Date(win.from).getTime(); ; t += 86400000) {
    const k = key(Math.min(t, end));
    if (out[out.length - 1] !== k) out.push(k);
    if (t >= end) break;
  }
  if (out[out.length - 1] !== key(end)) out.push(key(end));
  return out;
}

/**
 * Everything the Analytics page's dashboard shows, for one window and its filters (decision record:
 * analytics-page-design-a.md). Visits are the tracker's session ids; visitors are distinct (day, IP, user agent).
 * `filters`: the `f` query values. Automated traffic is not here: the page reads it from summary().
 */
async function dashboard(app, { days = 30, type = '', offset = 0, filters: f } = {}) {
  const d = clampDays(days);
  const off = clampOffset(offset);
  const filters = parseFilters(f);
  const { db, table } = await tableFor(app);
  const isPg = db.type === 'postgres';
  const num = (v) => Number(v) || 0;
  const LIMIT = 10;
  const durOf = isPg ? 'extract(epoch FROM (ended - started))' : '(julianday(ended) - julianday(started)) * 86400';

  async function measure(o) {
    const { sql, values } = visitsSql(app, isPg, table, { days: d, offset: o, type, filters });
    const q = async (body, extra = []) => (await db.query(`${sql}\n${body}`, [...values, ...extra])).rows;
    const [t] = await q(`SELECT count(*) AS visits, coalesce(sum(pageviews), 0) AS pageviews,
             count(*) FILTER (WHERE events = 1) AS bounces, count(*) FILTER (WHERE events > 1) AS multi FROM m`);
    const [v] = await q(`SELECT count(DISTINCT day || '|' || coalesce(ip, '') || '|' || coalesce(user_agent, '')) AS visitors
        FROM ev WHERE session_id IN (SELECT session_id FROM m)`);
    const multi = num(t.multi);
    const [mid] = multi ? await q(`SELECT ${durOf} AS dur FROM m WHERE events > 1 ORDER BY 1 LIMIT 1 OFFSET ${Math.floor(multi / 2)}`) : [];
    const visits = num(t.visits);
    const totals = {
      visits, visitors: num(v.visitors), pageviews: num(t.pageviews),
      views_per_visit: visits ? Math.round((num(t.pageviews) / visits) * 10) / 10 : 0,
      bounce_rate: visits ? Math.round((100 * num(t.bounces)) / visits) : 0,
      duration_s: mid ? Math.round(num(mid.dur)) : 0,
    };
    const visitsByDayHost = await q(`SELECT day, host, count(*) AS n FROM m GROUP BY day, host`);
    const viewsByDayHost = await q(`SELECT day, host, count(*) AS n FROM ev
        WHERE event_name = 'pageview' AND session_id IN (SELECT session_id FROM m) GROUP BY day, host`);
    return { q, totals, visitsByDayHost, viewsByDayHost };
  }

  const cur = await measure(off);
  const prev = await measure(off + 1);
  const win = windowOf(d, off);
  const pwin = windowOf(d, off + 1);
  const hosts = await stackHostsOf(db, table, app, type);
  const bucket = (h) => (hosts.includes(h) ? h : '(other)');

  const dayList = daysOf(win, isPg);
  const byDay = new Map(dayList.map(k => [k, { day: k, visits: 0, pageviews: 0, hosts: {} }]));
  const hostDays = new Map();   // every host (not bucketed): its visits per day, for the Hosts card
  for (const r of cur.visitsByDayHost) {
    const row = byDay.get(r.day); if (!row) continue;
    const h = r.host || '';
    row.visits += num(r.n);
    const b = bucket(h); (row.hosts[b] ||= { visits: 0, pageviews: 0 }).visits += num(r.n);
    if (!hostDays.has(h)) hostDays.set(h, new Map());
    hostDays.get(h).set(r.day, num(r.n));
  }
  for (const r of cur.viewsByDayHost) {
    const row = byDay.get(r.day); if (!row) continue;
    row.pageviews += num(r.n);
    const b = bucket(r.host || ''); (row.hosts[b] ||= { visits: 0, pageviews: 0 }).pageviews += num(r.n);
  }
  const prevDays = daysOf(pwin, isPg);
  const prevBy = new Map(prevDays.map(k => [k, { day: k, visits: 0, pageviews: 0 }]));
  for (const r of prev.visitsByDayHost) { const row = prevBy.get(r.day); if (row) row.visits += num(r.n); }
  for (const r of prev.viewsByDayHost) { const row = prevBy.get(r.day); if (row) row.pageviews += num(r.n); }

  const q = cur.q;
  const list = (rows, extra = () => ({})) => rows.map(r => ({ value: r.value ?? '', visits: num(r.visits), ...extra(r) }));
  const [pages, entry, exit, channels, referrers, campaigns, devices, browsers, oses, languages, live] = await Promise.all([
    q(`SELECT url_path AS value, count(DISTINCT session_id) AS visits, count(*) AS pageviews FROM ev
        WHERE event_name = 'pageview' AND session_id IN (SELECT session_id FROM m) AND url_path IS NOT NULL
        GROUP BY url_path ORDER BY 2 DESC, 3 DESC LIMIT ${LIMIT}`),
    q(`SELECT entry AS value, count(*) AS visits FROM m WHERE entry IS NOT NULL GROUP BY entry ORDER BY 2 DESC LIMIT ${LIMIT}`),
    q(`SELECT exit_path AS value, count(*) AS visits FROM m WHERE exit_path IS NOT NULL GROUP BY exit_path ORDER BY 2 DESC LIMIT ${LIMIT}`),
    q(`SELECT channel AS value, count(*) AS visits FROM m GROUP BY channel ORDER BY 2 DESC`),
    q(`SELECT referrer AS value, max(channel) AS channel, count(*) AS visits FROM m
        WHERE channel NOT IN ('Direct') GROUP BY referrer ORDER BY 3 DESC LIMIT ${LIMIT}`),
    q(`SELECT utm_campaign AS value, max(utm_source) AS source, max(utm_medium) AS medium, count(*) AS visits FROM m
        WHERE coalesce(utm_campaign, '') <> '' OR coalesce(utm_source, '') <> '' GROUP BY utm_campaign ORDER BY 4 DESC LIMIT ${LIMIT}`),
    q(`SELECT device AS value, count(*) AS visits FROM m GROUP BY device ORDER BY 2 DESC LIMIT ${LIMIT}`),
    q(`SELECT browser AS value, count(*) AS visits FROM m GROUP BY browser ORDER BY 2 DESC LIMIT ${LIMIT}`),
    q(`SELECT os AS value, count(*) AS visits FROM m GROUP BY os ORDER BY 2 DESC LIMIT ${LIMIT}`),
    q(`SELECT language AS value, count(*) AS visits FROM m GROUP BY language ORDER BY 2 DESC LIMIT ${LIMIT}`),
    off === 0
      ? db.query(`SELECT count(DISTINCT session_id) AS n FROM ${table}
          WHERE app = $1 AND created_at >= $2 AND flags = ''${type ? ' AND type = $3' : ''}`,
          [app, new Date(Date.now() - 5 * 60000).toISOString(), ...(type ? [type] : [])]).then(r => num(r.rows[0]?.n))
      : Promise.resolve(null),
  ]);

  const hostList = [...hostDays.entries()]
    .map(([h, m]) => ({ value: h, visits: [...m.values()].reduce((a, b) => a + b, 0), by_day: dayList.map(k => m.get(k) || 0) }))
    .sort((a, b) => b.visits - a.visits).slice(0, LIMIT);

  return {
    days: d, offset: off, type: type || null, filters,
    from: win.from, to: win.to, prev_from: pwin.from, prev_to: pwin.to,
    hosts,   // the chart's stacked hosts, in colour order; '(other)' is everything else
    channels_known: CHANNELS,
    totals: cur.totals,
    prev_totals: prev.totals,
    by_day: [...byDay.values()],
    prev_by_day: [...prevBy.values()],
    pages: list(pages, r => ({ pageviews: num(r.pageviews) })),
    entry: list(entry), exit: list(exit),
    channels: list(channels),
    referrers: list(referrers, r => ({ channel: r.channel })),
    campaigns: list(campaigns, r => ({ source: r.source || null, medium: r.medium || null })),
    devices: list(devices), browsers: list(browsers), os: list(oses), languages: list(languages),
    host_list: hostList,
    live,
  };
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
  dashboard,
  parseFilters,
  CHANNELS,
  DIMENSIONS,
  appsWithAnalytics,
  refuse,
};
