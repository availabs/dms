/**
 * The remote MCP server: the dms MCP tools (@availabs/dms-mcp) over Streamable HTTP at /mcp, with the OAuth
 * 2.1 endpoints a chat app's connector needs to sign the user in (auth/oauth.js).
 *
 *   /mcp, /mcp/<app>, /mcp/<app>/<type>                 the connector URL: the site the host shows (a tenant's
 *                                                       host: that tenant's; else the server's own), or one named
 *   /.well-known/oauth-protected-resource/mcp[/...]     RFC 9728, one per connector URL
 *   /.well-known/oauth-authorization-server             RFC 8414
 *   /oauth/register, /oauth/authorize, /oauth/token, /oauth/revoke
 *   (the consent page's calls, /oauth/consent/*, are auth routes: auth/routes/oauth.routes.js)
 *
 * dms-server does not depend on @availabs/dms-mcp. It is found where the app installed it (DMS_APP_ROOT, as
 * create-dms-app's starter does), else from this package, else as the sibling package in the library's repo
 * (dms-template). Without it every path here falls through, and the server runs as before. DMS_MCP_HTTP=0
 * turns it off.
 *
 * Mounted before the hosted sites (sites/index.js), so a hosted site's own address serves /mcp and its
 * consent page is that site's.
 *
 * Task: planning/tasks/completed/agent-themes-from-chat.md (library planning), P5.
 */
const express = require('express');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const oauth = require('../auth/oauth');

/** Where @availabs/dms-mcp's HTTP entry is, or null. */
function findMcpHttp() {
  const candidates = [];
  if (process.env.DMS_APP_ROOT) candidates.push(path.join(path.resolve(process.env.DMS_APP_ROOT), 'package.json'));
  candidates.push(__filename);
  for (const from of candidates) {
    try {
      const pkg = require('module').createRequire(from).resolve('@availabs/dms-mcp/package.json');
      const file = path.join(path.dirname(pkg), 'src', 'http.js');
      if (fs.existsSync(file)) return file;
    } catch { /* next */ }
  }
  const sibling = path.resolve(__dirname, '../../../dms-mcp/src/http.js');
  if (fs.existsSync(sibling) && fs.existsSync(path.resolve(__dirname, '../../../dms-mcp/node_modules/@modelcontextprotocol/sdk'))) return sibling;
  return null;
}

let loading = null;
/** The dms-mcp HTTP module, loaded once; null when it is not installed or turned off. */
function loadMcp() {
  if (!loading) {
    loading = (async () => {
      if (process.env.DMS_MCP_HTTP === '0') return null;
      const file = findMcpHttp();
      if (!file) return null;
      try {
        const mod = await import(pathToFileURL(file).href);
        console.log(`MCP: /mcp served from ${path.dirname(path.dirname(file))}`);
        return mod;
      } catch (e) {
        console.warn('[mcp] @availabs/dms-mcp found but not loaded:', e.message);
        return null;
      }
    })();
  }
  return loading;
}

const HOST_RE = /^[A-Za-z0-9._-]+(:\d+)?$|^\[[0-9a-fA-F:]+\](:\d+)?$/;

/** This server's public origin, as the connector reached it: DMS_PUBLIC_URL, else the request's own. */
function publicBase(req) {
  const fixed = (process.env.DMS_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (fixed) return new URL(fixed).origin;
  const fwd = String(req.get('x-forwarded-host') || '').split(',')[0].trim();
  const host = fwd || req.get('host') || '';
  if (!HOST_RE.test(host)) return null;
  return `${req.protocol === 'https' ? 'https' : 'http'}://${host}`;
}

/** Where the site's consent page is (the auth pattern's device page), for one authorization request. */
function consentUrlFor(base) {
  const fixed = (process.env.DMS_OAUTH_CONSENT_URL || '').trim();
  const page = fixed || `${base}${process.env.DMS_AUTH_PATH || process.env.VITE_DMS_AUTH_PATH || '/auth'}/device`;
  return (requestId) => {
    const u = new URL(page);
    u.searchParams.set('request', requestId);
    return u.toString();
  };
}

/** Browser origins allowed to call /mcp: this server's own and DMS_MCP_ALLOWED_ORIGINS. */
function allowedOrigins(base) {
  const list = (process.env.DMS_MCP_ALLOWED_ORIGINS ?? 'https://claude.ai,https://chatgpt.com')
    .split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  return new Set([base, ...list]);
}

/** The DMS API this process serves, for the tools' own calls. */
function apiHost(port) {
  if (process.env.DMS_MCP_API_HOST) return process.env.DMS_MCP_API_HOST.replace(/\/+$/, '');
  const h = process.env.HOST;
  const host = !h || h === '0.0.0.0' || h === '::' ? '127.0.0.1' : (h.includes(':') ? `[${h}]` : h);
  return `http://${host}:${port}`;
}

const sendOAuthError = (res, e) => {
  if (e instanceof oauth.OAuthError) {
    if (e.status === 401) res.set('WWW-Authenticate', 'Basic realm="dms"');
    return res.status(e.status).json(e.toJSON());
  }
  console.error('[oauth]', e);
  return res.status(500).json({ error: 'server_error' });
};

/**
 * Mounts the routes. @param {import('express').Express} app
 * @param {{ getDb: () => object, port: number|string }} options - getDb: the auth database
 */
function mountMcp(app, { getDb, port }) {
  const router = express.Router();
  const json = express.json({ limit: '50mb' });
  const form = express.urlencoded({ extended: false, limit: '64kb' });
  const ready = async (req, res, next) => ((await loadMcp()) ? next() : next('router'));

  // CORS for the metadata and OAuth endpoints: any origin, never credentials (browser-based MCP clients)
  const openCors = (req, res, next) => {
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version',
      'Access-Control-Max-Age': '600',
    });
    if (req.method === 'OPTIONS') return res.status(204).end();
    return next();
  };

  // ---- metadata -------------------------------------------------------------------------------------------

  router.use(['/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server', '/oauth'], ready, openCors);

  router.get(/^\/\.well-known\/oauth-protected-resource(\/mcp(?:\/[^/]+){0,2})?\/?$/, async (req, res) => {
    const base = publicBase(req);
    if (!base) return res.status(400).json({ error: 'bad host' });
    try {
      // the bare /mcp on a tenant's host is the tenant's site (D6): the same answer as /mcp and /oauth/authorize
      const site = oauth.siteForResource(`${base}${req.params[0] || '/mcp'}`, base, await oauth.defaultSiteFor(base));
      if (!site) return res.status(404).json({ error: 'No such MCP address on this server.' });
      return res.json(oauth.protectedResourceMetadata(base, site));
    } catch (e) {
      console.error('[oauth]', e);
      return res.status(500).json({ error: 'server_error' });
    }
  });

  router.get('/.well-known/oauth-authorization-server', (req, res) => {
    const base = publicBase(req);
    if (!base) return res.status(400).json({ error: 'bad host' });
    return res.json(oauth.authorizationServerMetadata(base));
  });

  // ---- OAuth ----------------------------------------------------------------------------------------------

  router.post('/oauth/register', json, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      return res.status(201).json(await oauth.registerClient(getDb(), req.body, { clientIp: req.ip }));
    } catch (e) { return sendOAuthError(res, e); }
  });

  const authorize = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const base = publicBase(req);
    if (!base) return res.status(400).type('text/plain').send('Bad host.');
    const params = req.method === 'POST' ? req.body : req.query;
    try {
      const { redirect } = await oauth.authorize(getDb(), params || {}, { base, consentUrl: consentUrlFor(base), clientIp: req.ip });
      return res.redirect(302, redirect);
    } catch (e) {
      // the redirect URI isn't trusted yet: the person sees the problem here
      if (e instanceof oauth.OAuthError) return res.status(e.status).type('text/plain').send(`Sign-in refused: ${e.message}`);
      console.error('[oauth]', e);
      return res.status(500).type('text/plain').send('Server error.');
    }
  };
  router.get('/oauth/authorize', authorize);
  router.post('/oauth/authorize', form, authorize);

  const tokenLike = (fn) => async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' });
    try {
      return res.json(await fn(getDb(), req.body || {}, { authorization: req.get('authorization'), clientIp: req.ip }));
    } catch (e) { return sendOAuthError(res, e); }
  };
  router.post('/oauth/token', form, json, tokenLike(oauth.token));
  router.post('/oauth/revoke', form, json, tokenLike(oauth.revoke));

  // ---- /mcp -----------------------------------------------------------------------------------------------

  router.all(/^\/mcp(?:\/[^/]+){0,2}\/?$/, ready, json, async (req, res) => {
    const base = publicBase(req);
    if (!base) return res.status(400).json({ error: 'bad host' });
    const origin = req.get('origin');
    const allowed = allowedOrigins(base);
    if (origin) {
      // a browser page may call /mcp only from an allowed origin (DNS rebinding, the MCP transport spec)
      if (!allowed.has(origin.replace(/\/+$/, ''))) return res.status(403).json({ error: 'Origin not allowed.' });
      res.set({
        'Access-Control-Allow-Origin': origin,
        Vary: 'Origin',
        'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID',
        'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version',
        'Access-Control-Max-Age': '600',
      });
    }
    if (req.method === 'OPTIONS') return res.status(204).end();

    let site;
    try {
      // the bare /mcp on a tenant's host is the tenant's site (D6); elsewhere the server's own
      site = oauth.siteForResource(`${base}${req.path}`, base, await oauth.defaultSiteFor(base));
    } catch (e) {
      console.error('[mcp]', e);
      return res.status(500).json({ error: 'server_error' });
    }
    if (!site) return res.status(404).json({ error: 'No site named: use /mcp/<app>/<type>.' });
    const metadataUrl = `${base}/.well-known/oauth-protected-resource${new URL(site.resource).pathname}`;

    if (req.query && (req.query.access_token !== undefined)) {
      return res.status(400).json({ error: 'invalid_request', error_description: 'Send the token in the Authorization header, never in the URL.' });
    }
    const auth = req.get('authorization') || '';
    const bearer = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] || null;
    const user = await oauth.userForMcp(getDb(), bearer, site);
    if (!user) {
      res.set('WWW-Authenticate', `Bearer resource_metadata="${metadataUrl}", scope="dms"${bearer ? ', error="invalid_token", error_description="The token is expired, revoked or for another site."' : ''}`);
      return res.status(401).json({ error: bearer ? 'invalid_token' : 'unauthorized', error_description: 'Sign in through the connector.' });
    }

    // stateless: every POST is a whole exchange; there is no session stream to GET or DELETE
    if (req.method !== 'POST') {
      res.set('Allow', 'POST');
      return res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
    }
    const mcp = await loadMcp();
    const config = {
      host: apiHost(typeof port === 'function' ? port() : port),
      publicHost: base,
      app: site.app,
      type: site.type,
      authToken: bearer,
      appContentPort: null,
      via: 'agent',
    };
    try {
      await mcp.handleMcpHttp(req, res, { config });
    } catch (e) {
      console.error('[mcp]', e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
    }
    return undefined;
  });

  app.use(router);
  // start loading now, so the first request doesn't wait and the log says whether /mcp is on
  loadMcp();
}

module.exports = { mountMcp, publicBase, findMcpHttp };
