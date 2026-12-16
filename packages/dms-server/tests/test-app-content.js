/**
 * The app content origin and the static_app row kinds (src/app_content; library task static-app-pattern.md).
 *
 *   - the content route: serves a file row by path as a signed-out visitor; refuses path traversal, bad app or
 *     instance names, other methods; 403 when the files aren't public; the content type from the row, an unknown
 *     one application/octet-stream; a strict CSP, nosniff, no cookie; the folder serves the manifest's entry;
 *     the bridge script; nothing outside /_app
 *   - the `file` write check: an unsafe or duplicate path refused, size / sha256 recomputed, mime normalised
 *   - the rules for `file` and `record` rows, judged through the Falcor write routes: signed out, signed in
 *     with use-app, the row's creator, the user named in owner_user_id, manage-records; a file write needs edit-app
 *   - the server's path and type rules agree with the client package's appFiles.js
 *
 * Run: DMS_TEST_DB=cli-test DMS_DB_ENV=cli-test node tests/test-app-content.js
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB;
process.env.DMS_AUTH_MODE = 'enforce';
delete process.env.DMS_APP_CONTENT_ORIGIN;
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');
const { createTestGraph } = require('./graph');
const content = require('../src/app_content');
const { registerWriteCheck } = require('../src/routes/dms/write-checks');
const { clearSnapshots } = require('../src/routes/auth');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${String(e.stack || e).split('\n').slice(0, 4).join('\n      ')}`); }
};
const refused = async (p) => { try { await p; return null; } catch (e) { return e.message || String(e); } };

async function run() {
  const client = path.resolve(__dirname, '../../dms/src/patterns/static_app');
  const files = await import(pathToFileURL(path.join(client, 'appFiles.js')).href);
  const { fileFormat, recordFormat } = await import(pathToFileURL(path.join(client, 'static_app.format.js')).href);

  console.log('the same path and type rules as the client:');
  await t('normalizeAppPath and mimeFor agree on every case', async () => {
    const paths = ['index.html', 'a/b.js', 'dir/', '../x', 'a/../b', './a', '/abs', 'a//b', 'a\\b', '%2e%2e/x', 'a\u0000', '', '.', 'x'.repeat(600), null];
    for (const p of paths) assert.strictEqual(content.normalizeAppPath(p), files.normalizeAppPath(p), JSON.stringify(p));
    const mimes = [['a.html'], ['a.js'], ['a.exe'], ['noext'], ['a.png', 'image/png'], ['a.js', 'text/html\r\nX: y'], ['a.bin', 'nonsense']];
    for (const [p, m] of mimes) assert.strictEqual(content.mimeFor(p, m), files.mimeFor(p, m), `${p} ${m}`);
  });

  const { getDb, awaitReady } = require('../src/db');
  getDb(DMS_DB);
  await awaitReady();
  const APP = `appcontent_${Date.now()}`;
  const admin = { id: 1, authed: true, email: 'admin@x', groups: [`${APP} Admin`] };
  const root = createTestGraph(DMS_DB, { user: admin });
  await root.ready;
  registerWriteCheck(content.FILE_KIND, content.fileWriteCheck(
    (a, type, p) => root.controller.findByDataKey(a, [type], 'path', p).catch(() => null)));

  const insert = async (type, data) => +(await root.controller.createData([APP, type, data], null))[0].id;
  // the pattern rows as a new pattern of the type is made: the rules stamped, the starting grants
  const rules = { file: fileFormat.rules.file, record: recordFormat.rules.record };
  const startGrants = { groups: { public: ['view-app'], authenticated: ['use-app'] }, users: { 9: ['manage-records'], 8: ['edit-app'] } };
  const hello = await insert('site|hello:pattern', { name: 'hello', pattern_type: 'static_app', authRules: rules, authPermissions: startGrants });
  const priv = await insert('site|private_app:pattern', { name: 'private_app', pattern_type: 'static_app', authRules: rules, authPermissions: { groups: { authenticated: ['view-app', 'use-app'] }, users: {} } });
  await insert('site:site', { site_name: 'app content test', patterns: [{ id: hello }, { id: priv }] });
  clearSnapshots && clearSnapshots();

  const as = (user) => createTestGraph(DMS_DB, { user });
  const g = {
    admin: root, anon: as(null),
    ana: as({ id: 5, authed: true, email: 'ana@x', groups: [] }),
    ben: as({ id: 6, authed: true, email: 'ben@x', groups: [] }),
    mod: as({ id: 9, authed: true, email: 'mod@x', groups: [] }),
    dev: as({ id: 8, authed: true, email: 'dev@x', groups: [] }),
  };
  const newId = (r) => +Object.keys(r.jsonGraph.dms.data.byId).find(k => k !== '$__path');
  const create = async (who, type, data) => newId(await g[who].callAsync(['dms', 'data', 'create'], [APP, type, data]));
  const edit = (who, id, data, type) => g[who].callAsync(['dms', 'data', 'edit'], [APP, id, data, type]);
  const del = (who, type, id) => g[who].callAsync(['dms', 'data', 'delete'], [APP, type, id]);
  const readRow = async (id) => (await root.controller.getDataById([id], ['id', 'data'], APP))[0];

  console.log('the file write check:');
  const html = '<!doctype html><title>hi</title><script src="/_app/_dms/bridge.js"></script><p>APP_MARKER</p>';
  let indexId;
  await t('a create stores size and sha256 computed by the server, and a normalised mime', async () => {
    indexId = await create('dev', 'hello|file', { path: 'index.html', content: html, encoding: 'utf8', size: 1, sha256: 'forged', mime: 'text/html\r\nX-Evil: 1' });
    const d = (await readRow(indexId)).data;
    const data = typeof d === 'string' ? JSON.parse(d) : d;
    assert.strictEqual(data.size, Buffer.byteLength(html));
    assert.strictEqual(data.sha256, require('crypto').createHash('sha256').update(html).digest('hex'));
    assert.match(data.mime, /^text\/html/);
  });
  await t('path traversal and other unsafe paths are refused on write', async () => {
    for (const p of ['../evil.html', '/etc/passwd', 'a/../../b', 'a\\b.js', '', 'x/./y']) {
      assert.ok(await refused(create('dev', 'hello|file', { path: p, content: 'x' })), `${p} was stored`);
    }
    assert.ok(await refused(edit('dev', indexId, { path: '../moved.html' }, 'hello|file')), 'an edit moving it out');
  });
  await t('a second row for one path is refused', async () => {
    assert.match(await refused(create('dev', 'hello|file', { path: 'index.html', content: 'x' })) || '', /already exists/);
  });
  await t('base64 content is checked', async () => {
    assert.ok(await refused(create('dev', 'hello|file', { path: 'a.png', content: 'not base64 !!', encoding: 'base64' })));
    assert.ok(await refused(create('dev', 'hello|file', { path: 'a.txt', content: 'x', encoding: 'latin1' })));
  });
  await create('dev', 'hello|file', { path: 'dms-app.json', content: JSON.stringify({ name: 'Hello', entry: 'index.html', kinds: ['note'] }) });
  await create('dev', 'hello|file', { path: 'js/app.js', content: 'window.x = 1' });
  await create('dev', 'hello|file', { path: 'pic.png', content: Buffer.from([137, 80, 78, 71]).toString('base64'), encoding: 'base64' });
  await create('dev', 'hello|file', { path: 'run.exe', content: 'MZ' });
  await create('dev', 'hello|file', { path: 'fonts/brand.woff2', content: Buffer.from('wOF2').toString('base64'), encoding: 'base64' });
  await create('admin', 'private_app|file', { path: 'index.html', content: '<p>private</p>' });

  console.log('who may write files:');
  await t('signed out, and signed in with use-app only, may not create or change a file', async () => {
    assert.ok(await refused(create('anon', 'hello|file', { path: 'x.html', content: 'x' })));
    assert.ok(await refused(create('ana', 'hello|file', { path: 'x.html', content: 'x' })));
    assert.ok(await refused(edit('ana', indexId, { content: 'pwned' }, 'hello|file')));
    assert.ok(await refused(del('ana', 'hello|file', indexId)));
  });

  console.log('who may use records:');
  let anaNote;
  await t('signed out may not create a record', async () => {
    assert.ok(await refused(create('anon', 'hello|record', { kind: 'note', text: 'x' })));
  });
  await t('signed in with use-app creates; edits and deletes only their own', async () => {
    anaNote = await create('ana', 'hello|record', { kind: 'note', text: 'mine' });
    await edit('ana', anaNote, { text: 'still mine' }, 'hello|record');
    assert.match(await refused(edit('ben', anaNote, { text: 'not yours' }, 'hello|record')) || '', /Not authorized/);
    assert.ok(await refused(del('ben', 'hello|record', anaNote)));
  });
  await t('the user named in owner_user_id may change the row', async () => {
    const given = await create('ana', 'hello|record', { kind: 'note', text: 'for ben', owner_user_id: '6' });
    await edit('ben', given, { text: 'ben was here' }, 'hello|record');
  });
  await t('manage-records changes anyone\'s', async () => {
    await edit('mod', anaNote, { text: 'moderated' }, 'hello|record');
    await del('mod', 'hello|record', anaNote);
  });
  await t('signed out reads no record; signed in reads them', async () => {
    const id = await create('ana', 'hello|record', { kind: 'note', text: 'r' });
    const read = async (who) => (await g[who].getAsync([['dms', 'data', APP, 'byId', id, 'data']])).jsonGraph.dms.data[APP].byId[id].data;
    assert.strictEqual(await read('anon'), 'no-access');
    assert.notStrictEqual(await read('ben'), 'no-access');
  });

  console.log('the content origin:');
  const app = content.createContentApp({ controller: root.controller, bridge: () => Buffer.from('/* bridge */') });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p, init) => fetch(base + p, { redirect: 'manual', ...init });
  try {
    await t('serves a file as a signed-out visitor, with its type, a strict CSP, nosniff and no cookie', async () => {
      const r = await get(`/_app/${APP}/hello/index.html`, { headers: { cookie: 'dms_session=abc', authorization: 'Bearer x' } });
      assert.strictEqual(r.status, 200);
      assert.match(r.headers.get('content-type'), /^text\/html/);
      assert.strictEqual(await r.text(), html);
      const csp = r.headers.get('content-security-policy');
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /connect-src 'self'/);
      assert.match(csp, /object-src 'none'/);
      assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
      assert.strictEqual(r.headers.get('set-cookie'), null);
      assert.strictEqual(r.headers.get('access-control-allow-origin'), null);
    });
    await t('the folder serves the manifest\'s entry; no slash redirects to it', async () => {
      const r = await get(`/_app/${APP}/hello/`);
      assert.strictEqual(r.status, 200);
      assert.match(await r.text(), /APP_MARKER/);
      const bare = await get(`/_app/${APP}/hello`);
      assert.strictEqual(bare.status, 301);
      assert.strictEqual(bare.headers.get('location'), `/_app/${APP}/hello/`);
    });
    await t('content types: js, base64 png bytes, unknown → application/octet-stream', async () => {
      assert.match((await get(`/_app/${APP}/hello/js/app.js`)).headers.get('content-type'), /^text\/javascript/);
      const png = await get(`/_app/${APP}/hello/pic.png`);
      assert.strictEqual(png.headers.get('content-type'), 'image/png');
      assert.deepStrictEqual([...new Uint8Array(await png.arrayBuffer())], [137, 80, 78, 71]);
      assert.strictEqual((await get(`/_app/${APP}/hello/run.exe`)).headers.get('content-type'), 'application/octet-stream');
    });
    await t('path traversal is refused, encoded or not', async () => {
      // sent as raw bytes (fetch would resolve the dot segments itself)
      const raw = (p) => new Promise((res, rej) => {
        const req = require('http').request({ host: '127.0.0.1', port: server.address().port, path: p, method: 'GET' }, (r) => { r.resume(); res(r.statusCode); });
        req.on('error', rej); req.end();
      });
      for (const p of ['../../etc/passwd', '../private_app/index.html', '%2e%2e/%2e%2e/etc/passwd', 'js/%2e%2e/index.html', '..%2findex.html', '..%2f..%2f..%2fetc%2fpasswd', 'a%5cb', 'a%00b', 'js//app.js']) {
        const status = await raw(`/_app/${APP}/hello/${p}`);
        assert.ok([400, 404].includes(status), `${p} → ${status}`);
      }
      // a client that resolves ../ itself lands on another app's folder, judged on its own
      const r = await get(`/_app/${APP}/hello/../private_app/index.html`);
      assert.strictEqual(r.status, 403);
    });
    await t('bad app or instance names, missing files, other methods, other paths: refused', async () => {
      assert.strictEqual((await get(`/_app/${APP}/hello/nope.html`)).status, 404);
      assert.strictEqual((await get(`/_app/bad%20app/hello/index.html`)).status, 404);
      assert.strictEqual((await get(`/_app/${APP}/no_such/index.html`)).status, 404);
      assert.strictEqual((await get(`/_app/${APP}/hello/index.html`, { method: 'POST' })).status, 405);
      assert.strictEqual((await get('/graph')).status, 404);
      assert.strictEqual((await get('/')).status, 404);
    });
    await t('an app whose files a signed-out visitor may not read is not served', async () => {
      const r = await get(`/_app/${APP}/private_app/index.html`);
      assert.strictEqual(r.status, 403);
      assert.doesNotMatch(await r.text(), /private<\/p>/);
    });
    await t('the bridge script', async () => {
      const r = await get('/_app/_dms/bridge.js');
      assert.strictEqual(r.status, 200);
      assert.match(r.headers.get('content-type'), /^text\/javascript/);
    });
    await t('Tailwind\'s in-browser compiler: the pinned version, cached a day, 304 to its ETag, under the CSP', async () => {
      const pinned = require('../package.json').dependencies['@tailwindcss/browser'];
      assert.match(pinned, /^\d+\.\d+\.\d+$/, 'pinned to one version');
      const r = await get('/_app/_dms/tailwind.js');
      assert.strictEqual(r.status, 200);
      assert.match(r.headers.get('content-type'), /^text\/javascript/);
      assert.strictEqual(r.headers.get('x-tailwind-version'), pinned);
      assert.strictEqual(r.headers.get('cache-control'), 'public, max-age=86400');
      assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
      assert.ok((await r.text()).length > 100000, 'the whole runtime');
      const again = await get('/_app/_dms/tailwind.js', { headers: { 'if-none-match': r.headers.get('etag') } });
      assert.strictEqual(again.status, 304);
    });
    await t('a font file (base64 row) is served as a font', async () => {
      const r = await get(`/_app/${APP}/hello/fonts/brand.woff2`);
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.headers.get('content-type'), 'font/woff2');
      assert.deepStrictEqual([...new Uint8Array(await r.arrayBuffer())], [0x77, 0x4f, 0x46, 0x32]);
    });
    await t('an unchanged file answers 304 to its ETag', async () => {
      const first = await get(`/_app/${APP}/hello/index.html`);
      const r = await get(`/_app/${APP}/hello/index.html`, { headers: { 'if-none-match': first.headers.get('etag') } });
      assert.strictEqual(r.status, 304);
    });
  } finally {
    server.close();
  }

  console.log('the origin the page frames apps from:');
  await t('DMS_APP_CONTENT_ORIGIN wins; else the request host on DMS_APP_CONTENT_PORT; else none', async () => {
    const req = (hostname, protocol = 'http') => ({ hostname, protocol });
    delete process.env.DMS_APP_CONTENT_PORT;
    assert.strictEqual(content.contentOriginFor(req('localhost')), null);
    process.env.DMS_APP_CONTENT_PORT = '4891';
    assert.strictEqual(content.contentOriginFor(req('localhost')), 'http://localhost:4891');
    assert.strictEqual(content.contentOriginFor(req('evil.example/x')), null);
    process.env.DMS_APP_CONTENT_ORIGIN = 'https://usercontent.example.org/';
    assert.strictEqual(content.contentOriginFor(req('localhost')), 'https://usercontent.example.org');
    process.env.DMS_APP_CONTENT_ORIGIN = 'javascript:alert(1)';
    assert.strictEqual(content.contentOriginFor(req('localhost')), null);
    // a template (publish-to-the-hub.md D5; tests/test-static-releases.js has the rest): one origin per app
    process.env.DMS_APP_CONTENT_ORIGIN = 'https://{app}--{instance}.usercontent.example.org';
    assert.strictEqual(content.contentOriginFor(req('localhost')), null, 'no shared origin');
    assert.strictEqual(content.contentOriginFor(req('localhost'), { app: 'my_site', instance: 'hello' }), 'https://my-usite--hello.usercontent.example.org');
    delete process.env.DMS_APP_CONTENT_ORIGIN; delete process.env.DMS_APP_CONTENT_PORT;
  });
  await t('working files (an app never published) are never cached', async () => {
    const app2 = content.createContentApp({ controller: root.controller, bridge: () => null });
    const s = await new Promise((res) => { const x = app2.listen(0, '127.0.0.1', () => res(x)); });
    try {
      const r = await fetch(`http://127.0.0.1:${s.address().port}/_app/${APP}/hello/index.html`);
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.headers.get('cache-control'), 'no-store');
    } finally { s.close(); }
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch((e) => { console.error(e); process.exit(1); });
