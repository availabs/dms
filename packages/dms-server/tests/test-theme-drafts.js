/**
 * Theme drafts as rows (agent-themes-from-chat.md, D4), through the dms.data routes under `enforce`:
 *   - `{site}|theme_draft` needs `manage-themes` on the site row to create, edit, delete AND read (rules.js
 *     `theme_draft`, the same rule as admin.format.js themeDraftFormat);
 *   - the write check (plugins/themeRelease.js draftWriteCheck) refuses a draft with problems and a second draft
 *     of one name, on create and on edit.
 *
 * Database: DMS_TEST_DB=dms-sqlite-test (default) or dms-postgres-test.
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB;
const assert = require('assert');
const { createTestGraph } = require('./graph');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.message}`); }
};
async function withMode(mode, fn) {
  const prev = process.env.DMS_AUTH_MODE;
  const warn = console.warn;
  process.env.DMS_AUTH_MODE = mode;
  console.warn = (...a) => { const s = a.join(' '); if (!s.includes('would-deny')) warn(...a); };
  try { return await fn(); }
  finally { console.warn = warn; if (prev === undefined) delete process.env.DMS_AUTH_MODE; else process.env.DMS_AUTH_MODE = prev; }
}
async function outcome(promise) {
  try {
    const res = await promise;
    const s = JSON.stringify(res || {});
    return s.includes('"$type":"error"') ? s : null;
  } catch (e) { return (e && (e.message || JSON.stringify(e))) || 'error'; }
}
const refused = async (p, re) => { const m = await outcome(p); assert(m !== null, 'expected a refusal, the write went through'); if (re) assert(re.test(m), `refused, but not for that: ${m.slice(0, 300)}`); };
const allowed = async (p) => { const m = await outcome(p); assert(m === null, `expected success, got: ${m && m.slice(0, 300)}`); };

async function run() {
  const { getDb, awaitReady } = require('../src/db');
  getDb(DMS_DB);
  await awaitReady();

  const APP = `themedrafts_${Date.now()}`;
  const u = (id, groups) => ({ authed: true, id, email: `${id}@x`, groups });
  const stranger = u(30, []);
  const themer = u(31, ['Themers']);
  const admin = u(38, [`${APP} Admin`]);
  const graphs = {};
  const as = (user) => graphs[user ? user.id : 'anon'] || (graphs[user ? user.id : 'anon'] = createTestGraph(DMS_DB, { user }));
  const call = (user, path, args) => as(user).callAsync(path, args);
  const create = (user, type, data = {}) => call(user, ['dms', 'data', 'create'], [APP, type, data]);
  const edit = (user, id, data) => call(user, ['dms', 'data', 'edit'], [APP, id, data]);
  const idOf = (res) => +Object.keys(res.jsonGraph.dms.data.byId)[0];
  const read = async (user, id) => {
    const res = await as(user).getAsync([['dms', 'data', APP, 'byId', id, 'data']]);
    const data = res.jsonGraph.dms.data[APP].byId[id]?.data;
    const d = data && typeof data === 'object' && data.value !== undefined ? data.value : data;
    if (typeof d !== 'string') return d;
    try { return JSON.parse(d); } catch { return d; }   // 'no-access': refused
  };

  as(admin);
  require('../src/plugins/themeRoutes').registerDraftWriteCheck({ controller: as(admin).controller });

  const SITE_SELF = [{ value: 'manage-themes', implies: ['read', 'edit'], fields: ['theme_refs'] }];
  await withMode('log', async () => idOf(await create(admin, 'prod:site', {
    site_name: 'Site', patterns: [],
    authPermissions: { groups: { Themers: ['manage-themes'] } },
    authVocabulary: { self: SITE_SELF, descendants: [] },
  })));
  for (const user of [stranger, themer, admin]) await as(user).ready;

  const draft = { name: 'harbor', theme: { layout: { wrapper: 'bg-[#0b3d5c]' } }, files: {} };
  let id = null;
  console.log('\ntheme_draft: manage-themes on the site row');
  await t('enforce: a stranger may not create one', () => withMode('enforce', () => refused(create(stranger, 'prod|theme_draft', draft))));
  await t('enforce: a holder of manage-themes may', () => withMode('enforce', async () => { id = idOf(await create(themer, 'prod|theme_draft', draft)); assert(id > 0); }));
  await t('enforce: edits need it too', () => withMode('enforce', async () => {
    await refused(edit(stranger, id, { theme: { layout: { wrapper: 'p-4' } } }));
    await allowed(edit(themer, id, { theme: { layout: { wrapper: 'bg-[#123456] p-4' } } }));
  }));
  await t('enforce: so do reads (a draft is work in progress)', () => withMode('enforce', async () => {
    const mine = await read(themer, id);
    assert.strictEqual(mine && mine.theme.layout.wrapper, 'bg-[#123456] p-4');
    const theirs = await read(stranger, id);
    assert(!theirs || !theirs.theme, `a stranger read it: ${JSON.stringify(theirs).slice(0, 120)}`);
    assert.strictEqual(theirs, 'no-access');
    const anon = await read(null, id);
    assert(!anon || !anon.theme, 'read signed out');
  }));

  console.log('\ntheme_draft: the write check');
  await t('a draft with markup is refused, on create and on edit', () => withMode('enforce', async () => {
    await refused(create(themer, 'prod|theme_draft', { name: 'bad', theme: { x: '<script>alert(1)</script>' } }), /contains/);
    await refused(edit(themer, id, { theme: { logo: { link: 'javascript:alert(1)' } } }), /javascript/);
  }));
  await t('an SVG that runs script is refused', () => withMode('enforce', () =>
    refused(edit(themer, id, { files: { 'logo.svg': { content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="2"/></svg>').toString('base64') } } }), /plain drawing/)));
  await t('a second draft of one name is refused', () => withMode('enforce', () =>
    refused(create(themer, 'prod|theme_draft', draft), /exists/)));
  await t('the stored draft is unchanged by the refused writes', async () => {
    const d = await read(admin, id);
    assert.deepStrictEqual(d.theme, { layout: { wrapper: 'bg-[#123456] p-4' } });
    assert.deepStrictEqual(d.files || {}, {});
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
