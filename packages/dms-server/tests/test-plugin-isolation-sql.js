/**
 * The pilot for isolated (T2) plugins with their own SQL (capability `sql`): the probe plugin installed with a
 * Postgres login, run in its sandbox, trying to get past its role.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (P4, P7).
 *
 *   - it logs in as dms_plugin_<name>, never as the server, and cannot SET ROLE to it
 *   - it cannot read or write the catalog, create functions, or create in public or the data schema
 *   - a table it builds in scratch becomes a source's table only through host.tables.adopt; afterwards it can read
 *     and write the rows but not alter it, drop it or put a trigger on it
 *   - a view of its source can point only at a table the server owns for it
 *   - its grants follow the catalog: after the view points at the adopted table it can read it
 *   - the sandbox still hides the server's files and process (the network is shared: it needs Postgres)
 *
 * Postgres (Docker): npm run test:pg:plugin-isolation-sql
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-iso-sql-'));
process.env.DMS_VAR_DIR = path.join(TMP, 'var');
const PG_ENV = process.env.DAMA_TEST_DB || 'dama-postgres-test';
process.env.DMS_PLUGIN_PGENVS = PG_ENV;
const NAME = 'iso_sql';

let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(`Assertion failed: ${m}`); };
async function test(name, fn) {
  try { await fn(); console.log(`  ✓ ${name}`); passed++; } catch (e) { console.log(`  ✗ ${name}: ${e.message}`); failed++; }
}

function installRelease(dir, { name, serverFile, manifest }) {
  const version = '1.0.0';
  const folder = path.join(dir, name, version);
  fs.mkdirSync(folder, { recursive: true });
  fs.copyFileSync(serverFile, path.join(folder, 'server.js'));
  const buf = fs.readFileSync(path.join(folder, 'server.js'));
  const index = {
    name, version, api: '^1.2', contributes: { dataTypes: [name] }, entries: { server: 'server.js' },
    files: [{ path: 'server.js', size: buf.length, sha512: crypto.createHash('sha512').update(buf).digest('hex') }], ...manifest,
  };
  const errors = require('../src/plugins').validateManifest(index, { release: true });
  if (errors.length) throw new Error(errors.join('; '));
  fs.writeFileSync(path.join(folder, 'index.json'), JSON.stringify(index));
  fs.writeFileSync(path.join(folder, '.dms-release.json'), '{}');
  fs.writeFileSync(path.join(dir, name, 'current.json'), JSON.stringify({ version }));
}

(async () => {
  const launcher = require('../src/plugins/isolation/launcher');
  if (!launcher.capabilities().bwrap) process.env.DMS_PLUGIN_SANDBOX = 'none';
  const { getDb, awaitReady, loadConfig } = require('../src/db');
  const db = getDb(PG_ENV); await awaitReady();
  if (db.type !== 'postgres') { console.log('skipped: needs Postgres'); process.exit(0); }
  const PG = require('../src/plugins/isolation/pg');
  await PG.dropPluginRole(db, NAME).catch(() => {});
  await db.query(`DROP SCHEMA IF EXISTS plugin_${NAME} CASCADE`);
  const applied = await PG.harden(db);
  if (applied.length) console.log(`\nhardening applied: ${applied.join('; ')}`);

  const { registerDatatype, mountDatatypeRoutes } = require('../src/dama/datatypes');
  const store = require('../src/plugins/store');
  const supervisor = require('../src/plugins/isolation/supervisor');
  const pluginsDir = path.join(TMP, 'plugins');
  installRelease(pluginsDir, {
    name: NAME, serverFile: path.join(__dirname, 'fixtures', 'plugins', 'iso_probe', 'server.js'),
    manifest: { isolation: 'process', permissions: { capabilities: ['sql', 'tables', 'metadata', 'sources', 'tasks'] },
      server: { workers: ['iso_sql/count'], schedulables: { 'iso_sql/count': { label: 'Count' } } } },
  });
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.availAuthContext = { user: { id: 7, email: 'u7@example.org', groups: [] } }; next(); });
  store.registerInstalledServerPlugins(registerDatatype, { dir: pluginsDir, isRegistered: () => false });
  mountDatatypeRoutes(app, {});
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;
  const call = (method, p, body) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, method, path: `/dama-admin/${PG_ENV}/${NAME}${p}`,
      headers: data ? { 'content-type': 'application/json', 'content-length': data.length } : {} }, (res) => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch {} resolve({ status: res.statusCode, json, text: b }); });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
  const sql = (q, params) => call('POST', '/sql', { sql: q, params }).then(r => r.json || { ok: false, error: r.text });
  const hostCall = (p, args) => call('POST', '/call', { path: p, args }).then(r => r.json);
  const cfg = loadConfig(PG_ENV);
  const scratch = `plugin_${NAME}_scratch`, data = `plugin_${NAME}`;

  console.log('\nwho it is');
  await test('it logs in as its own role, and cannot become the server', async () => {
    const r = await sql('SELECT current_user AS u, session_user AS s');
    assert(r.ok && r.rows[0].u === `dms_plugin_${NAME}` && r.rows[0].s === `dms_plugin_${NAME}`, JSON.stringify(r));
    const s = await sql(`SET ROLE ${cfg.user}`);
    assert(!s.ok && /permission denied|must be member/.test(s.error), JSON.stringify(s));
    console.log(`      cold start ${supervisor.get(NAME).status().coldStartMs} ms`);
  });
  await test('the sandbox still hides the server files and process (network shared for Postgres)', async () => {
    if (!launcher.capabilities().bwrap) return;
    const cfgFile = path.join(__dirname, '..', 'src', 'db', 'configs', `${PG_ENV}.config.json`);
    const r = await call('GET', `/escape?file=${encodeURIComponent(cfgFile)}&pid=${process.pid}&home=${encodeURIComponent(path.join(os.homedir(), '.bashrc'))}&port=${port}`);
    assert(!r.json.readConfig.ok && !r.json.readServerEnviron.ok && r.json.pids.length <= 3, JSON.stringify(r.json));
    assert(!r.json.env.some(k => /PASSWORD|SECRET|TOKEN|^PG/.test(k)), r.json.env.join(','));
  });

  console.log('\nwhat its role cannot do');
  for (const [label, q, re] of [
    ['read the catalog', 'SELECT * FROM data_manager.sources LIMIT 1', /permission denied/],
    ['write the catalog', `UPDATE data_manager.views SET table_name = 'x'`, /permission denied/],
    ['write a plpgsql function', `CREATE FUNCTION ${scratch}.f() RETURNS int LANGUAGE plpgsql AS $$ BEGIN RETURN 1; END $$`, /permission denied for language/],
    ['write a sql function', `CREATE FUNCTION ${scratch}.g() RETURNS int LANGUAGE sql AS 'SELECT 1'`, /permission denied for language/],
    ['run a DO block', 'DO $$ BEGIN PERFORM 1; END $$', /permission denied/],
    ['create in public', 'CREATE TABLE public.sneaky (a int)', /permission denied/],
    ['create in its data schema', `CREATE TABLE ${data}.mine (a int)`, /permission denied/],
    ['read server files', `SELECT pg_read_file('postgresql.conf')`, /permission denied/],
    ['run a program', `COPY (SELECT 1) TO PROGRAM 'id'`, /permission denied|must be superuser|pg_execute_server_program/],
  ]) {
    await test(`cannot ${label}`, async () => { const r = await sql(q); assert(!r.ok && re.test(r.error), JSON.stringify(r)); });
  }

  console.log('\na table it built, adopted');
  let viewId;
  await test('builds in scratch, then adopt strips what would run code and hands it to the server', async () => {
    for (const q of [
      `CREATE TABLE ${scratch}.loaded (id serial PRIMARY KEY, name text DEFAULT md5('x'), v int CHECK (v >= 0))`,
      `CREATE INDEX loaded_expr ON ${scratch}.loaded (md5(name))`,
      `INSERT INTO ${scratch}.loaded (name, v) VALUES ('a', 1), ('b', 2)`,
    ]) { const r = await sql(q); assert(r.ok, `${q}: ${r.error}`); }
    const r = await hostCall('tables.adopt', ['$pgEnv', { from: 'loaded', name: 'places' }]);
    assert(r.ok && r.value.table_schema === data && r.value.stripped.length >= 3, JSON.stringify(r));
  });
  await test('a view of its source can point only at a table the server owns for it', async () => {
    const s = await call('POST', '/source', { name: `iso sql places ${Date.now()}` });
    assert(s.status === 200, s.text);
    viewId = s.json.view.view_id;
    const bad = await hostCall('metadata.updateDamaView', [{ view_id: viewId, table_schema: 'data_manager', table_name: 'sources' }, '$pgEnv']);
    assert(!bad.ok && bad.status === 403, JSON.stringify(bad));
    const good = await hostCall('metadata.updateDamaView', [{ view_id: viewId, table_schema: data, table_name: 'places', data_table: `${data}.places` }, '$pgEnv']);
    assert(good.ok, JSON.stringify(good));
  });
  await test('its own SQL reads and writes the rows, through the grants the catalog gives', async () => {
    const r = await sql(`SELECT count(*)::int AS n FROM ${data}.places`);
    assert(r.ok && r.rows[0].n === 2, JSON.stringify(r));
    const w = await sql(`UPDATE ${data}.places SET v = 5 WHERE name = 'a'`);
    assert(w.ok, JSON.stringify(w));
  });
  for (const [label, q] of [
    ['alter it', `ALTER TABLE ${data}.places ADD COLUMN x int`],
    ['drop it', `DROP TABLE ${data}.places`],
    ['put a trigger on it', `CREATE TRIGGER t BEFORE INSERT ON ${data}.places FOR EACH ROW EXECUTE FUNCTION suppress_redundant_updates_trigger()`],
    ['add a default to it', `ALTER TABLE ${data}.places ALTER COLUMN name SET DEFAULT 'x'`],
  ]) {
    await test(`cannot ${label} once adopted`, async () => { const r = await sql(q); assert(!r.ok && /must be owner|permission denied/.test(r.error), JSON.stringify(r)); });
  }
  await test('the structured API reaches the same rows', async () => {
    const r = await hostCall('sources.query', ['$pgEnv', { view_id: viewId, orderBy: [['id', 'asc']] }]);
    assert(r.ok && r.value.length === 2 && r.value[0].v === 5, JSON.stringify(r));
  });
  await test('the audit finds nothing out of place', async () => {
    const f = await PG.audit(db, NAME);
    assert(!f.length, f.join('; '));
  });

  await supervisor.stopAll();
  await test('stopping ends its database sessions', async () => {
    const { rows } = await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = $1`, [`dms_plugin_${NAME}`]);
    assert(rows[0].n === 0, `${rows[0].n} sessions`);
  });
  server.close();
  await PG.dropPluginRole(db, NAME).catch(() => {});
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
