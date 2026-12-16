/**
 * OAuth 2.1 for the remote MCP server (auth/oauth.js, mcp/index.js; planning/tasks/current/
 * agent-themes-from-chat.md P5): metadata, dynamic client registration, the authorization request and its
 * consent, PKCE, single-use codes, exact redirect URIs, refresh rotation, client ID metadata documents, and
 * revocation by session_version. Then the HTTP side: /mcp answers 401 with WWW-Authenticate, refuses query
 * tokens and foreign origins, and serves tools to a good token (when @availabs/dms-mcp is resolvable).
 * Real SQLite auth database (temp file); no DMS database is needed except for the tool call, which is
 * skipped here (the end-to-end check in the task doc covers it).
 *
 * Run: node tests/test-oauth.js
 */
const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const { join } = require('path');
const { readFileSync, mkdtempSync, rmSync } = require('fs');
const os = require('os');
const express = require('express');

const { SqliteAdapter } = require('../src/db/adapters/sqlite');
const { hashPassword, createUserToken, verifyToken } = require('../src/auth/utils/crypto');
const q = require('../src/auth/utils/queries');
const oauth = require('../src/auth/oauth');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};
const refused = async (p, error, re) => {
  let err;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, 'expected a refusal');
  if (error) assert.strictEqual(err.error || err.code, error, err.message);
  if (re) assert.match(err.message, re);
  return err;
};

const BASE = 'http://127.0.0.1:4929';
const consentUrl = (id) => `${BASE}/auth/device?request=${id}`;
const pkce = () => {
  const verifier = crypto.randomBytes(48).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};

let db, tmp;
const tokenFor = async (email, project) => {
  const u = (await q.getUserByEmail(db, email)).rows[0];
  return createUserToken(email, u.password, project, u.session_version);
};

async function setup() {
  tmp = mkdtempSync(join(os.tmpdir(), 'oauth-'));
  db = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
  // split exactly as db/index.js runSchemaScript does (comments kept), so a `;` in a comment fails here
  const sql = readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8');
  for (const stmt of sql.split(';').filter(s => s.trim())) await db.query(stmt + ';');
  for (const p of ['siteA', 'siteB']) {
    await q.createProject(db, p, 'test');
    await q.createGroup(db, `${p} Public`, null, 'test');
    await q.assignGroupToProject(db, `${p} Public`, p, 0, 'test');
  }
  await q.createUser(db, 'a@t', hashPassword('pw'));
  await q.assignUserToGroup(db, 'a@t', 'siteA Public', 'test');
}

/** A whole sign-in up to the code: register (or reuse), authorize, approve as a@t. */
async function signIn({ client, redirect = 'https://app.example/cb', resource = `${BASE}/mcp/siteA/site`, state = 'st' } = {}) {
  const c = client || await oauth.registerClient(db, { redirect_uris: [redirect], client_name: 'Test app' });
  const p = pkce();
  const { redirect: to } = await oauth.authorize(db, {
    client_id: c.client_id, redirect_uri: redirect, response_type: 'code',
    code_challenge: p.challenge, code_challenge_method: 'S256', state, resource,
  }, { base: BASE, consentUrl });
  const request = new URL(to).searchParams.get('request');
  assert.ok(request, `went to the consent page: ${to}`);
  const { redirect_to } = await oauth.consentApprove(db, { token: await tokenFor('a@t', 'siteA'), request });
  const back = new URL(redirect_to);
  return { client: c, p, code: back.searchParams.get('code'), back, request };
}
const exchange = (client, code, verifier, extra = {}) => oauth.token(db, {
  grant_type: 'authorization_code', client_id: client.client_id, code, code_verifier: verifier,
  redirect_uri: 'https://app.example/cb', ...extra,
});

async function main() {
  await setup();
  console.log('oauth: metadata');

  await t('authorization-server metadata: S256 only, code flow, registration, metadata documents', async () => {
    const m = oauth.authorizationServerMetadata(BASE);
    assert.strictEqual(m.issuer, BASE);
    assert.deepStrictEqual(m.code_challenge_methods_supported, ['S256']);
    assert.deepStrictEqual(m.response_types_supported, ['code']);
    assert.strictEqual(m.registration_endpoint, `${BASE}/oauth/register`);
    assert.strictEqual(m.client_id_metadata_document_supported, true);
  });

  await t('protected-resource metadata: one per connector URL, this server as its authorization server', async () => {
    const site = oauth.siteForResource(`${BASE}/mcp/siteA`, BASE);
    assert.deepStrictEqual(site, { resource: `${BASE}/mcp/siteA`, app: 'siteA', type: 'site' });
    const m = oauth.protectedResourceMetadata(BASE, site);
    assert.strictEqual(m.resource, `${BASE}/mcp/siteA`);
    assert.deepStrictEqual(m.authorization_servers, [BASE]);
    assert.strictEqual(oauth.siteForResource('https://elsewhere.example/mcp/siteA', BASE), null);
    assert.strictEqual(oauth.siteForResource(`${BASE}/graph`, BASE), null);
    assert.deepStrictEqual(oauth.siteForResource(`${BASE}/mcp`, BASE, { app: 'siteB', type: 'prod' }), { resource: `${BASE}/mcp`, app: 'siteB', type: 'prod' });
  });

  console.log('oauth: registration');

  await t('register: a public client gets an id and no secret; redirect URIs kept', async () => {
    const c = await oauth.registerClient(db, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude' });
    assert.match(c.client_id, /^dms_/);
    assert.strictEqual(c.client_secret, undefined);
    assert.strictEqual(c.token_endpoint_auth_method, 'none');
    const stored = await oauth.getClient(db, c.client_id);
    assert.deepStrictEqual(stored.redirect_uris, ['https://claude.ai/api/mcp/auth_callback']);
  });

  await t('register: http only to loopback, no fragments, no other schemes', async () => {
    await oauth.registerClient(db, { redirect_uris: ['http://127.0.0.1:33418/callback', 'http://localhost/cb'] });
    await refused(oauth.registerClient(db, { redirect_uris: ['http://evil.example/cb'] }), 'invalid_redirect_uri');
    await refused(oauth.registerClient(db, { redirect_uris: ['https://a.example/cb#x'] }), 'invalid_redirect_uri');
    await refused(oauth.registerClient(db, { redirect_uris: ['javascript:alert(1)'] }), 'invalid_redirect_uri');
    await refused(oauth.registerClient(db, { redirect_uris: [] }), 'invalid_redirect_uri');
    await refused(oauth.registerClient(db, { redirect_uris: ['https://a.example/cb'], token_endpoint_auth_method: 'private_key_jwt' }), 'invalid_client_metadata');
  });

  await t('register: limited per IP', async () => {
    oauth._test.resetLimits();
    let limited = null;
    for (let i = 0; i < 25 && !limited; i++) {
      try { await oauth.registerClient(db, { redirect_uris: ['https://a.example/cb'] }, { clientIp: '9.9.9.9' }); }
      catch (e) { limited = e; }
    }
    assert.ok(limited && limited.status === 429, 'the 21st registration is refused');
    oauth._test.resetLimits();
  });

  console.log('oauth: authorization');

  await t('authorize → consent → code → tokens; the access token is a session token for the site', async () => {
    const { client, p, code, back } = await signIn();
    assert.strictEqual(back.origin + back.pathname, 'https://app.example/cb');
    assert.strictEqual(back.searchParams.get('state'), 'st');
    assert.strictEqual(back.searchParams.get('iss'), BASE);
    const out = await exchange(client, code, p.verifier, { resource: `${BASE}/mcp/siteA/site` });
    assert.strictEqual(out.token_type, 'Bearer');
    assert.strictEqual(out.expires_in, 3600);
    assert.ok(out.refresh_token);
    const decoded = await verifyToken(out.access_token);
    assert.strictEqual(decoded.email, 'a@t');
    assert.strictEqual(decoded.project, 'siteA');
    assert.ok(decoded.exp - decoded.iat === 3600);
    const site = oauth.siteForResource(`${BASE}/mcp/siteA/site`, BASE);
    assert.deepStrictEqual(await oauth.userForMcp(db, out.access_token, site), { email: 'a@t', project: 'siteA' });
    // a token for siteA is refused at another site's address
    assert.strictEqual(await oauth.userForMcp(db, out.access_token, oauth.siteForResource(`${BASE}/mcp/siteB`, BASE)), null);
  });

  await t('consent: shows the client, the site and where it returns; another project\'s sign-in is refused', async () => {
    const c = await oauth.registerClient(db, { redirect_uris: ['https://app.example/cb'], client_name: 'Chat' });
    const p = pkce();
    const { redirect } = await oauth.authorize(db, { client_id: c.client_id, response_type: 'code', code_challenge: p.challenge, code_challenge_method: 'S256', resource: `${BASE}/mcp/siteA` }, { base: BASE, consentUrl });
    const request = new URL(redirect).searchParams.get('request');
    const shown = await oauth.consentShow(db, { token: await tokenFor('a@t', 'siteA'), request });
    assert.strictEqual(shown.client_name, 'Chat');
    assert.strictEqual(shown.project, 'siteA');
    assert.strictEqual(shown.redirect_host, 'app.example');
    await refused(oauth.consentShow(db, { token: await tokenFor('a@t', 'siteB'), request }), 'wrong_project');
    await refused(oauth.consentShow(db, { token: 'not-a-token', request }), null, /token|Invalid/i);
  });

  await t('deny: back to the client with access_denied and the state', async () => {
    const c = await oauth.registerClient(db, { redirect_uris: ['https://app.example/cb'] });
    const p = pkce();
    const { redirect } = await oauth.authorize(db, { client_id: c.client_id, response_type: 'code', code_challenge: p.challenge, code_challenge_method: 'S256', state: 'xyz', resource: `${BASE}/mcp/siteA` }, { base: BASE, consentUrl });
    const request = new URL(redirect).searchParams.get('request');
    const { redirect_to } = await oauth.consentDeny(db, { token: await tokenFor('a@t', 'siteA'), request });
    const u = new URL(redirect_to);
    assert.strictEqual(u.searchParams.get('error'), 'access_denied');
    assert.strictEqual(u.searchParams.get('state'), 'xyz');
    await refused(oauth.consentApprove(db, { token: await tokenFor('a@t', 'siteA'), request }), 'unknown_request');
  });

  await t('redirect URI: exact match only (no other port, no other path), else no redirect at all', async () => {
    const c = await oauth.registerClient(db, { redirect_uris: ['http://127.0.0.1:33418/callback'] });
    const p = pkce();
    const base = { client_id: c.client_id, response_type: 'code', code_challenge: p.challenge, code_challenge_method: 'S256', resource: `${BASE}/mcp/siteA` };
    await refused(oauth.authorize(db, { ...base, redirect_uri: 'http://127.0.0.1:9999/callback' }, { base: BASE, consentUrl }), 'invalid_request', /not registered/);
    await refused(oauth.authorize(db, { ...base, redirect_uri: 'http://127.0.0.1:33418/callback/x' }, { base: BASE, consentUrl }), 'invalid_request');
    await refused(oauth.authorize(db, { ...base, client_id: 'dms_nope' }, { base: BASE, consentUrl }), 'invalid_client');
    // the one registered URI is used when none is sent
    const ok = await oauth.authorize(db, base, { base: BASE, consentUrl });
    assert.match(ok.redirect, /\/auth\/device\?request=/);
  });

  await t('PKCE: required, S256 only; a wrong verifier gets no token', async () => {
    const c = await oauth.registerClient(db, { redirect_uris: ['https://app.example/cb'] });
    const p = pkce();
    const base = { client_id: c.client_id, redirect_uri: 'https://app.example/cb', response_type: 'code', resource: `${BASE}/mcp/siteA` };
    const noChallenge = await oauth.authorize(db, base, { base: BASE, consentUrl });
    assert.strictEqual(new URL(noChallenge.redirect).searchParams.get('error'), 'invalid_request');
    const plain = await oauth.authorize(db, { ...base, code_challenge: p.challenge, code_challenge_method: 'plain' }, { base: BASE, consentUrl });
    assert.match(new URL(plain.redirect).searchParams.get('error_description'), /S256/);
    const { client, code } = await signIn({ client: c });
    await refused(exchange(client, code, pkce().verifier), 'invalid_grant', /verifier/);
    await refused(exchange(client, (await signIn({ client: c })).code, undefined), 'invalid_grant', /verifier/);
  });

  await t('a code works once; reusing it is refused and revokes the refresh token it gave', async () => {
    const { client, p, code } = await signIn();
    const first = await exchange(client, code, p.verifier);
    await refused(exchange(client, code, p.verifier), 'invalid_grant', /already used/);
    await refused(oauth.token(db, { grant_type: 'refresh_token', client_id: client.client_id, refresh_token: first.refresh_token }), 'invalid_grant');
  });

  await t('a code is bound to its client, redirect URI and resource', async () => {
    const a = await signIn();
    const other = await oauth.registerClient(db, { redirect_uris: ['https://app.example/cb'] });
    await refused(exchange(other, a.code, a.p.verifier), 'invalid_grant', /another client/);
    const b = await signIn();
    await refused(exchange(b.client, b.code, b.p.verifier, { redirect_uri: 'https://app.example/other' }), 'invalid_grant', /redirect_uri/);
    const c = await signIn();
    await refused(exchange(c.client, c.code, c.p.verifier, { resource: `${BASE}/mcp/siteB` }), 'invalid_target');
  });

  await t('an expired code gets no token', async () => {
    const { client, p, code, request } = await signIn();
    await db.query('UPDATE oauth_codes SET expires_at = $1 WHERE request_id = $2', [Date.now() - 1, request]);
    await refused(exchange(client, code, p.verifier), 'invalid_grant', /expired/);
  });

  await t('resource: another server\'s or an unknown site is refused back to the client', async () => {
    const c = await oauth.registerClient(db, { redirect_uris: ['https://app.example/cb'] });
    const p = pkce();
    const base = { client_id: c.client_id, response_type: 'code', code_challenge: p.challenge, code_challenge_method: 'S256' };
    const foreign = await oauth.authorize(db, { ...base, resource: 'https://other.example/mcp/siteA' }, { base: BASE, consentUrl });
    assert.strictEqual(new URL(foreign.redirect).searchParams.get('error'), 'invalid_target');
    const unknown = await oauth.authorize(db, { ...base, resource: `${BASE}/mcp/nosuchsite` }, { base: BASE, consentUrl });
    assert.strictEqual(new URL(unknown.redirect).searchParams.get('error'), 'invalid_target');
    // the bare /mcp is the server's own site (DMS_APP), with or without a resource parameter
    const saved = process.env.DMS_APP;
    process.env.DMS_APP = 'siteA';
    try {
      for (const resource of [`${BASE}/mcp`, undefined]) {
        const own = await oauth.authorize(db, { ...base, ...(resource ? { resource } : {}) }, { base: BASE, consentUrl });
        assert.match(own.redirect, /\/auth\/device\?request=/, `${resource}: ${own.redirect}`);
      }
    } finally { if (saved === undefined) delete process.env.DMS_APP; else process.env.DMS_APP = saved; }
  });

  await t('confidential client: the secret is checked (post and basic)', async () => {
    const c = await oauth.registerClient(db, { redirect_uris: ['https://app.example/cb'], token_endpoint_auth_method: 'client_secret_post' });
    assert.ok(c.client_secret);
    const { code, p } = await signIn({ client: c });
    await refused(exchange(c, code, p.verifier, { client_secret: 'wrong' }), 'invalid_client');
    const s2 = await signIn({ client: c });
    const basic = 'Basic ' + Buffer.from(`${c.client_id}:${c.client_secret}`).toString('base64');
    const out = await oauth.token(db, { grant_type: 'authorization_code', code: s2.code, code_verifier: s2.p.verifier }, { authorization: basic });
    assert.ok(out.access_token);
  });

  console.log('oauth: refresh and revocation');

  await t('refresh: a new pair each time; the old refresh token stops working', async () => {
    const { client, p, code } = await signIn();
    const first = await exchange(client, code, p.verifier);
    const second = await oauth.token(db, { grant_type: 'refresh_token', client_id: client.client_id, refresh_token: first.refresh_token });
    assert.ok(second.access_token && second.refresh_token !== first.refresh_token);
    await refused(oauth.token(db, { grant_type: 'refresh_token', client_id: client.client_id, refresh_token: first.refresh_token }), 'invalid_grant');
    // revoke the new one: gone too
    await oauth.revoke(db, { client_id: client.client_id, token: second.refresh_token });
    await refused(oauth.token(db, { grant_type: 'refresh_token', client_id: client.client_id, refresh_token: second.refresh_token }), 'invalid_grant');
  });

  await t('signing out everywhere (session_version) kills the access token and the refresh token', async () => {
    const { client, p, code } = await signIn();
    const out = await exchange(client, code, p.verifier);
    const site = oauth.siteForResource(`${BASE}/mcp/siteA/site`, BASE);
    assert.ok(await oauth.userForMcp(db, out.access_token, site));
    await q.bumpSessionVersion(db, 'a@t');
    assert.strictEqual(await oauth.userForMcp(db, out.access_token, site), null);
    await refused(oauth.token(db, { grant_type: 'refresh_token', client_id: client.client_id, refresh_token: out.refresh_token }), 'invalid_grant', /revoked/);
  });

  await t('approved, then signed out everywhere before the exchange: no token', async () => {
    const { client, p, code } = await signIn();
    await q.bumpSessionVersion(db, 'a@t');
    await refused(exchange(client, code, p.verifier), 'invalid_grant', /revoked/);
  });

  console.log('oauth: client ID metadata documents');

  await t('a metadata document URL is a client: fetched, checked, used', async () => {
    const id = 'https://client.example/oauth/metadata.json';
    oauth._test.setMetadataFetch(async (url) => {
      assert.strictEqual(url, id);
      return { status: 200, text: async () => JSON.stringify({ client_id: id, client_name: 'Doc client', redirect_uris: ['https://client.example/cb'] }) };
    }, { allowPrivate: true });
    const c = await oauth.getClient(db, id);
    assert.strictEqual(c.client_name, 'Doc client');
    const { code, p } = await signIn({ client: c, redirect: 'https://client.example/cb' });
    const out = await oauth.token(db, { grant_type: 'authorization_code', client_id: id, code, code_verifier: p.verifier, redirect_uri: 'https://client.example/cb' });
    assert.ok(out.access_token);
  });

  await t('a metadata document naming another client_id, or asking for a secret, is refused', async () => {
    const id = 'https://client2.example/m.json';
    oauth._test.setMetadataFetch(async () => ({ status: 200, text: async () => JSON.stringify({ client_id: 'https://x.example/m.json', redirect_uris: ['https://x.example/cb'] }) }), { allowPrivate: true });
    await refused(oauth.getClient(db, id), 'invalid_client', /another client_id/);
    oauth._test.setMetadataFetch(async () => ({ status: 200, text: async () => JSON.stringify({ client_id: id, redirect_uris: ['https://x.example/cb'], token_endpoint_auth_method: 'client_secret_basic' }) }), { allowPrivate: true });
    await refused(oauth.getClient(db, id), 'invalid_client', /none/);
  });

  await t('a metadata document on a private address is never fetched', async () => {
    let fetched = false;
    oauth._test.setMetadataFetch(async () => { fetched = true; return { status: 200, text: async () => '{}' }; });
    await refused(oauth.getClient(db, 'https://127.0.0.1/m.json'), 'invalid_client', /public address/);
    await refused(oauth.getClient(db, 'https://localhost/m.json'), 'invalid_client', /public address/);
    assert.strictEqual(fetched, false);
    assert.ok(oauth._test.isPrivateAddress('10.1.2.3') && oauth._test.isPrivateAddress('::1') && !oauth._test.isPrivateAddress('8.8.8.8'));
  });

  // ---- a tenant's host (publish-to-the-hub.md D6) ------------------------------------------------------------
  // A multi-tenant server whose hub is siteA, with one tenant: `tb` → app siteB. The tenant map is stubbed (the
  // real one reads the hub's rows); appForHost, siteForHost and defaultSiteFor run as they are.
  console.log('oauth: a tenant\'s host (D6)');
  const domainsStore = require('../src/routes/domains/store');
  const realTenantBySubdomain = domainsStore.tenantBySubdomain;
  const asHub = () => {
    Object.assign(process.env, { DMS_MULTI_TENANT: '1', DMS_ROOT_DOMAIN: 'localhost', DMS_APP: 'siteA', DMS_TYPE: 'site' });
    domainsStore.tenantBySubdomain = async (sub) => (sub === 'tb' ? { id: 1, data: { subdomain: 'tb', app: 'siteB' } } : null);
  };
  const notHub = () => {
    for (const k of ['DMS_MULTI_TENANT', 'DMS_ROOT_DOMAIN', 'DMS_APP', 'DMS_TYPE']) delete process.env[k];
    domainsStore.tenantBySubdomain = realTenantBySubdomain;
  };
  await q.createUser(db, 'b@t', hashPassword('pw'));
  await q.assignUserToGroup(db, 'b@t', 'siteB Public', 'test');

  await t('bare /mcp on a tenant\'s host means the tenant\'s site; on the hub\'s own host, the hub; an unknown tenant, none', async () => {
    asHub();
    try {
      assert.deepStrictEqual(await oauth.defaultSiteFor('http://tb.localhost:4929'), { app: 'siteB', type: 'site' });
      assert.deepStrictEqual(await oauth.defaultSiteFor('http://localhost:4929'), { app: 'siteA', type: 'site' });
      assert.strictEqual((await oauth.defaultSiteFor('http://nobody.localhost:4929')).app, null);
      // a host outside the root domain is the hub's own, as the site pages read it
      assert.deepStrictEqual(await oauth.defaultSiteFor('http://127.0.0.1:4929'), { app: 'siteA', type: 'site' });
    } finally { notHub(); }
    // a single-site server: the bare /mcp is DMS_APP, whatever the host
    process.env.DMS_APP = 'siteA';
    try { assert.deepStrictEqual(await oauth.defaultSiteFor('http://tb.localhost:4929'), { app: 'siteA', type: 'site' }); }
    finally { delete process.env.DMS_APP; }
  });

  await t('authorize with no resource on a tenant\'s host: the consent is for the tenant\'s project, and the token works only there', async () => {
    asHub();
    try {
      const base = 'http://tb.localhost:4929';
      const c = await oauth.registerClient(db, { redirect_uris: ['https://app.example/cb'], client_name: 'Tenant chat' });
      const p = pkce();
      const { redirect } = await oauth.authorize(db, { client_id: c.client_id, response_type: 'code', code_challenge: p.challenge, code_challenge_method: 'S256' },
        { base, consentUrl: (id) => `${base}/auth/device?request=${id}` });
      const request = new URL(redirect).searchParams.get('request');
      assert.ok(request, redirect);
      const shown = await oauth.consentShow(db, { token: await tokenFor('b@t', 'siteB'), request });
      assert.strictEqual(shown.project, 'siteB');
      assert.strictEqual(shown.resource, `${base}/mcp`);
      // the hub's own sign-in can't approve the tenant's request
      await refused(oauth.consentShow(db, { token: await tokenFor('a@t', 'siteA'), request }), 'wrong_project');
      const { redirect_to } = await oauth.consentApprove(db, { token: await tokenFor('b@t', 'siteB'), request });
      const code = new URL(redirect_to).searchParams.get('code');
      const out = await exchange(c, code, p.verifier, { resource: `${base}/mcp` });
      assert.strictEqual((await verifyToken(out.access_token)).project, 'siteB');
      const site = oauth.siteForResource(`${base}/mcp`, base, await oauth.defaultSiteFor(base));
      assert.deepStrictEqual(await oauth.userForMcp(db, out.access_token, site), { email: 'b@t', project: 'siteB' });
      // the same token at the hub's own bare /mcp is refused
      const hubSite = oauth.siteForResource('http://localhost:4929/mcp', 'http://localhost:4929', await oauth.defaultSiteFor('http://localhost:4929'));
      assert.strictEqual(hubSite.app, 'siteA');
      assert.strictEqual(await oauth.userForMcp(db, out.access_token, hubSite), null);
    } finally { notHub(); }
  });

  // ---- HTTP ------------------------------------------------------------------------------------------------
  const { mountMcp, findMcpHttp } = require('../src/mcp');
  if (!findMcpHttp()) {
    console.log('  - HTTP checks skipped: @availabs/dms-mcp is not resolvable here');
    return;
  }
  console.log('oauth: HTTP (/mcp and the endpoints)');
  const app = express();
  app.set('trust proxy', true);
  mountMcp(app, { getDb: () => db, port: 1 });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    await t('/mcp without a token: 401 with WWW-Authenticate naming the protected-resource metadata', async () => {
      const res = await fetch(`${url}/mcp/siteA/site`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.strictEqual(res.status, 401);
      const h = res.headers.get('www-authenticate');
      assert.match(h, /^Bearer /);
      assert.ok(h.includes(`resource_metadata="${url}/.well-known/oauth-protected-resource/mcp/siteA/site"`), h);
      const meta = await (await fetch(`${url}/.well-known/oauth-protected-resource/mcp/siteA/site`)).json();
      assert.strictEqual(meta.resource, `${url}/mcp/siteA/site`);
      const as = await (await fetch(`${url}/.well-known/oauth-authorization-server`)).json();
      assert.strictEqual(as.issuer, url);
    });

    await t('/mcp with a bad or revoked token: 401 invalid_token; a token in the URL is refused', async () => {
      const res = await fetch(`${url}/mcp/siteA`, { method: 'POST', headers: { authorization: 'Bearer nope', 'content-type': 'application/json' }, body: '{}' });
      assert.strictEqual(res.status, 401);
      assert.match(res.headers.get('www-authenticate'), /error="invalid_token"/);
      const q2 = await fetch(`${url}/mcp/siteA?access_token=x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.strictEqual(q2.status, 400);
    });

    await t('/mcp from a foreign browser origin: 403; the OAuth endpoints answer CORS preflights', async () => {
      const res = await fetch(`${url}/mcp/siteA`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
      assert.strictEqual(res.status, 403);
      const pre = await fetch(`${url}/oauth/token`, { method: 'OPTIONS', headers: { origin: 'https://claude.ai' } });
      assert.strictEqual(pre.status, 204);
      assert.strictEqual(pre.headers.get('access-control-allow-origin'), '*');
    });

    await t('register and token over HTTP: 201, and a form-encoded token request with a bad code is invalid_grant', async () => {
      const reg = await fetch(`${url}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://127.0.0.1:4928/cb'], client_name: 'x' }) });
      assert.strictEqual(reg.status, 201);
      const c = await reg.json();
      const tok = await fetch(`${url}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', client_id: c.client_id, code: 'x', code_verifier: 'y' }) });
      assert.strictEqual(tok.status, 400);
      assert.strictEqual((await tok.json()).error, 'invalid_grant');
    });

    await t('/mcp with a good token: the MCP handshake and the remote tool list (no stdio-only tools)', async () => {
      const fresh = await tokenFor('a@t', 'siteA');
      const headers = { authorization: `Bearer ${fresh}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
      const init = await fetch(`${url}/mcp/siteA`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } }) });
      assert.strictEqual(init.status, 200, await init.clone().text());
      assert.strictEqual((await init.json()).result.serverInfo.name, 'dms');
      const list = await fetch(`${url}/mcp/siteA`, { method: 'POST', headers: { ...headers, 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) });
      const names = (await list.json()).result.tools.map((x) => x.name);
      assert.ok(names.includes('site_tree') && names.includes('static_app_write_file'), names.join(','));
      for (const n of ['dms_login', 'dms_login_status', 'dms_logout', 'static_app_push_dir']) assert.ok(!names.includes(n), `${n} is not offered remotely`);
      const get = await fetch(`${url}/mcp/siteA`, { headers });
      assert.strictEqual(get.status, 405);
    });

    await t('a tenant\'s host over HTTP: the protected-resource metadata, the 401 and the tools are the tenant\'s (D6)', async () => {
      asHub();
      try {
        const port = server.address().port;
        const tenantHost = `tb.localhost:${port}`;
        const fwd = { 'x-forwarded-host': tenantHost };
        const meta = await (await fetch(`${url}/.well-known/oauth-protected-resource/mcp`, { headers: fwd })).json();
        assert.strictEqual(meta.resource, `http://${tenantHost}/mcp`);
        assert.strictEqual(meta.resource_name, 'DMS: siteB');
        assert.deepStrictEqual(meta.authorization_servers, [`http://${tenantHost}`]);
        const hubMeta = await (await fetch(`${url}/.well-known/oauth-protected-resource/mcp`, { headers: { 'x-forwarded-host': `localhost:${port}` } })).json();
        assert.strictEqual(hubMeta.resource_name, 'DMS: siteA');
        // an unknown tenant's host names no site
        const none = await fetch(`${url}/mcp`, { method: 'POST', headers: { 'x-forwarded-host': `nobody.localhost:${port}`, 'content-type': 'application/json' }, body: '{}' });
        assert.strictEqual(none.status, 404);
        const headers = (tok) => ({ ...fwd, authorization: `Bearer ${tok}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' });
        // the hub's token is for another site here
        const wrong = await fetch(`${url}/mcp`, { method: 'POST', headers: headers(await tokenFor('a@t', 'siteA')), body: '{}' });
        assert.strictEqual(wrong.status, 401);
        assert.ok(wrong.headers.get('www-authenticate').includes(`resource_metadata="http://${tenantHost}/.well-known/oauth-protected-resource/mcp"`));
        // the tenant's token: the tools work on the tenant's site (dms_whoami names it; the API host here is a dead port)
        const tok = await tokenFor('b@t', 'siteB');
        const who = await fetch(`${url}/mcp`, { method: 'POST', headers: headers(tok), body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'dms_whoami', arguments: {} } }) });
        assert.strictEqual(who.status, 200, await who.clone().text());
        const text = (await who.json()).result.content[0].text;
        assert.strictEqual(JSON.parse(text).app, 'siteB', text);
        const list = await fetch(`${url}/mcp`, { method: 'POST', headers: headers(tok), body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' }) });
        const names = (await list.json()).result.tools.map((x) => x.name);
        for (const n of ['static_app_publish', 'static_app_releases', 'static_app_rollback', 'static_app_preview', 'hub_signup_link']) assert.ok(names.includes(n), `${n} is offered remotely`);
      } finally { notHub(); }
    });
  } finally {
    server.close();
  }
}

main()
  .catch((e) => { fail++; console.error(e); })
  .finally(() => {
    try { db?.close?.(); } catch {}
    try { rmSync(tmp, { recursive: true, force: true }); } catch {}
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  });
