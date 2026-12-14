/**
 * One isolated plugin's process: started when first needed, stopped when idle, restarted with backoff after a
 * crash and given up on after too many.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design C, phase P2).
 *
 *   ensure()   starts the process if it is not running and waits (up to DMS_PLUGIN_START_TIMEOUT_MS, 10 s) for it to
 *              report what it registered; refused while backing off after a crash or after giving up
 *   use(fn)    counts work in progress: the idle timer (DMS_PLUGIN_IDLE_MS, 5 minutes) only runs while nothing is
 *   stop()     asks the plugin to stop, then SIGTERM, then SIGKILL; ends its database sessions
 *
 * Crash policy (EmDash's numbers): a restart waits 1 s, doubling to 30 s; more than five crashes in 60 s and the
 * plugin is marked failed until the server restarts or an admin resets it (`reset()`).
 *
 * At each start, for every pgEnv in DMS_PLUGIN_PGENVS (Postgres only) and only with the `sql` capability: the
 * plugin's login is created or repaired with a new password, its grants are recomputed from the catalog, and the
 * login is refused if it could write functions or create outside its own schemas (pg.js roleProblems).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const net = require('net');
const { createChannel, framed } = require('./rpc');
const { launchCommand } = require('./launcher');
const { createHostHandlers } = require('./hostServer');
const PG = require('./pg');

const START_TIMEOUT = () => Number(process.env.DMS_PLUGIN_START_TIMEOUT_MS) || 10000;
const MAX_HOST_CALLS = () => Math.max(1, +(process.env.DMS_PLUGIN_MAX_HOST_CALLS || 8));
const IDLE_MS = () => Number(process.env.DMS_PLUGIN_IDLE_MS) || 300000;
const CRASH_WINDOW = 60000, CRASH_LIMIT = 5, BACKOFF_MAX = 30000;

const varDir = (...p) => require('../../utils/var-dir').varDir(...p);

function pgEnvsForPlugins() {
  return String(process.env.DMS_PLUGIN_PGENVS || '').split(',').map(s => s.trim()).filter(Boolean);
}

class IsolatedPlugin {
  constructor(spec, { releaseDir, entry, apiVersion }) {
    this.spec = spec;
    this.releaseDir = releaseDir;
    this.entry = entry;
    this.apiVersion = apiVersion;
    this.state = 'stopped';           // stopped | starting | ready | failed
    this.proc = null;
    this.channel = null;
    this.report = null;
    this.secret = null;
    this.inflight = 0;
    this.crashes = [];
    this.backoffUntil = 0;
    this.backoff = 0;
    this.starting = null;
    this.idleTimer = null;
    this.lastError = null;
    this.stopping = false;
    this.dataDir = varDir('plugin-data', spec.name);
    this.socketDir = varDir('plugin-sockets', spec.name);
    // one socket per server process: two servers run from the same folder (two dev servers on one app) would
    // otherwise take the plugin's socket from each other (stage4-app-platform-gaps.md). Sockets left by a server
    // that is gone are removed here.
    // A Unix socket path is limited to about 108 bytes; an app in a deep folder would exceed it. Then the sockets go
    // in a short private folder under the host's /tmp instead (0700; the sandbox mounts its own empty /tmp, so the
    // plugin still can't see it).
    if (Buffer.byteLength(path.join(this.socketDir, `http.${process.pid}.sock.t`)) > 100) {
      const hash = require('crypto').createHash('sha1').update(this.socketDir).digest('hex').slice(0, 12);
      this.socketDir = path.join(require('os').tmpdir(), `dms-psock-${hash}`);
      fs.mkdirSync(this.socketDir, { recursive: true, mode: 0o700 });
      fs.chmodSync(this.socketDir, 0o700);
    }
    this.socketPath = path.join(this.socketDir, `http.${process.pid}.sock`);
    try {
      for (const f of fs.readdirSync(this.socketDir)) {
        const m = /^http\.(\d+)\.sock$/.exec(f);
        if (m && +m[1] !== process.pid) { try { process.kill(+m[1], 0); } catch (e) { if (e.code === 'ESRCH') fs.unlinkSync(path.join(this.socketDir, f)); } }
      }
      fs.rmSync(path.join(this.socketDir, 'http.sock'), { force: true });
    } catch { /* the folder is new */ }
    this.pgEnvs = [];
    this.startedAt = null;
    this.coldStartMs = null;
  }

  status() {
    return {
      name: this.spec.name, state: this.state, pid: this.proc?.pid || null, inflight: this.inflight,
      crashesInLastMinute: this.crashes.filter(t => t > Date.now() - CRASH_WINDOW).length,
      backoffUntil: this.backoffUntil > Date.now() ? new Date(this.backoffUntil).toISOString() : null,
      lastError: this.lastError, startedAt: this.startedAt, coldStartMs: this.coldStartMs, pgEnvs: this.pgEnvs,
    };
  }

  async ensure() {
    if (this.state === 'ready') return this;
    if (this.state === 'failed') throw Object.assign(new Error(`plugin ${this.spec.name} stopped after repeated crashes: ${this.lastError || ''}`), { status: 503 });
    if (this.starting) return this.starting;
    const wait = this.backoffUntil - Date.now();
    if (wait > 0) throw Object.assign(new Error(`plugin ${this.spec.name} is restarting after a crash (in ${Math.ceil(wait / 1000)} s)`), { status: 503 });
    this.starting = this._start().finally(() => { this.starting = null; });
    return this.starting;
  }

  async _dbLogins() {
    const out = {};
    this.pgEnvs = [];
    if (!this.spec.capabilities.has('sql')) return out;
    const { getDb, loadConfig } = require('../../db');
    for (const pgEnv of pgEnvsForPlugins()) {
      let cfg;
      try { cfg = loadConfig(pgEnv); } catch (e) { console.warn(`[plugins] ${this.spec.name}: DMS_PLUGIN_PGENVS names ${pgEnv}: ${e.message}`); continue; }
      if (cfg.type !== 'postgres' || cfg.readOnly === true) continue;
      const db = getDb(pgEnv);
      const creds = await PG.ensurePluginRole(db, this.spec.name, { connectionLimit: this.spec.resources.connections });
      const problems = await PG.roleProblems(db, creds.role);
      if (problems.length) throw new Error(`${pgEnv}: ${problems.join('; ')}`);
      await PG.terminateSessions(db, this.spec.name);
      await PG.syncGrants(db, this.spec.name, { reads: this.spec.sourcesRead });
      out[pgEnv] = {
        host: cfg.host, port: cfg.port, database: cfg.database, user: creds.role, password: creds.password,
        ...(cfg.ssl ? { ssl: cfg.ssl } : {}), scratchSchema: creds.scratchSchema, dataSchema: creds.dataSchema,
      };
      this.pgEnvs.push(pgEnv);
    }
    return out;
  }

  async _start() {
    const t0 = Date.now();
    this.state = 'starting';
    this.stopping = false;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
      fs.mkdirSync(this.socketDir, { recursive: true, mode: 0o700 });
      const db = await this._dbLogins();
      const network = Object.keys(db).length > 0 || this.spec.egress.length > 0;
      const cmd = launchCommand({ spec: this.spec, releaseDir: this.releaseDir, dataDir: this.dataDir, network });
      this.secret = crypto.randomBytes(32).toString('hex');
      // The server makes the plugin's listening socket, in a folder the sandbox does not see, and hands it over as
      // fd 4. The plugin never names a path the server then connects to, so it cannot point the proxy at another
      // socket on the machine (security review finding 7).
      const listener = await this._listen();
      let proc;
      try {
        // fd 3: the framed channel (a socketpair end); fd 4: the listening socket
        proc = spawn(cmd.command, cmd.args, { env: cmd.env, stdio: ['ignore', 'pipe', 'pipe', 'pipe', listener.fd] });
      } finally {
        // the child holds its own copy of fd 4; the server's copy is closed once the socket has its final name
        try { fs.renameSync(listener.tmp, this.socketPath); } catch {}
        listener.server.close();
      }
      this.proc = proc;
      this.sandbox = { mode: cmd.mode, limits: cmd.limits, network };
      const tag = `[plugin ${this.spec.name}]`;
      proc.stdout.on('data', d => process.stdout.write(`${tag} ${d}`));
      proc.stderr.on('data', d => process.stderr.write(`${tag} ${d}`));
      const handlers = createHostHandlers(this.spec, { hooks: { onGrantsChange: (pgEnv) => this._resync(pgEnv) } });
      const ep = framed(proc.stdio[3]);
      ep.on('violation', (why) => {
        this.lastError = this.violation = `broke the channel: ${why}`;
        console.error(`[plugins] ${this.spec.name}: ${this.lastError}; stopping it`);
        try { proc.kill('SIGKILL'); } catch {}
      });
      proc.on('exit', () => ep.emit('exit'));
      this.channel = createChannel(ep, { handlers, maxInFlight: MAX_HOST_CALLS() });
      proc.on('exit', (code, signal) => this._exited(proc, code, signal));
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('did not start in time')), START_TIMEOUT());
        this.channel.handle('hello', () => { clearTimeout(timer); resolve(); });
        proc.once('exit', (code) => { clearTimeout(timer); reject(new Error(`exited while starting (code ${code})`)); });
      });
      const report = await this.channel.call('init', [{
        name: this.spec.name, entry: this.entry, dataType: this.spec.dataType, apiVersion: this.apiVersion,
        secret: this.secret, capabilities: [...this.spec.capabilities],
        db, connections: this.spec.resources.connections,
      }], { timeout: START_TIMEOUT() });
      // anything registered that the manifest did not declare is refused
      const extra = [...new Set(report.workers.filter(w => !this.spec.workers.includes(w))
        .concat(report.schedulables.filter(s => !(s in this.spec.schedulables))))];
      if (extra.length) throw new Error(`registered what its manifest does not declare: ${extra.join(', ')}`);
      this.report = report;
      this.state = 'ready';
      this.startedAt = new Date().toISOString();
      this.coldStartMs = Date.now() - t0;
      this.lastError = null;
      this.backoff = 0;
      this._armIdle();
      console.log(`[plugins] ${this.spec.name}: started in ${this.coldStartMs} ms (${cmd.mode}${cmd.limits ? ', cgroup limits' : ''}${network ? '' : ', no network'})`);
      return this;
    } catch (e) {
      this.lastError = e.message;
      console.error(`[plugins] ${this.spec.name}: start failed: ${e.message}`);
      await this._kill();
      this._recordCrash();
      throw Object.assign(new Error(`plugin ${this.spec.name} could not start: ${e.message}`), { status: 503 });
    }
  }

  /** A listening Unix socket at a temporary name in the server-only socket folder; → { server, fd, tmp }. */
  async _listen() {
    const tmp = `${this.socketPath}.t`;   // the pid is already in the name
    for (const f of [tmp, this.socketPath]) { try { fs.unlinkSync(f); } catch {} }
    const server = net.createServer();
    server.on('connection', (c) => c.destroy());   // the server itself never answers on it
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(tmp, resolve); });
    fs.chmodSync(tmp, 0o600);
    return { server, fd: server._handle.fd, tmp };
  }

  async _resync(pgEnv) {
    if (!this.spec.capabilities.has('sql') || !this.pgEnvs.includes(pgEnv)) return;
    const { getDb } = require('../../db');
    await PG.syncGrants(getDb(pgEnv), this.spec.name, { reads: this.spec.sourcesRead });
  }

  _recordCrash() {
    const now = Date.now();
    this.crashes = this.crashes.filter(t => t > now - CRASH_WINDOW).concat(now);
    if (this.crashes.length > CRASH_LIMIT) {
      this.state = 'failed';
      console.error(`[plugins] ${this.spec.name}: more than ${CRASH_LIMIT} crashes in a minute; not restarting it`);
      return;
    }
    this.state = 'stopped';
    this.backoff = this.backoff ? Math.min(BACKOFF_MAX, this.backoff * 2) : 1000;
    this.backoffUntil = now + this.backoff;
  }

  _exited(proc, code, signal) {
    if (proc !== this.proc) return;
    this.proc = null;
    this.channel = null;
    clearTimeout(this.idleTimer);
    if (this.stopping || this.state === 'starting') { if (this.state !== 'failed' && this.stopping) this.state = 'stopped'; return; }
    this.lastError = this.violation ? `${this.violation} (stopped)` : `exited (${signal || `code ${code}`})`;
    this.violation = null;
    console.error(`[plugins] ${this.spec.name}: ${this.lastError}`);
    this._recordCrash();
  }

  _armIdle() {
    clearTimeout(this.idleTimer);
    if (this.inflight > 0 || this.state !== 'ready') return;
    this.idleTimer = setTimeout(() => { if (this.inflight === 0) this.stop().catch(() => {}); }, IDLE_MS());
    this.idleTimer.unref?.();
  }

  /** Runs `fn(this)` with the process started and counted as busy. */
  async use(fn) {
    await this.ensure();
    this.inflight++;
    clearTimeout(this.idleTimer);
    try { return await fn(this); } finally { this.inflight--; this._armIdle(); }
  }

  call(method, args, opts) { return this.use(() => this.channel.call(method, args, opts)); }

  async _kill() {
    const proc = this.proc;
    if (!proc) return;
    this.stopping = true;
    await new Promise((resolve) => {
      const t1 = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 3000);
      proc.once('exit', () => { clearTimeout(t1); resolve(); });
      try { proc.kill('SIGTERM'); } catch { resolve(); }
    });
  }

  async stop() {
    clearTimeout(this.idleTimer);
    if (!this.proc) { if (this.state !== 'failed') this.state = 'stopped'; return; }
    this.stopping = true;
    try { await this.channel?.call('stop', [], { timeout: 5000 }); } catch {}
    await this._kill();
    if (this.state !== 'failed') this.state = 'stopped';
    const { getDb } = require('../../db');
    for (const pgEnv of this.pgEnvs) await PG.terminateSessions(getDb(pgEnv), this.spec.name).catch(() => {});
    console.log(`[plugins] ${this.spec.name}: stopped`);
  }

  reset() { this.crashes = []; this.backoffUntil = 0; this.backoff = 0; if (this.state === 'failed') this.state = 'stopped'; this.lastError = null; }
}

const running = new Map();   // name → IsolatedPlugin
const get = (name) => running.get(name) || null;
const list = () => [...running.values()].map(p => p.status());
async function stopAll() { for (const p of running.values()) await p.stop().catch(() => {}); }

let watchdog = null;
function startWatchdog() {
  if (watchdog || !pgEnvsForPlugins().length) return;
  const { getDb } = require('../../db');
  const maxMs = Number(process.env.DMS_PLUGIN_QUERY_MAX_MS) || 120000;
  watchdog = setInterval(async () => {
    for (const pgEnv of pgEnvsForPlugins()) {
      try { const n = await PG.watchdogPass(getDb(pgEnv), { maxMs }); if (n) console.warn(`[plugins] watchdog: stopped ${n} plugin queries on ${pgEnv}`); } catch {}
    }
  }, 10000);
  watchdog.unref();
}

module.exports = { IsolatedPlugin, running, get, list, stopAll, startWatchdog, pgEnvsForPlugins };
