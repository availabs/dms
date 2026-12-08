'use strict';
/**
 * Show an app's analytics in a DataManager pgEnv (platform-web-analytics.md §6; decisions D1, D6).
 * Opt-in: nothing reaches a pgEnv until an admin asks, from Settings → Analytics.
 *
 *     expose({ app, pgEnv, user })        a `data_manager.sources` row (type `dms_analytics`) + one view
 *     unexpose({ app, sourceId, user })   remove them, and the object in the pgEnv's `analytics` schema
 *     syncCopy(app, exposure)             append the rows the copy doesn't have yet
 *     syncAll()                           every copy-mode exposure of every app (the hourly job)
 *     startCopyJob() / stopCopyJob()
 *
 * The view's table is always in the pgEnv's `analytics` schema, as other DAMA analytics views are:
 *   - mode `view`: the pgEnv and the DMS database are one Postgres database. A Postgres VIEW over
 *     `dms_<app>.analytics`; nothing is copied. A view, not the table itself, so deleting the source
 *     from the Datasets pages (which drops its table) drops the view and never the app's rows.
 *   - mode `copy` (D6): another database. A table with the same columns, appended in id order by
 *     syncCopy (hourly, and once at once). The copy's own max(id) is the watermark, so a run after a
 *     restart, or two at once, copies each row once (ON CONFLICT (id) DO NOTHING).
 * The app's own rows are never touched by any of this.
 */
const { getDb } = require('../../db');
// Postgres keeps the first 63 bytes of a name (as db/table-resolver.js pgIdent)
const pgIdent = (name) => (name.length <= 63 ? name : name.slice(0, 63));
const store = require('./store');

// rows per copy INSERT: Postgres takes at most 65,535 parameters a statement (set below, from the columns)
let COPY_BATCH;
const refuse = store.refuse;

// The analytics table's columns for the DataManager (metadata.columns): desc AND description, as the
// Datasets pages read either (dama source metadata visibility).
const COLUMNS = [
  ['id', 'BIGINT', 'Row id in the app\'s analytics table'],
  ['app', 'TEXT', 'DMS app the event belongs to'],
  ['type', 'TEXT', 'Site instance the event came from (prod for prod:site)'],
  ['created_at', 'TIMESTAMPTZ', 'When the event happened (the browser\'s clock, if within 24 hours)'],
  ['session_id', 'TEXT', 'Browser session: renewed after 30 idle minutes'],
  ['event_name', 'TEXT', 'pageview, or a named event'],
  ['url_path', 'TEXT', 'Page path (and hash)'],
  ['url_query', 'TEXT', 'Page query string'],
  ['page_title', 'TEXT', 'Page title'],
  ['host', 'TEXT', 'Host name of the page'],
  ['referrer_domain', 'TEXT', 'Domain of the referring page'],
  ['referrer_path', 'TEXT', 'Path of the referring page'],
  ['referrer_query', 'TEXT', 'Query string of the referring page'],
  ['screen', 'TEXT', 'Screen size, WxH'],
  ['language', 'TEXT', 'Browser language'],
  ['browser', 'TEXT', 'Browser'],
  ['os', 'TEXT', 'Operating system'],
  ['device', 'TEXT', 'desktop, laptop, tablet or mobile'],
  ['ip', 'INET', 'Visitor IP address'],
  ['user_agent', 'TEXT', 'Browser user agent'],
  ['utm_source', 'TEXT', 'utm_source'],
  ['utm_medium', 'TEXT', 'utm_medium'],
  ['utm_campaign', 'TEXT', 'utm_campaign'],
  ['utm_term', 'TEXT', 'utm_term'],
  ['utm_content', 'TEXT', 'utm_content'],
  ['flags', 'TEXT', 'Empty for a clean row; otherwise why it is left out of counts (bot_ua, bot_viewport, bot_hint, bot_stale, unverified_host, dev_host, import_runaway)'],
  ['data', 'JSONB', 'Event properties'],
  ['import_key', 'TEXT', 'Set on rows imported from an older analytics table'],
  // last: CREATE OR REPLACE VIEW can only add columns at the end
  ['bot', 'BOOLEAN', 'Automated traffic: true when any flag is a bot_ reason. Filter bot = false for visitors'],
];
const COLUMN_NAMES = COLUMNS.map(c => c[0]);
COPY_BATCH = Math.floor(65535 / COLUMN_NAMES.length);
const COLUMN_METADATA = COLUMNS.map(([name, type, desc]) => ({ name, display_name: name, type, desc, description: desc }));

const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'app';

/** Whether two Postgres connections reach the same database (not just same-named configs). */
async function sameDatabase(a, b) {
  if (a.type !== 'postgres' || b.type !== 'postgres') return false;
  const probe = async (db) => {
    const { rows: [r] } = await db.query(`SELECT current_database() AS db, inet_server_addr()::text AS addr, inet_server_port() AS port`);
    let sysid = null;
    try { sysid = (await db.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id; } catch { /* needs a privileged role */ }
    return { ...r, sysid };
  };
  const [x, y] = await Promise.all([probe(a), probe(b)]);
  if (x.db !== y.db) return false;
  if (x.sysid && y.sysid) return x.sysid === y.sysid;
  return x.addr === y.addr && String(x.port) === String(y.port);
}

function copyTableSQL(table) {
  const t = `analytics.${quote(table)}`;
  return [
    `CREATE TABLE IF NOT EXISTS ${t} (
      id bigint PRIMARY KEY,
      app text NOT NULL,
      type text NOT NULL,
      created_at timestamp with time zone NOT NULL,
      session_id text, event_name text NOT NULL,
      url_path text, url_query text, page_title text, host text,
      referrer_domain text, referrer_path text, referrer_query text,
      screen text, language text, browser text, os text, device text,
      ip inet, user_agent text,
      utm_source text, utm_medium text, utm_campaign text, utm_term text, utm_content text,
      flags text NOT NULL DEFAULT '', data jsonb, import_key text,
      bot boolean NOT NULL DEFAULT false
    )`,
    `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS bot boolean NOT NULL DEFAULT false`,
    `CREATE INDEX IF NOT EXISTS ${quote(pgIdent(`ix_${table}_created_at`))} ON ${t} (created_at)`,
    `CREATE INDEX IF NOT EXISTS ${quote(pgIdent(`ix_${table}_type_created_at`))} ON ${t} (type, created_at)`,
  ];
}

async function attachedPgEnvs(app) {
  const { attached } = await require('../tenants/pgEnvs').describe(app);
  return attached.map(a => a.pgEnv);
}

async function expose({ app, pgEnv, user }) {
  const name = `${pgEnv || ''}`.trim();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(name)) throw refuse(400, 'Choose a data environment');
  if (!(await attachedPgEnvs(app)).includes(name)) throw refuse(400, `This site does not use the data environment "${name}"`);
  const { settings } = await store.readSettings(app, { fresh: true });
  if ((settings.exposures || []).some(e => e.pgEnv === name)) throw refuse(409, `Analytics are already in "${name}"`);

  const pg = getDb(name);
  if (pg.type !== 'postgres') throw refuse(400, `"${name}" is not a Postgres database`);
  const { db: dms, table: dmsTable } = await store.tableFor(app);
  const mode = (await sameDatabase(dms, pg)) ? 'view' : 'copy';

  const { createDamaSource, createDamaView } = require('../../dama/upload/metadata');
  const source = await createDamaSource({
    name: `${slug(app)}_web_analytics`,
    display_name: `${app} web analytics`,
    // not `analytics`: dms-template maps that type to the old collector's pages (data-types/analytics)
    type: 'dms_analytics',
    description: `Pageviews and events from the ${app} site, recorded by dms-server. ${mode === 'view' ? 'Read live from the site\'s analytics table.' : 'Copied hourly from the site\'s analytics table.'}`,
    user_id: user && user.id,
    categories: [['Analytics']],
    metadata: { columns: COLUMN_METADATA, isEditable: false },
    statistics: { analytics: { app, mode } },
  }, name);
  const view = await createDamaView({ source_id: source.source_id, user_id: user && user.id, metadata: { analytics: { app, mode } } }, name);
  const table = pgIdent(`s${source.source_id}_v${view.view_id}_${slug(app)}_analytics`);

  await pg.query('CREATE SCHEMA IF NOT EXISTS analytics');
  if (mode === 'view') {
    const legacy = store.splitModeOf() === 'legacy';
    // the per-app table holds only this app; the shared legacy one needs the filter
    await pg.query(`CREATE OR REPLACE VIEW analytics.${quote(table)} AS SELECT ${COLUMN_NAMES.join(', ')} FROM ${dmsTable}${legacy ? ` WHERE app = '${app.replace(/'/g, "''")}'` : ''}`);
  } else {
    for (const sql of copyTableSQL(table)) await pg.query(sql);
  }
  await pg.query(`UPDATE data_manager.views SET table_schema = 'analytics', table_name = $1, data_table = $2 WHERE view_id = $3`,
    [table, `analytics.${table}`, view.view_id]);

  const exposure = {
    pgEnv: name, source_id: +source.source_id, view_id: +view.view_id, mode, table: `analytics.${table}`,
    // no email: the site row is read by every visitor's browser (the DataManager source keeps user_id)
    created_at: new Date().toISOString(),
  };
  await store.writeSettings(app, { exposures: [...(settings.exposures || []), exposure] }, user);
  console.log(`[analytics] ${app} shown in ${name} (source ${source.source_id}, view ${view.view_id}, ${mode}) by ${(user && user.email) || '?'}`);
  if (mode === 'copy') syncCopy(app, exposure).catch(e => console.warn(`[analytics] first copy for ${app} → ${name}: ${e.message}`));
  return exposure;
}

async function unexpose({ app, sourceId, user }) {
  const { settings } = await store.readSettings(app, { fresh: true });
  const exposure = (settings.exposures || []).find(e => +e.source_id === +sourceId);
  if (!exposure) throw refuse(404, `No DataManager source ${sourceId} for this site's analytics`);
  const pg = getDb(exposure.pgEnv);
  const [schema, table] = exposure.table.split('.');
  if (schema !== 'analytics') throw refuse(500, `Unexpected table ${exposure.table}`);
  await pg.withTransaction(async (tx) => {
    await tx.query(exposure.mode === 'view' ? `DROP VIEW IF EXISTS analytics.${quote(table)}` : `DROP TABLE IF EXISTS analytics.${quote(table)}`);
    await tx.query('DELETE FROM data_manager.views WHERE source_id = $1', [exposure.source_id]);
    await tx.query('DELETE FROM data_manager.sources WHERE source_id = $1', [exposure.source_id]);
  });
  await store.writeSettings(app, { exposures: settings.exposures.filter(e => e !== exposure) }, user);
  status.delete(`${app}|${exposure.source_id}`);
  console.log(`[analytics] ${app} removed from ${exposure.pgEnv} (source ${exposure.source_id}) by ${(user && user.email) || '?'}`);
  return { removed: exposure };
}

// last run per exposure, for the Settings page: `${app}|${source_id}` -> { at, copied, error, lag }
const status = new Map();
const running = new Set();

async function syncCopy(app, exposure) {
  if (exposure.mode !== 'copy') return { copied: 0 };
  const key = `${app}|${exposure.source_id}`;
  if (running.has(key)) return { copied: 0, busy: true };
  running.add(key);
  let copied = 0;
  try {
    const pg = getDb(exposure.pgEnv);
    const [, table] = exposure.table.split('.');
    const target = `analytics.${quote(table)}`;
    const exists = (await pg.query(`SELECT to_regclass($1) AS t`, [target])).rows[0].t;
    if (!exists) throw new Error(`${exposure.table} is gone from ${exposure.pgEnv} (was the source deleted there?)`);
    await pg.query(`ALTER TABLE ${target} ADD COLUMN IF NOT EXISTS bot boolean NOT NULL DEFAULT false`);   // copies made before 2026-12-08
    const { db: dms, table: dmsTable } = await store.tableFor(app);
    let after = Number((await pg.query(`SELECT coalesce(max(id), 0) AS id FROM ${target}`)).rows[0].id);
    for (;;) {
      const { rows } = await dms.query(`SELECT ${COLUMN_NAMES.join(', ')} FROM ${dmsTable} WHERE app = $1 AND id > $2 ORDER BY id LIMIT ${COPY_BATCH}`, [app, after]);
      if (!rows.length) break;
      const values = [];
      const tuples = rows.map((r) => {
        const start = values.length;
        for (const c of COLUMN_NAMES) {
          let v = r[c];
          if (c === 'data' && v != null && typeof v !== 'string') v = JSON.stringify(v);
          if (c === 'created_at' && v instanceof Date) v = v.toISOString();
          if (c === 'bot') v = Boolean(v);
          values.push(v ?? (c === 'flags' ? '' : null));
        }
        return `(${COLUMN_NAMES.map((_, i) => `$${start + i + 1}`).join(', ')})`;
      });
      const res = await pg.query(`INSERT INTO ${target} (${COLUMN_NAMES.join(', ')}) VALUES ${tuples.join(', ')} ON CONFLICT (id) DO NOTHING`, values);
      copied += res.rowCount ?? rows.length;
      after = Number(rows[rows.length - 1].id);
      if (rows.length < COPY_BATCH) break;
    }
    const at = new Date().toISOString();
    await pg.query(`UPDATE data_manager.views SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('analytics', COALESCE(metadata->'analytics', '{}'::jsonb) || $1::jsonb) WHERE view_id = $2`,
      [JSON.stringify({ last_copied_at: at, last_copied_id: after }), exposure.view_id]);
    status.set(key, { at, copied, error: null, last_id: after });
    return { copied };
  } catch (e) {
    status.set(key, { at: new Date().toISOString(), copied, error: e.message });
    throw e;
  } finally {
    running.delete(key);
  }
}

/** The exposures with how they're doing (the Settings page). */
async function describeExposures(app, exposures = []) {
  const { db: dms, table: dmsTable } = await store.tableFor(app);
  const [{ id: newest } = {}] = (await dms.query(`SELECT max(id) AS id FROM ${dmsTable} WHERE app = $1`, [app])).rows;
  return exposures.map((e) => {
    const s = status.get(`${app}|${e.source_id}`) || null;
    return { ...e, status: s, lag: e.mode === 'copy' && s && s.last_id != null && newest != null ? Math.max(0, Number(newest) - s.last_id) : null };
  });
}

async function syncAll() {
  for (const app of await store.appsWithAnalytics()) {
    let settings;
    try { ({ settings } = await store.readSettings(app, { fresh: true })); } catch (e) { console.warn(`[analytics] ${app}: ${e.message}`); continue; }
    for (const e of settings.exposures || []) {
      if (e.mode !== 'copy') continue;
      try {
        const { copied } = await syncCopy(app, e);
        if (copied) console.log(`[analytics] ${app} → ${e.pgEnv} ${e.table}: ${copied} rows copied`);
      } catch (err) { console.warn(`[analytics] ${app} → ${e.pgEnv} ${e.table}: ${err.message}`); }
    }
  }
}

let timer = null;
function startCopyJob() {
  if (timer) return;
  const minutes = Math.max(1, parseInt(process.env.DMS_ANALYTICS_COPY_INTERVAL_MIN, 10) || 60);
  timer = setInterval(() => { syncAll().catch(e => console.warn(`[analytics] copy job: ${e.message}`)); }, minutes * 60 * 1000);
  timer.unref();
}
function stopCopyJob() { if (timer) clearInterval(timer); timer = null; }

module.exports = { expose, unexpose, syncCopy, syncAll, describeExposures, sameDatabase, startCopyJob, stopCopyJob, COLUMNS, COLUMN_NAMES, COLUMN_METADATA, attachedPgEnvs };
