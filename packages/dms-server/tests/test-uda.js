/**
 * UDA Routes Integration Tests
 *
 * Tests UDA (Universal Data Access) Falcor routes through the graph harness.
 * Tests both DMS mode (app+type) and DAMA mode (pgEnv with real sources/views tables).
 *
 * Database selection:
 *   DMS_TEST_DB=dms-sqlite-test (default) or DMS_TEST_DB=dms-postgres-test
 *   DAMA_TEST_DB=dama-sqlite-test (default) — DAMA test database config
 */

const { createTestGraph } = require('./graph');

const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
const DAMA_DB = process.env.DAMA_TEST_DB || 'dama-sqlite-test';

// UDA routes read DMS_DB_ENV to resolve the database — sync it with the test DB
process.env.DMS_DB_ENV = DMS_DB;

const TEST_APP = 'uda-test-' + Date.now();
const TEST_TYPE = 'dataset';
let graph = null;
let testsPassed = 0;
let testsFailed = 0;

function assert(condition, msg) {
  if (!condition) {
    testsFailed++;
    throw new Error(`Assertion failed: ${msg}`);
  }
}

function pass(name) {
  testsPassed++;
  console.log(`  ✓ ${name}`);
}

// ================================================= DMS Mode Tests ================================================

async function testDmsModeSourcesViaPatterns() {
  console.log('\n--- DMS Mode: Sources via Patterns ---');

  // New type scheme: patterns are '{site}|{instance}:pattern', sources are
  // '{parent}|{instance}:source'. The env's right half is the pattern instance.
  const SITE_INSTANCE = TEST_APP; // use the app name as the site instance
  const PATTERN_INSTANCE = TEST_TYPE; // env becomes TEST_APP+dataset
  const SOURCE_TYPE = `${PATTERN_INSTANCE}|source`; // type for data row create

  // Create a site — type '{siteInstance}:site'
  const siteResult = await graph.callAsync(
    ['dms', 'data', 'create'],
    [TEST_APP, `${SITE_INSTANCE}:site`, { patterns: [] }]
  );
  const siteId = Object.keys(siteResult.jsonGraph.dms.data.byId)[0];

  // Create a datasets pattern — type '{siteInstance}|{patternInstance}:pattern'
  const patternResult = await graph.callAsync(
    ['dms', 'data', 'create'],
    [TEST_APP, `${SITE_INSTANCE}|${PATTERN_INSTANCE}:pattern`, { name: PATTERN_INSTANCE, pattern_type: 'datasets', sources: [] }]
  );
  const patternId = Object.keys(patternResult.jsonGraph.dms.data.byId)[0];

  // Create two source items — types '{patternInstance}|source_a:source' etc.
  const src1Result = await graph.callAsync(
    ['dms', 'data', 'create'],
    [TEST_APP, `${PATTERN_INSTANCE}|source_a:source`, { name: 'Source A', display_name: 'Source Alpha' }]
  );
  const src1Id = Object.keys(src1Result.jsonGraph.dms.data.byId)[0];

  const src2Result = await graph.callAsync(
    ['dms', 'data', 'create'],
    [TEST_APP, `${PATTERN_INSTANCE}|source_b:source`, { name: 'Source B', display_name: 'Source Beta', views: [{ id: src1Id }] }]
  );
  const src2Id = Object.keys(src2Result.jsonGraph.dms.data.byId)[0];

  // Link sources to pattern
  await graph.callAsync(
    ['dms', 'data', 'edit'],
    [TEST_APP, patternId, { name: PATTERN_INSTANCE, pattern_type: 'datasets', sources: [{ id: +src1Id }, { id: +src2Id }] }]
  );

  // Link pattern to site
  await graph.callAsync(
    ['dms', 'data', 'edit'],
    [TEST_APP, siteId, { patterns: [{ id: +patternId }] }]
  );

  const env = `${TEST_APP}+${PATTERN_INSTANCE}`;

  // Test sources.length
  const lengthResult = await graph.getAsync([
    ['uda', env, 'sources', 'length']
  ]);
  const length = lengthResult.jsonGraph.uda[env].sources.length;
  assert(length === 2, `Expected 2 sources, got ${length}`);
  pass('sources.length returns correct count');

  // Test sources.byIndex
  const byIndexResult = await graph.getAsync([
    ['uda', env, 'sources', 'byIndex', { from: 0, to: 1 }, 'value']
  ]);
  const idx0 = byIndexResult.jsonGraph.uda[env].sources.byIndex[0];
  assert(idx0 && idx0.value, 'byIndex[0] should return a $ref');
  pass('sources.byIndex returns $ref objects');

  // Test sources.byId
  const byIdResult = await graph.getAsync([
    ['uda', env, 'sources', 'byId', [+src1Id, +src2Id], ['name', 'display_name']]
  ]);
  const s1 = byIdResult.jsonGraph.uda[env].sources.byId[src1Id];
  assert(s1.name === 'Source A', `Expected name 'Source A', got '${s1.name}'`);
  assert(s1.display_name === 'Source Alpha', `Expected display_name 'Source Alpha', got '${s1.display_name}'`);
  pass('sources.byId returns attributes from DMS data column');

  // Test sources.byId.views.length
  const viewLenResult = await graph.getAsync([
    ['uda', env, 'sources', 'byId', +src2Id, 'views', 'length']
  ]);
  const viewLen = viewLenResult.jsonGraph.uda[env].sources.byId[src2Id].views.length;
  assert(viewLen === 1, `Expected 1 view, got ${viewLen}`);
  pass('sources.byId.views.length works for DMS JSON views');

  // Test sources.byId.views.byIndex
  const viewByIdxResult = await graph.getAsync([
    ['uda', env, 'sources', 'byId', +src2Id, 'views', 'byIndex', 0, 'value']
  ]);
  const v0 = viewByIdxResult.jsonGraph.uda[env].sources.byId[src2Id].views.byIndex[0];
  assert(v0 && v0.value, 'views.byIndex[0] should return a $ref');
  pass('sources.byId.views.byIndex returns $ref');

  // Cleanup
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, `${PATTERN_INSTANCE}|source_a:source`, src1Id]);
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, `${PATTERN_INSTANCE}|source_b:source`, src2Id]);
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, `${SITE_INSTANCE}|${PATTERN_INSTANCE}:pattern`, patternId]);
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, `${SITE_INSTANCE}:site`, siteId]);

  pass('DMS source/view routes cleanup complete');
}

async function testDmsModeRealWorldPatternType() {
  console.log('\n--- DMS Mode: Pattern with "undefined" site instance ---');

  // Patterns created before the site instance is set have `undefined` as
  // their site parent — e.g., 'undefined|realworld_test:pattern'. The
  // instance-segment match in getSitePatterns must still find them.

  const PATTERN_INSTANCE = 'realworld_test';
  const PATTERN_TYPE = `undefined|${PATTERN_INSTANCE}:pattern`;
  const SOURCE_TYPE = `${PATTERN_INSTANCE}|rs:source`;

  const patternResult = await graph.callAsync(
    ['dms', 'data', 'create'],
    [TEST_APP, PATTERN_TYPE, { name: PATTERN_INSTANCE, pattern_type: 'datasets', sources: [] }]
  );
  const patternId = Object.keys(patternResult.jsonGraph.dms.data.byId)[0];

  // Create a source
  const srcResult = await graph.callAsync(
    ['dms', 'data', 'create'],
    [TEST_APP, SOURCE_TYPE, { name: 'Real Source' }]
  );
  const srcId = Object.keys(srcResult.jsonGraph.dms.data.byId)[0];

  // Link source to pattern
  await graph.callAsync(
    ['dms', 'data', 'edit'],
    [TEST_APP, patternId, { name: PATTERN_INSTANCE, pattern_type: 'datasets', sources: [{ id: +srcId }] }]
  );

  const env = `${TEST_APP}+${PATTERN_INSTANCE}`;

  // Test sources.length — this is the exact query path that was broken
  const lengthResult = await graph.getAsync([
    ['uda', env, 'sources', 'length']
  ]);
  const length = lengthResult.jsonGraph.uda[env].sources.length;
  assert(length === 1, `Expected 1 source for '${PATTERN_TYPE}', got ${length}`);
  pass('getSitePatterns finds patterns with an "undefined" site-instance prefix');

  // Test sources.byIndex
  const byIndexResult = await graph.getAsync([
    ['uda', env, 'sources', 'byIndex', { from: 0, to: 0 }, 'value']
  ]);
  const idx0 = byIndexResult.jsonGraph.uda[env].sources.byIndex[0];
  assert(idx0 && idx0.value, 'byIndex[0] should return a $ref for undefined-prefix pattern');
  pass('sources.byIndex works for undefined-site-instance pattern');

  // Cleanup
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, SOURCE_TYPE, srcId]);
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, PATTERN_TYPE, patternId]);
  pass('undefined-site-instance pattern cleanup complete');
}

async function testDmsModeViews() {
  console.log('\n--- DMS Mode: Views byId ---');

  const env = `${TEST_APP}+${TEST_TYPE}`;

  // Create a DMS item to act as a view
  const result = await graph.callAsync(
    ['dms', 'data', 'create'],
    [TEST_APP, TEST_TYPE, { name: 'Test View', table_schema: 'public', table_name: 'test_data' }]
  );
  const viewId = Object.keys(result.jsonGraph.dms.data.byId)[0];

  // Test views.byId GET
  const getResult = await graph.getAsync([
    ['uda', env, 'views', 'byId', +viewId, ['name', 'table_schema']]
  ]);
  const view = getResult.jsonGraph.uda[env].views.byId[viewId];
  assert(view.name === 'Test View', `Expected 'Test View', got '${view.name}'`);
  pass('views.byId GET returns DMS attributes');

  // Test views.byId SET
  const setResult = await graph.setAsync({
    jsonGraph: {
      uda: {
        [env]: {
          views: {
            byId: {
              [viewId]: {
                name: 'Updated View'
              }
            }
          }
        }
      }
    },
    paths: [['uda', env, 'views', 'byId', viewId, 'name']]
  });
  // Verify update persisted
  const verifyResult = await graph.getAsync([
    ['uda', env, 'views', 'byId', +viewId, ['name']]
  ]);
  const updatedName = verifyResult.jsonGraph.uda[env].views.byId[viewId].name;
  assert(updatedName === 'Updated View', `Expected 'Updated View', got '${updatedName}'`);
  pass('views.byId SET updates DMS data column');

  // Cleanup
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, TEST_TYPE, viewId]);
  pass('DMS views cleanup complete');
}

async function testDmsModeDataQueries() {
  console.log('\n--- DMS Mode: Data Queries ---');

  // Create some test data items
  const items = [];
  for (let i = 0; i < 5; i++) {
    const result = await graph.callAsync(
      ['dms', 'data', 'create'],
      [TEST_APP, 'querytest', { name: `Item ${i}`, category: i < 3 ? 'alpha' : 'beta', count: String(i * 10) }]
    );
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+querytest`;
  const viewId = items[0]; // In DMS mode, viewId is used for type resolution; use any item

  // Test options.length — no filters
  const options = JSON.stringify({});
  const lenResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'length']
  ]);
  const len = lenResult.jsonGraph.uda[env].viewsById[viewId].options[options].length;
  assert(len === 5, `Expected length 5, got ${len}`);
  pass('options.length returns total count');

  // Test options.dataByIndex with attributes
  const dataResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'dataByIndex', { from: 0, to: 2 }, ['id', "data->>'name' as name"]]
  ]);
  const d0 = dataResult.jsonGraph.uda[env].viewsById[viewId].options[options].dataByIndex[0];
  assert(d0 && d0["data->>'name' as name"] !== undefined, 'dataByIndex should return attribute values');
  pass('options.dataByIndex returns data with attributes');

  // Test dataById
  const firstId = +items[0];
  const byIdResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'dataById', firstId, ['id', "data->>'name' as name"]]
  ]);
  const row = byIdResult.jsonGraph.uda[env].viewsById[viewId].dataById[firstId];
  assert(row && +row.id === firstId, `Expected id ${firstId}, got ${row?.id}`);
  pass('dataById returns correct row');

  // Cleanup
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'querytest', ...items]);
  pass('Data query cleanup complete');
}

/**
 * Regression (perf refactor): grouped length must count TRUE distinct groups.
 *
 * The old grouped-length SQL was `count(DISTINCT <keyA> || '-' || <keyB>)`, which
 * collides whenever the '-' join is ambiguous: ('x-','y') and ('x','-y') both
 * concatenate to 'x--y' and are counted once. The worst-corridors table groups by
 * road/direction/county, so its pagination count was undercounted on such data.
 * The fix builds `count(*) FROM (SELECT 1 ... GROUP BY <keys>)`, counting
 * (keyA,keyB) tuples correctly. Fails on the old concatenation shape (returns 2),
 * passes on the subquery-count shape (returns 3).
 */
async function testMultiKeyGroupedLengthNoCollision() {
  console.log('\n--- Grouped length: multi-key tuples are not collision-merged ---');

  const rows = [
    { name: 'A', cat1: 'x-', cat2: 'y' },   // 'x-' || '-' || 'y'  = 'x--y'
    { name: 'B', cat1: 'x',  cat2: '-y' },  // 'x'  || '-' || '-y' = 'x--y'  (collides with A)
    { name: 'C', cat1: 'z',  cat2: 'w' },
  ];
  const items = [];
  for (const r of rows) {
    const result = await graph.callAsync(['dms', 'data', 'create'], [TEST_APP, 'grouplen', r]);
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+grouplen`;
  const viewId = items[0];
  const options = JSON.stringify({ groupBy: ["data->>'cat1'", "data->>'cat2'"] });

  const lenResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'length'],
  ]);
  const len = lenResult.jsonGraph.uda[env].viewsById[viewId].options[options].length;
  assert(len === 3, `Expected 3 distinct (cat1,cat2) groups, got ${len}`);
  pass('grouped length counts true distinct tuples (no "-" concatenation collision)');

  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'grouplen', ...items]);
  pass('Grouped-length test cleanup complete');
}

// ============================================= Comparison Series (fan-out) Tests ==============================================

/**
 * Unit: offsetPlaceholders shifts every $N by the given offset in one atomic pass
 * (no double-substitution — $1→$11 must not then re-match as $11).
 */
async function testOffsetPlaceholders() {
  console.log('\n--- Unit: offsetPlaceholders ---');
  const { offsetPlaceholders } = require('../src/routes/uda/utils');

  assert(offsetPlaceholders('a $1 b $2', 3) === 'a $4 b $5', 'simple shift by 3');
  assert(offsetPlaceholders('x $1', 0) === 'x $1', 'offset 0 is a no-op');
  // Atomic: $1..$10 shifted by 5 → $6..$15 (the new $11 must not be re-shifted).
  assert(offsetPlaceholders('$1 $2 $10', 5) === '$6 $7 $15', 'no double-substitution');
  // ANY($N) array placeholders are renumbered too (the SQLite adapter expands them).
  assert(offsetPlaceholders('app = ANY($1) AND x = $2', 4) === 'app = ANY($5) AND x = $6', 'ANY() placeholders shift');
  pass('offsetPlaceholders shifts $N atomically');
}

/**
 * Integration: comparison-series fan-out. Two variants over disjoint category
 * filters produce one UNION ALL arm each, every row stamped with a constant
 * `__series` label the chart categorizes on. Also covers the groupBy:['__series']
 * path (the discriminator is dropped from the arm GROUP BY) and an injection-safe
 * label containing a single quote.
 */
async function testSeriesFanout() {
  console.log('\n--- Comparison Series: basic fan-out + tagged rows ---');

  const items = [];
  for (const category of ['alpha', 'alpha', 'beta']) {
    const result = await graph.callAsync(
      ['dms', 'data', 'create'],
      [TEST_APP, 'fanout', { name: `n-${category}`, category }]
    );
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+fanout`;
  const viewId = items[0];

  // Group B's label carries an apostrophe to prove the literal is single-quote-escaped.
  const LABEL_A = 'Group A';
  const LABEL_B = "O'Brien";
  const options = JSON.stringify({
    seriesKey: '__series',
    groupBy: ['__series'],
    seriesVariants: [
      { label: LABEL_A, filterGroups: { op: 'and', groups: [{ col: "data->>'category'", op: 'filter', value: ['alpha'] }] } },
      { label: LABEL_B, filterGroups: { op: 'and', groups: [{ col: "data->>'category'", op: 'filter', value: ['beta'] }] } },
    ],
  });

  // length = sum of arm counts (2 alpha + 1 beta)
  const lenResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'length']
  ]);
  const len = lenResult.jsonGraph.uda[env].viewsById[viewId].options[options].length;
  assert(+len === 3, `Expected fan-out length 3 (2 + 1), got ${len}`);
  pass('fan-out length sums per-arm counts');

  // dataByIndex: rows tagged by series. Request __series so the route projects it.
  const dataResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'dataByIndex', { from: 0, to: 9 }, ["data->>'name' as name", '__series']]
  ]);
  const byIndex = dataResult.jsonGraph.uda[env].viewsById[viewId].options[options].dataByIndex;
  const series = Object.values(byIndex).map((r) => r?.['__series']).filter((v) => typeof v === 'string');

  assert(series.length === 3, `Expected 3 tagged rows, got ${series.length}: ${JSON.stringify(series)}`);
  assert(series.filter((s) => s === LABEL_A).length === 2, `Expected 2 '${LABEL_A}' rows, got ${JSON.stringify(series)}`);
  assert(series.filter((s) => s === LABEL_B).length === 1, `Expected 1 "${LABEL_B}" row (apostrophe label round-trips), got ${JSON.stringify(series)}`);
  pass('fan-out rows carry the right __series label (incl. single-quote-escaped label)');

  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'fanout', ...items]);
  pass('Comparison series fan-out cleanup complete');
}

/**
 * Integration: overlapping variants duplicate the shared base rows — the capability
 * that categorize / custom buckets cannot express (a row can't carry two labels).
 * 'Recent' = {2023,2024}, 'All' = {2022,2023,2024}; the 2023/2024 rows must appear
 * under BOTH series, so total rows = 2 + 3 = 5.
 */
async function testSeriesFanoutOverlap() {
  console.log('\n--- Comparison Series: overlapping variants duplicate base rows ---');

  const items = [];
  for (const year of ['2022', '2023', '2024']) {
    const result = await graph.callAsync(
      ['dms', 'data', 'create'],
      [TEST_APP, 'fanoverlap', { name: `y-${year}`, year }]
    );
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+fanoverlap`;
  const viewId = items[0];
  const options = JSON.stringify({
    seriesKey: '__series',
    seriesVariants: [
      { label: 'Recent', filterGroups: { op: 'and', groups: [{ col: "data->>'year'", op: 'filter', value: ['2023', '2024'] }] } },
      { label: 'All',    filterGroups: { op: 'and', groups: [{ col: "data->>'year'", op: 'filter', value: ['2022', '2023', '2024'] }] } },
    ],
  });

  const lenResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'length']
  ]);
  const len = lenResult.jsonGraph.uda[env].viewsById[viewId].options[options].length;
  assert(+len === 5, `Expected 5 rows (2 Recent + 3 All, overlapping years duplicated), got ${len}`);
  pass('overlapping variants duplicate shared base rows (length 5)');

  const dataResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'dataByIndex', { from: 0, to: 9 }, ["data->>'year' as year", '__series']]
  ]);
  const byIndex = dataResult.jsonGraph.uda[env].viewsById[viewId].options[options].dataByIndex;
  const rows = Object.values(byIndex).filter((r) => r && typeof r['__series'] === 'string');
  const recent = rows.filter((r) => r['__series'] === 'Recent').length;
  const all = rows.filter((r) => r['__series'] === 'All').length;
  assert(recent === 2 && all === 3, `Expected Recent=2, All=3; got Recent=${recent}, All=${all}`);
  pass('each year appears once per arm it matches (2023/2024 in both series)');

  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'fanoverlap', ...items]);
  pass('Comparison series overlap cleanup complete');
}

/**
 * Integration: ungrouped-aggregate fan-out — every arm's shown column is a real
 * aggregate (avg), no other groupBy dimension besides '__series'. Regression test
 * for old-reports-conversion.md round 18/19's Route Info Box pagination bug: each
 * arm's real query (no GROUP BY at all once '__series' is dropped) always yields
 * exactly one aggregated row, even though the underlying rows it aggregates over
 * differ in count per arm — the two alpha rows collapse to one avg row, same as
 * the one beta row. Length must report 2 (one row per arm), not 3 (the raw
 * matching-row count testSeriesFanout expects for a non-aggregate passthrough).
 * `ungroupedAggregate: true` is what buildUdaConfig.js sets to tell the server
 * which behavior applies.
 */
async function testUngroupedAggregateFanoutLength() {
  console.log('\n--- Comparison Series: ungrouped-aggregate arms report 1 row per arm ---');

  const items = [];
  for (const [category, amount] of [['alpha', '10'], ['alpha', '20'], ['beta', '5']]) {
    const result = await graph.callAsync(
      ['dms', 'data', 'create'],
      [TEST_APP, 'agfanout', { name: `n-${category}`, category, amount }]
    );
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+agfanout`;
  const viewId = items[0];
  // sanitizeName disallows the bare word "cast", so Postgres uses the `::` cast
  // operator instead; SQLite's avg() already coerces a numeric-looking TEXT value
  // extracted via ->>, so no cast is needed there.
  const avgExpr = graph.dbType === 'postgres'
    ? `avg((data->>'amount')::numeric) as avg_amount`
    : `avg(data->>'amount') as avg_amount`;

  const options = JSON.stringify({
    seriesKey: '__series',
    groupBy: ['__series'],
    ungroupedAggregate: true,
    seriesVariants: [
      { label: 'Alpha', filterGroups: { op: 'and', groups: [{ col: "data->>'category'", op: 'filter', value: ['alpha'] }] } },
      { label: 'Beta', filterGroups: { op: 'and', groups: [{ col: "data->>'category'", op: 'filter', value: ['beta'] }] } },
    ],
  });

  const lenResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'length']
  ]);
  const len = lenResult.jsonGraph.uda[env].viewsById[viewId].options[options].length;
  assert(+len === 2, `Expected fan-out length 2 (one aggregated row per arm), got ${len}`);
  pass('ungrouped-aggregate fan-out length counts one row per arm, not raw matching rows');

  const dataResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'dataByIndex', { from: 0, to: 9 }, [avgExpr, '__series']]
  ]);
  const byIndex = dataResult.jsonGraph.uda[env].viewsById[viewId].options[options].dataByIndex;
  const rows = Object.values(byIndex).filter((r) => r && typeof r['__series'] === 'string');
  assert(rows.length === 2, `Expected 2 aggregated rows (one per arm), got ${rows.length}: ${JSON.stringify(rows)}`);
  const alphaRow = rows.find((r) => r['__series'] === 'Alpha');
  const betaRow = rows.find((r) => r['__series'] === 'Beta');
  assert(alphaRow && Math.abs(+alphaRow[avgExpr] - 15) < 1e-6, `Expected Alpha avg_amount 15, got ${JSON.stringify(alphaRow)}`);
  assert(betaRow && Math.abs(+betaRow[avgExpr] - 5) < 1e-6, `Expected Beta avg_amount 5, got ${JSON.stringify(betaRow)}`);
  pass('the real query really does yield exactly one aggregated row per arm — length now matches it');

  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'agfanout', ...items]);
  pass('Ungrouped-aggregate fan-out cleanup complete');
}

// ============================================= filterGroups Tests ==============================================

/**
 * Unit test: getValuesFromGroup must not return empty arrays for IS NULL leaves.
 *
 * Regression test for: "bind message supplies 8 parameters, but prepared statement requires 2"
 * Root cause: getValuesFromGroup returned [[]] for leaves with value: ['null'], creating
 * query parameters with no matching $N placeholder.
 */
async function testGetValuesFromGroupNullLeaves() {
  console.log('\n--- Unit: getValuesFromGroup with IS NULL leaves ---');

  const { getValuesFromGroup, handleFilterGroups } = require('../src/routes/uda/utils');

  // Leaf with value: ['null'] — should produce IS NULL SQL but zero values
  const nullLeaf = { col: "data->>'planning'", op: 'filter', value: ['null'] };
  const vals = getValuesFromGroup(nullLeaf);
  assert(vals.length === 0,
    `getValuesFromGroup should return [] for value:['null'], got ${JSON.stringify(vals)}`);
  pass('getValuesFromGroup returns no values for value: ["null"]');

  // Leaf with value: ['not null'] — should produce IS NOT NULL SQL but zero values
  const notNullLeaf = { col: "data->>'col'", op: 'exclude', value: ['not null'] };
  const vals2 = getValuesFromGroup(notNullLeaf);
  assert(vals2.length === 0,
    `getValuesFromGroup should return [] for value:['not null'], got ${JSON.stringify(vals2)}`);
  pass('getValuesFromGroup returns no values for value: ["not null"]');

  // Mixed leaf: ['alpha', 'null'] — keeps 'alpha', drops 'null' sentinel
  const mixedLeaf = { col: "data->>'cat'", op: 'filter', value: ['alpha', 'null'] };
  const vals3 = getValuesFromGroup(mixedLeaf);
  assert(vals3.length === 1 && vals3[0].length === 1 && vals3[0][0] === 'alpha',
    `Expected [['alpha']], got ${JSON.stringify(vals3)}`);
  pass('getValuesFromGroup keeps non-null values in mixed leaf');

  // Scalar 'null' sentinel — no values
  const scalarNull = { col: "data->>'x'", op: 'filter', value: 'null' };
  const vals4 = getValuesFromGroup(scalarNull);
  assert(vals4.length === 0,
    `Expected [] for scalar 'null', got ${JSON.stringify(vals4)}`);
  pass('getValuesFromGroup returns no values for scalar "null"');

  // Scalar real value — one value
  const scalarReal = { col: "data->>'x'", op: 'filter', value: 'hello' };
  const vals5 = getValuesFromGroup(scalarReal);
  assert(vals5.length === 1 && vals5[0][0] === 'hello',
    `Expected [['hello']], got ${JSON.stringify(vals5)}`);
  pass('getValuesFromGroup returns value for scalar real value');

  // Group of 6 IS NULL leaves — values count must match handleFilterGroups placeholder count
  const filterGroups = {
    op: 'and',
    groups: [
      { col: "data->>'col1'", op: 'filter', value: ['null'] },
      { col: "data->>'col2'", op: 'filter', value: ['null'] },
      { col: "data->>'col3'", op: 'filter', value: ['null'] },
      { col: "data->>'col4'", op: 'filter', value: ['null'] },
      { col: "data->>'col5'", op: 'filter', value: ['null'] },
      { col: "data->>'col6'", op: 'filter', value: ['null'] },
    ]
  };
  const groupVals = getValuesFromGroup(filterGroups);
  assert(groupVals.length === 0,
    `Expected 0 values for all-null filterGroups, got ${groupVals.length}: ${JSON.stringify(groupVals)}`);
  pass('getValuesFromGroup returns no values for group of IS NULL leaves');

  // Verify handleFilterGroups generates SQL (IS NULL conditions) but no placeholder params
  const { sql } = handleFilterGroups({ filterGroups, isDms: true, startIndex: 2 });
  assert(sql.length > 0, 'handleFilterGroups should generate IS NULL SQL');
  assert(!sql.includes('$3'), `SQL should not have new placeholders, got: ${sql}`);
  pass('handleFilterGroups generates IS NULL SQL without new placeholders');
}

/**
 * Integration test: UDA query with filterGroups containing IS NULL leaves.
 *
 * Reproduces the production error: SUM aggregation query with filterGroups whose leaves
 * are all IS NULL checks. Before the fix, this would crash with:
 *   "bind message supplies N parameters, but prepared statement requires 2"
 */
async function testFilterGroupsNullIntegration() {
  console.log('\n--- DMS Mode: filterGroups with IS NULL leaves ---');

  // Create test data — some items with 'status' set, some without
  const items = [];
  for (const data of [
    { name: 'A', status: 'active', priority: 'high' },
    { name: 'B', status: 'done' },                       // no priority
    { name: 'C' },                                        // no status, no priority
  ]) {
    const result = await graph.callAsync(
      ['dms', 'data', 'create'],
      [TEST_APP, 'fgtest', data]
    );
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+fgtest`;
  const viewId = items[0];

  // Query with filterGroups containing IS NULL leaves — this is the exact pattern
  // that caused the bind parameter mismatch in production
  const options = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'status'", op: 'filter', value: ['null'] },
        { col: "data->>'priority'", op: 'filter', value: ['null'] },
      ]
    }
  });

  // options.length should work without bind error
  const lenResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options, 'length']
  ]);
  const len = lenResult.jsonGraph.uda[env].viewsById[viewId].options[options].length;
  assert(len === 1, `Expected 1 item with both null, got ${len}`);
  pass('options.length with IS NULL filterGroups succeeds');

  // options.dataByIndex with aggregation attributes — mirrors the production SUM query
  const sumOptions = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'status'", op: 'filter', value: ['null'] },
      ]
    }
  });
  const sumResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', sumOptions, 'dataByIndex',
      { from: 0, to: 0 },
      ["count(1) as count_count"]]
  ]);
  const count = sumResult.jsonGraph.uda[env].viewsById[viewId].options[sumOptions].dataByIndex[0];
  assert(count && +count["count(1) as count_count"] === 1,
    `Expected count 1 for null status, got ${JSON.stringify(count)}`);
  pass('options.dataByIndex with IS NULL filterGroups and aggregation succeeds');

  // Mixed: one IS NULL leaf + one real value leaf
  const mixedOptions = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'status'", op: 'filter', value: ['active'] },
        { col: "data->>'priority'", op: 'filter', value: ['null'] },
      ]
    }
  });
  const mixedLen = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', mixedOptions, 'length']
  ]);
  const mLen = mixedLen.jsonGraph.uda[env].viewsById[viewId].options[mixedOptions].length;
  // Item A has status=active AND priority=high (not null), so 0 matches
  assert(mLen === 0, `Expected 0 items (active + null priority), got ${mLen}`);
  pass('options.length with mixed real + IS NULL filterGroups succeeds');

  // Cleanup
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'fgtest', ...items]);
  pass('filterGroups IS NULL test cleanup complete');
}

// ============================================= array_contains Tests ==============================================

/**
 * Unit test: getValuesFromGroup handles array_contains leaves correctly.
 * Values should be returned as a wrapped array (same as filter op).
 */
async function testGetValuesFromGroupArrayContains() {
  console.log('\n--- Unit: getValuesFromGroup with array_contains leaves ---');

  const { getValuesFromGroup } = require('../src/routes/uda/utils');

  // array_contains with multiple values
  const multiLeaf = { col: "data->>'hazards'", op: 'array_contains', value: ['Flood', 'Hurricane'] };
  const vals = getValuesFromGroup(multiLeaf);
  assert(vals.length === 1, `Expected 1 param group, got ${vals.length}`);
  assert(vals[0].length === 2, `Expected 2 values in param, got ${vals[0].length}`);
  assert(vals[0][0] === 'Flood' && vals[0][1] === 'Hurricane', `Unexpected values: ${JSON.stringify(vals)}`);
  pass('getValuesFromGroup returns wrapped array for array_contains multi-value');

  // array_contains with single value (as array)
  const singleLeaf = { col: "data->>'county'", op: 'array_contains', value: ['Albany'] };
  const vals2 = getValuesFromGroup(singleLeaf);
  assert(vals2.length === 1 && vals2[0].length === 1 && vals2[0][0] === 'Albany',
    `Expected [['Albany']], got ${JSON.stringify(vals2)}`);
  pass('getValuesFromGroup returns wrapped array for array_contains single value');

  // array_contains with single string value (not wrapped in array)
  const scalarLeaf = { col: "data->>'level'", op: 'array_contains', value: 'Federal' };
  const vals3 = getValuesFromGroup(scalarLeaf);
  assert(vals3.length === 1 && vals3[0][0] === 'Federal',
    `Expected [['Federal']], got ${JSON.stringify(vals3)}`);
  pass('getValuesFromGroup returns wrapped array for array_contains scalar value');

  // array_contains with empty array
  const emptyLeaf = { col: "data->>'x'", op: 'array_contains', value: [] };
  const vals4 = getValuesFromGroup(emptyLeaf);
  assert(vals4.length === 0, `Expected [], got ${JSON.stringify(vals4)}`);
  pass('getValuesFromGroup returns empty for array_contains with empty value');
}

/**
 * Unit test: buildLeafSQL generates correct SQL for array_contains.
 */
async function testBuildLeafSQLArrayContains() {
  console.log('\n--- Unit: buildLeafSQL with array_contains ---');

  const { handleFilterGroups } = require('../src/routes/uda/utils');

  // PostgreSQL: should use jsonb_array_elements_text
  const pgFilterGroups = {
    op: 'and',
    groups: [
      { col: "data->>'hazards'", op: 'array_contains', value: ['Flood', 'Hurricane'] }
    ]
  };
  const pgResult = handleFilterGroups({ filterGroups: pgFilterGroups, isDms: true, startIndex: 2, dbType: 'postgres' });
  assert(pgResult.sql.includes('jsonb_array_elements_text'), `PG SQL should use jsonb_array_elements_text, got: ${pgResult.sql}`);
  assert(pgResult.sql.includes('$3'), `PG SQL should use $3 placeholder, got: ${pgResult.sql}`);
  assert(pgResult.sql.includes('::jsonb'), `PG SQL should cast to jsonb, got: ${pgResult.sql}`);
  pass('handleFilterGroups generates PG jsonb_array_elements_text SQL for array_contains');

  // SQLite: should use json_each
  const sqliteResult = handleFilterGroups({ filterGroups: pgFilterGroups, isDms: true, startIndex: 2, dbType: 'sqlite' });
  assert(sqliteResult.sql.includes('json_each'), `SQLite SQL should use json_each, got: ${sqliteResult.sql}`);
  assert(!sqliteResult.sql.includes('jsonb_array_elements_text'), `SQLite SQL should NOT use jsonb_array_elements_text`);
  assert(sqliteResult.sql.includes('_ac.value'), `SQLite SQL should reference _ac.value, got: ${sqliteResult.sql}`);
  pass('handleFilterGroups generates SQLite json_each SQL for array_contains');

  // Default (no dbType): should use PG syntax
  const defaultResult = handleFilterGroups({ filterGroups: pgFilterGroups, isDms: true, startIndex: 2 });
  assert(defaultResult.sql.includes('jsonb_array_elements_text'), `Default should use PG syntax`);
  pass('handleFilterGroups defaults to PG syntax when dbType not specified');

  // array_not_contains: should generate NOT EXISTS
  const notContainsGroups = {
    op: 'and',
    groups: [
      { col: "data->>'hazards'", op: 'array_not_contains', value: ['Flood'] }
    ]
  };
  const pgNot = handleFilterGroups({ filterGroups: notContainsGroups, isDms: true, startIndex: 0, dbType: 'postgres' });
  assert(pgNot.sql.includes('NOT EXISTS'), `PG array_not_contains should use NOT EXISTS, got: ${pgNot.sql}`);
  pass('handleFilterGroups generates NOT EXISTS for array_not_contains (PG)');

  const sqliteNot = handleFilterGroups({ filterGroups: notContainsGroups, isDms: true, startIndex: 0, dbType: 'sqlite' });
  assert(sqliteNot.sql.includes('NOT EXISTS') && sqliteNot.sql.includes('json_each'),
    `SQLite array_not_contains should use NOT EXISTS + json_each, got: ${sqliteNot.sql}`);
  pass('handleFilterGroups generates NOT EXISTS for array_not_contains (SQLite)');
}

/**
 * Integration test: UDA query with array_contains filter on JSON array data.
 */
async function testArrayContainsIntegration() {
  console.log('\n--- DMS Mode: array_contains filter ---');

  // Create test data with JSON array columns
  const items = [];
  for (const data of [
    { name: 'Item A', hazards: '["Flood", "Hurricane"]', county: '["Albany"]' },
    { name: 'Item B', hazards: '["Earthquake"]', county: '["Greene", "Albany"]' },
    { name: 'Item C', hazards: '["Flood", "Tornado"]', county: '["Rensselaer"]' },
    { name: 'Item D', hazards: '["Hurricane"]', county: '["Albany", "Greene"]' },
    { name: 'Item E', county: '["Albany"]' },  // no hazards
  ]) {
    const result = await graph.callAsync(
      ['dms', 'data', 'create'],
      [TEST_APP, 'actest', data]
    );
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+actest`;
  const viewId = items[0];

  // Test 1: array_contains with single value — should match items with "Flood"
  const options1 = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'hazards'", op: 'array_contains', value: ['Flood'] }
      ]
    }
  });
  const len1 = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options1, 'length']
  ]);
  const count1 = len1.jsonGraph.uda[env].viewsById[viewId].options[options1].length;
  assert(count1 === 2, `Expected 2 items with Flood, got ${count1}`);
  pass('array_contains single value returns correct count');

  // Test 2: array_contains with multiple values (OR semantics) — Flood or Earthquake
  const options2 = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'hazards'", op: 'array_contains', value: ['Flood', 'Earthquake'] }
      ]
    }
  });
  const len2 = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options2, 'length']
  ]);
  const count2 = len2.jsonGraph.uda[env].viewsById[viewId].options[options2].length;
  assert(count2 === 3, `Expected 3 items with Flood or Earthquake, got ${count2}`);
  pass('array_contains multiple values (OR semantics) returns correct count');

  // Test 3: array_contains combined with another filter (AND)
  const options3 = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'hazards'", op: 'array_contains', value: ['Flood'] },
        { col: "data->>'county'", op: 'array_contains', value: ['Albany'] }
      ]
    }
  });
  const len3 = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options3, 'length']
  ]);
  const count3 = len3.jsonGraph.uda[env].viewsById[viewId].options[options3].length;
  // Item A: hazards has Flood AND county has Albany → match
  // Item C: hazards has Flood but county has Rensselaer → no match
  assert(count3 === 1, `Expected 1 item with Flood AND Albany, got ${count3}`);
  pass('array_contains combined with AND returns correct count');

  // Test 4: array_contains returns actual data rows
  const dataResult = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options1, 'dataByIndex',
      { from: 0, to: 1 },
      ["data->>'name' as name", "data->>'hazards' as hazards"]]
  ]);
  const d0 = dataResult.jsonGraph.uda[env].viewsById[viewId].options[options1].dataByIndex[0];
  assert(d0 && d0["data->>'name' as name"] !== undefined, 'dataByIndex with array_contains should return data');
  pass('array_contains returns data rows via dataByIndex');

  // Test 5: array_not_contains — exclude items whose hazards contain "Flood"
  const options5 = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'hazards'", op: 'array_not_contains', value: ['Flood'] }
      ]
    }
  });
  const len5 = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options5, 'length']
  ]);
  const count5 = len5.jsonGraph.uda[env].viewsById[viewId].options[options5].length;
  // Items B (Earthquake), D (Hurricane), E (no hazards) = 3
  assert(count5 === 3, `Expected 3 items without Flood, got ${count5}`);
  pass('array_not_contains excludes matching items');

  // Test 6: array_not_contains with multiple values — exclude Flood OR Earthquake
  const options6 = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'hazards'", op: 'array_not_contains', value: ['Flood', 'Earthquake'] }
      ]
    }
  });
  const len6 = await graph.getAsync([
    ['uda', env, 'viewsById', viewId, 'options', options6, 'length']
  ]);
  const count6 = len6.jsonGraph.uda[env].viewsById[viewId].options[options6].length;
  // Items D (Hurricane only), E (no hazards) = 2
  assert(count6 === 2, `Expected 2 items without Flood or Earthquake, got ${count6}`);
  pass('array_not_contains with multiple values excludes correctly');

  // Cleanup
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'actest', ...items]);
  pass('array_contains test cleanup complete');
}

/**
 * Regression test: array_contains must not crash on a column value that isn't
 * valid JSON. PostgreSQL's array_contains SQL used to determine "is this an
 * array?" via jsonb_typeof((col)::jsonb), which casts the raw text to jsonb
 * unconditionally — a plain-text value (e.g. an empty string, or free text
 * typed into a field that's usually JSON-array-encoded) throws
 * "invalid input syntax for type json" and takes down the whole query, not
 * just that row. An earlier fix only checked for a leading '[', which still
 * crashed on truncated/malformed array-looking text ('[', '[abc', '[abc]') —
 * fixed for real by using pg_input_is_valid() to check JSON validity without
 * throwing, before ever casting to jsonb.
 */
async function testArrayContainsMalformedJson() {
  console.log('\n--- Regression: array_contains with non-JSON column value ---');

  const items = [];
  for (const data of [
    { name: 'Good A', county: '["Albany"]' },
    { name: 'Bad Empty', county: '' },                     // empty string — not valid JSON
    { name: 'Bad Plain Text', county: 'Sullivan County' }, // unquoted text — not valid JSON
    { name: 'Bad Open Bracket', county: '[' },             // truncated — not valid JSON
    { name: 'Bad Unterminated', county: '[abc' },          // truncated — not valid JSON
    { name: 'Bad Bracketed Garbage', county: '[abc]' },    // looks array-shaped, invalid content
  ]) {
    const result = await graph.callAsync(
      ['dms', 'data', 'create'],
      [TEST_APP, 'actest2', data]
    );
    items.push(Object.keys(result.jsonGraph.dms.data.byId)[0]);
  }

  const env = `${TEST_APP}+actest2`;
  const viewId = items[0];

  const options = JSON.stringify({
    filterGroups: {
      op: 'and',
      groups: [
        { col: "data->>'county'", op: 'array_contains', value: ['Albany'] }
      ]
    }
  });

  if (graph.dbType === 'postgres') {
    // Before the fix, this threw "invalid input syntax for type json" because
    // of the malformed rows above — it must now resolve cleanly and exclude them.
    const len = await graph.getAsync([
      ['uda', env, 'viewsById', viewId, 'options', options, 'length']
    ]);
    const count = len.jsonGraph.uda[env].viewsById[viewId].options[options].length;
    assert(count === 1, `Expected 1 match (malformed rows must not match, and must not throw), got ${count}`);
    pass('array_contains does not throw on non-JSON column values (PostgreSQL)');
  } else {
    // SQLite's json_each() has the same "malformed JSON" failure mode on
    // non-JSON text; that's a separate, pre-existing bug in the sqlite branch
    // (not touched by this fix), so skip the assertion here rather than
    // claim coverage this test doesn't provide.
    console.log('  (skipped on sqlite — json_each() has an equivalent unfixed gap)');
  }

  // Cleanup
  await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, 'actest2', ...items]);
  pass('array_contains malformed-json test cleanup complete');
}

// ================================================= DAMA Mode Tests ===============================================

async function testDamaModeSourcesCrud() {
  console.log('\n--- DAMA Mode: Sources CRUD ---');

  const { getDb } = require('../src/db/index');
  const db = getDb(DAMA_DB);

  // Wait for init to complete
  await new Promise(resolve => setTimeout(resolve, 500));

  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';

  // Insert test sources directly
  const { rows: [s1] } = await db.query(
    `INSERT INTO ${tbl} (name, display_name, type, description) VALUES ($1, $2, $3, $4) RETURNING source_id AS id`,
    ['Test Source 1', 'TS1', 'csv', 'First test source']
  );
  const { rows: [s2] } = await db.query(
    `INSERT INTO ${tbl} (name, display_name, type, description) VALUES ($1, $2, $3, $4) RETURNING source_id AS id`,
    ['Test Source 2', 'TS2', 'geojson', 'Second test source']
  );

  // Test sources.length
  const lenResult = await graph.getAsync([
    ['uda', DAMA_DB, 'sources', 'length']
  ]);
  const len = lenResult.jsonGraph.uda[DAMA_DB].sources.length;
  assert(len >= 2, `Expected at least 2 sources, got ${len}`);
  pass('DAMA sources.length works');

  // Test sources.byIndex
  const byIdxResult = await graph.getAsync([
    ['uda', DAMA_DB, 'sources', 'byIndex', { from: 0, to: 1 }, 'value']
  ]);
  const ref0 = byIdxResult.jsonGraph.uda[DAMA_DB].sources.byIndex[0];
  assert(ref0 && ref0.value, 'DAMA byIndex should return $ref');
  pass('DAMA sources.byIndex returns $refs');

  // Test sources.byId
  const byIdResult = await graph.getAsync([
    ['uda', DAMA_DB, 'sources', 'byId', [s1.id, s2.id], ['name', 'display_name', 'type']]
  ]);
  const source1 = byIdResult.jsonGraph.uda[DAMA_DB].sources.byId[s1.id];
  assert(source1.name === 'Test Source 1', `Expected 'Test Source 1', got '${source1.name}'`);
  assert(source1.type === 'csv', `Expected type 'csv', got '${source1.type}'`);
  pass('DAMA sources.byId returns column values');

  // Cleanup
  await db.query(`DELETE FROM ${tbl} WHERE source_id = ANY($1)`, [[s1.id, s2.id]]);
  pass('DAMA sources cleanup complete');
}

async function testDamaHiddenSourceTypes() {
  console.log('\n--- DAMA Mode: hidden source types ---');

  const { getDb } = require('../src/db/index');
  const { setSettings } = require('../src/routes/uda/uda.tasks.controller');
  const db = getDb(DAMA_DB);
  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';

  const { rows: [real] } = await db.query(
    `INSERT INTO ${tbl} (name, type) VALUES ($1, $2) RETURNING source_id AS id`,
    ['Hidden Types Real Source', 'csv']
  );
  const { rows: [upload] } = await db.query(
    `INSERT INTO ${tbl} (name, type) VALUES ($1, $2) RETURNING source_id AS id`,
    ['Hidden Types Upload Source', 'file_upload']
  );

  const lengthOf = async (collection) => {
    const res = await graph.getAsync([['uda', DAMA_DB, collection, 'length']]);
    return res.jsonGraph.uda[DAMA_DB][collection].length;
  };
  const idsOf = async (collection, len) => {
    const res = await graph.getAsync([
      ['uda', DAMA_DB, collection, 'byIndex', { from: 0, to: len - 1 }, 'value']
    ]);
    const byIndex = res.jsonGraph.uda[DAMA_DB][collection].byIndex;
    return Object.values(byIndex)
      .map(ref => ref?.value?.[4])
      .filter(id => id != null)
      .map(Number);
  };

  // Default (no `hidden_source_types` set): file_upload is excluded.
  const defaultLen = await lengthOf('sources');
  const defaultIds = await idsOf('sources', defaultLen);
  assert(defaultIds.includes(real.id), 'default listing should include a normal source');
  assert(!defaultIds.includes(upload.id), 'default listing should exclude a file_upload source');
  assert(defaultIds.length === defaultLen,
    `length (${defaultLen}) must agree with byIndex (${defaultIds.length}) — a mismatch leaves null holes in the list`);
  pass('file_upload sources are excluded from sources.length/byIndex by default');

  // sourcesAll is the same enumeration with nothing hidden.
  const allLen = await lengthOf('sourcesAll');
  const allIds = await idsOf('sourcesAll', allLen);
  assert(allIds.includes(upload.id), 'sourcesAll should include the file_upload source');
  assert(allLen === defaultLen + 1, `sourcesAll (${allLen}) should be one longer than sources (${defaultLen})`);
  pass('sourcesAll returns the unfiltered enumeration');

  // An explicit empty list means "hide nothing" and must beat the default.
  // The test harness is a bare Falcor Router (no model cache), so a settings
  // write is visible to the very next get.
  await setSettings(DAMA_DB, JSON.stringify({ hidden_source_types: [] }));
  const shownLen = await lengthOf('sources');
  assert(shownLen === allLen, `with hidden_source_types: [] sources (${shownLen}) should match sourcesAll (${allLen})`);
  pass('an explicit hidden_source_types: [] is honoured over the default');

  await setSettings(DAMA_DB, JSON.stringify({}));
  await db.query(`DELETE FROM ${tbl} WHERE source_id = ANY($1)`, [[real.id, upload.id]]);
  pass('hidden source type cleanup complete');
}

async function testDamaModeHiddenCategories() {
  console.log('\n--- DAMA Mode: hidden categories (lifecycle listing) ---');

  const { getDb } = require('../src/db/index');
  const { setSettings } = require('../src/routes/uda/uda.tasks.controller');
  const db = getDb(DAMA_DB);
  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';

  // Three shapes that matter:
  //  prod    — a subject area only, must always show
  //  sandbox — a lifecycle name only, must hide when that name is hidden
  //  both    — a subject area AND a lifecycle name. This is the one the OLD
  //            `every` rule could never hide without also hiding the subject
  //            area, and it is why the rule had to become `some`.
  const mk = async (name, categories) => {
    const { rows: [r] } = await db.query(
      `INSERT INTO ${tbl} (name, type, categories) VALUES ($1, $2, $3) RETURNING source_id AS id`,
      [name, 'csv_dataset', categories === null ? null : JSON.stringify(categories)]
    );
    return r.id;
  };
  // Defensive pre-clean: an aborted earlier run must not poison this one.
  await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'HC %'`);
  try {
    const prod    = await mk('HC Production Source', [['Built Environment', 'BILD']]);
    const sandbox = await mk('HC Sandbox Source', [['Sandbox']]);
    const both    = await mk('HC Mixed Source', [['Built Environment', 'BILD'], ['Data Processing', 'Buildings']]);
    const noCats  = await mk('HC Uncategorized Source', null);

    const lengthOf = async (collection) => {
      const res = await graph.getAsync([['uda', DAMA_DB, collection, 'length']]);
      return res.jsonGraph.uda[DAMA_DB][collection].length;
    };
    const idsOf = async (collection) => {
      const len = await lengthOf(collection);
      const res = await graph.getAsync([
        ['uda', DAMA_DB, collection, 'byIndex', { from: 0, to: len - 1 }, 'value']
      ]);
      const byIndex = res.jsonGraph.uda[DAMA_DB][collection].byIndex;
      const ids = Object.values(byIndex).map(ref => ref?.value?.[4]).filter(id => id != null).map(Number);
      return { len, ids };
    };

    // Default is EMPTY — an env that has not opted in must be untouched.
    await setSettings(DAMA_DB, JSON.stringify({}));
    const base = await idsOf('sources');
    assert(base.ids.includes(prod) && base.ids.includes(sandbox) && base.ids.includes(both) && base.ids.includes(noCats),
      'with no hidden_categories set, every source is listed');
    pass('hidden_categories defaults to empty — no env changes behaviour on deploy');

    // Hiding one lifecycle name hides that source and nothing else.
    await setSettings(DAMA_DB, JSON.stringify({ hidden_categories: ['Sandbox'] }));
    const sb = await idsOf('sources');
    assert(!sb.ids.includes(sandbox), 'a Sandbox source is excluded');
    assert(sb.ids.includes(prod) && sb.ids.includes(both), 'other sources are untouched');
    assert(sb.ids.length === sb.len,
      `length (${sb.len}) must agree with byIndex (${sb.ids.length}) — a mismatch leaves null holes in the list`);
    pass('hidden_categories excludes by category top-level');

    // THE REGRESSION LOCK for the rule change: ANY, not EVERY. `both` carries a
    // shown subject area as well as the hidden lifecycle name; the old rule kept
    // it visible, the new rule hides it.
    await setSettings(DAMA_DB, JSON.stringify({ hidden_categories: ['Data Processing'] }));
    const dp = await idsOf('sources');
    assert(!dp.ids.includes(both),
      'a source carrying BOTH a shown area and a hidden lifecycle must hide — the rule is ANY, not EVERY');
    assert(dp.ids.includes(prod), 'the shown subject area itself is not hidden by association');
    pass('the hide rule is ANY of the top-levels, not EVERY');

    // Only the TOP-LEVEL matters — a subcategory colliding with a hidden name must not hide.
    await setSettings(DAMA_DB, JSON.stringify({ hidden_categories: ['Buildings'] }));
    const sub = await idsOf('sources');
    assert(sub.ids.includes(both), 'a match on a SUBcategory must not hide the source');
    pass('only categories[i][0] is matched');

    // Uncategorized rows are not swept up by the server — the client decides.
    await setSettings(DAMA_DB, JSON.stringify({ hidden_categories: ['Sandbox', 'Data Processing'] }));
    const un = await idsOf('sources');
    assert(un.ids.includes(noCats), 'a source with NULL categories is not excluded server-side');
    pass('NULL categories are left to the client');

    // sourcesAll still bypasses everything.
    const all = await idsOf('sourcesAll');
    assert(all.ids.includes(sandbox) && all.ids.includes(both), 'sourcesAll ignores hidden_categories');
    pass('sourcesAll returns the unfiltered enumeration');

    // byId is never filtered — a hidden source must still load on its own page.
    const byId = await graph.getAsync([['uda', DAMA_DB, 'sources', 'byId', sandbox, 'name']]);
    assert(byId.jsonGraph.uda[DAMA_DB].sources.byId[sandbox]?.name === 'HC Sandbox Source',
      'a hidden source must still resolve through sources.byId');
    pass('sources.byId is not filtered');

    // Malformed value falls back to the default (empty) rather than throwing.
    await setSettings(DAMA_DB, JSON.stringify({ hidden_categories: 'Sandbox' }));
    const bad = await idsOf('sources');
    assert(bad.len === base.len, `a malformed hidden_categories should fall back to the default (${bad.len} vs ${base.len})`);
    pass('a malformed hidden_categories falls back to the default');

    // Types and categories compose — both clauses in one WHERE, params in order.
    const { rows: [up] } = await db.query(
      `INSERT INTO ${tbl} (name, type, categories) VALUES ($1, $2, $3) RETURNING source_id AS id`,
      ['HC Upload Source', 'file_upload', JSON.stringify([['Uploaded File']])]
    );
    await setSettings(DAMA_DB, JSON.stringify({ hidden_categories: ['Sandbox'] }));
    const combo = await idsOf('sources');
    assert(!combo.ids.includes(up), 'the default hidden TYPE still applies alongside hidden categories');
    assert(!combo.ids.includes(sandbox), 'the hidden CATEGORY still applies alongside hidden types');
    pass('hidden types and hidden categories compose in one query');

    await setSettings(DAMA_DB, JSON.stringify({}));
    await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'HC %'`);
    pass('hidden categories cleanup complete');
  } finally {
    // A failed assertion must not leave rows behind — they poison the next
    // run, and the tests that run BEFORE this one, with phantom sources.
    await setSettings(DAMA_DB, JSON.stringify({}));
    await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'HC %'`);
  }
}


async function testDamaModeNewSourceDefaults() {
  console.log('\n--- DAMA Mode: new-source category defaults (sandbox by default) ---');

  const { getDb } = require('../src/db/index');
  const { setSettings } = require('../src/routes/uda/uda.tasks.controller');
  const { createDamaSource } = require('../src/dama/upload/metadata');
  const db = getDb(DAMA_DB);
  const tbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';

  const catsOf = async (id) => {
    const { rows: [r] } = await db.query(`SELECT categories FROM ${tbl} WHERE source_id = $1`, [id]);
    const c = r.categories;
    return typeof c === 'string' ? JSON.parse(c) : c;
  };
  // Defensive pre-clean: an aborted earlier run must not poison this one.
  await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'NSD %'`);
  try {
    const made = [];
    const mk = async (values) => { const r = await createDamaSource(values, DAMA_DB); made.push(r.source_id); return r; };

    await setSettings(DAMA_DB, JSON.stringify({}));

    // No categories supplied → lands in Sandbox.
    const bare = await mk({ name: 'NSD Bare Source', type: 'csv_dataset' });
    assert(JSON.stringify(await catsOf(bare.source_id)) === JSON.stringify([['Sandbox']]),
      'a source created with no categories lands in Sandbox');
    pass('new sources default to Sandbox');

    // An explicit choice always wins.
    const chosen = await mk({ name: 'NSD Chosen Source', type: 'csv_dataset', categories: [['Built Environment', 'BILD']] });
    assert(JSON.stringify(await catsOf(chosen.source_id)) === JSON.stringify([['Built Environment', 'BILD']]),
      'supplied categories are untouched');
    pass('an explicit category beats the default');

    // Upload rows are excluded — they carry their own marker and are hidden by type.
    const upload = await mk({ name: 'NSD Upload Source', type: 'file_upload' });
    assert(await catsOf(upload.source_id) == null,
      'a file_upload source does not get Sandbox stamped on it');
    pass('file_upload rows are exempt from the default');

    // An env can opt out entirely and get the old behaviour back.
    await setSettings(DAMA_DB, JSON.stringify({ default_new_source_categories: [] }));
    const optOut = await mk({ name: 'NSD Opt Out Source', type: 'csv_dataset' });
    assert(await catsOf(optOut.source_id) == null,
      'an explicit [] restores the pre-change behaviour (arrive uncategorized)');
    pass('default_new_source_categories: [] is honoured');

    // A custom landing place is honoured.
    await setSettings(DAMA_DB, JSON.stringify({ default_new_source_categories: [['Staging']] }));
    const custom = await mk({ name: 'NSD Custom Source', type: 'csv_dataset' });
    assert(JSON.stringify(await catsOf(custom.source_id)) === JSON.stringify([['Staging']]),
      'a configured landing category is used');
    pass('a custom default landing category is honoured');

    // Malformed setting falls back rather than throwing.
    await setSettings(DAMA_DB, JSON.stringify({ default_new_source_categories: 'Sandbox' }));
    const malformed = await mk({ name: 'NSD Malformed Source', type: 'csv_dataset' });
    assert(JSON.stringify(await catsOf(malformed.source_id)) === JSON.stringify([['Sandbox']]),
      'a malformed setting falls back to the default');
    pass('a malformed default_new_source_categories falls back');

    await setSettings(DAMA_DB, JSON.stringify({}));
    await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'NSD %'`);
    pass('new-source default cleanup complete');
  } finally {
    // A failed assertion must not leave rows behind — they poison the next
    // run, and the tests that run BEFORE this one, with phantom sources.
    await setSettings(DAMA_DB, JSON.stringify({}));
    await db.query(`DELETE FROM ${tbl} WHERE name LIKE 'NSD %'`);
  }
}


async function testDamaModeViewsCrud() {
  console.log('\n--- DAMA Mode: Views CRUD ---');

  const { getDb } = require('../src/db/index');
  const db = getDb(DAMA_DB);

  const srcTbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const viewTbl = db.type === 'postgres' ? 'data_manager.views' : 'views';

  // Create a source first (views FK to sources)
  const { rows: [src] } = await db.query(
    `INSERT INTO ${srcTbl} (name, type) VALUES ($1, $2) RETURNING source_id AS id`,
    ['View Test Source', 'csv']
  );

  // Create views
  const { rows: [v1] } = await db.query(
    `INSERT INTO ${viewTbl} (source_id, table_schema, table_name, version) VALUES ($1, $2, $3, $4) RETURNING view_id AS id`,
    [src.id, 'public', 'test_data_v1', '1']
  );
  const { rows: [v2] } = await db.query(
    `INSERT INTO ${viewTbl} (source_id, table_schema, table_name, version) VALUES ($1, $2, $3, $4) RETURNING view_id AS id`,
    [src.id, 'public', 'test_data_v2', '2']
  );

  // Test views.length per source
  const lenResult = await graph.getAsync([
    ['uda', DAMA_DB, 'sources', 'byId', src.id, 'views', 'length']
  ]);
  const viewLen = lenResult.jsonGraph.uda[DAMA_DB].sources.byId[src.id].views.length;
  assert(viewLen === 2, `Expected 2 views, got ${viewLen}`);
  pass('DAMA views.length per source works');

  // Test views.byIndex
  const byIdxResult = await graph.getAsync([
    ['uda', DAMA_DB, 'sources', 'byId', src.id, 'views', 'byIndex', { from: 0, to: 1 }, 'value']
  ]);
  const vRef0 = byIdxResult.jsonGraph.uda[DAMA_DB].sources.byId[src.id].views.byIndex[0];
  assert(vRef0 && vRef0.value, 'DAMA views.byIndex should return $ref');
  pass('DAMA views.byIndex returns $refs');

  // Test views.byId
  const viewResult = await graph.getAsync([
    ['uda', DAMA_DB, 'views', 'byId', [v1.id, v2.id], ['table_schema', 'table_name', 'version']]
  ]);
  const view1 = viewResult.jsonGraph.uda[DAMA_DB].views.byId[v1.id];
  assert(view1.table_name === 'test_data_v1', `Expected 'test_data_v1', got '${view1.table_name}'`);
  assert(view1.version === '1', `Expected version '1', got '${view1.version}'`);
  pass('DAMA views.byId returns column values');

  // Cleanup (cascade delete: deleting source deletes views)
  await db.query(`DELETE FROM ${srcTbl} WHERE source_id = $1`, [src.id]);
  pass('DAMA views cleanup complete');
}

// ============================================= time-filter unit tests =============================================

/**
 * Pure unit tests for the `op: 'time'` filter — validators, value extractor,
 * and SQL builder. No database required; tests assert SQL string shape and
 * placeholder/value count parity.
 */
async function testTimeFilter() {
  console.log('\n--- Unit: time-filter validation ---');
  const { validateTimeFilter, extractTimeFilterValues, buildTimeFilterSQL } = require('../src/routes/uda/time-filter');
  const { getValuesFromGroup, handleFilterGroups } = require('../src/routes/uda/utils');

  // ── validators ─────────────────────────────────────────────────────────
  assert(validateTimeFilter({}).ok, 'empty value object validates');
  assert(validateTimeFilter({ tz: 'America/New_York' }).ok, 'IANA tz validates');
  assert(validateTimeFilter({ tz: 'UTC' }).ok, 'UTC tz validates');
  assert(validateTimeFilter({ tz: 'Etc/GMT+5' }).ok, 'Etc/GMT+5 tz validates');
  assert(validateTimeFilter({ tz: 'Bad/tz; DROP TABLE x' }).error, 'malformed tz rejected');
  pass('tz validation accepts/rejects expected forms');

  // range kinds
  assert(validateTimeFilter({ ranges: [{ kind: 'relative', unit: 'day', count: 7, direction: 'past' }] }).ok, 'relative valid');
  assert(validateTimeFilter({ ranges: [{ kind: 'relative', unit: 'fortnight', count: 1, direction: 'past' }] }).error, 'unknown unit rejected');
  assert(validateTimeFilter({ ranges: [{ kind: 'relative', unit: 'day', count: -1, direction: 'past' }] }).error, 'negative count rejected');
  assert(validateTimeFilter({ ranges: [{ kind: 'relative', unit: 'day', count: 7, direction: 'sideways' }] }).error, 'invalid direction rejected');

  assert(validateTimeFilter({ ranges: [{ kind: 'current_period', period: 'week' }] }).ok, 'current_period valid');
  assert(validateTimeFilter({ ranges: [{ kind: 'current_period', period: 'fortnight' }] }).error, 'invalid period rejected');

  assert(validateTimeFilter({ ranges: [{ kind: 'named', name: 'today' }] }).ok, 'named today valid');
  assert(validateTimeFilter({ ranges: [{ kind: 'named', name: 'next-tuesday' }] }).error, 'invalid named rejected');

  assert(validateTimeFilter({ ranges: [{ kind: 'absolute', from: '2024-01-01' }] }).ok, 'absolute from-only valid');
  assert(validateTimeFilter({ ranges: [{ kind: 'absolute', to: '2024-06-30T12:00:00Z' }] }).ok, 'absolute to-only ISO valid');
  assert(validateTimeFilter({ ranges: [{ kind: 'absolute' }] }).error, 'absolute with neither bound rejected');
  assert(validateTimeFilter({ ranges: [{ kind: 'absolute', from: 'yesterday' }] }).error, 'malformed absolute date rejected');

  assert(validateTimeFilter({ ranges: [{ kind: 'instant', at: 'now' }] }).ok, 'instant valid');
  assert(validateTimeFilter({ ranges: [{ kind: 'instant', at: 'soon' }] }).error, 'instant.at != now rejected');

  // dow
  assert(validateTimeFilter({ dow: [0, 6] }).ok, 'dow [0,6] valid');
  assert(validateTimeFilter({ dow: [1, 2, 3, 4, 5] }).ok, 'dow weekdays valid');
  assert(validateTimeFilter({ dow: [7] }).error, 'dow=7 rejected');
  assert(validateTimeFilter({ dow: [-1] }).error, 'dow=-1 rejected');
  assert(validateTimeFilter({ dow: ['Sun'] }).error, 'string dow rejected');

  // timeOfDay
  assert(validateTimeFilter({ timeOfDay: { start: '09:00', end: '17:00' } }).ok, 'timeOfDay 09:00-17:00 valid');
  assert(validateTimeFilter({ timeOfDay: { start: '9:00', end: '17:00' } }).error, 'malformed start (single-digit hour) rejected');
  assert(validateTimeFilter({ timeOfDay: { start: '17:00', end: '09:00' } }).error, 'midnight wrap rejected (v1)');
  assert(validateTimeFilter({ timeOfDay: { start: '09:00', end: '09:00' } }).error, 'zero-width window rejected');

  // compareEnd
  assert(validateTimeFilter({ compareEnd: 'end_at' }).ok, 'compareEnd column name valid');
  assert(validateTimeFilter({ compareEnd: 'end_at; DROP TABLE x' }).error, 'compareEnd with semicolon rejected');
  pass('range / dow / timeOfDay / compareEnd validation');

  // ── value extraction (order matches placeholder order) ────────────────
  // Composition that needs tz (DOW + timeOfDay both reference AT TIME ZONE):
  const v1 = {
    tz: 'America/New_York',
    ranges: [{ kind: 'relative', unit: 'day', count: 7, direction: 'past' }],
    dow: [0, 6],
    timeOfDay: { start: '09:00', end: '17:00' },
  };
  const vals1 = extractTimeFilterValues(v1);
  assert(vals1.length === 5, `expected 5 values, got ${vals1.length}: ${JSON.stringify(vals1)}`);
  assert(vals1[0] === 'America/New_York', 'value[0] is tz');
  assert(vals1[1] === 7, 'value[1] is count');
  assert(Array.isArray(vals1[2]) && vals1[2][0] === 0, 'value[2] is dow array');
  assert(vals1[3] === '09:00' && vals1[4] === '17:00', 'values[3,4] are timeOfDay');

  // No tz-dependent axis → tz slot is skipped. (relative + absolute alone
  // evaluate against now()/literals, no calendar boundary reasoning.)
  const valsNoTz = extractTimeFilterValues({ ranges: [{ kind: 'absolute', from: '2024-01-01', to: '2024-06-30' }] });
  assert(valsNoTz.length === 2, `expected 2 values (no tz, from, to), got ${valsNoTz.length}: ${JSON.stringify(valsNoTz)}`);
  assert(valsNoTz[0] === '2024-01-01' && valsNoTz[1] === '2024-06-30', 'absolute from/to bind first when tz is skipped');

  // Adding a calendar-anchored axis brings tz back at slot 0.
  const valsTz = extractTimeFilterValues({ ranges: [{ kind: 'named', name: 'today' }] });
  assert(valsTz.length === 1 && valsTz[0] === 'UTC', `tz defaults to UTC when needed, got ${JSON.stringify(valsTz)}`);

  pass('extractTimeFilterValues canonical order + conditional tz');

  // ── SQL builder ───────────────────────────────────────────────────────
  // helper: build a fresh ctx and assert the placeholder count we minted
  const build = (value, col, isDms = true, dbType = 'postgres', startIndex = 0) => {
    const ctx = { index: startIndex };
    const sql = buildTimeFilterSQL(value, col, ctx, isDms, dbType);
    return { sql, indexUsed: ctx.index - startIndex };
  };

  // relative past — relative-alone doesn't need tz, so only `count` is bound.
  {
    const { sql, indexUsed } = build({ tz: 'UTC', ranges: [{ kind: 'relative', unit: 'day', count: 7, direction: 'past' }] }, "data->>'event_at'");
    assert(sql.includes("(data->>'event_at')::timestamptz"), 'DMS col cast to timestamptz');
    assert(sql.includes("now() -"), 'relative past uses now() -');
    assert(sql.includes("interval '1 day'"), 'unit "day" inlined');
    assert(sql.includes('$1'), 'relative count gets first placeholder');
    assert(indexUsed === 1, `expected 1 placeholder (count only, tz skipped), got ${indexUsed}`);
  }

  // relative future — same: no calendar boundary, no tz slot.
  {
    const { sql, indexUsed } = build({ ranges: [{ kind: 'relative', unit: 'hour', count: 3, direction: 'future' }] }, 'event_at', false);
    assert(sql.includes("now() +"), 'relative future uses now() +');
    assert(!sql.includes('::timestamptz'), 'non-DMS col not cast');
    assert(sql.includes("interval '1 hour'"), 'unit "hour" inlined');
    assert(indexUsed === 1, `expected 1 placeholder (count only), got ${indexUsed}`);
  }

  // current_period — week
  {
    const { sql } = build({ ranges: [{ kind: 'current_period', period: 'week' }] }, "data->>'created_at'");
    assert(sql.includes("date_trunc('week'"), 'date_trunc(week) emitted');
    assert(sql.includes("AT TIME ZONE $1"), 'tz threaded into AT TIME ZONE');
    assert(sql.includes("interval '1 week'"), 'next-week step inlined');
  }

  // current_period — quarter (3 months step)
  {
    const { sql } = build({ ranges: [{ kind: 'current_period', period: 'quarter' }] }, 'event_at', false);
    assert(sql.includes("date_trunc('quarter'"), 'date_trunc(quarter)');
    assert(sql.includes("interval '3 months'"), 'quarter step uses 3 months');
  }

  // named — today / yesterday / tomorrow
  {
    const today = build({ ranges: [{ kind: 'named', name: 'today' }] }, "data->>'ts'");
    assert(today.sql.includes("date_trunc('day'") && today.sql.includes("interval '1 day'"), 'today uses day trunc');
    assert(!today.sql.includes("- interval"), 'today does NOT subtract');

    const yest = build({ ranges: [{ kind: 'named', name: 'yesterday' }] }, "data->>'ts'");
    assert(yest.sql.includes("- interval '1 day'"), 'yesterday subtracts 1 day');
    // The yesterday hi bound is today's midnight (the bare base expression).
    assert(yest.sql.match(/date_trunc\('day'/g)?.length >= 2, 'yesterday references today-midnight twice');

    const tom = build({ ranges: [{ kind: 'named', name: 'tomorrow' }] }, "data->>'ts'");
    assert(tom.sql.includes("+ interval '1 day'") && tom.sql.includes("interval '2 days'"), 'tomorrow uses +1/+2 days');
  }

  // absolute — both / either bound; absolute alone doesn't need tz.
  {
    const both = build({ ranges: [{ kind: 'absolute', from: '2024-01-01', to: '2024-06-30' }] }, 'event_at', false);
    assert(both.indexUsed === 2, `expected 2 placeholders (from + to, no tz), got ${both.indexUsed}`);
    assert(both.sql.match(/>= \$\d+::timestamptz/) && both.sql.match(/<= \$\d+::timestamptz/), 'absolute casts to timestamptz');

    const onlyFrom = build({ ranges: [{ kind: 'absolute', from: '2024-01-01' }] }, 'event_at', false);
    assert(onlyFrom.indexUsed === 1, `expected 1 placeholder (from only), got ${onlyFrom.indexUsed}`);
    assert(onlyFrom.sql.includes('>=') && !onlyFrom.sql.includes('<= $'), 'from-only emits >= only');
  }

  // instant + compareEnd (schedule case) — uses now()/literals only, no tz.
  {
    const { sql, indexUsed } = build({ ranges: [{ kind: 'instant', at: 'now' }], compareEnd: 'end_at' }, "data->>'start_at'", true);
    assert(sql.includes("(data->>'start_at')::timestamptz <= now()"), 'col <= now()');
    assert(sql.includes("(data->>'end_at')::timestamptz > now()"), 'compareEnd > now() (DMS-cast)');
    assert(indexUsed === 0, `instant binds nothing, got ${indexUsed}`);
  }
  // instant without compareEnd falls back to col <= now()
  {
    const { sql } = build({ ranges: [{ kind: 'instant', at: 'now' }] }, 'event_at', false);
    assert(sql.includes('event_at <= now()'), 'instant w/o compareEnd → col <= now()');
    assert(!sql.includes('>'), 'instant w/o compareEnd has no upper bound');
  }

  // DOW
  {
    const { sql, indexUsed } = build({ dow: [0, 6] }, "data->>'event_at'");
    assert(sql.includes('EXTRACT(DOW FROM'), 'EXTRACT DOW');
    assert(sql.includes('= ANY('), 'DOW uses = ANY()');
    assert(indexUsed === 2, `tz + dow array = 2 placeholders, got ${indexUsed}`);
  }

  // time-of-day
  {
    const { sql, indexUsed } = build({ timeOfDay: { start: '09:00', end: '17:00' } }, "data->>'event_at'");
    assert(sql.includes('::time >='), 'timeOfDay >= ::time');
    assert(sql.includes('::time <'), 'timeOfDay < ::time (open upper bound)');
    assert(indexUsed === 3, `tz + start + end = 3 placeholders, got ${indexUsed}`);
  }

  // composition: 2 ranges OR'd, then ANDed with DOW + timeOfDay
  {
    const value = {
      tz: 'America/New_York',
      ranges: [
        { kind: 'relative', unit: 'day', count: 7, direction: 'past' },
        { kind: 'absolute', from: '2024-04-01', to: '2024-04-30' },
      ],
      dow: [1, 2, 3, 4, 5],
      timeOfDay: { start: '09:00', end: '17:00' },
    };
    const { sql, indexUsed } = build(value, "data->>'event_at'");
    // tz(1) + relative.count(1) + absolute.from(1) + absolute.to(1) + dow(1) + tod.start(1) + tod.end(1) = 7
    assert(indexUsed === 7, `composition placeholder count = 7, got ${indexUsed}`);
    assert(sql.match(/\bOR\b/), 'multiple ranges OR together');
    assert(sql.match(/\bAND\b/), 'axes AND together');

    // values from getValuesFromGroup match the placeholder count
    const vals = getValuesFromGroup({ col: "data->>'event_at'", op: 'time', value });
    assert(vals.length === indexUsed, `values count (${vals.length}) must equal placeholders (${indexUsed})`);
    pass('composition: range × dow × timeOfDay');
  }

  // ── handleFilterGroups end-to-end (placeholder count parity) ─────────
  {
    const filterGroups = {
      op: 'and',
      groups: [
        {
          col: "data->>'event_at'",
          op: 'time',
          value: { ranges: [{ kind: 'relative', unit: 'day', count: 7, direction: 'past' }] },
        },
      ],
    };
    const vals = getValuesFromGroup(filterGroups);
    const { sql } = handleFilterGroups({ filterGroups, isDms: true, startIndex: 0, dbType: 'postgres' });
    // Count UNIQUE $N placeholders — tz is referenced from multiple axes but
    // bound once, so counting all occurrences over-reports.
    const uniquePh = new Set((sql.match(/\$\d+/g) || []));
    assert(uniquePh.size === vals.length, `parity: ${uniquePh.size} unique placeholders vs ${vals.length} bound; sql=${sql}`);
    pass(`handleFilterGroups parity: ${uniquePh.size} unique placeholders match ${vals.length} bound values`);
  }

  // ── unsupported dbType throws ────────────────────────────────────────
  let threw = false;
  try {
    buildTimeFilterSQL({ ranges: [{ kind: 'named', name: 'today' }] }, "data->>'ts'", { index: 0 }, true, 'sqlite');
  } catch (e) {
    threw = /sqlite/.test(e.message);
  }
  assert(threw, 'SQLite path throws');
  pass('Phase 1 throws on SQLite');

  // ── builder rejects invalid input ────────────────────────────────────
  let badThrew = false;
  try {
    buildTimeFilterSQL({ ranges: [{ kind: 'relative', unit: 'fortnight', count: 1, direction: 'past' }] }, 'event_at', { index: 0 }, false, 'postgres');
  } catch (e) {
    badThrew = /unit/.test(e.message);
  }
  assert(badThrew, 'invalid unit throws from builder');
  pass('builder enforces validator');
}

// ======================================= ClickHouse filterGroups join-qualification ================================

/**
 * Regression test for: comparison-series route filters (bare `tmc`/`date`/`epoch`
 * columns from filterGroups) throwing ClickHouse "ambiguous identifier" once a
 * second joined table put a same-named column in scope — e.g. joining both
 * ny_2025_tmc_meta (has `tmc`) and aadt_distributions for weighted-delay
 * calculated columns. handleFilterGroupsCH must qualify bare columns with the
 * base `ds` alias when a join is present, and leave already-qualified refs and
 * calculated expressions untouched. No database required — pure SQL-string test.
 */
async function testFilterGroupsCHJoinQualification() {
  console.log('\n--- Unit: ClickHouse filterGroups join-qualification ---');
  const { handleFilterGroupsCH } = require('../src/routes/uda/query_sets/helpers');

  const filterGroups = {
    op: 'AND',
    groups: [
      { op: 'filter', col: 'tmc', value: ['120-11332'] },
      { op: 'filter', col: 'date', value: ['2026-04-20', '2026-04-21'] },
    ],
  };

  const withoutJoin = handleFilterGroupsCH(filterGroups, false, false);
  assert(withoutJoin.includes("tmc = '120-11332'"), 'no join: bare column left unqualified');
  assert(!withoutJoin.includes('ds.tmc'), 'no join: no ds. prefix added');
  pass('joinPresent=false leaves bare columns unqualified');

  const withJoin = handleFilterGroupsCH(filterGroups, false, true);
  assert(withJoin.includes("ds.tmc = '120-11332'"), 'join present: tmc qualified with ds.');
  assert(withJoin.includes("ds.date IN"), 'join present: date qualified with ds.');
  pass('joinPresent=true qualifies bare columns with ds.');

  // Already-qualified refs and calculated expressions must not get double-prefixed.
  const mixedGroups = {
    op: 'AND',
    groups: [
      { op: 'filter', col: 'table1.tmc', value: ['120-11332'] },
      { op: 'gt', col: 'toYear(ds.date)', value: [2025] },
    ],
  };
  const mixed = handleFilterGroupsCH(mixedGroups, false, true);
  assert(mixed.includes('table1.tmc ='), 'already-qualified column left as-is');
  assert(!mixed.includes('ds.table1.tmc'), 'already-qualified column not double-prefixed');
  assert(mixed.includes('toYear(ds.date) >'), 'function-call expression left as-is');
  pass('already-qualified refs and expressions are not re-qualified');
}

// ======================================= ClickHouse output-column aliasing =========================================

/**
 * Regression test for: a plain joined column (e.g. `ds.tmc`) coming back
 * `undefined` in the response row whenever the bare name collides with a
 * same-named column on a *joined* table (e.g. ny_2025_tmc_meta also has
 * `tmc`, used as the join key). Confirmed live against ClickHouse: it keeps
 * the table qualifier in the query's default output-column name only when
 * that bare name is ambiguous across the joined tables — `ds.epoch` (no
 * collision) comes back keyed "epoch", `ds.tmc` (collides with table1.tmc)
 * comes back keyed "ds.tmc" — but getResponseColumnName() always looks up
 * the bare name. withExplicitAlias forces every unaliased attribute to carry
 * its own explicit `AS <bare_name>`, so the output key never depends on
 * ClickHouse's collision-dependent default. No database required — pure
 * SQL-string test.
 */
async function testClickHouseExplicitAliasing() {
  console.log('\n--- Unit: ClickHouse output-column aliasing ---');
  const { withExplicitAlias } = require('../src/routes/uda/query_sets/clickhouse');

  assert(withExplicitAlias('ds.tmc') === 'ds.tmc as tmc',
    'qualified column with no collision risk gets an explicit bare alias');
  assert(withExplicitAlias('ds.epoch') === 'ds.epoch as epoch',
    'qualified column gets an explicit bare alias even with no known collision');
  assert(withExplicitAlias('tmc') === 'tmc as tmc',
    'bare unqualified column gets an explicit self-alias');
  pass('unaliased plain columns get an explicit bare-name alias');

  const calc = '(greatest(0, ds.travel_time_all_vehicles - 1) / 3600) as hours_of_delay_sum';
  assert(withExplicitAlias(calc) === calc,
    'already-aliased calculated column is left untouched');
  pass('already-aliased expressions are not re-aliased');
}

// ======================================= ClickHouse ungrouped-aggregate fan-out length =============================

/**
 * Regression test for old-reports-conversion.md round 18/19's Route Info Box
 * pagination bug: with '__series' dropped from groupBy and no other groupBy
 * dimension, simpleFilterLength's seriesVariants branch always fell back to
 * `count(*)` (the raw filtered epoch-row count, e.g. "Rows 1 to 50 of 100493")
 * instead of the single aggregated row each arm's real query (avg(...), no GROUP
 * BY at all) actually produces. `ungroupedAggregate: true` (set by
 * buildUdaConfig.js when every shown column is a real aggregate fn) now makes
 * each arm contribute a literal 1 instead of scanning the table. Stubs
 * ctx.db.query to capture the generated SQL — no live ClickHouse connection
 * needed; buildJoin({join: {}}) is a pure no-op with an empty join.
 */
async function testClickHouseUngroupedAggregateFanoutLength() {
  console.log('\n--- Unit: ClickHouse ungrouped-aggregate fan-out length ---');
  const { simpleFilterLength } = require('../src/routes/uda/query_sets/clickhouse');

  let capturedSql = null;
  const fakeDb = {
    query: async ({ query }) => {
      capturedSql = query;
      return { json: async () => ({ data: [{ numRows: 999 }] }) };
    },
  };
  const ctx = { db: fakeDb, table_schema: 'avail', table_name: 'npmrds' };

  const aggOptions = JSON.stringify({
    groupBy: ['__series'],
    ungroupedAggregate: true,
    seriesVariants: [
      { label: 'Route A', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['120-11332'] }] } },
      { label: 'Route B', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['120-11333'] }] } },
    ],
  });
  const numRows = await simpleFilterLength(ctx, aggOptions);
  assert(numRows === 999, `Expected the stub's canned count to pass through untouched, got ${numRows}`);
  assert(capturedSql === 'SELECT 1 + 1 AS numRows',
    `Expected each ungrouped-aggregate arm to contribute a literal 1 (no table scan), got: ${capturedSql}`);
  pass('ungroupedAggregate arms contribute a literal 1 each, not a raw filtered-row count(*)');

  // Without the flag (a plain passthrough arm — testSeriesFanout's real-world case),
  // the pre-fix count(*) behavior must be unchanged.
  const passthroughOptions = JSON.stringify({
    groupBy: ['__series'],
    seriesVariants: [
      { label: 'Route A', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['120-11332'] }] } },
    ],
  });
  await simpleFilterLength(ctx, passthroughOptions);
  assert(capturedSql.includes('count(*)'),
    `Expected count(*) fallback preserved when ungroupedAggregate is absent, got: ${capturedSql}`);
  pass('plain passthrough arms (no ungroupedAggregate flag) keep the raw count(*) behavior');
}

// ======================================= ClickHouse __ANCHOR__(...) substitution ====================================

/**
 * Regression/feature test for old-reports-conversion.md round 24's Route Compare
 * Component delta column. Each comparison-series arm runs as a fully independent
 * query (arms are UNION ALL'd together only after each has already executed), so a
 * window function embedded in one arm's SELECT can never see another arm's row —
 * confirmed live: an earlier attempt using `first_value(...) OVER (ORDER BY
 * (__series != 'anchor label'))` always returned the arm's own value, so every
 * row's delta came back as exactly 0. `__ANCHOR__(<expr>)` fixes this by asking
 * for `<expr>` evaluated against the FIRST series variant's own filter specifically
 * (dms-server's own convention for "the anchor/main row", mirroring the old NPMRDS
 * tool's own "first selected route is Main"), spliced in as a self-contained scalar
 * subquery — no cross-arm visibility needed. Stubs ctx.db.query to capture the
 * generated SQL; no live ClickHouse connection needed.
 */
async function testClickHouseAnchorSubstitution() {
  console.log('\n--- Unit: ClickHouse __ANCHOR__(...) substitution (Route Compare Component delta) ---');
  const { simpleFilter } = require('../src/routes/uda/query_sets/clickhouse');

  let capturedSql = null;
  const fakeDb = {
    query: async ({ query }) => {
      capturedSql = query;
      return { json: async () => ({ data: [] }) };
    },
  };
  const ctx = { db: fakeDb, table_schema: 'avail', table_name: 'npmrds' };

  const options = JSON.stringify({
    groupBy: ['__series'],
    seriesVariants: [
      { label: 'Route A', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['route-a'] }] } },
      { label: 'Route B', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['route-b'] }] } },
    ],
  });
  const attributes = [
    'avg(speed) as speed',
    '(avg(speed) - __ANCHOR__(avg(speed))) / __ANCHOR__(avg(speed)) * 100 as speed_delta',
    '__series',
  ];
  await simpleFilter(ctx, options, attributes, { from: 0, to: 9 });

  assert(!capturedSql.includes('__ANCHOR__'),
    `Expected every __ANCHOR__(...) marker to be substituted away, got: ${capturedSql}`);

  const armSqls = capturedSql.split('UNION ALL');
  assert(armSqls.length === 2, `Expected 2 UNION ALL arms, got ${armSqls.length}: ${capturedSql}`);
  const [armA, armB] = armSqls;
  assert(armA.includes(`'route-a'`) && !armA.includes(`'route-b'`),
    `Route A IS the anchor — its arm should only ever reference 'route-a' (its own filter and the anchor's, since they're the same row), got: ${armA}`);
  pass('the anchor arm compares against itself only — no reference to any other arm\'s filter');

  assert(armB.includes(`'route-b'`) && armB.includes(`'route-a'`),
    `Route B's arm should keep its OWN filter ('route-b') for its own row while the __ANCHOR__ subqueries use the FIRST variant's filter ('route-a'), got: ${armB}`);
  const armBAnchorRefs = (armB.match(/'route-a'/g) || []).length;
  assert(armBAnchorRefs === 2,
    `Expected exactly 2 references to the anchor's filter in Route B's arm (one per __ANCHOR__ call — numerator and denominator), got ${armBAnchorRefs}: ${armB}`);
  const armBOwnFilterRefs = (armB.match(/'route-b'/g) || []).length;
  assert(armBOwnFilterRefs === 1,
    `Expected exactly 1 reference to Route B's own filter (its arm WHERE, untouched by the anchor substitution), got ${armBOwnFilterRefs}: ${armB}`);
  pass('a non-anchor arm keeps its own filter for its own row, but resolves __ANCHOR__(...) against the FIRST variant\'s filter — the actual bug this fixes');

  // No __ANCHOR__ marker anywhere → no anchor WHERE is even built (buildCombinedWhereCH
  // isn't called an extra time) and the SQL is the same shape as any ordinary fan-out.
  capturedSql = null;
  await simpleFilter(ctx, options, ['avg(speed) as speed', '__series'], { from: 0, to: 9 });
  assert(!capturedSql.includes('SELECT avg(speed) FROM') || capturedSql.match(/SELECT avg\(speed\)/g).length === 2,
    `Expected exactly one top-level "SELECT avg(speed)" per arm (2 total) with no extra anchor subqueries when no column uses __ANCHOR__, got: ${capturedSql}`);
  pass('queries with no __ANCHOR__ marker are unaffected — no anchor subquery is built or spliced in');
}

// ================================== ClickHouse comparison-series difference mode ===================================

/**
 * Feature tests for options.seriesCombine = { mode: 'difference', invert? } —
 * the platform half of converting the old NPMRDS tool's Route Difference Graph
 * and TMC Difference Grid (dms-template old-reports-conversion round 52;
 * library task comparison-series-difference-mode.md). Instead of UNION ALL-ing
 * the comparison-series arms, the FIRST variant (the anchor/"Main" — the same
 * convention __ANCHOR__ uses) is INNER JOINed to every other arm on the
 * group-by columns and each value column returns as `anchor - variant` ("Main
 * minus Compare"; invert flips it). INNER JOIN = only buckets present in both
 * arms, the old tool's exact alignment semantics — per x-bucket for bar
 * graphs, per (tmc, bucket) for grids. Stubs ctx.db.query to capture the
 * generated SQL; no live ClickHouse connection needed.
 */
async function testClickHouseSeriesCombineDifference() {
  console.log('\n--- Unit: ClickHouse comparison-series difference combine mode ---');
  const { simpleFilter } = require('../src/routes/uda/query_sets/clickhouse');

  let capturedSql = null;
  const fakeDb = {
    query: async ({ query }) => {
      capturedSql = query;
      return { json: async () => ({ data: [] }) };
    },
  };
  const ctx = { db: fakeDb, table_schema: 'avail', table_name: 'npmrds' };

  const variants = (n) => [
    { label: 'Route A', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['route-a'] }] } },
    { label: 'Route B', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['route-b'] }] } },
    { label: 'Route C', filterGroups: { op: 'AND', groups: [{ col: 'tmc', op: 'filter', value: ['route-c'] }] } },
  ].slice(0, n);

  const mkOptions = (extra = {}) => JSON.stringify({
    groupBy: ['epoch', '__series'],
    seriesVariants: variants(2),
    seriesCombine: { mode: 'difference' },
    ...extra,
  });
  const attrs = ['epoch', 'avg(speed) as speed', '__series'];

  // 1. Basic 2-arm difference
  await simpleFilter(ctx, mkOptions(), attrs, { from: 0, to: 9 });
  assert(capturedSql.includes('INNER JOIN'), `expected INNER JOIN, got: ${capturedSql}`);
  assert(capturedSql.includes('(anchor.speed - compare.speed) as speed'),
    `expected anchor-minus-compare ("Main minus Compare") value column, got: ${capturedSql}`);
  assert(capturedSql.includes('compare.epoch = anchor.epoch'),
    `expected the join keyed on the group-by column, got: ${capturedSql}`);
  assert(!capturedSql.includes('UNION ALL'),
    `2 variants = a single joined SELECT, no UNION ALL, got: ${capturedSql}`);
  assert(capturedSql.includes('compare.__series as __series'),
    `expected the compare arm's own (composed) label to become the series, got: ${capturedSql}`);
  assert(capturedSql.includes(`'Route A − Route B'`),
    `expected the series label to compose both arms in anchor-minus-compare order (self-explanatory on a lone hover), got: ${capturedSql}`);
  assert(capturedSql.includes(`'route-a'`) && capturedSql.includes(`'route-b'`),
    `expected both arms' own filters present (anchor + compare), got: ${capturedSql}`);
  pass('difference mode joins the compare arm to the anchor arm on the group-by column and diffs the value column');

  // 2. invert flips the subtraction direction (converted reports whose Main
  // sits later in the page's route list than its Compare) — the composed
  // label must flip the same way, or the tooltip text would claim the wrong
  // subtraction order.
  capturedSql = null;
  await simpleFilter(ctx, mkOptions({ seriesCombine: { mode: 'difference', invert: true } }), attrs, { from: 0, to: 9 });
  assert(capturedSql.includes('(compare.speed - anchor.speed) as speed'),
    `expected the inverted subtraction, got: ${capturedSql}`);
  assert(capturedSql.includes(`'Route B − Route A'`),
    `expected the composed label order to flip along with the subtraction under invert, got: ${capturedSql}`);
  pass('invert: true flips the subtraction direction and the composed label order');

  // 3. 3 variants → one joined SELECT per non-anchor arm, UNION ALL'd
  capturedSql = null;
  await simpleFilter(ctx, mkOptions({ seriesVariants: variants(3) }), attrs, { from: 0, to: 9 });
  const joined = capturedSql.split('UNION ALL');
  assert(joined.length === 2, `expected 2 joined selects for 3 variants, got ${joined.length}: ${capturedSql}`);
  assert(joined[0].includes(`'Route A − Route B'`) && joined[1].includes(`'Route A − Route C'`),
    `expected one composed "Main vs compare" difference label per non-anchor arm, got: ${capturedSql}`);
  const anchorFilterRefs = (capturedSql.match(/'route-a'/g) || []).length;
  assert(anchorFilterRefs === 2,
    `expected the anchor arm spliced into each of the 2 joined selects, got ${anchorFilterRefs} refs: ${capturedSql}`);
  pass('3 variants produce one difference series per non-anchor arm, each joined to the same anchor');

  // 4. Fewer than 2 resolved variants → no rows, no query (old tool renders
  // empty below 2 routes)
  capturedSql = null;
  const single = await simpleFilter(ctx, mkOptions({ seriesVariants: variants(1) }), attrs, { from: 0, to: 9 });
  assert(Array.isArray(single) && single.length === 0, `expected [], got ${JSON.stringify(single)}`);
  assert(capturedSql === null, `expected no query at all for <2 variants, got: ${capturedSql}`);
  pass('fewer than 2 resolved variants returns no rows without querying');

  // 5. Grid shape: two group-by columns → both are join keys (per-(tmc,
  // bucket) alignment, the TMC Difference Grid grain)
  capturedSql = null;
  await simpleFilter(ctx, mkOptions({ groupBy: ['tmc', 'epoch', '__series'] }),
    ['tmc', 'epoch', 'avg(speed) as speed', '__series'], { from: 0, to: 9 });
  assert(capturedSql.includes('compare.tmc = anchor.tmc') && capturedSql.includes('compare.epoch = anchor.epoch'),
    `expected the join keyed on BOTH group-by columns, got: ${capturedSql}`);
  pass('grid shape joins on every group-by column — per-(tmc, bucket) alignment');

  // 6. Calculated group-by column: groupBy carries the raw expression (client
  // refName), attributes carry `<expr> as <alias>` (client reqName) — the key
  // is classified by expression match and joined by its alias, and only the
  // measure is diffed.
  capturedSql = null;
  await simpleFilter(ctx, mkOptions({ groupBy: ['intDiv(epoch, 3)', '__series'] }),
    ['intDiv(epoch, 3) as epoch_15', 'avg(speed) as speed', '__series'], { from: 0, to: 9 });
  assert(capturedSql.includes('compare.epoch_15 = anchor.epoch_15'),
    `expected the calculated group-by joined by its alias, got: ${capturedSql}`);
  assert(capturedSql.includes('(anchor.speed - compare.speed) as speed')
    && !capturedSql.includes('anchor.epoch_15 -'),
    `expected only the measure diffed, never the key, got: ${capturedSql}`);
  assert(!capturedSql.includes('__gb_0'),
    `an expression-covered group-by must not ALSO get a synthetic __gb_N alias, got: ${capturedSql}`);
  pass('a calculated group-by is a join key (matched by expression), not a diffed value');

  // 7. Unprojected group-by → synthetic __gb_N alias keeps the join key
  // deterministic (unaliased, the subquery output name would be whatever CH
  // derives from the expression text)
  capturedSql = null;
  await simpleFilter(ctx, mkOptions(), ['avg(speed) as speed', '__series'], { from: 0, to: 9 });
  assert(capturedSql.includes('epoch as __gb_0'),
    `expected the unprojected group-by aliased __gb_0 inside the arms, got: ${capturedSql}`);
  assert(capturedSql.includes('compare.__gb_0 = anchor.__gb_0'),
    `expected the synthetic alias used as the join key, got: ${capturedSql}`);
  pass('an unprojected group-by gets a synthetic __gb_N alias and joins on it');

  // 8. Ungrouped aggregate arms (groupBy = the series discriminator only) →
  // each arm is a single aggregate row; CROSS JOIN yields the scalar
  // difference (CH's ON clause only accepts equi-conditions, so ON 1=1 is not
  // an option)
  capturedSql = null;
  await simpleFilter(ctx, mkOptions({ groupBy: ['__series'] }), ['avg(speed) as speed', '__series'], { from: 0, to: 9 });
  assert(capturedSql.includes('CROSS JOIN'),
    `expected CROSS JOIN for single-row aggregate arms, got: ${capturedSql}`);
  assert(capturedSql.includes('(anchor.speed - compare.speed) as speed'),
    `expected the scalar difference, got: ${capturedSql}`);
  pass('ungrouped aggregate arms cross-join into a scalar difference');

  // 9. No combine key → the plain UNION ALL fan-out is byte-for-byte the same
  // code path as before
  capturedSql = null;
  await simpleFilter(ctx, JSON.stringify({ groupBy: ['epoch', '__series'], seriesVariants: variants(2) }),
    attrs, { from: 0, to: 9 });
  assert(capturedSql.includes('UNION ALL') && !capturedSql.includes('INNER JOIN'),
    `expected the plain fan-out untouched without seriesCombine, got: ${capturedSql}`);
  pass('the plain UNION ALL fan-out is untouched when no combine mode is requested');

  // 10. The Postgres/SQLite fan-out refuses loudly instead of silently
  // UNION ALL-ing as if the mode wasn't requested (a difference chart
  // rendering two stacked raw series looks plausible enough to ship unnoticed)
  const pg = require('../src/routes/uda/query_sets/postgres');
  let pgError = null;
  try {
    await pg.simpleFilter(
      { db: { type: 'sqlite', query: async () => ({ rows: [] }) }, table_schema: 'main', table_name: 't', isDms: false },
      mkOptions(), ['avg(speed) as speed', '__series'], { from: 0, to: 9 });
  } catch (e) { pgError = e; }
  assert(pgError && /difference mode.*ClickHouse only/.test(pgError.message),
    `expected the PG fan-out to refuse difference mode loudly, got: ${pgError && pgError.message}`);
  pass('the Postgres/SQLite fan-out refuses difference mode loudly');
}

// ============================================ buildJoin join conditions ============================================

/**
 * A join entry's `filterGroups` (the client's join conditions, "Only rows where…")
 * is ANDed into that join's ON clause. Postgres / SQLite: values are bound, numbered
 * after `startIndex`, and returned for the caller to place there. ClickHouse: the
 * caller's compiler escapes them inline. `never` (an empty page variable) matches
 * no row and binds nothing. Pure SQL-string test, like the pgFederated one below.
 */
async function testBuildJoinConditions() {
  console.log('\n--- Unit: buildJoin join conditions ---');
  const { buildJoin } = require('../src/routes/uda/utils');
  const { handleFilterGroupsCH } = require('../src/routes/uda/query_sets/helpers');
  const checkFederated = () => {};   // which tables may be named: tests/test-query-text.js
  const src = { pgFederated: { pgEnv: 'dms-postgres-test', table: 'places', schema: 'gis_datasets' } };
  const entry = (table, filterGroups) => ({ table, type: 'left', mergeStrategy: 'join', on: `ds.year = ${table}.year`, filterGroups });
  const hostile = "x' OR '1'='1";

  const join = {
    sources: { ds: {}, q: src, c: src },
    on: [
      entry('q', { op: 'AND', groups: [{ col: 'q.geoid', op: 'filter', value: [hostile] }] }),
      entry('c', { op: 'AND', groups: [{ col: 'c.geoid', op: 'filter', value: ['36001'] }, { col: 'c.pop', op: 'gt', value: 2500 }] }),
    ],
  };
  const { joins, values } = await buildJoin({ checkFederated, join, startIndex: 2, dbType: 'postgres' });
  assert(joins.includes('as q ON ds.year = q.year AND ( q.geoid = ANY($3))') || /as q ON ds\.year = q\.year AND \(\s*q\.geoid = ANY\(\$3\)\)/.test(joins),
    `first join's condition is numbered from startIndex + 1: ${joins}`);
  assert(/as c ON ds\.year = c\.year AND \(\s*c\.geoid = ANY\(\$4\) and c\.pop > \$5\)/.test(joins),
    `second join's conditions continue the numbering: ${joins}`);
  assert(!joins.includes(hostile), 'a condition value never appears in the SQL text');
  assert(JSON.stringify(values) === JSON.stringify([[hostile], ['36001'], 2500]), `values come back in placeholder order: ${JSON.stringify(values)}`);
  pass('join conditions are bound, numbered after startIndex, across several joins');

  const never = await buildJoin({ checkFederated, join: { sources: { ds: {}, q: src }, on: [entry('q', { op: 'AND', groups: [{ op: 'never' }] })] }, startIndex: 0, dbType: 'postgres' });
  assert(never.joins.endsWith('ON ds.year = q.year AND (1 = 0)'), `never matches no row: ${never.joins}`);
  assert(never.values.length === 0, 'never binds nothing');
  pass('an empty page variable (never) joins no row and binds nothing');

  const plain = await buildJoin({ checkFederated, join: { sources: { ds: {}, q: src }, on: [entry('q', undefined)] } });
  assert(plain.joins.endsWith('ON ds.year = q.year') && plain.values.length === 0, 'a join without conditions is unchanged');
  pass('a join without conditions is unchanged');

  const ch = await buildJoin({
    checkFederated,
    join: { sources: { ds: {}, q: src }, on: [join.on[0]] },
    compileFilterGroups: (fg) => handleFilterGroupsCH(fg, false, false).replace(/^WHERE\s+/, ''),
  });
  assert(ch.joins.endsWith("ON ds.year = q.year AND (q.geoid = 'x'' OR ''1''=''1')"), `ClickHouse escapes the value inline: ${ch.joins}`);
  assert(ch.values.length === 0, 'ClickHouse binds nothing');
  pass('ClickHouse join conditions are escaped inline');
}

// ============================================ buildJoin pgFederated branch =========================================

/**
 * buildJoin's `pgFederated` join-source branch: joins a live Postgres table
 * into a ClickHouse query via the `postgresql()` table function instead of a
 * registered DAMA view (view_id/env). Lets a join reach data that hasn't
 * been (and may never be) mirrored into ClickHouse, with credentials
 * resolved server-side from the same pgEnv config every DAMA join already
 * uses — never sent by/to the client. Pure SQL-string test: loadConfig()
 * just reads the existing dms-postgres-test config file, no live connection
 * needed to build/verify the generated SQL.
 */
async function testBuildJoinPgFederated() {
  console.log('\n--- Unit: buildJoin pgFederated branch ---');
  const { buildJoin } = require('../src/routes/uda/utils');

  const join = {
    sources: {
      ds: {},
      pm3: {
        pgFederated: { pgEnv: 'dms-postgres-test', table: 's2001_v3490_map_21_extended', schema: 'gis_datasets' },
      },
    },
    on: [{
      table: 'pm3',
      type: 'inner',
      mergeStrategy: 'join',
      on: 'ds.tmc = pm3.travel_time_code',
    }],
  };

  const { joins, merges } = await buildJoin({ join, checkFederated: () => {} });
  assert(merges === '', 'no merges generated for a plain join');
  assert(
    joins === "inner JOIN (SELECT * FROM postgresql('localhost:5499', 'dms_test', 's2001_v3490_map_21_extended', 'dms_test', 'dms_test', 'gis_datasets')) as pm3 ON ds.tmc = pm3.travel_time_code",
    `unexpected pgFederated JOIN SQL: ${joins}`
  );
  pass('pgFederated join source resolves connection details via loadConfig, not getEssentials');

  // Sanitization: a malicious table/schema name must not reach the generated SQL.
  const maliciousJoin = {
    sources: {
      ds: {},
      pm3: {
        pgFederated: { pgEnv: 'dms-postgres-test', table: 'x; DROP TABLE foo', schema: 'gis_datasets' },
      },
    },
    on: [{ table: 'pm3', type: 'inner', mergeStrategy: 'join', on: 'ds.tmc = pm3.travel_time_code' }],
  };
  let threw = false;
  try {
    await buildJoin({ join: maliciousJoin, checkFederated: () => {} });
  } catch (e) {
    threw = true;
  }
  assert(threw, 'buildJoin rejects an unsanitizable pgFederated table/schema name instead of splicing it into SQL');
  pass('pgFederated table/schema names are sanitized before use');
}

// ================================================= Test Runner ===================================================

// ============================================ authoritative views ============================================

// A Falcor call that throws may reject, or resolve with an $error node — treat both as "refused".
async function expectRefused(promise, re, label) {
  let msg = null;
  try {
    const res = await promise;
    const s = JSON.stringify(res || {});
    if (s.includes('"$type":"error"')) msg = s;
  } catch (e) {
    msg = e && (e.message || JSON.stringify(e));
  }
  assert(msg !== null, `${label}: expected the call to be refused`);
  if (re) assert(re.test(msg), `${label}: refusal should mention ${re} — got ${String(msg).slice(0, 200)}`);
}

function testAuthorityUnit() {
  console.log('\n--- Authoritative views: pure rules ---');
  const { applySet, applyClear, readAuthority, normalizeKey } = require('../src/routes/uda/authority');
  const user = { email: 'curator@test.com' };

  const one = applySet(null, { view_id: 7, note: 'the QA\'d build' }, user);
  assert(one.views.length === 1 && one.views[0].view_id === 7 && !one.views[0].key, 'single entry, no key');
  assert(one.views[0].set_by === 'curator@test.com' && one.views[0].set_at, 'stamps who and when');
  const replaced = applySet(one, { view_id: 8, note: 'rebuilt' }, user);
  assert(replaced.views.length === 1 && replaced.views[0].view_id === 8, 're-marking the single view replaces it');
  pass('single authority: set, then replace');

  let threw = null;
  try { applySet(one, { view_id: 9, key: { year: '2024' }, note: 'x' }, user); } catch (e) { threw = e.message; }
  assert(/single authoritative view/.test(threw || ''), 'keyed onto single is refused');
  threw = null;
  try { applySet(null, { view_id: 9, note: '  ' }, user); } catch (e) { threw = e.message; }
  assert(/note/.test(threw || ''), 'a blank note is refused');
  threw = null;
  try { normalizeKey({ Year: 2024 }); } catch (e) { threw = e.message; }
  assert(/snake_case/.test(threw || ''), 'non-snake_case key names are refused');
  pass('refuses keyed-on-single, blank notes and bad key names');

  let keyed = applySet(null, { view_id: 1, key: { year: 2023 }, note: 'a' }, user);
  keyed = applySet(keyed, { view_id: 2, key: { year: '2024' }, note: 'b' }, user);
  keyed = applySet(keyed, { view_id: 3, key: { year: '2024' }, note: 'c' }, user);
  assert(keyed.views.length === 2, `two key values, got ${keyed.views.length}`);
  assert(keyed.views.find(e => e.key.year === '2024').view_id === 3, 'same key value replaces');
  threw = null;
  try { applySet(keyed, { view_id: 4, key: { region: 'NY' }, note: 'd' }, user); } catch (e) { threw = e.message; }
  assert(/keyed by \(year\)/.test(threw || ''), 'different key names are refused');
  const cleared = applyClear(keyed, { key: { year: '2023' } });
  assert(cleared.views.length === 1 && cleared.views[0].key.year === '2024', 'clear removes one key value');
  assert(applyClear(one, {}) === null, 'clearing the single entry leaves nothing');
  pass('keyed authority: one view per key value, consistent key names, clear by key');

  assert(readAuthority(null) === null && readAuthority('{}') === null, 'undecided reads as null');
  assert(readAuthority(JSON.stringify(JSON.stringify({ authority: one })))?.views?.[0]?.view_id === 7,
    'reads metadata stored as JSON text holding JSON text');
  pass('readAuthority: undecided is null; tolerates double-encoded metadata');
}

async function testDamaModeAuthoritativeViews() {
  console.log('\n--- DAMA Mode: authoritative views ---');
  const { getDb } = require('../src/db/index');
  const db = getDb(DAMA_DB);
  const srcTbl = db.type === 'postgres' ? 'data_manager.sources' : 'sources';
  const viewTbl = db.type === 'postgres' ? 'data_manager.views' : 'views';
  const metadata = { columns: [{ name: 'geoid', type: 'text' }], isEditable: false };

  // The source check is strict (no grant ⇒ refused), so the test source grants the harness
  // user's `admin` group `update-source`; `other` grants nothing.
  const grant = JSON.stringify({ groups: { admin: ['update-source'] } });
  const { rows: [src] } = await db.query(
    `INSERT INTO ${srcTbl} (name, type, metadata, auth_permissions) VALUES ($1, $2, $3, $4) RETURNING source_id AS id`,
    ['Authority Test Source', 'csv', JSON.stringify(metadata), grant]
  );
  // grants set, none to the test user: with no grants a source is open (lenient rule, owner 2026-10-23)
  const { rows: [other] } = await db.query(
    `INSERT INTO ${srcTbl} (name, type, auth_permissions) VALUES ($1, $2, $3) RETURNING source_id AS id`,
    ['Authority Other', 'csv', JSON.stringify({ groups: {}, users: { 999999: ['*'] } })]);
  const mkView = async (sid, name) => (await db.query(
    `INSERT INTO ${viewTbl} (source_id, table_schema, table_name, version) VALUES ($1, 'public', $2, $2) RETURNING view_id AS id`,
    [sid, name])).rows[0].id;
  // Postgres checks that an authoritative view's table exists (to_regclass); give the test views real tables.
  const PG_TABLES = ['auth_v1', 'auth_v2', 'auth_other'];
  if (db.type === 'postgres') for (const t of PG_TABLES) await db.query(`CREATE TABLE IF NOT EXISTS public.${t} (id int)`);
  const v1 = await mkView(src.id, 'auth_v1');
  const v2 = await mkView(src.id, 'auth_v2');
  const vOther = await mkView(other.id, 'auth_other');
  const { rows: [noTable] } = await db.query(
    `INSERT INTO ${viewTbl} (source_id, version) VALUES ($1, 'no table') RETURNING view_id AS id`, [src.id]);

  const readAuth = async () => (await graph.getAsync([['uda', DAMA_DB, 'sources', 'byId', src.id, 'authority']]))
    .jsonGraph.uda[DAMA_DB].sources.byId[src.id].authority;
  const unwrap = (a) => (a && a.$type === 'atom' ? a.value : a);

  assert(unwrap(await readAuth()) == null, 'unmarked source reads authority null');
  pass('unmarked source: authority is null (undecided)');

  // `superseded_by` is derived from metadata the same way (lineage written by curation scripts)
  const { rows: [succ] } = await db.query(
    `INSERT INTO ${srcTbl} (name, type, metadata) VALUES ($1, $2, $3) RETURNING source_id AS id`,
    ['Authority Superseded', 'csv', JSON.stringify({ superseded_by: String(src.id), columns: [] })]);
  const both = (await graph.getAsync([['uda', DAMA_DB, 'sources', 'byId', [src.id, succ.id], ['superseded_by', 'authority', 'name']]]))
    .jsonGraph.uda[DAMA_DB].sources.byId;
  assert(unwrap(both[succ.id].superseded_by) === +src.id, `superseded_by reads the successor id, got ${JSON.stringify(both[succ.id].superseded_by)}`);
  assert(unwrap(both[src.id].superseded_by) == null, 'a source with no successor reads null');
  assert(unwrap(both[succ.id].authority) == null && both[succ.id].name === 'Authority Superseded',
    'derived and real attributes resolve together');
  await db.query(`DELETE FROM ${srcTbl} WHERE source_id = $1`, [succ.id]);
  pass('superseded_by: derived from metadata, null when unset, alongside other attributes');

  // A legacy bare-array metadata (a column list) must not be replaced by { authority } (542, 2026-10-22).
  const cols = [{ name: 'ogc_fid', type: 'integer' }, { name: 'geoid', type: 'text' }];
  const { rows: [arr] } = await db.query(
    `INSERT INTO ${srcTbl} (name, type, metadata, auth_permissions) VALUES ($1, $2, $3, $4) RETURNING source_id AS id`,
    ['Authority Array Metadata', 'csv', JSON.stringify(cols), grant]);
  const vArr = await mkView(arr.id, 'auth_v1');
  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, arr.id, { view_id: vArr, note: 'x' }]), /metadata is an array/, 'array metadata');
  const { rows: [arrAfter] } = await db.query(`SELECT metadata FROM ${srcTbl} WHERE source_id = $1`, [arr.id]);
  const arrMeta = typeof arrAfter.metadata === 'string' ? JSON.parse(arrAfter.metadata) : arrAfter.metadata;
  assert(Array.isArray(arrMeta) && arrMeta.length === 2, `array metadata left intact, got ${JSON.stringify(arrMeta)}`);
  await db.query(`DELETE FROM ${viewTbl} WHERE source_id = $1`, [arr.id]);
  await db.query(`DELETE FROM ${srcTbl} WHERE source_id = $1`, [arr.id]);
  pass('setAuthoritativeView refuses bare-array metadata and leaves it intact');

  const setRes = await graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: v1, note: 'v1 is the QA\'d build' }]);
  const echoed = unwrap(setRes.jsonGraph.uda[DAMA_DB].sources.byId[src.id].authority);
  assert(echoed?.views?.[0]?.view_id === +v1, 'call echoes the new authority');
  const stored = unwrap(await readAuth());
  assert(stored.views.length === 1 && stored.views[0].view_id === +v1, 'authority persisted');
  assert(stored.views[0].set_by === 'test@test.com', `set_by from the request user, got ${stored.views[0].set_by}`);
  pass('setAuthoritativeView marks the single view and stamps who/when');

  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: vOther, note: 'x' }]), /not a view of source/, 'foreign view');
  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: noTable.id, note: 'x' }]), /no data table/, 'view without a table');
  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: v2 }]), /note/, 'missing note');
  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: v2, key: { year: '2024' }, note: 'x' }]), /single authoritative view/, 'keyed onto single');
  pass('refuses a foreign view, a table-less view, a missing note and keyed-on-single');

  // The generic metadata write (the metadata editor saves the whole blob) must keep authority,
  // and must not be able to write it.
  await graph.setAsync({
    jsonGraph: { uda: { [DAMA_DB]: { sources: { byId: { [src.id]: {
      metadata: JSON.stringify({ ...metadata, isEditable: true, authority: { views: [{ view_id: v2, note: 'sneaky' }] } }),
    } } } } } },
    paths: [['uda', DAMA_DB, 'sources', 'byId', src.id, 'metadata']],
  });
  const { rows: [afterGeneric] } = await db.query(`SELECT metadata FROM ${srcTbl} WHERE source_id = $1`, [src.id]);
  const meta2 = typeof afterGeneric.metadata === 'string' ? JSON.parse(afterGeneric.metadata) : afterGeneric.metadata;
  assert(meta2.isEditable === true, 'the generic write still lands its own change');
  assert(meta2.authority?.views?.length === 1 && meta2.authority.views[0].view_id === +v1,
    `generic metadata write kept the stored authority, got ${JSON.stringify(meta2.authority)}`);
  pass('generic metadata write preserves authority and cannot overwrite it');

  await graph.callAsync(['uda', 'sources', 'clearAuthoritativeView'], [DAMA_DB, src.id, {}]);
  assert(unwrap(await readAuth()) == null, 'clear leaves the source undecided');
  const { rows: [afterClear] } = await db.query(`SELECT metadata FROM ${srcTbl} WHERE source_id = $1`, [src.id]);
  const meta3 = typeof afterClear.metadata === 'string' ? JSON.parse(afterClear.metadata) : afterClear.metadata;
  assert(!('authority' in meta3) && meta3.columns?.length === 1, 'clear removes only authority');
  pass('clearAuthoritativeView removes the key and keeps the rest of metadata');

  await graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: v1, key: { year: '2023' }, note: '2023 parcels' }]);
  await graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: v2, key: { year: '2024' }, note: '2024 parcels' }]);
  const keyed = unwrap(await readAuth());
  assert(keyed.views.length === 2 && keyed.views.every(e => e.key && e.key.year), 'two keyed entries');
  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: v1, note: 'x' }]), /keyed by \(year\)/, 'single onto keyed');
  pass('keyed authority over one key name; refuses an unkeyed mark on a keyed source');

  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, other.id, { view_id: vOther, note: 'x' }]), /not authorized/i, 'source without an update-source grant');
  pass('a source that does not grant update-source refuses the mark');

  const anon = createTestGraph(DMS_DB, { user: null });
  await anon.ready;
  await expectRefused(anon.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [DAMA_DB, src.id, { view_id: v1, note: 'x' }]), /Sign in/, 'unauthenticated');
  pass('unauthenticated set is refused');

  await db.query(`DELETE FROM ${srcTbl} WHERE source_id = ANY($1)`, [[src.id, other.id]]);
  if (db.type === 'postgres') for (const t of PG_TABLES) await db.query(`DROP TABLE IF EXISTS public.${t}`);
  pass('DAMA authority cleanup complete');
}

// ================================================= DaMa lineage + delete ================================================
// dama-parent-child-etl-support.md G1/G5: lineage lives on views; delete drops tables.

async function testDamaLineageAndDelete() {
  console.log('\n--- DAMA Mode: view lineage + delete ---');
  const { getDb } = require('../src/db/index');
  const { createDamaView } = require('../src/dama/upload/metadata');
  const db = getDb(DAMA_DB);
  const isPg = db.type === 'postgres';
  const srcTbl = isPg ? 'data_manager.sources' : 'sources';
  const viewTbl = isPg ? 'data_manager.views' : 'views';
  const unwrap = (a) => (a && a.$type === 'atom' ? a.value : a);
  const sources = [];

  const mkSource = async (name, grant = { groups: { admin: ['*'] } }) => {
    const { rows: [r] } = await db.query(
      `INSERT INTO ${srcTbl} (name, type, auth_permissions) VALUES ($1, 'csv', $2) RETURNING source_id AS id`,
      [`${name} ${Date.now()}`, JSON.stringify(grant)]);
    sources.push(+r.id);
    return +r.id;
  };
  if (isPg) await db.query('CREATE SCHEMA IF NOT EXISTS gis_datasets');
  // A view with a real table, made the way a worker makes one (createDamaView validates the lineage).
  const mkView = async (source_id, extra = {}) => {
    const v = await createDamaView({ source_id, ...extra }, DAMA_DB);
    await db.query(isPg ? `CREATE TABLE gis_datasets."${v.table_name}" (id int)` : `CREATE TABLE "${v.table_name}" (id int)`);
    return v;
  };
  const tableExists = async (name) => (isPg
    ? (await db.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [`gis_datasets."${name}"`])).rows[0].ok
    : (await db.query(`SELECT count(*) AS n FROM sqlite_master WHERE name = $1`, [name])).rows[0].n > 0);
  const viewLineage = async (id) => unwrap((await graph.getAsync([['uda', DAMA_DB, 'views', 'byId', id, 'lineage']]))
    .jsonGraph.uda[DAMA_DB].views.byId[id].lineage);
  const sourceLineage = async (id) => unwrap((await graph.getAsync([['uda', DAMA_DB, 'sources', 'byId', id, 'lineage']]))
    .jsonGraph.uda[DAMA_DB].sources.byId[id].lineage);
  const callDelete = async (g, route, args) => {
    const res = await g.callAsync(['uda', ...route], args);
    return unwrap(res.jsonGraph.uda[args[0]][route[0]][route[1]]);
  };

  // Three raw sources, a pipeline parent P and its child D (two runs, different inputs).
  const rawA = await mkSource('Lineage Raw A');
  const rawB = await mkSource('Lineage Raw B');
  const rawC = await mkSource('Lineage Raw C');
  const parent = await mkSource('Lineage Pipeline');
  const child = await mkSource('Lineage DLS');
  const a1 = await mkView(rawA);
  const b1 = await mkView(rawB);
  const c1 = await mkView(rawC);
  const r1 = await mkView(parent, { view_dependencies: [a1.view_id, b1.view_id] });
  const d1 = await mkView(child, { view_dependencies: [a1.view_id, b1.view_id], produced_by: { view_id: r1.view_id, output: 'dls', stage: 'derive' } });
  const r2 = await mkView(parent, { view_dependencies: [a1.view_id, c1.view_id] });
  const d2 = await mkView(child, { view_dependencies: [a1.view_id, c1.view_id], produced_by: { view_id: r2.view_id, output: 'dls', stage: 'derive' } });

  // createDamaView never records a ghost.
  let refused = null;
  try { await createDamaView({ source_id: child, view_dependencies: [a1.view_id, 99999999] }, DAMA_DB); } catch (e) { refused = e.message; }
  assert(/99999999 do not exist/.test(refused || ''), `unknown dependency refused, got ${refused}`);
  refused = null;
  try { await createDamaView({ source_id: child, produced_by: { view_id: 99999999 } }, DAMA_DB); } catch (e) { refused = e.message; }
  assert(/produced_by: view\(s\) 99999999/.test(refused || ''), `unknown producer refused, got ${refused}`);
  refused = null;
  try { await createDamaView({ source_id: child, produced_by: { output: 'dls' } }, DAMA_DB); } catch (e) { refused = e.message; }
  assert(/produced_by.view_id/.test(refused || ''), `producer without a view id refused, got ${refused}`);
  const { rows: [stored] } = await db.query(`SELECT metadata, view_dependencies FROM ${viewTbl} WHERE view_id = $1`, [d1.view_id]);
  const storedMeta = typeof stored.metadata === 'string' ? JSON.parse(stored.metadata) : stored.metadata;
  assert(storedMeta.produced_by.view_id === r1.view_id && storedMeta.produced_by.output === 'dls', 'produced_by stored on the view');
  pass('createDamaView stores produced_by on the view and refuses unknown inputs/producers');

  const l1 = await viewLineage(d1.view_id);
  assert(l1.inputs.map(i => i.source_id).sort().join() === [rawA, rawB].sort().join(), `d1 inputs, got ${JSON.stringify(l1.inputs)}`);
  assert(l1.produced_by.view_id === r1.view_id && l1.produced_by.source_id === parent && l1.produced_by.output === 'dls', 'd1 producer');
  assert(l1.outputs.length === 0, 'an output view produced nothing');
  const lr1 = await viewLineage(r1.view_id);
  assert(lr1.outputs.length === 1 && lr1.outputs[0].view_id === d1.view_id && lr1.outputs[0].source_id === child, `r1 outputs, got ${JSON.stringify(lr1.outputs)}`);
  assert(lr1.produced_by === null, 'a run view has no producer');
  assert((await viewLineage(99999999)) == null, 'unknown view reads null');
  pass('views.byId.lineage: inputs, producer, and a run view\'s derived outputs');

  const sd = await sourceLineage(child);
  const [e1, e2] = sd.views;
  assert(e1.view_id === d1.view_id && !e1.inputs_changed, 'first version has no previous inputs');
  assert(e2.view_id === d2.view_id && e2.inputs_changed, 'second version built from different sources is flagged');
  assert(e2.inputs_added.join() === String(rawC) && e2.inputs_removed.join() === String(rawB), `added/removed, got ${JSON.stringify(e2)}`);
  assert(sd.input_source_ids.join() === [rawA, rawB, rawC].sort((x, y) => x - y).join(), 'union of input sources');
  assert(sd.source_names[rawC] && sd.source_names[rawC].startsWith('Lineage Raw C'), 'referenced source names included');
  const sp = await sourceLineage(parent);
  assert(sp.produced_source_ids.join() === String(child), `parent produced sources, got ${sp.produced_source_ids}`);
  assert(sp.views.every(v => v.output_count === 1), 'each run view produced one view');
  pass('sources.byId.lineage: per-view roll-up, inputs-changed, unions; nothing stored on sources');
  const { rows: [srcRow] } = await db.query(`SELECT metadata, source_dependencies FROM ${srcTbl} WHERE source_id = $1`, [child]);
  assert(srcRow.metadata == null && srcRow.source_dependencies == null, 'the child source row carries no lineage');
  pass('the child source row is untouched (lineage lives on views)');

  // ---- delete refusals ----
  let res = await callDelete(graph, ['views', 'delete'], [DAMA_DB, a1.view_id]);
  assert(res.reason === 'has_dependents' && res.details.dependents.length === 4, `input view refused, got ${JSON.stringify(res)}`);
  res = await callDelete(graph, ['views', 'delete'], [DAMA_DB, r1.view_id]);
  assert(res.reason === 'has_outputs' && /cascade/.test(res.error), `run view without cascade refused, got ${JSON.stringify(res)}`);
  await graph.callAsync(['uda', 'sources', 'setAuthoritativeView'], [DAMA_DB, child, { view_id: d2.view_id, note: 'test' }]);
  res = await callDelete(graph, ['views', 'delete'], [DAMA_DB, d2.view_id]);
  assert(res.reason === 'authoritative', `authoritative view refused, got ${JSON.stringify(res)}`);
  const anon = createTestGraph(DMS_DB, { user: null });
  await anon.ready;
  res = await callDelete(anon, ['views', 'delete'], [DAMA_DB, d1.view_id]);
  assert(/Sign in/.test(res.error), `unauthenticated delete refused, got ${JSON.stringify(res)}`);
  const locked = await mkSource('Lineage Locked', { groups: { admin: ['update-source'] } });
  const l1v = await mkView(locked);
  res = await callDelete(graph, ['views', 'delete'], [DAMA_DB, l1v.view_id]);
  assert(/delete-source/.test(res.error), `no delete-source grant refused, got ${JSON.stringify(res)}`);
  assert(await tableExists(a1.table_name) && await tableExists(d2.table_name), 'refused deletes dropped nothing');
  pass('views.delete refuses: an input of other views, a run view with outputs, an authoritative view, no sign-in, no delete-source');

  // ---- cascade: the run view and what it produced ----
  res = await callDelete(graph, ['views', 'delete'], [DAMA_DB, r1.view_id, { cascade: true }]);
  assert(!res.error, `cascade delete ran, got ${JSON.stringify(res)}`);
  assert(res.deleted_views.sort().join() === [r1.view_id, d1.view_id].sort().join(), `deleted r1 + d1, got ${res.deleted_views}`);
  assert(res.cascaded_views.join() === String(d1.view_id), 'd1 came in through the cascade');
  assert(!(await tableExists(r1.table_name)) && !(await tableExists(d1.table_name)), 'their tables were dropped');
  assert(await tableExists(a1.table_name), 'the inputs remain');
  const { rows: gone } = await db.query(`SELECT view_id FROM ${viewTbl} WHERE view_id = ANY($1)`, [[r1.view_id, d1.view_id]]);
  assert(gone.length === 0, 'their view rows are gone');
  pass('views.delete with cascade removes a run view and the views it produced, dropping their tables');

  // ---- a table another view still names is kept; a database VIEW is dropped as a VIEW ----
  const shared = await mkView(rawB);
  const { rows: [twin] } = await db.query(
    `INSERT INTO ${viewTbl} (source_id, table_schema, table_name) VALUES ($1, $2, $3) RETURNING view_id`,
    [rawB, shared.table_schema, shared.table_name]);
  res = await callDelete(graph, ['views', 'delete'], [DAMA_DB, twin.view_id]);
  assert(res.kept_tables.length === 1 && await tableExists(shared.table_name), `shared table kept, got ${JSON.stringify(res)}`);
  const asView = await createDamaView({ source_id: rawB }, DAMA_DB);
  await db.query(isPg
    ? `CREATE VIEW gis_datasets."${asView.table_name}" AS SELECT 1 AS id`
    : `CREATE VIEW "${asView.table_name}" AS SELECT 1 AS id`);
  res = await callDelete(graph, ['views', 'delete'], [DAMA_DB, asView.view_id]);
  assert(res.dropped_tables.length === 1 && !(await tableExists(asView.table_name)), `database VIEW dropped, got ${JSON.stringify(res)}`);
  pass('a table shared with another view is kept; a database VIEW is dropped as a VIEW');

  // ---- source delete ----
  res = await callDelete(graph, ['sources', 'delete'], [DAMA_DB, rawA]);
  assert(res.reason === 'has_dependents', `source whose view feeds others refused, got ${JSON.stringify(res)}`);
  res = await callDelete(graph, ['sources', 'delete'], [DAMA_DB, parent]);
  assert(res.reason === 'has_outputs', `pipeline with outputs elsewhere refused without cascade, got ${JSON.stringify(res)}`);
  res = await callDelete(graph, ['sources', 'delete'], [DAMA_DB, parent, { cascade: true }]);
  assert(res.reason === 'authoritative', `cascade into an authoritative output refused, got ${JSON.stringify(res)}`);
  await graph.callAsync(['uda', 'sources', 'clearAuthoritativeView'], [DAMA_DB, child, {}]);
  res = await callDelete(graph, ['sources', 'delete'], [DAMA_DB, parent, { cascade: true }]);
  assert(res.deleted_source && res.deleted_views.sort().join() === [r2.view_id, d2.view_id].sort().join(), `pipeline + its outputs deleted, got ${JSON.stringify(res)}`);
  res = await callDelete(graph, ['sources', 'hardDelete'], [DAMA_DB, rawA]);
  assert(res.deleted_source && !(await tableExists(a1.table_name)), `alias deletes and drops, got ${JSON.stringify(res)}`);
  const { rows: left } = await db.query(`SELECT source_id FROM ${srcTbl} WHERE source_id = ANY($1)`, [[parent, rawA]]);
  assert(left.length === 0, 'the source rows are gone');
  pass('sources.delete drops every table; refuses dependents and run outputs elsewhere unless cascade; hardDelete is an alias');

  // cleanup: the remaining test sources (their tables first)
  const { rows: remaining } = await db.query(`SELECT table_name FROM ${viewTbl} WHERE source_id = ANY($1)`, [sources]);
  for (const r of remaining) {
    if (!r.table_name) continue;
    await db.query(isPg ? `DROP TABLE IF EXISTS gis_datasets."${r.table_name}"` : `DROP TABLE IF EXISTS "${r.table_name}"`);
  }
  await db.query(`DELETE FROM ${viewTbl} WHERE source_id = ANY($1)`, [sources]);
  await db.query(`DELETE FROM ${srcTbl} WHERE source_id = ANY($1)`, [sources]);
  pass('DAMA lineage/delete cleanup complete');
}

async function testDmsModeAuthoritativeViews() {
  console.log('\n--- DMS Mode: authoritative views ---');
  const PATTERN_INSTANCE = 'authpat';
  const env = `${TEST_APP}+${PATTERN_INSTANCE}`;
  const created = [];
  const create = async (type, data) => {
    const r = await graph.callAsync(['dms', 'data', 'create'], [TEST_APP, type, data]);
    const id = +Object.keys(r.jsonGraph.dms.data.byId)[0];
    created.push([type, id]);
    return id;
  };
  const siteId = await create(`${TEST_APP}:site`, { patterns: [] });
  const patternId = await create(`${TEST_APP}|${PATTERN_INSTANCE}:pattern`, { name: PATTERN_INSTANCE, pattern_type: 'datasets', sources: [] });
  const v1 = await create('auth_src|v1:view', { name: 'v1' });
  const v2 = await create('auth_src|v2:view', { name: 'v2' });
  // metadata stored as JSON TEXT, the way the client's wire helper writes DMS attributes
  const srcId = await create(`${PATTERN_INSTANCE}|auth_src:source`, {
    name: 'Auth Src', views: [{ id: v1 }, { id: v2 }], metadata: JSON.stringify({ note_for_test: true }),
  });
  await graph.callAsync(['dms', 'data', 'edit'], [TEST_APP, patternId, { name: PATTERN_INSTANCE, pattern_type: 'datasets', sources: [{ id: srcId }] }]);
  await graph.callAsync(['dms', 'data', 'edit'], [TEST_APP, siteId, { patterns: [{ id: patternId }] }]);

  const unwrap = (a) => (a && a.$type === 'atom' ? a.value : a);
  const readAuth = async () => unwrap((await graph.getAsync([['uda', env, 'sources', 'byId', srcId, 'authority']]))
    .jsonGraph.uda[env].sources.byId[srcId].authority);

  assert((await readAuth()) == null, 'unmarked DMS source reads null');
  assert(unwrap((await graph.getAsync([['uda', env, 'sources', 'byId', srcId, 'superseded_by']]))
    .jsonGraph.uda[env].sources.byId[srcId].superseded_by) == null, 'DMS superseded_by null when unset');
  await graph.callAsync(['uda', 'sources', 'setAuthoritativeView'], [env, srcId, { view_id: v2, note: 'v2 has the fixes' }]);
  const a = await readAuth();
  assert(a?.views?.[0]?.view_id === v2, `DMS authority persisted, got ${JSON.stringify(a)}`);
  pass('DMS source: set + read through the derived attribute (metadata stored as JSON text)');

  await expectRefused(graph.callAsync(['uda', 'sources', 'setAuthoritativeView'],
    [env, srcId, { view_id: 999999, note: 'x' }]), /not a view of source/, 'DMS foreign view');
  pass('DMS source: refuses a view the source does not list');

  await graph.setAsync({
    jsonGraph: { uda: { [env]: { sources: { byId: { [srcId]: { metadata: JSON.stringify({ note_for_test: false }) } } } } } },
    paths: [['uda', env, 'sources', 'byId', srcId, 'metadata']],
  });
  assert((await readAuth())?.views?.[0]?.view_id === v2, 'DMS generic metadata write kept authority');
  pass('DMS source: generic metadata write preserves authority');

  await graph.setAsync({
    jsonGraph: { uda: { [env]: { sources: { byId: { [srcId]: { metadata: JSON.stringify({ note_for_test: false, superseded_by: 4242 }) } } } } } },
    paths: [['uda', env, 'sources', 'byId', srcId, 'metadata']],
  });
  const sup = unwrap((await graph.getAsync([['uda', env, 'sources', 'byId', srcId, 'superseded_by']]))
    .jsonGraph.uda[env].sources.byId[srcId].superseded_by);
  assert(sup === 4242, `DMS superseded_by read from metadata stored as JSON text, got ${JSON.stringify(sup)}`);
  pass('DMS source: superseded_by derived from metadata');

  await graph.callAsync(['uda', 'sources', 'clearAuthoritativeView'], [env, srcId, {}]);
  assert((await readAuth()) == null, 'DMS clear leaves the source undecided');
  pass('DMS source: clear');

  for (const [type, id] of created.reverse()) await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, type, id]);
  pass('DMS authority cleanup complete');
}

async function run() {
  console.log('=== UDA Routes Integration Tests ===\n');
  console.log(`DMS database: ${DMS_DB}`);
  console.log(`DAMA database: ${DAMA_DB}`);

  graph = createTestGraph(DMS_DB);
  await graph.ready;
  console.log(`Database type: ${graph.dbType}`);

  try {
    // DMS mode tests
    await testDmsModeSourcesViaPatterns();
    await testDmsModeRealWorldPatternType();
    await testDmsModeViews();
    await testDmsModeDataQueries();
    await testMultiKeyGroupedLengthNoCollision();

    // comparison-series fan-out tests
    await testOffsetPlaceholders();
    await testSeriesFanout();
    await testSeriesFanoutOverlap();
    await testUngroupedAggregateFanoutLength();

    // filterGroups regression tests
    await testGetValuesFromGroupNullLeaves();
    await testFilterGroupsNullIntegration();

    // array_contains tests
    await testGetValuesFromGroupArrayContains();
    await testBuildLeafSQLArrayContains();
    await testArrayContainsIntegration();
    await testArrayContainsMalformedJson();

    // time-filter unit tests (Phase 1: PostgreSQL SQL generation, no DB calls)
    await testTimeFilter();

    // ClickHouse filterGroups join-qualification (ambiguous identifier regression)
    await testFilterGroupsCHJoinQualification();

    // ClickHouse output-column aliasing (collision-with-joined-table regression)
    await testClickHouseExplicitAliasing();

    // ClickHouse ungrouped-aggregate fan-out length (Route Info Box pagination regression)
    await testClickHouseUngroupedAggregateFanoutLength();

    // ClickHouse __ANCHOR__(...) substitution (Route Compare Component delta column)
    await testClickHouseAnchorSubstitution();

    // ClickHouse comparison-series difference combine mode (Route Difference Graph / TMC Difference Grid)
    await testClickHouseSeriesCombineDifference();

    // buildJoin pgFederated branch (live Postgres join via ClickHouse postgresql())
    await testBuildJoinPgFederated();

    // buildJoin: a join's own conditions, bound into its ON clause
    await testBuildJoinConditions();

    // DAMA mode tests
    await testDamaModeSourcesCrud();
    await testDamaHiddenSourceTypes();
    await testDamaModeHiddenCategories();
    await testDamaModeNewSourceDefaults();
    await testDamaModeViewsCrud();

    // authoritative views (metadata.authority)
    testAuthorityUnit();
    await testDamaModeAuthoritativeViews();
    await testDmsModeAuthoritativeViews();
    await testDamaLineageAndDelete();

    console.log(`\n=== UDA Tests: ${testsPassed} passed, ${testsFailed} failed ===`);
    if (testsFailed > 0) process.exit(1);
  } catch (err) {
    console.error('\nTest failed:', err.message);
    console.error(err.stack);
    console.log(`\n=== UDA Tests: ${testsPassed} passed, ${testsFailed + 1} failed ===`);
    process.exit(1);
  }
}

run();
