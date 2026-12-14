/**
 * The server's side of an isolated plugin's host: every call the plugin's process makes over its channel lands
 * here, is checked against what its manifest declared and what it owns, and runs with the server's own rights.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design D, phases P3 and P5).
 *
 * Ownership: a source an isolated plugin creates is stamped `metadata.dms_plugin = <name>` here. It may change only
 * sources carrying its own stamp (and their views); the stamp cannot be removed or changed through the host. A view's
 * table may only be set to a table the server owns for the plugin (created or adopted through `tables`).
 *
 * Permission checks: the plugin never states who the user is. Each forwarded request gets an id (proxy.js); the
 * plugin passes the id back and the server judges the user it recorded for that id. A task or schedule has no user.
 */

const path = require('path');
const { findConfigsByRole, loadConfig } = require('../../db/config');
const { getDb } = require('../../db');
const PG = require('./pg');
const { createSourcesApi, ownsSource } = require('./sourcesApi');

const lazy = (load) => { let v; return () => (v === undefined ? (v = load()) : v); };
const metadataMod = lazy(() => require('../../dama/upload/metadata'));
const deleteMod = lazy(() => require('../../dama/delete'));
const lineageMod = lazy(() => require('../../dama/lineage'));
const tasksMod = lazy(() => require('../../dama/tasks'));
const storageMod = lazy(() => require('../../dama/storage'));
const authMod = lazy(() => require('../../routes/auth'));
const pluginAuthMod = lazy(() => require('../../dama/datatypes/auth'));
const uploadAuthMod = lazy(() => require('../../dama/upload/auth'));
const udaControllerMod = lazy(() => require('../../routes/uda/uda.controller'));

const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const rowsOf = (r) => (Array.isArray(r) ? r : r?.rows || []);
const parse = (v) => { if (typeof v !== 'string') return v || {}; try { return JSON.parse(v); } catch { return {}; } };

let damaEnvs = null;
function checkPgEnv(pgEnv, { write = false } = {}) {
  if (!damaEnvs) { try { damaEnvs = new Set(findConfigsByRole('dama')); } catch { damaEnvs = new Set(); } }
  if (typeof pgEnv !== 'string' || !damaEnvs.has(pgEnv)) throw bad(`unknown pgEnv "${pgEnv}"`, 404);
  if (write && loadConfig(pgEnv).readOnly === true) throw bad(`${pgEnv} is read-only on this server`, 409);
  return pgEnv;
}

// ── who the user is, per forwarded request (proxy.js records, the plugin's checks read) ──────────────────────────
const requests = new Map();   // request id → { plugin, user, host, pgEnv, at }
function recordRequest(id, entry) { requests.set(id, { ...entry, at: Date.now() }); }
function forgetRequest(id) { requests.delete(id); }
setInterval(() => { const old = Date.now() - 3600_000; for (const [k, v] of requests) if (v.at < old) requests.delete(k); }, 600_000).unref();

/** A request object the core's checks can read, rebuilt from what the proxy recorded (no body, no cookies). */
function syntheticReq(entry) {
  return {
    availAuthContext: { user: entry.user || null },
    params: { pgEnv: entry.pgEnv },
    // the site the request came from (`dms_app`), which a pgEnv source is judged in (owners.js snapshotFor)
    query: entry.app ? { dms_app: entry.app } : {},
    headers: { host: entry.host || '' },
    hostname: String(entry.host || '').split(':')[0],
    get(h) { return this.headers[String(h).toLowerCase()]; },
  };
}
function captureRes() {
  return {
    statusCode: 200, body: null, headersSent: false,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; this.headersSent = true; return this; },
    send(b) { this.body = b; this.headersSent = true; return this; },
    sendStatus(c) { this.statusCode = c; this.headersSent = true; return this; },
    set() { return this; }, setHeader() {}, end() { this.headersSent = true; },
  };
}

/**
 * The handlers for one plugin's channel. `spec` is isolatedSpec(index); `hooks.onGrantsChange(pgEnv)` is called
 * after something that changes which tables the plugin should reach.
 */
function createHostHandlers(spec, { hooks = {} } = {}) {
  const caps = spec.capabilities;
  const name = spec.name;
  const has = (c) => caps.has(c);
  const need = (c) => { if (!has(c)) throw bad(`${name} has not been given "${c}"`, 403); };
  const h = {};

  // one line per message (a plugin cannot forge the server's own log lines), at most LOG_BURST lines per 10 s
  const LOG_BURST = 100;
  let logWindow = 0, logCount = 0, logDropped = 0;
  h.log = (msg, level) => {
    const now = Date.now();
    if (now - logWindow > 10_000) {
      if (logDropped) console.warn(`[plugin ${name}] ${logDropped} log lines dropped`);
      logWindow = now; logCount = 0; logDropped = 0;
    }
    if (++logCount > LOG_BURST) { logDropped++; return; }
    const line = String(msg).slice(0, 4000).replace(/[\r\n\u2028\u2029]+/g, ' ⏎ ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    (level === 'error' ? console.error : console.log)(`[plugin ${name}]`, line);
  };

  // ── catalog ──
  const sourceRow = async (pgEnv, sourceId) => {
    const db = getDb(pgEnv);
    const [s] = rowsOf(await db.query(`SELECT source_id, name, metadata FROM ${db.type === 'postgres' ? 'data_manager.sources' : 'sources'} WHERE source_id = $1`, [+sourceId]));
    if (!s) throw bad(`no source ${sourceId}`, 404);
    return s;
  };
  const ownSource = async (pgEnv, sourceId) => {
    const s = await sourceRow(pgEnv, sourceId);
    if (!ownsSource(name, s.metadata)) throw bad(`source ${sourceId} is not one of ${name}'s sources`, 403);
    return s;
  };
  const ownView = async (pgEnv, viewId) => {
    const db = getDb(pgEnv);
    const [v] = rowsOf(await db.query(`SELECT view_id, source_id FROM ${db.type === 'postgres' ? 'data_manager.views' : 'views'} WHERE view_id = $1`, [+viewId]));
    if (!v) throw bad(`no view ${viewId}`, 404);
    await ownSource(pgEnv, v.source_id);
    return v;
  };
  const noStamp = (patch) => {
    if (patch && typeof patch === 'object' && 'dms_plugin' in patch) throw bad('metadata.dms_plugin is set by the server', 403);
  };
  const checkTable = async (pgEnv, values) => {
    if (values.table_schema === undefined && values.table_name === undefined && values.data_table === undefined) return;
    const db = getDb(pgEnv);
    const schema = values.table_schema, table = values.table_name;
    if (db.type !== 'postgres') {
      // SQLite: only a table the server made for this plugin (tables.create), named plugin_<name>__<table>
      if (!(await PG.isOwnedSqliteTable(db, name, table))) throw bad(`${table} is not a table the server made for ${name} (host.tables.create)`, 403);
      if (values.data_table !== undefined && values.data_table !== `${schema}.${table}`) throw bad('data_table must be table_schema.table_name', 400);
      return;
    }
    if (!(await PG.isOwnedTable(db, name, schema, table))) throw bad(`${schema}.${table} is not a table the server owns for ${name} (host.tables.create or adopt)`, 403);
    if (values.data_table !== undefined && values.data_table !== `${schema}.${table}`) throw bad('data_table must be table_schema.table_name', 400);
  };
  if (has('metadata')) {
    const M = () => metadataMod();
    h['metadata.createDamaSource'] = async (values = {}, pgEnv) => {
      checkPgEnv(pgEnv, { write: true });
      const metadata = { ...(values.metadata && typeof values.metadata === 'object' ? values.metadata : {}), dms_plugin: name };
      // who owns it and who may see it are the server's to set, never the plugin's (review, low findings)
      const { db, authPermissionsFrom, statistics, user_id, authPermissions, auth_permissions, ...rest } = values;
      return M().createDamaSource({ ...rest, type: values.type || spec.dataType, metadata }, pgEnv);
    };
    h['metadata.createDamaView'] = async (values = {}, pgEnv) => {
      checkPgEnv(pgEnv, { write: true });
      await ownSource(pgEnv, values.source_id);
      // lineage that names other sources' views could block their deletes: not available to isolated plugins yet
      const { db, view_dependencies, produced_by, user_id, ...rest } = values;
      return M().createDamaView(rest, pgEnv);
    };
    h['metadata.updateDamaView'] = async (values = {}, pgEnv) => {
      checkPgEnv(pgEnv, { write: true });
      await ownView(pgEnv, values.view_id);
      await checkTable(pgEnv, values);
      const { db, ...rest } = values;
      const out = await M().updateDamaView(rest, pgEnv);
      await hooks.onGrantsChange?.(pgEnv);
      return out;
    };
    h['metadata.mergeDamaViewMetadata'] = async (values = {}, pgEnv) => {
      checkPgEnv(pgEnv, { write: true });
      await ownView(pgEnv, values.view_id);
      const { db, ...rest } = values;
      return M().mergeDamaViewMetadata(rest, pgEnv);
    };
    h['metadata.updateDamaSource'] = async (values = {}, pgEnv) => {
      checkPgEnv(pgEnv, { write: true });
      const s = await ownSource(pgEnv, values.source_id);
      const { db, ...rest } = values;
      if (rest.metadata !== undefined) rest.metadata = { ...(rest.metadata || {}), dms_plugin: parse(s.metadata).dms_plugin };
      return M().updateDamaSource(rest, pgEnv);
    };
    h['metadata.mergeDamaSourceMetadata'] = async (values = {}, pgEnv) => {
      checkPgEnv(pgEnv, { write: true });
      await ownSource(pgEnv, values.source_id);
      noStamp(values.patch);
      const { db, ...rest } = values;
      return M().mergeDamaSourceMetadata(rest, pgEnv);
    };
    h['metadata.deleteDamaView'] = async (pgEnv, viewIds, opts = {}) => {
      checkPgEnv(pgEnv, { write: true });
      for (const id of [].concat(viewIds)) await ownView(pgEnv, id);
      const out = await deleteMod().deleteDamaView(pgEnv, viewIds, { drop: opts?.drop !== false, cascade: !!opts?.cascade });
      await hooks.onGrantsChange?.(pgEnv);
      return out;
    };
    h['metadata.deleteDamaSource'] = async (pgEnv, sourceId, opts = {}) => {
      checkPgEnv(pgEnv, { write: true });
      await ownSource(pgEnv, sourceId);
      const out = await deleteMod().deleteDamaSource(pgEnv, sourceId, { cascade: !!opts?.cascade });
      await hooks.onGrantsChange?.(pgEnv);
      return out;
    };
    h['metadata.setAuthoritativeView'] = async (pgEnv, sourceId, entry = {}) => {
      checkPgEnv(pgEnv, { write: true });
      await ownSource(pgEnv, sourceId);
      if (entry?.view_id !== undefined) await ownView(pgEnv, entry.view_id);
      return udaControllerMod().setAuthoritativeView(pgEnv, sourceId, entry, null);
    };
    h['metadata.getDefaultNewSourceCategories'] = (pgEnv) => M().getDefaultNewSourceCategories(checkPgEnv(pgEnv));
    h['metadata.buildViewTableName'] = (...a) => M().buildViewTableName(...a);
    h['metadata.listOwnSources'] = async (pgEnv) => {
      checkPgEnv(pgEnv);
      const db = getDb(pgEnv);
      const pg = db.type === 'postgres';
      return rowsOf(await db.query(`SELECT source_id, name, type FROM ${pg ? 'data_manager.sources' : 'sources'} WHERE ${pg ? "metadata->>'dms_plugin'" : "json_extract(metadata, '$.dms_plugin')"} = $1 ORDER BY source_id`, [name]));
    };
  }

  // ── tables the server owns ──
  if (has('tables')) {
    const pgOnly = (pgEnv) => { checkPgEnv(pgEnv, { write: true }); const db = getDb(pgEnv); if (db.type !== 'postgres') throw bad('host.tables needs a Postgres pgEnv'); return db; };
    h['tables.create'] = async (pgEnv, def) => {
      checkPgEnv(pgEnv, { write: true });
      if (getDb(pgEnv).type !== 'postgres') return PG.createSqliteTable(getDb(pgEnv), name, def || {});
      const db = pgOnly(pgEnv);
      await PG.ensureDataSchema(db, name);
      return PG.createTable(db, name, def || {});
    };
    h['tables.adopt'] = async (pgEnv, def) => {
      const db = pgOnly(pgEnv);
      if (!has('sql')) throw bad('adopting a table needs the "sql" capability (the plugin builds it with its own login)', 403);
      return PG.adoptTable(db, name, def || {});
    };
  }

  // ── rows, through the server ──
  if (has('sources')) {
    const api = createSourcesApi({ ...spec, isolated: true });
    for (const m of ['list', 'query']) h[`sources.${m}`] = (pgEnv, ...a) => api[m](checkPgEnv(pgEnv), ...a);
    for (const m of ['insert', 'update', 'delete']) h[`sources.${m}`] = (pgEnv, ...a) => api[m](checkPgEnv(pgEnv, { write: true }), ...a);
  }

  if (has('lineage')) {
    // the pgEnv is checked like every other call (security review finding 5); Maps cross as plain objects
    const plain = (m) => (m instanceof Map ? Object.fromEntries(m) : m);
    h['lineage.getViewLineage'] = async (pgEnv, ...a) => plain(await lineageMod().getViewLineage(checkPgEnv(pgEnv), ...a));
    h['lineage.getSourceLineage'] = async (pgEnv, ...a) => plain(await lineageMod().getSourceLineage(checkPgEnv(pgEnv), ...a));
    h['lineage.parseDependencies'] = (...a) => lineageMod().parseDependencies(...a);
  }

  // ── tasks: its own workers only ──
  if (has('tasks')) {
    const own = (workerPath) => { if (!spec.workers.includes(workerPath)) throw bad(`${workerPath} is not one of ${name}'s workers`, 403); };
    const ownTask = async (taskId, pgEnv) => {
      const t = await tasksMod().getTaskStatus(taskId, checkPgEnv(pgEnv));
      if (!t) throw bad(`no task ${taskId}`, 404);
      own(t.worker_path);
      return t;
    };
    h['tasks.queueTask'] = async (descriptor = {}, pgEnv) => { own(descriptor.workerPath); return tasksMod().queueTask(descriptor, checkPgEnv(pgEnv, { write: true })); };
    h['tasks.getTaskStatus'] = (taskId, pgEnv) => ownTask(taskId, pgEnv);
    h['tasks.getTaskEvents'] = async (taskId, pgEnv, since) => { await ownTask(taskId, pgEnv); return tasksMod().getTaskEvents(taskId, pgEnv, since); };
    h['tasks.dispatchEvent'] = async (taskId, type, message, payload, pgEnv) => { await ownTask(taskId, pgEnv); return tasksMod().dispatchEvent(taskId, String(type).slice(0, 40), String(message ?? '').slice(0, 4000), payload ?? null, pgEnv); };
    h['tasks.updateTaskProgress'] = async (taskId, progress, pgEnv) => { await ownTask(taskId, pgEnv); return tasksMod().updateTaskProgress(taskId, Math.max(0, Math.min(1, +progress || 0)), pgEnv); };
  }

  // ── files: its own folder ──
  if (has('storage')) {
    const MAX = 50 * 1024 * 1024;
    const scoped = (p) => {
      const rel = path.posix.normalize(String(p || '').replace(/\\/g, '/')).replace(/^\/+/, '');
      if (!rel || rel.startsWith('..') || rel.includes('/../')) throw bad(`path "${p}" is not inside the plugin's folder`);
      return `plugins/${name}/${rel}`;
    };
    h['storage.write'] = async (p, b64) => {
      const buf = Buffer.from(String(b64 || ''), 'base64');
      if (buf.length > MAX) throw bad('file too large', 413);
      return storageMod().write(scoped(p), buf);
    };
    // storage.read answers a stream (local file, S3 body): the bytes cross the channel whole
    h['storage.read'] = async (p) => {
      const out = await storageMod().read(scoped(p));
      if (out && typeof out[Symbol.asyncIterator] === 'function' && !Buffer.isBuffer(out)) {
        const parts = []; let size = 0;
        for await (const c of out) { size += c.length; if (size > MAX) throw bad('file too large', 413); parts.push(Buffer.from(c)); }
        return Buffer.concat(parts).toString('base64');
      }
      return Buffer.from(out).toString('base64');
    };
    h['storage.remove'] = (p) => storageMod().remove(scoped(p));
    h['storage.exists'] = (p) => storageMod().exists(scoped(p));
    h['storage.getUrl'] = (p) => storageMod().getUrl(scoped(p));
  }

  // ── permission checks, judged for the user the proxy recorded ──
  if (has('auth')) {
    const judged = (fn) => async (requestId, ...args) => {
      const entry = requests.get(requestId);
      if (!entry || entry.plugin !== name) throw bad('no such request (checks are made while the request is open)', 404);
      const req = syntheticReq(entry), res = captureRes();
      const result = await fn(req, res, ...args);
      if (result) return { allowed: true, result: typeof result === 'object' ? sanitizeUser(result) : true };
      return { allowed: false, status: res.statusCode === 200 ? 403 : res.statusCode, body: res.body };
    };
    h['auth.requireCan'] = judged((req, res, opts) => authMod().requireCan(req, res, opts));
    h['auth.authorizeViewAction'] = judged((req, res, ...a) => uploadAuthMod().authorizeViewAction(req, res, ...a));
    h['auth.authorizePublish'] = judged((req, res, ...a) => pluginAuthMod().pluginHelpers.authorizePublish(req, res, ...a));
    h['auth.authorizeSourceWrite'] = judged((req, res, ...a) => pluginAuthMod().pluginHelpers.authorizeSourceWrite(req, res, ...a));
    h['auth.holdsSourcePermission'] = async (requestId, sourceId, perms) => {
      const entry = requests.get(requestId);
      if (!entry || entry.plugin !== name) throw bad('no such request', 404);
      return { result: !!(await pluginAuthMod().pluginHelpers.holdsSourcePermission(syntheticReq(entry), sourceId, perms)) };
    };
  }
  return h;
}

/** What of a user crosses to a plugin: identity and groups, never tokens. */
function sanitizeUser(u) {
  if (!u || typeof u !== 'object') return u;
  const out = {};
  for (const k of ['id', 'email', 'groups', 'authLevel', 'meta']) if (u[k] !== undefined) out[k] = u[k];
  return out;
}

module.exports = { createHostHandlers, recordRequest, forgetRequest, sanitizeUser, checkPgEnv, syntheticReq };
