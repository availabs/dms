/**
 * Postgres for isolated (T2) plugins: one login per plugin, tables the server owns, grants from the catalog.
 *
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design E, phases P0 and P4).
 * Why each rule exists: src/dms/research/plugin-isolation-prior-art.md, section 6 and the checks in section 12.
 *
 *   dms_plugin_<name>          LOGIN, plain (no CREATEROLE/CREATEDB/superuser), NOINHERIT, a connection limit.
 *                              Owns nothing outside its scratch schema. Password reset at every process start, so
 *                              no password is stored anywhere.
 *   dms_plugin_owner           NOLOGIN. Owns every table an isolated plugin's sources point at.
 *   plugin_<name>              the plugin's data schema, owned by dms_plugin_owner; the plugin gets USAGE and DML on
 *                              the tables of its own views, never CREATE, TRIGGER or REFERENCES.
 *   plugin_<name>_scratch      owned by the plugin's role: its working tables. On no other role's search_path.
 *
 * A table the plugin built in scratch (an ogr2ogr load, a CREATE TABLE AS) becomes a source's table only through
 * `adoptTable`, which strips everything that would run code as a later reader or writer (triggers, rules, row
 * security policies, column defaults, generated columns, CHECK constraints, expression and partial indexes) and
 * hands the table to dms_plugin_owner, under a lock, in one transaction. Proven on Postgres 16: a trigger the
 * plugin adds to a table it owns runs as whoever writes that table, the server's superuser included.
 *
 * Every statement here runs on the server's own (admin) connection, never on a plugin's.
 */

const crypto = require('crypto');

const OWNER = 'dms_plugin_owner';
const NAME = /^[a-z][a-z0-9_]{0,40}$/;

const roleOf = (plugin) => `dms_plugin_${check(plugin)}`;
const dataSchemaOf = (plugin) => `plugin_${check(plugin)}`;
const scratchSchemaOf = (plugin) => `plugin_${check(plugin)}_scratch`;
const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;
const literal = (s) => `'${String(s).replace(/'/g, "''")}'`;

// `owner` would log in as the role that owns every plugin's tables; `x_scratch` would get plugin x's scratch schema
// as its data schema (security review finding 2)
const reservedName = (plugin) => plugin === 'owner' || /_scratch$/.test(plugin);
const LOGIN_MARK = 'dms isolated plugin login';

function check(plugin) {
  if (!NAME.test(String(plugin || '')) || reservedName(plugin)) throw new Error(`plugin name "${plugin}" is not a valid isolated plugin name`);
  return plugin;
}

const rowsOf = (r) => (Array.isArray(r) ? r : r?.rows || []);
const q = async (db, sql, params) => rowsOf(await db.query(sql, params));

/**
 * The cluster and database settings an isolated plugin's safety depends on. Each problem says what is wrong and
 * the statement that fixes it. Nothing is changed here; `harden` applies the fixes an operator accepts.
 * @returns {Promise<{ ok: boolean, problems: { key: string, message: string, fix?: string }[] }>}
 */
async function checklist(db) {
  const problems = [];
  const [me] = await q(db, `SELECT current_user AS who, rolsuper AS su FROM pg_roles WHERE rolname = current_user`);
  if (me?.su) {
    problems.push({ key: 'server_superuser', severity: 'warn',
      message: `the server logs in as ${me.who}, a superuser: a mistake elsewhere would reach COPY ... PROGRAM` });
  }
  const [pub] = await q(db, `SELECT has_schema_privilege('public', 'public', 'CREATE') AS can`);
  if (pub?.can) {
    problems.push({ key: 'public_schema_create', message: 'every role may create objects in schema public',
      fix: 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' });
  }
  for (const lang of ['plpgsql', 'sql']) {
    const [l] = await q(db, `SELECT has_language_privilege('public', $1, 'USAGE') AS can`, [lang]).catch(() => [{ can: false }]);
    if (l?.can) {
      problems.push({ key: `language_${lang}`, message: `every role may write ${lang} functions and DO blocks`,
        fix: `REVOKE USAGE ON LANGUAGE ${lang} FROM PUBLIC; GRANT USAGE ON LANGUAGE ${lang} TO ${ident(me?.who)}` });
    }
  }
  const [lo] = await q(db, `SELECT setting FROM pg_settings WHERE name = 'lo_compat_privileges'`);
  if (lo?.setting === 'on') problems.push({ key: 'lo_compat_privileges', message: 'large objects are not access-checked (lo_compat_privileges = on)' });
  // server-owned SECURITY DEFINER functions anyone can call without a pinned search_path
  const defs = await q(db, `
    SELECT p.oid::regprocedure::text AS fn
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')`);
  for (const d of defs) {
    problems.push({ key: `secdef:${d.fn}`, message: `SECURITY DEFINER function ${d.fn} is callable by everyone and has no pinned search_path`,
      fix: `REVOKE EXECUTE ON FUNCTION ${d.fn} FROM PUBLIC` });
  }
  const blocking = problems.filter(p => p.severity !== 'warn');
  return { ok: blocking.length === 0, problems };
}

/** Applies the fixes `checklist` lists (an operator's decision: `dms-server plugins harden`). */
async function harden(db) {
  const { problems } = await checklist(db);
  const applied = [];
  for (const p of problems) {
    if (!p.fix) continue;
    for (const stmt of p.fix.split(';').map(s => s.trim()).filter(Boolean)) {
      await db.query(stmt);
      applied.push(stmt);
    }
  }
  return applied;
}

/** Whether a role could write functions or create objects outside its own schemas: refused before a plugin starts. */
async function roleProblems(db, role) {
  const out = [];
  for (const lang of ['plpgsql', 'sql']) {
    const [l] = await q(db, `SELECT has_language_privilege($1, $2, 'USAGE') AS can`, [role, lang]).catch(() => [{ can: false }]);
    if (l?.can) out.push(`${role} may write ${lang} functions (run the plugin hardening: REVOKE USAGE ON LANGUAGE ${lang} FROM PUBLIC)`);
  }
  const [pub] = await q(db, `SELECT has_schema_privilege($1, 'public', 'CREATE') AS can`, [role]);
  if (pub?.can) out.push(`${role} may create objects in schema public (REVOKE CREATE ON SCHEMA public FROM PUBLIC)`);
  const [r] = await q(db, `SELECT rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolreplication FROM pg_roles WHERE rolname = $1`, [role]);
  if (r && (r.rolsuper || r.rolcreaterole || r.rolcreatedb || r.rolbypassrls || r.rolreplication)) out.push(`${role} has an attribute beyond LOGIN`);
  const members = await q(db, `SELECT b.rolname FROM pg_auth_members m JOIN pg_roles a ON a.oid = m.member JOIN pg_roles b ON b.oid = m.roleid WHERE a.rolname = $1`, [role]);
  if (members.length) out.push(`${role} is a member of ${members.map(m => m.rolname).join(', ')}`);
  return out;
}

/**
 * Creates (or repairs) a plugin's login, schemas and owner role, and sets a fresh password.
 * @returns {Promise<{ role: string, password: string, dataSchema: string, scratchSchema: string }>}
 */
async function ensurePluginRole(db, plugin, { connectionLimit = 5, statementTimeoutMs = 60000 } = {}) {
  const role = roleOf(plugin);
  const password = crypto.randomBytes(24).toString('base64url');
  const dataSchema = dataSchemaOf(plugin);
  const scratchSchema = scratchSchemaOf(plugin);
  const [owner] = await q(db, `SELECT 1 FROM pg_roles WHERE rolname = $1`, [OWNER]);
  if (!owner) await db.query(`CREATE ROLE ${ident(OWNER)} NOLOGIN`);
  const [exists] = await q(db, `SELECT shobj_description(oid, 'pg_authid') AS mark FROM pg_roles WHERE rolname = $1`, [role]);
  // never turn a role this code did not make into a plugin login
  if (exists && exists.mark !== LOGIN_MARK) throw new Error(`role ${role} exists and is not a plugin login made by the server`);
  const attrs = `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT ${+connectionLimit}`;
  // PASSWORD takes no bind parameter; the value is generated here, never supplied by a plugin
  await db.query(`${exists ? 'ALTER' : 'CREATE'} ROLE ${ident(role)} WITH ${attrs} PASSWORD ${literal(password)}`);
  // a default the session can override (checked); the watchdog is the enforced limit
  if (!exists) await db.query(`COMMENT ON ROLE ${ident(role)} IS ${literal(LOGIN_MARK)}`);
  await db.query(`ALTER ROLE ${ident(role)} SET statement_timeout = ${+statementTimeoutMs}`);
  await db.query(`ALTER ROLE ${ident(role)} SET search_path = ${ident(scratchSchema)}, ${ident(dataSchema)}`);
  // the server's own login must be able to hand tables to the owner role
  await db.query(`GRANT ${ident(OWNER)} TO current_user`).catch(() => {});
  await db.query(`CREATE SCHEMA IF NOT EXISTS ${ident(dataSchema)} AUTHORIZATION ${ident(OWNER)}`);
  await db.query(`CREATE SCHEMA IF NOT EXISTS ${ident(scratchSchema)} AUTHORIZATION ${ident(role)}`);
  await db.query(`REVOKE ALL ON SCHEMA ${ident(dataSchema)} FROM PUBLIC`);
  await db.query(`REVOKE ALL ON SCHEMA ${ident(scratchSchema)} FROM PUBLIC`);
  await db.query(`GRANT USAGE ON SCHEMA ${ident(dataSchema)} TO ${ident(role)}`);
  return { role, password, dataSchema, scratchSchema };
}

/** The owner role and the plugin's data schema, without touching its login (tables for a plugin without `sql`). */
async function ensureDataSchema(db, plugin) {
  const [owner] = await q(db, `SELECT 1 FROM pg_roles WHERE rolname = $1`, [OWNER]);
  if (!owner) await db.query(`CREATE ROLE ${ident(OWNER)} NOLOGIN`);
  await db.query(`GRANT ${ident(OWNER)} TO current_user`).catch(() => {});
  await db.query(`CREATE SCHEMA IF NOT EXISTS ${ident(dataSchemaOf(plugin))} AUTHORIZATION ${ident(OWNER)}`);
  await db.query(`REVOKE ALL ON SCHEMA ${ident(dataSchemaOf(plugin))} FROM PUBLIC`);
}

/** Removes the plugin's grants and login (its data schema and tables stay: they are sources). */
async function dropPluginRole(db, plugin) {
  const role = roleOf(plugin);
  const [exists] = await q(db, `SELECT 1 FROM pg_roles WHERE rolname = $1`, [role]);
  if (!exists) return false;
  await db.query(`DROP SCHEMA IF EXISTS ${ident(scratchSchemaOf(plugin))} CASCADE`);
  await db.query(`REASSIGN OWNED BY ${ident(role)} TO ${ident(OWNER)}`);
  await db.query(`DROP OWNED BY ${ident(role)}`);
  await db.query(`DROP ROLE ${ident(role)}`);
  return true;
}

/** Ends the plugin's sessions (process stop, crash, password reset). */
async function terminateSessions(db, plugin) {
  await db.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = $1 AND pid <> pg_backend_pid()`, [roleOf(plugin)]);
}

/** A table definition `{ name, columns: [{ name, type, primaryKey }] }` checked and turned into column DDL. */
function columnsDdl(name, columns) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(String(name || ''))) throw Object.assign(new Error(`table name "${name}": lowercase letters, digits, underscores`), { status: 400 });
  const TYPES = /^(text|integer|bigint|smallint|numeric|double precision|real|boolean|date|timestamp|timestamptz|jsonb|json|uuid|bytea|geometry(\([A-Za-z]+(,\s*\d+)?\))?)(\[\])?$/i;
  if (!Array.isArray(columns) || !columns.length) throw Object.assign(new Error('createTable: columns [{ name, type }]'), { status: 400 });
  return columns.map(c => {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(String(c?.name || ''))) throw Object.assign(new Error(`column "${c?.name}"`), { status: 400 });
    if (!TYPES.test(String(c.type || '').trim())) throw Object.assign(new Error(`column ${c.name}: type "${c.type}" is not allowed`), { status: 400 });
    return `${ident(c.name)} ${String(c.type).trim()}${c.primaryKey ? ' PRIMARY KEY' : ''}`;
  });
}

// SQLite has no schemas or roles, and an isolated plugin never has SQL on it, so a table the server makes for a
// plugin there is marked by its name: `plugin_<name>__<table>` in the pgEnv's database (stage4-app-platform-gaps.md).
const sqliteTableOf = (plugin, table) => `plugin_${check(plugin)}__${table}`;

/** SQLite: creates an empty table for the plugin (the same definitions as createTable). */
async function createSqliteTable(db, plugin, { name, columns }) {
  const cols = columnsDdl(name, columns);
  const table = sqliteTableOf(plugin, name);
  await db.query(`CREATE TABLE ${ident(table)} (${cols.join(', ')})`);
  return { table_schema: 'main', table_name: table };
}

/** SQLite: whether `table` is one the server made for this plugin with createSqliteTable. */
async function isOwnedSqliteTable(db, plugin, table) {
  if (!String(table || '').startsWith(sqliteTableOf(plugin, ''))) return false;
  const rows = await db.query(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = $1`, [table]);
  return !!(Array.isArray(rows) ? rows : rows?.rows || []).length;
}

/** Creates an empty table in the plugin's data schema, owned by the owner role, with DML for the plugin. */
async function createTable(db, plugin, { name, columns }) {
  const cols = columnsDdl(name, columns);
  const schema = dataSchemaOf(plugin);
  await db.withTransaction(async (tx) => {
    await tx.query(`CREATE TABLE ${ident(schema)}.${ident(name)} (${cols.join(', ')})`);
    await tx.query(`ALTER TABLE ${ident(schema)}.${ident(name)} OWNER TO ${ident(OWNER)}`);
    const [role] = rowsOf(await tx.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [roleOf(plugin)]));
    if (role) await tx.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${ident(schema)}.${ident(name)} TO ${ident(roleOf(plugin))}`);
  });
  return { table_schema: schema, table_name: name };
}

/**
 * Moves a table the plugin built in its scratch schema into its data schema, as a table the server owns, after
 * removing everything in it that runs code. One transaction, under an ACCESS EXCLUSIVE lock taken first, so the
 * plugin cannot add a trigger between the inspection and the hand-over.
 * @returns {Promise<{ table_schema, table_name, stripped: string[] }>}
 */
async function adoptTable(db, plugin, { from, name }) {
  const scratch = scratchSchemaOf(plugin);
  const schema = dataSchemaOf(plugin);
  const target = name || from;
  for (const n of [from, target]) {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(String(n || ''))) throw Object.assign(new Error(`table name "${n}"`), { status: 400 });
  }
  const rel = `${ident(scratch)}.${ident(from)}`;
  const stripped = [];
  await db.withTransaction(async (tx) => {
    // Lock by name FIRST, then inspect. Postgres resolves the name again once the lock is granted, and with the lock
    // held the table cannot be renamed, dropped or replaced, so every name below means the table inspected. The
    // other order let a plugin swap a prepared table in under the name while the server waited for its lock
    // (security review finding 1).
    await tx.query(`SET LOCAL lock_timeout = '5s'`);
    try { await tx.query(`LOCK TABLE ${rel} IN ACCESS EXCLUSIVE MODE`); }
    catch (e) {
      if (e.code === '42P01') throw Object.assign(new Error(`no table ${scratch}.${from}`), { status: 404 });
      if (e.code === '55P03') throw Object.assign(new Error(`${scratch}.${from} is in use; try again`), { status: 409 });
      throw e;
    }
    const [cls] = rowsOf(await tx.query(`
      SELECT c.oid, c.relkind, pg_get_userbyid(c.relowner) AS owner
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = $2`, [scratch, from]));
    if (!cls) throw Object.assign(new Error(`no table ${scratch}.${from}`), { status: 404 });
    if (cls.relkind !== 'r') throw Object.assign(new Error(`${scratch}.${from} is not a plain table (relkind ${cls.relkind})`), { status: 400 });
    if (cls.owner !== roleOf(plugin)) throw Object.assign(new Error(`${scratch}.${from} is not the plugin's own table`), { status: 403 });
    // inheritance and partitions would bring other relations along
    const [inh] = rowsOf(await tx.query(`SELECT count(*)::int AS n FROM pg_inherits WHERE inhrelid = $1 OR inhparent = $1`, [cls.oid]));
    if (inh.n) throw Object.assign(new Error(`${scratch}.${from} takes part in inheritance or partitioning`), { status: 400 });
    for (const t of rowsOf(await tx.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = $1 AND NOT tgisinternal`, [cls.oid]))) {
      await tx.query(`DROP TRIGGER ${ident(t.tgname)} ON ${rel}`); stripped.push(`trigger ${t.tgname}`);
    }
    for (const r of rowsOf(await tx.query(`SELECT rulename FROM pg_rewrite WHERE ev_class = $1 AND rulename <> '_RETURN'`, [cls.oid]))) {
      await tx.query(`DROP RULE ${ident(r.rulename)} ON ${rel}`); stripped.push(`rule ${r.rulename}`);
    }
    for (const p of rowsOf(await tx.query(`SELECT polname FROM pg_policy WHERE polrelid = $1`, [cls.oid]))) {
      await tx.query(`DROP POLICY ${ident(p.polname)} ON ${rel}`); stripped.push(`policy ${p.polname}`);
    }
    await tx.query(`ALTER TABLE ${rel} DISABLE ROW LEVEL SECURITY, NO FORCE ROW LEVEL SECURITY`);
    for (const c of rowsOf(await tx.query(`
      SELECT a.attname, a.attgenerated FROM pg_attribute a
      WHERE a.attrelid = $1 AND a.attnum > 0 AND NOT a.attisdropped AND (a.atthasdef OR a.attgenerated <> '' OR a.attidentity <> '')`, [cls.oid]))) {
      if (c.attgenerated) throw Object.assign(new Error(`column ${c.attname} is generated: not allowed in an adopted table`), { status: 400 });
      await tx.query(`ALTER TABLE ${rel} ALTER COLUMN ${ident(c.attname)} DROP IDENTITY IF EXISTS`);
      await tx.query(`ALTER TABLE ${rel} ALTER COLUMN ${ident(c.attname)} DROP DEFAULT`); stripped.push(`default on ${c.attname}`);
    }
    for (const k of rowsOf(await tx.query(`SELECT conname FROM pg_constraint WHERE conrelid = $1 AND contype IN ('c', 'f', 't', 'x')`, [cls.oid]))) {
      await tx.query(`ALTER TABLE ${rel} DROP CONSTRAINT ${ident(k.conname)}`); stripped.push(`constraint ${k.conname}`);
    }
    for (const i of rowsOf(await tx.query(`
      SELECT ic.relname, x.indisprimary, x.indisunique,
             (x.indexprs IS NOT NULL OR x.indpred IS NOT NULL) AS has_expr
      FROM pg_index x JOIN pg_class ic ON ic.oid = x.indexrelid WHERE x.indrelid = $1`, [cls.oid]))) {
      if (!i.has_expr) continue;
      const [con] = rowsOf(await tx.query(`SELECT conname FROM pg_constraint WHERE conrelid = $1 AND conindid = (SELECT oid FROM pg_class WHERE relname = $2 AND relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = $3))`, [cls.oid, i.relname, scratch]));
      if (con) await tx.query(`ALTER TABLE ${rel} DROP CONSTRAINT ${ident(con.conname)}`);
      else await tx.query(`DROP INDEX ${ident(scratch)}.${ident(i.relname)}`);
      stripped.push(`index ${i.relname}`);
    }
    // a column of a type the plugin created could carry functions (domains with CHECKs, custom types): refuse
    const [odd] = rowsOf(await tx.query(`
      SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS t FROM pg_attribute a JOIN pg_type ty ON ty.oid = a.atttypid
      JOIN pg_namespace tn ON tn.oid = ty.typnamespace
      WHERE a.attrelid = $1 AND a.attnum > 0 AND NOT a.attisdropped AND tn.nspname IN ($2, $3)`, [cls.oid, scratch, schema]));
    if (odd) throw Object.assign(new Error(`column ${odd.attname} has the plugin's own type ${odd.t}`), { status: 400 });
    // the table's sequences (serial columns) come along; nothing in them runs code
    await tx.query(`ALTER TABLE ${rel} OWNER TO ${ident(OWNER)}`);
    if (target !== from) await tx.query(`ALTER TABLE ${rel} RENAME TO ${ident(target)}`);
    await tx.query(`ALTER TABLE ${ident(scratch)}.${ident(target)} SET SCHEMA ${ident(schema)}`);
    await tx.query(`REVOKE ALL ON ${ident(schema)}.${ident(target)} FROM PUBLIC, ${ident(roleOf(plugin))}`);
    await tx.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${ident(schema)}.${ident(target)} TO ${ident(roleOf(plugin))}`);
  });
  return { table_schema: schema, table_name: target, stripped };
}

/** Whether `schema.table` is a plain table owned by the owner role in this plugin's data schema. */
async function isOwnedTable(db, plugin, schema, table) {
  if (schema !== dataSchemaOf(plugin)) return false;
  const [r] = await q(db, `
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'r' AND pg_get_userbyid(c.relowner) = $3`, [schema, table, OWNER]);
  return !!r;
}

/**
 * The grants a plugin should hold, from the catalog: DML on the tables of its own views (sources stamped with
 * `metadata.dms_plugin`), SELECT on the authoritative-or-latest view tables of the sources it declares it reads.
 * Applies them, revokes anything else on relations outside its scratch schema, and returns what it did.
 */
async function syncGrants(db, plugin, { reads = [] } = {}) {
  const role = roleOf(plugin);
  const own = await q(db, `
    SELECT DISTINCT v.table_schema, v.table_name FROM data_manager.views v JOIN data_manager.sources s ON s.source_id = v.source_id
    WHERE s.metadata->>'dms_plugin' = $1 AND v.table_schema IS NOT NULL AND v.table_name IS NOT NULL`, [plugin]);
  const readRows = reads.length ? await q(db, `
    SELECT DISTINCT v.table_schema, v.table_name FROM data_manager.sources s
    JOIN data_manager.views v ON v.source_id = s.source_id
    WHERE s.name = ANY($1::text[]) AND v.table_schema IS NOT NULL AND v.table_name IS NOT NULL`, [reads]) : [];
  const want = new Map();
  for (const r of own) {
    if (await isOwnedTable(db, plugin, r.table_schema, r.table_name)) want.set(`${r.table_schema}.${r.table_name}`, { ...r, privs: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] });
  }
  for (const r of readRows) if (!want.has(`${r.table_schema}.${r.table_name}`)) want.set(`${r.table_schema}.${r.table_name}`, { ...r, privs: ['SELECT'] });
  const have = await q(db, `
    SELECT table_schema, table_name, string_agg(privilege_type, ',') AS privs
    FROM information_schema.role_table_grants WHERE grantee = $1 AND table_schema <> $2
    GROUP BY table_schema, table_name`, [role, scratchSchemaOf(plugin)]);
  const done = [];
  for (const h of have) {
    const w = want.get(`${h.table_schema}.${h.table_name}`);
    const extra = h.privs.split(',').filter(p => !w || !w.privs.includes(p));
    if (extra.length) {
      await db.query(`REVOKE ${extra.join(', ')} ON ${ident(h.table_schema)}.${ident(h.table_name)} FROM ${ident(role)}`);
      done.push(`revoke ${extra.join(',')} on ${h.table_schema}.${h.table_name}`);
    }
  }
  const schemas = new Set();
  for (const w of want.values()) {
    const [exists] = await q(db, `SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2`, [w.table_schema, w.table_name]);
    if (!exists) continue;
    const h = have.find(x => x.table_schema === w.table_schema && x.table_name === w.table_name);
    const missing = w.privs.filter(p => !h || !h.privs.split(',').includes(p));
    if (missing.length) {
      await db.query(`GRANT ${missing.join(', ')} ON ${ident(w.table_schema)}.${ident(w.table_name)} TO ${ident(role)}`);
      done.push(`grant ${missing.join(',')} on ${w.table_schema}.${w.table_name}`);
    }
    schemas.add(w.table_schema);
  }
  for (const s of schemas) if (s !== dataSchemaOf(plugin)) await db.query(`GRANT USAGE ON SCHEMA ${ident(s)} TO ${ident(role)}`);
  return done;
}

/**
 * Compares what each plugin role can reach with what the catalog says it should. Returns findings, empty when the
 * database matches: privileges on relations outside the plugin's grants, relations it owns outside scratch.
 */
async function audit(db, plugin, { reads = [] } = {}) {
  const role = roleOf(plugin);
  const findings = [];
  const owned = await q(db, `
    SELECT n.nspname, c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE pg_get_userbyid(c.relowner) = $1 AND n.nspname <> $2`, [role, scratchSchemaOf(plugin)]);
  for (const o of owned) findings.push(`${role} owns ${o.nspname}.${o.relname} outside its scratch schema`);
  const fns = await q(db, `SELECT p.oid::regprocedure::text AS fn FROM pg_proc p WHERE pg_get_userbyid(p.proowner) = $1`, [role]);
  for (const f of fns) findings.push(`${role} owns function ${f.fn}`);
  const before = await q(db, `
    SELECT table_schema || '.' || table_name || ':' || privilege_type AS g FROM information_schema.role_table_grants
    WHERE grantee = $1 AND table_schema <> $2 ORDER BY 1`, [role, scratchSchemaOf(plugin)]);
  // what syncGrants would want, computed without applying: compare by running it inside a rolled-back transaction
  let wanted = [];
  await db.withTransaction(async (tx) => {
    await syncGrants(tx, plugin, { reads });
    wanted = rowsOf(await tx.query(`
      SELECT table_schema || '.' || table_name || ':' || privilege_type AS g FROM information_schema.role_table_grants
      WHERE grantee = $1 AND table_schema <> $2 ORDER BY 1`, [role, scratchSchemaOf(plugin)]));
    throw Object.assign(new Error('rollback'), { rollback: true });
  }).catch(e => { if (!e.rollback) throw e; });
  const w = new Set(wanted.map(r => r.g));
  for (const b of before) if (!w.has(b.g)) findings.push(`${role} holds ${b.g} the catalog does not give it`);
  return findings;
}

/**
 * Cancels plugin queries running longer than `maxMs` and ends sessions idle in a transaction longer than that.
 * A role's statement_timeout is only a default the plugin can change; this is the limit it cannot.
 * @returns {Promise<number>} sessions acted on
 */
async function watchdogPass(db, { maxMs = 120000, idleTxMs = 60000 } = {}) {
  const rows = await q(db, `
    SELECT pid, state,
      CASE WHEN state = 'idle in transaction' THEN pg_terminate_backend(pid)
           ELSE pg_cancel_backend(pid) END AS acted
    FROM pg_stat_activity
    WHERE usename LIKE 'dms\\_plugin\\_%' AND usename <> $1 AND pid <> pg_backend_pid()
      AND ((state = 'active' AND now() - query_start > make_interval(secs => $2::double precision / 1000))
        OR (state = 'idle in transaction' AND now() - state_change > make_interval(secs => $3::double precision / 1000)))`,
  [OWNER, maxMs, idleTxMs]);
  return rows.length;
}

module.exports = {
  OWNER, roleOf, dataSchemaOf, scratchSchemaOf,
  checklist, harden, roleProblems, ensurePluginRole, ensureDataSchema, dropPluginRole, terminateSessions,
  createTable, createSqliteTable, isOwnedSqliteTable, adoptTable, isOwnedTable, syncGrants, audit, watchdogPass,
};
