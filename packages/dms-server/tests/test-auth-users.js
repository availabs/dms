/**
 * Users, signup requests and invites by permission (planning/tasks/current/permissions-auth-users-and-signup.md):
 * each handler passes by `auth-users` on the named auth row, by level (transition), or not at all; the
 * protected-group rule and the group's project bound the permission path; /signup/assign/group is closed
 * to anonymous callers beyond self-signup into `${project} Public`.
 * Real SQLite auth database (temp file); the DMS pattern rows are injected.
 *
 * Run: node tests/test-auth-users.js
 */
const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync, rmSync } = require('fs');
const os = require('os');
const { SqliteAdapter } = require('../src/db/adapters/sqlite');
const { createSiteAuth } = require('../src/auth/utils/permissions');
const { hashPassword, createUserToken } = require('../src/auth/utils/crypto');
const q = require('../src/auth/utils/queries');
const authH = require('../src/auth/handlers/auth');
const userH = require('../src/auth/handlers/user');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};
const refused = async (p, re = /authority|cannot|can only|Self-signup|does not/) => {
  let err;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, 'expected a refusal');
  assert.ok(re.test(err.message), err.message);
};

const ap = (groups = {}, users = {}) => ({ groups, users });
// app → the SITE ROW's grants (what createSiteAuth's loader returns): the auth verbs live there (rule 3)
const GRANTS = {
  siteA: ap({ Managers: ['auth-users'], Owners: ['*'], Keepers: ['edit-pattern-permissions'], public: [] }),
  openApp: null,
};
// Site grants (siteGrants.js) faked: records strip calls with what the auth DB held at that moment.
const calls = [];
let db;
const siteGrants = {
  listSiteGrants: async (app, who) => ({ grants: [{ id: 100, type: 'docs|page', app, who }], skipped: [] }),
  stripSiteGrants: async (app, who) => {
    const { rows } = who.users != null
      ? await db.query('SELECT group_name FROM users_in_groups uig INNER JOIN users u ON u.email = uig.user_email WHERE u.id = $1', [who.users])
      : await db.query('SELECT project_name AS group_name FROM groups_in_projects WHERE group_name = $1', [who.groups]);
    calls.push({ app, who, userId: who.users, groupsAtStrip: rows.map(r => r.group_name) });
    return { written: [{ id: 100 }], skipped: [] };
  },
};
const ctx = { subdomain: '', siteAuth: createSiteAuth({ loadSiteGrants: async (app) => GRANTS[app] || null }), siteGrants };
const A = { app: 'siteA' };
const OPEN = { app: 'openApp' };

// group → [project, level][]
const GROUPS = {
  'siteA Admin': [['siteA', 10]], 'siteA Public': [['siteA', 0]], Managers: [['siteA', 0]], Viewers: [['siteA', 0]],
  Owners: [['siteA', 0]], Keepers: [['siteA', 0]], Editors: [['siteA', 5]], Shared: [['siteA', 0], ['siteB', 0]],
  'siteB Admin': [['siteB', 10]], 'openApp Public': [['openApp', 0]], OpenViewers: [['openApp', 0]],
};
// user → groups
const USERS = {
  'mgr@t': ['Managers'], 'lvl5@t': ['Editors'], 'admin@t': ['siteA Admin'], 'viewer@t': ['Viewers'],
  'victim@t': ['Viewers'], 'victim2@t': ['Viewers'], 'owner@t': ['Owners'], 'keeper@t': ['Keepers'],
  'shared@t': ['Shared', 'Viewers'], 'multi@t': ['Viewers', 'siteB Admin'],
  'leaver@t': ['Viewers', 'Shared', 'siteB Admin'], 'leaver2@t': ['Viewers'], 'outsider@t': ['siteB Admin'], 'orphan@t': [], 'nogroup@t': [], 'elsewhere@t': [], 'openuser@t': ['OpenViewers'],
};

let tmp;
const tok = {};

async function setup() {
  tmp = mkdtempSync(join(os.tmpdir(), 'auth-users-'));
  db = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
  const sql = readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8')
    .split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const stmt of sql.split(';').filter(s => s.trim())) await db.query(stmt + ';');

  for (const p of ['siteA', 'siteB', 'openApp']) await q.createProject(db, p, 'test');
  for (const [g, links] of Object.entries(GROUPS)) {
    await q.createGroup(db, g, null, 'test');
    for (const [p, lvl] of links) await q.assignGroupToProject(db, g, p, lvl, 'test');
  }
  const hash = hashPassword('pw');
  for (const [email, groups] of Object.entries(USERS)) {
    await q.createUser(db, email, hash);
    for (const g of groups) await q.assignUserToGroup(db, email, g, 'test');
    tok[email] = await createUserToken(email, hash, 'siteA');
  }
}

const groupsOf = async (email) =>
  (await db.query('SELECT group_name FROM users_in_groups WHERE user_email = $1', [email])).rows.map(r => r.group_name);

async function main() {
  await setup();

  console.log('/users/byProject:');
  await t('auth-users (level 0) lists the project, with manageable flags', async () => {
    const { users } = await userH.getUsersByProject(db, { token: tok['mgr@t'], project: 'siteA', ...A }, ctx);
    const m = Object.fromEntries(users.map(u => [u.email, u.manageable]));
    assert.strictEqual(m['victim@t'], true);
    assert.strictEqual(m['admin@t'], false, 'siteA Admin is protected');
    assert.strictEqual(m['owner@t'], false, '* holder group is protected');
    assert.strictEqual(m['keeper@t'], false, 'edit-pattern-permissions on the admin row is protected');
    assert.strictEqual(m['shared@t'], true, 'a shared group is judged by the calling site\'s grants alone');
    assert.strictEqual(m['multi@t'], true, 'only this project\'s groups are listed and judged');
  });
  await t('a person in no group is listed when they signed in here; not when only elsewhere', async () => {
    await q.logLogin(db, 'nogroup@t', 'siteA');
    await q.logLogin(db, 'elsewhere@t', 'siteB');
    const { users, counts } = await userH.getUsersByProject(db, { token: tok['mgr@t'], project: 'siteA', ...A }, ctx);
    const by = Object.fromEntries(users.map(u => [u.email, u]));
    assert.deepStrictEqual(by['nogroup@t'].groups, []);
    assert.strictEqual(by['nogroup@t'].manageable, true);
    assert.strictEqual(by['nogroup@t'].sign_ins, 1);
    assert.ok(by['nogroup@t'].last_login);
    assert.ok(!by['elsewhere@t'], 'signed in on another site only');
    assert.ok(!by['orphan@t'], 'no group, sign-in or request anywhere');
    assert.strictEqual(counts.no_group, 1);
    assert.strictEqual(counts.total, users.length);
    assert.strictEqual(counts.never_signed_in, users.filter(u => u.account && !u.last_login).length);
  });
  await t('a person whose last group is removed is still listed, in no group', async () => {
    await q.createUser(db, 'lastgroup@t', hashPassword('pw'));
    await q.assignUserToGroup(db, 'lastgroup@t', 'Viewers', 'test');
    await q.logLogin(db, 'lastgroup@t', 'siteA');
    await q.removeUserFromGroup(db, 'lastgroup@t', 'Viewers');
    const { users } = await userH.getUsersByProject(db, { token: tok['mgr@t'], project: 'siteA', ...A }, ctx);
    assert.deepStrictEqual(users.find(u => u.email === 'lastgroup@t').groups, []);
  });
  await t('an open invite is listed without an account; a signup request too', async () => {
    await q.createSignupRequest(db, 'invited@t', 'siteA', 'awaiting');
    await q.createSignupRequest(db, 'orphan@t', 'siteA', 'pending');
    const { users, counts } = await userH.getUsersByProject(db, { token: tok['mgr@t'], project: 'siteA', ...A }, ctx);
    const by = Object.fromEntries(users.map(u => [u.email, u]));
    assert.strictEqual(by['invited@t'].account, false);
    assert.strictEqual(by['invited@t'].id, null);
    assert.strictEqual(by['invited@t'].request, 'awaiting');
    assert.strictEqual(by['orphan@t'].account, true);
    assert.strictEqual(counts.invited, 1);
    await q.deleteSignupRequest(db, 'invited@t', 'siteA');
    await q.deleteSignupRequest(db, 'orphan@t', 'siteA');
  });
  await t('counts: not signed in for 90 days', async () => {
    const day = 24 * 60 * 60 * 1000, now = Date.parse('2026-12-10T00:00:00Z');
    const c = userH.peopleCounts([
      { account: true, groups: ['g'], last_login: '2026-12-01 10:00:00' },
      { account: true, groups: ['g'], last_login: new Date(now - 100 * day) },
      { account: true, groups: [], last_login: null },
      { account: false, groups: [], last_login: null },
    ], now);
    assert.deepStrictEqual(c, { total: 4, no_group: 1, invited: 1, never_signed_in: 1, inactive: 1 });
  });
  await t('no permission, level < 10 → refused', async () => {
    await refused(userH.getUsersByProject(db, { token: tok['viewer@t'], project: 'siteA', ...A }, ctx));
    await refused(userH.getUsersByProject(db, { token: tok['lvl5@t'], project: 'siteA', ...A }, ctx));
  });
  // gap 15 (stage4-app-platform-gaps.md): `project` alone names the site as `app` does
  await t('auth-users naming the site by `project` alone is judged on that site\'s row', async () => {
    const { users } = await userH.getUsersByProject(db, { token: tok['mgr@t'], project: 'siteA' }, ctx);
    assert.ok(users.some(u => u.email === 'victim@t'));
    await refused(userH.getUsersByProject(db, { token: tok['viewer@t'], project: 'siteA' }, ctx));
    await refused(userH.getUsersByProject(db, { token: tok['mgr@t'] }, ctx));
  });
  // AUTH LEVELS ARE DEPRECATED (owner, 2026-11-03). A level alone used to pass this route —
  // `authority()` reported `byLevel` and the handler accepted it. Nothing reads a level now, so the
  // same caller is refused unless a GRANT on the project's auth object says otherwise.
  await t('a level alone no longer passes — the grant decides', async () => {
    await refused(userH.getUsersByProject(db, { token: tok['lvl5@t'], project: 'siteA', ...A }, ctx));
  });
  const inMode = async (mode, fn) => {
    const prev = process.env.DMS_AUTH_MODE, warn = console.warn;
    process.env.DMS_AUTH_MODE = mode; console.warn = () => {};
    try { await fn(); } finally {
      console.warn = warn;
      if (prev === undefined) delete process.env.DMS_AUTH_MODE; else process.env.DMS_AUTH_MODE = prev;
    }
  };
  await t('open auth row, log: a project member passes, a member of another project does not', async () => inMode('log', async () => {
    const { users } = await userH.getUsersByProject(db, { token: tok['openuser@t'], project: 'openApp', ...OPEN }, ctx);
    assert.ok(users.length >= 1);
    await refused(userH.getUsersByProject(db, { token: tok['outsider@t'], project: 'openApp', ...OPEN }, ctx));
  }));
  await t('open auth row, enforce: no grants = only admins (a plain project member is refused)', async () => inMode('enforce', async () => {
    await refused(userH.getUsersByProject(db, { token: tok['openuser@t'], project: 'openApp', ...OPEN }, ctx));
  }));

  console.log('/user/group/assign, /user/group/remove:');
  await t('auth-users adds to a plain group', async () => {
    await userH.assignToGroup(db, { token: tok['mgr@t'], user_email: 'victim@t', group_name: 'Managers', ...A }, ctx);
    assert.ok((await groupsOf('victim@t')).includes('Managers'));
    await userH.removeFromGroup(db, { token: tok['mgr@t'], user_email: 'victim@t', group_name: 'Managers', ...A }, ctx);
    assert.ok(!(await groupsOf('victim@t')).includes('Managers'));
  });
  await t('auth-users can\'t add to protected / other-project groups', async () => {
    for (const g of ['siteA Admin', 'Owners', 'Keepers', 'siteB Admin']) {
      await refused(userH.assignToGroup(db, { token: tok['mgr@t'], user_email: 'victim@t', group_name: g, ...A }, ctx));
    }
    await refused(userH.removeFromGroup(db, { token: tok['mgr@t'], user_email: 'admin@t', group_name: 'siteA Admin', ...A }, ctx));
  });
  await t('no grant → refused, whatever the level says', async () => {
    await refused(userH.assignToGroup(db, { token: tok['viewer@t'], user_email: 'victim@t', group_name: 'Viewers', ...A }, ctx));
    // `lvl5@t` holds level 5 and no grant. That used to carry group management (the `byLevel`
    // branch of checkGroupAuthority); it carries nothing now.
    await refused(userH.assignToGroup(db, { token: tok['lvl5@t'], user_email: 'victim@t', group_name: 'Managers', ...A }, ctx));
    await refused(userH.assignToGroup(db, { token: tok['lvl5@t'], user_email: 'victim@t', group_name: 'siteA Admin', ...A }, ctx));
  });
  await t('a group shared with siteB: siteA\'s grants alone decide', async () => {
    await userH.assignToGroup(db, { token: tok['mgr@t'], user_email: 'victim@t', group_name: 'Shared', ...A }, ctx);
    await userH.removeFromGroup(db, { token: tok['mgr@t'], user_email: 'victim@t', group_name: 'Shared', ...A }, ctx);
  });
  await t('siteA Admin may add to protected groups of its own project', async () => {
    await userH.assignToGroup(db, { token: tok['admin@t'], user_email: 'victim@t', group_name: 'Owners', ...A }, ctx);
    await userH.removeFromGroup(db, { token: tok['admin@t'], user_email: 'victim@t', group_name: 'Owners', ...A }, ctx);
  });

  console.log('/user/delete:');
  await t('auth-users deletes a plain member; not one also in another project\'s group, a protected or a project-less one', async () => {
    await refused(userH.deleteUser(db, { token: tok['mgr@t'], user_email: 'multi@t', ...A }, ctx));
    await refused(userH.deleteUser(db, { token: tok['mgr@t'], user_email: 'owner@t', ...A }, ctx));
    await refused(userH.deleteUser(db, { token: tok['mgr@t'], user_email: 'orphan@t', ...A }, ctx));
    await userH.deleteUser(db, { token: tok['mgr@t'], user_email: 'victim2@t', ...A }, ctx);
    assert.strictEqual((await q.getUserByEmail(db, 'victim2@t')).rows.length, 0);
  });
  await t('a user in no project is no longer deletable by any signed-in user', async () => {
    await refused(userH.deleteUser(db, { token: tok['viewer@t'], user_email: 'orphan@t' }, ctx));
  });

  console.log('/user/project/remove:');
  await t('/user/project/remove/plan: groups here (shared ones named with their other projects), grants', async () => {
    const plan = await userH.planRemoveFromProject(db, { token: tok['mgr@t'], user_email: 'leaver@t', ...A }, ctx);
    assert.deepStrictEqual(plan.groups.sort(), ['Shared', 'Viewers']);
    assert.deepStrictEqual(plan.sharedGroups, [{ group: 'Shared', otherProjects: ['siteB'] }]);
    assert.strictEqual(plan.siteGrants.length, 1);
    assert.strictEqual(calls.length, 0, 'the plan writes nothing');
    assert.strictEqual(userH.removeFromProject.toString().includes('dryRun'), false, 'no preview flag on the destructive route');
    assert.deepStrictEqual((await groupsOf('leaver@t')).sort(), ['Shared', 'Viewers', 'siteB Admin']);
  });
  await t('remove: grants stripped first, then this project\'s groups (shared too); other projects\' stay; account stays', async () => {
    await userH.removeFromProject(db, { token: tok['mgr@t'], user_email: 'leaver@t', ...A }, ctx);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].app, 'siteA');
    assert.ok(calls[0].groupsAtStrip.includes('Viewers'), 'still a member while grants are stripped');
    assert.deepStrictEqual(await groupsOf('leaver@t'), ['siteB Admin']);
    assert.strictEqual((await q.getUserByEmail(db, 'leaver@t')).rows.length, 1);
  });
  await t('refused: protected member, not a member, no authority, no named site', async () => {
    await refused(userH.removeFromProject(db, { token: tok['mgr@t'], user_email: 'owner@t', ...A }, ctx));
    await refused(userH.removeFromProject(db, { token: tok['mgr@t'], user_email: 'outsider@t', ...A }, ctx), /not a member/);
    await refused(userH.removeFromProject(db, { token: tok['viewer@t'], user_email: 'leaver2@t', ...A }, ctx));
    await refused(userH.removeFromProject(db, { token: tok['mgr@t'], user_email: 'leaver2@t' }, ctx), /Name the site/);
    // the plan route refuses what its destructive sibling refuses
    await refused(userH.planRemoveFromProject(db, { token: tok['mgr@t'], user_email: 'owner@t', ...A }, ctx));
    await refused(userH.planRemoveFromProject(db, { token: tok['mgr@t'], user_email: 'outsider@t', ...A }, ctx), /not a member/);
    await refused(userH.planRemoveFromProject(db, { token: tok['viewer@t'], user_email: 'leaver2@t', ...A }, ctx));
    await refused(userH.planRemoveFromProject(db, { token: tok['mgr@t'], user_email: 'leaver2@t' }, ctx), /Name the site/);
    assert.strictEqual(calls.length, 1, 'nothing stripped on a refusal');
  });
  await t('siteA Admin removes a protected member', async () => {
    await userH.removeFromProject(db, { token: tok['admin@t'], user_email: 'keeper@t', ...A }, ctx);
    assert.deepStrictEqual(await groupsOf('keeper@t'), []);
  });

  console.log('/signup/assign/group:');
  await t('anonymous: no password, or a group other than Public → refused', async () => {
    await refused(authH.signupAssignGroup(db, { email: 'new1@t', project: 'siteA' }, ctx));
    await refused(authH.signupAssignGroup(db, { email: 'new1@t', password: 'x', project: 'siteA', group: 'siteA Admin' }, ctx));
    await refused(authH.signupAssignGroup(db, { email: 'admin@t', password: 'pw', project: 'siteA', group: 'siteA Admin' }, ctx));
  });
  await t('anonymous self-signup into Public still works', async () => {
    await authH.signupAssignGroup(db, { email: 'new1@t', password: 'x', project: 'siteA' }, ctx);
    assert.deepStrictEqual(await groupsOf('new1@t'), ['siteA Public']);
  });
  await t('with a token: auth-users adds to Public / plain groups; not to Admin', async () => {
    await authH.signupAssignGroup(db, { token: tok['mgr@t'], email: 'new2@t', project: 'siteA', ...A }, ctx);
    assert.deepStrictEqual(await groupsOf('new2@t'), ['siteA Public']);
    await refused(authH.signupAssignGroup(db, { token: tok['mgr@t'], email: 'new3@t', project: 'siteA', group: 'siteA Admin', ...A }, ctx));
    await refused(authH.signupAssignGroup(db, { token: tok['viewer@t'], email: 'new3@t', project: 'siteA', ...A }, ctx));
  });
  await t('with a token: a missing non-public group isn\'t created', async () => {
    await refused(authH.signupAssignGroup(db, { token: tok['admin@t'], email: 'new4@t', project: 'siteA', group: 'Nope', ...A }, ctx));
  });

  console.log('/signup/request, /invite, accept / reject / delete, requests:');
  await t('self-signup addToGroup: only the project\'s Public', async () => {
    await refused(authH.signupRequest(db, { email: 'req1@t', project: 'siteA', addToGroup: 'Viewers', sendEmail: false }, ctx));
    const r = await authH.signupRequest(db, { email: 'req1@t', project: 'siteA', addToGroup: 'siteA Public', sendEmail: false }, ctx);
    assert.ok(r.token);
  });
  await t('self-signup addToGroup: an existing account is refused, unchanged and not signed in', async () => {
    const before = await groupsOf('outsider@t');
    for (const email of ['outsider@t', 'Outsider@T']) {
      for (const sendEmail of [false, true]) {
        let result;
        await refused((async () => {
          result = await authH.signupRequest(db, { email, project: 'siteA', addToGroup: 'siteA Public', sendEmail }, ctx);
        })(), /already has an account/);
        assert.strictEqual(result, undefined, 'no user or token comes back');
      }
    }
    assert.deepStrictEqual(await groupsOf('outsider@t'), before);
    assert.strictEqual(await q.hasProjectAccess(db, 'outsider@t', 'siteA'), false);
    const { rows } = await db.query('SELECT state FROM signup_requests WHERE user_email = $1', ['outsider@t']);
    assert.strictEqual(rows.length, 0, 'no request is written');
  });
  await t('an existing account joins through /signup/assign/group with its password, not without it', async () => {
    const before = await groupsOf('outsider@t');
    await refused(authH.signupAssignGroup(db, { email: 'outsider@t', password: 'wrong', project: 'siteA' }, ctx), /./);
    assert.deepStrictEqual(await groupsOf('outsider@t'), before, 'a wrong password changes nothing');
    const r = await authH.signupAssignGroup(db, { email: 'outsider@t', password: 'pw', project: 'siteA' }, ctx);
    assert.ok(!r.user && !r.token, 'joining does not sign in');
    assert.deepStrictEqual((await groupsOf('outsider@t')).sort(), [...before, 'siteA Public'].sort());
  });
  await t('invite: auth-users into a plain group; protected refused; level 5 into Admin now refused', async () => {
    const r = await authH.sendInvite(db, { token: tok['mgr@t'], user_email: 'inv1@t', group_name: 'Viewers', project_name: 'siteA', ...A }, ctx);
    assert.ok(r.token);
    await refused(authH.sendInvite(db, { token: tok['mgr@t'], user_email: 'inv2@t', group_name: 'Owners', project_name: 'siteA', ...A }, ctx));
    await refused(authH.sendInvite(db, { token: tok['lvl5@t'], user_email: 'inv2@t', group_name: 'siteA Admin', project_name: 'siteA', ...A }, ctx));
    await refused(authH.sendInvite(db, { token: tok['viewer@t'], user_email: 'inv2@t', group_name: 'Viewers', project_name: 'siteA', ...A }, ctx));
  });
  await t('accept / reject / delete a request by permission; viewer refused', async () => {
    await q.createSignupRequest(db, 'pend1@t', 'siteA', 'pending');
    await q.createSignupRequest(db, 'pend2@t', 'siteA', 'pending');
    await refused(authH.signupAccept(db, { token: tok['viewer@t'], user_email: 'pend1@t', group_name: 'Viewers', project_name: 'siteA', ...A }, ctx));
    await refused(authH.signupAccept(db, { token: tok['mgr@t'], user_email: 'pend1@t', group_name: 'siteA Admin', project_name: 'siteA', ...A }, ctx));
    await authH.signupAccept(db, { token: tok['mgr@t'], user_email: 'pend1@t', group_name: 'Viewers', project_name: 'siteA', ...A }, ctx);
    assert.deepStrictEqual(await groupsOf('pend1@t'), ['Viewers']);
    await refused(authH.signupReject(db, { token: tok['viewer@t'], user_email: 'pend2@t', project_name: 'siteA', ...A }, ctx));
    await authH.signupReject(db, { token: tok['mgr@t'], user_email: 'pend2@t', project_name: 'siteA', ...A }, ctx);
    await refused(authH.deleteSignup(db, { token: tok['viewer@t'], user_email: 'pend2@t', project_name: 'siteA', ...A }, ctx));
    await authH.deleteSignup(db, { token: tok['mgr@t'], user_email: 'pend2@t', project_name: 'siteA', ...A }, ctx);
  });
  await t('requests/byProject: auth-users sees them; viewer sees none', async () => {
    const r = await authH.getRequestsForProject(db, { token: tok['mgr@t'], project_name: 'siteA', ...A }, ctx);
    assert.ok(r.requests.some(x => x.user_email === 'inv1@t'));
    const v = await authH.getRequestsForProject(db, { token: tok['viewer@t'], project_name: 'siteA', ...A }, ctx);
    assert.strictEqual(v.requests.length, 0);
    const all = await authH.getRequests(db, { token: tok['mgr@t'], ...A }, ctx);
    assert.ok(all.requests.some(x => x.user_email === 'inv1@t'));
  });

  console.log('/users, /users/preferences:');
  await t('/users: auth-users sees the project\'s users; a viewer sees none', async () => {
    const m = await userH.getUsers(db, { token: tok['mgr@t'], ...A }, ctx);
    assert.ok(m.some(u => u.email === 'admin@t'));
    const v = await userH.getUsers(db, { token: tok['viewer@t'], ...A }, ctx);
    assert.strictEqual(v.length, 0);
  });
  await t('preferences: own always; others need auth-users', async () => {
    await db.query("INSERT INTO user_preferences (user_email, preferences) VALUES ('victim@t', '{\"a\":1}'), ('viewer@t', '{\"b\":2}')");
    const v = await userH.getUsersPreferences(db, { token: tok['viewer@t'], userEmails: ['viewer@t', 'victim@t'], ...A }, ctx);
    assert.deepStrictEqual(v.map(r => r.user_email), ['viewer@t'], 'own only');
    const o = await userH.getUsersPreferences(db, { token: tok['outsider@t'], userEmails: ['victim@t'], ...A }, ctx);
    assert.strictEqual(o.length, 0, 'another project\'s user sees nothing');
    const m = await userH.getUsersPreferences(db, { token: tok['mgr@t'], userEmails: ['victim@t'], ...A }, ctx);
    assert.strictEqual(m.length, 1);
  });

  rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
