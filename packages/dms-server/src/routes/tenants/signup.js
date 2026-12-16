'use strict';

/**
 * Sign-up on a multi-tenant server (the hub), as ONE server call (publish-to-the-hub.md P1, D1 and D3;
 * supersedes Phase 1 of tenant-signup-production-readiness.md):
 *
 *     POST /tenants/signup  { name, subdomain, email, password, templateId? }
 *
 * In order, one sign-up at a time on this process:
 *
 *   1. the name: the subdomain rule, the reserved names, and not taken by a tenant, an auth project, an
 *      auth group (`<slug> Admin` / `<slug> Public`: groups are global, and a group that already exists
 *      would hand its members the new site) or a DMS app with a site row
 *   2. the limits: per client address and per email, counted in `signup_attempts` (survives a restart)
 *   3. the account: a new one (password at least MIN_PASSWORD_LENGTH), or an existing one, proved by its
 *      password or by the caller's own token (a signed-in person adding a site)
 *   4. the auth project `<slug>` with `<slug> Admin` (the person) and `<slug> Public`, as /init/setup makes them
 *   5. the tenant's site row (`app = <slug>`, `<hub type>:site`) with the new site's default grants and the
 *      hub site's stamped site-level rules (`authRules`), so the new admin can build the site under enforce
 *   6. the tenant row in the hub (`email_verified: false`) and its ref appended to the hub site's `tenants`:
 *      re-read and written with the stored text as the expectation (DMS_STALE_ROW: read again), so two
 *      servers' sign-ups cannot lose each other either
 *
 * A failure after step 4 undoes what this call made (rows, groups, project, and a new account), so a
 * failed sign-up does not burn the name.
 *
 * The site's PATTERNS (auth, admin, the template's) are made by the browser right after, signed in as the new
 * admin with the token this returns: the templates live in the site's theme (client code), and a pattern row is
 * stamped from the client's pattern registry, which this server cannot read (DMS's core names no pattern type).
 * Those writes are the new admin's own, judged like any other, so nothing in sign-up is an anonymous write.
 *
 * Hub staff (`manage-tenants` on the hub) may sign up a tenant for someone else (the Tenants list): `email` is
 * then the new admin, made with `password` if they have no account, and no token is returned (it is theirs).
 *
 * Answers `{ error: { code, message } }` with an HTTP status on failure.
 */
const { getDb } = require('../../db');
const mail = require('../../auth/utils/email');
const q = require('../../auth/utils/queries');
const { comparePassword, hashPassword, createUserToken } = require('../../auth/utils/crypto');
const { MIN_PASSWORD_LENGTH } = require('../../auth/utils/accounts');
const { defaultSiteGroups, defaultSiteGrants } = require('../auth/siteDefaults');
const { parseJson } = require('../auth/grants');
const { rootDomain } = require('../../utils/subdomain');
const { dmsMainTable } = require('../uda/utils');
const domains = require('../domains/store');

const hubApp = () => process.env.DMS_APP || process.env.VITE_DMS_APP || '';
const hubType = () => process.env.DMS_TYPE || process.env.VITE_DMS_TYPE || '';
const authDb = () => getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite');
const dmsDbEnv = () => process.env.DMS_DB_ENV || 'dms-sqlite';

// The subdomain rule, as the controller's tenant check (dms.controller.js createData) and the sign-up page
// (patterns/auth/pages/authSignup.jsx SUBDOMAIN_RE). `--` is refused as well: a per-app content origin is
// `{app}--{instance}` (publish-to-the-hub.md D5), so an app name must not contain it.
const SUBDOMAIN_RE = /^[a-z0-9][a-z0-9_-]{1,61}[a-z0-9]$/;

// Names a tenant may not take. A hand copy lives in the sign-up page (authSignup.jsx RESERVED_SUBDOMAINS), for
// an early message; this list is the rule. Keep the two in step.
const RESERVED_SUBDOMAINS = new Set([
  'www', 'api', 'admin', 'mail', 'smtp', 'ftp', 'dev', 'staging', 'test', 'app', 'portal',
  'auth', 'login', 'logout', 'signup', 'signin', 'register', 'account', 'accounts', 'profile', 'oauth', 'sso',
  'docs', 'doc', 'status', 'support', 'help', 'billing', 'pay', 'payments', 'static', 'assets', 'cdn', 'media',
  'files', 'uploads', 'blog', 'news', 'email', 'imap', 'pop', 'pop3', 'mx', 'ns', 'ns1', 'ns2', 'dns',
  'root', 'hub', 'dms', 'graph', 'mcp', 'apps', 'usercontent', 'content', 'preview', 'sandbox', 'demo',
  'dashboard', 'console', 'system', 'security', 'abuse', 'postmaster', 'webmaster', 'hostmaster', 'info',
  'localhost', 'internal', 'prod', 'production', 'beta', 'alpha', 'tenant', 'tenants', 'site', 'sites',
]);

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };
const limits = () => ({
  windowMs: int(process.env.DMS_SIGNUP_WINDOW_MINUTES, 60) * 60 * 1000,
  perIp: int(process.env.DMS_SIGNUP_LIMIT_PER_IP, 10),
  perEmail: int(process.env.DMS_SIGNUP_LIMIT_PER_EMAIL, 5),
});

const signupError = (status, code, message) => Object.assign(new Error(message), { status, code });

/** Why `slug` can't be a subdomain (format or reserved), or null. Taken names are checked against the data. */
function subdomainProblem(slug) {
  if (!slug) return 'A subdomain is required.';
  if (!SUBDOMAIN_RE.test(slug)) return 'A subdomain is 3 to 63 characters: lowercase letters, digits, hyphens or underscores, starting and ending with a letter or digit.';
  if (slug.includes('--')) return 'A subdomain cannot contain two hyphens in a row.';
  if (RESERVED_SUBDOMAINS.has(slug) || slug === `${hubApp()}`.toLowerCase()) return `"${slug}" is reserved. Choose another subdomain.`;
  return null;
}

// ---- one sign-up at a time on this process -------------------------------------------------------------------

let queue = Promise.resolve();
function serialized(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

// ---- the hub's rows ------------------------------------------------------------------------------------------

async function hubTable() {
  const db = getDb(dmsDbEnv());
  const { loadConfig } = require('../../db');
  return { db, tbl: await dmsMainTable(db, hubApp(), loadConfig(dmsDbEnv()).splitMode) };
}

async function hubSiteRow() {
  const { db, tbl } = await hubTable();
  const { rows } = await db.query(
    `SELECT id, type, CAST(data AS TEXT) AS data_text FROM ${tbl} WHERE app = $1 AND type = $2 ORDER BY id LIMIT 1`,
    [hubApp(), `${hubType()}:site`]);
  return rows[0] ? { id: +rows[0].id, type: rows[0].type, dataText: rows[0].data_text, data: parseJson(rows[0].data_text) || {} } : null;
}

/** Every tenant row of the hub with this subdomain, linked from the site or not (an unlinked row keeps its name). */
async function tenantRowsFor(slug) {
  const { db, tbl } = await hubTable();
  const { rows } = await db.query(`SELECT id, data FROM ${tbl} WHERE app = $1 AND type LIKE '%:tenant'`, [hubApp()]);
  return rows.filter(r => `${(parseJson(r.data) || {}).subdomain || ''}`.toLowerCase() === slug);
}

/** Whether `slug` is already an app here: a site row in its table (a missing table is no app). */
const unquote = (name) => `${name}`.replace(/^"|"$/g, '');

async function appExists(slug) {
  const db = getDb(dmsDbEnv());
  const { loadConfig } = require('../../db');
  const { resolveTable } = require('../../db/table-resolver');
  const { schema, table, fullName } = resolveTable(slug, '', db.type, loadConfig(dmsDbEnv()).splitMode);
  // asked first, so a name nobody has used leaves no "no such table" error in the log
  const exists = db.type === 'postgres'
    ? (await db.query('SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2', [unquote(schema), unquote(table)])).rows.length > 0
    : (await db.query(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = $1`, [unquote(table)])).rows.length > 0;
  if (!exists) return false;
  const { rows } = await db.query(`SELECT count(1) AS count FROM ${fullName} WHERE app = $1 AND type LIKE '%:site'`, [slug]);
  return +(rows[0]?.count || 0) > 0;
}

async function nameTaken(db, slug) {
  if ((await tenantRowsFor(slug)).length) return true;
  const { rows: p } = await db.query('SELECT count(1) AS count FROM projects WHERE name = $1', [slug]);
  if (+(p[0]?.count || 0) > 0) return true;
  const { admin, public: pub } = defaultSiteGroups(slug);
  const { rows: g } = await db.query('SELECT count(1) AS count FROM groups WHERE name = $1 OR name = $2', [admin, pub]);
  if (+(g[0]?.count || 0) > 0) return true;
  return appExists(slug);
}

/**
 * Appends `ref` to the hub site's `tenants`, against the stored text read just before: a write that
 * landed in between (another server) makes the controller refuse with DMS_STALE_ROW, and this reads again.
 */
async function linkTenant(ctl, ref, user) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const site = await hubSiteRow();
    if (!site) throw signupError(500, 'no_hub_site', 'This server has no hub site row to add the tenant to.');
    const current = Array.isArray(site.data.tenants) ? site.data.tenants : [];
    try {
      await ctl.setDataById(site.id, { tenants: [...current, ref] }, user, hubApp(), site.type, null,
        { expect: { type: site.type, dataText: site.dataText } });
      return;
    } catch (e) {
      if (e.code !== 'DMS_STALE_ROW') throw e;
    }
  }
  throw signupError(503, 'busy', 'The hub is busy. Try again in a moment.');
}

async function unlinkTenant(ctl, id, user) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const site = await hubSiteRow();
    if (!site) return;
    const current = Array.isArray(site.data.tenants) ? site.data.tenants : [];
    if (!current.some(t => +t?.id === +id)) return;
    try {
      await ctl.setDataById(site.id, { tenants: current.filter(t => +t?.id !== +id) }, user, hubApp(), site.type, null,
        { expect: { type: site.type, dataText: site.dataText } });
      return;
    } catch (e) {
      if (e.code !== 'DMS_STALE_ROW') throw e;
    }
  }
}

// ---- limits --------------------------------------------------------------------------------------------------

/** Counts this attempt, then refuses when the address or the email is over its limit for the window. */
async function checkLimits(db, ip, email) {
  const { windowMs, perIp, perEmail } = limits();
  const now = Date.now();
  await db.query('DELETE FROM signup_attempts WHERE attempted_at < $1', [now - windowMs]);
  const count = async (col, v) => +((await db.query(
    `SELECT count(1) AS count FROM signup_attempts WHERE ${col} = $1 AND attempted_at >= $2`, [v, now - windowMs])).rows[0]?.count || 0);
  const ipCount = ip ? await count('ip', ip) : 0;
  const emailCount = await count('email', email);
  await db.query('INSERT INTO signup_attempts (ip, email, attempted_at) VALUES ($1, $2, $3)', [ip || '', email, now]);
  if ((ip && ipCount >= perIp) || emailCount >= perEmail) {
    throw signupError(429, 'rate_limited', 'Too many sign-ups from here. Wait an hour, then try again.');
  }
}

// ---- the account and its project -----------------------------------------------------------------------------

/**
 * The account and the project with its two groups, in one auth transaction. Returns what it made, for undo.
 * `known`: an account the caller already proved (signed in): no password needed.
 */
async function setUpAuth(db, { email, password, slug, known, by }) {
  const { admin, public: pub } = defaultSiteGroups(slug);
  return db.withTransaction(async (tx) => {
    const { rows } = await q.getUserByEmail(tx, email);
    let newUser = false;
    if (rows[0]) {
      if (!known && !comparePassword(`${password || ''}`, rows[0].password)) {
        throw signupError(401, 'wrong_password', 'That email already has an account, and the password is not its password. Sign in with it, or reset it.');
      }
    } else {
      if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        throw signupError(400, 'weak_password', `A password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
      }
      await q.createUser(tx, email, hashPassword(password));
      newUser = true;
    }
    // inside the transaction: a name taken in the meantime (another server) stops here, before anything is linked
    const { rows: p } = await tx.query('SELECT count(1) AS count FROM projects WHERE name = $1', [slug]);
    const { rows: g } = await tx.query('SELECT count(1) AS count FROM groups WHERE name = $1 OR name = $2', [admin, pub]);
    if (+(p[0]?.count || 0) > 0 || +(g[0]?.count || 0) > 0) throw signupError(409, 'taken', `"${slug}" is taken. Choose another subdomain.`);
    await q.createProject(tx, slug, by);
    await q.createGroup(tx, admin, null, by);
    await q.createGroup(tx, pub, null, by);
    await q.assignGroupToProject(tx, admin, slug, 10, by);
    await q.assignGroupToProject(tx, pub, slug, 0, by);
    await q.assignUserToGroup(tx, email, admin, by);
    const { rows: [user] } = await q.getUserByEmail(tx, email);
    return { user, newUser };
  });
}

async function undoAuth(db, { slug, email, newUser }) {
  const { admin, public: pub } = defaultSiteGroups(slug);
  await db.withTransaction(async (tx) => {
    await q.deleteGroup(tx, admin);
    await q.deleteGroup(tx, pub);
    await q.deleteProject(tx, slug);
    if (newUser) await q.deleteUser(tx, email);
  });
}

// ---- the welcome / verification email ------------------------------------------------------------------------

/** `<protocol>//<sub>.<host>`: the Origin's host (the page the person signed up on), else the root domain over https. */
function tenantUrl(req, slug) {
  let origin = null;
  try { origin = new URL(req.headers.origin || ''); } catch { origin = null; }
  if (origin && /^https?:$/.test(origin.protocol)) return `${origin.protocol}//${slug}.${origin.host}`;
  const root = rootDomain();
  return root ? `https://${slug}.${root}` : null;
}

// ---- the call ------------------------------------------------------------------------------------------------

async function signup(req) {
  const body = req.body || {};
  const caller = (req.availAuthContext && req.availAuthContext.user) || null;
  if (!hubApp() || !hubType()) throw signupError(500, 'no_hub', 'This server has no hub site (DMS_APP / DMS_TYPE).');

  const slug = `${body.subdomain || ''}`.trim().toLowerCase();
  const name = `${body.name || ''}`.trim().slice(0, 200) || slug;
  const problem = subdomainProblem(slug);
  if (problem) throw signupError(400, 'bad_subdomain', problem);

  const { siteCan } = require('../auth');
  const staff = caller ? await siteCan(hubApp(), caller, ['manage-tenants']) : false;
  let email = `${body.email || ''}`.trim().toLowerCase();
  let known = false;
  if (caller && !staff) {
    // a signed-in person adds a site to their own account
    if (email && email !== `${caller.email}`.toLowerCase()) throw signupError(400, 'email_mismatch', 'You are signed in as someone else. Sign out to sign up with another email.');
    email = `${caller.email}`.toLowerCase();
    known = true;
  }
  if (!EMAIL_RE.test(email)) throw signupError(400, 'bad_email', 'Enter a valid email address.');
  if (!known && body.password !== undefined && typeof body.password !== 'string') throw signupError(400, 'bad_password', 'The password must be text.');

  const db = authDb();
  if (!staff) await checkLimits(db, req.clientIp || req.ip || '', email);

  return serialized(async () => {
    if (await nameTaken(db, slug)) throw signupError(409, 'taken', `"${slug}" is taken. Choose another subdomain.`);
    const by = staff ? `tenant_signup:${caller.email}` : 'tenant_signup';
    // staff may make an existing account the admin of a new site without its password (they could add it to the
    // site's Admin group anyway); a new account still needs one
    const { user, newUser } = await setUpAuth(db, { email, password: body.password, slug, known: known || staff, by });
    const writer = { id: user.id, email };
    const ctl = require('../dms/dms.route').controller;
    const made = { siteId: null, tenantId: null, tenantType: null, linked: false };
    try {
      const hubSite = await hubSiteRow();
      if (!hubSite) throw signupError(500, 'no_hub_site', 'This server has no hub site row to add the tenant to.');
      const siteType = `${hubType()}:site`;
      const [site] = await ctl.createData([slug, siteType, {
        site_name: name,
        patterns: [],
        authPermissions: defaultSiteGrants(slug),
        // the site-level rules the hub's own site row was stamped with (the same client bundle serves both)
        ...(hubSite.data.authRules && typeof hubSite.data.authRules === 'object' ? { authRules: hubSite.data.authRules } : {}),
      }], writer);
      made.siteId = +site.id;

      made.tenantType = `${hubType()}|${slug}:tenant`;
      const templateId = typeof body.templateId === 'string' && /^[\w-]{1,100}$/.test(body.templateId) ? body.templateId : undefined;
      const [tenant] = await ctl.createData([hubApp(), made.tenantType, {
        name, subdomain: slug, app: slug, email_verified: false,
        ...(templateId ? { template: templateId } : {}),
      }], writer);
      made.tenantId = +tenant.id;

      await linkTenant(ctl, { ref: `${hubApp()}+${made.tenantType}`, id: made.tenantId }, writer);
      made.linked = true;
    } catch (e) {
      console.warn(`[tenants] sign-up of ${slug} failed, undoing: ${e.message}`);
      try {
        if (made.linked) await unlinkTenant(ctl, made.tenantId, writer);
        if (made.tenantId) await ctl.deleteData(hubApp(), made.tenantType, [made.tenantId], writer);
        if (made.siteId) await ctl.deleteData(slug, `${hubType()}:site`, [made.siteId], writer);
        await undoAuth(db, { slug, email, newUser });
      } catch (undo) {
        console.error(`[tenants] undoing the sign-up of ${slug} failed: ${undo.message}`);
      }
      throw e.status ? e : signupError(500, 'failed', 'The site could not be created. Try again.');
    }

    try { require('../auth').clearSnapshots(); } catch { /* the snapshot cache times out anyway */ }
    await domains.refresh().catch(() => {});
    const row = await domains.tenantBySubdomain(slug, { fresh: true });

    const url = tenantUrl(req, slug);
    let emailVerification = 'not_configured';
    if (mail.mailConfigured() && row && url) {
      try {
        const { mailWelcome } = require('./welcome');
        emailVerification = (await mailWelcome({
          row, email, site: url,
          authPath: typeof body.authPath === 'string' ? body.authPath : '/auth',
          adminPath: typeof body.adminPath === 'string' ? body.adminPath : '/list',
          emailTheme: body.emailTheme && typeof body.emailTheme === 'object' ? body.emailTheme : {},
          user: writer,
        })) ? 'sent' : 'failed';
      } catch (e) {
        console.warn(`[tenants] verification email for ${slug} not sent: ${e.message}`);
        emailVerification = 'failed';
      }
    }

    console.log(`[tenants] signed up ${slug} for ${email}${staff ? ` by ${caller.email}` : ''}${newUser ? ' (new account)' : ''}`);
    return {
      tenant: { id: made.tenantId, subdomain: slug, app: slug, name, siteId: made.siteId, siteType: `${hubType()}:site` },
      url,
      newAccount: newUser,
      emailVerification,
      // the new admin's session for the new project; never for staff signing someone else up
      user: staff && email !== `${caller.email}`.toLowerCase()
        ? null
        : { email, project: slug, token: await createUserToken(email, user.password, slug, user.session_version || 0) },
    };
  });
}

// ---- verification, for publishing (P2 / P4) -------------------------------------------------------------------

/**
 * Whether the tenant whose app is `app` has confirmed its email. A tenant row with no `email_verified` key
 * (every tenant made before sign-up set it), or an app that is no tenant (the hub's own), counts as verified:
 * only an explicit false is unverified.
 */
async function tenantVerified(app) {
  const rows = await domains.tenants({ fresh: true });
  const row = rows.find(r => `${r.data.app || ''}` === `${app}`);
  return !row || row.data.email_verified !== false;
}

/** Whether `app` may publish: unverified tenants are held only when this server can send the confirmation mail. */
async function mayPublish(app) {
  if (!mail.mailConfigured()) return true;
  return tenantVerified(app);
}

module.exports = { signup, tenantVerified, mayPublish, subdomainProblem, RESERVED_SUBDOMAINS, SUBDOMAIN_RE };
