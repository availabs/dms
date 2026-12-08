/**
 * Table Resolver — routes app+type pairs to the correct database table.
 *
 * Split modes:
 *   'legacy'  — single data_items table; only dataset row types get split tables
 *   'per-app' — each app gets its own isolated storage:
 *               PostgreSQL: per-app schema (dms_{app}.data_items, dms_{app}.data_items__split, dms_{app}.formats)
 *               SQLite:     per-app table prefix (data_items__{app}, data_items__{app}__split, formats__{app})
 *
 * Split type detection:
 *   Dataset row data has type ending in ':data' (e.g., 'adamtest1|v1:data').
 *   The source instance and view instance are extracted from the type string.
 */

const { typeCast, currentTimestamp } = require('./query-utils.js');
const { isSplitType: _isSplitType, parseSplitDataType } = require('./type-utils.js');

// The two layouts, and the one a config gets when it says nothing. Per-app is the default: every
// database made since the layout exists is per-app (every example and test config, mercury's, the
// hub's). A database still keeping every app in the shared data_items table has to say
// "splitMode": "legacy" in its config (or DMS_SPLIT_MODE=legacy when the config is silent); the
// wrong guess here reads an empty table and shows every site as brand new, with no error.
// db/config.js loadConfig stamps the resolved mode on every config it returns, so callers read
// config.splitMode and never re-derive it.
const SPLIT_MODES = ['legacy', 'per-app'];
const DEFAULT_SPLIT_MODE = 'per-app';

/**
 * Resolve a config's split mode: config.splitMode > DMS_SPLIT_MODE > per-app. Throws on any other value.
 * @param {{ splitMode?: string }} [config]
 * @param {string} [name] - config name, for the error
 */
function resolveSplitMode(config = {}, name = 'config') {
  const mode = config.splitMode || process.env.DMS_SPLIT_MODE || DEFAULT_SPLIT_MODE;
  if (!SPLIT_MODES.includes(mode)) {
    throw new Error(
      `Config "${name}": "splitMode" must be "legacy" or "per-app" (got ${JSON.stringify(mode)}; ` +
      `config.splitMode=${JSON.stringify(config.splitMode)}, DMS_SPLIT_MODE=${JSON.stringify(process.env.DMS_SPLIT_MODE)})`
    );
  }
  return mode;
}

// Legacy regex patterns — kept for backward compatibility during migration.
// New code should use isSplitType() which checks for ':data' suffix.
const UUID_SPLIT_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-\d+(-invalid-entry)?$/;
const NAME_SPLIT_REGEX = /^[a-z][a-z0-9_]*-\d+(-invalid-entry)?$/i;

// In-memory cache of tables known to exist (set of "schema.table" strings)
const _tableCache = new Set();

// In-memory cache of sequences known to exist (set of sequence key strings)
const _seqCache = new Set();

/**
 * Detect whether a type string represents dataset row data eligible for splitting.
 * New format: type ends with ':data' (e.g., 'adamtest1|v1:data').
 * Also supports legacy format: name-viewId pattern (e.g., 'traffic_counts-1').
 */
function isSplitType(type) {
  if (_isSplitType(type)) return true;
  // Legacy fallback — detect old-format types during migration
  return typeof type === 'string' && NAME_SPLIT_REGEX.test(type);
}

/**
 * The `data` snapshot to store in change_log for a mutation, or null for none.
 *
 * Deletes never carried one. Split-row types no longer do either: nothing
 * reads it — /sync/delta excludes those types before serializing, and the
 * WebSocket broadcast uses the in-memory row rather than this copy — while
 * storing it cost 24 GB of TOAST on one production app, 65% of the entire
 * change_log, from a single dataset row rewritten 3,306 times at ~7.7 MB a
 * write (measured 2026-09-10, see sync-delta-change-log-bloat.md item 4). The
 * revision row itself is still written, so revision ordering, MAX(revision)
 * and compaction are all unchanged.
 *
 * Uses the broad isSplitType above, so legacy NAME_SPLIT_REGEX types stop
 * snapshotting too, not just the current `{source}|{view}:data` form.
 */
function changeLogData(type, action, data) {
  if (action === 'D') return null;
  if (isSplitType(type)) return null;
  return data;
}

/**
 * Parse a split type string into its components.
 *
 * New format: 'source|view:data' → { source, view }
 * Legacy format: 'docType-viewId' → { docType, viewId, isInvalid }
 *
 * @param {string} type
 * @returns {{ source: string, view: string } | { docType: string, viewId: string, isInvalid: boolean } | null}
 */
function parseType(type) {
  // Try new format first
  const newParsed = parseSplitDataType(type);
  if (newParsed) return newParsed;

  // Legacy fallback
  if (!NAME_SPLIT_REGEX.test(type)) return null;
  const isInvalid = type.endsWith('-invalid-entry');
  const core = isInvalid ? type.slice(0, -'-invalid-entry'.length) : type;
  const lastDash = core.lastIndexOf('-');
  return {
    docType: core.slice(0, lastDash),
    viewId: core.slice(lastDash + 1),
    isInvalid
  };
}

/**
 * Sanitize a name for use in a SQL table/sequence identifier.
 * Replaces hyphens with underscores, lowercases, strips non-alphanumeric/underscore chars.
 */
function sanitize(name) {
  if (typeof name !== 'string' || !name) return '';
  return name
    .toLowerCase()
    .replace(/-/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

/**
 * Derive the split table suffix from a type string.
 * Handles both new format ({source}|{view}:data) and legacy ({docType}-{viewId}).
 *
 * @param {string} type
 * @param {number|string|null} sourceId - optional source record ID for preferred naming
 * @returns {string} table name like 'data_items__s42_v1_traffic_counts'
 */
function splitTableName(type, sourceId) {
  const parsed = parseType(type);
  if (!parsed) return `data_items__${sanitize(type)}`;

  // New format: { source, view }
  if ('source' in parsed) {
    if (sourceId != null) {
      return `data_items__s${sourceId}_v${sanitize(parsed.view)}_${sanitize(parsed.source)}`;
    }
    // Fallback without sourceId — should not happen in normal flow
    return `data_items__${sanitize(parsed.source)}_v${sanitize(parsed.view)}`;
  }

  // Legacy format: { docType, viewId, isInvalid }
  if (sourceId != null) {
    return `data_items__s${sourceId}_v${parsed.viewId}_${sanitize(parsed.docType)}`;
  }
  const core = type.endsWith('-invalid-entry') ? type.slice(0, -'-invalid-entry'.length) : type;
  return `data_items__${sanitize(core)}`;
}

// PostgreSQL max identifier length
const PG_MAX_IDENT = 63;

/**
 * Truncate a PostgreSQL identifier to fit within the 63-char limit.
 * Returns the name unchanged if it's short enough.
 */
function pgIdent(name) {
  return name.length <= PG_MAX_IDENT ? name : name.slice(0, PG_MAX_IDENT);
}

/**
 * Resolve the PostgreSQL schema for an app in per-app mode.
 * Returns 'dms' for legacy mode or SQLite, 'dms_{appKey}' for per-app PG.
 */
function resolveSchema(app, dbType, splitMode) {
  if (dbType !== 'postgres' || splitMode !== 'per-app') {
    return dbType === 'postgres' ? 'dms' : 'main';
  }
  return pgIdent(`dms_${sanitize(app)}`);
}

/**
 * Resolve which table an (app, type) pair should use.
 *
 * In legacy mode, app isolation is via the shared data_items table (no prefix).
 * In per-app mode:
 *   PostgreSQL: per-app schema (dms_{app}.data_items, dms_{app}.data_items__split)
 *   SQLite:     per-app table prefix (data_items__{app}, data_items__{app}__split)
 *
 * @param {string} app
 * @param {string} type
 * @param {string} dbType - 'postgres' or 'sqlite'
 * @param {string} splitMode - 'legacy' or 'per-app'
 * @param {number|string|null} sourceId - optional source record ID for new naming
 * @returns {{ schema: string, table: string, fullName: string }}
 */
function resolveTable(app, type, dbType, splitMode = DEFAULT_SPLIT_MODE, sourceId = null) {
  const isPg = dbType === 'postgres';

  if (splitMode === 'legacy') {
    const schema = isPg ? 'dms' : 'main';
    const result = (table) => {
      const t = isPg ? pgIdent(table) : table;
      return { schema, table: t, fullName: isPg ? `${schema}.${t}` : t };
    };

    if (isSplitType(type)) {
      return result(splitTableName(type, sourceId));
    }
    return result('data_items');
  }

  // per-app mode
  const appKey = sanitize(app);
  const schema = resolveSchema(app, dbType, splitMode);

  if (isPg) {
    // PostgreSQL: app isolation via schema, table names are clean
    const result = (table) => {
      const t = pgIdent(table);
      return { schema, table: t, fullName: `${schema}.${t}` };
    };

    if (isSplitType(type)) {
      return result(splitTableName(type, sourceId));
    }
    return result('data_items');
  }

  // SQLite: app isolation via table name prefix (no schema support)
  const result = (table) => ({ schema: 'main', table, fullName: table });

  if (isSplitType(type)) {
    return result(`data_items__${appKey}__${splitTableName(type, sourceId).slice('data_items__'.length)}`);
  }
  return result(`data_items__${appKey}`);
}

/**
 * THE SHAPE CHECKS — what the database itself refuses in an app's main `data_items` table, so a
 * write that bypasses the server (a script, psql, a future code path) cannot store a value the
 * auth layer would misread (planning/tasks/current/new-app-auth-setup-and-db-constraints.md, B7):
 *
 *   data_is_object    `data` is a JSON object
 *   grant_shape       `data.authPermissions` / `data.auth_permissions` are absent, null or a JSON
 *                     OBJECT — never a JSON string of one (routes/auth/grants.js storedGrants is
 *                     what every server write path stores)
 *   parent_id_shape   `data.parent_id` is absent, null or a number
 *
 * A new app's table is created with them (ensureTable `{ checks: true }`, passed by the server's
 * main-table paths). An existing Postgres table gets
 * them from `scripts/setup-app.js --add-shape-checks` once nothing violates them; SQLite cannot
 * add a constraint to an existing table. Dataset-row tables (`data_items__…`) carry none: their
 * columns are the dataset's own.
 *
 * @returns {{ name: string, expr: string }[]}
 */
function shapeChecks(dbType) {
  if (dbType === 'postgres') {
    const absentOr = (key, types) => `COALESCE(jsonb_typeof(data->'${key}'), 'null') IN (${types})`;
    return [
      { name: 'data_is_object', expr: `jsonb_typeof(data) = 'object'` },
      { name: 'grant_shape', expr: `${absentOr('authPermissions', `'object', 'null'`)} AND ${absentOr('auth_permissions', `'object', 'null'`)}` },
      { name: 'parent_id_shape', expr: absentOr('parent_id', `'number', 'null'`) },
    ];
  }
  const absentOr = (key, types) => `COALESCE(json_type(data, '$.${key}'), 'null') IN (${types})`;
  return [
    { name: 'data_is_object', expr: `json_valid(data) AND json_type(data) = 'object'` },
    { name: 'grant_shape', expr: `${absentOr('authPermissions', `'object', 'null'`)} AND ${absentOr('auth_permissions', `'object', 'null'`)}` },
    { name: 'parent_id_shape', expr: absentOr('parent_id', `'integer', 'real', 'null'`) },
  ];
}

/**
 * Build the CREATE TABLE DDL for a split/per-app table.
 * Mirrors the data_items schema exactly.
 *
 * @param {string} schema
 * @param {string} table
 * @param {string} dbType
 * @param {string} seqName - PostgreSQL sequence name to use for DEFAULT
 * @returns {string} SQL DDL
 */
function buildCreateTableSQL(schema, table, dbType, seqName, { checks: withChecks = false } = {}) {
  const fullName = dbType === 'postgres' ? `${schema}.${table}` : table;
  // `checks: true` is passed for an app's MAIN table when the SERVER creates it (ensureTable): it is
  // made with the shape checks. A dataset-row table has none, and neither has a table a script
  // makes to copy rows into (copy-db, migrate-site), whose rows may predate the stored shape;
  // `setup-app.js --add-shape-checks` adds them there once the rows are converted.
  const checks = withChecks
    ? shapeChecks(dbType).map(c => `,\n        CONSTRAINT ${c.name} CHECK (${c.expr})`).join('')
    : '';

  if (dbType === 'postgres') {
    // PostgreSQL identifiers are capped at 63 chars. Table names, constraint
    // names, and index names all share the pg_class namespace, so each must
    // be unique after truncation. We use different prefixes to avoid collisions.
    const tbl = pgIdent(table);
    const idxName = pgIdent(`ix_${table}`);
    const trgmIdxName = pgIdent(`ix_${table}_type_trgm`);
    const fqn = `${schema}.${tbl}`;
    // The trigram index serves the LEADING-wildcard `type` lookups
    // (`type LIKE '%|x:pattern'` in getSitePatterns and friends) that the plain
    // (app, type) btree cannot: without it those seq-scan the whole table —
    // 123 ms on a 377k-row data_items, vs 1.2 ms with it.
    // sql/dms/migrate_dms_core.sql adds it to existing tables; this is the path
    // a NEW app's table takes.
    //
    // CONTENT tables only. This same builder creates split dataset-row tables
    // (`data_items__{type}`), which hold millions of rows that all share ONE
    // `type` value — a trigram index there indexes nothing and just taxes every
    // bulk insert.
    //
    // pg_trgm needs elevated privileges to install, so the index is attempted
    // in its own exception-guarded block: a database whose operator cannot
    // install the extension still gets its table (just with the slow scans),
    // instead of table creation failing outright.
    const trgmIndexSQL = table === 'data_items' ? `
      DO $$
      BEGIN
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
        CREATE INDEX IF NOT EXISTS ${trgmIdxName}
          ON ${fqn} USING gin (type gin_trgm_ops);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Could not create the trigram index on ${fqn} (%). Pattern/type lookups will seq-scan until pg_trgm is installed.', SQLERRM;
      END $$;` : '';
    return `
      CREATE TABLE IF NOT EXISTS ${fqn} (
        id bigint NOT NULL DEFAULT nextval('${seqName}'::regclass) PRIMARY KEY,
        app text NOT NULL,
        type text NOT NULL,
        data jsonb NOT NULL,
        created_at timestamp with time zone DEFAULT now(),
        created_by integer,
        updated_at timestamp with time zone DEFAULT now(),
        updated_by integer${checks}
      );
      CREATE INDEX IF NOT EXISTS ${idxName}
        ON ${fqn} (app, type);${trgmIndexSQL}
    `;
  }

  // SQLite: no AUTOINCREMENT — IDs are allocated from a shared sequence table
  return `
    CREATE TABLE IF NOT EXISTS ${table} (
      id INTEGER PRIMARY KEY,
      app TEXT NOT NULL,
      type TEXT NOT NULL,
      data TEXT NOT NULL DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now')),
      created_by INTEGER,
      updated_at TEXT DEFAULT (datetime('now')),
      updated_by INTEGER${checks}
    );
    CREATE INDEX IF NOT EXISTS idx_${table}_app_type
      ON ${table} (app, type);
  `;
}

/**
 * Where a site's `formats` rows live (routes/auth/formats.js). Per site is per schema under per-app
 * mode, like data_items: PostgreSQL `dms_{app}.formats`, SQLite `formats__{app}`; legacy mode keeps
 * the shared `dms.formats` / `formats` the create scripts make. No fallback between the two: a site's
 * declarations are in its own table or nowhere (format-declarations-server-side.md, Phase 5).
 *
 * @returns {{ schema: string, table: string, fullName: string }}
 */
function resolveFormatsTable(app, dbType, splitMode = DEFAULT_SPLIT_MODE) {
  const isPg = dbType === 'postgres';
  if (splitMode === 'legacy') {
    return isPg ? { schema: 'dms', table: 'formats', fullName: 'dms.formats' } : { schema: 'main', table: 'formats', fullName: 'formats' };
  }
  if (isPg) {
    const schema = resolveSchema(app, dbType, splitMode);
    return { schema, table: 'formats', fullName: `${schema}.formats` };
  }
  const table = `formats__${sanitize(app)}`;
  return { schema: 'main', table, fullName: table };
}

/**
 * The per-app formats table: the shared table's DDL (sql/dms/dms.sql, dms.sqlite.sql), `app`
 * column and all, as data_items keeps its `app` column per schema. Its id is its own (identity /
 * AUTOINCREMENT): formats never draw on the app's data_items sequence, and nothing joins on one.
 */
function buildFormatsTableSQL(schema, table, dbType) {
  if (dbType === 'postgres') {
    const tbl = pgIdent(table);
    const fqn = `${schema}.${tbl}`;
    return `
      CREATE TABLE IF NOT EXISTS ${fqn} (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        app text NOT NULL,
        type text NOT NULL,
        attributes jsonb,
        auth_vocabulary jsonb,
        auth_rules jsonb,
        child_refs jsonb,
        created_at timestamp with time zone DEFAULT now(),
        updated_at timestamp with time zone DEFAULT now(),
        UNIQUE(app, type)
      );
      CREATE INDEX IF NOT EXISTS ${pgIdent(`ix_${table}_app_type`)}
        ON ${fqn} (app, type);
    `;
  }
  return `
    CREATE TABLE IF NOT EXISTS ${table} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app TEXT NOT NULL,
      type TEXT NOT NULL,
      attributes TEXT,
      auth_vocabulary TEXT,
      auth_rules TEXT,
      child_refs TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(app, type)
    );
    CREATE INDEX IF NOT EXISTS idx_${table}_app_type
      ON ${table} (app, type);
  `;
}

/**
 * Ensure the site's formats table exists and return its resolved name. The shared legacy table is
 * init's job (the create scripts); the per-app one is created on first use, cached like the
 * data_items tables.
 */
async function ensureFormatsTable(db, app, dbType, splitMode = DEFAULT_SPLIT_MODE) {
  const resolved = resolveFormatsTable(app, dbType, splitMode);
  if (splitMode === 'legacy') return resolved;
  const cacheKey = `${resolved.schema}.${resolved.table}`;
  if (_tableCache.has(cacheKey)) return resolved;
  await ensureSchema(db, app, dbType, splitMode);
  const ddl = buildFormatsTableSQL(resolved.schema, resolved.table, dbType);
  if (dbType === 'sqlite') {
    for (const stmt of ddl.split(';').filter(s => s.trim())) await db.query(stmt + ';');
  } else {
    await db.query(ddl);
  }
  _tableCache.add(cacheKey);
  return resolved;
}

/**
 * The app's web analytics table (src/dms/planning/tasks/current/platform-web-analytics.md): one per app,
 * beside its data_items and formats. Per-app: `dms_<app>.analytics` / `analytics__<app>`. Legacy: one
 * shared `dms.analytics` / `analytics`, told apart by the `app` column, which every variant carries.
 *
 * @returns {{ schema: string, table: string, fullName: string }}
 */
function resolveAnalyticsTable(app, dbType, splitMode = DEFAULT_SPLIT_MODE) {
  const isPg = dbType === 'postgres';
  if (splitMode === 'legacy') {
    return isPg ? { schema: 'dms', table: 'analytics', fullName: 'dms.analytics' } : { schema: 'main', table: 'analytics', fullName: 'analytics' };
  }
  if (isPg) {
    const schema = resolveSchema(app, dbType, splitMode);
    return { schema, table: 'analytics', fullName: `${schema}.analytics` };
  }
  const table = `analytics__${sanitize(app)}`;
  return { schema: 'main', table, fullName: table };
}

/**
 * One row per tracked event (pageview or named event). `type` is the site instance it came from
 * (`prod` for `prod:site`); `flags` is '' for a clean row or a comma list (`bot_viewport,bot_ua`), so
 * reports filter `flags = ''` the same way on both databases; `import_key` is set only on rows copied
 * from an older analytics table, so an import can be re-run.
 */
function buildAnalyticsTableSQL(schema, table, dbType) {
  if (dbType === 'postgres') {
    const fqn = `${schema}.${pgIdent(table)}`;
    return `
      CREATE TABLE IF NOT EXISTS ${fqn} (
        id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        app text NOT NULL,
        type text NOT NULL,
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        session_id text,
        event_name text NOT NULL DEFAULT 'pageview',
        url_path text,
        url_query text,
        page_title text,
        host text,
        referrer_domain text,
        referrer_path text,
        referrer_query text,
        screen text,
        language text,
        browser text,
        os text,
        device text,
        ip inet,
        user_agent text,
        utm_source text,
        utm_medium text,
        utm_campaign text,
        utm_term text,
        utm_content text,
        flags text NOT NULL DEFAULT '',
        bot boolean NOT NULL DEFAULT false,
        data jsonb,
        import_key text
      );
      CREATE INDEX IF NOT EXISTS ${pgIdent(`ix_${table}_created_at`)} ON ${fqn} (created_at);
      CREATE INDEX IF NOT EXISTS ${pgIdent(`ix_${table}_app_type_created_at`)} ON ${fqn} (app, type, created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS ${pgIdent(`ux_${table}_import_key`)} ON ${fqn} (import_key) WHERE import_key IS NOT NULL;
    `;
  }
  return `
    CREATE TABLE IF NOT EXISTS ${table} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app TEXT NOT NULL,
      type TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      session_id TEXT,
      event_name TEXT NOT NULL DEFAULT 'pageview',
      url_path TEXT,
      url_query TEXT,
      page_title TEXT,
      host TEXT,
      referrer_domain TEXT,
      referrer_path TEXT,
      referrer_query TEXT,
      screen TEXT,
      language TEXT,
      browser TEXT,
      os TEXT,
      device TEXT,
      ip TEXT,
      user_agent TEXT,
      utm_source TEXT,
      utm_medium TEXT,
      utm_campaign TEXT,
      utm_term TEXT,
      utm_content TEXT,
      flags TEXT NOT NULL DEFAULT '',
      bot INTEGER NOT NULL DEFAULT 0,
      data TEXT,
      import_key TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_${table}_created_at ON ${table} (created_at);
    CREATE INDEX IF NOT EXISTS idx_${table}_app_type_created_at ON ${table} (app, type, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_${table}_import_key ON ${table} (import_key) WHERE import_key IS NOT NULL;
  `;
}

/**
 * Ensure the app's analytics table exists and return its resolved name. Created on first use in both
 * split modes (the legacy shared table too: nothing else reads it, so it needs no create script),
 * cached like the data_items tables.
 */
async function ensureAnalyticsTable(db, app, dbType, splitMode = DEFAULT_SPLIT_MODE) {
  const resolved = resolveAnalyticsTable(app, dbType, splitMode);
  const cacheKey = `${resolved.schema}.${resolved.table}`;
  if (_tableCache.has(cacheKey)) return resolved;
  if (splitMode === 'legacy') {
    if (dbType === 'postgres') await db.query('CREATE SCHEMA IF NOT EXISTS dms');
  } else {
    await ensureSchema(db, app, dbType, splitMode);
  }
  const ddl = buildAnalyticsTableSQL(resolved.schema, resolved.table, dbType);
  if (dbType === 'sqlite') {
    for (const stmt of ddl.split(';').filter(s => s.trim())) await db.query(stmt + ';');
  } else {
    await db.query(ddl);
  }
  await addAnalyticsBotColumn(db, resolved, dbType);
  _tableCache.add(cacheKey);
  return resolved;
}

/**
 * Tables made before 2026-12-08 have no `bot` column (platform-web-analytics.md, Phase 6). Adds it and
 * sets it from the bot flags already stored (bot_ua, bot_viewport, bot_hint, …: any `bot_` reason), once:
 * only when the column was missing. Rows the stale-browser rule would catch are marked by
 * scripts/reclassify-analytics-bots.js.
 */
async function addAnalyticsBotColumn(db, resolved, dbType) {
  const name = resolved.fullName;
  let missing;
  if (dbType === 'postgres') {
    const { rows } = await db.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = 'bot'`,
      [resolved.schema, pgIdent(resolved.table)]);
    missing = rows.length === 0;
    if (missing) await db.query(`ALTER TABLE ${name} ADD COLUMN IF NOT EXISTS bot boolean NOT NULL DEFAULT false`);
  } else {
    const { rows } = await db.query(`SELECT name FROM pragma_table_info('${resolved.table}')`);
    missing = !rows.some(r => r.name === 'bot');
    if (missing) await db.query(`ALTER TABLE ${name} ADD COLUMN bot INTEGER NOT NULL DEFAULT 0`);
  }
  if (missing) {
    await db.query(`UPDATE ${name} SET bot = ${dbType === 'postgres' ? 'true' : '1'} WHERE (',' || flags) LIKE '%,bot\\_%' ESCAPE '\\'`);
  }
}

/**
 * Get the sequence name for an app (or the global sequence for legacy mode).
 *
 * @param {string} app
 * @param {string} dbType
 * @param {string} splitMode
 * @returns {string} sequence name/table identifier
 */
function getSequenceName(app, dbType, splitMode) {
  if (splitMode === 'legacy') {
    if (dbType === 'postgres') return 'dms.data_items_id_seq';
    return 'dms_id_seq';
  }
  // per-app mode
  const appKey = sanitize(app);
  if (dbType === 'postgres') {
    const schema = resolveSchema(app, dbType, splitMode);
    return `${schema}.data_items_id_seq`;
  }
  return `seq__${appKey}`;
}

/**
 * Ensure the per-app PostgreSQL schema exists. No-op for SQLite or legacy mode.
 */
async function ensureSchema(db, app, dbType, splitMode) {
  if (dbType !== 'postgres' || splitMode !== 'per-app') return;
  const schema = resolveSchema(app, dbType, splitMode);
  const cacheKey = `schema:${schema}`;
  if (_seqCache.has(cacheKey)) return;
  await db.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  _seqCache.add(cacheKey);
}

/**
 * Ensure a per-app (or global legacy) sequence exists.
 * PostgreSQL: CREATE SEQUENCE IF NOT EXISTS (in the app's schema for per-app mode)
 * SQLite: CREATE TABLE IF NOT EXISTS (simulated sequence)
 *
 * @param {Object} db - Database adapter
 * @param {string} app
 * @param {string} dbType
 * @param {string} splitMode
 */
async function ensureSequence(db, app, dbType, splitMode) {
  await ensureSchema(db, app, dbType, splitMode);

  const seqName = getSequenceName(app, dbType, splitMode);
  const cacheKey = `seq:${seqName}`;
  if (_seqCache.has(cacheKey)) return seqName;

  if (dbType === 'postgres') {
    await db.query(`CREATE SEQUENCE IF NOT EXISTS ${seqName} INCREMENT 1 START 1 MINVALUE 1 CACHE 1;`);
  } else {
    // SQLite: create a table with AUTOINCREMENT to simulate a sequence
    await db.query(`CREATE TABLE IF NOT EXISTS ${seqName} (id INTEGER PRIMARY KEY AUTOINCREMENT);`);
  }

  _seqCache.add(cacheKey);
  return seqName;
}

/**
 * Ensure a split/per-app table exists, creating it if needed.
 * No-ops for the default data_items table.
 *
 * @param {Object} db - Database adapter
 * @param {string} schema
 * @param {string} table
 * @param {string} dbType
 * @param {string} seqName - Sequence name for PostgreSQL DEFAULT
 */
async function ensureTable(db, schema, table, dbType, seqName, { checks = false } = {}) {
  // Don't auto-create the base data_items in the shared 'dms' schema —
  // that's handled by schema init. Per-app schemas need their own data_items.
  if (table === 'data_items' && schema === 'dms') return;

  const cacheKey = `${schema}.${table}`;
  if (_tableCache.has(cacheKey)) return;

  const ddl = buildCreateTableSQL(schema, table, dbType, seqName, { checks });

  if (dbType === 'sqlite') {
    // SQLite can't run multiple statements in one query; split on semicolons
    const stmts = ddl.split(';').filter(s => s.trim());
    for (const stmt of stmts) {
      await db.query(stmt + ';');
    }
  } else {
    await db.query(ddl);
  }

  _tableCache.add(cacheKey);
}

/**
 * Allocate a globally-unique ID from the appropriate sequence.
 *
 * @param {Object} db - Database adapter
 * @param {string} app
 * @param {string} dbType
 * @param {string} splitMode
 * @returns {Promise<number>} The allocated ID
 */
async function allocateId(db, app, dbType, splitMode) {
  const seqName = await ensureSequence(db, app, dbType, splitMode);

  if (dbType === 'postgres') {
    const { rows } = await db.query(`SELECT nextval('${seqName}') AS id`);
    return Number(rows[0].id);
  }

  // SQLite: insert into sequence table, get last_insert_rowid via RETURNING
  const { rows } = await db.query(`INSERT INTO ${seqName} DEFAULT VALUES RETURNING id;`);
  return rows[0].id;
}

/**
 * Clear the internal caches. Useful for testing.
 */
function clearCaches() {
  _tableCache.clear();
  _seqCache.clear();
}

/**
 * Forget a single table's existence-cache entry. Must be called after a
 * DROP TABLE so a later write to the same name re-runs ensureTable instead
 * of hitting the stale cache and failing on the missing table.
 */
function forgetTable(schema, table) {
  _tableCache.delete(`${schema}.${table}`);
}

module.exports = {
  SPLIT_MODES,
  DEFAULT_SPLIT_MODE,
  resolveSplitMode,
  isSplitType,
  changeLogData,
  parseType,
  sanitize,
  resolveSchema,
  resolveTable,
  resolveFormatsTable,
  buildFormatsTableSQL,
  ensureFormatsTable,
  resolveAnalyticsTable,
  buildAnalyticsTableSQL,
  ensureAnalyticsTable,
  getSequenceName,
  ensureSchema,
  ensureSequence,
  ensureTable,
  allocateId,
  buildCreateTableSQL,
  shapeChecks,
  clearCaches,
  forgetTable,
  // Expose for testing
  UUID_SPLIT_REGEX,
  NAME_SPLIT_REGEX,
  // Backward compat alias
  SPLIT_TYPE_REGEX: UUID_SPLIT_REGEX
};
