const { getDb, getChDb } = require('#db/index.js');
const { loadConfig } = require('#db/config.js');
const { resolveTable, parseType, isSplitType, ensureSequence, ensureTable, getSequenceName, resolveSplitMode } = require('#db/table-resolver.js');
const { parseSplitDataType, getKind } = require('#db/type-utils.js');
const { extractTimeFilterValues, buildTimeFilterSQL } = require('./time-filter.js');
const { resultCache } = require('./resultCache.js');
const { checkText, refuseText } = require('./queryText.js');

/**
 * Resolve the fully-qualified main table name for DMS content (non-split items).
 * In per-app mode → data_items__{app} (dms_{app}.data_items on Postgres); in legacy mode → data_items.
 * Ensures the table and sequence exist in per-app mode. Callers pass the config's resolved mode;
 * without one, the env var or the per-app default applies.
 */
async function dmsMainTable(db, app, splitMode) {
  splitMode = splitMode || resolveSplitMode();
  const { fullName, schema, table } = resolveTable(app, 'pattern', db.type, splitMode);
  // ensureTable() no-ops for the shared dms.data_items (legacy mode)
  await ensureSequence(db, app, db.type, splitMode);
  await ensureTable(db, schema, table, db.type, getSequenceName(app, db.type, splitMode), { checks: true });
  return fullName;
}

// ================================================= SQL Sanitization ================================================

const disallowedKeywords = ['select', 'create', 'drop', 'update', 'delete', 'insert', 'alter', 'exec', 'union', 'cast'];
const disallowedSymbols = [';'];

/**
 * Sanitize column/table names to prevent SQL injection.
 * Returns the trimmed name if safe, false if unsafe.
 * For arrays, filters out unsafe names.
 */
function sanitizeName(name) {
  const isValid = (n) => {
    if (typeof n !== 'string') return false;
    const trimmed = n.trim();
    if (disallowedKeywords.some(kw => new RegExp(`\\b${kw}\\b`, 'i').test(trimmed))) return false;
    if (disallowedSymbols.some(sym => trimmed.includes(sym))) return false;
    return trimmed;
  };

  if (Array.isArray(name)) return name.filter(isValid);
  return isValid(name);
}

// ============================================= Column Name Helpers ================================================

/**
 * Extract the response column name from a SQL expression.
 * "geoid" → "geoid"
 * "data->>'title' as title" → "title"
 * "data->>'2_col' as \"2_col\"" → "2_col"
 * "substring(geoid, 1, 2) as state_fips" → "state_fips"
 * "ds.geoid" → "geoid" 
 */
function getResponseColumnName(nameWithAccessors, part = 1) {
  // The SQL alias is the TRAILING `as <identifier>`. Match it from the end so an
  // " as " sitting *inside* a string literal or expression — e.g.
  // `'data as of … ' || … as asof` — isn't mistaken for the alias. Splitting on the
  // FIRST " as " corrupted such columns: a bogus 60+ char "alias" tripped the
  // columnNameMap long-name rename, unterminating the literal and exposing its
  // `·` unquoted ("syntax error at or near ·"). `part` 0 = expression, 1 = alias.
  const aliasMatch = nameWithAccessors.match(/^([\s\S]+)\s+as\s+("[^"]+"|\w+)\s*$/i);
  if (aliasMatch) {
    // Strip double quotes added by quoteAlias for digit-prefixed identifiers
    return part === 0 ? aliasMatch[1] : aliasMatch[2].replace(/^"|"$/g, '');
  }
  return nameWithAccessors.split(".").pop();
}
/**
 * Quote a SQL alias if it starts with a digit (invalid as an unquoted identifier in SQLite).
 * Handles both bare names ("2_col" → "\"2_col\"") and full expressions
 * ("data->>'x' as 2_col" → "data->>'x' as \"2_col\"").
 */
function quoteAlias(nameOrExpr) {
  const asMatch = nameOrExpr.match(/^(.+\s+as\s+)(\S+)$/i);
  if (asMatch) {
    const [, prefix, alias] = asMatch;
    return /^\d[^"\\]*$/.test(alias) ? `${prefix}"${alias}"` : nameOrExpr;
  }
  return /^\d[^"\\]*$/.test(nameOrExpr) ? `"${nameOrExpr}"` : nameOrExpr;
}

/** A requested column as it goes into the SELECT list. Checked here, after every rewrite of its text. */
function selectColumn(attr) {
  const column = quoteAlias(attr);
  checkText('A column', column, 'pg');
  return column;
}

// ============================================= DMS source lookup ===============================================

/**
 * The data type, column attributes and source id behind a DMS dataset request (`app+sourceSlug`, view id):
 * up to three reads of the app's main table.
 */
async function readDmsSource({ db, mainTbl, app, rawType, view_id }) {
  // For DMS, the type may be suffixed with -view_id for versioned data
  let type = rawType;
  let dmsAttributes;

  if (view_id) {
    // Look up the view_id item to check if it's versioned data
    const sanitisedApp = sanitizeName(app);

    if (sanitisedApp) {
      const versionTypeRows = await db.query(
        `SELECT type AS version_type FROM ${mainTbl} WHERE app = $1 AND id = $2`,
        [sanitisedApp, view_id]
      );
      const version_type = versionTypeRows?.rows?.[0]?.version_type;

      if (version_type && version_type.includes('|')) {
        if (getKind(version_type) === 'view') {
          // New format: view type is '{sourceSlug}|v1:view'
          // The client sends env as 'app+sourceSlug', so rawType IS the source slug.
          // Construct data type as '{sourceSlug}|{view_id}:data'
          const isInvalid = type.endsWith('-invalid-entry');
          const baseType = isInvalid ? type.replace('-invalid-entry', '') : type;
          type = isInvalid
            ? `${baseType}|${view_id}:data-invalid-entry`
            : `${baseType}|${view_id}:data`;

          // Look up source config by source slug in type column
          const configRows = await db.query(
            `SELECT data->>'config' AS config FROM ${mainTbl} WHERE app = $1 AND type LIKE '%|' || $2 || ':source' ORDER BY id DESC LIMIT 1`,
            [sanitisedApp, rawType]
          );
          dmsAttributes = JSON.parse(configRows?.rows?.[0]?.config || '{}')?.attributes || [];
        } else {
          // Legacy format: view type has pipes but no :view kind
          const sanitisedType = sanitizeName(rawType.replace(`-${view_id}`, '').replace('-invalid-entry', ''));
          if (sanitisedType) {
            if (!type.endsWith(`-${view_id}`) && !type.endsWith(`${view_id}-invalid-entry`)) {
              type = type.endsWith('-invalid-entry') && !type.includes(view_id)
                ? type.replace('-invalid-entry', `${view_id}-invalid-entry`)
                : `${type}-${view_id}`;
            }

            const sourceVersionType = version_type.split('|').slice(0, 2).join('|');
            const configRows = await db.query(
              `SELECT data->>'config' AS config FROM ${mainTbl} WHERE app = $1 AND type = $2 AND data->>'doc_type' = $3`,
              [sanitisedApp, sourceVersionType, sanitisedType]
            );
            dmsAttributes = JSON.parse(configRows?.rows?.[0]?.config || '{}')?.attributes || [];
          }
        }
      }
    }
  }

  // Normalize split type to lowercase — stored data uses lowercase type strings
  // but the client may send mixed case from doc_type (e.g., 'Actions_Revised-1074456')
  if (isSplitType(type)) {
    type = type.toLowerCase();
  }

  // Look up source_id for split type naming
  let sourceId = null;
  if (isSplitType(type)) {
    // New format: {source}|{view}:data — look up source by instance name in type column
    const newParsed = parseSplitDataType(type);
    if (newParsed) {
      const srcRows = await db.query(
        `SELECT id FROM ${mainTbl} WHERE app = $1 AND type LIKE '%|' || $2 || ':source' ORDER BY id DESC LIMIT 1`,
        [app, newParsed.source]
      );
      sourceId = srcRows?.rows?.[0]?.id || null;
    } else {
      // Legacy format: {docType}-{viewId} — look up source by data.doc_type
      const parsed = parseType(type);
      if (parsed && parsed.docType) {
        const srcRows = await db.query(
          `SELECT id FROM ${mainTbl} WHERE app = $1 AND lower(${db.type === 'postgres' ? "data->>'doc_type'" : "json_extract(data, '$.doc_type')"}) = lower($2) AND (type LIKE '%|source' OR type LIKE '%:source') ORDER BY id DESC LIMIT 1`,
          [app, parsed.docType]
        );
        sourceId = srcRows?.rows?.[0]?.id || null;
      }
    }
  }
  return { type, dmsAttributes, sourceId };
}

// Every query on a DMS dataset starts with that lookup, and a page asks many questions of few datasets: one
// render of a MitigateNY hazard page made it 57 times for 5 datasets, 171 statements (2026-11-26). Callers
// asking for the same dataset while a lookup is in flight share it. With the result cache on
// (./resultCache.js) the answer is also kept for the cache's window, as a view's table is below.
const _dmsSourceCache = new WeakMap();   // db -> Map(key -> { value: Promise, at, settled })

function dmsSourceOf({ db, mainTbl, app, rawType, view_id }) {
  let bySource = _dmsSourceCache.get(db);
  if (!bySource) { bySource = new Map(); _dmsSourceCache.set(db, bySource); }
  const key = JSON.stringify([mainTbl, app, rawType, view_id == null ? null : String(view_id)]);
  const cache = resultCache();
  const keepMs = cache.mode() === 'off' ? 0 : cache.windowMs();
  const hit = bySource.get(key);
  if (hit && (!hit.settled || Date.now() - hit.at < keepMs)) return hit.value;
  if (bySource.size > 5000) bySource.clear();
  const entry = { value: readDmsSource({ db, mainTbl, app, rawType, view_id }), at: 0, settled: false };
  bySource.set(key, entry);
  entry.value.then(
    () => { entry.settled = true; entry.at = Date.now(); if (!keepMs) bySource.delete(key); },
    () => { if (bySource.get(key) === entry) bySource.delete(key); }
  );
  return entry.value;
}

// ============================================= Environment Detection ===============================================

/**
 * Resolve the database, table, and mode for a given env + view_id.
 *
 * DMS mode: env contains "+" (e.g. "myapp+page") → queries dms.data_items
 * DAMA mode: env is a pgEnv config name → queries data_manager.sources/views
 *
 * Returns { isDms, db, app, type, table_schema, table_name, dmsAttributes }
 */
async function getEssentials({ env, view_id, options = {} }) {
  const parsedOptions = typeof options === 'string' ? JSON.parse(options) : options;
  const isDms = env.includes('+') && !parsedOptions.isDama;
  const { join } = parsedOptions;

  // DMS uses the DMS database; DAMA uses the env as pgEnv config name
  const dbEnv = isDms ? (process.env.DMS_DB_ENV || 'dms-sqlite') : env;
  let db = getDb(dbEnv);

  if (isDms) {
    const config = loadConfig(dbEnv);
    const splitMode = config.splitMode || process.env.DMS_SPLIT_MODE || 'legacy';
    const [app, rawType] = env.split('+');

    // Resolve the main table for DMS content lookups (patterns, sources, views)
    const mainTbl = await dmsMainTable(db, app, splitMode);
    const { type, dmsAttributes, sourceId } = await dmsSourceOf({ db, mainTbl, app, rawType, view_id });

    // Resolve the correct table for this (app, type) pair
    const { schema: table_schema, table: table_name } = resolveTable(app, type, db.type, splitMode, sourceId);

    // Ensure split tables exist (no-op for data_items)
    if (table_name !== 'data_items') {
      const seqName = getSequenceName(app, db.type, splitMode);
      await ensureSequence(db, app, db.type, splitMode);
      await ensureTable(db, table_schema, table_name, db.type, seqName);
    }
    // DMS content never lives on ClickHouse — dbType is always pg for DMS mode.
    // DMS rows are always looked up by the split table's `id` (dataById), so no feature id column.
    return { isDms, db, app, type, table_schema, table_name, dmsAttributes, featureIdColumn: null, splitMode, dbType: 'pg' };
  }

  // DAMA mode — view may point at a ClickHouse-backed table via a
  // `clickhouse.<schema>` prefix in data_manager.views.table_schema. When it
  // does, swap in the CH adapter and strip the prefix before returning.
  let { table_schema, table_name, featureIdColumn = null, isEditable = false } = await getDataTableFromViewId({ db, view_id });
  let dbType = 'pg';
  if (typeof table_schema === 'string' && table_schema.startsWith('clickhouse.')) {
    dbType = 'ch';
    table_schema = table_schema.replace(/^clickhouse\./, '');
    db = getChDb(env);
  }
  return { isDms, db, app: null, type: null, table_schema, table_name, dmsAttributes: undefined, featureIdColumn, dbType, isEditable };
}

/**
 * A dataset query whose rows sit in the app's MAIN table, where every page, section and settings row of the site
 * is too: which of them it may see. Sets `ctx.rowsSql`, the relation every query on `ctx` then reads
 * (`fromTable`): the rows of this `app` + `type` only, and, for a row kind of the site (`docs|page`), only those
 * `reader` may read (routes/auth readableRows). A dataset's own split table, and an external one, are untouched.
 * `reader`: `{ user, subdomain }`; none is a signed-out reader.
 */
const isMainRows = (ctx) => ctx.isDms && !isSplitType(ctx.type || '');
const sqlText = (v) => {
  // these go into SQL that is renumbered and rewritten later (`$1`, `?`), so they can hold neither
  if (/[$?\\\0]/.test(String(v))) throw new Error('Not a dataset: unexpected characters in its name');
  return `'${String(v).replace(/'/g, "''")}'`;
};

async function scopeRows(ctx, reader) {
  if (!isMainRows(ctx)) return ctx;
  const { db, app, type } = ctx;
  const table = `${ctx.table_schema}.${ctx.table_name}`;
  let ids = null;
  if (/[|:]/.test(type || '')) {
    const { loadGrantRowsOfType } = require('../sync/grantRows');
    const rows = await loadGrantRowsOfType(db, table, app, type);
    const ok = await mayReadRows(ctx, reader, rows);
    if (ok.includes(false)) ids = rows.filter((_, i) => ok[i]).map((r) => Number(r.id));
  }
  ctx.rowsSql = `(SELECT * FROM ${table} WHERE app = ${sqlText(app)} AND type = ${sqlText(type)}${ids ? ` AND id IN (${ids.join(',') || 'NULL'})` : ''})`;
  return ctx;
}

function mayReadRows({ db, app, table_schema, table_name }, reader, rows) {
  const { readableRows } = require('../auth');
  const { rowLookups } = require('../sync/grantRows');
  return readableRows(rows, {
    app, user: (reader && reader.user) || null, subdomain: (reader && reader.subdomain) || '', kind: 'dataset row',
    ...rowLookups(db, `${table_schema}.${table_name}`, app),
  });
}

/** Of `ids`, those a by-id dataset read may answer: in the main table, this app's rows `reader` may read. */
async function readableRowIds(ctx, reader, ids) {
  if (!isMainRows(ctx)) return ids;
  const { loadGrantRows } = require('../sync/grantRows');
  const rows = (await loadGrantRows(ctx.db, `${ctx.table_schema}.${ctx.table_name}`, ids.map(Number).filter(Number.isSafeInteger)))
    .filter((r) => r.app === ctx.app);
  // a dataset's rows from before split tables (`{doc_type}-{view}`) are no kind of site row: open, as they were
  const site = rows.filter((r) => /[|:]/.test(r.type || ''));
  const ok = await mayReadRows(ctx, reader, site);
  const closed = new Set(site.filter((_, i) => !ok[i]).map((r) => String(r.id)));
  return rows.map((r) => r.id).filter((id) => !closed.has(String(id)));
}

/** What a query on `ctx` reads FROM. Main-table rows that were never scoped are a bug, and are not served. */
function fromTable(ctx, alias = '') {
  if (ctx.rowsSql) return `${ctx.rowsSql} AS ${alias || 'data_items'}`;
  if (isMainRows(ctx)) throw new Error('dataset query on unscoped site rows');
  return `${ctx.table_schema}.${ctx.table_name}${alias ? ` as ${alias}` : ''}`;
}

/**
 * Look up a view's data table from data_manager.views
 */
// With the result cache on (./resultCache.js), a view's table is remembered for the cache's window: a query
// answered from memory would otherwise still start with this lookup, which reads the source's whole metadata.
const _viewTableCache = new WeakMap();   // db -> Map(view_id -> { value, at })

async function getDataTableFromViewId({ db, view_id }) {
  if (!view_id) return {};
  const cache = resultCache();
  if (cache.mode() === 'off') return readDataTableFromViewId({ db, view_id });
  let byView = _viewTableCache.get(db);
  if (!byView) { byView = new Map(); _viewTableCache.set(db, byView); }
  const hit = byView.get(+view_id);
  if (hit && Date.now() - hit.at < cache.windowMs()) return hit.value;
  const value = await readDataTableFromViewId({ db, view_id });
  if (byView.size > 5000) byView.clear();
  byView.set(+view_id, { value, at: Date.now() });
  return value;
}

async function readDataTableFromViewId({ db, view_id }) {

  const vTbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const sTbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const sql = `
    SELECT v.table_schema, v.table_name, s.metadata
    FROM ${vTbl} v
    LEFT JOIN ${sTbl} s ON s.source_id = v.source_id
    WHERE v.view_id = $1
  `;
  const { rows } = await db.query(sql, [+view_id]);

  if (!rows.length) return {};

  const raw = rows[0].metadata;
  const metadata = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
  // The column a map feature's id refers to, when the source names one explicitly (`isFeatureId`).
  // Not `isIndex`: that flag only asks for an index, and indexing a filter column must not change
  // which column identifies features (setindex-composite-covering-indexes.md).
  const featureIdColumn = (metadata.columns || []).find(c => c.isFeatureId)?.name || null;

  // the source's Editable flag (one flag for every source: source-editable-flag-everywhere.md); the result
  // cache keeps answers only for sources where it is not true
  return { table_schema: rows[0].table_schema, table_name: rows[0].table_name, featureIdColumn, isEditable: metadata.isEditable === true };
}

// ============================================= DMS Source/View Helpers =============================================

/**
 * Get pattern IDs for a DMS site.
 *
 * Patterns use the post-refactor type scheme `{site}|{instance}:pattern`.
 * The env's right half is the pattern instance name (e.g., env `myapp+my_docs`
 * targets the pattern whose instance is `my_docs`). Matching the exact
 * instance segment in the type column avoids the substring false positives
 * that came from the old `type LIKE '%<instance>%'` shape and the reliance
 * on `data.doc_type` that was dropped in the type-system refactor.
 */
async function getSitePatterns({ db, app, env, splitMode }) {
  const tbl = await dmsMainTable(db, app, splitMode);
  const instance = env.includes('+') ? env.split('+')[1] : null;

  const sql = instance
    ? `SELECT id FROM ${tbl} WHERE app = $1 AND type LIKE '%|' || $2 || ':pattern'`
    : `SELECT id FROM ${tbl} WHERE app = $1 AND type LIKE '%:pattern'`;
  const params = instance ? [app, instance] : [app];
  const { rows } = await db.query(sql, params);
  return rows.map(r => r.id);
}

/**
 * Get sources referenced by the given pattern IDs. Reads each pattern's
 * `data.sources` array (dmsEnv-less patterns) or follows `data.dmsEnvId`
 * to pull sources from the linked dmsEnv row. Pattern IDs are already
 * filtered by `getSitePatterns`, so no further type-column filtering is
 * needed here — and `data.doc_type` has been removed from all new pattern
 * rows by the type-system refactor.
 */
async function getSiteSources({ db, app, pattern_ids, splitMode }) {
  if (!pattern_ids.length) return [];

  const tbl = await dmsMainTable(db, app, splitMode);
  const sql = `
    SELECT data->'sources' AS sources, data->>'dmsEnvId' AS dms_env_id
    FROM ${tbl}
    WHERE id = ANY($1)
  `;
  const { rows } = await db.query(sql, [pattern_ids.map(Number)]);

  if (!rows.length) return [];

  // Collect sources from patterns, and dmsEnvIds to look up
  const allSources = [];
  const dmsEnvIds = [];

  for (const row of rows) {
    if (row.dms_env_id) {
      dmsEnvIds.push(+row.dms_env_id);
    } else {
      const sources = typeof row.sources === 'string' ? JSON.parse(row.sources) : (row.sources || []);
      allSources.push(...sources);
    }
  }

  // Fetch sources from dmsEnv rows
  if (dmsEnvIds.length) {
    const envSql = `SELECT data->'sources' AS sources FROM ${tbl} WHERE id = ANY($1)`;
    const { rows: envRows } = await db.query(envSql, [dmsEnvIds]);
    for (const envRow of envRows) {
      const sources = typeof envRow.sources === 'string' ? JSON.parse(envRow.sources) : (envRow.sources || []);
      allSources.push(...sources);
    }
  }

  // Drop refs whose source row no longer exists. A delete that bypassed the
  // cascade (direct SQL, an old server) leaves dangling {ref, id} entries in
  // the env/pattern arrays; counting or rendering them produces ghost entries
  // in the datasets list, so length/byIndex/byId must all agree on live rows.
  const refIds = allSources.map(s => Number(s?.id)).filter(Number.isFinite);
  const aliveIds = new Set();
  if (refIds.length) {
    const { rows: alive } = await db.query(`SELECT id FROM ${tbl} WHERE id = ANY($1)`, [refIds]);
    for (const r of alive) aliveIds.add(Number(r.id));
  }
  const listed = allSources.filter(s => aliveIds.has(Number(s?.id)));

  return listed;
}

// ================================================= Filter Builders ================================================

/**
 * Build a WHERE clause condition for a single filter type.
 * Uses PostgreSQL ANY($N) syntax — DAMA targets are always PostgreSQL.
 * For DMS mode (which could be SQLite), use buildArrayComparison from query-utils instead.
 */
function handleFiltersType(id_col, id_vals, index, type, isDms) {
  const typeMap = {
    filter:  { null: 'IS', symbol: '=' },
    exclude: { array: 'NOT', null: 'IS NOT', symbol: '=' },
    gt:  { symbol: '>' },
    gte: { symbol: '>=' },
    lt:  { symbol: '<' },
    lte: { symbol: '<=' },
    like: { symbol: 'LIKE' }
  };

  // `neq` (not-equal) is array-exclude semantics ("value not in this set") — map it
  // onto the exclude branch so it reuses the robust ANY()/NULL handling. A leaf can
  // carry `neq` (e.g. roadname neq '' to drop blank groups) without it being a
  // first-class client op.
  if (type === 'neq') type = 'exclude';
  // Unknown op → emit no condition instead of crashing on `typeMap[type].symbol`
  // (an unrecognised op used to throw "Cannot read properties of undefined", which
  // failed the entire WHERE build — and with it the length request → empty table).
  if (!typeMap[type]) return '';

  const conditions = [];

  if (['filter'].includes(type)) {
    const arrayVals = id_vals.filter(v => !['null', 'not null'].includes(v));
    const nullVals = id_vals.find(v => ['null', 'not null'].includes(v));

    if (arrayVals.length && nullVals) {
      conditions.push(`(${typeMap[type].array || ''} ${id_col} ${typeMap[type].symbol} ANY(${index}) OR ${id_col} ${typeMap[type].null} ${nullVals})`);
    } else {
      arrayVals.length && conditions.push(`${typeMap[type].array || ''} ${id_col} ${typeMap[type].symbol} ANY(${index})`);
      nullVals && conditions.push(`${id_col} ${typeMap[type].null} ${nullVals}`);
    }
  } else if (['exclude'].includes(type)) {
    const arrayVals = id_vals.filter(v => !['null', 'not null'].includes(v));
    const nullVals = id_vals.find(v => ['null', 'not null'].includes(v));

    const array_cdn = `${typeMap[type].array || ''} (CASE WHEN ${id_col} IS NULL THEN 'null' ELSE ${id_col} END) ${typeMap[type].symbol} ANY(${index})`;
    const null_cdn = `${id_col} ${typeMap[type].null} ${nullVals}`;
    if (arrayVals.length && nullVals) {
      // AND, not OR: exclude semantics are "none of these values AND not null".
      // With OR (mirroring the filter branch, where OR is correct for
      // "IN list OR IS NULL") the predicate is a tautology — non-null rows
      // satisfy `IS NOT NULL`, null rows satisfy `'null' != ANY(values)` —
      // so an exclude leaf carrying the null sentinel (the client's
      // `is_not_null` op emits `['null', '']` for text columns) silently
      // matched every row.
      conditions.push(`(${array_cdn} AND ${null_cdn})`);
    } else {
      arrayVals.length && conditions.push(array_cdn);
      nullVals && conditions.push(null_cdn);
    }
  } else if (type === 'like') {
    id_vals && conditions.push(`lower((${id_col})::text) ${typeMap[type].symbol} lower(${index})`);
  } else {
    // gt, gte, lt, lte: for DMS, numbers stored as text need cast
    const col = isDms ? `(${id_col})::numeric` : id_col;
    id_vals && conditions.push(`${col} ${typeMap[type].symbol} ${index}`);
  }

  return conditions.join(' and ');
}

/**
 * Get values to pass to SQL, excluding 'null' and 'not null' sentinel strings.
 */
function getValuesExceptNulls(conditions) {
  return Object.values(conditions)
    .map(v => Array.isArray(v)
      ? v.filter(v1 => !['null', 'not null'].includes(v1))
      : (['null', 'not null'].includes(v) ? null : v))
    .filter(v => Array.isArray(v) ? v.length : v);
}

/**
 * Build WHERE clause from simple filter options.
 * Returns a string like "WHERE app = ANY($1) AND ..." or empty string.
 */
function handleFilters({ filter, exclude, gt, gte, lt, lte, like, filterRelation = 'and', isDms, app, type, joinPresent = false }) {
  let i = 0;
  const isNull = (val) =>
    Array.isArray(val)
      ? !val.filter(v1 => !['null', 'not null'].includes(v1)).length
      : ['null', 'not null'].includes(val);

  const mapConditions = (conditions, filterType) => {
    return Object.keys(conditions).map((id_col) => {
      i = isNull(conditions[id_col]) ? i : ++i;
      return handleFiltersType(id_col, conditions[id_col], `$${i}`, filterType, isDms);
    }).filter(Boolean);
  };

  // When a join is present, both ds and the joined table(s) carry physical
  // app/type columns — bare references would be ambiguous in Postgres. Qualify
  // with the ds alias so the filter targets only the base table.
  const appKey = joinPresent ? 'ds.app' : 'app';
  const typeKey = joinPresent ? 'ds.type' : 'type';
  const dmsAppTypeClause = isDms ? mapConditions({ [appKey]: [app], [typeKey]: [type] }, 'filter') : [];
  const clauses = [
    ...mapConditions(filter, 'filter'),
    ...mapConditions(exclude, 'exclude'),
    ...mapConditions(gt, 'gt'),
    ...mapConditions(gte, 'gte'),
    ...mapConditions(lt, 'lt'),
    ...mapConditions(lte, 'lte'),
    ...mapConditions(like, 'like'),
  ];

  if (!clauses.length && !dmsAppTypeClause.length) return '';

  return `WHERE ${dmsAppTypeClause.length ? ` ${dmsAppTypeClause.join(' and ')}` : ''}
    ${dmsAppTypeClause.length && clauses.length ? 'and' : ''} ${clauses.length ? `(${clauses.join(` ${sanitizeName(filterRelation) || 'and'} `)})` : ''}`;
}

// ============================================= Complex Filter Groups ==============================================

/** Recursively collects every `col` referenced by a filterGroups tree. */
function getColumnsFromGroup(node) {
  if (!node) return [];
  if (node.groups) return node.groups.flatMap(getColumnsFromGroup);
  return node.col ? [node.col] : [];
}

function getValuesFromGroup(node) {
  if (!node) return [];
  if (node.groups) return node.groups.flatMap(getValuesFromGroup);
  // `empty` / `notempty` are unary — buildLeafSQL emits no placeholder for them,
  // so emit no bind value here regardless of any stray `value` left on the leaf,
  // keeping the values array in lockstep with the emitted $N placeholders.
  if (node.op === 'empty' || node.op === 'notempty' || node.op === 'never') return [];
  // `time` op carries a structured value object — extract its bind values in
  // the same canonical order buildTimeFilterSQL mints placeholders.
  if (node.op === 'time') {
    return extractTimeFilterValues(node.value);
  }
  if (!node.value) return [];
  if (Array.isArray(node.value)) {
    const filtered = node.value.filter(v => !['null', 'not null'].includes(v));
    return filtered.length ? [filtered] : [];
  }
  if (['null', 'not null'].includes(node.value)) return [];
  // Comparison ops (gt, gte, lt, lte, like) expect scalar values;
  // filter/exclude use = ANY($N) which expects an array.
  if (['gt', 'gte', 'lt', 'lte', 'like'].includes(node.op)) {
    return [node.value];
  }
  return [[node.value]];
}

function buildLeafSQL(node, ctx, isDms, dbType) {
  const { col, op, value, isExternal } = node;

  // `empty` / `notempty` are UNARY: match rows with no value (NULL or '') or its
  // inverse. They consume NO bind placeholder (getValuesFromGroup emits none for
  // them), so they must stay ahead of both the `value == null` guard and the
  // placeholder allocation below. `col` is already the fully-qualified accessor
  // (data->>'x', or ds.data->>'x' under a join) — used verbatim like the sibling ops.
  if (op === 'empty') return `(${col} IS NULL OR ${col} = '')`;
  if (op === 'notempty') return `(${col} IS NOT NULL AND ${col} <> '')`;
  // `never` matches no row: a join condition whose page variable is empty (the
  // client's resolveJoinFilterGroups). No column, no value, no placeholder.
  if (op === 'never') return '1 = 0';

  // External filters are already applied via old-style filter/like/etc. objects —
  // they exist in filterGroups only for UI tracking, not SQL generation.
  // Also skip nodes with no value (would generate a placeholder with no matching param).
  if (value == null) return '';

  // `time` op: structured value (ranges/dow/timeOfDay/tz/compareEnd) compiled
  // into a single compound predicate. Values are extracted by getValuesFromGroup
  // in the same canonical order the SQL emits placeholders. PostgreSQL only in
  // Phase 1 — buildTimeFilterSQL throws on SQLite/ClickHouse.
  if (op === 'time') {
    return buildTimeFilterSQL(value, col, ctx, isDms, dbType);
  }

  // array_contains / array_not_contains: check if a JSON array column contains (or doesn't contain) any of the given values
  if (op === 'array_contains' || op === 'array_not_contains') {
    const vals = Array.isArray(value) ? value : [value];
    if (!vals.length) return '';
    const index = `$${++ctx.index}`;
    const not = op === 'array_not_contains' ? 'NOT ' : '';
    if (dbType === 'sqlite') {
      // json_each returns rows with a .value column
      return `${not}EXISTS (SELECT 1 FROM json_each(${col}) _ac WHERE _ac.value = ANY(${index}))`;
    }
    // PostgreSQL: real column values aren't guaranteed to be valid JSON (empty
    // strings, legacy plain-text values, truncated/malformed array-looking text
    // like '[' or '[abc]') — casting straight to jsonb would throw "invalid
    // input syntax for type json" on those instead of treating them as a
    // scalar. pg_input_is_valid checks JSON validity without throwing, so only
    // genuinely well-formed values reach the ::jsonb cast.
    return `${not}EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN pg_input_is_valid((${col}), 'jsonb') AND jsonb_typeof((${col})::jsonb) = 'array' THEN (${col})::jsonb ELSE jsonb_build_array((${col})::text) END) _ac WHERE _ac = ANY(${index}))`;
  }

  const vals = Array.isArray(value) ? value : [value];
  const index = vals.some(v => !['null', 'not null'].includes(v))
    ? `$${++ctx.index}`
    : `$${ctx.index}`;
  return handleFiltersType(col, vals, index, op, isDms);
}

function buildGroupSQL(node, ctx, isDms, dbType) {
  const clauses = node.groups
    .map(child => child.groups ? buildGroupSQL(child, ctx, isDms, dbType) : buildLeafSQL(child, ctx, isDms, dbType))
    .filter(Boolean);
  if (!clauses.length) return '';
  return `(${clauses.join(` ${node.op.toLowerCase()} `)})`;
}

function handleFilterGroups({ filterGroups, isDms, startIndex = 0, dbType }) {
  if (!filterGroups || !filterGroups.groups?.length) return { sql: '', values: [] };
  const ctx = { index: startIndex, values: [] };
  const sql = buildGroupSQL(filterGroups, ctx, isDms, dbType);
  return { sql, values: ctx.values };
}

// ============================================= Aggregation Helpers ================================================

function handleGroupBy(groups) {
  const sanitized = sanitizeName(groups).filter(f => f);
  return sanitized.length ? `GROUP BY ${sanitized.join(', ')}` : '';
}

function handleHaving(clauses) {
  const sanitized = sanitizeName(clauses).filter(f => f);
  return sanitized.length ? `HAVING ${sanitized.map(c => `(${c})`).join(' and ')}` : '';
}

function handleOrderBy(orders, dmsAttributes) {
  const sanitized = Object.keys(orders).filter(col => sanitizeName(col) && sanitizeName(orders[col]));
  const aliasedDmsCol = /^[a-zA-Z_]\w*\.data->>/;
  // DAMA-backed join column already carrying a table alias, e.g. "ds.year_record".
  // (Plain `word.word`; excludes `data->>` exprs, `… as …` renames, and function calls.)
  const aliasedDamaCol = /^[a-zA-Z_]\w*\.[a-zA-Z_]\w*$/;
  const orderMap = sanitized.map(col => {
    let dataType;
    if (dmsAttributes && Array.isArray(dmsAttributes)) {
      // Strip a leading "<alias>." (when present) before matching against the
      // dmsAttributes catalog — the catalog stores raw column names.
      const aliasStripped = col.replace(/^[a-zA-Z_]\w*\.data->>/, "data->>");
      const match = dmsAttributes.find(attr => `'${attr.name}'` === aliasStripped.replace('data->>', '')) || {};
      dataType = match?.dataType;
    }
    // Preserve the table alias for already-qualified columns — both DMS
    // ("ds.data->>'col'") and DAMA ("ds.year_record") — so ORDER BY is
    // unambiguous when a join puts the same column name in two tables. Without
    // an alias, fall back to getResponseColumnName (extracts the AS alias or
    // splits on `.`).
    // A bare SQL expression (function call / cast / window function — contains
    // parens, carries no `as <alias>`, and isn't a simple `table.column`) must be
    // ordered by verbatim. The client strips the `as <alias>` off calc-column
    // orderBy keys (splitColNameOnAS), so getResponseColumnName's
    // `.split(".").pop()` fallback would mangle any expression containing a
    // decimal — e.g. `… / 1000000.0)::numeric, 1)` → `0)::numeric, 1)` →
    // "syntax error at or near )". Window-over-aggregate seasonality cards hit this.
    const isBareExpression = col.includes("(") && !/\s+as\s+/i.test(col);
    const expr = aliasedDmsCol.test(col) || aliasedDamaCol.test(col) || isBareExpression
      ? col
      : getResponseColumnName(col);
    const sortBy = dataType ? `(${expr})::${dataType}` : expr;
    checkText('Order by', sortBy, 'pg');   // the text above was cut out of the key, so it is checked as it is used
    return `${sortBy} ${orders[col]}`;
  });
  return sanitized.length ? `ORDER BY ${orderMap.join(', ')}` : '';
}

// ============================================= Combined WHERE Builder =============================================

/**
 * Build a combined WHERE clause from both old-style simple filters and new-style filterGroups.
 */
function buildCombinedWhere({ filter, exclude, gt, gte, lt, lte, like, filterGroups, isDms, app, type, oldValues, dbType, joinPresent = false }) {
  const oldWhere = handleFilters({ filter, exclude, gt, gte, lt, lte, like, isDms, app, type, joinPresent });
  const { sql: newWhere } = handleFilterGroups({ filterGroups, isDms, startIndex: oldValues.length, dbType });

  if (oldWhere && newWhere) {
    return `WHERE (${oldWhere.replace(/^WHERE\s*/, '')}) and ${newWhere}`;
  }
  return oldWhere || (newWhere ? `WHERE ${newWhere}` : '');
}

/**
 * JOIN / UNION / EXCEPT clauses for a request's `join`.
 *
 * A join entry may carry `filterGroups`: the join's own conditions (the client's
 * resolveJoinFilterGroups), ANDed into its ON clause. Their values are BOUND, never
 * spliced: placeholders are numbered from `startIndex + 1`, and the values come
 * back in `values` for the caller to place at that position in its own list. A
 * query set without bind parameters (ClickHouse) passes `compileFilterGroups`,
 * which returns the condition with its values escaped inline.
 * `reader`: who is asking (`{ user, subdomain, app }`): a joined dataset is read under the same rule as the one it
 * is joined to (routes/auth canRead).
 */
async function assertJoinRead(reader, env, viewId) {
  if (viewId == null) return;
  const { canRead } = require('../auth');
  const { user = null, subdomain = '', app = null, mode } = reader || {};
  if (!await canRead({ env, viewId, user, subdomain, app, kind: 'data', mode })) {
    throw Object.assign(new Error(`Query refused: no access to the joined dataset ${viewId}`), { code: 'DMS_QUERY_TEXT' });
  }
}

// A join straight to a Postgres table (`pgFederated`) may name only a dataset's table: one a view of that DAMA
// config records, or one named after a view (`s<source>_v<view>_…`). Its view then decides who may read it.
async function assertFederatedTable({ pgEnv, schema, table }, reader) {
  const name = `${pgEnv}/${schema}.${table}`;
  if (![schema, table].every((n) => /^\w+$/.test(String(n)))) refuseText('A join', 'that table', name);
  if (![].concat(loadConfig(pgEnv).role).includes('dama')) refuseText('A join', 'a table outside the datasets', name);
  const named = Number(/^s\d+_v(\d+)(?:_|$)/.exec(table)?.[1]) || null;
  const { rows } = await getDb(pgEnv).query(
    `SELECT view_id FROM data_manager.views
     WHERE (table_schema = $1 AND table_name = $2) OR view_id = $3
     ORDER BY (table_name = $2) DESC NULLS LAST LIMIT 1`,
    [schema, table, named]
  );
  if (!rows.length) return refuseText('A join', 'a table no dataset records', name);
  await assertJoinRead(reader, pgEnv, rows[0].view_id);
}

const buildJoin = async ({ join, startIndex = 0, dbType, compileFilterGroups, reader = null, checkFederated = assertFederatedTable }) => {
  const isJoinPresent =
    !!join &&
    (Object.keys(join.sources || {}).length > 1 ||
      (Object.keys(join.sources || {}).length === 1 && Object.keys(join.sources || {})[0] !== "ds"));

  if(!isJoinPresent) return { joins: '', merges: '', values: [] };

  const joins = [];
  const merges = [];
  const values = [];
  
  for(let i=0; i< join.on.length; i++) {
    const singleJoinOnConfig = join.on[i];
    const joinSource = join.sources[singleJoinOnConfig.table];

    let fromExpr;
    if (joinSource.pgFederated) {
      // ClickHouse-only: reads a live Postgres table via the `postgresql()`
      // table function instead of a registered DAMA view, so a join can reach
      // data that hasn't been (and may never be) mirrored into ClickHouse.
      // Credentials are resolved server-side from the same pgEnv config every
      // DAMA join already uses (loadConfig) — never sent by/to the client.
      const { pgEnv, table: pgTable, schema: pgSchema } = joinSource.pgFederated;
      const { host, port, user, password, database } = loadConfig(pgEnv);
      const sanitizedTable = sanitizeName(pgTable);
      const sanitizedSchema = sanitizeName(pgSchema);
      if (!sanitizedTable || !sanitizedSchema) {
        throw new Error(`pgFederated join source has an invalid table/schema name: ${pgTable}/${pgSchema}`);
      }
      await checkFederated({ pgEnv, schema: sanitizedSchema, table: sanitizedTable }, reader);
      fromExpr = `(SELECT * FROM postgresql('${host}:${port}', '${database}', '${sanitizedTable}', '${user}', '${password}', '${sanitizedSchema}'))`;
    } else {
      const { view_id, env: sourceEnv } = joinSource;
      await assertJoinRead(reader, sourceEnv, view_id);
      const joined = await scopeRows(await getEssentials({ view_id, env: sourceEnv }), reader);
      fromExpr = joined.rowsSql || `${joined.table_schema}.${joined.table_name}`;
    }

    if (singleJoinOnConfig.mergeStrategy === 'union') {
      const all = singleJoinOnConfig.type === 'all' ? ' ALL' : '';
      merges.push(`UNION${all} SELECT * FROM ${fromExpr} as ${singleJoinOnConfig.table}`);
    } else if (singleJoinOnConfig.mergeStrategy === 'except') {
      merges.push(`EXCEPT SELECT * FROM ${fromExpr} as ${singleJoinOnConfig.table}`);
    } else {
      let on = singleJoinOnConfig.on;
      const conditions = singleJoinOnConfig.filterGroups;
      if (conditions?.groups?.length) {
        let sql;
        if (compileFilterGroups) {
          sql = compileFilterGroups(conditions);
        } else {
          ({ sql } = handleFilterGroups({ filterGroups: conditions, isDms: !!singleJoinOnConfig.isDms, startIndex: startIndex + values.length, dbType }));
          if (sql) values.push(...getValuesFromGroup(conditions));
        }
        if (sql) on = on ? `${on} AND ${sql}` : sql;
      }
      joins.push(`${ singleJoinOnConfig.type } JOIN ${fromExpr} as ${singleJoinOnConfig.table} ON ${on}`);
    }
  }

  return { joins: joins.join('\n'), merges: merges.join('\n'), values }
}

/**
 * Shift every `$N` placeholder in a SQL fragment up by `offset`.
 *
 * Used by the comparison-series fan-out: each arm's WHERE is built independently
 * starting at $1, then the arms are concatenated into one UNION ALL with a single
 * shared `values` array. Renumbering each arm's placeholders by the running param
 * count keeps the invariant `$K → values[K-1]` across the whole query (both the
 * pg driver and the SQLite adapter look params up by index, so this is safe).
 *
 * The single regex pass substitutes all matches against their original numbers, so
 * there is no double-substitution (e.g. $1→$11 won't then re-match as $11).
 */
function offsetPlaceholders(sql, offset) {
  return offset ? sql.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + offset}`) : sql;
}

/**
 * Substitute `__ANCHOR__(<expr>)` markers in a comparison-series arm's SQL with a
 * scalar subquery scoped to the FIRST series variant's own filter (the "anchor"/
 * "main" row — mirrors the old NPMRDS reports tool's own convention: its Route
 * Compare Component always treats whichever route is first in the list as the one
 * everything else compares against).
 *
 * Why this exists: each comparison-series arm (see the seriesVariants branch in
 * query_sets/clickhouse.js) runs as its own fully independent query — arms are
 * UNION ALL'd together only after each has already executed. A calculated column
 * can't compare its own aggregate against "the anchor row's" value via a window
 * function or a second GROUP BY, because no arm's query ever sees another arm's
 * rows. `__ANCHOR__(<expr>)` lets a column's own SQL ask for `<expr>` evaluated
 * against the anchor's filter specifically, regardless of which arm it's embedded
 * in — e.g. `(avg(speed) - __ANCHOR__(avg(speed))) / __ANCHOR__(avg(speed)) * 100`
 * computes "how far this arm's speed is from the anchor's speed" correctly in
 * every arm, including the anchor's own arm (where it trivially evaluates to 0).
 *
 * A plain regex can't extract `<expr>` because it may itself contain parens (e.g.
 * `avg(((table1.miles...)))`) — this scans for the balanced closing paren instead.
 * Multiple `__ANCHOR__(...)` occurrences in one SQL string are all substituted.
 */
function substituteAnchorMarkers(sql, anchorFromWhere) {
  const marker = '__ANCHOR__(';
  let result = '';
  let i = 0;
  while (i < sql.length) {
    const idx = sql.indexOf(marker, i);
    if (idx === -1) {
      result += sql.slice(i);
      break;
    }
    result += sql.slice(i, idx);
    let depth = 1;
    let j = idx + marker.length;
    while (j < sql.length && depth > 0) {
      if (sql[j] === '(') depth++;
      else if (sql[j] === ')') depth--;
      j++;
    }
    if (depth !== 0) {
      throw new Error(`Unbalanced parens in __ANCHOR__(...) marker: ${sql.slice(idx)}`);
    }
    const inner = sql.slice(idx + marker.length, j - 1);
    result += `(SELECT ${inner} FROM ${anchorFromWhere})`;
    i = j;
  }
  return result;
}

/**
 * Restore long column names that were aliased to short `col_N` placeholders for the
 * query (see columnNameMap in simpleFilter — long response names are swapped for
 * `col_N` so they fit identifier limits). No-op when the map is empty. Shared by the
 * Postgres and ClickHouse query sets, single-arm and comparison-series fan-out paths.
 */
function restoreLongColumnNames(rows, columnNameMap) {
  if (!Object.keys(columnNameMap).length) return rows;
  return rows.map(row => {
    const restored = Object.keys(columnNameMap).reduce((acc, originalName) => {
      return { ...acc, [getResponseColumnName(originalName)]: row[getResponseColumnName(columnNameMap[originalName])] };
    }, {});
    return { ...row, ...restored };
  });
}

module.exports = {
  sanitizeName,
  getResponseColumnName,
  quoteAlias,
  selectColumn,
  assertJoinRead,
  dmsMainTable,
  getEssentials,
  scopeRows,
  readableRowIds,
  fromTable,
  getDataTableFromViewId,
  getSitePatterns,
  getSiteSources,
  getValuesExceptNulls,
  getValuesFromGroup,
  getColumnsFromGroup,
  handleFilters,
  handleFilterGroups,
  handleHaving,
  handleGroupBy,
  handleOrderBy,
  buildCombinedWhere,
  buildJoin,
  offsetPlaceholders,
  restoreLongColumnNames,
  substituteAnchorMarkers
  };

