const {
  sanitizeName,
  getResponseColumnName,
  quoteAlias,
  dmsMainTable,
  getEssentials,
  scopeRows,
  readableRowIds,
  getSitePatterns,
  getSiteSources,
  assertJoinRead,
} = require('./utils');
const { jsonMerge } = require('#db/query-utils.js');
const { parseSplitDataType } = require('#db/type-utils.js');
const { refusesRowWrites, notEditableError } = require('../dms/sourceEditable');
const { resolveTable, sanitize } = require('#db/table-resolver.js');
const { getInstance } = require('#db/type-utils.js');
const querySets = require('./query_sets');
const { checkQuery, usableColumns, orEmpty, isKeyName } = require('./queryText');
// Env settings live with the tasks controller (same `data_manager.settings` /
// `dms.settings` read); it doesn't require this module, so there's no cycle.
const { getSettings } = require('./uda.tasks.controller');
const { translatePgToSqlite, detectRealPrimaryKey, resolvePrimaryKey } = require('./query_sets/postgres');
const { createDamaView, cloneViewTable } = require('../../dama/upload/metadata');
const { clearPgEnv } = require('../auth/owners');
const { normaliseGrants, carryReach } = require('../auth/grants');
const { parseJsonish, readAuthority, applySet, applyClear } = require('./authority');
const { getViewLineage, getSourceLineage } = require('../../dama/lineage');
const { ensureSourceRules } = require('../../dama/rules');
const sourceIndexes = require('./source_indexes');

const pgIdent = n => (n.length <= 63 ? n : n.slice(0, 63));

// ================================================= Source Functions ================================================

// Source types excluded from the default `sources` collection when the env's
// settings don't say otherwise. A DAMA `file_upload` source is one row per
// uploaded image — every lexical InlineImage and Card image-column upload POSTs
// to /dama-admin/:pgEnv/file_upload — so on a long-lived env they outnumber
// real datasets by orders of magnitude (11,057 of 11,423 on hazmit_dama), and
// every list surface fetched all of them just to discard them client-side.
//
// Two deliberate limits:
//   - `sources.byId` is NOT filtered. A single upload source must still load on
//     its own page; only the *enumeration* hides rows.
//   - DMS-internal sources are NOT filtered (see getSourcesLength). Their
//     `file_upload` rows come from the datasets "add a file" CreatePage — a
//     deliberate authoring act producing a curated document-as-dataset (the
//     Freight Atlas plan PDFs, QA screenshot sets) — and there are single
//     digits of them, so hiding them costs curated surfaces and saves nothing.
const DEFAULT_HIDDEN_SOURCE_TYPES = ['file_upload'];

/**
 * Source types to exclude from the default source enumeration for an env.
 * Reads `settings.hidden_source_types`; an explicit `[]` means "hide nothing"
 * and is honoured, while a missing/malformed value falls back to the default.
 */
async function getHiddenSourceTypes(env) {
  let settings;
  try {
    const raw = await getSettings(env);
    settings = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
  } catch {
    return DEFAULT_HIDDEN_SOURCE_TYPES;
  }
  const types = settings?.hidden_source_types;
  if (!Array.isArray(types)) return DEFAULT_HIDDEN_SOURCE_TYPES;
  return types.filter(t => typeof t === 'string' && t.length);
}

// Category top-levels that mean "how alive is this dataset" rather than "what is
// it about". Status is encoded by PLACEMENT: a source in none of these is
// production; there is no `Active` tag.
//
// This is the ENV-level floor only. Per-PATTERN hiding is applied client-side —
// the Falcor route is keyed `uda[env].sources`, not by pattern, so a per-pattern
// predicate cannot be pushed into this SQL without a pattern-scoped collection.
// The split is deliberate rather than a limitation: the volume lever here is
// `hidden_source_types` (11,423 rows → 367 on hazmit_dama), and filtering the
// remaining few hundred per pattern in the browser costs nothing measurable.
//
// Default is EMPTY, not the lifecycle list: an env that has not opted in must
// behave exactly as it does today. The client applies the lifecycle defaults.
// Mirror of `patterns/datasets/utils/lifecycle.js` LIFECYCLE_DEFAULTS in the dms
// package — the two packages do not share code, so keep them in sync.
const LIFECYCLE_CATEGORIES = ['Sandbox', 'Archive', 'Data Processing', 'Uploaded File'];
const DEFAULT_HIDDEN_CATEGORIES = [];

/**
 * Category top-levels to exclude from the default source enumeration for an env.
 * Same contract as getHiddenSourceTypes: an explicit `[]` means "hide nothing",
 * a missing/malformed value falls back to the default.
 */
async function getHiddenCategories(env) {
  let settings;
  try {
    const raw = await getSettings(env);
    settings = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
  } catch {
    return DEFAULT_HIDDEN_CATEGORIES;
  }
  const cats = settings?.hidden_categories;
  if (!Array.isArray(cats)) return DEFAULT_HIDDEN_CATEGORIES;
  return cats.filter(c => typeof c === 'string' && c.length);
}

/**
 * Predicate excluding sources carrying ANY of `cats` as a category TOP-LEVEL.
 *
 * ANY, not EVERY. The legacy `filtered_categories` list hid a source only when
 * every one of its top-levels was listed — which meant hiding anything required
 * listing its neighbours too, and is why hazmit_dama's list reached 67 of 81
 * names. It also makes a two-facet vocabulary impossible: a source carrying both
 * a subject path and a lifecycle path could never be hidden without hiding its
 * subject area too.
 *
 * `categories` is a JSONB array of breadcrumb paths — [["Area","Sub"], …] — so
 * the top-level of each path is `->>0`. SQLite has no jsonb_array_elements;
 * `json_each(categories)` yields each path as `value`, and `json_extract(value,
 * '$[0]')` is its head (same shape the DMS controller uses for `$.sections`).
 */
function hiddenCategoryClause(cats, dbType, paramIndex) {
  if (!cats.length) return { sql: '', params: [] };
  const sql = dbType === 'postgres'
    ? `NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(COALESCE(categories, '[]'::jsonb)) AS cat
         WHERE cat->>0 = ANY($${paramIndex})
       )`
    : `NOT EXISTS (
         SELECT 1 FROM json_each(COALESCE(categories, '[]')) AS cat
         WHERE json_extract(cat.value, '$[0]') = ANY($${paramIndex})
       )`;
  return { sql, params: [cats] };
}

/**
 * WHERE fragment excluding hidden source types from a DAMA sources query.
 * Written as `NOT (type = ANY($1))` with no cast so the SQLite adapter's
 * `= ANY($n)` → `IN (?, …)` rewrite still matches it. Returns an empty fragment
 * when nothing is hidden — `IN ()` is not portable.
 */
function hiddenTypeClause(types) {
  if (!types.length) return { where: '', params: [] };
  return {
    where: `WHERE (type IS NULL OR NOT (type = ANY($1)))`,
    params: [types],
  };
}

/**
 * Combined WHERE for the default source enumeration: hidden types AND hidden
 * category top-levels. Returns an empty fragment when nothing is hidden — `IN ()`
 * is not portable, which is why the clauses are assembled rather than templated.
 */
function hiddenSourceClause(types, cats, dbType) {
  const parts = [];
  const params = [];
  if (types.length) {
    params.push(types);
    parts.push(`(type IS NULL OR NOT (type = ANY($${params.length})))`);
  }
  if (cats.length) {
    params.push(cats);
    const { sql } = hiddenCategoryClause(cats, dbType, params.length);
    parts.push(sql);
  }
  return { where: parts.length ? `WHERE ${parts.join(' AND ')}` : '', params };
}

async function getSourcesLength(env, { includeHidden = false } = {}) {
  const { isDms, db, app, splitMode } = await getEssentials({ env });

  // DMS-internal sources are enumerated from the pattern's own `sources` array
  // and are not filtered by type — see DEFAULT_HIDDEN_SOURCE_TYPES.
  if (isDms) {
    const pattern_ids = await getSitePatterns({ db, app, env, splitMode });
    if (!pattern_ids.length) return 0;

    const sources = await getSiteSources({ db, app, pattern_ids, splitMode });
    return sources.length;
  }

  const hiddenTypes = includeHidden ? [] : await getHiddenSourceTypes(env);
  const hiddenCats = includeHidden ? [] : await getHiddenCategories(env);
  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const { where, params } = hiddenSourceClause(hiddenTypes, hiddenCats, db.type);
  const { rows: [{ num_sources }] } = await db.query(
    `SELECT COUNT(1)::INTEGER AS num_sources FROM ${tbl} ${where}`,
    params
  );
  return num_sources;
}

async function getSourceIdsByIndex(env, indices, { includeHidden = false } = {}) {
  const { isDms, db, app, splitMode } = await getEssentials({ env });
  const num = indices.to - indices.from + 1;

  // Unfiltered, to match getSourcesLength's DMS branch.
  if (isDms) {
    const pattern_ids = await getSitePatterns({ db, app, env, splitMode });
    if (!pattern_ids.length) return [];

    const sources = await getSiteSources({ db, app, pattern_ids, splitMode });
    if (!sources.length) return [];

    return sources
      .sort((a, b) => +a.id - +b.id)
      .filter((_, i) => i >= indices.from && i <= indices.to)
      .map(s => +s.id);
  }

  const hiddenTypes = includeHidden ? [] : await getHiddenSourceTypes(env);
  const hiddenCats = includeHidden ? [] : await getHiddenCategories(env);
  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const { where, params } = hiddenSourceClause(hiddenTypes, hiddenCats, db.type);
  const { rows } = await db.query(
    `SELECT source_id AS id FROM ${tbl} ${where} ORDER BY 1 LIMIT ${+num} OFFSET ${indices.from}`,
    params
  );
  return rows.map(r => +r.id);
}

/** `metadata.superseded_by` (one source id, written by curation such as the MNY retag), or null. */
function readSupersededBy(metadata) {
  const meta = parseJsonish(metadata);
  const id = meta && typeof meta === 'object' && !Array.isArray(meta) ? meta.superseded_by : null;
  return id != null && id !== '' && Number.isInteger(+id) ? +id : null;
}

// Source attributes DERIVED from `metadata`, so lists and pickers can read them without fetching
// the whole blob (tens of KB per DaMa source). Read in JS because a DMS source's `data.metadata`
// may be stored as an object or as JSON text. Clients fetch each in its own request: an older
// server reads an unknown attribute as a column and fails the whole batch.
const METADATA_DERIVED_ATTRS = {
  authority: readAuthority,          // the authoritative views (./authority.js)
  superseded_by: readSupersededBy,   // the source that replaced this one
};

async function getSourceById(env, ids, attributes) {
  const { isDms, db, app, splitMode } = await getEssentials({ env });

  // Filter out 'value' — it's a Falcor internal property from $ref resolution, not a real column
  const requestedAttrs = sanitizeName(attributes).filter(f => f && f !== 'value' && isKeyName(f));
  if (!requestedAttrs.length) return [];

  const derivedAttrs = requestedAttrs.filter(a => a in METADATA_DERIVED_ATTRS);
  const wantsMetadata = derivedAttrs.length > 0;
  const sanitizedAttrs = requestedAttrs.filter(a => !(a in METADATA_DERIVED_ATTRS));
  const withDerived = (rows) => {
    if (!wantsMetadata) return rows;
    for (const r of rows) {
      for (const a of derivedAttrs) r[a] = METADATA_DERIVED_ATTRS[a](r.__derived_meta);
      delete r.__derived_meta;
    }
    return rows;
  };

  if (isDms) {
    const dbCols = ['id', 'app', 'type', 'data', 'created_at', 'created_by', 'updated_at', 'updated_by'];
    const formattedAttrs = ['id', ...sanitizedAttrs].map(a =>
      // 'type' must read from data JSON (e.g. 'internal_table'), not the row column (e.g. 'doc_type|source')
      a === 'type' ? `data->>'type' AS type`
        // 'row_type' exposes the ROW's type string ('{dmsenv}|{instance}:source') — its
        // instance segment is the canonical env/type slug for uda reads (the display-name
        // slug drifts whenever name ≠ instance)
        : a === 'row_type' ? `type AS row_type`
        : dbCols.includes(a) ? a
        // DMS source rows don't store source_id in data — fall back to the row id
        : a === 'source_id' ? `COALESCE(data->>'source_id', CAST(id AS TEXT)) AS source_id`
        : `data->>'${a}' AS ${quoteAlias(a)}`
    );
    if (wantsMetadata) {
      formattedAttrs.push(db.type === 'postgres'
        ? `data->'metadata' AS "__derived_meta"`
        : `json_extract(data, '$.metadata') AS "__derived_meta"`);
    }

    const tbl = await dmsMainTable(db, app, splitMode);
    const { rows } = await db.query(
      `SELECT ${formattedAttrs.join(', ')} FROM ${tbl} WHERE id = ANY($1::INT[])`,
      [ids.map(Number)]
    );
    return withDerived(rows);
  }

  // DAMA: select specific columns from data_manager.sources.
  // Drop 'id' from the attribute list — the table has no `id` column;
  // `source_id AS id` (always added below) supplies it. Without this, a
  // Falcor request that includes 'id' in attributes would emit a duplicate
  // SELECT entry referencing a column that doesn't exist.
  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  // 'row_type' is a DMS-only attribute (see above) — data_manager.sources has no such column
  const dataAttrs = sanitizedAttrs.filter(a => a !== 'id' && a !== 'row_type');
  const colList = dataAttrs.length ? `, ${dataAttrs.map(a => `"${a}"`).join(', ')}` : '';
  const authCol = wantsMetadata ? `, metadata AS "__derived_meta"` : '';
  const { rows } = await db.query(
    `SELECT source_id AS id${colList}${authCol} FROM ${tbl} WHERE source_id = ANY($1::INT[])`,
    [ids.map(Number)]
  );
  return withDerived(rows);
}

// ------------------------------------------- source metadata compare-and-swap -------------------------------------------
//
// Two writers replace a source's WHOLE metadata blob (the datasets metadata editor and
// udaUpdateSourceMetadata), and the authority calls rewrite it too. A write computed from a stale
// read would silently undo someone else's change, and the pg adapter runs each query on a pool,
// so BEGIN/COMMIT through db.query is not a transaction. Instead every metadata write here is a
// compare-and-swap: read the stored value, compute the new blob, and write only if the stored
// value is still the one that was read. On a conflict, re-read and retry.
// db.withTransaction(fn) now exists (dms-server-real-transactions.md); CAS stays deliberately —
// it guards a read-modify-write without holding a pooled connection or any lock while it runs.

const METADATA_CAS_ATTEMPTS = 5;

// Metadata keys only their own write paths may change; updateSource keeps the stored values.
// `rowOwnership` is a permission setting: only setRowOwnership writes it (edit-source-permissions).
const SERVER_OWNED_METADATA_KEYS = ['authority', 'rules', 'indexes', 'rowOwnership'];

// The stored metadata as text (the CAS token) plus its parsed value ({} when absent or not an object).
async function readSourceMetadata(ess, sourceId) {
  const { isDms, db, app, splitMode } = ess;
  let sql;
  if (isDms) {
    const tbl = await dmsMainTable(db, app, splitMode);
    sql = db.type === 'postgres'
      ? `SELECT (data->'metadata')::text AS meta_text FROM ${tbl} WHERE id = $1`
      : `SELECT json_extract(data, '$.metadata') AS meta_text FROM ${tbl} WHERE id = $1`;
  } else {
    sql = db.type === 'postgres'
      ? `SELECT metadata::text AS meta_text FROM data_manager.sources WHERE source_id = $1`
      : `SELECT metadata AS meta_text FROM sources WHERE source_id = $1`;
  }
  const { rows } = await db.query(sql, [+sourceId]);
  if (!rows.length) throw new Error(`Source ${sourceId} not found`);
  const token = rows[0].meta_text ?? null;
  const parsed = parseJsonish(token);
  const isObject = parsed && typeof parsed === 'object' && !Array.isArray(parsed);
  // `kind` lets writers refuse a stored value they would otherwise replace: a legacy bare-array
  // metadata (a column list) read as {} and written back as {authority} loses every column (542, 2026-10-22).
  return { token, meta: isObject ? parsed : {}, kind: parsed == null ? 'none' : isObject ? 'object' : Array.isArray(parsed) ? 'array' : typeof parsed };
}

// Write `next` only if the stored metadata is still `token`. Returns the updated rows ([] = conflict).
async function casWriteSourceMetadata(ess, sourceId, token, next) {
  const { isDms, db, app, splitMode } = ess;
  let sql;
  if (isDms) {
    const tbl = await dmsMainTable(db, app, splitMode);
    // Replace data.metadata wholesale. Not jsonMerge: SQLite's json_patch merges nested objects,
    // so a key removed from metadata (clearing authority) would survive.
    sql = db.type === 'postgres'
      ? `UPDATE ${tbl} SET data = jsonb_set(COALESCE(data, '{}'::jsonb), '{metadata}', $1::jsonb, true)
           WHERE id = $2 AND (data->'metadata')::text IS NOT DISTINCT FROM $3::text RETURNING *`
      : `UPDATE ${tbl} SET data = json_set(COALESCE(data, '{}'), '$.metadata', json($1))
           WHERE id = $2 AND json_extract(data, '$.metadata') IS $3 RETURNING *`;
  } else {
    sql = db.type === 'postgres'
      ? `UPDATE data_manager.sources SET metadata = $1::jsonb
           WHERE source_id = $2 AND metadata::text IS NOT DISTINCT FROM $3::text RETURNING *`
      : `UPDATE sources SET metadata = $1 WHERE source_id = $2 AND metadata IS $3 RETURNING *`;
  }
  const { rows } = await db.query(sql, [JSON.stringify(next), +sourceId, token]);
  return rows;
}

async function mutateSourceMetadata(ess, sourceId, mutate) {
  for (let attempt = 0; attempt < METADATA_CAS_ATTEMPTS; attempt++) {
    const { token, meta, kind } = await readSourceMetadata(ess, sourceId);
    if (kind !== 'object' && kind !== 'none') {
      throw new Error(`Source ${sourceId}: metadata is ${kind === 'array' ? 'an array' : `a ${kind}`}, not an object; fix it (e.g. wrap a column list as { columns: [...] }) before writing authority or rules`);
    }
    const rows = await casWriteSourceMetadata(ess, sourceId, token, mutate(meta));
    if (rows.length) return rows;
  }
  throw new Error(`Source ${sourceId}: metadata kept changing during the write; try again`);
}

// ------------------------------------------------ row ownership ------------------------------------------------
// `metadata.rowOwnership = { column, columns?, createColumns?, create?, delete? }`
// (external-source-row-ownership.md, lookup-field-row-reorder-owner-rows.md): a signed-in user without
// `edit-source-data` may edit a row whose `column` holds their auth user id, changing only `columns`; with
// `create` also create rows (stamped as theirs), with `delete` delete their own. Judged in routes/uda/rowWriteAuth.js. Written only here; the caller checks
// `edit-source-permissions`. `value` null removes it.

const OWNERSHIP_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function normalizeRowOwnership(value, declared) {
  const v = parseJsonish(value);
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('rowOwnership must be an object: { column, columns? }');
  const known = new Set(declared.map(c => c && c.name).filter(Boolean));
  const { column, columns, createColumns, create, delete: del } = v;
  if (typeof column !== 'string' || !OWNERSHIP_IDENTIFIER.test(column)) throw new Error('rowOwnership.column must name a column');
  if (!known.has(column)) throw new Error(`rowOwnership.column "${column}" is not one of the source's columns`);
  const out = { column };
  if (columns !== undefined && columns !== null) {
    if (!Array.isArray(columns) || columns.some(c => typeof c !== 'string')) throw new Error('rowOwnership.columns must be a list of column names');
    const unknown = columns.filter(c => !known.has(c));
    if (unknown.length) throw new Error(`rowOwnership.columns names columns the source doesn't have: ${unknown.join(', ')}`);
    if (columns.includes(column)) throw new Error(`rowOwnership.columns can't include the owner column "${column}"`);
    out.columns = [...new Set(columns)];
  }
  if (createColumns !== undefined && createColumns !== null) {
    if (!Array.isArray(createColumns) || createColumns.some(c => typeof c !== 'string')) throw new Error('rowOwnership.createColumns must be a list of column names');
    const unknown = createColumns.filter(c => !known.has(c));
    if (unknown.length) throw new Error(`rowOwnership.createColumns names columns the source doesn't have: ${unknown.join(', ')}`);
    if (createColumns.includes(column)) throw new Error(`rowOwnership.createColumns can't include the owner column "${column}": the server sets it`);
    out.createColumns = [...new Set(createColumns)];
  }
  for (const [key, val] of [['create', create], ['delete', del]]) {
    if (val === undefined || val === null || val === false) continue;
    if (val !== true) throw new Error(`rowOwnership.${key} must be true or false`);
    out[key] = true;
  }
  return out;
}

async function setRowOwnership(env, sourceId, value) {
  const ess = await getEssentials({ env });
  const rows = await mutateSourceMetadata(ess, sourceId, (stored) => {
    const next = { ...stored };
    if (value === null || value === undefined) delete next.rowOwnership;
    else next.rowOwnership = normalizeRowOwnership(value, Array.isArray(stored.columns) ? stored.columns : []);
    return next;
  });
  const meta = parseJsonish(ess.isDms ? (parseJsonish(rows[0].data) || {}).metadata : rows[0].metadata) || {};
  return meta.rowOwnership || null;
}

// ------------------------------------------------ authoritative views ------------------------------------------------

// The view must belong to the source. For DAMA it must also name a table that exists: 72 views on
// hazmit_dama point at nothing, and marking one of those authoritative would bless a broken binding.
async function assertViewOfSource(ess, sourceId, viewId) {
  const { isDms, db, app, splitMode } = ess;
  if (!Number.isFinite(+viewId)) throw new Error('authority: `view_id` is required');
  if (isDms) {
    const tbl = await dmsMainTable(db, app, splitMode);
    const sql = db.type === 'postgres'
      ? `SELECT data->'views' AS views FROM ${tbl} WHERE id = $1`
      : `SELECT json_extract(data, '$.views') AS views FROM ${tbl} WHERE id = $1`;
    const { rows } = await db.query(sql, [+sourceId]);
    if (!rows.length) throw new Error(`Source ${sourceId} not found`);
    const refs = parseJsonish(rows[0].views);
    if (!Array.isArray(refs) || !refs.some(v => +(v?.id ?? v) === +viewId)) {
      throw new Error(`View ${viewId} is not a view of source ${sourceId}`);
    }
    return;
  }
  const tbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const { rows } = await db.query(
    `SELECT source_id, table_schema, table_name FROM ${tbl} WHERE view_id = $1`, [+viewId]);
  if (!rows.length || +rows[0].source_id !== +sourceId) {
    throw new Error(`View ${viewId} is not a view of source ${sourceId}`);
  }
  const { table_schema, table_name } = rows[0];
  if (!table_name) throw new Error(`View ${viewId} has no data table`);
  if (db.type === 'postgres') {
    const { rows: [t] } = await db.query(`SELECT to_regclass($1) IS NOT NULL AS ok`,
      [`"${table_schema || 'public'}"."${table_name}"`]);
    if (!t?.ok) throw new Error(`View ${viewId}'s table ${table_schema}.${table_name} does not exist`);
  }
}

/**
 * Mark `view_id` as the source's authoritative view (or, with `key`, the authoritative view for
 * that key value), replacing the entry with the same key. `note` is required. Returns the new
 * authority record. The caller checks `update-source` on the source.
 */
async function setAuthoritativeView(env, sourceId, entry = {}, user) {
  const ess = await getEssentials({ env });
  await assertViewOfSource(ess, sourceId, entry.view_id);
  let result = null;
  await mutateSourceMetadata(ess, sourceId, (meta) => {
    result = applySet(readAuthority(meta), entry, user);
    return { ...meta, authority: result };
  });
  return result;
}

/** Clear the authoritative view for `key` (no key = the single entry). Returns the new record or null. */
async function clearAuthoritativeView(env, sourceId, { key } = {}) {
  const ess = await getEssentials({ env });
  let result = null;
  await mutateSourceMetadata(ess, sourceId, (meta) => {
    result = applyClear(readAuthority(meta), { key });
    const { authority, ...rest } = meta;
    return result ? { ...rest, authority: result } : rest;
  });
  return result;
}



// The DaMa columns a client may write (sources.byId / views.byId sets, sources.update / views.update
// calls). Ids, owners and timestamps are the server's, and so is a view's table: a writable
// table_name would point the view at any table in the pgEnv. Anything else is refused before it
// reaches the SET clause, which is built from these names.
const WRITABLE_SOURCE_COLUMNS = [
  'name', 'display_name', 'type', 'update_interval', 'category', 'description', 'statistics',
  'metadata', 'categories', 'auth_permissions', 'source_dependencies',
];
const WRITABLE_VIEW_COLUMNS = [
  'data_type', 'interval_version', 'geography_version', 'version', 'source_url', 'publisher',
  'download_url', 'tiles_url', 'start_date', 'end_date', 'last_updated', 'statistics', 'metadata',
  'view_dependencies',
];

function assertWritableColumns(kind, updates, allowed) {
  const bad = Object.keys(updates || {}).filter(k => !allowed.includes(k));
  if (bad.length) throw new Error(`Not writable on a ${kind}: ${bad.join(', ')}`);
}

async function updateSource(env, sourceId, updates) {
  const ess = await getEssentials({ env });
  const { isDms, db, app, splitMode } = ess;
  if (!isDms) assertWritableColumns('source', updates, WRITABLE_SOURCE_COLUMNS);

  // A generic write that carries `metadata` replaces the whole blob. It must never change or drop
  // the server-owned keys: `metadata.authority` (only setAuthoritativeView / clearAuthoritativeView
  // write it) and `metadata.rules` (only dama/rules setSourceRule writes it — the rule's triggers
  // live in the database, so a stale copy here would misreport them), and `metadata.indexes` (only
  // source_indexes.js writes it; the Metadata page saves a copy loaded before an index was added).
  // Keep the stored values,
  // ignore any incoming ones, and write metadata by compare-and-swap.
  if (Object.prototype.hasOwnProperty.call(updates, 'metadata')) {
    const { metadata, ...rest } = updates;
    const incoming = parseJsonish(metadata);
    const rows = await mutateSourceMetadata(ess, sourceId, (stored) => {
      const next = incoming && typeof incoming === 'object' && !Array.isArray(incoming) ? { ...incoming } : {};
      for (const key of SERVER_OWNED_METADATA_KEYS) {
        delete next[key];
        if (stored[key] !== undefined) next[key] = stored[key];
      }
      return next;
    });
    if (!Object.keys(rest).length) return rows;
    updates = rest;
  }

  // a grants write that leaves `reach` out keeps the stored one (routes/auth/grants.js carryReach)
  if (Object.prototype.hasOwnProperty.call(updates, 'auth_permissions') && updates.auth_permissions != null) {
    const { rows: was } = isDms
      ? await db.query(`SELECT data FROM ${await dmsMainTable(db, app, splitMode)} WHERE id = $1`, [sourceId])
      : await db.query(`SELECT auth_permissions FROM ${db.type === 'postgres' ? 'data_manager.sources' : 'sources'} WHERE source_id = $1`, [sourceId]);
    const stored = was[0] ? (isDms ? (parseJsonish(was[0].data) || {}).auth_permissions : was[0].auth_permissions) : null;
    const next = carryReach(stored, updates.auth_permissions);
    if (next !== updates.auth_permissions) {
      updates = { ...updates, auth_permissions: typeof updates.auth_permissions === 'string' ? JSON.stringify(next) : next };
    }
  }

  if (isDms) {
    const patch = {};
    for (const [attr, val] of Object.entries(updates)) {
      const clean = sanitizeName(attr);
      if (clean) patch[clean] = val;
    }

    const tbl = await dmsMainTable(db, app, splitMode);
    const { rows } = await db.query(
      `UPDATE ${tbl} SET data = ${jsonMerge('data', '$1', db.type)} WHERE id = $2 RETURNING *`,
      [JSON.stringify(normaliseGrants(patch)), sourceId]
    );
    return rows;
  }

  const values = Object.values(updates);
  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const setClauses = Object.keys(updates).map((k, i) => `${k} = $${i + 1}`).join(', ');
  const { rows } = await db.query(
    `UPDATE ${tbl} SET ${setClauses} WHERE source_id = $${values.length + 1} RETURNING *`,
    [...values, sourceId]
  );
  // a source's grants are read by the auth layer from a per-pgEnv cache: a changed grant is read at once
  if (Object.prototype.hasOwnProperty.call(updates, 'auth_permissions')) clearPgEnv(env);
  return rows;
}

// ================================================= View Functions ==================================================

async function getViewLengthBySourceId(env, ids) {
  const { isDms, db, app, splitMode } = await getEssentials({ env });

  if (isDms) {
    const tbl = await dmsMainTable(db, app, splitMode);
    const lenFn = db.type === 'postgres'
      ? "jsonb_array_length(data->'views')"
      : "json_array_length(data, '$.views')";
    const { rows } = await db.query(
      `SELECT id, ${lenFn} AS num_views FROM ${tbl} WHERE id = ANY($1::INT[])`,
      [ids.map(Number)]
    );
    return rows;
  }

  const tbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const { rows } = await db.query(
    `SELECT source_id AS id, COUNT(view_id)::INTEGER AS num_views FROM ${tbl} WHERE source_id = ANY($1::INT[]) GROUP BY 1`,
    [ids.map(Number)]
  );
  return rows;
}

async function getViewsByIndexBySourceId(env, sourceIds, indices) {
  const { isDms, db, app, splitMode } = await getEssentials({ env });
  const num = indices.to - indices.from + 1;

  if (isDms) {
    const tbl = await dmsMainTable(db, app, splitMode);
    const { rows } = await db.query(
      `SELECT id, data->'views' AS views FROM ${tbl} WHERE id = ANY($1::INT[])`,
      [sourceIds.map(Number)]
    );
    return rows.map(row => {
      // SQLite data->'views' returns a JSON string; PostgreSQL returns a parsed array
      const views = typeof row.views === 'string' ? JSON.parse(row.views) : (row.views || []);
      return {
        id: row.id,
        views: views
          .sort((a, b) => +a.id - +b.id)
          .filter((_, i) => i >= indices.from && i <= indices.to)
          .map(s => +s.id)
      };
    });
  }

  const tbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const aggFn = db.type === 'postgres'
    ? 'array_agg(view_id ORDER BY view_id)'
    : 'json_group_array(view_id)';
  const { rows } = await db.query(
    `SELECT source_id AS id, ${aggFn} AS views
     FROM ${tbl} WHERE source_id = ANY($1) GROUP BY 1 ORDER BY 1`,
    [sourceIds.map(Number)]
  );
  return rows.map(row => {
    // PostgreSQL returns a real array; SQLite json_group_array returns a JSON string
    const views = typeof row.views === 'string' ? JSON.parse(row.views) : (row.views || []);
    return {
      id: row.id,
      views: views.sort((a, b) => +a - +b).filter((_, i) => i >= indices.from && i <= indices.to)
    };
  });
}

async function getViewById(env, ids, attributes) {
  const { isDms, db, app, splitMode } = await getEssentials({ env });

  // Filter out 'value' — it's a Falcor internal property from $ref resolution, not a real column
  const sanitizedAttrs = sanitizeName(attributes).filter(f => f && f !== 'value' && isKeyName(f));
  if (!sanitizedAttrs.length) return [];

  if (isDms) {
    const dbCols = ['id', 'app', 'type', 'data', 'created_at', 'created_by', 'updated_at', 'updated_by'];
    const formattedAttrs = ['id', ...sanitizedAttrs].map(a =>
      dbCols.includes(a) ? a
        // DMS view rows don't store view_id in data — fall back to the row id
        : a === 'view_id' ? `COALESCE(data->>'view_id', CAST(id AS TEXT)) AS view_id`
        : `data->>'${a}' AS ${quoteAlias(a)}`
    );

    const tbl = await dmsMainTable(db, app, splitMode);
    const { rows } = await db.query(
      `SELECT ${formattedAttrs.join(', ')} FROM ${tbl} WHERE id = ANY($1::INT[])`,
      [ids.map(Number)]
    );
    return rows;
  }

  const tbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const colList = sanitizedAttrs.map(a => `"${a}"`).join(', ');
  const { rows } = await db.query(
    `SELECT view_id AS id, ${colList} FROM ${tbl} WHERE view_id = ANY($1::INT[])`,
    [ids.map(Number)]
  );
  return rows;
}

// ------------------------------------------------ lineage (derived, read-only) ------------------------------------------------
// Lineage lives on views (dama/lineage.js); a source's lineage is a roll-up of its views, computed
// on read. DaMa only: DMS internal views record no lineage, so they read as empty.

async function getViewLineageById(env, ids) {
  const { isDms, db } = await getEssentials({ env });
  if (isDms) return new Map(ids.map(id => [+id, { view_id: +id, inputs: [], produced_by: null, outputs: [] }]));
  return getViewLineage(env, ids, { db });
}

async function getSourceLineageById(env, ids) {
  const { isDms, db } = await getEssentials({ env });
  if (isDms) {
    return new Map(ids.map(id => [+id, { source_id: +id, views: [], input_source_ids: [], produced_source_ids: [], source_names: {} }]));
  }
  return getSourceLineage(env, ids, { db });
}

async function getViewBySrcCategories (env, category){
  const {db} = await getEssentials({ env });
  const tbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  // `data_manager.sources` was hardcoded here even on the SQLite adapter, where
  // neither the schema nor jsonb_array_elements exists — so this could only ever
  // work on postgres. Both halves are now dialect-aware.
  const srcTbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const catMatch = db.type === 'postgres'
    ? `EXISTS (
         SELECT 1
         FROM jsonb_array_elements(COALESCE(categories, '[]'::jsonb)) AS outer_elem,
              jsonb_array_elements_text(outer_elem) AS inner_elem
         WHERE inner_elem = $1
       )`
    : `EXISTS (
         SELECT 1 FROM json_each(COALESCE(categories, '[]')) AS cat,
                       json_each(cat.value) AS part
         WHERE part.value = $1
       )`;
  const sql = `SELECT *
                FROM ${tbl}
                WHERE version IS NOT NULL
                AND source_id IN (
                  SELECT source_id FROM ${srcTbl} WHERE ${catMatch}
              );`;

  const { rows } = await db.query(sql, [category]);

  return rows;

}
async function updateView(env, viewId, updates) {
  const { isDms, db, app, splitMode } = await getEssentials({ env });
  if (!isDms) assertWritableColumns('view', updates, WRITABLE_VIEW_COLUMNS);

  if (isDms) {
    const patch = {};
    for (const [attr, val] of Object.entries(updates)) {
      const clean = sanitizeName(attr);
      if (clean) patch[clean] = val;
    }

    const tbl = await dmsMainTable(db, app, splitMode);
    const { rows } = await db.query(
      `UPDATE ${tbl} SET data = ${jsonMerge('data', '$1', db.type)} WHERE id = $2 RETURNING *`,
      [JSON.stringify(normaliseGrants(patch)), viewId]
    );
    return rows;
  }

  const values = Object.values(updates);
  const tbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const setClauses = Object.keys(updates).map((k, i) => `${k} = $${i + 1}`).join(', ');
  const { rows } = await db.query(
    `UPDATE ${tbl} SET ${setClauses} WHERE view_id = $${values.length + 1} RETURNING *`,
    [...values, viewId]
  );
  return rows;
}

// ============================================= View creation ======================================================

/**
 * Create a new VERSION of an external (DAMA) source — a new `data_manager.views`
 * row plus its own physical table, either empty or a copy of another version's rows.
 *
 * WHY THIS EXISTS. Versions were previously only ever born as a side effect of
 * ingesting a file: `createDamaView` registers the row and names the table, and the
 * ETL worker that called it builds the table while loading data into it. There was
 * no way to say "give me another version of what I already have" — which is what an
 * editing UI needs before it can offer a draft to work in. This is that verb.
 *
 * The new table is always cloned from an EXISTING view's table rather than built
 * from `metadata.columns`, because the physical table is the only place the real
 * schema lives: types, NOT NULLs, the primary key and its indexes. `metadata.columns`
 * is a display contract that drifts (see add-shows-image-column.mjs), so building
 * from it would silently produce a version the CRUD path can't write to.
 *
 * @param {string} env - pgEnv config name (external sources only)
 * @param {Object} args - { source_id, version, copy_from_view_id, user_id }
 * @returns {Object} the created view row + { rowsCopied, copied_from }
 */
async function createSourceView(env, { source_id, version, copy_from_view_id, user_id } = {}) {
  const { isDms, db } = await getEssentials({ env });
  if (isDms) throw new Error('View creation is only supported for external (DAMA) sources');
  if (db.type !== 'postgres') throw new Error('View creation is only supported on PostgreSQL sources');
  const sourceId = Number(source_id);
  if (!Number.isInteger(sourceId)) throw new Error('source_id is required');

  const { rows: srcRows } = await db.query(
    `SELECT source_id, name FROM data_manager.sources WHERE source_id = $1`, [sourceId]
  );
  if (!srcRows.length) throw new Error(`Source ${sourceId} not found`);

  // The template: the named view when copying, otherwise the source's newest view.
  // A blank version still needs a template — the schema has to come from somewhere.
  const { rows: tplRows } = copy_from_view_id
    ? await db.query(
        `SELECT view_id, table_schema, table_name FROM data_manager.views
         WHERE view_id = $1 AND source_id = $2`, [Number(copy_from_view_id), sourceId])
    : await db.query(
        `SELECT view_id, table_schema, table_name FROM data_manager.views
         WHERE source_id = $1 AND table_name IS NOT NULL
         ORDER BY view_id DESC LIMIT 1`, [sourceId]);

  const template = tplRows[0];
  if (!template) {
    throw new Error(copy_from_view_id
      ? `View ${copy_from_view_id} is not a version of source ${sourceId}`
      : `Source ${sourceId} has no existing version to derive a schema from`);
  }
  if (!template.table_name) throw new Error(`View ${template.view_id} has no backing table`);

  const view = await createDamaView({
    source_id: sourceId,
    user_id: user_id || null,
    metadata: { created_from_view_id: template.view_id, created_by: 'uda.views.create' },
  }, env);

  // `version` is the human label the version selector shows. Default to the new
  // view_id so it is never blank and never collides.
  const label = (version == null || String(version).trim() === '') ? String(view.view_id) : String(version).trim();
  await db.query(`UPDATE data_manager.views SET version = $1 WHERE view_id = $2`, [label, view.view_id]);
  view.version = label;

  try {
    const { rowsCopied } = await cloneViewTable(db, {
      fromSchema: template.table_schema,
      fromTable: template.table_name,
      toSchema: view.table_schema,
      toTable: view.table_name,
      withData: Boolean(copy_from_view_id),
    });
    return { ...view, rowsCopied, copied_from: copy_from_view_id ? template.view_id : null };
  } catch (err) {
    // A view row with no table is worse than no view row at all: it shows up in
    // every version list and fails on read. Roll it back.
    await db.query(`DELETE FROM data_manager.views WHERE view_id = $1`, [view.view_id]).catch(() => {});
    throw err;
  }
}

// ============================================= Data Query Functions ================================================
//
// These three functions dispatch to a per-database-type query set. The
// context resolved by getEssentials() includes a `dbType` field ('pg' for
// Postgres/SQLite, 'ch' for ClickHouse); the corresponding query set knows
// how to build and execute SQL for that backend.

//
// `reader` (`{ user, subdomain }`): who is asking. It matters when the rows are in the site's main table
// (utils.js scopeRows); a caller that passes none reads what a signed-out visitor may.
async function simpleFilterLength(env, view_id, options, reader = null) {
  return orEmpty(0, async () => {
    const essentials = await getEssentials({ env, view_id, options });
    checkQuery(JSON.parse(options), [], essentials.dbType);
    const ctx = await scopeRows(essentials, reader);
    ctx.reader = reader;
    return querySets[ctx.dbType].simpleFilterLength(ctx, options);
  });
}

// External (DAMA) sources can have a primary key on any column, not necessarily one
// named "id" (see set_primary_col_from_meta.md) — and unlike DMS split tables, there's
// no guarantee a physical column literally named "id" exists at all. The client still
// requests a literal "id" attribute for row identity (mirroring the isDms convention —
// see dataWrapper/getData.js), rather than tracking the real PK column name itself,
// which risks going stale or never getting populated (the stored `metadata.columns[]
// .isPrimaryKey` flag is only set when a PK is set *through the metadata UI* — an
// auto-detected/pre-existing PK, e.g. a GIS source's `ogc_fid`, never gets that flag,
// so a client-side cache of "the pk column name" can silently stay null forever even
// on a genuinely editable source). Resolve it here instead, live, the same way the
// write path (uda.controller.js's resolveEditableTable) and dataById already do —
// this is the single authoritative place a source's real row-identity column is
// determined, on both the read and write paths.
async function resolveIdAttribute(ctx, attributes) {
  if (ctx.isDms) return attributes;
  const idx = attributes.indexOf('id');
  if (idx === -1) return attributes;
  if (ctx.db.type !== 'postgres') return attributes; // e.g. ClickHouse-backed views

  const pkCol = await resolvePrimaryKey(ctx.db, ctx.table_schema, ctx.table_name);
  if (!pkCol || pkCol === 'id') return attributes;

  const resolved = [...attributes];
  resolved[idx] = `${pkCol} as id`;
  return resolved;
}

async function simpleFilter(env, view_id, options, attributes, indices, reader = null) {
  return orEmpty([], () => runSimpleFilter(env, view_id, options, attributes, indices, reader));
}

async function runSimpleFilter(env, view_id, options, attributes, indices, reader) {
  const essentials = await getEssentials({ env, view_id, options });
  attributes = usableColumns(attributes, essentials.dbType);
  if (!attributes.length) return [];
  checkQuery(JSON.parse(options), [], essentials.dbType);
  const ctx = await scopeRows(essentials, reader);
  ctx.reader = reader;
  const resolvedAttributes = await resolveIdAttribute(ctx, attributes);
  const rows = await querySets[ctx.dbType].simpleFilter(ctx, options, resolvedAttributes, indices);

  // Meta lookups may target a different env/db than the main query, so we
  // re-enter simpleFilter (which will dispatch via its own getEssentials).
  const { meta = {} } = JSON.parse(options);
  if (Object.keys(meta).length) {
    return applyMeta(rows, meta, env, ctx.isDms, options, reader);
  }
  return rows;
}

async function dataById(env, view_id, ids, attributes, reader = null) {
  const ctx = await getEssentials({ env, view_id, options: { isDama: false } });
  ids = await readableRowIds(ctx, reader, ids);
  if (!ids.length) return [];
  attributes = usableColumns(attributes, ctx.dbType);
  if (!attributes.length) return [];
  return orEmpty([], () => querySets[ctx.dbType].dataById(ctx, ids, attributes));
}

// ================================================= Meta Lookups ===================================================

const mapFn = {
  parseInt: e => parseInt(e),
  none: e => e
};

const assign = (originalValue, newValue, keepId) =>
  keepId ? `${newValue} (${originalValue})` : newValue;

async function applyMeta(rows, meta, env, isDms, options, reader = null) {
  const metaData = await Object.keys(meta).reduce(async (acc, metaColName) => {
    const prev = await acc;
    const metaColPart0 = getResponseColumnName(metaColName, 0);
    const metaColPart1 = getResponseColumnName(metaColName);

    const {
      isDama,
      view_id: currViewId,
      keyAttribute,
      valueAttribute = 'name',
      keepId = false,
      filter = {},
      formatValuesToMap = 'none',
      metaEnv = env,
      ...rest
    } = JSON.parse(meta[metaColName] || '{}');

    const isMetaDms = metaEnv.includes('+') && !JSON.parse(options)?.isDama;

    if (!currViewId) {
      return { ...prev, [metaColPart1]: rest || {} };
    }
    // names from a dataset the reader may not read: the column keeps its stored values
    const readable = currViewId === '__' || await orEmpty(false, async () => { await assertJoinRead(reader, metaEnv, currViewId); return true; });
    if (!readable) return prev;

    const currAttributes = isMetaDms
      ? [keyAttribute, valueAttribute].map(c => c.includes('->>') ? quoteAlias(c) : `data->>'${c}' as ${quoteAlias(c)}`)
      : [keyAttribute, valueAttribute];
    const groupBy = isMetaDms
      ? [keyAttribute, valueAttribute].map(c => c.includes('->>') ? getResponseColumnName(c, 0) : `data->>'${c}'`)
      : [keyAttribute, valueAttribute];

    const uniqData = [
      ...new Set(
        rows.map(fd => fd[metaColPart1])
          .reduce((acc, fd) => {
            if (typeof fd === 'string' && fd.startsWith('[') && fd.endsWith(']')) {
              return [...acc, ...JSON.parse(fd)];
            } else if (fd?.toString()?.includes(',')) {
              return [...acc, ...fd.split(',').map(f => mapFn[formatValuesToMap](f.trim()))];
            }
            return [...acc, mapFn[formatValuesToMap](fd)];
          }, [])
      )
    ].filter(d => d);

    const currOptions = JSON.stringify({
      isDama,
      filter: {
        ...filter,
        ...uniqData?.length && {
          [(isMetaDms && !keyAttribute.includes('data->>')
            ? `data->>'${keyAttribute}'`
            : isMetaDms && keyAttribute.includes('data->>')
              ? getResponseColumnName(keyAttribute, 0)
              : keyAttribute) || metaColPart0]: uniqData
        },
      },
      groupBy
    });

    const essentials = await getEssentials({
      env: metaEnv,
      view_id: currViewId === '__' ? undefined : currViewId,
      options: currOptions
    });

    const dataWithMeta = await simpleFilter(
      metaEnv, currViewId === '__' ? undefined : currViewId,
      currOptions, currAttributes,
      { from: 0, to: uniqData?.length }, reader
    ).then(tmpData => {
      return tmpData.reduce((tmpDataAcc, row) => {
        const valueAttrFormatted = (isDms || isMetaDms) && valueAttribute.includes('data->>')
          ? getResponseColumnName(valueAttribute)
          : valueAttribute;
        tmpDataAcc[row[keyAttribute]] = assign(row[keyAttribute], row[valueAttrFormatted] || row[keyAttribute], keepId);
        return tmpDataAcc;
      }, {});
    });

    return { ...prev, [metaColPart1]: dataWithMeta };
  }, {});

  // Apply meta values to rows
  if (Object.keys(metaData).length) {
    rows.forEach(row => {
      Object.keys(metaData).forEach(column => {
        const value =
          typeof row[column] === 'string' && row[column].startsWith('[') && row[column].endsWith(']')
            ? JSON.parse(row[column]).map(val => metaData[column][typeof val === 'string' ? val.trim() : val])
            : row[column]?.toString()?.includes(',')
              ? row[column].toString().split(',').map(val => metaData[column][val.trim()]).join(', ')
              : (metaData[column][row[column]] || row[column]);
        row[column] = {value, originalValue: row[column]};
      });
    });
  }

  return rows;
}

// ================================================= Index Functions ================================================
const parseIfJSON = str => {
  try{
    if (!!str && typeof str === 'object') return str;
    return JSON.parse(str)
  }catch (e){
    return {}
  }
}
// The per-column Index toggle: flag the column (`isIndex`) and build or drop its single-column
// index, `idx_<table>_<col>`, on every table behind the source. The build itself is the shared one
// in source_indexes.js: in the background (CREATE INDEX CONCURRENTLY, a DAMA/DMS task) on Postgres,
// inline on SQLite. The flag is only an index: the feature id is no longer read from it
// (resolveFeatureIdColumn, setindex-composite-covering-indexes.md).
async function setIndexColumn(env, sourceId, columnName, enable) {
  const ess = await getEssentials({ env });
  const { isDms, db, app, splitMode } = ess;
  const flag = (cols) => cols.map(c => {
    if (c.name !== columnName) return c;
    if (enable) return { ...c, isIndex: true };
    const { isIndex: _, ...rest } = c;
    return rest;
  });

  if (isDms) {
    const tbl = await dmsMainTable(db, app, splitMode);
    const { rows } = await db.query(`SELECT data FROM ${tbl} WHERE id = $1`, [Number(sourceId)]);
    if (!rows.length) throw new Error(`Source ${sourceId} not found`);
    const config = parseIfJSON(rows[0].data.config) || {};
    await updateSource(env, sourceId, { config: { ...config, attributes: flag(config.attributes || []) } });
  } else {
    const srcTbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
    const { rows } = await db.query(`SELECT metadata FROM ${srcTbl} WHERE source_id = $1`, [Number(sourceId)]);
    if (!rows.length) throw new Error(`Source ${sourceId} not found`);
    const metadata = parseIfJSON(rows[0].metadata);
    await updateSource(env, sourceId, { metadata: { ...metadata, columns: flag(metadata.columns || []) } });
  }

  let spec;
  try {
    spec = sourceIndexes.normalizeSpec({ columns: [columnName] }, { isDms });
  } catch (e) {
    console.warn(`[setIndex] no index for column ${JSON.stringify(columnName)}: ${e.message}`);
    return;
  }
  try {
    await sourceIndexes.applyIndex(ess, env, sourceId, enable ? 'create' : 'drop', spec);
  } catch (e) {
    // The flag is saved; the Indexes panel shows the index as missing and can build it again.
    console.warn(`[setIndex] ${enable ? 'build' : 'drop'} not started for ${columnName}: ${e.message}`);
  }
}

// External (DAMA) sources only — internal_table sources already have a synthetic
// integer `id` PRIMARY KEY on their split tables (see table-resolver.js) and never
// reach this function.
//
// enable=true: validate (no NULLs/duplicates) then ADD the constraint. enable=false:
// DROP whatever the table's real PRIMARY KEY constraint actually is (looked up via
// pg_constraint, not assumed to be the name this function would have generated —
// the PK may predate this feature, e.g. `ogc_fid` from the GIS/CSV upload pipeline).
// Removing a primary key also clears isEditable — a source can't stay editable
// without a resolvable PK to key writes off of.
async function setPrimaryKeyColumn(env, sourceId, columnName, enable = true) {
  const { isDms, db } = await getEssentials({ env });
  if (isDms) throw new Error('setPrimaryKeyColumn is only supported for external (DAMA) sources');
  if (db.type !== 'postgres') throw new Error('Primary key constraints are only supported on PostgreSQL sources');

  const srcTbl = 'data_manager.sources';
  const { rows } = await db.query(
    `SELECT metadata FROM ${srcTbl} WHERE source_id = $1`,
    [Number(sourceId)]
  );
  if (!rows.length) throw new Error(`Source ${sourceId} not found`);

  const metadata = parseIfJSON(rows[0].metadata);
  const cols = metadata.columns || [];
  const safeCol = sanitizeName(columnName);
  if (!safeCol) throw new Error(`Invalid column name: ${columnName}`);
  if (!cols.some(c => c.name === columnName)) throw new Error(`Column "${columnName}" not found on source ${sourceId}`);

  const { rows: viewRows } = await db.query(
    `SELECT table_schema, table_name FROM data_manager.views WHERE source_id = $1 AND table_name IS NOT NULL`,
    [Number(sourceId)]
  );

  if (enable) {
    // Validate every physical table backing this source before altering any of them —
    // a partial primary key across a source's tables would be worse than none.
    for (const { table_schema, table_name } of viewRows) {
      if (!table_schema || !table_name) continue;
      const fqt = `"${table_schema}"."${table_name}"`;
      const { rows: [{ total, distinct_count, non_null_count }] } = await db.query(
        `SELECT count(*) AS total, count(distinct "${safeCol}") AS distinct_count, count("${safeCol}") AS non_null_count
         FROM ${fqt}`
      );
      const nullCount = total - non_null_count;
      const dupCount = total - distinct_count;
      if (nullCount > 0 || dupCount > 0) {
        throw new Error(
          `Column "${columnName}" cannot be a primary key on ${table_schema}.${table_name}: ` +
          `${nullCount} row(s) with NULL, ${dupCount} duplicate value(s)`
        );
      }
    }

    for (const { table_schema, table_name } of viewRows) {
      if (!table_schema || !table_name) continue;
      const constraintName = pgIdent(`pk_${sanitize(table_name)}`);
      await db.query(
        `ALTER TABLE "${table_schema}"."${table_name}" ADD CONSTRAINT "${constraintName}" PRIMARY KEY ("${safeCol}")`
      );
    }
  } else {
    for (const { table_schema, table_name } of viewRows) {
      if (!table_schema || !table_name) continue;
      const { rows: conRows } = await db.query(
        `SELECT conname FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'p'`,
        [`${table_schema}.${table_name}`]
      );
      const conname = conRows[0]?.conname;
      if (!conname) continue; // nothing to drop on this table
      await db.query(`ALTER TABLE "${table_schema}"."${table_name}" DROP CONSTRAINT "${conname}"`);
    }
  }

  // Strict mutual exclusion — a table has at most one primary key.
  const updatedCols = cols.map(c => {
    if (c.name === columnName) {
      if (enable) return { ...c, isPrimaryKey: true };
      const { isPrimaryKey: _, ...rest } = c;
      return rest;
    }
    if (enable && c.isPrimaryKey) { const { isPrimaryKey: _, ...rest } = c; return rest; }
    return c;
  });
  const metadataPatch = { ...metadata, columns: updatedCols };
  if (!enable) metadataPatch.isEditable = false;
  await updateSource(env, sourceId, { metadata: metadataPatch });
}

// Detects whether the source's underlying table(s) already have a real PRIMARY KEY,
// either declared outside of DMS (e.g. `ogc_fid` from the GIS/CSV upload pipeline) or
// set via setPrimaryKeyColumn above. Returns null-column info if no view/table exists yet.
async function getSourcePrimaryKeyInfo(env, sourceId) {
  const { isDms, db } = await getEssentials({ env });
  if (isDms) return { hasPkey: true, pkeyColumn: 'id', isDetectedExisting: true };

  const { rows } = await db.query(
    `SELECT metadata FROM data_manager.sources WHERE source_id = $1`,
    [Number(sourceId)]
  );
  if (!rows.length) throw new Error(`Source ${sourceId} not found`);
  const metadata = parseIfJSON(rows[0].metadata);
  const storedPkCol = (metadata.columns || []).find(c => c.isPrimaryKey)?.name || null;

  const { rows: viewRows } = await db.query(
    `SELECT table_schema, table_name FROM data_manager.views WHERE source_id = $1 AND table_name IS NOT NULL`,
    [Number(sourceId)]
  );
  if (!viewRows.length) return { hasPkey: false, pkeyColumn: null, isDetectedExisting: false };

  // A source can back more than one physical table (one per view) — only report a
  // real PK if every table backing it actually has one, on the same column.
  let detected = null;
  for (const { table_schema, table_name } of viewRows) {
    const pk = await detectRealPrimaryKey(db, table_schema, table_name);
    if (!pk) return { hasPkey: false, pkeyColumn: storedPkCol, isDetectedExisting: false };
    if (detected === null) detected = pk;
  }

  return { hasPkey: true, pkeyColumn: detected, isDetectedExisting: !storedPkCol || storedPkCol !== detected };
}

// ============================================= External Row Write Functions ========================================
// External (DAMA) sources only — internal_table sources continue to use dms.data.create/edit/delete
// (dms.controller.js), which write to DMS's own data_items tables. These functions write directly
// to a source's real Postgres table, independently re-validating metadata.isEditable and a real
// resolvable PRIMARY KEY (see set_primary_col_from_meta.md) on every call — the client's isEditable
// flag is a UX convenience, not a trust boundary.

// Resolves the physical table + editability + real PK for a single view, or throws. Shared by
// create/update/delete below so none of them can run DML against a non-editable or PK-less table.
async function resolveEditableTable(env, view_id) {
  const { isDms, db } = await getEssentials({ env });
  if (isDms) throw new Error('External row writes are only supported for external (DAMA) sources');
  if (db.type !== 'postgres') throw new Error('External row writes are only supported on PostgreSQL sources');

  const { rows } = await db.query(
    `SELECT v.table_schema, v.table_name, v.source_id, s.metadata
     FROM data_manager.views v
     LEFT JOIN data_manager.sources s ON s.source_id = v.source_id
     WHERE v.view_id = $1`,
    [Number(view_id)]
  );
  const view = rows[0];
  if (!view || !view.table_name) throw new Error(`View ${view_id} not found or has no backing table`);

  const metadata = parseIfJSON(view.metadata);
  if (!metadata.isEditable) throw new Error(`Source for view ${view_id} is not editable`);

  const pkCol = await detectRealPrimaryKey(db, view.table_schema, view.table_name);
  if (!pkCol) throw new Error(`View ${view_id}'s table has no resolvable primary key`);

  // Defense in depth: table_schema/table_name/pkCol are interpolated directly into DML
  // below. They come from data_manager.views and a live pg_attribute lookup (not request
  // input), so this should never fail in practice — but refusing anything that isn't a
  // plain identifier costs nothing and closes the case of an unexpectedly-named table/column.
  for (const ident of [view.table_schema, view.table_name, pkCol]) {
    if (!SAFE_IDENTIFIER.test(ident)) throw new Error(`Unsupported identifier: ${ident}`);
  }

  // Safety net for the source's rules (dama/rules): a version published by a path that doesn't
  // re-apply them (a plugin, a duplicated view) gets them before its first edit. Cached per
  // process, so a normal write pays a map lookup. A rule that can't install doesn't block the
  // write; the Rules page shows it as missing.
  if (Array.isArray(metadata.rules) && metadata.rules.length) {
    try {
      await ensureSourceRules(db, view_id, {
        table_schema: view.table_schema, table_name: view.table_name, metadata,
      });
    } catch (e) {
      console.warn(`[rules] ensure on write failed for view ${view_id}: ${e.message}`);
    }
  }

  return {
    db, table_schema: view.table_schema, table_name: view.table_name, columns: metadata.columns || [], pkCol,
    source_id: view.source_id, metadata,
  };
}

// The stored row a write names, with the source it belongs to: what routes/uda/rowWriteAuth.js judges an
// external row write on (the source's grants, and its `rowOwnership` declaration). `stored` is null when
// no id is given (a create) or no row has it.
async function readExternalRow(env, view_id, id) {
  const { db, table_schema, table_name, columns, pkCol, source_id, metadata } = await resolveEditableTable(env, view_id);
  let stored = null;
  if (id !== undefined && id !== null && id !== '') {
    const { rows } = await db.query(`SELECT * FROM "${table_schema}"."${table_name}" WHERE "${pkCol}" = $1`, [id]);
    stored = rows[0] || null;
  }
  return { sourceId: source_id, metadata, columns, pkCol, stored };
}

// Coerce a value for a column of the given bare-Postgres type (metadata.columns[].type, e.g.
// TEXT, INTEGER, NUMERIC, BOOLEAN, TIMESTAMPTZ, JSONB — see dama/CLAUDE.md "metadata.columns
// contract"). Values arrive from a Card/Spreadsheet edit as JS strings/numbers/booleans, so this
// only needs to handle those shapes, not general-purpose type casting.
function coerceColumnValue(value, type) {
  if (value === undefined || value === '' || value === null) return null;
  const t = (type || '').toUpperCase();
  if (['INTEGER', 'BIGINT', 'SMALLINT', 'INT', 'NUMERIC', 'REAL', 'DOUBLE PRECISION', 'DECIMAL'].includes(t)) {
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }
  if (t === 'BOOLEAN') {
    return typeof value === 'boolean' ? value : ['true', 't', 'yes', 'y', '1'].includes(String(value).toLowerCase());
  }
  if ((t === 'JSONB' || t === 'JSON') && typeof value !== 'string') {
    return JSON.stringify(value);
  }
  return value;
}

// Column names are interpolated (quoted) directly into INSERT/UPDATE SQL text below — they
// can never come from arbitrary request input. Require a plain identifier shape (stricter
// than the generic sanitizeName() used elsewhere in this file, which only blocks a handful
// of SQL keywords and ';') so that even a corrupted/unexpected metadata.columns[].name can't
// break out of the surrounding double-quotes.
const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Whitelists the incoming row to known columns (dropping anything not declared on the source —
// e.g. UI-only fields) and coerces each value per its declared type.
function buildRowPayload(row, columns) {
  const byName = new Map(columns.map(c => [c.name, c]).filter(([name]) => SAFE_IDENTIFIER.test(name)));
  const payload = {};
  for (const [key, value] of Object.entries(row || {})) {
    if (!byName.has(key)) continue;
    payload[key] = coerceColumnValue(value, byName.get(key).type);
  }
  return payload;
}

// `only`: the columns this create may set; `stamp`: values set by the server over whatever the row says (an
// owner's create, routes/uda/rowWriteAuth.js: the owner column). Both null for an editor's create.
async function createExternalRow(env, view_id, row, { only = null, stamp = null } = {}) {
  const { db, table_schema, table_name, columns, pkCol } = await resolveEditableTable(env, view_id);
  const payload = buildRowPayload(row, columns);
  if (only) for (const key of Object.keys(payload)) if (!only.includes(key)) delete payload[key];
  if (stamp) Object.assign(payload, buildRowPayload(stamp, columns));

  const cols = Object.keys(payload);
  if (!cols.length) throw new Error('No editable columns in the provided row');

  const colList = cols.map(c => `"${c}"`).join(', ');
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  const { rows } = await db.query(
    `INSERT INTO "${table_schema}"."${table_name}" (${colList}) VALUES (${placeholders}) RETURNING *`,
    cols.map(c => payload[c])
  );
  return { ...rows[0], id: rows[0][pkCol] };
}

// Reject a missing/blank id up front with a clear message, rather than letting it reach
// the driver as an ambiguous bound parameter (`WHERE "pk" = $N` with $N unset).
function requireRowId(id) {
  if (id === undefined || id === null || id === '') throw new Error('A row id is required');
}

// `only`: the columns this write may set (an owner's edit, routes/uda/rowWriteAuth.js); null sets every
// declared column the row carries.
async function updateExternalRow(env, view_id, id, row, { only = null } = {}) {
  requireRowId(id);
  const { db, table_schema, table_name, columns, pkCol } = await resolveEditableTable(env, view_id);
  const payload = buildRowPayload(row, columns);
  delete payload[pkCol]; // never let a row update overwrite the primary key
  if (only) for (const key of Object.keys(payload)) if (!only.includes(key)) delete payload[key];

  const cols = Object.keys(payload);
  if (!cols.length) throw new Error('No editable columns in the provided row');

  const setClauses = cols.map((c, i) => `"${c}" = $${i + 1}`).join(', ');
  const { rows } = await db.query(
    `UPDATE "${table_schema}"."${table_name}" SET ${setClauses} WHERE "${pkCol}" = $${cols.length + 1} RETURNING *`,
    [...cols.map(c => payload[c]), id]
  );
  if (!rows.length) throw new Error(`Row ${id} not found`);
  return { ...rows[0], id: rows[0][pkCol] };
}

async function deleteExternalRow(env, view_id, id) {
  requireRowId(id);
  const { db, table_schema, table_name, pkCol } = await resolveEditableTable(env, view_id);
  const { rowCount } = await db.query(`DELETE FROM "${table_schema}"."${table_name}" WHERE "${pkCol}" = $1`, [id]);
  if (!rowCount) throw new Error(`Row ${id} not found`);
  return { deleted: true, id };
}

async function clearViewData(env, view_id) {
  const { isDms, db, app, type, splitMode, table_schema, table_name } = await getEssentials({ env, view_id: +view_id });
  if (!isDms) throw new Error('clearViewData only supported for DMS internal_table sources');

  // A clear deletes every row: a dataset with Editable turned off refuses it like any other row write
  // (routes/dms/sourceEditable.js). The rows' type names the source, `{source}|{view}:data`.
  const ownerSlug = parseSplitDataType(type || '')?.source;
  if (ownerSlug) {
    const { rows: [source] } = await db.query(
      `SELECT data FROM ${await dmsMainTable(db, app, splitMode)} WHERE app = $1 AND type LIKE '%|' || $2 || ':source' ORDER BY id DESC LIMIT 1`,
      [app, ownerSlug]);
    if (source && refusesRowWrites(source.data)) throw notEditableError();
  }

  // Only ever a split table. A type that doesn't resolve to one falls back to the main table, which
  // is `data_items` in legacy mode and on per-app Postgres, but `data_items__<app>` on per-app
  // SQLite: comparing with 'data_items' alone let a clear empty a whole app there.
  const mainTbl = await dmsMainTable(db, app, splitMode);
  const isMain = (ts, tn) => tn === 'data_items' || tn === mainTbl || `${ts}.${tn}` === mainTbl;
  if (isMain(table_schema, table_name)) throw new Error('Cannot clear the main data_items table — split table not found for this view');

  const execClear = async (ts, tn) => {
    const fqt = db.type === 'postgres' ? `"${ts}"."${tn}"` : `"${tn}"`;
    await db.query(db.type === 'postgres' ? `TRUNCATE TABLE ${fqt}` : `DELETE FROM ${fqt}`);
  };

  await execClear(table_schema, table_name);

  // Old data kept invalid rows in their own split table; clear it too when there is one. Today
  // invalid rows share the view's split table, and this type resolves to the main table: skipped.
  const [appPart, sourceSlug] = env.split('+');
  try {
    const inv = await getEssentials({ env: `${appPart}+${sourceSlug}-invalid-entry`, view_id: +view_id });
    if (!isMain(inv.table_schema, inv.table_name)) await execClear(inv.table_schema, inv.table_name);
  } catch (e) {
    // invalid-entry table not yet created — nothing to clear
  }

  return { cleared: true, table: table_name };
}

module.exports = {
  getResponseColumnName,

  // Sources
  getSourcesLength,
  getSourceIdsByIndex,
  getSourceById,
  updateSource,
  setAuthoritativeView,
  clearAuthoritativeView,
  readSourceMetadata,
  mutateSourceMetadata,
  getHiddenCategories,
  hiddenCategoryClause,
  LIFECYCLE_CATEGORIES,
  setIndexColumn,
  setPrimaryKeyColumn,
  getSourcePrimaryKeyInfo,
  clearViewData,
  createExternalRow,
  updateExternalRow,
  deleteExternalRow,
  readExternalRow,
  buildRowPayload,
  setRowOwnership,

  // Views
  getViewLengthBySourceId,
  getViewsByIndexBySourceId,
  getViewById,
  updateView,
  getViewBySrcCategories,
  createSourceView,
  getViewLineageById,
  getSourceLineageById,

  // Data queries
  simpleFilterLength,
  simpleFilter,
  dataById,

  // Exported for testing
  translatePgToSqlite,
  resolveIdAttribute,
  getHiddenSourceTypes,
  DEFAULT_HIDDEN_SOURCE_TYPES
};
