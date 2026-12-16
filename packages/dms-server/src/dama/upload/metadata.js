/**
 * DAMA source and view creation for external datasets.
 * Creates records in data_manager.sources and data_manager.views.
 */

const { getDb } = require('../../db');
const { nameToSlug } = require('../../db/type-utils');
const { normalizeProducedBy, assertViewsExist, parseDependencies } = require('../lineage');

const DEFAULT_SCHEMA = 'gis_datasets';

// Postgres caps identifiers at 63 chars (NAMEDATALEN-1). Reserve room for the
// `s{source_id}_v{view_id}_` prefix; with worst-case 7-digit IDs that's
// `s9999999_v9999999_` = 18 chars. Cap the source-name slug at 40 to keep
// us comfortably under 63.
const MAX_NAME_SLUG_LEN = 40;

// Where a source with no categories of its own lands.
//
// A source created with NULL categories is invisible in the default listing and
// impossible to govern — 137 of 367 sources on hazmit_dama are in that state, and
// 54 of them are dev leftovers that reached the catalog because nothing stood
// between "upload succeeded" and "everyone sees it". Defaulting to the sandbox
// lifecycle puts a new source SOMEWHERE: findable under Sandbox, excluded from
// the curated catalog until a human promotes it.
//
// Applied here rather than in each upload route because `createDamaSource` is the
// single INSERT into data_manager.sources — the three callers (file_upload,
// two GIS publish paths) all pass categories straight from the client, so a
// route-level default would be a convention, not a guarantee.
//
// Per ENV, not per pattern: a source is created in an env before it belongs to
// any pattern, so there is no pattern to read. `settings.default_new_source_categories`
// overrides; an explicit [] restores the old behaviour (arrive uncategorized).
const DEFAULT_NEW_SOURCE_CATEGORIES = [['Sandbox']];

// Types that are already governed by `settings.hidden_source_types` and carry
// their own marker category. Adding `Sandbox` to 11,067 upload rows would be
// noise, and they are excluded from the enumeration server-side anyway.
const NO_DEFAULT_CATEGORY_TYPES = ['file_upload'];

/**
 * Categories to stamp on a source created without any. Reads
 * `settings.default_new_source_categories`; an explicit `[]` means "leave them
 * null" and is honoured, a missing/malformed value falls back to the default.
 * `db` is the caller's handle (a `tx` inside withTransaction): an adapter query
 * from inside its own transaction throws on SQLite, which would silently fall
 * back to the default here.
 */
async function getDefaultNewSourceCategories(pgEnv, db) {
  try {
    // Required lazily: uda.tasks.controller pulls in the task machinery, and
    // this module is loaded by the upload routes at boot.
    const { getSettings } = require('../../routes/uda/uda.tasks.controller');
    const raw = await getSettings(pgEnv, db);
    const settings = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
    const cats = settings?.default_new_source_categories;
    if (!Array.isArray(cats)) return DEFAULT_NEW_SOURCE_CATEGORIES;
    return cats.filter(c => Array.isArray(c) && c.length && typeof c[0] === 'string');
  } catch {
    return DEFAULT_NEW_SOURCE_CATEGORIES;
  }
}

// Plain-identifier guard for anything interpolated into DDL (see cloneViewTable).
const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A source's stored auth_permissions, parsed (SQLite returns the column as text).
 * Throws when the source doesn't exist.
 */
async function readAuthPermissions(db, sourceId) {
  const table = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const { rows } = await db.query(`SELECT auth_permissions FROM ${table} WHERE source_id = $1`, [+sourceId]);
  if (!rows.length) throw new Error(`authPermissionsFrom: source ${sourceId} does not exist`);
  const ap = rows[0].auth_permissions;
  if (typeof ap === 'string') { try { return JSON.parse(ap); } catch { return null; } }
  return ap ?? null;
}

/**
 * Create a new source record.
 * @param {Object} values - { name, display_name, type, description, user_id, ... }
 *   - `db`: optional handle to run on (a `tx` from withTransaction); default getDb(pgEnv).
 *   - `authPermissionsFrom`: a source id whose auth_permissions the new source copies, e.g. a
 *     pipeline's child sources copying the parent's. Ignored when `authPermissions` is given.
 * @param {string} pgEnv - Database config name
 * @returns {Object} Created source row
 */
async function createDamaSource(values, pgEnv) {
  const db = values.db || getDb(pgEnv);
  const table = db.type === 'postgres' ? 'data_manager.sources' : 'sources';

  const { name, display_name, type, description, user_id, metadata, categories } = values;

  // Default auth: if user_id provided, give them full access
  let statistics = values.statistics || null;
  if (!statistics && user_id) {
    statistics = { auth: { users: { [user_id]: '10' }, groups: {} } };
  }

  // JSONB columns need explicit JSON.stringify — node-postgres serializes JS arrays
  // as PostgreSQL array literals ('{{"x"}}'), which isn't valid JSON and fails the
  // jsonb cast. Applies to nested categories like [['Uploaded File']].
  // New-source default: PRIVATE + creator-owned (authPermissions string-permission model). The
  // creator gets full access; public is revoked (`public: []`) so the pattern's public:[view-source]
  // baseline can't expose a fresh upload — others are granted intentionally. (datasets-permissions-model)
  const inherited = !values.authPermissions && values.authPermissionsFrom != null
    ? await readAuthPermissions(db, values.authPermissionsFrom)
    : null;
  const authPermissions = values.authPermissions || inherited ||
    { users: user_id ? { [user_id]: ['*'] } : {}, groups: { public: [] } };

  const statisticsJson = statistics ? JSON.stringify(statistics) : null;
  // Every new source says whether it is editable, internal or external, in the same place
  // (`metadata.isEditable`; planning/tasks/current/source-editable-flag-everywhere.md). An external source
  // starts NOT editable: an author turns Editable on from its admin page, which needs a primary key first.
  // Applied here for the same reason as the categories default below: this is the single INSERT.
  const metadataObject = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : null;
  const metadataJson = JSON.stringify(
    metadataObject ? (typeof metadataObject.isEditable === 'boolean' ? metadataObject : { ...metadataObject, isEditable: false })
      : metadata ? metadata   // not a plain object: stored as given, as before
      : { isEditable: false });

  // Sandbox-by-default (see DEFAULT_NEW_SOURCE_CATEGORIES). Only when the caller
  // supplied nothing — an explicit choice always wins.
  const hasCategories = Array.isArray(categories) && categories.length;
  const effectiveCategories = hasCategories
    ? categories
    : (NO_DEFAULT_CATEGORY_TYPES.includes(type) ? null : await getDefaultNewSourceCategories(pgEnv, db));
  const categoriesJson = effectiveCategories && effectiveCategories.length
    ? JSON.stringify(effectiveCategories)
    : null;
  const authPermissionsJson = JSON.stringify(authPermissions);

  // Try insert, on duplicate name append _N suffix. Inside a caller's Postgres transaction a failed
  // INSERT aborts the whole transaction, so each attempt runs under a savepoint there and a
  // duplicate rolls back only that attempt. SQLite rolls back just the failed statement.
  const savepoint = db.type === 'postgres' && typeof db.afterCommit === 'function'; // a withTransaction tx
  let sourceName = name;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      if (savepoint) await db.query('SAVEPOINT dama_create_source');
      const { rows } = await db.query(`
        INSERT INTO ${table} (name, display_name, type, description, user_id, statistics, metadata, categories, auth_permissions)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *
      `, [sourceName, display_name || null, type || null, description || null, user_id || null,
          statisticsJson, metadataJson, categoriesJson, authPermissionsJson]);
      if (savepoint) await db.query('RELEASE SAVEPOINT dama_create_source');

      return rows[0];
    } catch (err) {
      if (savepoint) await db.query('ROLLBACK TO SAVEPOINT dama_create_source');
      if (err.code === '23505' || (err.message && err.message.includes('UNIQUE constraint'))) {
        // Duplicate name — append suffix and retry
        attempt++;
        sourceName = `${name}_${attempt + 1}`;
        console.log(`[metadata] Source name "${name}" taken, trying "${sourceName}"`);
      } else {
        throw err;
      }
    }
  }

  throw new Error(`Could not create source — name "${name}" and variants are all taken`);
}

/**
 * Look up the source name so the generated table name can include it.
 * Returns null if the source row doesn't exist or has no name.
 */
async function fetchSourceName(db, source_id) {
  const sourcesTable = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const { rows } = await db.query(
    `SELECT name FROM ${sourcesTable} WHERE source_id = $1`,
    [source_id]
  );
  return rows[0]?.name || null;
}

/**
 * Build the per-view physical table name.
 *
 * Convention: `s{source_id}_v{view_id}_{source_name_slug}` — the slug
 * makes per-view tables human-readable when poking around the DB,
 * which is the predominant pattern in older AVAIL datasets. Falls back
 * to `s{source_id}_v{view_id}` when the source has no usable name.
 *
 * Slug is sanitized via `nameToSlug` and length-capped at
 * MAX_NAME_SLUG_LEN to keep the full identifier under Postgres's 63-char
 * limit. If the slug ends up empty after sanitization, omit the suffix.
 */
function buildViewTableName(source_id, view_id, source_name) {
  const base = `s${source_id}_v${view_id}`;
  if (!source_name) return base;
  // nameToSlug strips non-alnum but keeps underscores; trim leading/trailing
  // underscores AND any all-underscore residue ('!!!---' → '___' → '') so a
  // pathological name doesn't produce ugly trailing underscores in the table.
  const slug = nameToSlug(source_name)
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_NAME_SLUG_LEN)
    .replace(/_+$/, ''); // re-trim trailing underscores after slice
  return slug ? `${base}_${slug}` : base;
}

/**
 * Create a new view record with auto-generated table name.
 * Table goes in the gis_datasets schema by default.
 * @param {Object} values - { source_id, user_id, etl_context_id, metadata, view_dependencies, produced_by }
 *   - `view_dependencies`: the exact input view ids this view is built from. Every id must exist.
 *   - `produced_by`: `{view_id, output?, stage?}`, the run view (a view of the pipeline's parent
 *     source) that produced this view. Stored at `metadata.produced_by`; the run view must exist.
 *     Lineage lives on views (see ../lineage.js), so neither is ever written to a source.
 *   - `db`: optional handle to run on (a `tx` from withTransaction); default getDb(pgEnv).
 * @param {string} pgEnv - Database config name
 * @returns {Object} Created view row with table_schema and table_name set
 */
async function createDamaView(values, pgEnv) {
  const db = values.db || getDb(pgEnv);
  const table = db.type === 'postgres' ? 'data_manager.views' : 'views';

  const { source_id, user_id, etl_context_id } = values;

  const dependencies = values.view_dependencies == null ? null : parseDependencies(values.view_dependencies);
  const producedBy = normalizeProducedBy(values.produced_by ?? values.metadata?.produced_by);
  await assertViewsExist(db, dependencies || [], 'view_dependencies');
  if (producedBy) await assertViewsExist(db, [producedBy.view_id], 'produced_by');
  const metadata = producedBy ? { ...(values.metadata || {}), produced_by: producedBy } : values.metadata;

  // metadata is JSONB — explicit stringify (see createDamaSource note).
  // view_dependencies is INTEGER[] — pg driver handles arrays → PG array literals natively.
  const metadataJson = metadata ? JSON.stringify(metadata) : null;

  const { rows } = await db.query(`
    INSERT INTO ${table} (source_id, user_id, etl_context_id, metadata, view_dependencies)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING *
  `, [source_id, user_id || null, etl_context_id || null, metadataJson, dependencies]);

  const view = rows[0];

  // Look up the source name so we can include a slug in the table name —
  // standard AVAIL convention for human-readable per-view tables. Best-effort:
  // if the lookup fails for any reason we fall back to the legacy short shape.
  let sourceName = null;
  try {
    sourceName = await fetchSourceName(db, view.source_id);
  } catch (err) {
    console.warn(`[metadata] Could not fetch source name for source_id=${view.source_id}: ${err.message}`);
  }

  const tableName = buildViewTableName(view.source_id, view.view_id, sourceName);

  await db.query(`
    UPDATE ${table}
    SET table_schema = $1, table_name = $2, data_table = $3
    WHERE view_id = $4
  `, [DEFAULT_SCHEMA, tableName, `${DEFAULT_SCHEMA}.${tableName}`, view.view_id]);

  view.table_schema = DEFAULT_SCHEMA;
  view.table_name = tableName;
  view.data_table = `${DEFAULT_SCHEMA}.${tableName}`;

  return view;
}

/**
 * Create a view's physical table by cloning another view's table.
 *
 * This is what makes "new version of an existing dataset" possible without an
 * upload: `createDamaView` registers the view row and names its table, but
 * nothing creates the table itself — every existing caller is an ETL worker
 * that builds it as a side effect of ingesting a file.
 *
 * `LIKE ... INCLUDING ALL` is the whole trick: it copies column types, NOT NULLs,
 * defaults, indexes, constraints and comments, and Postgres auto-generates fresh
 * names for the copied indexes/constraints so nothing collides with the source
 * table's `pk_s10_v10_…`.
 *
 * The one thing INCLUDING ALL gets wrong for our purposes is SERIAL columns: it
 * copies the `nextval('…_source_table_seq')` default VERBATIM, so the clone
 * shares the source table's sequence. Legal, but it makes the new version
 * silently depend on the old one — drop the source view and the clone's inserts
 * start failing. So every sequence-backed default is rewired to a fresh sequence
 * owned by the new table.
 *
 * @param {Object} db - db handle from getDb(pgEnv)
 * @param {Object} spec - { fromSchema, fromTable, toSchema, toTable, withData }
 * @returns {Object} { rowsCopied }
 */
async function cloneViewTable(db, { fromSchema, fromTable, toSchema, toTable, withData = false }) {
  if (db.type !== 'postgres') {
    throw new Error('Cloning a view table is only supported on PostgreSQL sources');
  }
  // Identifiers are interpolated into DDL below. They come from data_manager.views
  // and from buildViewTableName (never from request input), but refusing anything
  // that isn't a plain identifier costs nothing.
  for (const ident of [fromSchema, fromTable, toSchema, toTable]) {
    if (!SAFE_IDENTIFIER.test(ident || '')) throw new Error(`Unsupported identifier: ${ident}`);
  }

  await ensureSchema(db, toSchema);

  const src = `"${fromSchema}"."${fromTable}"`;
  const dst = `"${toSchema}"."${toTable}"`;

  await db.query(`CREATE TABLE ${dst} (LIKE ${src} INCLUDING ALL)`);

  // Rewire inherited sequence defaults onto fresh, clone-owned sequences.
  const { rows: seqCols } = await db.query(`
    SELECT column_name, column_default
    FROM information_schema.columns
    WHERE table_schema = $1 AND table_name = $2
      AND column_default LIKE 'nextval(%'
  `, [toSchema, toTable]);

  for (const { column_name } of seqCols) {
    if (!SAFE_IDENTIFIER.test(column_name)) continue;
    // Postgres truncates over-long sequence names on its own, and OWNED BY ties the
    // sequence's lifetime to the column so dropping the view's table cleans it up.
    const seq = `"${toSchema}"."${toTable}_${column_name}_seq"`;
    await db.query(`CREATE SEQUENCE ${seq}`);
    await db.query(`ALTER TABLE ${dst} ALTER COLUMN "${column_name}" SET DEFAULT nextval('${toSchema}.${toTable}_${column_name}_seq'::regclass)`);
    await db.query(`ALTER SEQUENCE ${seq} OWNED BY ${dst}."${column_name}"`);
  }

  let rowsCopied = 0;
  if (withData) {
    const res = await db.query(`INSERT INTO ${dst} SELECT * FROM ${src}`);
    rowsCopied = res.rowCount || 0;
    // Advance each fresh sequence past the copied values, or the first insert into
    // the duplicate collides with row 1 on its own primary key.
    for (const { column_name } of seqCols) {
      if (!SAFE_IDENTIFIER.test(column_name)) continue;
      await db.query(
        `SELECT setval('${toSchema}.${toTable}_${column_name}_seq', COALESCE((SELECT MAX("${column_name}") FROM ${dst}), 0) + 1, false)`
      );
    }
  }

  return { rowsCopied };
}

// ── Writes to an existing source or view (plugin-host-2b.md) ─────────────────────────────────────────────────
//
// Data types used to write data_manager.sources / views with their own UPDATE statements. These are the calls they
// make instead (host.metadata.*), so that what a plugin may change is one listed set: a later tier can then run a
// plugin under a Postgres role with no write on these tables (dms-plugin-system.md, Level 2).
//
// Not writable here, on purpose: identity and placement (source_id, view_id, source's name / type), who made it
// (user_id), and access (auth_permissions, and the legacy `auth` block inside a source's statistics, which a write
// here keeps as stored whatever it is given). Those stay with the datasets admin and the auth routes.

const VIEW_COLUMNS = ['table_schema', 'table_name', 'data_table', 'version', 'view_dependencies', 'statistics', 'metadata',
  'data_type', 'interval_version', 'geography_version', 'source_url', 'publisher', 'download_url', 'tiles_url',
  'start_date', 'end_date', 'last_updated'];
const SOURCE_COLUMNS = ['display_name', 'description', 'categories', 'update_interval', 'metadata', 'statistics'];
const JSON_COLUMNS = new Set(['statistics', 'metadata', 'categories']);

const viewsTableOf = (db) => (db.type === 'postgres' ? 'data_manager.views' : 'views');
const sourcesTableOf = (db) => (db.type === 'postgres' ? 'data_manager.sources' : 'sources');

function pickColumns(values, allowed, what) {
  const unknown = Object.keys(values).filter(k => !['db', 'view_id', 'source_id'].includes(k) && !allowed.includes(k));
  if (unknown.length) throw new Error(`${what}: cannot set ${unknown.join(', ')} (allowed: ${allowed.join(', ')})`);
  return allowed.filter(k => values[k] !== undefined);
}

/**
 * Set columns of an existing view: its table (table_schema / table_name / data_table), version, view_dependencies,
 * statistics, metadata (replaced whole; use mergeDamaViewMetadata to add keys), and the descriptive columns.
 * view_dependencies are checked like createDamaView's (every id must be a view).
 *
 * @param {object} values - { view_id, db?, ...columns }
 * @returns the updated view row
 */
async function updateDamaView(values, pgEnv) {
  const db = values.db || getDb(pgEnv);
  const viewId = Number(values.view_id);
  if (!Number.isInteger(viewId) || viewId <= 0) throw new Error('updateDamaView: a view_id is required');
  const cols = pickColumns(values, VIEW_COLUMNS, 'updateDamaView');
  if (!cols.length) return null;
  if (values.statistics && typeof values.statistics === 'object' && 'auth' in values.statistics) {
    throw new Error('updateDamaView: statistics.auth is access, not a statistic; grants are set through the auth routes');
  }
  const params = [];
  const sets = cols.map((c) => {
    let v = values[c];
    if (c === 'view_dependencies') {
      v = v == null ? null : parseDependencies(v);
    } else if (JSON_COLUMNS.has(c) && v != null && typeof v !== 'string') {
      v = JSON.stringify(v);
    }
    params.push(v);
    return `${c} = $${params.length}`;
  });
  if (cols.includes('view_dependencies') && params[cols.indexOf('view_dependencies')]) {
    await assertViewsExist(db, params[cols.indexOf('view_dependencies')], 'view_dependencies');
  }
  params.push(viewId);
  const { rows } = await db.query(
    `UPDATE ${viewsTableOf(db)} SET ${sets.join(', ')} WHERE view_id = $${params.length} RETURNING *`, params);
  if (!rows.length) throw new Error(`updateDamaView: no view ${viewId}`);
  return rows[0];
}

/**
 * Add keys to a view's or source's metadata, keeping the rest: a top-level merge (`{ ...current, ...patch }`), the
 * same on both databases (Postgres `||`; SQLite reads and writes through the caller's connection, which is a
 * transaction's when `db` is a `tx`). A key set to null is stored as null, not removed.
 * Returns the merged metadata, or null when `unlessHas` stopped the write or the row does not exist.
 */
async function mergeMetadata(db, kind, id, patch, unlessHas) {
  const table = kind === 'view' ? viewsTableOf(db) : sourcesTableOf(db);
  const idCol = kind === 'view' ? 'view_id' : 'source_id';
  const parseObj = (v) => (typeof v === 'string' ? (v ? JSON.parse(v) : {}) : (v || {}));
  if (db.type === 'postgres') {
    const guard = unlessHas == null ? '' : ` AND (metadata IS NULL OR NOT (metadata ? '${unlessHas}'))`;
    const { rows } = await db.query(
      `UPDATE ${table} SET metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb WHERE ${idCol} = $2${guard} RETURNING metadata`,
      [JSON.stringify(patch), id]);
    return rows.length ? parseObj(rows[0].metadata) : null;
  }
  const { rows } = await db.query(`SELECT metadata FROM ${table} WHERE ${idCol} = $1`, [id]);
  if (!rows.length) return null;
  const current = parseObj(rows[0].metadata);
  if (unlessHas != null && current[unlessHas] !== undefined && current[unlessHas] !== null) return null;
  const next = { ...current, ...patch };
  await db.query(`UPDATE ${table} SET metadata = $1 WHERE ${idCol} = $2`, [JSON.stringify(next), id]);
  return next;
}

/**
 * Add keys to a view's metadata, keeping the rest (mergeMetadata).
 * @param {object} values - { view_id, patch, db? }
 * @returns the merged metadata, or null when there is no such view
 */
async function mergeDamaViewMetadata({ view_id, patch, db: given }, pgEnv) {
  const db = given || getDb(pgEnv);
  const viewId = Number(view_id);
  if (!Number.isInteger(viewId) || viewId <= 0) throw new Error('mergeDamaViewMetadata: a view_id is required');
  if (!patch || typeof patch !== 'object') throw new Error('mergeDamaViewMetadata: patch must be an object');
  return mergeMetadata(db, 'view', viewId, patch);
}

/**
 * Set columns of an existing source: display_name, description, categories, update_interval, statistics, metadata
 * (replaced whole; use mergeDamaSourceMetadata to add keys). Not its name, type or grants; a statistics write keeps
 * the stored `statistics.auth`.
 *
 * @param {object} values - { source_id, db?, ...columns }
 * @returns the updated source row
 */
async function updateDamaSource(values, pgEnv) {
  const db = values.db || getDb(pgEnv);
  const sourceId = Number(values.source_id);
  if (!Number.isInteger(sourceId) || sourceId <= 0) throw new Error('updateDamaSource: a source_id is required');
  const cols = pickColumns(values, SOURCE_COLUMNS, 'updateDamaSource');
  if (!cols.length) return null;
  if (values.statistics !== undefined) {
    // statistics carries the source's legacy access block: keep the stored one, whatever the caller sent
    const { rows: cur } = await db.query(`SELECT statistics FROM ${sourcesTableOf(db)} WHERE source_id = $1`, [sourceId]);
    const stored = cur[0] && (typeof cur[0].statistics === 'string' ? JSON.parse(cur[0].statistics || 'null') : cur[0].statistics);
    const given = typeof values.statistics === 'string' ? JSON.parse(values.statistics) : values.statistics;
    const { auth: _ignored, ...rest } = given || {};
    values = { ...values, statistics: stored && stored.auth !== undefined ? { ...rest, auth: stored.auth } : rest };
  }
  const params = cols.map((c) => {
    const v = values[c];
    return JSON_COLUMNS.has(c) && v != null && typeof v !== 'string' ? JSON.stringify(v) : v;
  });
  params.push(sourceId);
  const { rows } = await db.query(
    `UPDATE ${sourcesTableOf(db)} SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE source_id = $${params.length} RETURNING *`,
    params);
  if (!rows.length) throw new Error(`updateDamaSource: no source ${sourceId}`);
  return rows[0];
}

/**
 * Add keys to a source's metadata, keeping the rest (mergeMetadata). `unlessHas: 'columns'` writes only when the
 * metadata has no such key yet (a first-time column list that a hand edit must not lose).
 * @param {object} values - { source_id, patch, unlessHas?, db? }
 * @returns the merged metadata, or null when nothing was written
 */
async function mergeDamaSourceMetadata({ source_id, patch, unlessHas, db: given }, pgEnv) {
  const db = given || getDb(pgEnv);
  const sourceId = Number(source_id);
  if (!Number.isInteger(sourceId) || sourceId <= 0) throw new Error('mergeDamaSourceMetadata: a source_id is required');
  if (!patch || typeof patch !== 'object') throw new Error('mergeDamaSourceMetadata: patch must be an object');
  if (unlessHas != null && !/^[A-Za-z0-9_]+$/.test(unlessHas)) throw new Error('mergeDamaSourceMetadata: unlessHas must be a plain key');
  return mergeMetadata(db, 'source', sourceId, patch, unlessHas);
}

/**
 * Ensure a PostgreSQL schema exists. No-op for SQLite.
 */
async function ensureSchema(db, schemaName) {
  if (db.type === 'postgres') {
    await db.query(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);
  }
}

module.exports = {
  createDamaSource,
  getDefaultNewSourceCategories,
  DEFAULT_NEW_SOURCE_CATEGORIES,
  createDamaView,
  updateDamaView,
  mergeDamaViewMetadata,
  updateDamaSource,
  mergeDamaSourceMetadata,
  cloneViewTable,
  ensureSchema,
  buildViewTableName,
  DEFAULT_SCHEMA,
};
