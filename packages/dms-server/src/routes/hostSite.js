'use strict';
/**
 * Which site a host shows, for clients that only know an address (publish-to-the-hub.md P4 / P5, D6):
 *
 *     GET /_dms/site   { app, type, tenant, multi_tenant, signup_url }
 *
 * - `app` / `type`: the site the request's host shows. On a multi-tenant server (DMS_MULTI_TENANT=1 with a
 *   root domain) a tenant's host is that tenant's site (routes/appSettings/store.js appForHost); any other host,
 *   and every host on a single-site server, is the server's own (DMS_APP / DMS_TYPE). 404 for a tenant
 *   subdomain that no tenant has.
 * - `tenant`: the host is a tenant's, not the hub's own.
 * - `signup_url`: the hub's sign-up page (DMS_SIGNUP_URL, else `<proto>://<root domain>[:port]<auth path>/signup`
 *   on a multi-tenant server), or null where the server takes no sign-ups. The person fills it in; no client
 *   creates accounts (D2).
 *
 * Read-only and public: it says what any visitor's browser learns by opening the address. `dms login` / `dms
 * publish` use it to find a tenant's app from the host; the MCP's `hub_signup_link` and bare `/mcp` (mcp/index.js,
 * auth/oauth.js) use `siteForHost` for the same answer.
 */
const store = require('./appSettings/store');
const { rootDomain } = require('../utils/subdomain');

const HOST_RE = /^[A-Za-z0-9._-]+(:\d+)?$|^\[[0-9a-fA-F:]+\](:\d+)?$/;
const siteType = () => process.env.DMS_TYPE || process.env.VITE_DMS_TYPE || 'site';

/** The host a request was made to: the proxy's X-Forwarded-Host, else Host (as mcp/index.js publicBase). */
function requestHost(req) {
  const fwd = String(req.get('x-forwarded-host') || '').split(',')[0].trim();
  const host = fwd || req.get('host') || '';
  return HOST_RE.test(host) ? host : '';
}

/** `{ app, type, tenant }` for a host, or null when it names no site here (an unknown tenant, no DMS_APP). */
async function siteForHost(host) {
  const hub = store.hubApp();
  if (!store.multiTenant()) return hub ? { app: hub, type: siteType(), tenant: false } : null;
  const app = await store.appForHost(host || '');
  if (!app) return null;
  return { app, type: siteType(), tenant: app !== hub };
}

/** The hub's sign-up page for a request made to `host`, or null. */
function signupUrl(host, proto = 'http') {
  const fixed = (process.env.DMS_SIGNUP_URL || '').trim();
  if (fixed) return fixed;
  const root = `${rootDomain() || ''}`.trim().toLowerCase().replace(/^\.+|\.+$/g, '').split(':')[0];
  if (!store.multiTenant() || !root) return null;
  const port = /:(\d+)$/.exec(host || '')?.[1];
  const authPath = process.env.DMS_AUTH_PATH || process.env.VITE_DMS_AUTH_PATH || '/auth';
  return `${proto}://${root}${port ? `:${port}` : ''}${authPath.replace(/\/+$/, '')}/signup`;
}

function registerHostSiteRoutes(app) {
  app.get('/_dms/site', async (req, res) => {
    try {
      const host = requestHost(req);
      const site = await siteForHost(host);
      res.set('Cache-Control', 'no-store');
      const signup_url = signupUrl(host, req.protocol === 'https' ? 'https' : 'http');
      if (!site) return res.status(404).json({ error: `No site at ${host || 'this address'}.`, signup_url });
      return res.json({ ...site, multi_tenant: store.multiTenant(), signup_url });
    } catch (e) {
      console.error('[host site]', e.message);
      return res.status(500).json({ error: `Server error: ${e.message}` });
    }
  });
}

module.exports = { registerHostSiteRoutes, siteForHost, signupUrl, requestHost };
