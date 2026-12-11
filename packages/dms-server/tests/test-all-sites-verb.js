/**
 * `all-sites`, the verb that reaches every site (planning/tasks/current/auth-all-sites-verbs-and-site-defaults.md):
 *
 *   - giving it is refused unless the writer holds it by name on that site: to `<app> Admin`, to a `*`
 *     holder, on a create, to a group, by mass edit; under `log` mode too. Taking it away is open.
 *   - a new site row with no grants gets the defaults (routes/auth/siteDefaults.js); one with grants keeps them.
 *   - scripts/grant-all-sites.js names the first holder: dry run, apply, a group's members, idempotent.
 *
 * The handlers' side (who passes the all-sites routes) is in test-auth-platform.js and test-auth-access.js.
 *
 * Run: DMS_TEST_DB=cli-test DMS_DB_ENV=cli-test node tests/test-all-sites-verb.js
 */
const DMS_DB = process.env.DMS_TEST_DB || 'cli-test';
process.env.DMS_DB_ENV = DMS_DB;
process.env.DMS_AUTH_MODE = 'log';   // the guard must hold under the looser mode
const assert = require('assert');
const os = require('os');
const { join } = require('path');
const { readFileSync, mkdtempSync, rmSync } = require('fs');
const { createTestGraph } = require('./graph');
const { resolveTable } = require('../src/db/table-resolver');
const { SqliteAdapter } = require('../src/db/adapters/sqlite');
const { registerWriteCheck } = require('../src/routes/dms/write-checks');
const { siteWriteCheck, defaultSiteGrants } = require('../src/routes/auth/siteDefaults');
const { holdsNamed, namedFor } = require('../src/routes/auth/grants');
const AUTH = require('../src/routes/auth');
const script = require('../src/scripts/grant-all-sites');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 4).join('\n      ')}`); }
};
const refused = async (p, re) => {
  let err;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, 'expected a refusal');
  if (re) assert.ok(re.test(err.message), err.message);
};

async function run() {
  console.log('no group name in code:');
  await t('nothing under src/auth, src/routes/auth or src/access-log compares a group to a quoted platform name', () => {
    const { readdirSync, statSync } = require('fs');
    const walk = (d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
    const hits = ['auth', 'routes/auth', 'access-log'].flatMap(d => walk(join(__dirname, '../src', d)))
      .filter(f => /['"`]AVAIL['"`]/.test(readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n')));
    assert.deepStrictEqual(hits, []);
  });

  console.log('named only:');
  await t('holdsNamed: the person the grants name; not `*`, not a group', () => {
    const ap = { groups: { Staff: ['all-sites'], Stars: ['*'] }, users: { 5: ['all-sites'], 6: ['*'] } };
    assert.strictEqual(holdsNamed({ id: 5, groups: [] }, ap, 'all-sites'), true);
    assert.strictEqual(holdsNamed({ id: 6, groups: ['Stars'] }, ap, 'all-sites'), false);
    assert.strictEqual(holdsNamed({ id: 7, groups: ['Staff'] }, ap, 'all-sites'), false);
    assert.strictEqual(holdsNamed(null, ap, 'all-sites'), false);
    assert.deepStrictEqual([...namedFor({ '*': ap, sub: { users: { 9: 'all-sites' } } }, 'all-sites')].sort(), ['groups:Staff', 'users:5', 'users:9']);
  });

  const { getDb, awaitReady } = require('../src/db');
  const db = getDb(DMS_DB);
  await awaitReady();
  registerWriteCheck('site', siteWriteCheck());

  const APP = `allsites_${Date.now()}`;
  const admin = { authed: true, id: 301, email: 'admin@x', groups: [`${APP} Admin`] };
  const star = { authed: true, id: 302, email: 'star@x', groups: ['Stars'] };
  const holder = { authed: true, id: 303, email: 'holder@x', groups: ['Staff'] };
  const g = Object.fromEntries(Object.entries({ admin, star, holder }).map(([k, u]) => [k, createTestGraph(DMS_DB, { user: u })]));
  await g.admin.ready;
  const newId = (r) => +Object.keys(r.jsonGraph.dms.data.byId).find(k => k !== '$__path');
  const T = resolveTable(APP, '', db.type, 'per-app').fullName;
  const stored = async (id) => {
    const { rows } = await db.query(`SELECT data FROM ${T} WHERE id = $1`, [id]);
    const d = rows[0].data;
    return (typeof d === 'string' ? JSON.parse(d) : d).authPermissions;
  };
  const edit = (who, id, ap) => g[who].callAsync(['dms', 'data', 'edit'], [APP, id, { authPermissions: ap }]);

  console.log('a new site:');
  let siteId;
  await t('created with no grants: gets `<app> Admin: *`, `public: []`, nobody else', async () => {
    siteId = newId(await g.admin.callAsync(['dms', 'data', 'create'], [APP, 'prod:site', { site_name: 'T' }]));
    assert.deepStrictEqual(await stored(siteId), defaultSiteGrants(APP));
    assert.deepStrictEqual(defaultSiteGrants(APP), { groups: { [`${APP} Admin`]: ['*'], public: [] }, users: {} });
  });
  await t('a create cannot carry the verb, for a person or a group', async () => {
    const other = `${APP}_b`;
    const og = createTestGraph(DMS_DB, { user: { ...admin, groups: [`${other} Admin`] } });
    await refused(og.callAsync(['dms', 'data', 'create'], [other, 'prod:site', { authPermissions: { groups: {}, users: { 301: ['all-sites'] } } }]), /all-sites/);
    await refused(og.callAsync(['dms', 'data', 'create'], [other, 'prod:site', { authPermissions: { groups: { [`${other} Admin`]: ['*', 'all-sites'] }, users: {} } }]), /all-sites/);
  });

  console.log('giving it:');
  const base = { groups: { [`${APP} Admin`]: ['*'], Stars: ['*'], Staff: ['auth-users'], public: [] }, users: {} };
  await t('the site admin edits the site\'s grants as before', async () => {
    await edit('admin', siteId, base);
    assert.deepStrictEqual((await stored(siteId)).groups.Staff, ['auth-users']);
  });
  await t('refused to the site admin and to a `*` holder, for themselves or anyone, under log mode', async () => {
    await refused(edit('admin', siteId, { ...base, users: { 301: ['all-sites'] } }), /only someone who holds it/);
    await refused(edit('admin', siteId, { ...base, users: { 999: ['auth-users', 'all-sites'] } }), /only someone who holds it/);
    await refused(edit('star', siteId, { ...base, users: { 302: ['all-sites'] } }), /only someone who holds it/);
    assert.deepStrictEqual((await stored(siteId)).users, {});
  });
  await t('refused for a group, whoever asks; refused by mass edit', async () => {
    await refused(edit('admin', siteId, { ...base, groups: { ...base.groups, Staff: ['auth-users', 'all-sites'] } }), /not to groups/);
    await refused(g.admin.callAsync(['dms', 'data', 'massedit'], [APP, 'prod:site', 'authPermissions', [{ users: { 301: ['all-sites'] } }]]));
  });

  console.log('the script names the first holder:');
  const tmp = mkdtempSync(join(os.tmpdir(), 'all-sites-'));
  const auth = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
  const sql = readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8').split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const stmt of sql.split(';').filter(s => s.trim())) await auth.query(stmt + ';');
  const q = require('../src/auth/utils/queries');
  await q.createProject(auth, APP, 'test');
  for (const grp of ['Staff', 'AVAIL']) { await q.ensureGroup(auth, grp, null, 'test'); }
  await q.assignGroupToProject(auth, 'Staff', APP, 0, 'test');
  const ids = {};
  for (const [email, groups] of Object.entries({ 'holder@x': ['Staff', 'AVAIL'], 'second@x': ['AVAIL'], 'third@x': ['Staff'] })) {
    await q.createUser(auth, email, 'x');
    for (const grp of groups) await q.assignUserToGroup(auth, email, grp, 'test');
    ids[email] = (await q.getUserByEmail(auth, email)).rows[0].id;
  }
  const lines = [];
  const say = (l) => lines.push(l);
  await t('dry run writes nothing; an unknown email is skipped', async () => {
    const r = await script.run(db, auth, T, { app: APP, users: ['holder@x', 'nobody@x'], apply: false }, say);
    assert.strictEqual(r.applied, false);
    assert.deepStrictEqual(r.unknown, ['nobody@x']);
    assert.deepStrictEqual((await stored(siteId)).users, {});
  });
  await t('--apply names them by id and keeps every other grant; a second run adds nothing', async () => {
    await script.run(db, auth, T, { app: APP, users: ['holder@x'], apply: true }, say);
    const ap = await stored(siteId);
    assert.deepStrictEqual(ap.users, { [ids['holder@x']]: ['all-sites'] });
    assert.deepStrictEqual(ap.groups, base.groups);
    const again = await script.run(db, auth, T, { app: APP, users: ['holder@x'], apply: true }, say);
    assert.strictEqual(again.applied, false);
  });
  await t('--from-group: the group\'s members as of now, with a warning for one in no group of the site', async () => {
    lines.length = 0;
    const r = await script.run(db, auth, T, { app: APP, users: [], fromGroup: 'AVAIL', apply: true }, say);
    assert.deepStrictEqual(r.adds.map(a => [a.email, a.onSite]), [['second@x', false]]);
    assert.ok(lines.some(l => /second@x.*in no group/.test(l)));
    assert.deepStrictEqual(Object.keys((await stored(siteId)).users).sort(), [ids['holder@x'], ids['second@x']].map(String).sort());
  });

  console.log('a holder hands it on:');
  const me = { ...holder, id: ids['holder@x'] };
  await t('the site row names them: siteHoldsNamed', async () => {
    AUTH.clearSnapshots && AUTH.clearSnapshots();
    assert.strictEqual(await AUTH.siteHoldsNamed(APP, me, 'all-sites'), true);
    assert.strictEqual(await AUTH.siteHoldsNamed(APP, admin, 'all-sites'), false);
    assert.strictEqual(await AUTH.siteHoldsNamed(`${APP}_none`, me, 'all-sites'), false);
  });
  await t('a holder who may edit the grants gives it to a person; still not to a group', async () => {
    const now = await stored(siteId);
    // (the ordinary right to edit this row's grants is still asked; under `log` it is only reported)
    const asAdmin = createTestGraph(DMS_DB, { user: { ...me, groups: [`${APP} Admin`] } });
    await asAdmin.callAsync(['dms', 'data', 'edit'], [APP, siteId, { authPermissions: { ...now, users: { ...now.users, [ids['third@x']]: ['all-sites'] } } }]);
    assert.deepStrictEqual((await stored(siteId)).users[ids['third@x']], ['all-sites']);
    await refused(asAdmin.callAsync(['dms', 'data', 'edit'], [APP, siteId, { authPermissions: { ...now, groups: { ...now.groups, Staff: ['all-sites'] } } }]), /not to groups/);
  });
  await t('anyone who may edit the grants takes it away, and keeps the ones already there', async () => {
    const now = await stored(siteId);
    const users = { ...now.users }; delete users[ids['third@x']];
    await edit('admin', siteId, { ...now, users });
    assert.strictEqual((await stored(siteId)).users[ids['third@x']], undefined);
    // an edit that leaves existing holders in place gives no one anything new
    await edit('admin', siteId, { ...now, users, groups: { ...now.groups, Staff: ['auth-users', 'auth-groups'] } });
    assert.deepStrictEqual((await stored(siteId)).users[ids['holder@x']], ['all-sites']);
  });

  await db.query(`DELETE FROM ${T} WHERE app IN ($1, $2)`, [APP, `${APP}_b`]).catch(() => {});
  await auth.end?.();
  rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
