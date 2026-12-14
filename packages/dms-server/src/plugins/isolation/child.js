/**
 * The isolated plugin's process: started by the supervisor inside the sandbox (launcher.js), never by hand.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design C, D, F; phases P2, P3).
 *
 * It waits for `init` over the IPC channel, then:
 *   - builds the plugin's `host` from what was accepted: members for declared capabilities only. Calls that touch
 *     the server (catalog, tasks, storage, permission checks, structured source reads and writes) are messages to
 *     the server, which checks and runs them. `host.db` (capability `sql`) connects directly as the plugin's role.
 *   - runs `register(host)` from the plugin's server entry;
 *   - serves the plugin's routes on a Unix socket only the server reaches. A request is accepted only with the
 *     per-process secret the server set; the caller is the server's request id, never a user object (the server
 *     keeps who the user is and answers permission checks itself);
 *   - answers the server's calls: run a task worker, a schedule's buildDescriptor / preflight, stop.
 * It reports what it registered, and the server refuses anything the manifest did not declare.
 */

const fs = require('fs');
const path = require('path');
const net = require('net');
const { createChannel, framed } = require('./rpc');

// fd 3: the framed channel to the server; fd 4: the listening socket the server made for it (supervisor.js)
let ep;
try { ep = framed(new net.Socket({ fd: 3, readable: true, writable: true })); }
catch { console.error('child.js runs under the plugin supervisor (fd 3 is its channel)'); process.exit(2); }
const channel = createChannel(ep, { timeoutMs: 120000 });
let server = null;
let definition = null;
let init = null;
const dbs = new Map();

ep.on('disconnect', () => process.exit(0));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => shutdown().finally(() => process.exit(0)));

const log = (...m) => channel.note('log', [m.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')]);
console.log = (...m) => log(...m);
console.warn = (...m) => log(...m);
console.error = (...m) => channel.note('log', [m.map(x => (x instanceof Error ? x.stack || x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' '), 'error']);

const call = (method, ...args) => channel.call(method, args);

// ── the host the plugin is given ─────────────────────────────────────────────────────────────────────────────
function buildHost(cfg) {
  const caps = new Set(cfg.capabilities);
  const reqId = (req) => req?.headers?.['x-dms-plugin-request'] || null;
  const userOf = (req) => { try { return JSON.parse(req?.headers?.['x-dms-plugin-user'] || 'null'); } catch { return null; } };
  // a permission check is answered by the server for the request it forwarded; the child only relays the result
  const check = (name) => async (req, res, ...args) => {
    const r = await call(`auth.${name}`, reqId(req), ...args);
    if (r.allowed) return r.result ?? true;
    if (res && !res.headersSent && r.status) res.status(r.status).json(r.body || { error: 'not allowed' });
    return null;
  };
  const host = {
    apiVersion: cfg.apiVersion,
    plugin: cfg.name,
    isolated: true,
    log: (...m) => log(...m),
    auth: {
      requireUser: (req, res) => {
        const u = userOf(req);
        if (!u) { res?.status(401).json({ error: 'Sign in to do this' }); return null; }
        return u;
      },
      requestUserId: (req) => userOf(req)?.id ?? null,
    },
  };
  if (caps.has('auth')) {
    Object.assign(host.auth, {
      requireCan: check('requireCan'),
      authorizeViewAction: check('authorizeViewAction'),
      authorizePublish: check('authorizePublish'),
      authorizeSourceWrite: check('authorizeSourceWrite'),
      holdsSourcePermission: async (req, sourceId, perms) => (await call('auth.holdsSourcePermission', reqId(req), sourceId, perms)).result,
    });
  }
  if (caps.has('metadata')) {
    host.metadata = {};
    for (const m of ['createDamaSource', 'createDamaView', 'updateDamaView', 'mergeDamaViewMetadata', 'updateDamaSource',
      'mergeDamaSourceMetadata', 'deleteDamaView', 'deleteDamaSource', 'setAuthoritativeView', 'getDefaultNewSourceCategories',
      'listOwnSources']) {
      // a `db` handle cannot cross the boundary: the server runs these on its own connection
      host.metadata[m] = (...a) => call(`metadata.${m}`, ...a.map(x => (x && typeof x === 'object' && !Array.isArray(x) ? { ...x, db: undefined } : x)));
    }
    host.metadata.buildViewTableName = (...a) => call('metadata.buildViewTableName', ...a);
  }
  if (caps.has('tables')) host.tables = { create: (...a) => call('tables.create', ...a), adopt: (...a) => call('tables.adopt', ...a) };
  if (caps.has('sources')) {
    host.sources = {};
    for (const m of ['list', 'query', 'insert', 'update', 'delete']) host.sources[m] = (...a) => call(`sources.${m}`, ...a);
  }
  if (caps.has('lineage')) {
    host.lineage = {};
    for (const m of ['getViewLineage', 'getSourceLineage', 'parseDependencies']) host.lineage[m] = (...a) => call(`lineage.${m}`, ...a);
  }
  if (caps.has('tasks')) {
    host.tasks = {};
    for (const m of ['queueTask', 'getTaskStatus', 'getTaskEvents', 'dispatchEvent', 'updateTaskProgress']) host.tasks[m] = (...a) => call(`tasks.${m}`, ...a);
  }
  if (caps.has('storage')) {
    host.storage = {
      write: (p, data) => call('storage.write', p, Buffer.from(data).toString('base64')),
      read: async (p) => Buffer.from(await call('storage.read', p), 'base64'),
      remove: (p) => call('storage.remove', p),
      exists: (p) => call('storage.exists', p),
      getUrl: (p) => call('storage.getUrl', p),
    };
  }
  if (caps.has('sql')) {
    const { createChildDb } = require('./childDb');
    host.db = {
      get: (pgEnv) => {
        if (!cfg.db[pgEnv]) throw Object.assign(new Error(`no database login for ${pgEnv}`), { status: 404 });
        if (!dbs.has(pgEnv)) dbs.set(pgEnv, createChildDb(cfg.db[pgEnv], { max: cfg.connections }));
        return dbs.get(pgEnv);
      },
      ready: async () => {},
      credentials: (pgEnv) => {
        const c = cfg.db[pgEnv];
        if (!c) throw Object.assign(new Error(`no database login for ${pgEnv}`), { status: 404 });
        return { ...c };
      },
      clickhouse: () => { throw new Error('ClickHouse is not available to isolated plugins'); },
      scratchSchema: (pgEnv) => cfg.db[pgEnv]?.scratchSchema,
      dataSchema: (pgEnv) => cfg.db[pgEnv]?.dataSchema,
    };
  }
  return host;
}

/** The `helpers` a data type's `routes(router, helpers)` gets, built from the host (the in-process names). */
function helpersOf(host) {
  return {
    ...(host.tasks || {}),
    ...(host.metadata ? { createDamaSource: host.metadata.createDamaSource, createDamaView: host.metadata.createDamaView, deleteDamaView: host.metadata.deleteDamaView } : {}),
    ...(host.lineage ? { getViewLineage: host.lineage.getViewLineage, getSourceLineage: host.lineage.getSourceLineage } : {}),
    ...host.auth,
    ...(host.db ? { getDb: host.db.get } : {}),
    host,
  };
}

// ── calls from the server ───────────────────────────────────────────────────────────────────────────────────
channel.handle('init', async (cfg) => {
  if (init) throw new Error('already started');
  init = cfg;
  const host = buildHost(cfg);
  const mod = require(cfg.entry);
  if (!mod || typeof mod.register !== 'function') throw new Error('an isolated plugin exports register(host)');
  definition = mod.register(host) || {};
  if (definition.rules && Object.keys(definition.rules).length) throw new Error('source table rules are not available to isolated plugins');

  if (typeof definition.routes === 'function') {
    const express = require('express');
    const app = express();
    app.disable('x-powered-by');
    app.use((req, res, next) => {
      if (req.headers['x-dms-plugin-secret'] !== cfg.secret) return res.status(403).json({ error: 'not from the server' });
      next();
    });
    // the same body handling as the server's (src/index.js); multipart uploads stream through untouched
    app.use(express.raw({ limit: '500mb', type: 'application/octet-stream' }));
    app.use(express.text({ limit: '500mb', type: 'text/*' }));
    app.use(express.json({ limit: '500mb' }));
    app.use(express.urlencoded({ limit: '100mb', extended: true }));
    const router = express.Router({ mergeParams: true });
    definition.routes(router, helpersOf(host));
    app.use(`/dama-admin/:pgEnv/${cfg.dataType}`, router);
    app.use((req, res) => res.status(404).json({ error: 'no such route' }));
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => { console.error(err); if (!res.headersSent) res.status(err.status || 500).json({ error: err.message }); });
    await new Promise((resolve, reject) => { server = app.listen({ fd: 4 }, resolve); server.on('error', reject); });
  }
  if (typeof definition.start === 'function') {
    Promise.resolve().then(() => definition.start(helpersOf(host))).catch(e => console.error(`start failed: ${e.message}`));
  }
  return {
    routes: !!server,
    workers: Object.keys(definition.workers || {}),
    schedulables: Object.keys(definition.schedulables || {}),
    pid: process.pid,
  };
});

channel.handle('runWorker', async (workerPath, { task, pgEnv }) => {
  const handler = definition?.workers?.[workerPath];
  if (!handler) throw Object.assign(new Error(`no worker ${workerPath}`), { status: 404 });
  const host = buildHost(init);
  return handler({
    task, pgEnv,
    db: host.db ? host.db.get(pgEnv) : null,
    host,
    dispatchEvent: (type, message, payload) => call('tasks.dispatchEvent', task.task_id, type, message, payload, pgEnv),
    updateProgress: (progress) => call('tasks.updateTaskProgress', task.task_id, progress, pgEnv),
  });
});

channel.handle('schedule', async (workerPath, hook, args) => {
  const spec = definition?.schedulables?.[workerPath];
  if (!spec || typeof spec[hook] !== 'function') throw Object.assign(new Error(`no ${hook} for ${workerPath}`), { status: 404 });
  const host = buildHost(init);
  return spec[hook]({ ...args, db: host.db ? host.db.get(args.pgEnv) : null });
});

async function shutdown() {
  try { if (typeof definition?.stop === 'function') await definition.stop(); } catch (e) { console.error(`stop failed: ${e.message}`); }
  if (server) await new Promise(r => server.close(() => r()));
  for (const d of dbs.values()) await d.end().catch(() => {});
}
channel.handle('stop', async () => { await shutdown(); setTimeout(() => process.exit(0), 10); return true; });

channel.note('hello', [{ pid: process.pid, node: process.version, cwd: path.resolve('.') }]);
