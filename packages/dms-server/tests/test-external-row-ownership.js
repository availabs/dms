/**
 * External (DAMA) row writes: `edit-source-data` or row ownership (routes/uda/rowWriteAuth.js,
 * planning/tasks/current/external-source-row-ownership.md).
 *
 * Through the Falcor routes `uda.data.create / edit / delete` and `uda.sources.rowOwnership.set`, on a
 * PostgreSQL DAMA database:
 *   - a signed-in user without `edit-source-data` is refused under `enforce` and allowed (logged) under `log`;
 *   - `edit-source-data` holders and `<app> Admin` write as before;
 *   - a row owner edits the declared columns of their own row and nothing else, never the owner column;
 *     a whole-row payload with unchanged other columns passes and writes only the changed ones;
 *   - owners can't create or delete;
 *   - `rowOwnership` survives a generic metadata write and is set only with `edit-source-permissions`.
 *
 * Run: node tests/postgres-docker.js run tests/test-external-row-ownership.js
 * or, with a Postgres already on :5499 and a `dama-postgres-test` config (role dama, same database):
 *   DMS_TEST_DB=dms-postgres-test DMS_DB_ENV=dms-postgres-test node tests/test-external-row-ownership.js
 * Skips when the DAMA config isn't PostgreSQL.
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-postgres-test';
const DAMA_DB = process.env.DAMA_TEST_DB || 'dama-postgres-test';
process.env.DMS_DB_ENV = process.env.DMS_DB_ENV || DMS_DB;

const assert = require('assert');

let passed = 0; let failed = 0;
const t = async (name, fn) => {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e}`); }
};

// Unit: the comparison an owner's edit is narrowed by.
async function part1() {
  console.log('\n--- Part 1: changed-column comparison ---');
  const { changedColumns, sameValue } = require('../src/routes/uda/rowWriteAuth');
  const cols = [{ name: 'id', type: 'INTEGER' }, { name: 'bio', type: 'TEXT' }, { name: 'n', type: 'NUMERIC' },
    { name: 'at', type: 'TIMESTAMPTZ' }, { name: 'meta', type: 'JSONB' }];
  await t('unchanged values in a whole-row payload are not changes', async () => {
    const stored = { id: 1, bio: 'hi', n: '5.00', at: new Date('2026-01-01T00:00:00Z'), meta: { a: 1 } };
    const row = { id: 1, bio: 'hi', n: 5, at: '2026-01-01T00:00:00.000Z', meta: { a: 1 }, ui_only: 'x' };
    assert.deepStrictEqual(changedColumns(stored, row, cols, 'id'), []);
  });
  await t('a changed value, a cleared value and a new value are changes', async () => {
    const stored = { id: 1, bio: 'hi', n: null, at: null, meta: null };
    assert.deepStrictEqual(changedColumns(stored, { bio: 'yo', n: 3 }, cols, 'id'), ['bio', 'n']);
    assert.deepStrictEqual(changedColumns({ ...stored, bio: 'hi' }, { bio: '' }, cols, 'id'), ['bio']);
  });
  await t('sameValue: blank and null agree only with each other', async () => {
    assert(sameValue(null, null));
    assert(!sameValue('', 'x'));
    assert(!sameValue(0, null));
  });
}

async function part2() {
  const { getDb, awaitReady } = require('../src/db');
  const { createTestGraph } = require('./graph');
  const db = getDb(DAMA_DB);
  getDb(DMS_DB);
  await awaitReady();
  if (db.type !== 'postgres') { console.log(`\nskip Part 2: ${DAMA_DB} is not PostgreSQL`); return; }
  console.log('\n--- Part 2: row writes on a PostgreSQL DAMA source ---');

  const SCHEMA = 'gis_datasets';
  const TABLE = `own_test_${Date.now()}`;
  const FQT = `${SCHEMA}.${TABLE}`;
  await db.query(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);
  await db.query(`CREATE TABLE ${FQT} (dj_id integer PRIMARY KEY, on_air_name text, bio text, status text, owner_user_id integer)`);
  await db.query(`INSERT INTO ${FQT} VALUES (1, 'DJ One', 'first', 'current', 501), (2, 'DJ Two', 'second', 'current', 502), (3, 'DJ Three', 'third', 'alumni', NULL)`);
  const columns = [
    { name: 'dj_id', type: 'INTEGER' }, { name: 'on_air_name', type: 'TEXT' }, { name: 'bio', type: 'TEXT' },
    { name: 'status', type: 'TEXT' }, { name: 'owner_user_id', type: 'INTEGER' },
  ];
  const { rows: [src] } = await db.query(
    `INSERT INTO data_manager.sources (name, type, metadata, auth_permissions) VALUES ($1, 'gis_dataset', $2, $3) RETURNING source_id`,
    [TABLE, JSON.stringify({ columns, isEditable: true }),
      JSON.stringify({ groups: { public: ['view-source'], Editors: ['edit-source-data'], Stewards: ['edit-source-permissions'] }, users: {} })]);
  const { rows: [view] } = await db.query(
    `INSERT INTO data_manager.views (source_id, table_schema, table_name) VALUES ($1, $2, $3) RETURNING view_id`,
    [src.source_id, SCHEMA, TABLE]);
  const S = src.source_id; const V = view.view_id;

  const APP = `owntest_${Date.now()}`;
  const controller = require('../src/routes/dms/dms.controller').createController(DMS_DB);
  await controller.createData([APP, 'site|extenv:dmsenv', { name: 'extenv', pgEnv: DAMA_DB }], null);
  const graphFor = (user) => createTestGraph(DMS_DB, { user, requestApp: APP });
  const gEditor = graphFor({ authed: true, id: 400, email: 'editor@x', groups: ['Editors'] });
  const gAdmin = graphFor({ authed: true, id: 401, email: 'admin@x', groups: [`${APP} Admin`] });
  const gSteward = graphFor({ authed: true, id: 402, email: 'steward@x', groups: ['Stewards'] });
  const gOne = graphFor({ authed: true, id: 501, email: 'one@x', groups: ['DJs'] });
  const gTwo = graphFor({ authed: true, id: 502, email: 'two@x', groups: ['DJs'] });
  const gAnon = graphFor(null);

  const row = async (id) => (await db.query(`SELECT * FROM ${FQT} WHERE dj_id = $1`, [id])).rows[0] || null;
  const meta = async () => JSON.parse((await db.query(`SELECT metadata::text AS m FROM data_manager.sources WHERE source_id = $1`, [S])).rows[0].m);
  const edit = (g, id, r) => g.callAsync(['uda', 'data', 'edit'], [DAMA_DB, V, id, r]);
  const create = (g, r) => g.callAsync(['uda', 'data', 'create'], [DAMA_DB, V, r]);
  const del = (g, id) => g.callAsync(['uda', 'data', 'delete'], [DAMA_DB, V, id]);
  const setOwnership = (g, value) => g.callAsync(['uda', 'sources', 'rowOwnership', 'set'], [DAMA_DB, S, value]);
  // A Falcor call that throws comes back as a rejected promise, or as an error value on the path
  const refused = async (p, re) => {
    let err = null;
    try {
      const r = await p;
      const s = JSON.stringify(r && r.jsonGraph);
      if (s && /"\$type":"error"/.test(s)) err = new Error(s);
    } catch (e) { err = e; }
    assert(err, 'expected a refusal, the call succeeded');
    if (re) assert(re.test(String(err.message || err)), `refusal "${err.message || err}" doesn't match ${re}`);
  };

  const prevMode = process.env.DMS_AUTH_MODE;
  process.env.DMS_AUTH_MODE = 'enforce';

  await t('anonymous: every write refused', async () => {
    await refused(edit(gAnon, 1, { bio: 'x' }), /Sign in/);
    await refused(create(gAnon, { dj_id: 9, bio: 'x' }), /Sign in/);
    await refused(del(gAnon, 1), /Sign in/);
    assert.strictEqual((await row(1)).bio, 'first');
  });

  await t('signed in, no grant, no ownership declared: refused under enforce', async () => {
    await refused(edit(gOne, 1, { bio: 'mine?' }), /Not authorized: needs edit-source-data/);
    await refused(create(gOne, { dj_id: 9, bio: 'x' }), /Not authorized/);
    await refused(del(gTwo, 2), /Not authorized/);
    assert.strictEqual((await row(1)).bio, 'first');
    assert(await row(2));
  });

  await t('under log the same edit is allowed (logged)', async () => {
    process.env.DMS_AUTH_MODE = 'log';
    try {
      await edit(gOne, 3, { bio: 'logged' });
      assert.strictEqual((await row(3)).bio, 'logged');
    } finally { process.env.DMS_AUTH_MODE = 'enforce'; }
  });

  await t('edit-source-data holder and app admin: create, edit, delete', async () => {
    await create(gEditor, { dj_id: 10, on_air_name: 'New', bio: 'b' });
    await edit(gEditor, 10, { status: 'alumni', owner_user_id: 501 });
    assert.strictEqual((await row(10)).status, 'alumni');
    await edit(gAdmin, 10, { bio: 'admin' });
    assert.strictEqual((await row(10)).bio, 'admin');
    await del(gAdmin, 10);
    assert.strictEqual(await row(10), null);
  });

  await t('rowOwnership.set: refused without edit-source-permissions; an undeclared column is refused', async () => {
    await refused(setOwnership(gOne, { column: 'owner_user_id' }), /Not authorized/);
    await refused(setOwnership(gEditor, { column: 'owner_user_id' }), /Not authorized/);
    await refused(setOwnership(gSteward, { column: 'nope' }), /not one of the source's columns/);
    await refused(setOwnership(gSteward, { column: 'owner_user_id', columns: ['bio', 'owner_user_id'] }), /owner column/);
    assert.strictEqual((await meta()).rowOwnership, undefined);
  });

  await t('rowOwnership.set by a steward stores it', async () => {
    await setOwnership(gSteward, { column: 'owner_user_id', columns: ['on_air_name', 'bio'] });
    assert.deepStrictEqual((await meta()).rowOwnership, { column: 'owner_user_id', columns: ['on_air_name', 'bio'] });
  });

  await t('owner edits an allowed column of their own row', async () => {
    await edit(gOne, 1, { bio: 'my new bio' });
    assert.strictEqual((await row(1)).bio, 'my new bio');
  });

  await t('owner: a whole-row payload with unchanged other columns writes only the changed allowed column', async () => {
    const r = await row(1);
    await edit(gOne, 1, { ...r, on_air_name: 'DJ Uno', ui_only: 'ignored' });
    const after = await row(1);
    assert.strictEqual(after.on_air_name, 'DJ Uno');
    assert.strictEqual(after.status, 'current');
    assert.strictEqual(after.owner_user_id, 501);
  });

  await t('owner: an edit that changes nothing answers without writing', async () => {
    const r = await row(1);
    await edit(gOne, 1, { ...r });
    assert.deepStrictEqual(await row(1), r);
  });

  await t("owner can't edit another DJ's row, or an unowned row", async () => {
    await refused(edit(gOne, 2, { bio: 'hijack' }), /own the row/);
    await refused(edit(gOne, 3, { bio: 'claim' }), /own the row/);
    assert.strictEqual((await row(2)).bio, 'second');
  });

  await t("owner can't change a column outside `columns`, or the owner column", async () => {
    await refused(edit(gOne, 1, { status: 'alumni' }), /can't change status/);
    await refused(edit(gOne, 1, { owner_user_id: 502 }), /can't change owner_user_id/);
    await refused(edit(gOne, 1, { bio: 'ok', status: 'alumni' }), /can't change status/);
    const after = await row(1);
    assert.strictEqual(after.status, 'current');
    assert.strictEqual(after.owner_user_id, 501);
    assert.strictEqual(after.bio, 'my new bio');
  });

  await t("owner can't create or delete unless the source says so", async () => {
    await refused(create(gOne, { dj_id: 11, bio: 'x', owner_user_id: 501 }), /may not create rows/);
    await refused(del(gOne, 1), /may not delete rows/);
    assert(await row(1));
    assert.strictEqual(await row(11), null);
  });

  // lookup-field-row-reorder-owner-rows.md, part A
  await t('rowOwnership.set: create/delete must be true or false; createColumns are columns, never the owner column', async () => {
    await refused(setOwnership(gSteward, { column: 'owner_user_id', create: 'yes' }), /create must be true or false/);
    await refused(setOwnership(gSteward, { column: 'owner_user_id', createColumns: ['nope'] }), /doesn't have: nope/);
    await refused(setOwnership(gSteward, { column: 'owner_user_id', createColumns: ['owner_user_id'] }), /server sets it/);
    await setOwnership(gSteward, { column: 'owner_user_id', columns: ['on_air_name', 'bio'], createColumns: ['dj_id'], create: true, delete: true });
    assert.deepStrictEqual((await meta()).rowOwnership,
      { column: 'owner_user_id', columns: ['on_air_name', 'bio'], createColumns: ['dj_id'], create: true, delete: true });
  });

  await t("owner's create is stamped with their id, whatever the row claims", async () => {
    await create(gOne, { dj_id: 12, on_air_name: 'Mine', bio: 'b', owner_user_id: 502 });
    const r = await row(12);
    assert.strictEqual(r.owner_user_id, 501);
    assert.strictEqual(r.on_air_name, 'Mine');
    await create(gTwo, { dj_id: 13, bio: 'no owner sent' });
    assert.strictEqual((await row(13)).owner_user_id, 502);
  });

  await t("owner's create can't set a column outside columns + createColumns", async () => {
    await refused(create(gOne, { dj_id: 14, bio: 'b', status: 'current' }), /can't set status/);
    assert.strictEqual(await row(14), null);
  });

  await t('owner deletes their own row, not another\'s or an unowned one', async () => {
    await refused(del(gOne, 13), /own the row/);
    await refused(del(gOne, 3), /own the row/);
    await del(gOne, 12);
    assert.strictEqual(await row(12), null);
    assert(await row(13));
    await del(gTwo, 13);
    assert.strictEqual(await row(13), null);
  });

  await t('an editor\'s create is not stamped: the owner column is what they send', async () => {
    await create(gEditor, { dj_id: 15, bio: 'by editor', owner_user_id: 502 });
    assert.strictEqual((await row(15)).owner_user_id, 502);
    await del(gEditor, 15);
  });

  await t('rowOwnership with no `columns`: every column but the PK and the owner column', async () => {
    await setOwnership(gSteward, { column: 'owner_user_id' });
    await edit(gTwo, 2, { status: 'alumni' });
    assert.strictEqual((await row(2)).status, 'alumni');
    await refused(edit(gTwo, 2, { owner_user_id: 501 }), /can't change owner_user_id/);
  });

  await t('a generic metadata write keeps rowOwnership', async () => {
    const m = await meta();
    await gAdmin.callAsync(['uda', 'sources', 'update'], [DAMA_DB, S, { metadata: { ...m, rowOwnership: undefined, description: 'x' } }])
      .catch(async () => { // older call shape: fall back to the controller
        await require('../src/routes/uda/uda.controller').updateSource(DAMA_DB, S, { metadata: { columns: m.columns, isEditable: true } });
      });
    assert.deepStrictEqual((await meta()).rowOwnership, { column: 'owner_user_id' });
  });

  await t('rowOwnership.set null removes it; the owner is then refused again', async () => {
    await setOwnership(gSteward, null);
    assert.strictEqual((await meta()).rowOwnership, undefined);
    await refused(edit(gOne, 1, { bio: 'again' }), /needs edit-source-data/);
  });

  process.env.DMS_AUTH_MODE = prevMode;
  await db.query(`DROP TABLE IF EXISTS ${FQT}`);
}

(async () => {
  await part1();
  try { await part2(); } catch (e) { failed++; console.log(`  ✗ part 2 setup\n      ${e && e.stack}`); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
