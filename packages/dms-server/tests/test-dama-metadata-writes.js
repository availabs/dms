/**
 * Writes to an existing DAMA source or view, the calls data types make through host.metadata instead of their own
 * UPDATE statements (dama/upload/metadata.js; task src/dms/planning/tasks/current/plugin-host-2b.md).
 *
 * Covers: updateDamaView sets only the listed columns and refuses identity / access; view_dependencies are checked;
 * mergeDamaViewMetadata keeps existing keys; updateDamaSource refuses name / statistics; mergeDamaSourceMetadata's
 * unlessHas writes a first-time key once. SQLite (dama-sqlite-test); DAMA_TEST_DB names another config.
 */
const DAMA_TEST_DB = process.env.DAMA_TEST_DB || 'dama-sqlite-test';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(`Assertion failed: ${m}`); };
async function test(name, fn) {
  try { await fn(); console.log(`  ✓ ${name}`); passed++; } catch (e) { console.log(`  ✗ ${name}: ${e.message}`); failed++; }
}
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const refuses = async (fn, re) => { try { await fn(); } catch (e) { return re.test(e.message); } return false; };

(async () => {
  const { join } = require('path');
  const { unlinkSync, existsSync } = require('fs');
  const config = require(join(__dirname, '..', 'src', 'db', 'configs', `${DAMA_TEST_DB}.config.json`));
  if (config.type === 'sqlite' && config.filename) {
    const p = join(__dirname, '..', 'src', 'db', 'configs', config.filename);
    if (existsSync(p)) unlinkSync(p);
  }
  const { getDb, awaitReady } = require('../src/db');
  const db = getDb(DAMA_TEST_DB); await awaitReady();
  const M = require('../src/dama/upload/metadata');
  const V = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const S = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const host = require('../src/plugins/host').createHost('t_meta');

  const src = await M.createDamaSource({ name: 'meta writes', type: 't', metadata: { keep: 1 }, user_id: 7 }, DAMA_TEST_DB);
  const v1 = await M.createDamaView({ source_id: src.source_id, metadata: { a: 1 } }, DAMA_TEST_DB);
  const v2 = await M.createDamaView({ source_id: src.source_id }, DAMA_TEST_DB);

  console.log('\nupdateDamaView');
  await test('sets the table, version and statistics it is given, and nothing else', async () => {
    const row = await host.metadata.updateDamaView({ view_id: v2.view_id, table_schema: 'x', table_name: 't', data_table: 'x.t', version: '2024', statistics: { rows: 3 } }, DAMA_TEST_DB);
    assert(row.table_name === 't' && row.data_table === 'x.t' && row.version === '2024', JSON.stringify(row));
    assert(parse(row.statistics).rows === 3, 'statistics');
    assert(+row.source_id === +src.source_id, 'source kept');
  });
  await test('view_dependencies are normalised and must name views', async () => {
    const row = await M.updateDamaView({ view_id: v2.view_id, view_dependencies: [v1.view_id] }, DAMA_TEST_DB);
    assert(JSON.stringify(parse(row.view_dependencies)) === JSON.stringify([v1.view_id]), `deps ${row.view_dependencies}`);
    assert(await refuses(() => M.updateDamaView({ view_id: v2.view_id, view_dependencies: [999999] }, DAMA_TEST_DB), /999999|exist/), 'a missing view is refused');
  });
  await test('identity and access are not writable', async () => {
    assert(await refuses(() => M.updateDamaView({ view_id: v2.view_id, user_id: 1 }, DAMA_TEST_DB), /cannot set user_id/), 'user_id');
    assert(await refuses(() => M.updateDamaView({ view_id: v2.view_id, statistics: { auth: {} } }, DAMA_TEST_DB), /access/), 'statistics.auth');
  });
  await test('metadata given whole replaces; mergeDamaViewMetadata adds keys, keeps a null, returns the result', async () => {
    const merged = await M.mergeDamaViewMetadata({ view_id: v1.view_id, patch: { b: 2, n: null } }, DAMA_TEST_DB);
    assert(merged.a === 1 && merged.b === 2 && 'n' in merged && merged.n === null, `returned ${JSON.stringify(merged)}`);
    let m = parse((await db.query(`SELECT metadata FROM ${V} WHERE view_id = $1`, [v1.view_id])).rows[0].metadata);
    assert(m.a === 1 && m.b === 2, JSON.stringify(m));
    await M.updateDamaView({ view_id: v1.view_id, metadata: { c: 3 } }, DAMA_TEST_DB);
    m = parse((await db.query(`SELECT metadata FROM ${V} WHERE view_id = $1`, [v1.view_id])).rows[0].metadata);
    assert(m.c === 3 && m.a === undefined, JSON.stringify(m));
  });
  await test('inside a transaction, through the caller\'s tx', async () => {
    await db.withTransaction(async (tx) => {
      await M.updateDamaView({ view_id: v1.view_id, version: 'tx', db: tx }, DAMA_TEST_DB);
      await M.mergeDamaViewMetadata({ view_id: v1.view_id, patch: { d: 4 }, db: tx }, DAMA_TEST_DB);
    });
    const r = (await db.query(`SELECT version, metadata FROM ${V} WHERE view_id = $1`, [v1.view_id])).rows[0];
    assert(r.version === 'tx' && parse(r.metadata).d === 4, JSON.stringify(r));
  });

  console.log('\nsources');
  await test('updateDamaSource sets description / metadata, refuses name and grants', async () => {
    const row = await M.updateDamaSource({ source_id: src.source_id, description: 'd', metadata: { keep: 1, columns: [] } }, DAMA_TEST_DB);
    assert(row.description === 'd', 'description');
    assert(await refuses(() => M.updateDamaSource({ source_id: src.source_id, name: 'x' }, DAMA_TEST_DB), /cannot set name/), 'name');
    assert(await refuses(() => M.updateDamaSource({ source_id: src.source_id, auth_permissions: {} }, DAMA_TEST_DB), /cannot set auth_permissions/), 'grants');
  });
  await test('a statistics write keeps the stored statistics.auth, whatever it is given', async () => {
    const before = parse((await db.query(`SELECT statistics FROM ${S} WHERE source_id = $1`, [src.source_id])).rows[0].statistics);
    assert(before && before.auth, `createDamaSource gave user 7 an auth block: ${JSON.stringify(before)}`);
    const row = await M.updateDamaSource({ source_id: src.source_id, statistics: { streams: 2, auth: { users: { 99: '10' } } } }, DAMA_TEST_DB);
    const st = parse(row.statistics);
    assert(st.streams === 2 && JSON.stringify(st.auth) === JSON.stringify(before.auth), JSON.stringify(st));
  });
  await test('mergeDamaSourceMetadata keeps keys; unlessHas writes a first-time key once', async () => {
    await M.updateDamaSource({ source_id: src.source_id, metadata: { keep: 1 } }, DAMA_TEST_DB);
    const first = await M.mergeDamaSourceMetadata({ source_id: src.source_id, patch: { columns: [{ name: 'a' }] }, unlessHas: 'columns' }, DAMA_TEST_DB);
    const again = await M.mergeDamaSourceMetadata({ source_id: src.source_id, patch: { columns: [{ name: 'b' }] }, unlessHas: 'columns' }, DAMA_TEST_DB);
    const m = parse((await db.query(`SELECT metadata FROM ${S} WHERE source_id = $1`, [src.source_id])).rows[0].metadata);
    assert(first && first.columns && again === null, `${JSON.stringify(first)} ${again}`);
    assert(m.keep === 1 && m.columns[0].name === 'a', JSON.stringify(m));
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
