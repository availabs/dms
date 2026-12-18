/**
 * The Access pages' reads and "disable account" (planning/tasks/current/access-pages-build-from-v6-designs.md):
 * src/auth/handlers/access.js, and user.js disableUser / planDisableUser.
 * Real SQLite auth database (temp file); the site's grants and the summary are injected.
 *
 * Run: node tests/test-auth-access.js
 */
const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync, rmSync } = require('fs');
const os = require('os');
const { SqliteAdapter } = require('../src/db/adapters/sqlite');
const { createSiteAuth } = require('../src/auth/utils/permissions');
const { hashPassword, createUserToken } = require('../src/auth/utils/crypto');
const q = require('../src/auth/utils/queries');
const accessH = require('../src/auth/handlers/access');
const userH = require('../src/auth/handlers/user');
const { narrowTo } = require('../src/routes/auth/summary');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 4).join('\n      ')}`); }
};
const refused = async (p, re = /authority|cannot/) => {
  let err;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, 'expected a refusal');
  assert.ok(re.test(err.message), err.message);
};

const GRANTS = { siteA: { groups: { Managers: ['auth-users'], public: [] }, users: {} }, siteB: { groups: { BMgr: ['auth-groups'] }, users: {} } };
const SUMMARY = (id) => ({
  mode: 'log', site: { id: 1, grants: { groups: { Managers: ['auth-users'] }, users: {} } },
  containers: [{
    id: 2, type: 'prod|docs:pattern', kind: 'pattern', instance: 'docs', reach: { inherit: true, override: true }, rows: { page: 3 },
    stored: { key: 'authPermissions', value: { groups: { Secret: ['*'] } } },
    grants: { self: { groups: { Viewers: ['view-page'], Editors: ['edit-page'], public: ['view-page'] }, users: { [id]: ['edit-page'] } }, descendants: { groups: {}, users: {} } },
    exceptions: [
      { id: 9, type: 'docs|page', kind: 'page', label: 'for editors', grants: { groups: { Editors: ['publish-page'] }, users: {} }, reach: { inherit: true, override: true } },
      { id: 10, type: 'docs|page', kind: 'page', label: 'sealed', grants: { groups: {}, users: {} }, reach: { inherit: false, override: true } },
      { id: 11, type: 'docs|page', kind: 'page', label: 'for viewers', grants: { groups: { Viewers: [] }, users: {} }, reach: { inherit: true, override: true } },
    ],
  }],
  skipped: [{ id: 5, type: 'docs|page', reason: 'x' }],
});

let db, tmp;
const calls = [];
const tok = {};
const idOf = async (email) => +(await db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
const siteGrants = {
  listSiteGrants: async (app, who) => (app === 'siteB' ? { grants: [], skipped: [] } : { grants: [{ id: 100, type: 'docs|page', who }], skipped: [] }),
  stripSiteGrants: async (app, who) => {
    const { rows } = await db.query('SELECT uig.group_name FROM users_in_groups uig INNER JOIN users u ON u.email = uig.user_email WHERE u.id = $1', [who.users]);
    calls.push({ app, groupsAtStrip: rows.map(r => r.group_name) });
    return { written: [], skipped: [] };
  },
};
const ctx = {
  subdomain: '', siteGrants,
  siteAuth: createSiteAuth({ loadSiteGrants: async (app) => GRANTS[app] || null }),
  siteAccess: { summary: async (app) => ({ app, ...SUMMARY(await idOf('view@t')) }) },
};
const A = { app: 'siteA', project: 'siteA' };

const GROUPS = {
  'siteA Admin': ['siteA'], Managers: ['siteA'], Viewers: ['siteA'], Editors: ['siteA'], Shared: ['siteA', 'siteB'],
  BMgr: ['siteB'], Loose: [], Empty: ['siteA'],
};
const USERS = {
  'plat@t': ['AVAIL'], 'mgr@t': ['Managers'], 'view@t': ['Viewers'], 'edit@t': ['Editors', 'Shared'], 'admin@t': ['siteA Admin'],
  'b@t': ['BMgr'], 'loose@t': ['Loose'], 'nowhere@t': [], 'nogroup@t': [],
};
const at = (daysAgo, now) => new Date(now - daysAgo * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

async function setup() {
  tmp = mkdtempSync(join(os.tmpdir(), 'auth-access-'));
  db = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
  const sql = readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8')
    .split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const stmt of sql.split(';').filter(s => s.trim())) await db.query(stmt + ';');
  for (const p of ['siteA', 'siteB', 'siteC']) await q.createProject(db, p, 'test');
  await q.ensureGroup(db, 'AVAIL', null, 'test');
  for (const [g, projects] of Object.entries(GROUPS)) {
    await q.createGroup(db, g, null, 'test');
    for (const p of projects) await q.assignGroupToProject(db, g, p, 0, 'test');
  }
  const hash = hashPassword('pw');
  for (const [email, groups] of Object.entries(USERS)) {
    await q.createUser(db, email, hash);
    for (const g of groups) await q.assignUserToGroup(db, email, g, 'test');
    tok[email] = await createUserToken(email, hash, 'siteA');
  }
  // the one person named for every site on siteA's row; AVAIL holds `*` there and is linked to it
  await q.assignGroupToProject(db, 'AVAIL', 'siteA', 10, 'test');
  GRANTS.siteA.groups.AVAIL = ['*'];
  GRANTS.siteA.users[await idOf('plat@t')] = ['all-sites'];
}

async function main() {
  await setup();
  const now = Date.parse('2026-12-10T12:00:00Z');
  const login = (email, project, daysAgo) =>
    db.query('INSERT INTO logins (user_email, project_name, created_at) VALUES ($1, $2, $3)', [email, project, at(daysAgo, now)]);
  for (const [e, p, d] of [['view@t', 'siteA', 0], ['view@t', 'siteA', 1], ['view@t', 'siteA', 40], ['edit@t', 'siteA', 3],
    ['edit@t', 'siteB', 2], ['nogroup@t', 'siteA', 10], ['mgr@t', 'siteA', 80], ['b@t', 'siteB', 200]]) await login(e, p, d);
  await db.query('INSERT INTO failed_logins (ip, attempted_at) VALUES ($1, $2)', ['1.1.1.1', at(1, now)]);
  await db.query('INSERT INTO failed_logins (ip, attempted_at) VALUES ($1, $2)', ['1.1.1.1', at(60, now)]);

  console.log('/access/summary, /access/mine:');
  await t('summary: auth-users or auth-groups on the site row; a viewer is refused', async () => {
    const s = await accessH.summary(db, { token: tok['mgr@t'], ...A }, ctx);
    assert.strictEqual(s.app, 'siteA');
    assert.strictEqual(s.containers.length, 1);
    await refused(accessH.summary(db, { token: tok['view@t'], ...A }, ctx));
    await refused(accessH.summary(db, { token: tok['b@t'], ...A }, ctx), /authority/);
  });
  await t('the site is named by `project` or by `app`: either alone will do (gap 15)', async () => {
    assert.strictEqual((await accessH.summary(db, { token: tok['mgr@t'], project: 'siteA' }, ctx)).app, 'siteA');
    assert.strictEqual((await accessH.summary(db, { token: tok['mgr@t'], app: 'siteA' }, ctx)).app, 'siteA');
    await refused(accessH.summary(db, { token: tok['mgr@t'], app: 'siteA', project: 'siteB' }, ctx), /authority|govern/);
    await refused(accessH.summary(db, { token: tok['mgr@t'] }, ctx), /authority|site/);
  });
  await t('mine: anyone signed in; only their id, their groups here and the built-in grantees', async () => {
    const m = await accessH.mine(db, { token: tok['view@t'], ...A }, ctx);
    assert.deepStrictEqual(m.groups, ['Viewers']);
    const c = m.containers[0];
    assert.deepStrictEqual(Object.keys(c.grants.self.groups).sort(), ['Viewers', 'public']);
    assert.deepStrictEqual(Object.keys(c.grants.self.users), [String(await idOf('view@t'))]);
    assert.deepStrictEqual(c.exceptions.map(e => e.label), ['sealed', 'for viewers'], 'a row that names them or cuts inheritance');
    assert.deepStrictEqual(m.site.grants.groups, {});
    assert.strictEqual(c.stored, undefined, 'the stored value names everyone: not shown to one person');
    assert.deepStrictEqual(m.skipped, []);
  });
  await t('narrowTo: someone in no group still sees what everyone gets', async () => {
    const n = narrowTo(SUMMARY(7), { id: 99, groups: [] });
    assert.deepStrictEqual(n.containers[0].grants.self, { groups: { public: ['view-page'] }, users: {} });
    assert.deepStrictEqual(n.containers[0].exceptions.map(e => e.id), [10]);
  });

  console.log('/access/signins:');
  await t('per day, per person, and who did not sign in', async () => {
    const r = await accessH.signIns(db, { token: tok['mgr@t'], ...A, days: 30 }, ctx, now);
    assert.strictEqual(r.days.length, 30);
    assert.strictEqual(r.days[29].day, '2026-12-10');
    assert.strictEqual(r.days[29].count, 1);
    assert.strictEqual(r.total, 4, 'view x2, edit, nogroup; view@40d and mgr@80d are outside 30 days');
    assert.deepStrictEqual(r.people.map(p => [p.email, p.count]), [['view@t', 2], ['edit@t', 1], ['nogroup@t', 1]]);
    const view = r.people[0];
    assert.strictEqual(view.weeks.length, 12);
    assert.strictEqual(view.weeks[11], 2);
    assert.strictEqual(view.weeks.reduce((a, b) => a + b, 0), 3, 'the 40-day-old one is in the weekly trend');
    assert.ok(r.idle.some(p => p.email === 'mgr@t' && p.last_login), 'signed in 80 days ago: idle, with a last sign-in');
    assert.ok(r.idle.some(p => p.email === 'admin@t' && !p.last_login));
    assert.ok(!r.people.concat(r.idle).some(p => p.email === 'b@t'), 'another site\'s person');
    await refused(accessH.signIns(db, { token: tok['view@t'], ...A }, ctx, now));
  });
  await t('perDay / perWeek', async () => {
    const d = 24 * 60 * 60 * 1000;
    assert.deepStrictEqual(accessH.perDay([now, now - d, now - 5 * d], 3, now).map(x => x.count), [0, 1, 1]);
    const w = accessH.perWeek([now, now - 8 * d, now - 83 * d, now - 90 * d], now);
    assert.deepStrictEqual([w[11], w[10], w[0], w.reduce((a, b) => a + b, 0)], [1, 1, 1, 3]);
  });

  console.log('every site (the platform group only):');
  await t('refused without `all-sites` by name: a site admin, a request naming no site', async () => {
    for (const h of ['allPeople', 'allGroups', 'allSites', 'allSignIns']) {
      await refused(accessH[h](db, { token: tok['plat@t'] }, ctx));
      await refused(accessH[h](db, { token: tok['mgr@t'], ...A }, ctx));
      await refused(accessH[h](db, { token: tok['admin@t'], ...A }, ctx));
    }
    await refused(userH.planDisableUser(db, { token: tok['admin@t'], user_email: 'view@t' }, ctx));
    await refused(userH.disableUser(db, { token: tok['admin@t'], user_email: 'view@t' }, ctx));
  });
  await t('all people: each account\'s sites; on no site; in no group', async () => {
    const { people, counts } = await accessH.allPeople(db, { token: tok['plat@t'], ...A }, ctx);
    const by = Object.fromEntries(people.map(p => [p.email, p]));
    assert.deepStrictEqual(by['edit@t'].sites.map(s => [s.project, s.groups.slice().sort()]), [['siteA', ['Editors', 'Shared']], ['siteB', ['Shared']]]);
    assert.deepStrictEqual(by['nowhere@t'].sites, []);
    assert.deepStrictEqual(by['loose@t'].sites, []);
    assert.deepStrictEqual(by['loose@t'].loose_groups, ['Loose']);
    assert.deepStrictEqual(by['nogroup@t'].sites.map(s => [s.project, s.groups]), [['siteA', []]]);
    // AVAIL is linked to the schema's own `avail_auth` project, and here to siteA
    assert.deepStrictEqual(by['plat@t'].sites.map(s => s.project).sort(), ['avail_auth', 'siteA']);
    // nowhere@t, loose@t: no group on a site, no sign-in, no request anywhere
    assert.strictEqual(counts.no_site, 2);
    assert.strictEqual(counts.no_group, 1);
    assert.strictEqual(counts.total, +(await db.query('SELECT count(1) AS n FROM users')).rows[0].n);
  });
  await t('all groups: people, sites; on no site, shared, empty', async () => {
    const { groups, counts } = await accessH.allGroups(db, { token: tok['plat@t'], ...A }, ctx);
    const by = Object.fromEntries(groups.map(g => [g.name, g]));
    assert.deepStrictEqual(by.Shared.projects, ['siteA', 'siteB']);
    assert.strictEqual(by.Shared.num_members, 1);
    assert.deepStrictEqual(by.Loose.projects, []);
    assert.strictEqual(counts.shared, 2);   // Shared, and AVAIL (avail_auth + siteA)
    assert.strictEqual(counts.no_site, groups.filter(g => !g.projects.length).length);
    assert.ok(counts.empty >= 1);
  });
  await t('all sites: people counts match the site\'s own list', async () => {
    const { sites } = await accessH.allSites(db, { token: tok['plat@t'], ...A }, ctx);
    const a = sites.find(s => s.project === 'siteA');
    const own = await userH.getUsersByProject(db, { token: tok['mgr@t'], ...A }, ctx);
    assert.deepStrictEqual(a.counts, own.counts);
    assert.strictEqual(a.admins, 1);
    assert.ok(a.last_login);
    assert.strictEqual(sites.find(s => s.project === 'siteC').counts.total, 0);
  });
  await t('all sign-ins: by site, and failed sign-ins per day', async () => {
    const r = await accessH.allSignIns(db, { token: tok['plat@t'], ...A, days: 30 }, ctx, now);
    assert.strictEqual(r.total, 5);
    assert.strictEqual(r.failed_total, 1);
    assert.strictEqual(r.failed.reduce((a, d) => a + d.count, 0), 1);
    const a = r.sites.find(s => s.project === 'siteA');
    assert.deepStrictEqual([a.count, a.signed_in], [4, 3]);
    const c = r.sites.find(s => s.project === 'siteC');
    assert.deepStrictEqual([c.count, c.last_login], [0, null]);
    assert.ok(r.sites.find(s => s.project === 'siteB').last_login);
  });

  console.log('/user/disable:');
  await t('plan: every group, per site, with the grants that would be stripped; nothing written', async () => {
    const plan = await userH.planDisableUser(db, { token: tok['plat@t'], ...A, user_email: 'edit@t' }, ctx);
    assert.deepStrictEqual(plan.groups.slice().sort(), ['Editors', 'Shared']);
    assert.deepStrictEqual(plan.sites.map(s => [s.project, s.groups.slice().sort(), s.siteGrants.length]), [['siteA', ['Editors', 'Shared'], 1], ['siteB', ['Shared'], 0]]);
    assert.strictEqual((await q.getUserGroups(db, 'edit@t', 'siteA')).rows.length, 2);
    assert.strictEqual(calls.length, 0);
  });
  await t('disable: grants stripped first on each site, then every membership; the account stays', async () => {
    const r = await userH.disableUser(db, { token: tok['plat@t'], ...A, user_email: 'edit@t' }, ctx);
    assert.ok(/every group/.test(r.message));
    assert.deepStrictEqual(calls.map(c => c.app), ['siteA', 'siteB']);
    assert.ok(calls.every(c => c.groupsAtStrip.length === 2), 'still a member while grants are stripped');
    assert.strictEqual((await db.query('SELECT count(1) AS n FROM users_in_groups WHERE user_email = $1', ['edit@t'])).rows[0].n, 0);
    assert.strictEqual((await q.getUserByEmail(db, 'edit@t')).rows.length, 1);
    const { users } = await userH.getUsersByProject(db, { token: tok['mgr@t'], ...A }, ctx);
    assert.deepStrictEqual(users.find(u => u.email === 'edit@t').groups, [], 'they signed in here, so they are listed in no group');
  });
  await t('a group on no site goes too; not your own account; not a missing one', async () => {
    await userH.disableUser(db, { token: tok['plat@t'], ...A, user_email: 'loose@t' }, ctx);
    assert.strictEqual((await db.query('SELECT count(1) AS n FROM users_in_groups WHERE user_email = $1', ['loose@t'])).rows[0].n, 0);
    await refused(userH.disableUser(db, { token: tok['plat@t'], ...A, user_email: 'plat@t' }, ctx), /your own/);
    await refused(userH.disableUser(db, { token: tok['plat@t'], ...A, user_email: 'ghost@t' }, ctx), /No account/);
  });

  rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
