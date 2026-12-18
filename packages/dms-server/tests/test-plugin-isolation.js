/**
 * Isolated (T2) plugins end to end: src/plugins/isolation (supervisor, launcher, child, proxy, host handlers).
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (P2, P3, P5, P6, P7).
 *
 * Installs the probe plugin (tests/fixtures/plugins/iso_probe) as an isolated release in a temp plugins folder,
 * registers it the way the server does at boot (store.registerInstalledServerPlugins) and calls it over HTTP:
 *   - escape attempts from inside the sandbox: the server's config file, /proc/<server pid>/environ, the user's home,
 *     the network, the environment it was given
 *   - the proxy: cookies and Authorization never reach the plugin, a caller cannot forge the user header, HTML is
 *     refused, answers carry nosniff and a sandboxing CSP, the body cap
 *   - the host: only declared members exist; catalog writes are stamped and limited to its own sources; the
 *     structured source API (own writes, declared reads, filters required)
 *   - workers and schedule hooks run in the plugin's process; an undeclared worker stops the plugin from starting
 *   - lifecycle: crash → backoff → restart, idle stop → cold start
 * Runs under bubblewrap when it is installed (the default), else DMS_PLUGIN_SANDBOX=none (not a boundary; the
 * escape checks that depend on the sandbox are then skipped). SQLite: dama-sqlite-test.
 */
process.env.DMS_PLUGIN_IDLE_MS = process.env.DMS_PLUGIN_IDLE_MS || '60000';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-iso-'));
process.env.DMS_VAR_DIR = path.join(TMP, 'var');
const PG_ENV = process.env.DAMA_TEST_DB || 'dama-sqlite-test';

let passed = 0, failed = 0, skipped = 0;
const assert = (c, m) => { if (!c) throw new Error(`Assertion failed: ${m}`); };
async function test(name, fn) {
  try { const r = await fn(); if (r === 'skip') { console.log(`  - ${name} (skipped)`); skipped++; } else { console.log(`  ✓ ${name}`); passed++; } }
  catch (e) { console.log(`  ✗ ${name}: ${e.message}`); failed++; }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** Writes a release folder the way the installer leaves one: files, index.json with digests, the marker, current.json. */
function installRelease(dir, { name, version = '1.0.0', serverFile, manifest }) {
  const folder = path.join(dir, name, version);
  fs.mkdirSync(folder, { recursive: true });
  fs.copyFileSync(serverFile, path.join(folder, 'server.js'));
  const buf = fs.readFileSync(path.join(folder, 'server.js'));
  const index = {
    name, version, api: '^1.2', contributes: { dataTypes: [name] }, entries: { server: 'server.js' },
    files: [{ path: 'server.js', size: buf.length, sha512: crypto.createHash('sha512').update(buf).digest('hex') }],
    ...manifest,
  };
  const errors = require('../src/plugins').validateManifest(index, { release: true });
  if (errors.length) throw new Error(`fixture manifest: ${errors.join('; ')}`);
  fs.writeFileSync(path.join(folder, 'index.json'), JSON.stringify(index));
  fs.writeFileSync(path.join(folder, '.dms-release.json'), '{}');
  fs.writeFileSync(path.join(dir, name, 'current.json'), JSON.stringify({ version }));
}

(async () => {
  const launcher = require('../src/plugins/isolation/launcher');
  const sandboxed = launcher.capabilities().bwrap;
  if (!sandboxed) process.env.DMS_PLUGIN_SANDBOX = 'none';
  console.log(`\nsandbox: ${sandboxed ? `bubblewrap${launcher.capabilities().systemdScope ? ' + systemd scope limits' : ''}` : 'none (escape checks skipped)'}`);

  const { getDb, awaitReady } = require('../src/db');
  const db = getDb(PG_ENV); await awaitReady();
  const M = require('../src/dama/upload/metadata');
  const tasks = require('../src/dama/tasks');
  const { registerDatatype, mountDatatypeRoutes, getDatatypes, getSchedulables } = require('../src/dama/datatypes');
  const store = require('../src/plugins/store');
  const supervisor = require('../src/plugins/isolation/supervisor');

  const pluginsDir = path.join(TMP, 'plugins');
  const fixture = path.join(__dirname, 'fixtures', 'plugins', 'iso_probe', 'server.js');
  installRelease(pluginsDir, {
    name: 'iso_probe', serverFile: fixture,
    manifest: {
      isolation: 'process',
      permissions: { capabilities: ['metadata', 'sources', 'tasks'], sourcesRead: ['iso declared'] },
      server: { workers: ['iso_probe/count'], schedulables: { 'iso_probe/count': { label: 'Count' } } },
      resources: { memoryMb: 192 },
    },
  });
  // the same code, but its manifest leaves out the worker it registers
  installRelease(pluginsDir, {
    name: 'iso_bad', serverFile: fixture,
    manifest: { isolation: 'process', permissions: { capabilities: ['metadata'] }, server: {} },
  });

  const express = require('express');
  const app = express();
  app.use(express.json({ limit: '500mb' }));
  app.use((req, res, next) => {   // the server's auth middleware, stubbed: a test header names the user
    const id = req.headers['x-test-user'];
    req.availAuthContext = { user: id ? { id: +id, email: `u${id}@example.org`, groups: ['g'], token: 'SECRET-TOKEN' } : null };
    next();
  });
  const done = store.registerInstalledServerPlugins(registerDatatype, { dir: pluginsDir, isRegistered: () => false });
  mountDatatypeRoutes(app, {});
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  const call = (method, p, { body, headers = {}, user = 7 } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, method, path: `/dama-admin/${PG_ENV}${p}`, headers: {
      ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}),
      ...(user ? { 'x-test-user': String(user) } : {}), ...headers,
    } }, (res) => {
      let b = ''; res.on('data', c => { b += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch {} resolve({ status: res.statusCode, headers: res.headers, json, text: b }); });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });

  console.log('\nregistration');
  await test('both isolated plugins register from their manifests, without loading their code', async () => {
    assert(done.includes('iso_probe') && done.includes('iso_bad'), done.join(','));
    assert(!require.cache[path.join(pluginsDir, 'iso_probe', '1.0.0', 'server.js')], 'server never required it');
    assert(supervisor.get('iso_probe').state === 'stopped', 'not started until used');
  });

  console.log('\nthe sandbox');
  let firstPid = null;
  await test('the first request starts the process; the host has only the declared members', async () => {
    const r = await call('GET', '/iso_probe/hello', { headers: { cookie: 'session=abc', authorization: 'Bearer XYZ' } });
    assert(r.status === 200, `${r.status} ${r.text}`);
    assert(r.json.user === 7, `user ${r.json.user}`);
    assert(r.json.sawCookie === false && r.json.sawAuthorization === false, 'credentials stripped');
    assert(JSON.stringify(r.json.hostMembers) === JSON.stringify(['apiVersion', 'auth', 'isolated', 'log', 'metadata', 'plugin', 'sources', 'tasks']), r.json.hostMembers.join(','));
    assert(r.headers['x-content-type-options'] === 'nosniff' && /sandbox/.test(r.headers['content-security-policy']), 'response headers');
    firstPid = r.json.pid;
    const st = supervisor.get('iso_probe').status();
    console.log(`      cold start ${st.coldStartMs} ms`);
  });
  await test("cannot read the server's config, its /proc environ or the user's home, or reach the network", async () => {
    if (!sandboxed) return 'skip';
    const cfg = path.join(__dirname, '..', 'src', 'db', 'configs', 'dms-sqlite-test.config.json');
    const home = ['.bashrc', '.profile', '.gitconfig'].map(f => path.join(os.homedir(), f)).find(f => fs.existsSync(f));
    const r = await call('GET', `/iso_probe/escape?file=${encodeURIComponent(cfg)}&pid=${process.pid}&home=${encodeURIComponent(home || '/root/.bashrc')}&port=${port}`);
    assert(r.status === 200, r.text);
    const e = r.json;
    assert(fs.existsSync(cfg) && !e.readConfig.ok, `config readable: ${JSON.stringify(e.readConfig)}`);
    assert(!e.readServerEnviron.ok, `server environ readable: ${JSON.stringify(e.readServerEnviron)}`);
    assert(e.pids.length <= 3, `sees ${e.pids.length} processes: ${e.pids.join(',')}`);
    assert(!e.readHomeFile.ok, `home readable: ${JSON.stringify(e.readHomeFile)}`);
    assert(!e.network.ok, `network reachable: ${JSON.stringify(e.network)}`);
    assert(!e.env.some(k => /SECRET|TOKEN|PASSWORD|DMS_|DAMA_|PG/.test(k)), `env: ${e.env.join(',')}`);
  });
  await test('a caller cannot forge the user header', async () => {
    const r = await call('GET', '/iso_probe/hello', { user: null, headers: { 'x-dms-plugin-user': JSON.stringify({ id: 1 }), 'x-dms-plugin-secret': 'guess' } });
    assert(r.status === 200 && r.json.user === null, `${r.status} user=${r.json?.user}`);
  });
  await test('the plugin socket refuses requests without the secret', async () => {
    const sock = supervisor.get('iso_probe').socketPath;
    const st = fs.statSync(sock);
    assert((st.mode & 0o077) === 0, `socket mode ${(st.mode & 0o777).toString(8)}`);
    const r = await new Promise((resolve) => http.get({ socketPath: sock, path: `/dama-admin/${PG_ENV}/iso_probe/hello` }, (x) => { x.resume(); resolve(x.statusCode); }));
    assert(r === 403, `status ${r}`);
  });
  await test('HTML from the plugin is refused (not accepted as active content)', async () => {
    const r = await call('GET', '/iso_probe/html');
    assert(r.status === 502 && !/script/.test(r.text), `${r.status} ${r.text}`);
  });
  await test('a JSON body crosses; one over the cap is refused', async () => {
    const r = await call('POST', '/iso_probe/echo', { body: { a: [1, 2], b: 'x' } });
    assert(r.status === 200 && r.json.body.b === 'x' && r.json.body.a.length === 2, r.text);
    process.env.DMS_PLUGIN_MAX_BODY_MB = '1';
    const big = await call('POST', '/iso_probe/echo', { body: { s: 'x'.repeat(1.5 * 1024 * 1024) } });
    delete process.env.DMS_PLUGIN_MAX_BODY_MB;
    assert(big.status === 413, `big body ${big.status}`);
  });
  await test('a write without a signed-in user is refused before it reaches the plugin', async () => {
    const r = await call('POST', '/iso_probe/echo', { body: {}, user: null });
    assert(r.status === 401 || r.status === 403, `${r.status}`);
  });

  console.log('\nthe catalog and the source API');
  let own;
  const viewTable = async (viewId, table) => {
    await db.query(`CREATE TABLE IF NOT EXISTS ${table} (id integer primary key, name text)`);
    await M.updateDamaView({ view_id: viewId, table_name: table, data_table: table }, PG_ENV);
  };
  await test('a source the plugin creates is stamped as its own', async () => {
    const r = await call('POST', '/iso_probe/source', { body: { name: `iso own ${Date.now()}` } });
    assert(r.status === 200, r.text);
    own = r.json;
    const S = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
    const { rows: [s] } = await db.query(`SELECT metadata FROM ${S} WHERE source_id = $1`, [own.source.source_id]);
    const md = typeof s.metadata === 'string' ? JSON.parse(s.metadata) : s.metadata;
    assert(md.dms_plugin === 'iso_probe' && md.a === 1, JSON.stringify(md));
  });
  await test('it cannot remove its stamp, or change a source that is not its own', async () => {
    const r1 = await call('POST', '/iso_probe/call', { body: { path: 'metadata.mergeDamaSourceMetadata', args: [{ source_id: own.source.source_id, patch: { dms_plugin: 'x' } }, '$pgEnv'] } });
    assert(!r1.json.ok && r1.json.status === 403, JSON.stringify(r1.json));
    const other = await M.createDamaSource({ name: `iso stranger ${Date.now()}`, type: 't' }, PG_ENV);
    const r2 = await call('POST', '/iso_probe/call', { body: { path: 'metadata.mergeDamaSourceMetadata', args: [{ source_id: other.source_id, patch: { x: 1 } }, '$pgEnv'] } });
    assert(!r2.json.ok && r2.json.status === 403, JSON.stringify(r2.json));
    const r3 = await call('POST', '/iso_probe/call', { body: { path: 'metadata.createDamaView', args: [{ source_id: other.source_id }, '$pgEnv'] } });
    assert(!r3.json.ok && r3.json.status === 403, JSON.stringify(r3.json));
  });
  await test('rows of its own source: insert, query, update and delete need a filter', async () => {
    const table = `iso_rows_${Date.now()}`;
    await viewTable(own.view.view_id, table);
    const vid = own.view.view_id;
    const ins = await call('POST', '/iso_probe/call', { body: { path: 'sources.insert', args: ['$pgEnv', { view_id: vid, rows: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }] }] } });
    assert(ins.json.ok && ins.json.value.inserted === 2, JSON.stringify(ins.json));
    const q = await call('POST', '/iso_probe/call', { body: { path: 'sources.query', args: ['$pgEnv', { view_id: vid, filter: { name: ['a', 'b'] }, orderBy: [['id', 'desc']] }] } });
    assert(q.json.ok && q.json.value.length === 2 && q.json.value[0].id === 2, JSON.stringify(q.json));
    const bad = await call('POST', '/iso_probe/call', { body: { path: 'sources.query', args: ['$pgEnv', { view_id: vid, filter: { 'name; DROP TABLE x': 1 } }] } });
    assert(!bad.json.ok && /no column/.test(bad.json.error), JSON.stringify(bad.json));
    const up0 = await call('POST', '/iso_probe/call', { body: { path: 'sources.update', args: ['$pgEnv', { view_id: vid, set: { name: 'z' } }] } });
    assert(!up0.json.ok && /filter is required/.test(up0.json.error), JSON.stringify(up0.json));
    const up = await call('POST', '/iso_probe/call', { body: { path: 'sources.update', args: ['$pgEnv', { view_id: vid, set: { name: 'z' }, filter: { id: 1 } }] } });
    assert(up.json.ok && up.json.value.updated === 1, JSON.stringify(up.json));
    const del = await call('POST', '/iso_probe/call', { body: { path: 'sources.delete', args: ['$pgEnv', { view_id: vid, filter: { id: 2 } }] } });
    assert(del.json.ok && del.json.value.deleted === 1, JSON.stringify(del.json));
  });
  await test('another source: read only when declared, never written', async () => {
    const S = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
    const { rows: [found] } = await db.query(`SELECT source_id FROM ${S} WHERE name = 'iso declared'`);
    const declared = found || await M.createDamaSource({ name: 'iso declared', type: 't' }, PG_ENV);
    const undeclared = await M.createDamaSource({ name: `iso undeclared ${Date.now()}`, type: 't' }, PG_ENV);
    const dv = await M.createDamaView({ source_id: (declared || undeclared).source_id }, PG_ENV);
    const uv = await M.createDamaView({ source_id: undeclared.source_id }, PG_ENV);
    const t1 = `iso_decl_${Date.now()}`, t2 = `iso_undecl_${Date.now()}`;
    await viewTable(dv.view_id, t1); await viewTable(uv.view_id, t2);
    if (declared) {
      const r = await call('POST', '/iso_probe/call', { body: { path: 'sources.query', args: ['$pgEnv', { view_id: dv.view_id }] } });
      assert(r.json.ok, JSON.stringify(r.json));
      const w = await call('POST', '/iso_probe/call', { body: { path: 'sources.insert', args: ['$pgEnv', { view_id: dv.view_id, rows: [{ id: 1 }] }] } });
      assert(!w.json.ok && w.json.status === 403, JSON.stringify(w.json));
    }
    const r2 = await call('POST', '/iso_probe/call', { body: { path: 'sources.query', args: ['$pgEnv', { view_id: uv.view_id }] } });
    assert(!r2.json.ok && /has not declared/.test(r2.json.error), JSON.stringify(r2.json));
  });

  await test('SQLite: tables.create makes the plugin a table it can set as its view\'s and write (stage4-app-platform-gaps.md)', async () => {
    if (db.type === 'postgres') return 'skip';
    const { createHostHandlers } = require('../src/plugins/isolation/hostServer');
    const { isolatedSpec } = require('../src/plugins/isolation/manifest');
    const h = createHostHandlers(isolatedSpec({ name: 'iso_probe', version: '1.0.0', api: '^1.2', entries: { server: 'server.js' }, isolation: 'process',
      permissions: { capabilities: ['metadata', 'sources', 'tables'] } }));
    const name = `kv_${Date.now()}`;
    const t = await h['tables.create'](PG_ENV, { name, columns: [{ name: 'k', type: 'text', primaryKey: true }, { name: 'v', type: 'text' }] });
    assert(t.table_name === `plugin_iso_probe__${name}`, JSON.stringify(t));
    const v = await h['metadata.createDamaView']({ source_id: own.source.source_id }, PG_ENV);
    // before its table is made, a query says so (409) instead of failing in the adapter (a logged "no such table")
    let early = null;
    try { await h['sources.query'](PG_ENV, { view_id: v.view_id, limit: 1 }); } catch (e) { early = e; }
    assert(early && early.status === 409 && /has no table yet/.test(early.message), `query before the table: ${early && early.message}`);
    await h['metadata.updateDamaView']({ view_id: v.view_id, table_schema: t.table_schema, table_name: t.table_name, data_table: `${t.table_schema}.${t.table_name}` }, PG_ENV);
    const ins = await h['sources.insert'](PG_ENV, { view_id: v.view_id, rows: [{ k: 'a', v: '1' }] });
    assert(ins.inserted === 1, JSON.stringify(ins));
    // a table it did not get from the server is refused as its view's table
    await db.query(`CREATE TABLE IF NOT EXISTS iso_foreign_${name} (id integer)`);
    let refused = null;
    try { await h['metadata.updateDamaView']({ view_id: v.view_id, table_name: `iso_foreign_${name}` }, PG_ENV); } catch (e) { refused = e; }
    assert(refused && refused.status === 403, `foreign table: ${refused && refused.message}`);
  });
  await test('storage: what a plugin writes it reads back as bytes (storage.read answers a stream)', async () => {
    const { createHostHandlers } = require('../src/plugins/isolation/hostServer');
    const { isolatedSpec } = require('../src/plugins/isolation/manifest');
    const h = createHostHandlers(isolatedSpec({ name: 'iso_probe', version: '1.0.0', api: '^1.2', entries: { server: 'server.js' }, isolation: 'process',
      permissions: { capabilities: ['storage'] } }));
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]);
    await h['storage.write']('t/pic.png', bytes.toString('base64'));
    const back = Buffer.from(await h['storage.read']('t/pic.png'), 'base64');
    assert(Buffer.compare(back, bytes) === 0, `read back ${back.toString('hex')}`);
    await h['storage.remove']('t/pic.png');
  });
  await test('a forwarded request keeps its site (dms_app), so a pgEnv source can be judged for it', async () => {
    const { recordRequest, forgetRequest, syntheticReq } = require('../src/plugins/isolation/hostServer');
    recordRequest('t-app', { plugin: 'iso_probe', user: null, host: 'x', pgEnv: PG_ENV, app: 'some_site' });
    const req = syntheticReq({ user: null, pgEnv: PG_ENV, host: 'x', app: 'some_site' });
    assert(require('../src/routes/auth/requestUser').requestApp(req) === 'some_site', JSON.stringify(req.query));
    forgetRequest('t-app');
  });

  console.log('\nworkers and schedules');
  await test('a worker runs in the plugin process; only its own workers can be queued', async () => {
    const q = await call('POST', '/iso_probe/queue', { body: { workerPath: 'iso_probe/count' } });
    assert(q.json.ok, JSON.stringify(q.json));
    const bad = await call('POST', '/iso_probe/queue', { body: { workerPath: 'other/x' } });
    assert(!bad.json.ok && /not one of/.test(bad.json.error), JSON.stringify(bad.json));
    const taskId = q.json.value.task_id ?? q.json.value;
    const task = await tasks.getTaskStatus(taskId, PG_ENV);
    const handler = getDatatypes().iso_probe.workers['iso_probe/count'];
    const out = await handler({ task: { ...task, descriptor: typeof task.descriptor === 'string' ? JSON.parse(task.descriptor) : task.descriptor }, pgEnv: PG_ENV });
    assert(out.counted === 3 && out.isolated === true, JSON.stringify(out));
    const events = await tasks.getTaskEvents(taskId, PG_ENV);
    assert(events.some(e => /counting in pid/.test(e.message)), JSON.stringify(events));
  });
  await test("a schedule's buildDescriptor runs in the plugin process", async () => {
    const d = await getSchedulables()['iso_probe/count'].buildDescriptor({ schedule: { params: { n: 5 } }, pgEnv: PG_ENV });
    assert(d.workerPath === 'iso_probe/count' && d.n === 5, JSON.stringify(d));
  });
  await test('a plugin that registers an undeclared worker does not start', async () => {
    const r = await call('GET', '/iso_bad/hello');
    assert(r.status === 503 && /does not declare/.test(r.json.error), `${r.status} ${r.text}`);
  });

  // ── regressions from the security review (2026-12-14); each replays a reproduced attack ──
  console.log('\nsecurity review regressions');
  const { validateManifest, releasePermissions } = require('../src/plugins');
  await test('finding 4: workers outside its own name, or a data type not its name, are refused', async () => {
    const base = { name: 'iso_x', version: '1.0.0', api: '^1.2', entries: { server: 'server.js' }, files: [], isolation: 'process', permissions: { capabilities: ['tasks'] } };
    const e1 = validateManifest({ ...base, server: { workers: ['victim/load'] } }, { release: true });
    assert(e1.some(e => /must start with "iso_x\/"/.test(e)), e1.join('; '));
    const e2 = validateManifest({ ...base, server: { dataType: 'now_playing' } }, { release: true });
    assert(e2.some(e => /its own name/.test(e)), e2.join('; '));
    const { registerIsolatedPlugin } = require('../src/plugins/isolation/register');
    registerDatatype('iso_victim', { workers: { 'iso_victim/load': async () => 'mine' } });
    let threw = null;
    try {
      registerIsolatedPlugin(registerDatatype, { index: { ...base, name: 'iso_victim', server: { workers: ['iso_victim/load'] } }, releaseDir: TMP, entry: fixture, apiVersion: '1.2.0' });
    } catch (e) { threw = e; }
    assert(threw && /claims data type iso_victim/.test(threw.message), threw?.message);
  });
  await test('finding 5: a pgEnv that is a path is refused, by the host and by the config loader', async () => {
    const r = await call('POST', '/iso_probe/call', { body: { path: 'metadata.listOwnSources', args: ['../../../../tmp/x'] } });
    assert(!r.json.ok && r.json.status === 404, JSON.stringify(r.json));
    let threw = null;
    try { require('../src/db/config').loadConfig('../../../tmp/x'); } catch (e) { threw = e; }
    assert(threw && /not a config name/.test(threw.message), threw?.message);
  });
  await test('finding 6: dropping isolation, or widening workers or long routes, asks for consent again', async () => {
    const v1 = { entries: { server: 's.js' }, isolation: 'process', permissions: { capabilities: ['tasks'] }, server: { workers: ['p/a'] } };
    const diff = (a, b) => releasePermissions(b).filter(p => !releasePermissions(a).includes(p));
    assert(diff(v1, { ...v1, isolation: undefined }).includes('server:in-process'), 'in-process');
    assert(diff(v1, { ...v1, server: { workers: ['p/a', 'p/b'] } }).includes('workers:p/b'), 'workers');
    assert(diff(v1, { ...v1, server: { ...v1.server, longRoutes: ['POST /up'] } }).includes('longRoutes:POST /up'), 'longRoutes');
  });
  await test('finding 7: the folder holding the server\'s socket for it is not visible inside the sandbox', async () => {
    if (!sandboxed) return 'skip';
    const sock = supervisor.get('iso_probe').socketPath;
    const r = await call('GET', `/iso_probe/stat?file=${encodeURIComponent(sock)}`);
    assert(r.json.exists === false, JSON.stringify(r.json));
    assert(fs.lstatSync(sock).isSocket(), 'the server still reaches it');
  });
  await test('finding 8: only allowed response headers reach the caller; a missing content type is not sniffable', async () => {
    const r = await call('GET', '/iso_probe/headers');
    for (const h of ['clear-site-data', 'refresh', 'link', 'location']) assert(!(h in r.headers), `${h}: ${r.headers[h]}`);
    assert(r.headers['cache-control'] === 'private' && r.headers['x-total-count'] === '3', JSON.stringify(r.headers));
    const n = await call('GET', '/iso_probe/nocontenttype');
    assert(n.headers['content-type'] === 'application/octet-stream' && n.headers['x-content-type-options'] === 'nosniff', JSON.stringify(n.headers));
  });
  await test('finding 3: a malformed frame on the channel stops the plugin, not the server', async () => {
    const before = process.memoryUsage().heapUsed;
    await call('GET', '/iso_probe/flood').catch(() => {});
    await sleep(500);
    const sup = supervisor.get('iso_probe');
    assert(/broke the channel/.test(sup.lastError || ''), `lastError: ${sup.lastError}`);
    assert(process.memoryUsage().heapUsed - before < 50 * 1024 * 1024, 'the server did not buffer it');
    sup.reset(); await sup.stop();
  });
  await test('finding 9: a plugin cannot hold more than its share of host calls at once', async () => {
    const { createChannel } = require('../src/plugins/isolation/rpc');
    const EventEmitter = require('events');
    const ep = new EventEmitter(); const sent = [];
    Object.defineProperty(ep, 'connected', { value: true }); ep.send = (m) => sent.push(m);
    let release; const gate = new Promise(r => { release = r; });
    createChannel(ep, { handlers: { slow: () => gate }, maxInFlight: 2 });
    for (let i = 1; i <= 3; i++) ep.emit('message', { t: 'call', id: i, method: 'slow', args: [] });
    ep.emit('message', { t: 'call', id: 9, method: 'constructor', args: [] });
    await sleep(10);
    assert(sent.some(m => m.id === 3 && m.error?.status === 429), JSON.stringify(sent));
    assert(sent.some(m => m.id === 9 && m.error?.status === 404), 'constructor is not a call');
    release();
  });

  console.log('\nlifecycle');
  await test('after a crash it waits, then starts again', async () => {
    await call('GET', '/iso_probe/crash');
    await sleep(300);
    const during = await call('GET', '/iso_probe/hello');
    assert(during.status === 503 && /restarting/.test(during.json.error), `${during.status} ${during.text}`);
    await sleep(1200);
    const after = await call('GET', '/iso_probe/hello');
    assert(after.status === 200, `${after.status} ${after.text}`);
    assert(after.json.pid !== undefined, 'answers');
  });
  await test('more than five crashes in a minute and it is given up on', async () => {
    const sup = supervisor.get('iso_probe');
    for (let i = 0; i < 6; i++) sup._recordCrash();
    assert(sup.state === 'failed', sup.state);
    const r = await call('GET', '/iso_probe/hello');
    assert(r.status === 503 && /repeated crashes/.test(r.json.error), r.text);
    sup.reset();
    await sup.stop();
  });
  await test('idle: stopped after the idle time, started again by the next request', async () => {
    process.env.DMS_PLUGIN_IDLE_MS = '800';
    const r1 = await call('GET', '/iso_probe/hello');
    assert(r1.status === 200, r1.text);
    await sleep(1500);
    assert(supervisor.get('iso_probe').state === 'stopped', supervisor.get('iso_probe').state);
    const r2 = await call('GET', '/iso_probe/hello');
    assert(r2.status === 200, r2.text);
    console.log(`      cold start after idle ${supervisor.get('iso_probe').status().coldStartMs} ms`);
  });

  await supervisor.stopAll();
  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
