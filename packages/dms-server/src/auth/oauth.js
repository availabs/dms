/**
 * OAuth 2.1 for the remote MCP server (`/mcp`, src/mcp/index.js): the sign-in a chat app (Claude.ai and
 * ChatGPT connectors, any MCP client) runs before it calls the DMS tools as a user. This server is both the
 * authorization server and the resource server. Spec: MCP authorization (2025-11-25), RFC 8414 (metadata),
 * RFC 9728 (protected-resource metadata), RFC 7591 (dynamic client registration), OAuth Client ID Metadata
 * Documents, RFC 7636 (PKCE, S256 only), RFC 8707 (resource indicators).
 *
 *   1. The client registers (POST /oauth/register), or names itself by the https URL of its metadata document.
 *   2. GET /oauth/authorize checks the client, the exact redirect URI and the PKCE challenge, stores the request
 *      (`oauth_codes`, status `pending`) and sends the browser to the site's consent page: the auth pattern's
 *      device page, `<auth path>/device?request=<id>` (patterns/auth/pages/authDevice.jsx).
 *   3. The person, signed in to the site, approves there (POST /oauth/consent/approve, an auth route) and the
 *      page goes to the client's redirect URI with a single-use code. Or denies, and it goes there with
 *      error=access_denied.
 *   4. POST /oauth/token trades the code and the PKCE verifier for an access token, an ordinary DMS session
 *      token for the site's project (auth/utils/crypto.js createUserToken, ACCESS_TTL_S), and a refresh token
 *      (REFRESH_TTL_S, replaced at each use). Signing out everywhere (users.session_version) kills both.
 *
 * Which site: the resource. The connector URL is `/mcp/<app>/<type>` (or `/mcp/<app>`, type `site`), or just
 * `/mcp` for the site the host shows: on a multi-tenant server a tenant's host means that tenant's site
 * (`defaultSiteFor`, publish-to-the-hub.md D6), any other host the server's own (DMS_APP / DMS_TYPE). The client
 * sends it as `resource`; a client that sends none gets what the bare `/mcp` means on that host. The token's project is the app, and /mcp refuses a token for
 * another app.
 *
 * Everything is stored hashed where it is a secret (codes, refresh tokens, client secrets) and in the auth
 * database, so more than one server process can share a sign-in. Task: planning/tasks/current/
 * agent-themes-from-chat.md (library planning), P5.
 */
const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const q = require('./utils/queries');
const { createUserToken } = require('./utils/crypto');
const { verifyAndGetUserData } = require('./handlers/auth');

const num = (v, d) => { const n = parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : d; };
const ACCESS_TTL_S = () => num(process.env.DMS_OAUTH_ACCESS_TTL_S, 60 * 60);
const REFRESH_TTL_S = () => num(process.env.DMS_OAUTH_REFRESH_TTL_S, 30 * 24 * 60 * 60);
const REQUEST_TTL_MS = 10 * 60 * 1000;   // the consent page has 10 minutes
const CODE_TTL_MS = 2 * 60 * 1000;       // the client has 2 minutes to trade the code
const SCOPE = 'dms';

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const random = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sameSecret = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** An OAuth error: `error` is the RFC code, `status` the HTTP status. */
class OAuthError extends Error {
  constructor(error, description, status = 400) {
    super(description || error);
    this.error = error;
    this.status = status;
  }
  toJSON() { return { error: this.error, ...(this.message ? { error_description: this.message } : {}) }; }
}
const oauthFail = (error, description, status) => new OAuthError(error, description, status);

// ---- limits -----------------------------------------------------------------------------------------------
// In memory, per process, per client IP, as the device sign-in's are. A restart forgets them.
const LIMITS = {
  register: { max: 20, windowMs: 60 * 60 * 1000 },
  authorize: { max: 100, windowMs: 15 * 60 * 1000 },
  token: { max: 120, windowMs: 15 * 60 * 1000 },
};
const counts = new Map();
function underLimit(kind, ip, now = Date.now()) {
  const { max, windowMs } = LIMITS[kind];
  if (counts.size > 50000) for (const [k, v] of counts) if (now - v.since > windowMs) counts.delete(k);
  const key = `${kind}:${ip || ''}`;
  const cur = counts.get(key);
  if (!cur || now - cur.since > windowMs) { counts.set(key, { since: now, n: 1 }); return true; }
  cur.n++;
  return cur.n <= max;
}
const resetLimits = () => counts.clear();

// ---- addresses --------------------------------------------------------------------------------------------

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** A redirect URI a client may register: https, or http to a loopback address; no fragment. */
function redirectUriProblem(uri) {
  let u;
  try { u = new URL(uri); } catch { return 'is not a URL'; }
  if (u.hash || /#/.test(uri)) return 'has a fragment';
  if (u.username || u.password) return 'has credentials';
  if (u.protocol === 'https:') return null;
  if (u.protocol === 'http:' && LOOPBACK.has(u.hostname)) return null;
  return 'must be https, or http to localhost / 127.0.0.1 / [::1]';
}

/**
 * The site a connector URL (a resource) names on this server: { resource, app, type }, or null.
 * `base` is this server's public origin.
 */
function siteForResource(resource, base, defaults = {}) {
  let u;
  try { u = new URL(resource); } catch { return null; }
  if (u.origin !== new URL(base).origin || u.search || u.hash) return null;
  const m = /^\/mcp(?:\/([A-Za-z0-9_.-]+)(?:\/([A-Za-z0-9_.:-]+))?)?\/?$/.exec(u.pathname);
  if (!m) return null;
  const app = m[1] ? decodeURIComponent(m[1]) : defaults.app;
  const type = m[2] ? decodeURIComponent(m[2]) : (m[1] ? 'site' : (defaults.type || 'site'));
  if (!app) return null;
  return { resource: `${u.origin}${u.pathname.replace(/\/+$/, '')}`, app, type };
}

/** The server's own site, for `/mcp` with no app in it. */
const defaultSite = () => ({
  app: process.env.DMS_APP || process.env.VITE_DMS_APP || null,
  type: process.env.DMS_TYPE || process.env.VITE_DMS_TYPE || 'site',
});

/**
 * The site a bare `/mcp` means at `base` (this server's public origin, as the connector reached it): on a
 * multi-tenant server a tenant's host is that tenant's site (publish-to-the-hub.md D6), else the server's own.
 * An unknown tenant's host names no site (`app: null`, so a 404 / invalid_target), never the hub.
 */
async function defaultSiteFor(base) {
  let host = '';
  try { host = new URL(base).host; } catch { return defaultSite(); }
  const site = await require('../routes/hostSite').siteForHost(host);
  if (site) return { app: site.app, type: site.type };
  return require('../routes/appSettings/store').multiTenant() ? { app: null, type: defaultSite().type } : defaultSite();
}

// ---- metadata ---------------------------------------------------------------------------------------------

/** RFC 8414 authorization-server metadata. */
function authorizationServerMetadata(base) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: [SCOPE],
    client_id_metadata_document_supported: true,
  };
}

/** RFC 9728 protected-resource metadata for one connector URL. */
function protectedResourceMetadata(base, site) {
  return {
    resource: site.resource,
    authorization_servers: [base],
    bearer_methods_supported: ['header'],
    scopes_supported: [SCOPE],
    resource_name: `DMS: ${site.app}${site.type && site.type !== 'site' ? ` (${site.type})` : ''}`,
  };
}

// ---- clients ----------------------------------------------------------------------------------------------

const AUTH_METHODS = new Set(['none', 'client_secret_post', 'client_secret_basic']);

/**
 * POST /oauth/register (RFC 7591). Anyone may register: a client is worth nothing until a signed-in person
 * approves it on the consent page. Returns the client's information (201).
 */
async function registerClient(db, body, { clientIp } = {}) {
  if (!underLimit('register', clientIp)) throw oauthFail('too_many_requests', 'Too many registrations. Try again later.', 429);
  const meta = body && typeof body === 'object' ? body : {};
  const uris = meta.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10) {
    throw oauthFail('invalid_redirect_uri', 'redirect_uris must list 1 to 10 URIs.');
  }
  for (const uri of uris) {
    const problem = typeof uri === 'string' && uri.length <= 2000 ? redirectUriProblem(uri) : 'is not a string';
    if (problem) throw oauthFail('invalid_redirect_uri', `Redirect URI ${String(uri).slice(0, 200)} ${problem}.`);
  }
  const method = meta.token_endpoint_auth_method || 'none';
  if (!AUTH_METHODS.has(method)) throw oauthFail('invalid_client_metadata', `token_endpoint_auth_method ${method} is not supported.`);
  const grants = meta.grant_types || ['authorization_code', 'refresh_token'];
  if (!Array.isArray(grants) || grants.some((g) => !['authorization_code', 'refresh_token'].includes(g))) {
    throw oauthFail('invalid_client_metadata', 'grant_types may be authorization_code and refresh_token.');
  }
  const responseTypes = meta.response_types || ['code'];
  if (!Array.isArray(responseTypes) || responseTypes.some((r) => r !== 'code')) {
    throw oauthFail('invalid_client_metadata', 'response_types may only be code.');
  }
  const clientName = typeof meta.client_name === 'string' ? meta.client_name.trim().slice(0, 80) : '';
  const now = Date.now();
  const clientId = `dms_${random(18)}`;
  const secret = method === 'none' ? null : random(32);
  const stored = {
    redirect_uris: uris,
    token_endpoint_auth_method: method,
    grant_types: grants,
    response_types: responseTypes,
    ...(clientName ? { client_name: clientName } : {}),
    ...(typeof meta.client_uri === 'string' ? { client_uri: meta.client_uri.slice(0, 500) } : {}),
    ...(typeof meta.scope === 'string' ? { scope: meta.scope.slice(0, 200) } : {}),
  };
  await db.query(
    `INSERT INTO oauth_clients (client_id, client_secret_hash, client_name, redirect_uris, token_endpoint_auth_method, metadata, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [clientId, secret ? sha256(secret) : null, clientName || null, JSON.stringify(uris), method, JSON.stringify(stored), now]
  );
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(now / 1000),
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    ...stored,
  };
}

// Client ID metadata documents: the client_id is an https URL serving the client's metadata as JSON. Fetched
// with a short timeout, a size cap, no redirects, and never from a private or loopback address (the server
// must not be made to reach into its own network). Kept in memory for 10 minutes.
const CIMD_TTL_MS = 10 * 60 * 1000;
const CIMD_MAX_BYTES = 64 * 1024;
const cimdCache = new Map();
let cimdFetch = (url, init) => fetch(url, init);
let cimdAllowPrivate = false;

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateAddress(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

const isMetadataDocumentId = (clientId) => {
  try { const u = new URL(clientId); return u.protocol === 'https:' && u.pathname !== '/' && !u.hash; } catch { return false; }
};

async function fetchClientMetadata(clientId) {
  const hit = cimdCache.get(clientId);
  if (hit && Date.now() - hit.at < CIMD_TTL_MS) return hit.client;
  const u = new URL(clientId);
  if (!cimdAllowPrivate) {
    const addrs = await dns.promises.lookup(u.hostname, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
      throw oauthFail('invalid_client', 'The client metadata document is not on a public address.');
    }
  }
  let res;
  try {
    res = await cimdFetch(clientId, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } });
  } catch {
    throw oauthFail('invalid_client', 'The client metadata document could not be fetched.');
  }
  if (res.status !== 200) throw oauthFail('invalid_client', `The client metadata document answered ${res.status}.`);
  const text = await res.text();
  if (text.length > CIMD_MAX_BYTES) throw oauthFail('invalid_client', 'The client metadata document is too large.');
  let doc;
  try { doc = JSON.parse(text); } catch { throw oauthFail('invalid_client', 'The client metadata document is not JSON.'); }
  if (doc.client_id !== clientId) throw oauthFail('invalid_client', 'The client metadata document names another client_id.');
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.some((r) => typeof r !== 'string' || redirectUriProblem(r))) {
    throw oauthFail('invalid_client', 'The client metadata document has no usable redirect_uris.');
  }
  const method = doc.token_endpoint_auth_method || 'none';
  // a document is public: no shared secret can come with it
  if (method !== 'none') throw oauthFail('invalid_client', 'A client named by a metadata document must use token_endpoint_auth_method none.');
  const client = {
    client_id: clientId,
    client_name: typeof doc.client_name === 'string' ? doc.client_name.trim().slice(0, 80) : u.hostname,
    redirect_uris: uris,
    token_endpoint_auth_method: 'none',
    metadata_document: true,
  };
  cimdCache.set(clientId, { at: Date.now(), client });
  return client;
}

/** A client by id: registered, or named by its metadata document. Null when unknown. */
async function getClient(db, clientId) {
  if (typeof clientId !== 'string' || !clientId || clientId.length > 2000) return null;
  if (isMetadataDocumentId(clientId)) return fetchClientMetadata(clientId);
  const { rows } = await db.query('SELECT * FROM oauth_clients WHERE client_id = $1', [clientId]);
  const row = rows[0];
  if (!row) return null;
  let uris = [];
  try { uris = JSON.parse(row.redirect_uris); } catch { /* none */ }
  return {
    client_id: row.client_id,
    client_name: row.client_name || null,
    redirect_uris: uris,
    token_endpoint_auth_method: row.token_endpoint_auth_method || 'none',
    client_secret_hash: row.client_secret_hash || null,
  };
}

/**
 * The client a token or revocation request authenticates as: client_secret_basic (Authorization header),
 * client_secret_post, or a public client's bare client_id.
 */
async function authenticateClient(db, body, authorization) {
  let clientId = body.client_id;
  let secret = body.client_secret;
  if (authorization && /^Basic /i.test(authorization)) {
    const raw = Buffer.from(authorization.slice(6).trim(), 'base64').toString('utf8');
    const i = raw.indexOf(':');
    if (i < 0) throw oauthFail('invalid_client', 'Malformed Basic credentials.', 401);
    clientId = decodeURIComponent(raw.slice(0, i));
    secret = decodeURIComponent(raw.slice(i + 1));
  }
  const client = await getClient(db, clientId);
  if (!client) throw oauthFail('invalid_client', 'Unknown client.', 401);
  if (client.token_endpoint_auth_method !== 'none') {
    if (!secret || !client.client_secret_hash || !sameSecret(sha256(secret), client.client_secret_hash)) {
      throw oauthFail('invalid_client', 'Client authentication failed.', 401);
    }
  }
  return client;
}

// ---- authorization ----------------------------------------------------------------------------------------

/**
 * GET or POST /oauth/authorize. Returns { redirect } for the browser: the consent page, or (for an error that
 * may go back to a checked redirect URI) the client's redirect URI with error parameters. Errors before the
 * redirect URI is known are thrown, to be shown to the person, never redirected.
 * @param {object} params - the query (or form) parameters
 * @param {object} ctx - { base: this server's public origin, consentUrl: (requestId) => URL, clientIp }
 */
async function authorize(db, params, { base, consentUrl, clientIp, defaults }) {
  if (!underLimit('authorize', clientIp)) throw oauthFail('too_many_requests', 'Too many sign-in requests. Try again later.', 429);
  const client = await getClient(db, params.client_id);
  if (!client) throw oauthFail('invalid_client', 'Unknown client_id.');
  let redirectUri = params.redirect_uri;
  if (redirectUri === undefined || redirectUri === '') {
    if (client.redirect_uris.length !== 1) throw oauthFail('invalid_request', 'redirect_uri is required.');
    redirectUri = client.redirect_uris[0];
  } else if (!client.redirect_uris.includes(redirectUri)) {
    // exact match only: no port relaxation, no prefix
    throw oauthFail('invalid_request', 'redirect_uri is not registered for this client.');
  }

  const back = (error, description) => {
    const u = new URL(redirectUri);
    u.searchParams.set('error', error);
    if (description) u.searchParams.set('error_description', description);
    if (params.state) u.searchParams.set('state', params.state);
    u.searchParams.set('iss', base);
    return { redirect: u.toString() };
  };
  if (params.response_type !== 'code') return back('unsupported_response_type', 'response_type must be code.');
  if (!params.code_challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(params.code_challenge)) {
    return back('invalid_request', 'A PKCE code_challenge is required.');
  }
  if (params.code_challenge_method !== 'S256') return back('invalid_request', 'code_challenge_method must be S256.');
  if (params.state && String(params.state).length > 2000) return back('invalid_request', 'state is too long.');

  // no resource (an older client): what the bare /mcp means on this host (the tenant's site, or the server's own)
  const site = siteForResource(params.resource || `${base}/mcp`, base, defaults || await defaultSiteFor(base));
  if (!site) return back('invalid_target', params.resource ? 'resource is not an MCP address on this server.' : 'resource is required on this server.');
  if (!(await q.getProjectCount(db, site.app))) return back('invalid_target', `There is no site ${site.app} here.`);

  const now = Date.now();
  await db.query('DELETE FROM oauth_codes WHERE expires_at < $1', [now]);
  const requestId = random(24);
  await db.query(
    `INSERT INTO oauth_codes (request_id, client_id, redirect_uri, code_challenge, client_state, scope, resource, project_name, site_type, status, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10, $11)`,
    [requestId, client.client_id, redirectUri, params.code_challenge, params.state || null, params.scope || SCOPE,
      site.resource, site.app, site.type, now, now + REQUEST_TTL_MS]
  );
  return { redirect: consentUrl(requestId) };
}

/** The signed-in caller and the pending request they name; shared by show, approve and deny. */
async function callerAndRequest(db, body) {
  const userData = await verifyAndGetUserData(db, body.token);
  const { rows } = await db.query('SELECT * FROM oauth_codes WHERE request_id = $1', [String(body.request || '')]);
  const row = rows[0];
  if (!row || Number(row.expires_at) < Date.now()) throw Object.assign(new Error('This sign-in request has expired. Start again from the app.'), { code: 'unknown_request' });
  if (row.status !== 'pending') throw Object.assign(new Error('This request was already answered.'), { code: 'answered' });
  if (userData.project !== row.project_name) {
    throw Object.assign(new Error(`This request is for ${row.project_name}. Sign in there to approve it.`), { code: 'wrong_project' });
  }
  if (!(await q.hasProjectAccess(db, userData.email, row.project_name))) {
    throw Object.assign(new Error(`You do not have access to ${row.project_name}.`), { code: 'wrong_project' });
  }
  return { userData, row };
}

const withParams = (uri, params) => {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  return u.toString();
};
const issuerOf = (resource) => new URL(resource).origin;

/** POST /oauth/consent/show — what the consent page shows before the person decides. */
async function consentShow(db, body) {
  const { row } = await callerAndRequest(db, body);
  const client = await getClient(db, row.client_id).catch(() => null);
  return {
    client_name: client?.client_name || new URL(row.redirect_uri).hostname,
    redirect_host: new URL(row.redirect_uri).host,
    project: row.project_name,
    site_type: row.site_type,
    resource: row.resource,
    expires_in: Math.max(0, Math.round((Number(row.expires_at) - Date.now()) / 1000)),
  };
}

/** POST /oauth/consent/approve — the person lets the client act as them; the page goes to `redirect_to`. */
async function consentApprove(db, body) {
  const { userData, row } = await callerAndRequest(db, body);
  const code = random(32);
  const now = Date.now();
  const { rowCount } = await db.query(
    `UPDATE oauth_codes SET status = 'approved', code_hash = $1, user_email = $2, session_version = $3, expires_at = $4
     WHERE request_id = $5 AND status = 'pending'`,
    [sha256(code), userData.email, Number(userData.session_version) || 0, now + CODE_TTL_MS, row.request_id]
  );
  if (!rowCount) throw Object.assign(new Error('This request was already answered.'), { code: 'answered' });
  return { redirect_to: withParams(row.redirect_uri, { code, state: row.client_state, iss: issuerOf(row.resource) }) };
}

/** POST /oauth/consent/deny — the client is told access_denied. */
async function consentDeny(db, body) {
  const { row } = await callerAndRequest(db, body);
  await db.query('DELETE FROM oauth_codes WHERE request_id = $1', [row.request_id]);
  return {
    redirect_to: withParams(row.redirect_uri, {
      error: 'access_denied', error_description: 'The user denied the request.', state: row.client_state, iss: issuerOf(row.resource),
    }),
  };
}

// ---- tokens -----------------------------------------------------------------------------------------------

const pkceMatches = (verifier, challenge) =>
  typeof verifier === 'string' && /^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
  && sameSecret(crypto.createHash('sha256').update(verifier).digest('base64url'), challenge);

/** A fresh access token and refresh token for a user on a site, unless their session moved on. */
async function issueTokens(db, { email, sessionVersion, project, siteType, resource, scope, clientId, grantId }) {
  const { rows } = await q.getUserByEmail(db, email);
  const user = rows[0];
  if (!user || (Number(user.session_version) || 0) !== (Number(sessionVersion) || 0)) {
    throw oauthFail('invalid_grant', 'The sign-in was revoked. Connect again.');
  }
  if (!(await q.hasProjectAccess(db, user.email, project))) throw oauthFail('invalid_grant', `No access to ${project}.`);
  const accessTtl = ACCESS_TTL_S();
  const accessToken = await createUserToken(user.email, user.password, project, user.session_version, accessTtl);
  const refreshToken = random(32);
  const now = Date.now();
  await db.query(
    `INSERT INTO oauth_refresh_tokens (token_hash, client_id, grant_id, user_email, project_name, site_type, resource, scope, session_version, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [sha256(refreshToken), clientId, grantId, user.email, project, siteType, resource, scope || SCOPE,
      Number(user.session_version) || 0, now, now + REFRESH_TTL_S() * 1000]
  );
  if (!isMetadataDocumentId(clientId)) {
    await db.query('UPDATE oauth_clients SET last_used_at = $1 WHERE client_id = $2', [now, clientId]);
  }
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: accessTtl,
    refresh_token: refreshToken,
    scope: scope || SCOPE,
  };
}

/**
 * POST /oauth/token: authorization_code (with the PKCE verifier) or refresh_token. A code works once; a second
 * use is refused and also revokes the refresh tokens the first one got (RFC 6749 §4.1.2). A refresh token is
 * replaced at each use, so a stolen one stops working once either party uses it.
 */
async function token(db, body, { authorization, clientIp } = {}) {
  if (!underLimit('token', clientIp)) throw oauthFail('too_many_requests', 'Too many token requests. Try again later.', 429);
  const client = await authenticateClient(db, body, authorization);
  const now = Date.now();

  if (body.grant_type === 'authorization_code') {
    if (!body.code) throw oauthFail('invalid_request', 'code is required.');
    const hash = sha256(body.code);
    const { rows } = await db.query('SELECT * FROM oauth_codes WHERE code_hash = $1', [hash]);
    const row = rows[0];
    if (!row) throw oauthFail('invalid_grant', 'Unknown or expired code.');
    if (row.used_at) {
      await db.query('DELETE FROM oauth_refresh_tokens WHERE grant_id = $1', [row.request_id]);
      throw oauthFail('invalid_grant', 'This code was already used.');
    }
    // claim it first: of two racing exchanges, one wins
    const { rowCount } = await db.query('UPDATE oauth_codes SET used_at = $1 WHERE code_hash = $2 AND used_at IS NULL', [now, hash]);
    if (!rowCount) throw oauthFail('invalid_grant', 'This code was already used.');
    if (Number(row.expires_at) < now) throw oauthFail('invalid_grant', 'The code has expired.');
    if (row.client_id !== client.client_id) throw oauthFail('invalid_grant', 'The code was issued to another client.');
    if (body.redirect_uri !== undefined && body.redirect_uri !== row.redirect_uri) {
      throw oauthFail('invalid_grant', 'redirect_uri does not match the authorization request.');
    }
    if (!pkceMatches(body.code_verifier, row.code_challenge)) throw oauthFail('invalid_grant', 'The PKCE code_verifier does not match.');
    if (body.resource !== undefined && String(body.resource).replace(/\/+$/, '') !== row.resource) {
      throw oauthFail('invalid_target', 'resource does not match the authorization request.');
    }
    const out = await issueTokens(db, {
      email: row.user_email, sessionVersion: row.session_version, project: row.project_name, siteType: row.site_type,
      resource: row.resource, scope: row.scope, clientId: client.client_id, grantId: row.request_id,
    });
    await q.logLogin(db, row.user_email, row.project_name);
    return out;
  }

  if (body.grant_type === 'refresh_token') {
    if (!body.refresh_token) throw oauthFail('invalid_request', 'refresh_token is required.');
    const hash = sha256(body.refresh_token);
    const { rows } = await db.query('SELECT * FROM oauth_refresh_tokens WHERE token_hash = $1', [hash]);
    const row = rows[0];
    if (!row || row.client_id !== client.client_id) throw oauthFail('invalid_grant', 'Unknown refresh token.');
    const { rowCount } = await db.query('DELETE FROM oauth_refresh_tokens WHERE token_hash = $1', [hash]);
    if (!rowCount) throw oauthFail('invalid_grant', 'Unknown refresh token.');
    if (Number(row.expires_at) < now) throw oauthFail('invalid_grant', 'The refresh token has expired.');
    if (body.resource !== undefined && String(body.resource).replace(/\/+$/, '') !== row.resource) {
      throw oauthFail('invalid_target', 'resource does not match the original grant.');
    }
    return issueTokens(db, {
      email: row.user_email, sessionVersion: row.session_version, project: row.project_name, siteType: row.site_type,
      resource: row.resource, scope: row.scope, clientId: client.client_id, grantId: row.grant_id,
    });
  }

  throw oauthFail('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token.');
}

/**
 * POST /oauth/revoke (RFC 7009): a refresh token is deleted. An access token is a session token and lives
 * out its hour (ACCESS_TTL_S); sign out everywhere ends it at once. Always 200 for a known client.
 */
async function revoke(db, body, { authorization } = {}) {
  const client = await authenticateClient(db, body, authorization);
  if (body.token) {
    await db.query('DELETE FROM oauth_refresh_tokens WHERE token_hash = $1 AND client_id = $2', [sha256(body.token), client.client_id]);
  }
  return {};
}

// ---- the resource server ----------------------------------------------------------------------------------

/**
 * The user an /mcp request's bearer token names, for the site it addresses. Null for a missing, bad, expired
 * or revoked token, or one for another site's project. Checked fresh each time (no cache), so signing out
 * everywhere takes effect on the next call.
 */
async function userForMcp(db, bearer, site) {
  if (!bearer) return null;
  let user;
  try { user = await verifyAndGetUserData(db, bearer); } catch { return null; }
  if (!user || user.project !== site.app) return null;
  if (!(await q.hasProjectAccess(db, user.email, site.app))) return null;
  return { email: user.email, project: user.project };
}

module.exports = {
  OAuthError,
  authorizationServerMetadata,
  protectedResourceMetadata,
  siteForResource,
  defaultSite,
  defaultSiteFor,
  redirectUriProblem,
  registerClient,
  getClient,
  authorize,
  consentShow,
  consentApprove,
  consentDeny,
  token,
  revoke,
  userForMcp,
  // for tests
  _test: {
    resetLimits,
    setMetadataFetch: (fn, { allowPrivate = false } = {}) => { cimdFetch = fn; cimdAllowPrivate = allowPrivate; cimdCache.clear(); },
    isPrivateAddress,
    pkceMatches,
    LIMITS,
  },
};
