// Files into a design system or a theme draft (agent-design-systems-full-method.md, P7): upload_link, file_import,
// file_copy over the MCP tools (remote mode, as dms-server's /mcp runs them), against a throwaway dms-server
// (the sibling package) under enforce with its own temp SQLite databases. Nothing reaches the internet: the
// imports tried here are refused by the server's address guard before any connection.
// Port: DMS_TEST_FILES_PORT (4976) and the content origin on the next one. Run: npm test (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createDmsMcpServer } from '../src/server.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = resolve(__dirname, '..', '..', 'dms-server');
const PORT = Number(process.env.DMS_TEST_FILES_PORT || 4976);
const HUB = `http://localhost:${PORT}`;
const TENANT = `http://acme.localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const WOFF2 = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 3)]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#7a3b1d"/></svg>';

let server, tmp, log = '';
const post = async (path, body, token) => {
  const r = await fetch(`${HUB}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: HUB, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

async function start() {
  tmp = mkdtempSync(join(tmpdir(), 'dms-mcp-files-'));
  writeFileSync(join(tmp, 'f-dms.config.json'), JSON.stringify({ type: 'sqlite', role: 'dms', filename: join(tmp, 'dms.sqlite') }));
  writeFileSync(join(tmp, 'f-auth.config.json'), JSON.stringify({ type: 'sqlite', role: 'auth', filename: join(tmp, 'auth.sqlite') }));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(DMS_|VITE_DMS_|SMTP_)/.test(k)) delete env[k];
  Object.assign(env, {
    DMS_DB_CONFIG_DIRS: tmp, DMS_DB_ENV: 'f-dms', DMS_AUTH_DB_ENV: 'f-auth', PORT: String(PORT),
    DMS_MULTI_TENANT: '1', DMS_ROOT_DOMAIN: 'localhost', DMS_APP: 'hub', DMS_TYPE: 'prod', DMS_AUTH_MODE: 'enforce',
    DMS_APP_CONTENT_PORT: String(PORT + 1), DMS_TENANT_BACKUP_DIR: join(tmp, 'backups'),
    JWT_SECRET: 'dms-mcp-files-test-secret', DMS_MCP_HTTP: '0',
  });
  server = spawn('node', [join(SERVER_DIR, 'src', 'index.js')], { cwd: SERVER_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${HUB}/_dms/site`)).status < 500) return; } catch { /* not yet */ }
    await sleep(500);
  }
  throw new Error(`server did not start:\n${log.slice(-3000)}`);
}

async function mcpAs(token) {
  const s = createDmsMcpServer({ getConfig: () => ({ host: `http://127.0.0.1:${PORT}`, publicHost: TENANT, app: 'acme', type: 'prod', authToken: token, via: 'agent' }), remote: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await s.connect(a);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
  return async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content?.[0]?.text || '';
    let json = null; try { json = JSON.parse(text); } catch { /* text */ }
    return { isError: !!r.isError, text, json };
  };
}

test('upload_link, file_import and file_copy against a real server', { timeout: 180000 }, async (t) => {
  await start();
  try {
    const setup = await post('/init/setup', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' });
    const hubToken = setup.body?.user?.token || (await post('/login', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' })).body?.user?.token;
    assert.ok(hubToken, JSON.stringify(setup.body));
    const { createFalcorClient } = await import('@availabs/dms-cli/src/client.js');
    await createFalcorClient(HUB, hubToken).call(['dms', 'data', 'create'], ['hub', 'prod:site', {
      site_name: 'Hub', patterns: [], tenants: [], authPermissions: { groups: { 'hub Admin': ['*'], public: [] }, users: {} },
    }]);
    const acme = await post('/tenants/signup', { name: 'Acme', subdomain: 'acme', email: 'acme@test.example', password: 'acme-password-1' });
    const token = acme.body?.user?.token;
    assert.ok(token, JSON.stringify(acme.body));
    const bolt = await post('/tenants/signup', { name: 'Bolt', subdomain: 'bolt', email: 'bolt@test.example', password: 'bolt-password-1' });
    const call = await mcpAs(token);
    const stranger = await mcpAs(bolt.body.user.token);

    assert.ok(!(await call('static_app_create', { name: 'Design' })).isError);
    const drafted = await call('theme_draft_write', { name: 'acme', theme: { layout: { wrapper: 'p-4' } } });
    assert.ok(!drafted.isError, drafted.text);

    let link;
    await t.test('upload_link: a page on the site for the person, refused to someone without rights', async () => {
      const r = await call('upload_link', { into: { app: 'design' }, note: 'Your logo' });
      assert.ok(!r.isError, r.text);
      assert.match(r.json.url, new RegExp(`^${TENANT}/auth/upload\\?link=`));
      assert.match(r.json.tell_the_user, /signed in/);
      assert.match(r.json.then, /static_app_list_files/);
      link = decodeURIComponent(new URL(r.json.url).searchParams.get('link'));
      const d = await call('upload_link', { into: { theme_draft: 'acme' } });
      assert.ok(!d.isError, d.text);
      assert.match(d.json.then, /theme_draft_read/);
      const no = await stranger('upload_link', { into: { app: 'design' } });
      assert.ok(no.isError, 'a stranger got a link');
      assert.ok((await call('upload_link', { into: {} })).isError);
    });

    await t.test('the page\'s upload (as the person, with their session) arrives; static_app_list_files shows it', async () => {
      const up = (bytes, name, tok = token) => fetch(`${HUB}/_dms/files/uploads/${encodeURIComponent(link)}?name=${encodeURIComponent(name)}`, {
        method: 'POST', headers: { Authorization: tok, 'Content-Type': 'application/octet-stream', Origin: HUB }, body: bytes,
      });
      const r = await up(Buffer.from(SVG), 'Rye Mark.svg');
      assert.equal(r.status, 200, await r.clone().text());
      assert.equal((await up(PNG, 'x.png', bolt.body.user.token)).status, 403, 'another account');
      assert.equal((await up(Buffer.from('<html><script>1</script>'), 'x.png')).status, 400);
      const list = await call('static_app_list_files', { app: 'design' });
      assert.ok(list.json.some((f) => f.path === 'images/rye-mark.svg' && f.mime === 'image/svg+xml'), list.text);
      // the content origin serves it as a drawing that can't run anything
      const served = await fetch(`http://127.0.0.1:${PORT + 1}/_app/acme/design/images/rye-mark.svg`);
      assert.equal(served.status, 200);
      assert.match(served.headers.get('content-security-policy'), /sandbox/);
    });

    await t.test('file_copy: app → draft and draft → app; a theme names the file "./<path>"', async () => {
      assert.ok(!(await call('static_app_write_file', { app: 'design', path: 'fonts/brand.woff2', content: WOFF2.toString('base64'), encoding: 'base64' })).isError);
      const r = await call('file_copy', { from: { app: 'design' }, to: { theme_draft: 'acme' }, paths: ['images/rye-mark.svg', 'fonts/'] });
      assert.ok(!r.isError, r.text);
      assert.deepEqual(r.json.copied.sort(), ['fonts/brand.woff2', 'images/rye-mark.svg']);
      const d = await call('theme_draft_read', { name: 'acme' });
      assert.deepEqual(d.json.files.map((f) => f.path).sort(), ['fonts/brand.woff2', 'images/rye-mark.svg']);
      const logo = await call('theme_draft_write', { name: 'acme', theme: { layout: { wrapper: 'p-4' }, logo: { img: './images/rye-mark.svg' } } });
      assert.ok(!logo.isError && logo.json.publish_blockers.length === 0, logo.text);
      assert.ok(!(await call('theme_draft_write', { name: 'acme', files: { 'images/back.png': PNG.toString('base64') } })).isError);
      const back = await call('file_copy', { from: { theme_draft: 'acme' }, to: { app: 'design' }, paths: ['images/back.png'] });
      assert.ok(!back.isError, back.text);
      assert.ok((await call('static_app_list_files', { app: 'design' })).json.some((f) => f.path === 'images/back.png'));
      const missing = await call('file_copy', { from: { app: 'design' }, to: { theme_draft: 'acme' }, paths: ['nope.png'] });
      assert.ok(missing.isError && /Not in/.test(missing.text), missing.text);
      const html = await call('file_copy', { from: { app: 'design' }, to: { theme_draft: 'acme' }, paths: ['index.html'] });
      assert.ok(html.isError, 'a page copied into a draft');
    });

    await t.test('file_import: private, loopback and metadata addresses refused by the server; http refused', async () => {
      for (const url of ['https://127.0.0.1/logo.png', 'https://169.254.169.254/latest/meta-data/', 'https://[::1]/x.png', 'https://10.0.0.8/f.woff2']) {
        const r = await call('file_import', { url, into: { app: 'design' } });
        assert.ok(r.isError && /private or local address/.test(r.text), `${url}: ${r.text}`);
      }
      const r = await call('file_import', { url: 'http://example.org/x.png', into: { app: 'design' } });
      assert.ok(r.isError && /https/.test(r.text), r.text);
      const s = await stranger('file_import', { url: 'https://127.0.0.1/x.png', into: { app: 'design' } });
      assert.ok(s.isError);
    });
  } finally {
    server.kill('SIGTERM');
    await sleep(300);
    rmSync(tmp, { recursive: true, force: true });
  }
});
