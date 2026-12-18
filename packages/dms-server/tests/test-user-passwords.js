/**
 * Accounts with a known password, and forgotten passwords:
 *  - `/user/create` (`create-user`) and `/user/password/set` (`set-user-password`): each its own site verb,
 *    neither implied by `auth-users`, neither let through by a blank site row
 *    (planning/tasks/completed/auth-create-user-and-set-password-verbs.md);
 *  - `/password/reset` mails a code and changes nothing; `/password/reset/confirm` changes the password
 *    (planning/tasks/current/auth-password-reset-by-code.md).
 * Real SQLite auth database (temp file); the site row's grants and the mail transport are injected.
 *
 * Run: node tests/test-user-passwords.js
 */
const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync, rmSync } = require('fs');
const os = require('os');

// Mail is captured. Patched before the handlers load: they take these from the module when required.
const sent = [];
let mailOn = true;
const emailUtils = require('../src/auth/utils/email');
emailUtils.sendEmail = async (to, subject, text) => { if (!mailOn) return false; sent.push({ to, subject, text }); return true; };
emailUtils.mailConfigured = () => mailOn;

const { SqliteAdapter } = require('../src/db/adapters/sqlite');
const { createSiteAuth } = require('../src/auth/utils/permissions');
const { hashPassword, comparePassword, createUserToken } = require('../src/auth/utils/crypto');
const q = require('../src/auth/utils/queries');
const authH = require('../src/auth/handlers/auth');
const userH = require('../src/auth/handlers/user');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};
const refused = async (p, re) => {
  let err;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, 'expected a refusal');
  assert.ok(re.test(err.message), err.message);
};

const ap = (groups = {}) => ({ groups, users: {} });
const GRANTS = {
  siteA: ap({ Managers: ['auth-users'], Creators: ['create-user'], Setters: ['set-user-password'], Owners: ['*'], public: [] }),
  siteB: ap({ 'B Setters': ['set-user-password'], public: [] }),
  blank: null,
};
const ctx = { subdomain: '', siteAuth: createSiteAuth({ loadSiteGrants: async (app) => GRANTS[app] || null }) };
const A = { app: 'siteA', project: 'siteA' };

const GROUPS = {
  'siteA Admin': ['siteA'], 'siteA Public': ['siteA'], Managers: ['siteA'], Creators: ['siteA'], Setters: ['siteA'],
  Owners: ['siteA'], Viewers: ['siteA'], 'siteB Admin': ['siteB'], 'B Setters': ['siteB'], 'B Viewers': ['siteB'],
  'blank Public': ['blank'],
};
const USERS = {
  'admin@t': ['siteA Admin'], 'mgr@t': ['Managers'], 'creator@t': ['Creators'], 'setter@t': ['Setters'],
  'both@t': ['Setters', 'B Setters'], 'viewer@t': ['Viewers'], 'owner@t': ['Owners'],
  'twosites@t': ['Viewers', 'B Viewers'], 'elsewhere@t': ['B Viewers'], 'blankuser@t': ['blank Public'], 'blankother@t': ['blank Public'],
};
const PW = 'a-long-password';

let db, tmp;
const tok = {};
const passwordOf = async (email) => (await q.getUserByEmail(db, email)).rows[0];

async function setup() {
  tmp = mkdtempSync(join(os.tmpdir(), 'user-passwords-'));
  db = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
  const sql = readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8')
    .split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const stmt of sql.split(';').filter(s => s.trim())) await db.query(stmt + ';');
  for (const p of ['siteA', 'siteB', 'blank']) await q.createProject(db, p, 'test');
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
}

async function main() {
  await setup();
  const logged = [];
  const realLog = console.log;
  const quiet = async (fn) => { console.log = (...a) => logged.push(a.join(' ')); try { return await fn(); } finally { console.log = realLog; } };

  console.log('/user/create:');
  const create = (who, over = {}) => quiet(() => userH.createWithPassword(db,
    { token: tok[who], ...A, email: 'new1@t', password: PW, group: 'Viewers', ...over }, ctx));
  await t('refused without create-user', () => refused(create('viewer@t'), /authority to create users/));
  await t('refused with only auth-users: the verb is not implied', () => refused(create('mgr@t'), /authority to create users/));
  await t('refused without a group', () => refused(create('creator@t', { group: '' }), /group is required/));
  await t('refused for a group of another site', () => refused(create('creator@t', { group: 'B Viewers' }), /authority to add users to group/));
  await t('refused for a protected group by a non-admin', async () => {
    await refused(create('creator@t', { group: 'siteA Admin' }), /authority to add users to group/);
    await refused(create('creator@t', { group: 'Owners' }), /authority to add users to group/);
  });
  await t('refused for an existing email', () => refused(create('creator@t', { email: 'Viewer@T' }), /already has an account/));
  await t('refused for a short password', () => refused(create('creator@t', { password: 'short' }), /10 characters/));
  await t('a holder of the verb creates a user who can sign in', async () => {
    const res = await create('creator@t', { email: 'New1@T' });
    assert.strictEqual(res.email, 'new1@t');
    assert.ok(!JSON.stringify(res).includes(PW), 'the answer carries no password');
    const row = await passwordOf('new1@t');
    assert.ok(comparePassword(PW, row.password));
    const { rows } = await q.getUserGroups(db, 'new1@t', 'siteA');
    assert.deepStrictEqual(rows.map(r => r.name), ['Viewers']);
  });
  await t('an admin creates one in a protected group', async () => {
    await create('admin@t', { email: 'new2@t', group: 'siteA Admin' });
    assert.ok(await passwordOf('new2@t'));
  });
  await t('a blank site row lets nobody through, whatever the mode', async () => {
    const mode = process.env.DMS_AUTH_MODE;
    process.env.DMS_AUTH_MODE = 'log';
    try {
      await refused(quiet(() => userH.createWithPassword(db,
        { token: tok['blankuser@t'], app: 'blank', project: 'blank', email: 'new3@t', password: PW, group: 'blank Public' }, ctx)), /authority to create users/);
      await refused(quiet(() => userH.setPassword(db,
        { token: tok['blankuser@t'], app: 'blank', project: 'blank', userEmail: 'blankother@t', password: PW }, ctx)), /authority to set passwords/);
    } finally { if (mode === undefined) delete process.env.DMS_AUTH_MODE; else process.env.DMS_AUTH_MODE = mode; }
  });

  console.log('/user/password/set:');
  const set = (who, userEmail, over = {}) => quiet(() => userH.setPassword(db, { token: tok[who], ...A, userEmail, password: PW, ...over }, ctx));
  const check = (who, userEmail) => userH.checkSetPassword(db, { token: tok[who], ...A, userEmail }, ctx);
  await t('refused without the verb, and with only auth-users', async () => {
    await refused(set('viewer@t', 'twosites@t'), /authority to set passwords/);
    await refused(set('mgr@t', 'viewer@t'), /authority to set passwords/);
  });
  await t('refused on oneself', () => refused(set('setter@t', 'setter@t'), /your own password/));
  await t('refused for someone not on this site', () => refused(set('setter@t', 'elsewhere@t'), /not on this site/));
  await t('refused for a user also in a site the caller does not hold it in', () =>
    refused(set('setter@t', 'twosites@t'), /also belongs to siteB/));
  await t('…and allowed for a caller who holds it in both', async () => {
    assert.deepStrictEqual(await check('both@t', 'twosites@t'), { allowed: true });
  });
  await t('refused for a member of a protected group by a non-admin', async () => {
    await refused(set('setter@t', 'admin@t'), /only an admin can manage/);
    await refused(set('setter@t', 'owner@t'), /only an admin can manage/);
  });
  await t('the check route says the same, and changes nothing', async () => {
    const before = (await passwordOf('viewer@t')).password;
    assert.deepStrictEqual(await check('setter@t', 'viewer@t'), { allowed: true });
    assert.strictEqual((await check('setter@t', 'admin@t')).allowed, false);
    assert.strictEqual((await check('viewer@t', 'mgr@t')).allowed, false);
    assert.strictEqual((await passwordOf('viewer@t')).password, before);
  });
  await t('refused for a short password', () => refused(set('setter@t', 'viewer@t', { password: 'short' }), /10 characters/));
  await t('sets it: the old token stops working, the new password matches, a notice is mailed', async () => {
    sent.length = 0;
    const res = await set('setter@t', 'viewer@t');
    assert.strictEqual(res.emailSent, true);
    assert.ok(!JSON.stringify(res).includes(PW));
    assert.ok(comparePassword(PW, (await passwordOf('viewer@t')).password));
    await refused(authH.auth(db, { token: tok['viewer@t'], project: 'siteA' }), /Token could not be verified/);
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].to, 'viewer@t');
    assert.ok(/setter@t/.test(sent[0].text) && !sent[0].text.includes(PW), 'the notice names who, never the password');
  });
  await t('an admin sets an admin\'s; with no mail it says so', async () => {
    mailOn = false;
    try {
      const res = await set('admin@t', 'new2@t');
      assert.strictEqual(res.emailSent, false);
    } finally { mailOn = true; }
  });
  await t('nothing logged contains a password', () => {
    assert.ok(logged.length > 0, 'the changes are logged');
    assert.ok(logged.some(l => /setter@t set the password of viewer@t on siteA/.test(l)));
    assert.ok(!logged.some(l => l.includes(PW)));
  });

  console.log('/password/reset (a code, and nothing changes):');
  const codeFor = (email) => [...sent].reverse().find(m => m.to === email && /reset code/i.test(m.subject))?.text.match(/code is (\S+?)\. /)?.[1];
  await t('asking changes nothing, mails a code, and answers the same for an unknown email', async () => {
    sent.length = 0;
    const before = await passwordOf('mgr@t');
    const known = await authH.passwordReset(db, { email: 'MGR@t', clientIp: '10.0.0.1' });
    const unknown = await authH.passwordReset(db, { email: 'nobody@t', clientIp: '10.0.0.1' });
    assert.deepStrictEqual(known, unknown);
    assert.deepStrictEqual(Object.keys(known).sort(), ['emailSent', 'message']);
    const after = await passwordOf('mgr@t');
    assert.strictEqual(after.password, before.password);
    assert.strictEqual(after.session_version, before.session_version);
    assert.ok(await authH.auth(db, { token: tok['mgr@t'], project: 'siteA' }), 'still signed in');
    assert.deepStrictEqual(sent.map(m => m.to), ['mgr@t']);
    assert.ok(!/https?:/.test(sent[0].text), 'the mail carries no link');
  });
  await t('a wrong code, an unknown email and a short password are refused', async () => {
    await refused(authH.passwordResetConfirm(db, { email: 'mgr@t', code: 'AAAA-AAAA', password: PW }), /not right/);
    await refused(authH.passwordResetConfirm(db, { email: 'nobody@t', code: 'AAAA-AAAA', password: PW }), /not right/);
    await refused(authH.passwordResetConfirm(db, { email: 'mgr@t', code: codeFor('mgr@t'), password: 'short' }), /10 characters/);
  });
  await t('the code and a new password change it, once; other sessions end', async () => {
    const code = codeFor('mgr@t');
    const res = await quiet(() => authH.passwordResetConfirm(db, { email: 'mgr@t', code: code.toLowerCase(), password: 'chosen-by-mgr' }));
    assert.deepStrictEqual(Object.keys(res), ['message'], 'signs nobody in');
    assert.ok(comparePassword('chosen-by-mgr', (await passwordOf('mgr@t')).password));
    await refused(authH.auth(db, { token: tok['mgr@t'], project: 'siteA' }), /Token could not be verified/);
    await refused(authH.passwordResetConfirm(db, { email: 'mgr@t', code, password: 'another-password' }), /not right/);
  });
  await t('a reset code is not a login token', async () => {
    await authH.passwordReset(db, { email: 'creator@t', clientIp: '10.0.0.2' });
    await refused(authH.auth(db, { token: codeFor('creator@t'), project: 'siteA' }), /Token could not be verified/);
  });
  await t('five wrong codes lock the account\'s reset for the window, right code included', async () => {
    await authH.passwordReset(db, { email: 'owner@t', clientIp: '10.0.0.3' });
    for (let i = 0; i < 5; i++) await refused(authH.passwordResetConfirm(db, { email: 'owner@t', code: 'AAAA-AAAA', password: PW }), /not right/);
    await refused(authH.passwordResetConfirm(db, { email: 'owner@t', code: codeFor('owner@t'), password: PW }), /Too many wrong codes/);
  });
  await t('at most three code mails to one address per window', async () => {
    sent.length = 0;
    for (let i = 0; i < 5; i++) await authH.passwordReset(db, { email: 'setter@t', clientIp: `10.0.1.${i}` });
    assert.strictEqual(sent.filter(m => m.to === 'setter@t').length, 3);
  });
  await t('with no mail set up it says so, for any email, and sends nothing', async () => {
    mailOn = false;
    try {
      sent.length = 0;
      const res = await authH.passwordReset(db, { email: 'creator@t', clientIp: '10.0.0.4' });
      assert.strictEqual(res.emailSent, false);
      assert.ok(/No mail is set up/.test(res.message));
      assert.deepStrictEqual(await authH.passwordReset(db, { email: 'nobody@t', clientIp: '10.0.0.4' }), res);
      assert.strictEqual(sent.length, 0);
    } finally { mailOn = true; }
  });

  console.log('the platform routes keep their check and share the implementation:');
  await t('/create/user and /password/force refuse a site admin', async () => {
    await refused(authH.createUser(db, { token: tok['admin@t'], email: 'p1@t', password: 'pw', project: 'siteA', group: 'Viewers' }), /authority to create users/);
    await refused(authH.passwordForce(db, { token: tok['admin@t'], userEmail: 'creator@t', password: 'pw' }), /authority to set the password/);
  });
  await t('membership of AVAIL no longer opens them', async () => {
    await q.ensureGroup(db, 'AVAIL', null, 'test');
    await q.assignUserToGroup(db, 'admin@t', 'AVAIL', 'test');
    await refused(authH.createUser(db, { token: tok['admin@t'], ...A, email: 'p1@t', password: 'pw', group: 'Viewers' }, ctx), /authority to create users/);
  });
  await t('for a holder of all-sites they work as before, short passwords included', async () => {
    const { rows: [me] } = await q.getUserByEmail(db, 'admin@t');
    GRANTS.siteA.users[me.id] = ['all-sites'];
    await authH.createUser(db, { token: tok['admin@t'], ...A, email: 'p1@t', password: 'pw', group: 'Viewers' }, ctx);
    assert.ok(comparePassword('pw', (await passwordOf('p1@t')).password));
    const res = await authH.passwordForce(db, { token: tok['admin@t'], ...A, userEmail: 'p1@t', password: 'pw2' }, ctx);
    assert.ok(comparePassword('pw2', (await passwordOf('p1@t')).password));
    assert.ok(await authH.auth(db, { token: res.token, project: 'siteA' }), 'the caller stays signed in');
  });

  await t('/user/password/set: someone named for every site has their password set only by another holder', async () => {
    await q.createUser(db, 'vip@t', 'x');
    await q.assignUserToGroup(db, 'vip@t', 'Viewers', 'test');
    const { rows: [vip] } = await q.getUserByEmail(db, 'vip@t');
    const check = () => userH.checkSetPassword(db, { token: tok['setter@t'], ...A, userEmail: 'vip@t' }, ctx);
    assert.strictEqual((await check()).allowed, true);
    GRANTS.siteA.users[vip.id] = ['all-sites'];
    const res = await check();
    assert.strictEqual(res.allowed, false);
    assert.match(res.reason, /can open every site/);
    delete GRANTS.siteA.users[vip.id];
  });

  console.log('/signup/assign/group says whether mail went out:');
  await t('emailSent, and that the password was generated', async () => {
    const on = await quiet(() => authH.signupAssignGroup(db, { token: tok['admin@t'], ...A, email: 'inv1@t', group: 'Viewers' }, ctx));
    assert.strictEqual(on.emailSent, true);
    assert.strictEqual(on.passwordGenerated, true);
    mailOn = false;
    try {
      const off = await quiet(() => authH.signupAssignGroup(db, { token: tok['admin@t'], ...A, email: 'inv2@t', group: 'Viewers' }, ctx));
      assert.strictEqual(off.emailSent, false);
    } finally { mailOn = true; }
    assert.ok(!logged.some(l => /generated pwd/.test(l)));
  });

  console.log('/users/byProject tells the People page what the caller may do:');
  await t('may.createUser / may.setPassword', async () => {
    assert.deepStrictEqual((await userH.getUsersByProject(db, { token: tok['admin@t'], ...A }, ctx)).may, { createUser: true, setPassword: true });
    const mgrToken = await createUserToken('mgr@t', (await passwordOf('mgr@t')).password, 'siteA', (await passwordOf('mgr@t')).session_version);
    assert.deepStrictEqual((await userH.getUsersByProject(db, { token: mgrToken, ...A }, ctx)).may, { createUser: false, setPassword: false });
  });

  console.log('the local command (scripts/local-user.js):');
  const local = require('../src/scripts/local-user');
  const lines = [];
  const say = (l) => lines.push(l);
  await t('add: a dry run writes nothing and names the user, site and group', async () => {
    const res = await local.run(db, { command: 'add', email: 'Local1@T', app: 'siteA' }, say);
    assert.deepStrictEqual(res, { applied: false, email: 'local1@t' });
    assert.strictEqual(await passwordOf('local1@t'), undefined);
    assert.ok(lines.some(l => /siteA Public/.test(l)) && lines.some(l => /Dry run/.test(l)));
  });
  await t('add --apply: creates a user who has that password, in the group', async () => {
    await quiet(() => local.run(db, { command: 'add', email: 'local1@t', app: 'siteA', group: 'Viewers', apply: true, password: PW }, say));
    assert.ok(comparePassword(PW, (await passwordOf('local1@t')).password));
    assert.deepStrictEqual((await q.getUserGroups(db, 'local1@t', 'siteA')).rows.map(r => r.name), ['Viewers']);
  });
  await t('add: refuses an existing email, a group not in the site, a short password', async () => {
    await refused(local.run(db, { command: 'add', email: 'local1@t', app: 'siteA', apply: true, password: PW }, say), /already has an account/);
    await refused(local.run(db, { command: 'add', email: 'local2@t', app: 'siteA', group: 'B Viewers', apply: true, password: PW }, say), /has no group "B Viewers"/);
    await refused(local.run(db, { command: 'add', email: 'local2@t', app: 'siteA', group: 'Nope' }, say), /has no group "Nope"/);
    await refused(local.run(db, { command: 'add', email: 'local2@t', app: 'siteA', apply: true, password: 'short' }, say), /10 characters/);
    assert.strictEqual(await passwordOf('local2@t'), undefined);
  });
  await t('password: a dry run writes nothing and lists the groups and sites', async () => {
    lines.length = 0;
    const before = (await passwordOf('twosites@t')).password;
    await local.run(db, { command: 'password', email: 'twosites@t' }, say);
    assert.strictEqual((await passwordOf('twosites@t')).password, before);
    assert.ok(lines.some(l => /siteA, siteB/.test(l)), lines.join('|'));
  });
  await t('password --apply: sets it and ends the sessions; an unknown email is refused', async () => {
    await quiet(() => local.run(db, { command: 'password', email: 'twosites@t', apply: true, password: 'set-from-the-machine' }, say));
    assert.ok(comparePassword('set-from-the-machine', (await passwordOf('twosites@t')).password));
    await refused(authH.auth(db, { token: tok['twosites@t'], project: 'siteA' }), /Token could not be verified/);
    await refused(local.run(db, { command: 'password', email: 'nobody@t', apply: true, password: PW }, say), /No account/);
  });
  await t('there is no --password option, and --db is required', () => {
    assert.throws(() => local.parse(['add', 'a@t', '--db', 'x', '--password', 'hunter2']), /no --password option/);
    assert.throws(() => local.parse(['add', 'a@t', '--db', 'x', '--password=hunter2']), /no --password option/);
    assert.throws(() => local.parse(['add', 'a@t']), /--db/);
    assert.ok(!lines.concat(logged).some(l => l.includes(PW) || l.includes('set-from-the-machine')), 'nothing printed a password');
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  await db.close?.();
  rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
