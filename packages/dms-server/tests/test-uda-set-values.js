/**
 * What a Falcor `set` on uda[env].sources.byId / views.byId stores for each way of sending a value
 * (planning/tasks/current/uda-source-attribute-set-blanks-objects.md).
 *
 * The router hands a set route `{}` for a plain object or array, whatever it held. The route used to write that:
 * the attribute was emptied and the call reported success. Now the route refuses the set before it writes anything.
 * JSON text and atoms store the whole value, and an attribute can still be cleared on purpose.
 *
 * Covers external (DAMA) and internal (DMS) sources and views, through the real router.
 * SQLite by default; DMS_TEST_DB / DAMA_TEST_DB name other configs. On Postgres:
 * `npm run test:pg:uda-set-values`.
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
const DAMA_DB = process.env.DAMA_TEST_DB || 'dama-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB; // the resolver and UDA routes read DMS rows from DMS_DB_ENV
const assert = require('assert');
const { createTestGraph } = require('./graph');
const { getDb, awaitReady } = require('../src/db');
const { createDamaSource, createDamaView } = require('../src/dama/upload/metadata');

let passed = 0, failed = 0;
async function test(name, fn) {
  // a refused set logs its error on the server; keep it out of the test output
  const { error } = console;
  console.error = () => {};
  try { await fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}: ${e.message}`); failed++; }
  finally { console.error = error; }
}

const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const atom = (value) => ({ $type: 'atom', value });
const FULL = { isEditable: true, columns: [{ name: 'geoid', type: 'TEXT', display_name: 'GEOID' }, { name: 'pop', type: 'INTEGER' }] };
const NEXT = { ...FULL, columns: [...FULL.columns, { name: 'year', type: 'INTEGER' }] };

(async () => {
  const graph = createTestGraph(DMS_DB);
  const dama = getDb(DAMA_DB);
  await awaitReady();
  const pg = dama.type === 'postgres';
  const S = pg ? 'data_manager.sources' : 'sources';
  const V = pg ? 'data_manager.views' : 'views';
  const APP = `setvalues_${Date.now()}`;

  /**
   * Set the same attributes on one or more rows of a collection: { id: { attribute: value } }. The rows share one path,
   * so the route gets them in one call; the router makes a separate call for each separate path.
   */
  const set = (env, kind, byId) => graph.setAsync({
    paths: [['uda', env, kind, 'byId', Object.keys(byId).map(Number), Object.keys(Object.values(byId)[0])]],
    jsonGraph: { uda: { [env]: { [kind]: { byId } } } },
  });
  /** The refusal's message, or null when the set went through. A route's throw comes back as an error value. */
  const refusal = async (promise) => {
    try {
      const res = JSON.stringify(await promise);
      return res.includes('"$type":"error"') ? res : null;
    } catch (e) { return e.message || String(e); }
  };
  const accepted = async (promise) => { const m = await refusal(promise); assert(m === null, `expected the set to go through, got ${m}`); };
  const refused = async (promise, attribute) => {
    const m = await refusal(promise);
    assert(m !== null, 'expected a refusal, the set went through');
    assert(m.includes('Nothing was saved') && m.includes(`.${attribute} `) && m.includes('JSON.stringify'), `the message says what to do: ${m}`);
  };

  const extRow = async (kind, id) => (await dama.query(
    kind === 'sources' ? `SELECT * FROM ${S} WHERE source_id = $1` : `SELECT * FROM ${V} WHERE view_id = $1`, [id])).rows[0];
  const extAttr = async (kind, id, attribute) => parse((await extRow(kind, id))[attribute]);
  const newSource = async (metadata = FULL) => (await createDamaSource({ name: `set values ${Date.now()} ${Math.random()}`, type: 'csv_dataset', metadata }, DAMA_DB)).source_id;
  const newView = async (source_id, metadata = FULL) => (await createDamaView({ source_id, metadata }, DAMA_DB)).view_id;

  const made = [];
  for (const kind of ['sources', 'views']) {
    console.log(`\nexternal ${kind}`);
    const make = async () => {
      const source = await newSource();
      made.push(source);
      return kind === 'sources' ? source : newView(source);
    };

    await test('a plain object is refused and the stored metadata stays (the reported bug)', async () => {
      const id = await make();
      await refused(set(DAMA_DB, kind, { [id]: { metadata: NEXT } }), 'metadata');
      assert.deepStrictEqual(await extAttr(kind, id, 'metadata'), FULL);
    });
    await test('a bare {}, a plain array and an empty array are refused too: they arrive the same way', async () => {
      const id = await make();
      for (const value of [{}, FULL.columns, []]) await refused(set(DAMA_DB, kind, { [id]: { metadata: value } }), 'metadata');
      assert.deepStrictEqual(await extAttr(kind, id, 'metadata'), FULL);
    });
    await test('an atom with no value is refused', async () => {
      const id = await make();
      await refused(set(DAMA_DB, kind, { [id]: { metadata: { $type: 'atom' } } }), 'metadata');
      assert.deepStrictEqual(await extAttr(kind, id, 'metadata'), FULL);
    });
    for (const [how, encode] of [['JSON text', JSON.stringify], ['an atom', atom], ['an atom holding JSON text', (v) => atom(JSON.stringify(v))]]) {
      await test(`${how} stores the whole object, and a get answers it`, async () => {
        const id = await make();
        await accepted(set(DAMA_DB, kind, { [id]: { metadata: encode(NEXT) } }));
        assert.deepStrictEqual(await extAttr(kind, id, 'metadata'), NEXT);
        const got = (await graph.getAsync([['uda', DAMA_DB, kind, 'byId', +id, 'metadata']])).jsonGraph.uda[DAMA_DB][kind].byId[id].metadata;
        assert.deepStrictEqual(parse(got && got.$type === 'atom' ? got.value : got), NEXT);
      });
      await test(`${how} holding {} clears it on purpose`, async () => {
        const id = await make();
        await accepted(set(DAMA_DB, kind, { [id]: { metadata: encode({}) } }));
        assert.deepStrictEqual(await extAttr(kind, id, 'metadata'), {});
      });
    }
    await test('metadata is replaced, not merged: keys left out are gone', async () => {
      const id = await make();
      await accepted(set(DAMA_DB, kind, { [id]: { metadata: JSON.stringify({ isEditable: false }) } }));
      assert.deepStrictEqual(await extAttr(kind, id, 'metadata'), { isEditable: false });
    });
    await test('statistics takes the same rule', async () => {
      const id = await make();
      await accepted(set(DAMA_DB, kind, { [id]: { statistics: atom({ rows: 3 }) } }));
      await refused(set(DAMA_DB, kind, { [id]: { statistics: { rows: 4 } } }), 'statistics');
      assert.strictEqual((await extAttr(kind, id, 'statistics')).rows, 3);
    });
    await test('one refused value stops the whole route call: another attribute, and another row, are not written', async () => {
      const [a, b] = [await make(), await make()];
      const text = kind === 'sources' ? 'description' : 'version';
      const before = [(await extRow(kind, a))[text], (await extRow(kind, b))[text]];
      await refused(set(DAMA_DB, kind, { [a]: { [text]: 'changed', metadata: JSON.stringify(NEXT) }, [b]: { [text]: 'changed', metadata: NEXT } }), 'metadata');
      assert.deepStrictEqual([(await extRow(kind, a))[text], (await extRow(kind, b))[text]], before);
      assert.deepStrictEqual(await extAttr(kind, a, 'metadata'), FULL);
      assert.deepStrictEqual(await extAttr(kind, b, 'metadata'), FULL);
    });
    await test('text and null are written as before; an atom of text stores the text', async () => {
      const id = await make();
      const text = kind === 'sources' ? 'description' : 'version';
      await accepted(set(DAMA_DB, kind, { [id]: { [text]: 'plain' } }));
      assert.strictEqual((await extRow(kind, id))[text], 'plain');
      await accepted(set(DAMA_DB, kind, { [id]: { [text]: atom('wrapped') } }));
      assert.strictEqual((await extRow(kind, id))[text], 'wrapped');
      await accepted(set(DAMA_DB, kind, { [id]: { [text]: null } }));
      assert.strictEqual((await extRow(kind, id))[text], null);
    });
  }

  console.log('\nexternal, other columns');
  await test('auth_permissions: a plain object is refused, an atom is stored as grants', async () => {
    const id = await newSource();
    made.push(id);
    const grants = { groups: { Editors: ['update-source'] }, users: {} };
    await accepted(set(DAMA_DB, 'sources', { [id]: { auth_permissions: atom(grants) } }));
    await refused(set(DAMA_DB, 'sources', { [id]: { auth_permissions: { groups: { Others: ['*'] }, users: {} } } }), 'auth_permissions');
    const stored = await extAttr('sources', id, 'auth_permissions');
    assert.deepStrictEqual(stored.groups, grants.groups);
  });
  await test('an atom holding an array fits both a JSON column and an array column', async () => {
    const id = await newSource();
    made.push(id);
    const [input, view] = [await newView(id), await newView(id)];
    await accepted(set(DAMA_DB, 'sources', { [id]: { categories: atom([['Transportation', 'Counts']]) } }));
    assert.deepStrictEqual(await extAttr('sources', id, 'categories'), [['Transportation', 'Counts']]);
    await accepted(set(DAMA_DB, 'views', { [view]: { view_dependencies: atom([input]) } }));
    assert.deepStrictEqual(await extAttr('views', view, 'view_dependencies'), [input]);
  });
  await test('the update calls still take a plain object whole', async () => {
    const id = await newSource();
    made.push(id);
    const view = await newView(id);
    await graph.callAsync(['uda', 'sources', 'update'], [DAMA_DB, id, { metadata: NEXT }]);
    await graph.callAsync(['uda', 'views', 'update'], [DAMA_DB, view, { metadata: NEXT }]);
    assert.deepStrictEqual(await extAttr('sources', id, 'metadata'), NEXT);
    assert.deepStrictEqual(await extAttr('views', view, 'metadata'), NEXT);
  });

  for (const kind of ['sources', 'views']) {
    console.log(`\ninternal ${kind}`);
    const type = kind === 'sources' ? `env1|roads:source` : 'roads|v1:view';
    const env = `${APP}+internal_table`;
    const rows = [];
    const make = async () => {
      const res = await graph.callAsync(['dms', 'data', 'create'], [APP, type, { name: 'roads', type: 'internal_table', metadata: FULL }]);
      const id = +Object.keys(res.jsonGraph.dms.data[APP]?.byId || res.jsonGraph.dms.data.byId).find((k) => k !== '$__path');
      rows.push(id);
      return id;
    };
    const stored = async (id) => {
      const got = (await graph.getAsync([['uda', env, kind, 'byId', id, 'metadata']])).jsonGraph.uda[env][kind].byId[id].metadata;
      return parse(got && got.$type === 'atom' ? got.value : got);
    };
    await test('a plain object is refused and the stored metadata stays', async () => {
      const id = await make();
      await refused(set(env, kind, { [id]: { metadata: NEXT } }), 'metadata');
      assert.deepStrictEqual(await stored(id), FULL);
    });
    await test('JSON text and an atom both store the whole object', async () => {
      for (const encode of [JSON.stringify, atom]) {
        const id = await make();
        await accepted(set(env, kind, { [id]: { metadata: encode(NEXT) } }));
        assert.deepStrictEqual(await stored(id), NEXT);
      }
    });
    for (const id of rows) await graph.callAsync(['dms', 'data', 'delete'], [APP, type, id]);
  }

  // views go with their source (ON DELETE CASCADE); SQLite may not enforce it, so delete both
  for (const id of made) {
    await dama.query(`DELETE FROM ${V} WHERE source_id = $1`, [id]);
    await dama.query(`DELETE FROM ${S} WHERE source_id = $1`, [id]);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
