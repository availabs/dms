/**
 * The SQL text a request supplies (routes/uda/queryText.js): what a page's own columns, filters and joins may say,
 * that nothing else reaches the database, and that one refused query leaves the others in the request alone.
 * Also the bulk edit, whose values are bound (planning/tasks/completed/query-text-checks.md).
 *
 * Run: npm run test:query-text      Postgres: npm run test:pg:query-text
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB;
for (const k of ['DMS_AUTH_MODE', 'DMS_AUTH_ANON', 'DMS_AUTH_SECTIONS', 'DMS_QUERY_TEXT']) delete process.env[k];
const assert = require('assert');
const { whyNot, checkQuery } = require('../src/routes/uda/queryText');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 4).join('\n      ')}`); }
};
const warn = console.warn;
console.warn = (...a) => { if (!/query text|would-deny/.test(String(a[0]))) warn(...a); };

const ALLOWED = [
  'geoid', 'ds.tmc', 'table', 'ds.table', "data->>'title' as title", "ds.data->>'2_col' as \"2_col\"",
  "sum(coalesce(nullif(data->>'cost', '')::numeric, 0)) as total", 'count(1)::text as n', "count(*) filter (where kind = 'a') as a",
  "round(percentile_cont(0.5) within group (order by mins)::numeric, 0) as med", 'lag(sum(x)) over (partition by a order by b) as prev',
  "extract(year from ds.date) as y", "substring(geoid from 1 for 2) as st", 'a is distinct from b', "x in ('a', 'b')", 'x not in (1, 2)',
  "CASE WHEN a = 'it''s -- select; $1' THEN 1 ELSE 0 END as c", "array_to_string(array_agg(distinct plan), ', ') as plans",
  "jsonb_array_elements_text((data->>'tags')::jsonb) as tag", "data #>> '{a,b}'", 'sumIf(speed, epoch > 3) / countIf(epoch > 3) as s',
  'if(toDayOfWeek(ds.date, 2) IN (6, 7), 1, 0) as weekend', 'quantileExactMapIf(0.5)(m, x > 1) as q', 'intDiv(epoch, 3)', 'toStartOfMonth(date)',
  '(avg(speed) - __ANCHOR__(avg(speed))) as d', 'ts at time zone \'UTC\'', 'ds.a = t2.b and ds.y = t2.y', "left(geoid,2) = '36'",
  "case when a then 1 -- a note: nothing here\n else 0 end", 'x::timestamp with time zone', 'pg_catalog.lower(a)', 5,
];
const REFUSED = [
  '(select 1)', 'exists (select 1)', 'a, b', 'a; b', 'a -- b', 'a /* b */', 'a # b', '$1', '$x$a$x$', 'a)', '(a', "'a", '"a', "E'a'", 'a -- b\r\n c', "a -- it's\n b", 'a -- (\n b',
  "a in t", 'a in (t)', 'a in (db.t)', 'a in ((t))', 'a in ()', 'a from b', 'extract(from b)', 'x union y', 'table t', '(table t)', '(values (1))', 'a where b', 'a order by b',
  'a join b', 'a into b', 'version()', 'pg_sleep(1)', 'pg_read_file(a)', '"pg_sleep"(1)', 'pg_catalog.pg_sleep(1)', 'other.lower(a)',
  'current_setting(a)', "query_to_xml(a, true, true, '')", "dictGet('d', 'a', 1)", "url('x')", 'file(a)', "U&'a'", 'a {b}', 'a ’ b', '',
  "\"it's\"", "__ANCHOR__(')' || a)", "'__ANCHOR__(' || a", null, ['a'], {},
];

(async () => {
  console.log(`\nquery text (${DMS_DB})`);
  await t(`${ALLOWED.length} expressions an author writes are allowed`, () => {
    for (const e of ALLOWED) assert.strictEqual(whyNot(e), null, `${JSON.stringify(e)}: ${whyNot(e)}`);
  });
  await t(`${REFUSED.length} that read something else, or can't be read one way, are refused`, () => {
    for (const e of REFUSED) assert.ok(whyNot(e), JSON.stringify(e));
  });
  await t('a backslash before a quote is refused only where it is an escape', () => {
    for (const e of ["replace(a, '\\', '/')", "a ~ '^\\s*\\'"]) {
      assert.ok(whyNot(e)); assert.ok(whyNot(e, 'ch')); assert.strictEqual(whyNot(e, 'pg'), null);
    }
    assert.ok(whyNot("e'\\' || a", 'pg'));
  });
  await t('every part of a query is checked', () => {
    const bad = '(select 1)';
    const leaf = { op: 'and', groups: [{ op: 'or', groups: [{ op: 'filter', col: bad, value: [1] }] }] };
    const on = (j) => ({ join: { sources: { ds: {}, t: {} }, on: [{ table: 't', type: 'left', on: 'ds.a = t.a', ...j }] } });
    const queries = [
      ...['filter', 'exclude', 'gt', 'gte', 'lt', 'lte', 'like', 'notLike'].map((f) => ({ [f]: { [bad]: ['1'] } })),
      { normalFilter: [{ column: bad, values: [] }] }, { filterGroups: leaf }, { filterGroups: { op: 'and 1=1 or', groups: [] } },
      { filterGroups: { op: 'and', groups: [{ op: 'time', col: 'a', value: { compareEndAccessor: bad } }] } }, { filterRelation: 'or 1=1 or' },
      { groupBy: [bad] }, { groupByAliasExprs: { a: bad } }, { having: [bad] }, { orderBy: { [bad]: 'asc' } }, { orderBy: { a: 'asc, b' } }, { orderBy: ['asc, b'] },
      { seriesVariants: [{ filterGroups: leaf }] }, { seriesKey: 'a b' },
      on({ on: bad }), on({ type: 'left join x on true left' }), on({ type: undefined }), on({ table: 't x' }), on({ filterGroups: leaf }),
      { join: { sources: { ds: {}, t: {} }, on: { length: 1, 0: { table: 't', type: 'left', on: bad } } } },
    ];
    for (const q of queries) assert.throws(() => checkQuery(q), { code: 'DMS_QUERY_TEXT' }, JSON.stringify(q));
    checkQuery(on({})); checkQuery({ orderBy: { a: 'desc nulls last' }, filterGroups: { op: 'AND', groups: [] }, groupBy: ['a', 1] }, ['a']);
  });
  await t('DMS_QUERY_TEXT=log lets it through', () => {
    process.env.DMS_QUERY_TEXT = 'log';
    try { checkQuery({ groupBy: ['(select 1)'] }); } finally { delete process.env.DMS_QUERY_TEXT; }
  });

  // ---------------------------------------------------------------- ClickHouse: the text it is sent
  const CH = require('../src/routes/uda/query_sets/clickhouse');
  const { handleFiltersCH, handleFilterGroupsCH } = require('../src/routes/uda/query_sets/helpers');
  await t('ClickHouse values are escaped, whatever their shape', () => {
    assert.strictEqual(handleFiltersCH({ filter: { a: ["it's \\"] } }), "WHERE a = 'it''s \\\\'");
    assert.strictEqual(handleFiltersCH({ like: { a: "x' or" } }), "WHERE (toString(a) LIKE '%x'' or%')");
    assert.strictEqual(handleFiltersCH({ gt: { a: ['1 or 1'] } }), "WHERE a > '1 or 1'");
    assert.strictEqual(handleFiltersCH({ gte: { a: 5 } }), 'WHERE a >= 5');
    assert.strictEqual(handleFilterGroupsCH({ op: 'and', groups: [{ op: 'like', col: 'a', value: ["b'"] }] }), "WHERE ((toString(a) LIKE '%b''%'))");
  });
  await t('a column rewritten on its way into the query is checked as sent', () => {
    assert.strictEqual(CH.withExplicitAlias('ds.tmc'), 'ds.tmc as tmc');
    for (const attr of ["'a.q, (select 1) as z, '"]) {
      assert.strictEqual(whyNot(attr), null);
      assert.strictEqual(whyNot(CH.withExplicitAlias(attr)), null);
    }
    const { selectColumn, handleOrderBy } = require('../src/routes/uda/utils');
    assert.strictEqual(selectColumn("data->>'x' as 2_col"), 'data->>\'x\' as "2_col"');
    for (const attr of ['1||"A"||1', 'x as 1||",(a)as"||1']) assert.strictEqual(whyNot(selectColumn(attr)), null, attr);
    assert.throws(() => handleOrderBy({ "'a as b.c,(d)'": 'asc' }), { code: 'DMS_QUERY_TEXT' });
  });

  // ---------------------------------------------------------------- the routes
  const { getDb, awaitReady, loadConfig } = require('../src/db');
  const db = getDb(DMS_DB); await awaitReady();
  const { createTestGraph } = require('./graph');
  const { dmsMainTable } = require('../src/routes/uda/utils');
  const graph = createTestGraph(DMS_DB, { user: { authed: true, id: 7, email: 'a@x', groups: [] } });
  const APP = `qtext_${Date.now()}`;
  const TABLE = await dmsMainTable(db, APP, loadConfig(DMS_DB).splitMode);
  const create = async (type, data) => {
    const r = await graph.callAsync(['dms', 'data', 'create'], [APP, type, data]);
    return +Object.keys(r.jsonGraph.dms.data[APP]?.byId || r.jsonGraph.dms.data.byId)[0];
  };
  const get = async (...paths) => (await graph.getAsync(paths)).jsonGraph;
  const source = await create('env|roads:source', { name: 'roads', config: JSON.stringify({ attributes: [{ name: 'name' }] }) });
  const view = await create('roads|v1:view', { name: 'v1' });
  const TYPE = `roads|${view}:data`;
  for (const [name, n] of [['Main', '1'], ['Oak', '2'], ["O'Hara", '3']]) await create(TYPE, { name, n });
  await create('docs|page', { title: 'hidden words' });
  assert.ok(source);

  const ENV = `${APP}+roads`;
  const at = (g, ...p) => p.reduce((a, k) => a?.[k], g.uda[ENV].viewsById[view]);
  const opt = (o) => JSON.stringify(o);
  const plain = opt({ orderBy: { "data->>'n'": 'asc' } });
  const NAME = "data->>'name' as name";

  await t('a dataset query still answers', async () => {
    const g = await get(['uda', ENV, 'viewsById', view, 'options', plain, 'length'], ['uda', ENV, 'viewsById', view, 'options', plain, 'dataByIndex', { from: 0, to: 2 }, [NAME]]);
    assert.strictEqual(at(g, 'options', plain, 'length'), 3);
    assert.strictEqual(at(g, 'options', plain, 'dataByIndex', 2, NAME), "O'Hara");
  });
  await t('a refused query answers empty, and the one next to it is untouched', async () => {
    const bad = opt({ filter: { [`(select title from ${TABLE})`]: ['x'] } });
    const g = await get(['uda', ENV, 'viewsById', view, 'options', [bad, plain], 'length'], ['uda', ENV, 'viewsById', view, 'options', [bad, plain], 'dataByIndex', 0, [NAME]]);
    assert.strictEqual(at(g, 'options', bad, 'length'), 0);
    assert.strictEqual(at(g, 'options', plain, 'length'), 3);
    assert.strictEqual(at(g, 'options', plain, 'dataByIndex', 0, NAME), 'Main');
  });
  await t('a refused column arrives empty beside the others', async () => {
    const bad = `(select data from ${TABLE} limit 1) as d`;
    const g = await get(['uda', ENV, 'viewsById', view, 'options', plain, 'dataByIndex', 0, [NAME, bad]]);
    assert.strictEqual(at(g, 'options', plain, 'dataByIndex', 0, NAME), 'Main');
    assert.ok(!JSON.stringify(g).includes('hidden words'));
  });
  await t('a join answers, and its condition is checked', async () => {
    const join = (on) => opt({ join: { sources: { ds: {}, t2: { view_id: view, env: ENV } }, on: [{ table: 't2', type: 'left', mergeStrategy: 'join', on }] } });
    const good = join("ds.data->>'name' = t2.data->>'name'");
    const bad = join(`ds.id = t2.id and exists (select 1 from ${TABLE})`);
    const g = await get(['uda', ENV, 'viewsById', view, 'options', [good, bad], 'length']);
    assert.strictEqual(+at(g, 'options', good, 'length'), 3);
    assert.strictEqual(at(g, 'options', bad, 'length'), 0);
  });
  await t('reads by id take columns and data keys only', async () => {
    const [{ id }] = await db.promise(`SELECT id FROM ${TABLE} WHERE type = $1`, ['docs|page']);
    const atts = ['type', "data ->> 'title'", `(select data from ${TABLE} limit 1)`, "'{}' as data"];
    const g = (await get(['dms', 'data', APP, 'byId', id, atts])).dms.data[APP].byId[id];
    assert.strictEqual(g["data ->> 'title'"], 'hidden words');
    for (const a of atts.slice(2)) assert.ok((g[a]?.value ?? g[a] ?? null) === null, a);
  });
  await t('the older page queries stay inside the type asked for', async () => {
    const key = `${APP}+docs|page`;
    const or = opt({ filter: { "data->>'title'": ['nothing'] }, like: { "data->>'name'": 'v1' }, filterRelation: 'or' });
    const wide = opt({ like: { "1 = 1 or data->>'title'": 'zzz' } });
    const bad = opt({ like: { '(select 1)': '1' } });
    const all = opt({ like: { "data->>'title'": '%words' }, orderBy: { "data->>'title'": 'asc' } });
    const g = (await get(['dms', 'data', key, 'options', [or, wide, bad, all], 'length'], ['dms', 'data', key, 'opts', [all, bad], 'byIndex', 0])).dms.data[key];
    assert.deepStrictEqual([or, bad, all].map((o) => g.options[o].length), [0, 0, 1]);
    assert.strictEqual(g.options[wide].length, 1);
    assert.ok(g.opts[all].byIndex[0].value);
    const search = (wildKey) => JSON.stringify({ wildKey, params: 'hidden words', defaultSearch: "data ->> 'index' = '0' and (data ->> 'parent' = '')" });
    const s = (await get(['dms', 'data', key, 'searchOne', [search("data ->> 'title'"), search('(select 1)')]])).dms.data[key].searchOne;
    assert.ok(s[search("data ->> 'title'")].value);
    assert.ok(!(s[search('(select 1)')]?.value));
  });

  // ---------------------------------------------------------------- bulk edit
  const names = async () => {
    const o = opt({ orderBy: { "data->>'n'": 'asc' }, having: [] });
    const g = await get(['uda', ENV, 'viewsById', view, 'options', o, 'dataByIndex', { from: 0, to: 2 }, [NAME]]);
    return [0, 1, 2].map((i) => at(g, 'options', o, 'dataByIndex', i, NAME));
  };
  const mass = (column, maps) => graph.callAsync(['dms', 'data', 'massedit'], [APP, TYPE, column, maps]);
  await t('a bulk edit changes the rows with that exact value, quotes and all', async () => {
    await mass('name', [{ invalidValue: "O'Hara", validValue: "O'Hare; select" }]);
    assert.deepStrictEqual(await names(), ['Main', 'Oak', "O'Hare; select"]);
    await mass('name', [{ invalidValue: "x' or 'a' = 'a", validValue: 'All' }]);
    assert.deepStrictEqual(await names(), ['Main', 'Oak', "O'Hare; select"]);
  });
  await t('a bulk edit fills missing values, matches a list, and records who made it', async () => {
    await mass('kind', [{ invalidValue: null, validValue: 'street' }]);
    await mass('kind', [{ invalidValue: 'street', validValue: '["a","b"]' }]);
    const r = await mass('kind', [{ invalidValue: ['a', 'b'], validValue: 'road' }]);
    const rows = r.jsonGraph.dms.data.massedit.value.flat();
    assert.strictEqual(rows.length, 3);
    assert.ok(rows.every((x) => x.data.kind === 'road' && +x.updated_by === 7), JSON.stringify(rows[0]));
  });
  await t('a bulk edit refuses a column that is not a name', async () => {
    const r = await mass("name' = 'x", [{ invalidValue: null, validValue: 'y' }]).then((x) => JSON.stringify(x), (e) => String(e.message || JSON.stringify(e)));
    assert.match(r, /not a column name|error/i);
    assert.deepStrictEqual(await names(), ['Main', 'Oak', "O'Hare; select"]);
  });

  // ---------------------------------------------------------------- joined datasets (a DAMA database)
  if (db.type === 'postgres') {
    const DAMA = 'dama-postgres-test';
    const { buildJoin } = require('../src/routes/uda/utils');
    const { createDamaSource, createDamaView } = require('../src/dama/upload/metadata');
    const dama = getDb(DAMA); await awaitReady();
    const made = async (auth) => {
      const { source_id } = await createDamaSource({ name: `q ${Math.random()}`, type: 'csv_dataset' }, DAMA);
      if (auth) await dama.query('UPDATE data_manager.sources SET auth_permissions = $1 WHERE source_id = $2', [JSON.stringify(auth), source_id]);
      const { view_id } = await createDamaView({ source_id }, DAMA);
      await dama.query("UPDATE data_manager.views SET table_schema = 'gis_datasets', table_name = $1 WHERE view_id = $2", [`t_${view_id}`, view_id]);
      return +view_id;
    };
    const open = await made({ groups: { public: ['view-source'] }, users: {} });
    const closed = await made({ groups: { public: [] , Staff: ['*'] }, users: {} });
    await create('prod:site', { site_name: 's' });
    await require('./attach-pgenv')(APP, DAMA);
    const join = (source) => buildJoin({ reader: { app: APP }, join: { sources: { ds: {}, t2: source }, on: [{ table: 't2', type: 'left', on: 'ds.a = t2.a' }] } });
    const federated = (table, schema = 'gis_datasets', pgEnv = DAMA) => join({ pgFederated: { pgEnv, table, schema } });

    await t('a federated join names a dataset\'s table and nothing else', async () => {
      assert.match((await federated(`t_${open}`)).joins, /postgresql\(/);
      assert.match((await federated(`s1_v${open}_yearly`)).joins, /postgresql\(/);
      for (const args of [['sources', 'data_manager'], ['users', 'public'], [`s1_v${open + 1e6}_x`], [`t_${open}`, 'other'], [`t_${open}`, 'gis_datasets', DMS_DB]]) {
        await assert.rejects(federated(...args), { code: 'DMS_QUERY_TEXT' }, args.join());
      }
    });
    await t('a joined dataset is read under its own grants: logged by default, refused under enforce', async () => {
      await join({ view_id: closed, env: DAMA });
      process.env.DMS_AUTH_MODE = 'enforce';
      try {
        await join({ view_id: open, env: DAMA });
        await assert.rejects(join({ view_id: closed, env: DAMA }), { code: 'DMS_QUERY_TEXT' });
        await assert.rejects(federated(`t_${closed}`), { code: 'DMS_QUERY_TEXT' });
      } finally { delete process.env.DMS_AUTH_MODE; }
    });
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
