/**
 * A section is as private as the pages that list it, on every route that answers with rows
 * (planning/tasks/current/section-reads-follow-their-page.md).
 *
 * Run: DMS_TEST_DB=dms-sqlite-test node tests/test-section-reads.js      Postgres: npm run test:pg:section-reads
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB;
for (const k of ['DMS_AUTH_MODE', 'DMS_AUTH_ANON', 'DMS_AUTH_SECTIONS', 'DMS_SYNC_AUTH', 'DMS_STALE_WRITES']) delete process.env[k];
const assert = require('assert');
const http = require('http');
const express = require('express');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 4).join('\n      ')}`); }
};
const warn = console.warn;
const denied = [];
console.warn = (...a) => { const s = String(a[0]); if (s.includes('would-deny')) denied.push(s); else if (!s.includes('names no base')) warn(...a); };

async function run() {
  const { getDb, awaitReady, loadConfig } = require('../src/db');
  getDb(DMS_DB); await awaitReady();
  const db = getDb(DMS_DB);
  const AUTH = require('../src/routes/auth');
  const { createTestGraph } = require('./graph');
  const { createSyncRoutes } = require('../src/routes/sync/sync');
  const { dmsMainTable } = require('../src/routes/uda/utils');
  const controller = require('../src/routes/dms/dms.controller').createController(DMS_DB);
  const APP = `sections_${Date.now()}`;
  const TABLE = await dmsMainTable(db, APP, loadConfig(DMS_DB).splitMode);

  // rows go in directly, so each says exactly what it lists and who its parent is
  const insert = async (type, data) => +(await controller.createData([APP, type, {}], null).then(async ([r]) => {
    await db.promise(`UPDATE ${TABLE} SET data = $1 WHERE id = $2`, [JSON.stringify(data), r.id]);
    return r.id;
  }));
  const patch = async (id, data) => {
    const [r] = await db.promise(`SELECT data FROM ${TABLE} WHERE id = $1`, [id]);
    const was = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    await db.promise(`UPDATE ${TABLE} SET data = $1 WHERE id = $2`, [JSON.stringify({ ...was, ...data }), id]);
  };
  const stored = async (id) => { const [r] = await db.promise(`SELECT data, type FROM ${TABLE} WHERE id = $1`, [id]); return { type: r.type, data: typeof r.data === 'string' ? JSON.parse(r.data) : r.data }; };

  const grants = (groups, users = {}) => ({ groups, users });
  const PUBLIC = grants({ public: ['view-page'], Staff: ['*'], Readers: ['view-page'] });
  const STAFF_ONLY = grants({ public: [], Readers: [], Staff: ['*'] });
  const who = {
    anon: null,
    staff: { authed: true, id: 20, email: 'staff@x', project: APP, groups: ['Staff'] },
    reader: { authed: true, id: 21, email: 'reader@x', project: APP, groups: ['Readers'] },
    named: { authed: true, id: 22, email: 'named@x', project: APP, groups: ['Nobody'] },
    editorOnly: { authed: true, id: 23, email: 'eo@x', project: APP, groups: ['Editors'] },
  };
  const graphs = Object.fromEntries(Object.entries(who).map(([k, user]) => [k, createTestGraph(DMS_DB, { user })]));

  const pats = [];
  for (const [inst, authPermissions] of [['docs', PUBLIC], ['other', PUBLIC], ['team', STAFF_ONLY], ['blank', undefined]]) {
    pats.push(await insert(`prod|${inst}:pattern`, { name: inst, pattern_type: 'page', base_url: `/${inst}`, ...(authPermissions ? { authPermissions } : {}) }));
  }
  await insert('prod:site', { site_name: 's', patterns: pats.map(id => ({ id, ref: `${APP}+pattern` })) });

  const refs = (inst, ids) => ids.map(id => ({ id: String(id), ref: `${APP}+${inst}|component` }));
  const section = (inst, title, extra = {}) => insert(`${inst}|component`, { title, element: { 'element-data': `body of ${title}` }, ...extra });
  const page = (inst, title, { sections = [], drafts = [], ...data } = {}) =>
    insert(`${inst}|page`, { title, url_slug: title, sections: refs(inst, sections), draft_sections: refs(inst, drafts), ...data });

  const s = {};
  s.open = await section('docs', 'open');
  s.closed = await section('docs', 'closed');
  s.draft = await section('docs', 'draft');
  s.shared = await section('docs', 'shared');
  s.sharedClosedLast = await section('docs', 'sharedClosedLast');
  s.sharedOpenLast = await section('docs', 'sharedOpenLast');
  s.loose = await section('docs', 'loose');
  s.team = await section('team', 'team');
  s.teamLoose = await section('team', 'teamLoose');
  s.blank = await section('blank', 'blank');
  s.borrowed = await section('docs', 'borrowed');
  s.taken = await section('docs', 'taken');
  s.dropped = await section('docs', 'dropped');
  const history = await insert('docs|page-edit', { edits: ['closed page edit'] });
  const p = {};
  p.open = await page('docs', 'open', { sections: [s.open, s.shared, s.sharedClosedLast, s.sharedOpenLast] });
  p.closed = await page('docs', 'closed', {
    sections: [s.closed, s.shared, s.sharedClosedLast, s.sharedOpenLast, s.taken], drafts: [s.draft],
    history: { id: String(history), ref: `${APP}+docs|page-edit` },
    authPermissions: grants({ public: [], Readers: [], Staff: ['*'], Editors: ['edit-page'] }, { 22: ['view-page'] }),
  });
  p.team = await page('team', 'team', { sections: [s.team] });
  p.blank = await page('blank', 'blank', { sections: [s.blank] });
  p.other = await page('other', 'other', { sections: [s.borrowed, s.taken] });
  await patch(s.sharedClosedLast, { parent_id: p.closed });
  await patch(s.sharedOpenLast, { parent_id: p.open });
  await patch(s.dropped, { parent_id: p.closed });
  AUTH.clearSnapshots();

  const val = (v) => (v && v.$type === 'atom' ? v.value : v);
  const byId = async (w, id) => val((await graphs[w].getAsync([['dms', 'data', APP, 'byId', [id], ['data']]])).jsonGraph.dms.data[APP].byId[id].data);
  const reads = async (w, id) => { const v = await byId(w, id); return !!v && v !== 'no-access'; };
  const expectReads = async (id, expected) => {
    const got = {};
    for (const w of Object.keys(expected)) got[w] = await reads(w, id);
    assert.deepStrictEqual(got, expected);
  };

  console.log(`\nSection reads (${DMS_DB})`);
  console.log('by id');
  await t('a public page: everyone reads its section', () => expectReads(s.open, { anon: true, reader: true, staff: true, named: true }));
  await t('a restricted page: its section goes to whoever may read the page', () => expectReads(s.closed, { anon: false, reader: false, staff: true, named: true }));
  await t('a draft section follows its page', () => expectReads(s.draft, { anon: false, reader: false, staff: true, named: true }));
  await t('a page\'s edit history follows its page', () => expectReads(history, { anon: false, reader: false, staff: true }));
  await t('a restricted pattern: its sections, listed or not, follow it', async () => {
    await expectReads(s.team, { anon: false, reader: false, staff: true });
    await expectReads(s.teamLoose, { anon: false, reader: false, staff: true });
  });
  await t('a site with no grants at all: everything is readable', () => expectReads(s.blank, { anon: true, reader: true, staff: true }));
  await t('shared by an open and a restricted page: readable, whichever saved it last', async () => {
    for (const id of [s.shared, s.sharedClosedLast, s.sharedOpenLast]) await expectReads(id, { anon: true, reader: true, staff: true });
  });
  await t('listed nowhere, no parent: follows its pattern', () => expectReads(s.loose, { anon: true, reader: true, staff: true }));
  await t('removed from a restricted page: stays closed', () => expectReads(s.dropped, { anon: false, reader: false, staff: true }));
  await t('used only by a page of another pattern: follows that page', () => expectReads(s.borrowed, { anon: true, reader: true, staff: true }));
  await t('listed by its own restricted page and another pattern\'s open one: stays closed', () => expectReads(s.taken, { anon: false, reader: false, staff: true }));
  await t('asked for in one batch with other rows, and other attributes', async () => {
    const ids = [p.open, s.open, p.closed, s.closed];
    const r = (await graphs.anon.getAsync([['dms', 'data', APP, 'byId', ids, ['id', 'type', 'data', "data ->> 'title'"]]])).jsonGraph.dms.data[APP].byId;
    assert.strictEqual(val(r[s.open].data).title, 'open');
    assert.strictEqual(r[s.closed]["data ->> 'title'"], 'no-access');
    assert.strictEqual(r[s.closed].type, 'docs|component');
    assert.ok(!JSON.stringify(r[s.closed]).includes('body of') && !JSON.stringify(r[p.closed]).includes('url_slug'));
  });
  await t('closing a page closes its sections at once, and opening it opens them', async () => {
    await patch(p.open, { authPermissions: STAFF_ONLY });
    await expectReads(s.open, { anon: false, staff: true });
    await expectReads(s.shared, { anon: false, staff: true });
    await patch(p.open, { authPermissions: undefined });
    await expectReads(s.open, { anon: true, staff: true });
  });

  console.log('edits');
  const edit = async (w, id, data) => {
    const r = await graphs[w].callAsync(['dms', 'data', 'edit'], [APP, id, data]);
    return val(r.jsonGraph?.dms?.data?.[APP]?.byId?.[id]?.data);
  };
  await t('someone who may read the section gets it back as saved', async () => {
    const d = await edit('staff', s.closed, { title: 'closed 2' });
    assert.strictEqual(d.title, 'closed 2');
    assert.ok(d.element);
  });
  await t('someone who may not read it gets no contents back, whether or not the edit changed anything', async () => {
    for (const data of [{}, { title: 'closed 3' }]) for (const w of ['anon', 'reader']) {
      const d = await edit(w, s.closed, data).catch(() => 'refused');
      assert.ok(d === 'no-access' || d === 'refused', JSON.stringify(d));
    }
    assert.ok(!JSON.stringify(await edit('anon', p.closed, {}).catch(() => '')).includes('url_slug'));
  });
  await t('an edit that closes a page to its own editor still answers with the saved page', async () => {
    const id = await page('docs', 'closing', {});
    const d = await edit('staff', id, { authPermissions: grants({ public: [], Staff: [], Readers: ['*'] }) });
    assert.strictEqual(d.title, 'closing');
  });
  await t('a public section can still be edited and read back', async () => {
    assert.strictEqual((await edit('staff', s.open, { title: 'open 2' })).title, 'open 2');
  });
  await t('a bulk edit answers with contents only where the caller may read', async () => {
    const mass = async (w) => JSON.stringify(await graphs[w].callAsync(['dms', 'data', 'massedit'], [APP, 'team|component', 'note', [{ invalidValue: null, validValue: w }]]));
    await mass('anon').then(r => assert.ok(!r.includes('body of')), () => {});
  });

  const app = express();
  app.use(express.json());
  app.use((req, _r, next) => { req.availAuthContext = { user: who[req.headers.authorization] || null }; next(); });
  app.use(createSyncRoutes(DMS_DB));
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/sync/`;
  const push = async (w, item) => (await fetch(`${url}push`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: w }, body: JSON.stringify({ action: 'U', item: { app: APP, ...item } }) })).text();
  await t('a save through sync answers the same way, a stale one too', async () => {
    assert.ok((await push('staff', { id: s.closed, type: 'docs|component', data: { title: 'closed 4' } })).includes('body of'));
    assert.ok((await push('staff', { id: s.closed, type: 'docs|component', base: 'old', data: { title: 'x' } })).includes('body of'));
    for (const base of [undefined, 'old']) {
      assert.ok(!(await push('anon', { id: s.closed, type: 'docs|component', base, data: { title: 'closed 5' } })).includes('body of'));
    }
  });
  await t('sync hands out the same sections as a read by id', async () => {
    for (const w of ['anon', 'reader', 'staff', 'named']) {
      const got = new Set((await (await fetch(`${url}bootstrap?app=${APP}`, { headers: { authorization: w } })).json()).items.map(i => +i.id));
      for (const [name, id] of Object.entries(s)) assert.strictEqual(got.has(id), await reads(w, id), `${w} ${name}`);
      const { changes } = await (await fetch(`${url}delta?app=${APP}&since=0`, { headers: { authorization: w } })).json();
      const changed = new Set(changes.filter(c => c.data != null).map(c => +c.item_id));
      for (const [name, id] of Object.entries(s)) if (changed.has(id)) assert.ok(await reads(w, id), `delta ${w} ${name}`);
    }
  });
  await t('many sections at once are answered the same way as one', async () => {
    const more = [];
    for (let i = 0; i < 1100; i++) more.push({ id: 10_000_000 + i, app: APP, type: 'docs|component', data: { title: 'x' } });
    const all = [s.closed, s.shared, s.borrowed, s.taken, s.draft];
    const rows = [...all.map(id => ({ id, app: APP, type: 'docs|component', data: {} })), ...more];
    const { rowLookups } = require('../src/routes/sync/grantRows');
    const ok = await AUTH.readableItems(rows, { app: APP, user: null, ...rowLookups(db, TABLE, APP) });
    assert.deepStrictEqual(ok.slice(0, 5), [false, true, true, false, false]);
    assert.ok(ok.slice(5).every(Boolean));
  });
  server.close();

  console.log('dataset routes');
  const dataset = async (w, env, options = {}, cols = ['id', "data->>'title' as title"]) => {
    const o = JSON.stringify(options);
    const base = ['uda', env, 'viewsById', 999999];
    const n = (await graphs[w].getAsync([[...base, 'options', o, 'length']])).jsonGraph.uda[env].viewsById[999999].options[o].length;
    const g = n ? (await graphs[w].getAsync([[...base, 'options', o, 'dataByIndex', { from: 0, to: 40 }, cols]])).jsonGraph.uda[env].viewsById[999999].options[o].dataByIndex : {};
    const titles = Object.values(g).map(r => val(r[cols[1]])).filter(Boolean);
    return { n: +n, titles };
  };
  await t('page rows through a dataset query: only the readable ones, and the count agrees', async () => {
    const anon = await dataset('anon', `${APP}+docs|page`);
    const staff = await dataset('staff', `${APP}+docs|page`);
    assert.ok(anon.titles.includes('open') && !anon.titles.includes('closed'), JSON.stringify(anon));
    assert.ok(staff.titles.includes('open') && staff.titles.includes('closed'));
    assert.strictEqual(anon.n, anon.titles.length);
    assert.strictEqual(staff.n, staff.titles.length);
  });
  await t('sections through a dataset query, and by id', async () => {
    const anon = await dataset('anon', `${APP}+docs|component`);
    assert.ok(anon.titles.includes('shared') && !anon.titles.some(x => /^closed|draft|taken/.test(x)), JSON.stringify(anon));
    assert.deepStrictEqual((await dataset('anon', `${APP}+team|component`)), { n: 0, titles: [] });
    assert.ok((await dataset('staff', `${APP}+team|component`)).titles.includes('team'));
    const env = `${APP}+docs|component`, col = "data->>'title' as title";
    const get = async (w) => JSON.stringify((await graphs[w].getAsync([['uda', env, 'viewsById', 999999, 'dataById', [s.closed, s.shared, p.closed], [col]]])).jsonGraph.uda[env].viewsById[999999].dataById);
    const anonIds = await get('anon');
    assert.ok(anonIds.includes('"shared"') && !anonIds.includes('closed'), anonIds);
    assert.ok((await get('staff')).includes('closed'));
  });
  await t('filters, grouping and ordering still work on them', async () => {
    const r = await dataset('staff', `${APP}+docs|page`, { filter: { "data->>'title'": ['open'] }, orderBy: { id: 'asc' } });
    assert.deepStrictEqual(r, { n: 1, titles: ['open'] });
    const g = await dataset('anon', `${APP}+docs|page`, { groupBy: ["data->>'title'"] }, ['count(1) as n', "data->>'title' as title"]);
    assert.strictEqual(g.n, g.titles.length);
    assert.ok(!g.titles.includes('closed'));
  });
  await t('plain dataset rows kept in the main table are answered as they were', async () => {
    const a = await insert('old_set', { title: 'row a' });
    await insert('old_set', { title: 'row b' });
    for (const w of ['anon', 'staff']) assert.deepStrictEqual((await dataset(w, `${APP}+old_set`)).titles.sort(), ['row a', 'row b']);
    const env = `${APP}+old_set`;
    assert.ok(JSON.stringify(await graphs.anon.getAsync([['uda', env, 'viewsById', 999999, 'dataById', [a], ["data->>'title' as title"]]])).includes('row a'));
  });
  await t('a joined source is held to the same rows', async () => {
    const join = { sources: { ds: {}, b: { env: `${APP}+docs|page`, view_id: 999999 } }, on: [{ table: 'b', type: 'left', on: 'ds.app = b.app' }] };
    const cols = ['ds.id as id', "b.data->>'title' as title"];
    const { titles } = await dataset('anon', `${APP}+other|page`, { join }, cols);
    assert.ok(titles.includes('open') && !titles.includes('closed'), JSON.stringify(titles));
  });

  console.log('when it is switched off, or cannot tell');
  await t('DMS_AUTH_SECTIONS=log serves the section and records it; any other value refuses', async () => {
    process.env.DMS_AUTH_SECTIONS = 'log';
    denied.length = 0;
    try {
      assert.strictEqual(await reads('anon', s.closed), true);
      assert.ok(denied.some(l => l.includes(String(s.closed))));
      assert.ok((await dataset('anon', `${APP}+docs|component`)).titles.some(x => x.startsWith('closed')));
      assert.strictEqual(await reads('anon', p.closed), false, 'the page itself stays closed');
      process.env.DMS_AUTH_SECTIONS = 'off';
      assert.strictEqual(await reads('anon', s.closed), false);
    } finally { delete process.env.DMS_AUTH_SECTIONS; }
  });
  await t('a pattern with an unusable page rule refuses its own rows and disturbs no others', async () => {
    await insert('prod|broken:pattern', { name: 'broken', pattern_type: 'page', authPermissions: PUBLIC, authRules: { page: { owner: 'parent-pattern+row' } } });
    const sec = await section('broken', 'broken');
    const pg = await page('broken', 'broken', { sections: [sec] });
    AUTH.clearSnapshots();
    const r = (await graphs.anon.getAsync([['dms', 'data', APP, 'byId', [pg, sec, s.open], ['data']]])).jsonGraph.dms.data[APP].byId;
    assert.strictEqual(val(r[pg].data), 'no-access');
    assert.strictEqual(val(r[sec].data), 'no-access');
    assert.ok(val(r[s.open].data).title);
  });
  await t('a failed lookup is an error, not "no access"', async () => {
    const rows = [{ id: s.closed, app: APP, type: 'docs|component', data: {} }];
    await assert.rejects(AUTH.readableItems(rows, { app: APP, user: null, loadListers: async () => { throw new Error('down'); } }), /down/);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
