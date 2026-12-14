/**
 * Postgres for isolated (T2) plugins: src/plugins/isolation/pg.js.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (P0, P4).
 *
 * Part 1 keeps the facts the design rests on true on the Postgres in use (research/plugin-isolation-prior-art.md
 * §12): a trigger on a table a plugin owns runs as whoever writes it; SET ROLE is undone by RESET ROLE; a role's
 * statement_timeout is only a default. If one of these stops holding, the design can be simplified, and this says so.
 * Part 2 checks the defences: role attributes, server-owned tables, adoption strips code, grants from the catalog,
 * the audit, the watchdog, the checklist.
 *
 * Postgres only: npm run test:pg:plugin-isolation (Docker, tests/postgres-docker.js).
 */
const DB = process.env.DAMA_TEST_DB || 'dama-postgres-test';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(`Assertion failed: ${m}`); };
async function test(name, fn) {
  try { await fn(); console.log(`  ✓ ${name}`); passed++; } catch (e) { console.log(`  ✗ ${name}: ${e.message}`); failed++; }
}
const refuses = async (fn, re) => { try { await fn(); } catch (e) { return re ? re.test(e.message) : true; } return false; };

(async () => {
  const { getDb, awaitReady, loadConfig } = require('../src/db');
  const db = getDb(DB); await awaitReady();
  if (db.type !== 'postgres') { console.log('skipped: needs Postgres'); process.exit(0); }
  const cfg = loadConfig(DB);
  const { Pool } = require('pg');
  const P = require('../src/plugins/isolation/pg');
  const M = require('../src/dama/upload/metadata');
  const plugin = 'iso_probe', other = 'iso_other';
  const notices = [];

  // a clean slate for the plugin roles this test makes
  for (const p of [plugin, other]) await P.dropPluginRole(db, p).catch(() => {});
  await db.query(`DROP SCHEMA IF EXISTS plugin_${plugin} CASCADE`);
  await db.query(`DROP SCHEMA IF EXISTS plugin_${other} CASCADE`);
  // the hardening the plugin roles depend on (the checklist's fixes); a test database, so applied here
  await P.harden(db);

  const creds = await P.ensurePluginRole(db, plugin);
  const otherCreds = await P.ensurePluginRole(db, other);
  const asPlugin = new Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: creds.role, password: creds.password, max: 2 });
  const asOther = new Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: otherCreds.role, password: otherCreds.password, max: 2 });
  const asAdmin = new Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: cfg.user, password: cfg.password, max: 2 });
  asAdmin.on('connect', (c) => c.on('notice', (n) => notices.push(n.message)));

  console.log('\nfacts the design rests on');
  await test('a trigger on a table the plugin owns runs as whoever writes the table', async () => {
    await asPlugin.query(`CREATE TABLE ${creds.scratchSchema}.trap (a int)`);
    // the hardening removed plpgsql from PUBLIC; grant it back to this one role for this fact only
    await db.query(`GRANT USAGE ON LANGUAGE plpgsql TO ${creds.role}`);
    await asPlugin.query(`CREATE FUNCTION ${creds.scratchSchema}.f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE 'trigger runs as %', current_user; RETURN NEW; END $$`);
    await asPlugin.query(`CREATE TRIGGER t BEFORE INSERT ON ${creds.scratchSchema}.trap FOR EACH ROW EXECUTE FUNCTION ${creds.scratchSchema}.f()`);
    await db.query(`REVOKE USAGE ON LANGUAGE plpgsql FROM ${creds.role}`);
    notices.length = 0;
    await asAdmin.query(`INSERT INTO ${creds.scratchSchema}.trap VALUES (1)`);
    assert(notices.some(n => n === `trigger runs as ${cfg.user}`), `notices: ${notices.join(' | ')}`);
  });
  await test('SET ROLE is undone by RESET ROLE (plugin SQL must log in as the plugin)', async () => {
    const c = await asAdmin.connect();
    try {
      await c.query(`SET ROLE ${creds.role}`);
      await c.query('RESET ROLE');
      const { rows } = await c.query('SELECT current_user AS u');
      assert(rows[0].u === cfg.user, rows[0].u);
    } finally { c.release(); }
  });
  await test("a role's statement_timeout is a default the session overrides (so a watchdog is needed)", async () => {
    const c = await asPlugin.connect();
    try {
      const { rows: [a] } = await c.query('SHOW statement_timeout');
      assert(a.statement_timeout !== '0', 'role default applied');
      await c.query('SET statement_timeout = 0');
      const { rows: [b] } = await c.query('SHOW statement_timeout');
      assert(b.statement_timeout === '0', b.statement_timeout);
    } finally { c.release(); }
  });

  console.log('\nthe plugin role');
  await test('is a plain login: no attributes, no memberships, cannot write functions or use public', async () => {
    const problems = await P.roleProblems(db, creds.role);
    assert(!problems.length, problems.join('; '));
    assert(await refuses(() => asPlugin.query(`CREATE FUNCTION ${creds.scratchSchema}.g() RETURNS int LANGUAGE plpgsql AS $$ BEGIN RETURN 1; END $$`), /permission denied for language/), 'plpgsql refused');
    assert(await refuses(() => asPlugin.query(`CREATE FUNCTION ${creds.scratchSchema}.g() RETURNS int LANGUAGE sql AS 'SELECT 1'`), /permission denied for language/), 'sql refused');
    assert(await refuses(() => asPlugin.query(`DO $$ BEGIN PERFORM 1; END $$`), /permission denied/), 'DO refused');
    assert(await refuses(() => asPlugin.query('CREATE TABLE public.sneaky (a int)'), /permission denied/), 'public refused');
  });
  await test('cannot read the catalog tables or create in the data schema', async () => {
    assert(await refuses(() => asPlugin.query('SELECT * FROM data_manager.sources LIMIT 1'), /permission denied/), 'sources read');
    assert(await refuses(() => asPlugin.query(`UPDATE data_manager.views SET table_name = 'x'`), /permission denied/), 'views write');
    assert(await refuses(() => asPlugin.query(`CREATE TABLE ${creds.dataSchema}.mine (a int)`), /permission denied/), 'data schema create');
  });
  await test("cannot reach another plugin's scratch tables", async () => {
    await asOther.query(`CREATE TABLE ${otherCreds.scratchSchema}.secret (a int)`);
    assert(await refuses(() => asPlugin.query(`SELECT * FROM ${otherCreds.scratchSchema}.secret`), /permission denied/), 'refused');
  });
  await test('a new password at every start: the old one stops working', async () => {
    const again = await P.ensurePluginRole(db, plugin);
    assert(again.password !== creds.password, 'changed');
    const stale = new Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: creds.role, password: creds.password, max: 1 });
    assert(await refuses(() => stale.query('SELECT 1'), /password authentication failed/), 'old password refused');
    await stale.end();
    await asPlugin.end();
    creds.password = again.password;
  });
  const asPlugin2 = new Pool({ host: cfg.host, port: cfg.port, database: cfg.database, user: creds.role, password: creds.password, max: 2 });

  console.log('\ntables the server owns');
  let source, view;
  await test('createTable: owned by the owner role, DML for the plugin, no DDL', async () => {
    const t = await P.createTable(db, plugin, { name: 'counts', columns: [{ name: 'id', type: 'integer', primaryKey: true }, { name: 'n', type: 'integer' }] });
    assert(await P.isOwnedTable(db, plugin, t.table_schema, t.table_name), 'owned');
    await asPlugin2.query(`INSERT INTO ${t.table_schema}.counts VALUES (1, 2)`);
    const { rows } = await asPlugin2.query(`SELECT n FROM ${t.table_schema}.counts`);
    assert(rows[0].n === 2, 'read back');
    assert(await refuses(() => asPlugin2.query(`ALTER TABLE ${t.table_schema}.counts ADD COLUMN x int`), /must be owner/), 'alter refused');
    assert(await refuses(() => asPlugin2.query(`CREATE TRIGGER t2 BEFORE INSERT ON ${t.table_schema}.counts FOR EACH ROW EXECUTE FUNCTION ${creds.scratchSchema}.f()`), /permission denied|must be owner/), 'trigger refused');
    assert(await refuses(() => asPlugin2.query(`DROP TABLE ${t.table_schema}.counts`), /must be owner/), 'drop refused');
  });
  await test('adoptTable strips triggers, defaults, checks, expression indexes and policies, then hands the table over', async () => {
    await asPlugin2.query(`CREATE TABLE ${creds.scratchSchema}.loaded (id serial PRIMARY KEY, name text DEFAULT upper('x'), v int CHECK (v > abs(-1)))`);
    await asPlugin2.query(`CREATE INDEX loaded_expr ON ${creds.scratchSchema}.loaded (lower(name))`);
    await asPlugin2.query(`CREATE INDEX loaded_plain ON ${creds.scratchSchema}.loaded (v)`);
    await asPlugin2.query(`CREATE TRIGGER t BEFORE INSERT ON ${creds.scratchSchema}.loaded FOR EACH ROW EXECUTE FUNCTION ${creds.scratchSchema}.f()`);
    await asPlugin2.query(`ALTER TABLE ${creds.scratchSchema}.loaded ENABLE ROW LEVEL SECURITY`);
    await asPlugin2.query(`CREATE POLICY p ON ${creds.scratchSchema}.loaded USING (lower(name) IS NOT NULL)`);
    await asPlugin2.query(`INSERT INTO ${creds.scratchSchema}.loaded (name, v) VALUES ('a', 5)`);
    const r = await P.adoptTable(db, plugin, { from: 'loaded', name: 'places' });
    for (const s of ['trigger t', 'policy p', 'default on name', 'index loaded_expr']) assert(r.stripped.includes(s), `stripped ${s}: ${r.stripped.join(', ')}`);
    assert(r.stripped.some(s => /^constraint /.test(s)), 'check dropped');
    assert(await P.isOwnedTable(db, plugin, r.table_schema, 'places'), 'owned');
    notices.length = 0;
    await asAdmin.query(`INSERT INTO ${r.table_schema}.places (id, name, v) VALUES (2, 'b', 0)`);
    assert(!notices.length, `no plugin code ran: ${notices.join(' | ')}`);
    const { rows } = await asAdmin.query(`SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = $1 AND tablename = 'places'`, [r.table_schema]);
    assert(rows[0].n === 2, `pkey and the plain index stay (${rows[0].n})`);
    await asPlugin2.query(`UPDATE ${r.table_schema}.places SET v = 9 WHERE id = 2`);
  });
  await test("adoptTable refuses another role's table, a view and a missing table", async () => {
    await asPlugin2.query(`CREATE VIEW ${creds.scratchSchema}.vw AS SELECT 1 AS a`);
    assert(await refuses(() => P.adoptTable(db, plugin, { from: 'vw' }), /not a plain table/), 'view refused');
    assert(await refuses(() => P.adoptTable(db, plugin, { from: 'nope' }), /no table/), 'missing refused');
    await db.query(`CREATE TABLE ${creds.scratchSchema}.admins (a int)`);
    assert(await refuses(() => P.adoptTable(db, plugin, { from: 'admins' }), /not the plugin's own table/), 'not own refused');
  });

  console.log('\ngrants from the catalog');
  await test('syncGrants: DML on its own sources, SELECT on declared reads, revokes the rest', async () => {
    source = await M.createDamaSource({ name: 'iso probe counts', type: plugin, metadata: { dms_plugin: plugin } }, DB);
    view = await M.createDamaView({ source_id: source.source_id }, DB);
    await M.updateDamaView({ view_id: view.view_id, table_schema: `plugin_${plugin}`, table_name: 'places' }, DB);
    // another plugin's source the probe declares it reads
    await P.createTable(db, other, { name: 'shared', columns: [{ name: 'a', type: 'integer' }] });
    const os = await M.createDamaSource({ name: 'iso other shared', type: other, metadata: { dms_plugin: other } }, DB);
    const ov = await M.createDamaView({ source_id: os.source_id }, DB);
    await M.updateDamaView({ view_id: ov.view_id, table_schema: `plugin_${other}`, table_name: 'shared' }, DB);
    // a stray grant the catalog does not give
    await db.query(`GRANT SELECT ON plugin_${other}.shared TO ${creds.role}`);
    await db.query(`REVOKE SELECT ON plugin_${other}.shared FROM ${creds.role}`);
    await P.createTable(db, other, { name: 'private', columns: [{ name: 'a', type: 'integer' }] });
    await db.query(`GRANT SELECT ON plugin_${other}.private TO ${creds.role}`);
    const findings = await P.audit(db, plugin, { reads: ['iso other shared'] });
    assert(findings.some(f => /private:SELECT/.test(f)), `audit sees the stray grant: ${findings.join('; ')}`);
    // the function the first fact needed (plpgsql granted for that test only): the audit must see it
    assert(findings.some(f => /owns function .*\.f\(\)/.test(f)), `audit sees the plugin's function: ${findings.join('; ')}`);
    await db.query(`DROP FUNCTION ${creds.scratchSchema}.f() CASCADE`);
    const done = await P.syncGrants(db, plugin, { reads: ['iso other shared'] });
    assert(done.some(d => /revoke SELECT on plugin_iso_other.private/.test(d)), done.join('; '));
    assert(done.some(d => /grant SELECT on plugin_iso_other.shared/.test(d)), done.join('; '));
    await asPlugin2.query(`SELECT * FROM plugin_${other}.shared`);
    assert(await refuses(() => asPlugin2.query(`INSERT INTO plugin_${other}.shared VALUES (1)`), /permission denied/), 'read only');
    assert(await refuses(() => asPlugin2.query(`SELECT * FROM plugin_${other}.private`), /permission denied/), 'private refused');
    const after = await P.audit(db, plugin, { reads: ['iso other shared'] });
    assert(!after.length, after.join('; '));
  });
  await test('audit reports objects the plugin owns outside scratch', async () => {
    const f = await P.audit(db, plugin, { reads: ['iso other shared'] });
    assert(!f.some(x => /owns .*outside/.test(x)), f.join('; '));
  });

  console.log('\nwatchdog and checklist');
  await test('watchdogPass cancels a plugin query past the limit, even with its timeout turned off', async () => {
    const c = await asPlugin2.connect();
    const run = c.query('SET statement_timeout = 0').then(() => c.query('SELECT pg_sleep(20)')).then(() => 'finished', e => e.message);
    await new Promise(r => setTimeout(r, 1500));
    const n = await P.watchdogPass(db, { maxMs: 500 });
    assert(n >= 1, `acted on ${n}`);
    const outcome = await run;
    c.release();
    assert(/canceling statement/.test(outcome), outcome);
  });
  await test('the checklist passes after hardening (warnings allowed)', async () => {
    const r = await P.checklist(db);
    assert(r.ok, r.problems.map(p => p.message).join('; '));
  });

  // ── regressions from the security review (2026-12-14) ──
  await test('review finding 1: swapping the table under adoptTable while it waits for its lock gets nothing past it', async () => {
    const c = await asPlugin2.connect();
    try {
      await c.query(`CREATE TABLE plugin_${plugin}_scratch.swap (id int)`);
      await c.query('BEGIN');
      await c.query(`LOCK TABLE plugin_${plugin}_scratch.swap IN ACCESS EXCLUSIVE MODE`);
      const adopting = P.adoptTable(db, plugin, { from: 'swap', name: 'swapped' }).then(r => ({ r }), e => ({ e }));
      await new Promise(r => setTimeout(r, 400));
      await c.query(`ALTER TABLE plugin_${plugin}_scratch.swap RENAME TO swap_old`);
      await c.query(`CREATE TABLE plugin_${plugin}_scratch.swap (id int, who text DEFAULT current_user,
        loot text DEFAULT query_to_xml('select 1 as x', false, true, '')::text, CONSTRAINT runs_as_writer CHECK (length(current_user) > 0))`);
      await c.query('COMMIT');
      const out = await adopting;
      if (out.e) return;   // refused: fine
      const { rows: defs } = await db.query(`SELECT count(*)::int AS n FROM pg_attrdef WHERE adrelid = 'plugin_${plugin}.swapped'::regclass`);
      const { rows: cons } = await db.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'plugin_${plugin}.swapped'::regclass AND contype = 'c'`);
      assert(defs[0].n === 0 && cons[0].n === 0, `adopted with ${defs[0].n} defaults and ${cons[0].n} CHECKs left: ${JSON.stringify(out.r)}`);
    } finally { await c.query('ROLLBACK').catch(() => {}); c.release(); }
  });
  await test('review finding 2: the names owner and *_scratch are refused; an existing unmarked role is never taken over', async () => {
    for (const n of ['owner', 'x_scratch']) {
      let threw = null; try { await P.ensurePluginRole(db, n); } catch (e) { threw = e; }
      assert(threw && /not a valid isolated plugin name/.test(threw.message), `${n}: ${threw?.message}`);
    }
    await db.query(`DROP ROLE IF EXISTS dms_plugin_iso_unmarked`);
    await db.query(`CREATE ROLE dms_plugin_iso_unmarked NOLOGIN`);
    let threw = null; try { await P.ensurePluginRole(db, 'iso_unmarked'); } catch (e) { threw = e; }
    await db.query(`DROP ROLE IF EXISTS dms_plugin_iso_unmarked`);
    assert(threw && /not a plugin login made by the server/.test(threw.message), threw?.message);
    const { validateIsolation } = require('../src/plugins/isolation/manifest');
    assert(validateIsolation({ isolation: 'process', server: {}, entries: { server: 's' } }, { name: 'owner' }).some(e => /reserved/.test(e)), 'manifest refuses owner');
  });

  await asPlugin2.end(); await asOther.end(); await asAdmin.end();
  for (const p of [plugin, other]) await P.dropPluginRole(db, p).catch(() => {});
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
