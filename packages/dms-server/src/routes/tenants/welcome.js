'use strict';

/**
 * The welcome email a new tenant's admin gets after signing up on the hub's root domain, and the "Confirm your
 * email" link in it (tenant-signup-production-readiness.md, "Welcome email"; owner 2026-11-30: create now,
 * verify after). The site goes live at signup; its tenant row carries `email_verified: false` (written by the
 * signup page) until the link is followed. A row without the key (every tenant made before this) is not
 * "unverified": only an explicit false is.
 *
 *     POST /tenants/welcome  { tenant, authPath?, adminPath? }   the new admin, signed in (Authorization)
 *     POST /tenants/verify   { token }                           anyone holding the emailed token
 *
 * /welcome mails ONLY the caller's own address, only if they are in the tenant's admin group, and only while
 * the tenant is unverified and has not been welcomed yet, so it can't be used to mail other people or to mail
 * anyone twice. The links are built from the request's Origin, as the signup page builds its redirect
 * (`<protocol>//<subdomain>.<host>`), so they point at the hub the person signed up on.
 */
const { getDb } = require('../../db');
const { signToken, verifyToken } = require('../../auth/utils/crypto');
// through the module, so a test can stand in for the transport
const mail = require('../../auth/utils/email');
const domains = require('../domains/store');

const VERIFY_EXPIRY = '7d';
const PATH = /^\/[\w\-/]*$/;   // a site-relative path, nothing that could make the link point elsewhere

const escapeHtml = (v) => `${v ?? ''}`.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const httpError = (status, message) => Object.assign(new Error(message), { status });
const authDb = () => getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite');

async function isTenantAdmin(email, app) {
  const { rows } = await authDb().query(
    'SELECT count(1) AS count FROM users_in_groups WHERE user_email = $1 AND group_name = $2',
    [`${email}`.toLowerCase(), `${app} Admin`]
  );
  return +(rows[0]?.count || 0) > 0;
}

/** `<protocol>//<sub>.<host>` from the request's Origin: the tenant's own address on the hub it signed up on. */
function tenantOrigin(req, sub) {
  let origin;
  try { origin = new URL(req.headers.origin || ''); } catch { origin = null; }
  if (!origin || !/^https?:$/.test(origin.protocol)) throw httpError(400, 'Send this from the signup page');
  return `${origin.protocol}//${sub}.${origin.host}`;
}

/**
 * Mails the welcome email (the site's address, sign-in and admin links, "Confirm your email") for the tenant
 * `row` to `email`, with links under `site` (`<protocol>//<sub>.<host>`), and records `welcome_sent_at`.
 * Answers false, recording nothing, when the server can't send it. Also called by sign-up (./signup.js).
 */
async function mailWelcome({ row, email, site, authPath = '/auth', adminPath = '/list', emailTheme = {}, user }) {
  if (!PATH.test(authPath) || !PATH.test(adminPath)) throw httpError(400, 'Bad path');
  const sub = `${row.data.subdomain || ''}`.toLowerCase();
  const token = await signToken({ from: 'tenant-verify', tenant: sub, id: row.id, email: `${email}`.toLowerCase() }, VERIFY_EXPIRY);
  const name = row.data.name || sub;
  const verifyUrl = `${site}${authPath}/verify-email?token=${encodeURIComponent(token)}`;
  const loginUrl = `${site}${authPath}/login`;
  const adminUrl = `${site}${adminPath}`;

  const sent = await mail.sendEmail(
    email,
    `Your site ${name} is ready`,
    `Your site ${name} is at ${site}\n\nConfirm your email: ${verifyUrl}\nSign in: ${loginUrl}\nSite admin: ${adminUrl}\n\nThe confirmation link works for 7 days.`,
    mail.buildEmailHtml({
      title: `${escapeHtml(name)} is ready`,
      body: `Your site is at <a href="${site}">${site.replace(/^https?:\/\//, '')}</a>.<br><br>`
        + `Please confirm this is your email address.<br><br>`
        + `<a href="${loginUrl}">Sign in</a> &nbsp;·&nbsp; <a href="${adminUrl}">Site admin</a>`,
      ctaText: 'Confirm your email',
      ctaUrl: verifyUrl,
      footer: 'The confirmation link works for 7 days. If you didn\'t create this site, ignore this email.',
      theme: { ...emailTheme, siteOrigin: site },
    })
  );
  if (!sent) return false;
  await domains.writeTenant(row, { welcome_sent_at: new Date().toISOString() }, user);
  return true;
}

async function sendWelcome(req, user) {
  const { tenant, authPath = '/auth', adminPath = '/list', emailTheme = {} } = req.body || {};
  const sub = `${tenant || ''}`.toLowerCase();
  if (!PATH.test(authPath) || !PATH.test(adminPath)) throw httpError(400, 'Bad path');
  const row = await domains.tenantBySubdomain(sub, { fresh: true });
  if (!row) throw httpError(404, `No tenant "${sub}"`);
  if (!(await isTenantAdmin(user.email, row.data.app))) throw httpError(403, 'Only the new site\'s admin can ask for this');
  if (row.data.email_verified !== false) throw httpError(409, 'This site\'s email is already confirmed');
  if (row.data.welcome_sent_at) throw httpError(409, 'The welcome email was already sent');

  const site = tenantOrigin(req, sub);
  // sendEmail answers false when the server has no mail set up (SMTP_HOST) or the send failed: nothing is
  // recorded then, so a later call can still send it.
  if (!(await mailWelcome({ row, email: user.email, site, authPath, adminPath, emailTheme, user }))) {
    throw httpError(503, 'The welcome email could not be sent');
  }
  return { sent: true, to: user.email };
}

async function confirmEmail(req) {
  const { token } = req.body || {};
  let decoded;
  try { decoded = await verifyToken(token); } catch { throw httpError(400, 'This link has expired or is not valid'); }
  if (!decoded || decoded.from !== 'tenant-verify') throw httpError(400, 'This link is not valid');
  const row = await domains.tenantBySubdomain(decoded.tenant, { fresh: true });
  if (!row || `${row.id}` !== `${decoded.id}`) throw httpError(404, 'This site no longer exists');
  if (row.data.email_verified === true) return { confirmed: true, already: true, name: row.data.name || decoded.tenant };
  // the person the link was sent to, as the row's updated_by (they may not be signed in on this host)
  await domains.writeTenant(row, { email_verified: true, email_verified_at: new Date().toISOString() }, { id: null, email: decoded.email });
  return { confirmed: true, name: row.data.name || decoded.tenant };
}

module.exports = { sendWelcome, confirmEmail, mailWelcome };
