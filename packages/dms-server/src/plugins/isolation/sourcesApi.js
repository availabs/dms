/**
 * The structured source API: rows of DAMA sources read and written by the server on a plugin's behalf, with limits.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design D, phase P5).
 *
 * A plugin without the `sql` capability reaches its data only here. It may read and write the views of its own
 * sources (`metadata.dms_plugin` = its name) and read the views of the sources it declared (`sourcesRead`).
 * Every column name is checked against the table's real columns, every value is a bind parameter, a query returns
 * at most `MAX_ROWS` rows, a write touches at most `MAX_ROWS` rows and needs a filter, and on Postgres each
 * statement runs with a statement timeout the plugin cannot change (it never sees the connection).
 *
 * Also offered to first-party (T0) plugins through `host.sources`, so a plugin written against it can move tiers.
 */

const { getDb } = require('../../db');
const PG = require('./pg');

const MAX_OFFSET = 100000;
const MAX_ROWS = 1000;
const TIMEOUT_MS = 15000;
const COL = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const qi = (s) => `"${String(s).replace(/"/g, '""')}"`;
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const rowsOf = (r) => (Array.isArray(r) ? r : r?.rows || []);
const parse = (v) => { if (typeof v !== 'string') return v || {}; try { return JSON.parse(v); } catch { return {}; } };

async function viewOf(db, viewId) {
  const pg = db.type === 'postgres';
  const [v] = rowsOf(await db.query(`
    SELECT v.view_id, v.source_id, v.table_schema, v.table_name, s.name AS source_name, s.metadata AS source_metadata
    FROM ${pg ? 'data_manager.views' : 'views'} v JOIN ${pg ? 'data_manager.sources' : 'sources'} s ON s.source_id = v.source_id
    WHERE v.view_id = $1`, [+viewId]));
  if (!v) throw bad(`no view ${viewId}`, 404);
  return v;
}

/** Whether `plugin` owns the source (stamped when it created it) and so may write its views. */
const ownsSource = (plugin, sourceMetadata) => parse(sourceMetadata).dms_plugin === plugin;

async function tableExists(db, v) {
  const rows = db.type === 'postgres'
    ? rowsOf(await db.query(`SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2`, [v.table_schema || 'public', v.table_name]))
    : rowsOf(await db.query(`SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = $1`, [v.table_name]));
  return rows.length > 0;
}

async function access(db, spec, viewId, write) {
  const v = await viewOf(db, viewId);
  const own = ownsSource(spec.name, v.source_metadata);
  if (!own && (write || !spec.sourcesRead.includes(v.source_name))) {
    throw bad(write ? `view ${viewId} is not one of ${spec.name}'s sources` : `view ${viewId}: ${spec.name} has not declared it reads "${v.source_name}"`, 403);
  }
  // A new view can name a table that isn't made yet (createDamaView fills in a default name): say so here, as for a
  // view naming none, rather than let the query fail in the database adapter, which logs it as a server error
  // (stage4-app-platform-gaps.md: the "no such table" line at a plugin's first start).
  if (!v.table_name || !(await tableExists(db, v))) throw bad(`view ${viewId} has no table yet`, 409);
  if (write && db.type === 'postgres' && spec.isolated && !(await PG.isOwnedTable(db, spec.name, v.table_schema, v.table_name))) {
    throw bad(`view ${viewId}'s table is not a table the server owns for ${spec.name} (create or adopt it through host.tables)`, 409);
  }
  const table = db.type === 'postgres' ? `${qi(v.table_schema)}.${qi(v.table_name)}` : qi(v.table_name);
  return { v, table };
}

async function columnsOf(db, v) {
  const rows = db.type === 'postgres'
    ? rowsOf(await db.query(`SELECT column_name AS name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2`, [v.table_schema, v.table_name]))
    : rowsOf(await db.query(`SELECT name FROM pragma_table_info($1)`, [v.table_name]));
  return new Set(rows.map(r => r.name));
}

function checkCols(cols, names, what) {
  for (const n of names) if (!COL.test(n) || !cols.has(n)) throw bad(`${what}: no column "${n}"`);
}

/** `{ col: value }` or `{ col: [values] }` → a WHERE clause on bind parameters (an empty filter is refused for writes). */
function whereOf(cols, filter, params) {
  const keys = Object.keys(filter || {});
  checkCols(cols, keys, 'filter');
  const parts = keys.map(k => {
    const val = filter[k];
    if (val === null) return `${qi(k)} IS NULL`;
    if (Array.isArray(val)) {
      if (!val.length) return 'FALSE';
      const ph = val.map(x => { params.push(x); return `$${params.length}`; });
      return `${qi(k)} IN (${ph.join(', ')})`;
    }
    params.push(val);
    return `${qi(k)} = $${params.length}`;
  });
  return parts.length ? `WHERE ${parts.join(' AND ')}` : '';
}

async function run(db, sql, params) {
  if (db.type !== 'postgres') return rowsOf(await db.query(sql, params));
  return db.withTransaction(async (tx) => {
    await tx.query(`SET LOCAL statement_timeout = ${TIMEOUT_MS}`);
    return rowsOf(await tx.query(sql, params));
  });
}

function createSourcesApi(spec) {
  const dbFor = (pgEnv) => { if (typeof pgEnv !== 'string' || !pgEnv) throw bad('pgEnv'); return getDb(pgEnv); };
  return {
    /** The plugin's own sources and the declared ones, with their views. */
    async list(pgEnv) {
      const db = dbFor(pgEnv);
      const pg = db.type === 'postgres';
      const rows = rowsOf(await db.query(`
        SELECT s.source_id, s.name, s.type, s.metadata, v.view_id, v.version
        FROM ${pg ? 'data_manager.sources' : 'sources'} s LEFT JOIN ${pg ? 'data_manager.views' : 'views'} v ON v.source_id = s.source_id
        ORDER BY s.source_id, v.view_id`));
      const out = new Map();
      for (const r of rows) {
        const own = ownsSource(spec.name, r.metadata);
        if (!own && !spec.sourcesRead.includes(r.name)) continue;
        if (!out.has(r.source_id)) out.set(r.source_id, { source_id: r.source_id, name: r.name, type: r.type, own, views: [] });
        if (r.view_id) out.get(r.source_id).views.push({ view_id: r.view_id, version: r.version });
      }
      return [...out.values()];
    },
    async query(pgEnv, { view_id, columns, filter, orderBy, limit = 100, offset = 0 } = {}) {
      const db = dbFor(pgEnv);
      const { v, table } = await access(db, spec, view_id, false);
      const cols = await columnsOf(db, v);
      const select = Array.isArray(columns) && columns.length ? (checkCols(cols, columns, 'columns'), columns.map(qi).join(', ')) : '*';
      const params = [];
      const where = whereOf(cols, filter, params);
      const order = (Array.isArray(orderBy) ? orderBy : []).map(([c, dir]) => {
        checkCols(cols, [c], 'orderBy');
        return `${qi(c)} ${String(dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC'}`;
      });
      const lim = Math.max(1, Math.min(MAX_ROWS, Number(limit) || 100));
      const off = Math.min(MAX_OFFSET, Math.max(0, Math.floor(Number(offset) || 0)));   // a huge OFFSET scans the table (review finding 9)
      return run(db, `SELECT ${select} FROM ${table} ${where} ${order.length ? `ORDER BY ${order.join(', ')}` : ''} LIMIT ${lim} OFFSET ${off}`, params);
    },
    async insert(pgEnv, { view_id, rows } = {}) {
      const db = dbFor(pgEnv);
      const { v, table } = await access(db, spec, view_id, true);
      if (!Array.isArray(rows) || !rows.length) return { inserted: 0 };
      if (rows.length > MAX_ROWS) throw bad(`at most ${MAX_ROWS} rows per insert`);
      const cols = await columnsOf(db, v);
      const names = [...new Set(rows.flatMap(r => Object.keys(r || {})))];
      checkCols(cols, names, 'rows');
      const params = [];
      const values = rows.map(r => `(${names.map(n => { params.push(r[n] === undefined ? null : (r[n] && typeof r[n] === 'object' ? JSON.stringify(r[n]) : r[n])); return `$${params.length}`; }).join(', ')})`);
      const out = await run(db, `INSERT INTO ${table} (${names.map(qi).join(', ')}) VALUES ${values.join(', ')}`, params);
      return { inserted: rows.length, ...(out.length ? { rows: out } : {}) };
    },
    async update(pgEnv, { view_id, filter, set } = {}) {
      const db = dbFor(pgEnv);
      const { v, table } = await access(db, spec, view_id, true);
      const cols = await columnsOf(db, v);
      const keys = Object.keys(set || {});
      if (!keys.length) throw bad('update: set { column: value }');
      checkCols(cols, keys, 'set');
      if (!Object.keys(filter || {}).length) throw bad('update: a filter is required');
      const countParams = [];
      const [{ n }] = await run(db, `SELECT count(*) AS n FROM ${table} ${whereOf(cols, filter, countParams)}`, countParams);
      if (+n > MAX_ROWS) throw bad(`update would change ${n} rows (at most ${MAX_ROWS})`);
      const params = [];
      const sets = keys.map(k => { params.push(set[k] && typeof set[k] === 'object' ? JSON.stringify(set[k]) : set[k]); return `${qi(k)} = $${params.length}`; });
      const where = whereOf(cols, filter, params);
      await run(db, `UPDATE ${table} SET ${sets.join(', ')} ${where}`, params);
      return { updated: +n };
    },
    async delete(pgEnv, { view_id, filter } = {}) {
      const db = dbFor(pgEnv);
      const { v, table } = await access(db, spec, view_id, true);
      const cols = await columnsOf(db, v);
      if (!Object.keys(filter || {}).length) throw bad('delete: a filter is required');
      const params = [];
      const where = whereOf(cols, filter, params);
      const [{ n }] = await run(db, `SELECT count(*) AS n FROM ${table} ${where}`, params);
      if (+n > MAX_ROWS) throw bad(`delete would remove ${n} rows (at most ${MAX_ROWS})`);
      await run(db, `DELETE FROM ${table} ${where}`, params);
      return { deleted: +n };
    },
  };
}

module.exports = { createSourcesApi, ownsSource, MAX_ROWS };
