/**
 * Publishing from the CLI (src/commands/publish.js; library task publish-to-the-hub.md P4), against a throwaway
 * multi-tenant dms-server under DMS_AUTH_MODE=enforce with its own temp SQLite databases:
 *
 *   - a tenant made by POST /tenants/signup; `dms signup` prints the hub's sign-up page
 *   - `dms login --host <tenant address>` with no --app: the app is the tenant's (GET /_dms/site), and the session
 *     is bound to it; `dms whoami` then needs no --app either
 *   - `dms publish`: creates the app, pushes, v1 served signed out; a change and a deleted file, v2 (pruned);
 *     `dms releases`; `dms rollback 1`; `dms preview`
 *   - a folder with a file that can't be pushed: nothing is written and nothing is published
 *   - the server restarted with mail set up: the unverified tenant's publish is held, with the message
 *
 * Ports: DMS_TEST_PUBLISH_PORT (4972) and the content origin on the next one.
 * Run: node test/publish.js
 */
import { spawn, execFileSync } from 'child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, unlinkSync, readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_BIN = resolve(__dirname, '..', 'bin', 'dms.js');
const SERVER_DIR = process.env.DMS_TEST_SERVER_DIR ? resolve(process.env.DMS_TEST_SERVER_DIR) : resolve(__dirname, '..', '..', 'dms-server');
const PORT = Number(process.env.DMS_TEST_PUBLISH_PORT || 4972);
const CONTENT_PORT = PORT + 1;
const HUB = `http://localhost:${PORT}`;
const TENANT = `http://acme.localhost:${PORT}`;

const tmp = mkdtempSync(join(process.env.DMS_TEST_TMP || tmpdir(), 'dms-cli-publish-'));
const SESSION = join(tmp, 'session.json');
const WORK = join(tmp, 'work');   // the CLI's working folder: no .dmsrc above it
mkdirSync(WORK, { recursive: true });
writeFileSync(join(tmp, 'pub-dms.config.json'), JSON.stringify({ type: 'sqlite', role: 'dms', filename: join(tmp, 'dms.sqlite') }));
writeFileSync(join(tmp, 'pub-auth.config.json'), JSON.stringify({ type: 'sqlite', role: 'auth', filename: join(tmp, 'auth.sqlite') }));

let passed = 0, failed = 0;
const t = async (name, fn) => {
  try { await fn(); passed++; console.log(`    ✓ ${name}`); }
  catch (e) { failed++; console.log(`    ✗ ${name}\n        ${String(e.stack || e).split('\n').slice(0, 6).join('\n        ')}`); }
};
const ok = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg || ''} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the server ---------------------------------------------------------------------------------------------

let server = null;
let serverLog = '';
async function startServer(extraEnv = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(DMS_|VITE_DMS_|SMTP_)/.test(k)) delete env[k];
  Object.assign(env, {
    DMS_DB_CONFIG_DIRS: tmp, DMS_DB_ENV: 'pub-dms', DMS_AUTH_DB_ENV: 'pub-auth', PORT: String(PORT),
    DMS_MULTI_TENANT: '1', DMS_ROOT_DOMAIN: 'localhost', DMS_APP: 'hub', DMS_TYPE: 'prod', DMS_AUTH_MODE: 'enforce',
    DMS_APP_CONTENT_PORT: String(CONTENT_PORT), DMS_TENANT_BACKUP_DIR: join(tmp, 'backups'),
    JWT_SECRET: 'dms-cli-publish-test-secret', DMS_MCP_HTTP: '0',
    ...extraEnv,
  });
  serverLog = '';
  server = spawn('node', [join(SERVER_DIR, 'src', 'index.js')], { cwd: SERVER_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${HUB}/_dms/site`)).status < 500) return; } catch { /* not yet */ }
    await sleep(500);
  }
  throw new Error(`server did not start:\n${serverLog.slice(-3000)}`);
}
async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const done = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await Promise.race([done, sleep(5000)]);
  server = null;
}

const post = async (path, body, { token, host = HUB } = {}) => {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', Origin: HUB };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${host}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

// ---- the CLI ------------------------------------------------------------------------------------------------

const cliEnv = () => {
  const env = { ...process.env, DMS_MCP_SESSION: SESSION };
  for (const k of ['DMS_HOST', 'DMS_APP', 'DMS_TYPE', 'DMS_AUTH_TOKEN']) delete env[k];
  return env;
};
/** Run `dms <args>` in `cwd`: { code, stdout, stderr, json }. */
function dms(args, { cwd = WORK } = {}) {
  try {
    const stdout = execFileSync('node', [CLI_BIN, ...args], { cwd, env: cliEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
    let json = null; try { json = JSON.parse(stdout); } catch { /* text */ }
    return { code: 0, stdout, stderr: '', json };
  } catch (e) {
    return { code: e.status ?? 1, stdout: String(e.stdout || ''), stderr: String(e.stderr || ''), json: null };
  }
}

/** `dms login` in the background; approves the code with `token` as soon as it is printed. */
async function loginAndApprove(args, token) {
  const child = spawn('node', [CLI_BIN, ...args], { cwd: WORK, env: cliEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const exited = new Promise((r) => child.once('exit', r));
  let code = null;
  for (let i = 0; i < 60 && !code; i++) {
    code = /approve code (\S+)\./.exec(err)?.[1];
    if (!code) await sleep(250);
  }
  if (!code) { child.kill(); throw new Error(`no code printed: ${err}`); }
  const approved = await post('/device/approve', { token, user_code: code });
  if (approved.status !== 200 || approved.body?.error) { child.kill(); throw new Error(`approve: ${JSON.stringify(approved.body)}`); }
  const exitCode = await Promise.race([exited, sleep(30000).then(() => 'timeout')]);
  return { exitCode, out, err, json: (() => { try { return JSON.parse(out); } catch { return null; } })() };
}


// ---- the MCP tools (@availabs/dms-mcp, the sibling package; skipped when it isn't installed) ---------------

const MCP_DIR = resolve(__dirname, '..', '..', 'dms-mcp');
/** An MCP client on the dms MCP server in remote mode (as dms-server's /mcp runs it), or null. */
async function mcpClient(config) {
  if (!existsSync(join(MCP_DIR, 'node_modules', '@modelcontextprotocol', 'sdk'))) return null;
  const req = createRequire(join(MCP_DIR, 'package.json'));
  const { Client } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/sdk/client/index.js')).href);
  const { InMemoryTransport } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/sdk/inMemory.js')).href);
  const { createDmsMcpServer } = await import(pathToFileURL(join(MCP_DIR, 'src', 'server.js')).href);
  const server = createDmsMcpServer({ getConfig: () => ({ ...config }), remote: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content?.[0]?.text || '';
    let json = null; try { json = JSON.parse(text); } catch { /* text */ }
    return { isError: !!r.isError, text, json };
  };
  return { call, close: () => client.close() };
}

// ---- the app folder -----------------------------------------------------------------------------------------

const APP_DIR = join(tmp, 'notes');
const write = (rel, text) => { mkdirSync(dirname(join(APP_DIR, rel)), { recursive: true }); writeFileSync(join(APP_DIR, rel), text); };
const page = (v) => `<!doctype html><script src="/_app/_dms/bridge.js"></script><p>NOTES_${v}</p><script src="app.js"></script>`;
write('dms-app.json', JSON.stringify({ name: 'Notes', entry: 'index.html', kinds: ['note'] }));
write('index.html', page('ONE'));
write('app.js', 'window.notes = 1');
write('old.js', 'window.old = 1');

const visitor = async (url, path = '') => {
  const r = await fetch(url + path);
  return { status: r.status, text: await r.text() };
};

async function run() {
  console.log('\nDMS CLI publishing tests\n');
  await startServer();
  console.log(`  server on ${PORT} (content ${CONTENT_PORT}), databases in ${tmp}`);

  // the hub: its project and site row, then a tenant signed up through the endpoint
  const setup = await post('/init/setup', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' });
  const hubToken = setup.body?.user?.token || (await post('/login', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' })).body?.user?.token;
  ok(hubToken, `hub setup: ${JSON.stringify(setup.body)}`);
  const { createFalcorClient } = await import('../src/client.js');
  await createFalcorClient(HUB, hubToken).call(['dms', 'data', 'create'], ['hub', 'prod:site', {
    site_name: 'Hub', patterns: [], tenants: [],
    authPermissions: { groups: { 'hub Admin': ['*'], public: [] }, users: {} },
  }]);
  const signedUp = await post('/tenants/signup', { name: 'Acme', subdomain: 'acme', email: 'acme@test.example', password: 'acme-password-1' });
  const tenantToken = signedUp.body?.user?.token;
  ok(tenantToken, `signup: ${signedUp.status} ${JSON.stringify(signedUp.body)}`);

  console.log('\n  sign-up and sign-in');
  await t('GET /_dms/site: a tenant\'s address is the tenant\'s app; the hub\'s is the hub\'s; the sign-up page is the hub\'s', async () => {
    const a = await (await fetch(`${TENANT}/_dms/site`)).json();
    eq(a.app, 'acme'); eq(a.type, 'prod'); eq(a.tenant, true);
    eq(a.signup_url, `http://localhost:${PORT}/auth/signup`);
    const h = await (await fetch(`${HUB}/_dms/site`)).json();
    eq(h.app, 'hub'); eq(h.tenant, false);
    eq((await fetch(`http://nobody.localhost:${PORT}/_dms/site`)).status, 404);
    // a tenant name with "_" (the sign-up rule allows it) is a host name here too
    const under = await post('/tenants/signup', { name: 'Acme Two', subdomain: 'acme_two', email: 'acme2@test.example', password: 'acme-password-2' });
    eq(under.status, 200, JSON.stringify(under.body));
    const u = await (await fetch(`http://acme_two.localhost:${PORT}/_dms/site`)).json();
    eq(u.app, 'acme_two'); eq(u.tenant, true);
  });

  await t('dms signup prints the hub\'s sign-up page (from a tenant\'s address too) and makes no account', async () => {
    const r = dms(['signup', '--hub', TENANT]);
    eq(r.code, 0, r.stderr);
    eq(r.json.signup_url, `http://localhost:${PORT}/auth/signup`);
  });

  await t('dms login --host <tenant address>, no --app: signs in to the tenant\'s app; the session is bound to it', async () => {
    const r = await loginAndApprove(['--host', TENANT, 'login'], tenantToken);
    eq(r.exitCode, 0, r.err);
    eq(r.json?.app, 'acme', r.out);
    eq(r.json?.project, 'acme');
    const s = JSON.parse(readFileSync(SESSION, 'utf8'));
    eq(s.app, 'acme'); eq(s.type, 'prod'); eq(s.host, TENANT);
    const who = dms(['--host', TENANT, 'whoami']);
    eq(who.json?.signed_in, true, who.stderr);
    eq(who.json?.project, 'acme');
    // the session is not used for another app (sessionTokenFor refuses a mismatch)
    const other = dms(['--host', TENANT, '--app', 'hub', 'whoami']);
    eq(other.json?.signed_in, false, other.stdout + other.stderr);
  });

  console.log('\n  publish, update, roll back');
  let v1url;
  await t('dms publish: creates the app, pushes, version 1 is what a signed-out visitor gets', async () => {
    const r = dms(['--host', TENANT, 'publish', APP_DIR, '--note', 'first']);
    eq(r.code, 0, r.stderr);
    eq(r.json.version, 1); eq(r.json.created, true); eq(r.json.instance, 'notes');
    eq(r.json.page_url, `${TENANT}/notes`);
    ok(/^http:\/\/acme--notes\.localhost:\d+\/_app\/acme\/notes\/$/.test(r.json.url || ''), r.json.url);
    v1url = r.json.url;
    eq(r.json.pushed.created.length, 4);
    const v = await visitor(v1url);
    eq(v.status, 200); ok(v.text.includes('NOTES_ONE'), v.text);
  });

  await t('a change and a deleted file: pushed with prune, invisible until published, then version 2', async () => {
    write('index.html', page('TWO'));
    unlinkSync(join(APP_DIR, 'old.js'));
    const r = dms(['--host', TENANT, 'publish', APP_DIR]);
    eq(r.code, 0, r.stderr);
    eq(r.json.version, 2);
    eq(JSON.stringify(r.json.pushed.updated), '["index.html"]');
    eq(JSON.stringify(r.json.pushed.deleted), '["old.js"]');
    ok((await visitor(v1url)).text.includes('NOTES_TWO'));
    eq((await visitor(v1url, 'old.js')).status, 404, 'the deleted file is gone from the live version');
    const ls = dms(['--host', TENANT, '--app', 'acme', '--type', 'prod', 'app', 'ls', '--pattern', 'Notes']);
    ok(ls.json && !ls.json.items.some((f) => f.path === 'old.js'), `working files: ${ls.stdout}${ls.stderr}`);
  });

  await t('dms releases (name from ./dms-app.json): both versions, newest first, v2 live', async () => {
    const r = dms(['--host', TENANT, 'releases'], { cwd: APP_DIR });
    eq(r.code, 0, r.stderr);
    eq(r.json.live.version, 2);
    eq(r.json.releases.map((x) => x.version).join(','), '2,1');
    eq(r.json.releases[1].note, 'first');
    // no --host: the host `dms login --host` signed in to (publishing.md runs `dms publish` with none)
    const bare = dms(['releases'], { cwd: APP_DIR });
    eq(bare.code, 0, bare.stderr);
    eq(bare.json.app, 'acme'); eq(bare.json.live.version, 2);
  });

  await t('dms rollback 1: version 1 is live again; nothing is deleted', async () => {
    const r = dms(['--host', TENANT, 'rollback', '1', '--name', 'notes']);
    eq(r.code, 0, r.stderr);
    eq(r.json.version, 1); eq(r.json.previous, 2);
    const v = await visitor(v1url);
    ok(v.text.includes('NOTES_ONE'), v.text);
    eq((await visitor(v1url, 'old.js')).status, 200, 'v1 still has old.js');
    eq(dms(['--host', TENANT, 'releases', '--name', 'notes']).json.releases.length, 2);
  });

  await t('dms preview: a signed link to the working files', async () => {
    write('index.html', page('DRAFT'));
    eq(dms(['--host', TENANT, 'app', 'push', APP_DIR, '--pattern', 'Notes', '--prune']).code, 0);
    const r = dms(['--host', TENANT, 'preview', '--name', 'notes']);
    eq(r.code, 0, r.stderr);
    ok(/\/_app_preview\/[^/]+\/acme\/notes\/$/.test(r.json.url), r.json.url);
    ok((await visitor(r.json.url)).text.includes('NOTES_DRAFT'));
    ok((await visitor(v1url)).text.includes('NOTES_ONE'), 'visitors still get v1');
  });

  await t('a folder with a file that can\'t be pushed: nothing written, nothing published', async () => {
    write('index.html', page('BROKEN'));
    write('bad%name.js', 'x');
    const r = dms(['--host', TENANT, 'publish', APP_DIR]);
    ok(r.code !== 0, 'exits with an error');
    ok(/can't be pushed/.test(r.stderr) && /Nothing was published/.test(r.stderr), r.stderr);
    unlinkSync(join(APP_DIR, 'bad%name.js'));
    const rel = dms(['--host', TENANT, 'releases', '--name', 'notes']).json;
    eq(rel.releases.length, 2); eq(rel.live.version, 1);
    const pv = dms(['--host', TENANT, 'preview', '--name', 'notes']).json;
    ok((await visitor(pv.url)).text.includes('NOTES_DRAFT'), 'the working files were not touched');
  });

  await t('a refused write: the push stops and nothing is published', async () => {
    // signed in as someone with no rights on acme's app: the first write is refused
    const other = await post('/tenants/signup', { name: 'Bolt', subdomain: 'bolt', email: 'bolt@test.example', password: 'bolt-password-1' });
    ok(other.body?.user?.token, JSON.stringify(other.body));
    const r = dms(['--host', TENANT, '--app', 'acme', '--type', 'prod', '--auth-token', other.body.user.token, 'publish', APP_DIR]);
    ok(r.code !== 0, 'exits with an error');
    ok(/Push stopped at/.test(r.stderr) && /Nothing was published/.test(r.stderr), r.stderr);
    eq(dms(['--host', TENANT, 'releases', '--name', 'notes']).json.releases.length, 2);
  });


  console.log('\n  the MCP tools (remote mode, on the tenant\'s address)');
  const mcpConfig = { host: `http://127.0.0.1:${PORT}`, publicHost: TENANT, app: 'acme', type: 'prod', authToken: tenantToken, via: 'agent' };
  const mcp = await mcpClient(mcpConfig);
  let boardUrl;
  if (!mcp) console.log('    - skipped: @availabs/dms-mcp is not installed beside the CLI');
  else {
    await t('hub_signup_link: the hub\'s sign-up page, for the person to fill in', async () => {
      const r = await mcp.call('hub_signup_link');
      ok(!r.isError, r.text);
      eq(r.json.signup_url, `http://localhost:${PORT}/auth/signup`);
      ok(/fill in the form yourself/.test(r.json.tell_the_user), r.text);
    });
    await t('static_app_publish / write / releases / rollback / preview: a second app, v1, v2, back to v1', async () => {
      ok(!(await mcp.call('static_app_create', { name: 'Board' })).isError);
      ok(!(await mcp.call('static_app_write_file', { app: 'board', path: 'dms-app.json', content: JSON.stringify({ name: 'Board', entry: 'index.html', kinds: [] }) })).isError);
      ok(!(await mcp.call('static_app_write_file', { app: 'board', path: 'index.html', content: page('BOARD_ONE') })).isError);
      // the check finds the app's own origin on a per-app server (it asks with the app and instance)
      const chk = await mcp.call('static_app_check', { app: 'board' });
      ok(/^http:\/\/acme--board\.localhost:\d+\/_app\/acme\/board\/index\.html$/.test(chk.json?.urls?.content_url || ''), chk.text);
      eq(JSON.stringify(chk.json.warnings), '[]', chk.text);
      const p1 = await mcp.call('static_app_publish', { name: 'board', note: 'from an agent' });
      ok(!p1.isError, p1.text);
      eq(p1.json.version, 1); eq(p1.json.page_url, `${TENANT}/board`);
      ok(/^http:\/\/acme--board\.localhost:\d+\/_app\/acme\/board\/$/.test(p1.json.url || ''), p1.json.url);
      boardUrl = p1.json.url;
      ok((await visitor(boardUrl)).text.includes('NOTES_BOARD_ONE'));
      ok(!(await mcp.call('static_app_write_file', { app: 'board', path: 'index.html', content: page('BOARD_TWO') })).isError);
      ok((await visitor(boardUrl)).text.includes('NOTES_BOARD_ONE'), 'a write is not live until published');
      const pv = await mcp.call('static_app_preview', { name: 'board' });
      ok(!pv.isError, pv.text);
      ok((await visitor(pv.json.url)).text.includes('NOTES_BOARD_TWO'));
      eq((await mcp.call('static_app_publish', { name: 'board' })).json.version, 2);
      ok((await visitor(boardUrl)).text.includes('NOTES_BOARD_TWO'));
      const rel = await mcp.call('static_app_releases', { name: 'board' });
      eq(rel.json.live.version, 2); eq(rel.json.releases.length, 2);
      const rb = await mcp.call('static_app_rollback', { name: 'board' });
      ok(!rb.isError, rb.text);
      eq(rb.json.version, 1); eq(rb.json.previous, 2);
      ok((await visitor(boardUrl)).text.includes('NOTES_BOARD_ONE'));
    });
  }

  console.log('\n  the email hold');
  await stopServer();
  await startServer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(PORT + 7) });
  await t('mail set up and the tenant\'s email unconfirmed: publish is held, with a clear message', async () => {
    write('index.html', page('HELD'));
    const r = dms(['--host', TENANT, 'publish', APP_DIR]);
    ok(r.code !== 0, 'exits with an error');
    ok(/on hold until you confirm your email address/.test(r.stderr), r.stderr);
    const rel = dms(['--host', TENANT, 'releases', '--name', 'notes']).json;
    eq(rel.releases.length, 2); eq(rel.live.version, 1);
  });

  if (mcp) {
    await t('the MCP\'s static_app_publish is held too, and says why', async () => {
      const r = await mcp.call('static_app_publish', { name: 'board' });
      ok(r.isError, r.text);
      ok(/on hold until the account's email address is confirmed/.test(r.text), r.text);
    });
    await mcp.close();
  }

  console.log(`\n  ${passed + failed} tests: ${passed} passed, ${failed} failed\n`);
  return failed ? 1 : 0;
}

run()
  .then(async (code) => { await stopServer(); rmSync(tmp, { recursive: true, force: true }); process.exit(code); })
  .catch(async (e) => {
    console.error('\nTest runner error:', e, `\nserver log tail:\n${serverLog.slice(-3000)}`);
    await stopServer();
    process.exit(1);
  });
