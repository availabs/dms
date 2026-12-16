/**
 * Hub sign-up as one server call (routes/tenants/signup.js; publish-to-the-hub.md P1), under
 * DMS_AUTH_MODE=enforce on a multi-tenant server, over HTTP:
 *
 *   - a sign-up makes the account, the project and its groups (the person in `<slug> Admin`), the tenant's
 *     site row, the tenant row (email_verified false) and its ref on the hub site; the person signs in to the
 *     new project; with the returned token they build the site (patterns) under enforce
 *   - refusals: a taken subdomain 409, a reserved or malformed one 400, a short password 400, a wrong password
 *     for an existing account 401; a refused sign-up burns no name
 *   - a signed-in person adds a second site with their token, no password
 *   - the limits per address and per email (429), counted in `signup_attempts`
 *   - 10 sign-ups at once all land in the hub's `tenants`
 *   - signed-out `dms.data` writes to the hub site row and the tenant rows are refused
 *   - `/init/setup` on a multi-tenant server: the hub's own project only
 *   - with mail set up: the confirmation mail, `tenantVerified` / `mayPublish` until confirmed; without: allowed
 *   - hub staff sign someone else up and get no token
 *
 * Its own temp SQLite databases (DMS and auth), through temp configs in DMS_DB_CONFIG_DIRS.
 *
 * Run: node tests/test-tenant-signup.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenant-signup-'));
fs.writeFileSync(path.join(tmp, 'signup-dms-test.config.json'), JSON.stringify({ type: 'sqlite', role: 'dms', filename: path.join(tmp, 'dms.sqlite') }));
fs.writeFileSync(path.join(tmp, 'signup-auth-test.config.json'), JSON.stringify({ type: 'sqlite', role: 'auth', filename: path.join(tmp, 'auth.sqlite') }));
process.env.DMS_DB_CONFIG_DIRS = tmp;
process.env.DMS_DB_ENV = 'signup-dms-test';
process.env.DMS_AUTH_DB_ENV = 'signup-auth-test';
process.env.DMS_AUTH_MODE = 'enforce';
process.env.DMS_MULTI_TENANT = '1';
process.env.DMS_ROOT_DOMAIN = 'localhost';
process.env.DMS_APP = 'hub';
process.env.DMS_TYPE = 'prod';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'tenant-signup-test-secret';
process.env.DMS_TENANT_BACKUP_DIR = path.join(tmp, 'backups');
delete process.env.SMTP_HOST;

// mail: off unless a test turns it on; sends are captured
const sent = [];
let mailOn = false;
const mail = require('../src/auth/utils/email');
mail.mailConfigured = () => mailOn;
mail.sendEmail = async (to, subject, text) => { if (!mailOn) return false; sent.push({ to, subject, text }); return true; };

const express = require('express');
const { getDb, awaitReady } = require('../src/db');
const { registerAuthRoutes } = require('../src/auth');
const { createJwtMiddleware, verifyAndGetUser } = require('../src/auth/jwt');
const { registerTenantRoutes } = require('../src/routes/tenants');
const { tenantVerified, mayPublish } = require('../src/routes/tenants/signup');
const { createTestGraph } = require('./graph');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${String(e.stack || e).split('\n').slice(0, 4).join('\n      ')}`); }
};
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

async function main() {
  const dms = getDb('signup-dms-test');
  const authDb = getDb('signup-auth-test');
  await awaitReady();

  const app = express();
  app.use(express.json());
  // the address the limits count: a header in this test (the server's own is request-ip's)
  app.use((req, _res, next) => { req.clientIp = req.headers['x-test-ip'] || '10.0.0.1'; next(); });
  registerAuthRoutes(app, authDb);
  app.use(createJwtMiddleware('signup-auth-test'));
  registerTenantRoutes(app);
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (route, body, { token, ip, origin = 'http://localhost:5173' } = {}) => {
    const headers = { 'Content-Type': 'application/json', Origin: origin };
    if (token) headers.Authorization = token;
    if (ip) headers['x-test-ip'] = ip;
    const r = await fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  let ipN = 0;
  const freshIp = () => `10.1.0.${++ipN}`;
  const signup = (body, opts = {}) => post('/tenants/signup', body, { ip: freshIp(), ...opts });

  // the hub: its project (through /init/setup, which still sets up the hub's own) and its site row
  const ctl = require('../src/routes/dms/dms.route').controller;
  const hubSiteRules = { site: { ops: { edit: ['edit-site'] } } };

  try {
    console.log('/init/setup on a multi-tenant server');
    await t('sets up the hub\'s own project', async () => {
      const r = await post('/init/setup', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' });
      assert.strictEqual(r.body.user?.email, 'staff@hub.test', JSON.stringify(r.body));
    });
    await t('refuses to make any other project', async () => {
      const r = await post('/init/setup', { email: 'x@y.test', password: 'long-enough-pw', project: 'grabbed' });
      assert.match(r.body.error || '', /signing up/);
      const { rows } = await authDb.query('SELECT count(1) AS count FROM projects WHERE name = $1', ['grabbed']);
      assert.strictEqual(+rows[0].count, 0);
    });

    const [hubSite] = await ctl.createData(['hub', 'prod:site', {
      site_name: 'Hub', patterns: [], tenants: [], authRules: hubSiteRules,
      authPermissions: { groups: { 'hub Admin': ['*'], public: [] }, users: {} },
    }], { id: null });
    const hubSiteId = +hubSite.id;
    const hubTenants = async () => (parse((await dms.query(`SELECT data FROM data_items__hub WHERE id = $1`, [hubSiteId])).rows[0].data).tenants || []);

    console.log('a sign-up');
    let acme;
    await t('makes the account, project, groups, site, tenant row and hub entry', async () => {
      const r = await signup({ name: 'Acme Co', subdomain: 'acme', email: 'Ana@Acme.test', password: 'correct-horse-1', templateId: 'simple_site' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      acme = r.body;
      assert.strictEqual(acme.tenant.subdomain, 'acme');
      assert.strictEqual(acme.url, 'http://acme.localhost:5173');
      assert.strictEqual(acme.newAccount, true);
      assert.strictEqual(acme.emailVerification, 'not_configured');
      assert.ok(acme.user.token);
      assert.strictEqual(acme.user.email, 'ana@acme.test');
      // tenant row + hub entry
      const tenants = await hubTenants();
      assert.deepStrictEqual(tenants.map(x => x.id), [acme.tenant.id]);
      assert.strictEqual(tenants[0].ref, 'hub+prod|acme:tenant');
      const row = parse((await dms.query('SELECT data FROM data_items__hub WHERE id = $1', [acme.tenant.id])).rows[0].data);
      assert.deepStrictEqual([row.name, row.subdomain, row.app, row.email_verified, row.template], ['Acme Co', 'acme', 'acme', false, 'simple_site']);
      // the tenant's site row
      const site = (await dms.query(`SELECT id, type, data FROM data_items__acme WHERE type = 'prod:site'`)).rows;
      assert.strictEqual(site.length, 1);
      const sd = parse(site[0].data);
      assert.strictEqual(sd.site_name, 'Acme Co');
      assert.deepStrictEqual(sd.authPermissions.groups['acme Admin'], ['*']);
      assert.deepStrictEqual(sd.authRules, hubSiteRules);
      // Admin group membership, linked to the project at level 10
      const { rows: m } = await authDb.query('SELECT group_name FROM users_in_groups WHERE user_email = $1', ['ana@acme.test']);
      assert.deepStrictEqual(m.map(x => x.group_name), ['acme Admin']);
      const { rows: gp } = await authDb.query('SELECT group_name, auth_level FROM groups_in_projects WHERE project_name = $1 ORDER BY group_name', ['acme']);
      assert.deepStrictEqual(gp.map(x => [x.group_name, +x.auth_level]), [['acme Admin', 10], ['acme Public', 0]]);
    });
    await t('the person signs in to the new project', async () => {
      const r = await post('/login', { email: 'ana@acme.test', password: 'correct-horse-1', project: 'acme' });
      assert.ok(r.body.user?.token, JSON.stringify(r.body));
      assert.deepStrictEqual(r.body.user.groups, ['acme Admin']);
    });
    await t('with the returned token they build their site under enforce (pattern rows, the site\'s list)', async () => {
      const user = await verifyAndGetUser(acme.user.token, authDb);
      assert.deepStrictEqual(user.groups, ['acme Admin']);
      const g = createTestGraph('signup-dms-test', { user });
      await g.ready;
      const res = await g.callAsync(['dms', 'data', 'create'], ['acme', 'prod|auth:pattern', {
        pattern_type: 'auth', name: 'Auth', base_url: 'auth', subdomain: '*',
        authPermissions: { groups: { 'acme Admin': ['*'], public: [] }, users: {} },
      }]);
      const id = +Object.keys(res.jsonGraph.dms.data.byId).find(k => k !== '$__path');
      assert.ok(id > 0);
      await g.callAsync(['dms', 'data', 'edit'], ['acme', acme.tenant.siteId, { patterns: [{ ref: 'acme+prod|auth:pattern', id }] }]);
      const sd = parse((await dms.query('SELECT data FROM data_items__acme WHERE id = $1', [acme.tenant.siteId])).rows[0].data);
      assert.deepStrictEqual(sd.patterns.map(p => p.id), [id]);
    });

    console.log('signed-out writes under enforce');
    const anon = createTestGraph('signup-dms-test', { user: null });
    await anon.ready;
    const refused = async (p) => { try { const r = await p; return JSON.stringify(r).includes('Not authorized') || JSON.stringify(r).includes('not signed in') ? 'refused in body' : null; } catch (e) { return e.message || String(e); } };
    await t('editing the hub site row (its tenants) is refused', async () => {
      assert.ok(await refused(anon.callAsync(['dms', 'data', 'edit'], ['hub', hubSiteId, { tenants: [] }])));
      assert.strictEqual((await hubTenants()).length, 1);
    });
    await t('creating a tenant row in the hub is refused', async () => {
      assert.ok(await refused(anon.callAsync(['dms', 'data', 'create'], ['hub', 'prod|evil:tenant', { name: 'evil', subdomain: 'evil', app: 'evil' }])));
      const { rows } = await dms.query(`SELECT count(1) AS count FROM data_items__hub WHERE type = 'prod|evil:tenant'`);
      assert.strictEqual(+rows[0].count, 0);
    });
    await t('creating a pattern on someone else\'s new site is refused', async () => {
      assert.ok(await refused(anon.callAsync(['dms', 'data', 'create'], ['acme', 'prod|x:pattern', { pattern_type: 'page', name: 'x' }])));
    });

    console.log('refusals');
    await t('a taken subdomain: 409', async () => {
      const r = await signup({ name: 'Other', subdomain: 'acme', email: 'bob@x.test', password: 'another-pass-1' });
      assert.strictEqual(r.status, 409);
      assert.strictEqual(r.body.error.code, 'taken');
      assert.match(r.body.error.message, /taken/);
    });
    await t('a name an existing group or project has: 409 (groups are global)', async () => {
      await authDb.query(`INSERT INTO groups (name, created_by) VALUES ('legacy Admin', 'x')`);
      const r = await signup({ subdomain: 'legacy', email: 'bob@x.test', password: 'another-pass-1' });
      assert.strictEqual(r.status, 409);
    });
    await t('reserved and malformed subdomains: 400', async () => {
      for (const sub of ['admin', 'www', 'api', 'mcp', 'hub', 'ab', 'Bad Name', 'a--b', '-ab', 'x'.repeat(70)]) {
        const r = await signup({ subdomain: sub, email: 'bob@x.test', password: 'another-pass-1' });
        assert.strictEqual(r.status, 400, sub);
        assert.strictEqual(r.body.error.code, 'bad_subdomain', sub);
      }
    });
    await t('a short password: 400, and the name is not burned', async () => {
      const r = await signup({ subdomain: 'shorty', email: 'short@x.test', password: 'short' });
      assert.strictEqual(r.status, 400);
      assert.strictEqual(r.body.error.code, 'weak_password');
      assert.match(r.body.error.message, /10 characters/);
      const { rows } = await authDb.query('SELECT count(1) AS count FROM projects WHERE name = $1', ['shorty']);
      assert.strictEqual(+rows[0].count, 0);
      const { rows: u } = await authDb.query('SELECT count(1) AS count FROM users WHERE email = $1', ['short@x.test']);
      assert.strictEqual(+u[0].count, 0);
      const ok = await signup({ subdomain: 'shorty', email: 'short@x.test', password: 'long-enough-1' });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    });
    await t('an existing account with the wrong password: 401, nothing made', async () => {
      const r = await signup({ subdomain: 'acme2', email: 'ana@acme.test', password: 'not-her-password' });
      assert.strictEqual(r.status, 401);
      assert.strictEqual(r.body.error.code, 'wrong_password');
      const { rows } = await authDb.query('SELECT count(1) AS count FROM projects WHERE name = $1', ['acme2']);
      assert.strictEqual(+rows[0].count, 0);
    });
    await t('a bad email: 400', async () => {
      const r = await signup({ subdomain: 'nomail', email: 'not-an-email', password: 'long-enough-1' });
      assert.strictEqual(r.status, 400);
      assert.strictEqual(r.body.error.code, 'bad_email');
    });

    console.log('an existing account');
    await t('with its password: a second site, no second account', async () => {
      const r = await signup({ subdomain: 'acme_two', email: 'ana@acme.test', password: 'correct-horse-1' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.newAccount, false);
      const { rows } = await authDb.query('SELECT count(1) AS count FROM users WHERE email = $1', ['ana@acme.test']);
      assert.strictEqual(+rows[0].count, 1);
    });
    await t('signed in, with no password: a third site; another email is refused', async () => {
      const r = await signup({ subdomain: 'acme_three', name: 'Third' }, { token: acme.user.token });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.user.project, 'acme_three');
      const bad = await signup({ subdomain: 'acme_four', email: 'someone@else.test' }, { token: acme.user.token });
      assert.strictEqual(bad.status, 400);
      assert.strictEqual(bad.body.error.code, 'email_mismatch');
    });

    console.log('limits');
    await t('per address: the 4th sign-up from one address in the window is refused (limit 3)', async () => {
      process.env.DMS_SIGNUP_LIMIT_PER_IP = '3';
      try {
        const ip = '10.9.9.9';
        for (let i = 0; i < 3; i++) {
          const r = await signup({ subdomain: `iplim${i}`, email: `iplim${i}@x.test`, password: 'long-enough-1' }, { ip });
          assert.strictEqual(r.status, 200, JSON.stringify(r.body));
        }
        const r = await signup({ subdomain: 'iplim3', email: 'iplim3@x.test', password: 'long-enough-1' }, { ip });
        assert.strictEqual(r.status, 429);
        assert.strictEqual(r.body.error.code, 'rate_limited');
        const { rows } = await authDb.query('SELECT count(1) AS count FROM projects WHERE name = $1', ['iplim3']);
        assert.strictEqual(+rows[0].count, 0);
      } finally { delete process.env.DMS_SIGNUP_LIMIT_PER_IP; }
    });
    await t('per email: refused attempts count too (limit 2)', async () => {
      process.env.DMS_SIGNUP_LIMIT_PER_EMAIL = '2';
      try {
        await signup({ subdomain: 'shorty', email: 'eve@x.test', password: 'long-enough-1' });
        await signup({ subdomain: 'acme', email: 'eve@x.test', password: 'long-enough-1' });
        const r = await signup({ subdomain: 'eve_site', email: 'EVE@x.test', password: 'long-enough-1' });
        assert.strictEqual(r.status, 429);
      } finally { delete process.env.DMS_SIGNUP_LIMIT_PER_EMAIL; }
    });
    await t('the counts are kept in the auth database', async () => {
      const { rows } = await authDb.query('SELECT count(1) AS count FROM signup_attempts WHERE email = $1', ['eve@x.test']);
      assert.strictEqual(+rows[0].count, 3);
    });

    console.log('concurrency');
    await t('10 sign-ups at once all land in the hub\'s tenants', async () => {
      const before = (await hubTenants()).length;
      // with other writes to the hub site row landing meanwhile (another server, an admin's edit): the append
      // is written against the text it read, and read again when that changed
      const [rs] = await Promise.all([
        Promise.all(Array.from({ length: 10 }, (_, i) =>
          signup({ name: `Crowd ${i}`, subdomain: `crowd${i}`, email: `crowd${i}@x.test`, password: 'long-enough-1' }))),
        Promise.all(Array.from({ length: 10 }, (_, i) => ctl.setDataById(hubSiteId, { site_name: `Hub ${i}` }, { id: null }, 'hub', 'prod:site'))),
      ]);
      for (const r of rs) assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const after = await hubTenants();
      assert.strictEqual(after.length, before + 10);
      for (const r of rs) assert.ok(after.some(x => +x.id === r.body.tenant.id), r.body.tenant.subdomain);
    });
    await t('two at once with one name: one site, one 409', async () => {
      const rs = await Promise.all(['a@dup.test', 'b@dup.test'].map(email => signup({ subdomain: 'dupe', email, password: 'long-enough-1' })));
      assert.deepStrictEqual(rs.map(r => r.status).sort(), [200, 409]);
      assert.strictEqual((await hubTenants()).filter(x => /\|dupe:tenant$/.test(x.ref)).length, 1);
    });

    console.log('email verification');
    await t('no mail on the server: the tenant is unverified and may publish', async () => {
      assert.strictEqual(await tenantVerified('acme'), false);
      assert.strictEqual(await mayPublish('acme'), true);
      assert.strictEqual(await tenantVerified('hub'), true, 'an app that is no tenant');
    });
    await t('mail on: the confirmation mail goes out, publishing is held until the link is followed', async () => {
      mailOn = true;
      try {
        const r = await signup({ name: 'Mailed', subdomain: 'mailed', email: 'mo@x.test', password: 'long-enough-1' });
        assert.strictEqual(r.status, 200, JSON.stringify(r.body));
        assert.strictEqual(r.body.emailVerification, 'sent');
        const m = sent.find(x => x.to === 'mo@x.test');
        assert.ok(m, 'a mail to the new admin');
        assert.match(m.text, /http:\/\/mailed\.localhost:5173\/auth\/verify-email\?token=/);
        assert.strictEqual(await tenantVerified('mailed'), false);
        assert.strictEqual(await mayPublish('mailed'), false);
        const token = decodeURIComponent(m.text.match(/token=(\S+)/)[1]);
        const v = await post('/tenants/verify', { token });
        assert.strictEqual(v.body.confirmed, true, JSON.stringify(v.body));
        assert.strictEqual(await tenantVerified('mailed'), true);
        assert.strictEqual(await mayPublish('mailed'), true);
      } finally { mailOn = false; }
    });

    console.log('hub staff');
    await t('staff sign someone else up and get no token for them', async () => {
      const login = await post('/login', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' });
      assert.ok(login.body.user?.token, JSON.stringify(login.body));
      const r = await signup({ name: 'Client', subdomain: 'client', email: 'client@x.test', password: 'client-pass-1' }, { token: login.body.user.token });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.user, null);
      const { rows } = await authDb.query('SELECT group_name FROM users_in_groups WHERE user_email = $1', ['client@x.test']);
      assert.deepStrictEqual(rows.map(x => x.group_name), ['client Admin']);
      const { rows: s } = await authDb.query('SELECT count(1) AS count FROM users_in_groups WHERE user_email = $1 AND group_name = $2', ['staff@hub.test', 'client Admin']);
      assert.strictEqual(+s[0].count, 0);
      // an existing account needs no password from staff; a new one does
      const existing = await signup({ subdomain: 'client_two', email: 'ana@acme.test' }, { token: login.body.user.token });
      assert.strictEqual(existing.status, 200, JSON.stringify(existing.body));
      assert.strictEqual(existing.body.newAccount, false);
      const fresh = await signup({ subdomain: 'client_three', email: 'nobody@x.test' }, { token: login.body.user.token });
      assert.strictEqual(fresh.status, 400);
      assert.strictEqual(fresh.body.error.code, 'weak_password');
    });
  } finally {
    server.close();
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
