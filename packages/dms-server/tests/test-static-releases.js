/**
 * Static app releases and per-app content origins (src/app_content/releases.js, index.js; library task
 * publish-to-the-hub.md P2 and P3), under enforce:
 *
 *   - an app never published serves its working files; publish makes version 1 live; edits to the working
 *     files don't reach visitors until the next publish (v2); rollback to v1 and back; `/_app_v/<n>/` is
 *     immutable-cached, the live path revalidated, working files never stored
 *   - blobs are stored once per sha256 (publish and the row API); blob and release rows can't be changed
 *     through the row API, not even by the site's admin; a release can't be made there at all
 *   - only edit-app publishes, lists, rolls back and previews; the pattern row's live_release is edit-app's
 *     (edit-pattern alone is refused); a pointer to another instance's release is served as an error
 *   - concurrent publishes get distinct versions; nothing to publish is a 409; the verification hook holds it
 *   - preview links: signed, per app, expiring
 *   - per-app origins: the host template, names in host labels, the host's app only (404 for another's),
 *     the `*.localhost` default on a local multi-tenant server
 *
 * Run: DMS_TEST_DB=cli-test DMS_DB_ENV=cli-test node --require ./tests/no-remote-dms.js tests/test-static-releases.js
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB;
process.env.DMS_AUTH_MODE = 'enforce';
delete process.env.DMS_APP_CONTENT_ORIGIN;
delete process.env.DMS_MULTI_TENANT;
delete process.env.VITE_DMS_MULTI_TENANT;
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert');
const express = require('express');
const { pathToFileURL } = require('url');
const { createTestGraph } = require('./graph');
const content = require('../src/app_content');
const releases = require('../src/app_content/releases');
const { registerWriteCheck } = require('../src/routes/dms/write-checks');
const { clearSnapshots } = require('../src/routes/auth');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${String(e.stack || e).split('\n').slice(0, 5).join('\n      ')}`); }
};
const refused = async (p) => { try { await p; return null; } catch (e) { return e.message || String(e); } };
const listen = (app) => new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });

async function run() {
  const client = path.resolve(__dirname, '../../dms/src/patterns');
  const { fileFormat } = await import(pathToFileURL(path.join(client, 'static_app/static_app.format.js')).href);
  const appInstanceFormat = (await import(pathToFileURL(path.join(client, 'static_app/appInstance.format.js')).href)).default;
  const { deriveAuthVocabulary } = await import(pathToFileURL(path.join(client, 'deriveAuthVocabulary.js')).href);
  const { deriveAuthRules } = await import(pathToFileURL(path.join(client, 'deriveAuthRules.js')).href);
  const { PATTERN_ROW_DOMAIN } = await import(pathToFileURL(path.join(client, 'patternRow.domain.js')).href);

  const { getDb, awaitReady } = require('../src/db');
  getDb(DMS_DB);
  await awaitReady();
  const APP = `static_rel_${Date.now()}`;
  const users = {
    admin: { id: 1, authed: true, email: 'admin@x', groups: [`${APP} Admin`] },
    dev: { id: 8, authed: true, email: 'dev@x', groups: [] },          // edit-app
    ana: { id: 5, authed: true, email: 'ana@x', groups: [] },          // use-app (everyone signed in)
    pat: { id: 7, authed: true, email: 'pat@x', groups: [] },          // edit-pattern, not edit-app
  };
  const root = createTestGraph(DMS_DB, { user: users.admin });
  await root.ready;
  const controller = root.controller;
  registerWriteCheck(content.FILE_KIND, content.fileWriteCheck((a, type, p) => controller.findByDataKey(a, [type], 'path', p).catch(() => null)));
  registerWriteCheck(releases.BLOB_KIND, releases.blobWriteCheck((a, type, s) => controller.findByDataKey(a, [type], 'sha256', s).catch(() => null)));
  registerWriteCheck(releases.RELEASE_KIND, releases.releaseWriteCheck);

  // the pattern rows as a new static_app pattern is stamped: its rules and vocabulary, the starting grants
  const authRules = deriveAuthRules({ instance: appInstanceFormat, formats: [fileFormat] });
  const authVocabulary = deriveAuthVocabulary({ self: PATTERN_ROW_DOMAIN, instance: appInstanceFormat, formats: [fileFormat] });
  const grants = { groups: { public: ['view-app'], authenticated: ['use-app'] }, users: { 8: ['edit-app'], 7: ['edit-pattern'] } };
  const insert = async (type, data) => +(await controller.createData([APP, type, data], null))[0].id;
  const pattern = (name) => insert(`site|${name}:pattern`, { name, pattern_type: 'static_app', authRules, authVocabulary, authPermissions: grants });
  const hello = await pattern('hello');
  const other = await pattern('other_app');
  const empty = await pattern('empty');
  await insert('site:site', { site_name: 'releases test', patterns: [{ id: hello }, { id: other }, { id: empty }] });
  clearSnapshots();

  const g = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, createTestGraph(DMS_DB, { user: u })]));
  g.anon = createTestGraph(DMS_DB, { user: null });
  const newId = (r) => +Object.keys(r.jsonGraph.dms.data.byId).find(k => k !== '$__path');
  const create = async (who, type, data) => newId(await g[who].callAsync(['dms', 'data', 'create'], [APP, type, data]));
  const edit = (who, id, data, type) => g[who].callAsync(['dms', 'data', 'edit'], [APP, id, data, type]);
  const del = (who, type, id) => g[who].callAsync(['dms', 'data', 'delete'], [APP, type, id]);
  const rowData = async (id) => { const r = (await controller.getDataById([id], ['id', 'data'], APP))[0]; return typeof r.data === 'string' ? JSON.parse(r.data) : r.data; };
  const count = async (type) => (await controller.getRowsByTypes(APP, [type])).length;

  // the working files
  const html = (v) => `<!doctype html><script src="/_app/_dms/bridge.js"></script><p>VERSION_${v}</p>`;
  const indexId = await create('dev', 'hello|file', { path: 'index.html', content: html('one') });
  await create('dev', 'hello|file', { path: 'dms-app.json', content: JSON.stringify({ name: 'Hello', entry: 'index.html', kinds: ['note'] }) });
  await create('dev', 'hello|file', { path: 'js/app.js', content: 'window.same = 1' });
  await create('dev', 'hello|file', { path: 'js/copy.txt', content: 'window.same = 1' });   // the same bytes as app.js
  await create('dev', 'hello|file', { path: 'pic.png', content: Buffer.from([137, 80, 78, 71]).toString('base64'), encoding: 'base64' });
  await create('admin', 'other_app|file', { path: 'index.html', content: '<p>OTHER_APP</p>' });

  // the DMS server's side: the routes, with the caller taken from a test header
  process.env.DMS_APP_CONTENT_PORT = '4961';
  const dms = express();
  dms.use(express.json());
  dms.use((req, res, next) => { req.availAuthContext = { user: users[req.headers['x-test-user']] || null }; next(); });
  content.registerOriginRoute(dms);
  releases.registerReleaseRoutes(dms, { controller });
  const held = express();
  held.use(express.json());
  held.use((req, res, next) => { req.availAuthContext = { user: users[req.headers['x-test-user']] || null }; next(); });
  releases.registerReleaseRoutes(held, { controller, verified: async () => false });
  const servers = [await listen(dms), await listen(held), await listen(content.createContentApp({ controller, bridge: () => Buffer.from('/* bridge */') }))];
  const [dmsBase, heldBase, cBase] = servers.map(s => `http://127.0.0.1:${s.address().port}`);
  const call = async (who, method, p, body, baseUrl = dmsBase) => {
    const r = await fetch(`${baseUrl}/_dms/apps/${APP}/static/${p}`, {
      method, headers: { 'content-type': 'application/json', ...(who ? { 'x-test-user': who } : {}) }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  // the content origin, with any Host header (fetch can't set one)
  const get = (p, { host, headers = {} } = {}) => new Promise((res, rej) => {
    const u = new URL(cBase + p);
    const req = http.request({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, method: 'GET', headers: { ...(host ? { host } : {}), ...headers } }, (r) => {
      const chunks = []; r.on('data', c => chunks.push(c)); r.on('end', () => res({ status: r.statusCode, headers: r.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', rej); req.end();
  });
  const visitor = () => get(`/_app/${APP}/hello/`);

  try {
    console.log('before publishing:');
    await t('an app never published serves its working files, never stored', async () => {
      const r = await visitor();
      assert.strictEqual(r.status, 200);
      assert.match(r.text, /VERSION_one/);
      assert.strictEqual(r.headers['cache-control'], 'no-store');
      const live = await call(null, 'GET', 'hello/live');
      assert.strictEqual(live.status, 200);
      assert.strictEqual(live.body.published, false);
      assert.strictEqual(live.body.manifest.name, 'Hello');
    });

    console.log('who may publish:');
    await t('signed out: 401; use-app or edit-pattern only: 403 (publish, releases, rollback, preview)', async () => {
      assert.strictEqual((await call(null, 'POST', 'hello/publish')).status, 401);
      for (const who of ['ana', 'pat']) {
        assert.strictEqual((await call(who, 'POST', 'hello/publish')).status, 403, `${who} publish`);
        assert.strictEqual((await call(who, 'GET', 'hello/releases')).status, 403, `${who} releases`);
        assert.strictEqual((await call(who, 'POST', 'hello/rollback', { version: 1 })).status, 403, `${who} rollback`);
        assert.strictEqual((await call(who, 'POST', 'hello/preview')).status, 403, `${who} preview`);
      }
      assert.strictEqual(await count('hello|release'), 0);
    });
    await t('an unknown app is 404; a bad name 400', async () => {
      assert.strictEqual((await call('admin', 'POST', 'no_such/publish')).status, 404);
      assert.strictEqual((await call('admin', 'POST', 'bad%20name/publish')).status, 400);
    });
    await t('nothing to publish: 409', async () => {
      const r = await call('admin', 'POST', 'empty/publish');
      assert.strictEqual(r.status, 409);
      assert.match(r.body.error, /no files/);
    });
    await t('the verification hook holds publishing', async () => {
      const r = await call('dev', 'POST', 'hello/publish', null, heldBase);
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.body.code, 'email_unverified');
      assert.strictEqual(await count('hello|release'), 0);
    });

    console.log('publish, edit, publish, roll back:');
    let v1;
    await t('edit-app publishes: version 1 is live; same bytes are one blob', async () => {
      const r = await call('dev', 'POST', 'hello/publish', { note: 'first' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.version, 1);
      assert.strictEqual(r.body.files, 5);
      assert.strictEqual(r.body.new_blobs, 4, 'app.js and copy.txt share a blob');
      assert.strictEqual(r.body.url, `http://127.0.0.1:4961/_app/${APP}/hello/`);
      v1 = r.body.release_id;
      assert.strictEqual((await rowData(hello)).live_release, v1);
      const rel = await rowData(v1);
      assert.strictEqual(rel.files['js/app.js'], rel.files['js/copy.txt']);
      assert.strictEqual(rel.mimes['js/copy.txt'], 'text/plain; charset=utf-8', 'the second path keeps its own type');
      assert.strictEqual(rel.created_by, 'dev@x');
    });
    await t('the shared blob is served with each path\'s own type', async () => {
      assert.match((await get(`/_app/${APP}/hello/js/app.js`)).headers['content-type'], /^text\/javascript/);
      assert.match((await get(`/_app/${APP}/hello/js/copy.txt`)).headers['content-type'], /^text\/plain/);
      const png = await get(`/_app/${APP}/hello/pic.png`);
      assert.strictEqual(png.headers['content-type'], 'image/png');
    });
    await t('the working files change; visitors still get version 1', async () => {
      await edit('dev', indexId, { content: html('two') }, 'hello|file');
      await create('dev', 'hello|file', { path: 'new.txt', content: 'only in the working files' });
      const r = await visitor();
      assert.match(r.text, /VERSION_one/);
      assert.strictEqual(r.headers['cache-control'], 'no-cache');
      assert.strictEqual((await get(`/_app/${APP}/hello/new.txt`)).status, 404);
    });
    await t('a preview link shows the editor the working files', async () => {
      const r = await call('dev', 'POST', 'hello/preview');
      assert.strictEqual(r.status, 200);
      const u = new URL(r.body.url);
      assert.strictEqual(u.origin, 'http://127.0.0.1:4961');
      const p = await get(u.pathname);
      assert.strictEqual(p.status, 200);
      assert.match(p.text, /VERSION_two/);
      assert.strictEqual(p.headers['cache-control'], 'no-store');
      assert.strictEqual((await get(`${u.pathname}new.txt`)).status, 200);
      // the token is the app's own, and signed
      const token = u.pathname.split('/')[2];
      assert.strictEqual((await get(`/_app_preview/${token}/${APP}/other_app/`)).status, 403);
      assert.strictEqual((await get(`/_app_preview/${token.slice(0, -2)}xx/${APP}/hello/`)).status, 403);
      const stale = `${Math.floor(Date.now() / 1000) - 10}.${token.split('.')[1]}`;
      assert.strictEqual((await get(`/_app_preview/${stale}/${APP}/hello/`)).status, 403);
      assert.ok(releases.previewTokenValid(token, APP, 'hello'));
      assert.ok(!releases.previewTokenValid(token, APP, 'hello', Date.now() + (releases.PREVIEW_SECONDS + 5) * 1000), 'expires');
    });
    let v2;
    await t('publish again: version 2 is live; unchanged files reuse their blobs', async () => {
      const blobs = await count('hello|blob');
      const r = await call('dev', 'POST', 'hello/publish');
      assert.strictEqual(r.body.version, 2);
      assert.strictEqual(r.body.new_blobs, 2, 'index.html and new.txt');
      assert.strictEqual(await count('hello|blob'), blobs + 2);
      v2 = r.body.release_id;
      assert.match((await visitor()).text, /VERSION_two/);
    });
    await t('each version on its own URL, cached for good; an unknown version 404', async () => {
      const one = await get(`/_app_v/1/${APP}/hello/`);
      assert.match(one.text, /VERSION_one/);
      assert.strictEqual(one.headers['cache-control'], 'public, max-age=31536000, immutable');
      assert.match((await get(`/_app_v/2/${APP}/hello/index.html`)).text, /VERSION_two/);
      assert.strictEqual((await get(`/_app_v/9/${APP}/hello/`)).status, 404);
      assert.strictEqual((await get(`/_app_v/1/${APP}/hello/new.txt`)).status, 404);
    });
    await t('rollback to version 1, then (no version) nothing older: 409; forward to 2', async () => {
      const r = await call('dev', 'POST', 'hello/rollback', { version: 1 });
      assert.strictEqual(r.status, 200);
      assert.deepStrictEqual([r.body.version, r.body.previous], [1, 2]);
      assert.match((await visitor()).text, /VERSION_one/);
      assert.strictEqual((await call('dev', 'POST', 'hello/rollback')).status, 409);
      assert.strictEqual((await call('dev', 'POST', 'hello/rollback', { version: 7 })).status, 404);
      assert.strictEqual((await call('dev', 'POST', 'hello/rollback', { version: 'x' })).status, 400);
      await call('dev', 'POST', 'hello/rollback', { version: 2 });
      const back = await call('dev', 'POST', 'hello/rollback');
      assert.strictEqual(back.body.version, 1, 'no version: the one before the live one');
      await call('dev', 'POST', 'hello/rollback', { version: 2 });
      assert.match((await visitor()).text, /VERSION_two/);
    });
    await t('the releases list: newest first, the live one marked', async () => {
      const r = await call('dev', 'GET', 'hello/releases');
      assert.deepStrictEqual(r.body.releases.map(x => x.version), [2, 1]);
      assert.deepStrictEqual(r.body.live, { version: 2, release_id: v2 });
      assert.strictEqual(r.body.releases[1].note, 'first');
      const live = await call(null, 'GET', 'hello/live');
      assert.deepStrictEqual([live.body.published, live.body.version], [true, 2]);
    });
    await t('concurrent publishes take distinct versions', async () => {
      const rs = await Promise.all([1, 2, 3].map(() => call('dev', 'POST', 'hello/publish')));
      assert.deepStrictEqual(rs.map(r => r.body.version).sort(), [3, 4, 5]);
      assert.strictEqual(rs.reduce((n, r) => n + r.body.new_blobs, 0), 0);
    });

    console.log('the rows, through the row API:');
    await t('a blob can\'t be changed or deleted, by anyone', async () => {
      const blobId = (await rowData(v1)).files['index.html'];
      for (const who of ['dev', 'admin']) {
        assert.match(await refused(edit(who, blobId, { content: 'pwned' }, 'hello|blob')) || '', /only the server/, `${who} edit`);
        assert.ok(await refused(del(who, 'hello|blob', blobId)), `${who} delete`);
      }
      assert.match((await get(`/_app_v/1/${APP}/hello/`)).text, /VERSION_one/);
    });
    await t('a blob made through the row API: edit-app only, sha256 the server\'s, one per content', async () => {
      const bytes = 'a fresh blob';
      assert.ok(await refused(create('ana', 'hello|blob', { content: bytes })));
      const id = await create('dev', 'hello|blob', { content: bytes, sha256: 'whatever'.repeat(8).slice(0, 64).replace(/./g, '0') }).catch(e => e.message);
      assert.match(String(id), /sha256 is not the content/);
      const made = await create('dev', 'hello|blob', { content: bytes, mime: 'text/plain', extra: 'dropped' });
      const d = await rowData(made);
      assert.strictEqual(d.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
      assert.strictEqual(d.size, bytes.length);
      assert.strictEqual(d.extra, undefined);
      assert.match(await refused(create('dev', 'hello|blob', { content: bytes })) || '', /already stored/);
      assert.match(await refused(create('dev', 'hello|blob', { content: 'window.same = 1' })) || '', /already stored/, 'a blob publish made');
    });
    await t('a release can\'t be made or changed through the row API, not even by the admin', async () => {
      assert.match(await refused(create('admin', 'hello|release', { version: 99, files: {} })) || '', /server only/);
      assert.match(await refused(edit('admin', v1, { files: { 'index.html': 1 } }, 'hello|release')) || '', /server only/);
      assert.ok(await refused(del('admin', 'hello|release', v1)));
      // and on a site whose rules don't name the kind yet (formats not registered since): the write check
      const { checkWrite } = require('../src/routes/dms/write-checks');
      assert.match(await refused(checkWrite('create', { app: APP, type: 'hello|release', data: { version: 9 } })) || '', /server only/);
    });
    await t('live_release on the pattern row is edit-app\'s: edit-pattern alone and use-app are refused', async () => {
      assert.ok(await refused(edit('pat', hello, { live_release: v1 }, 'site|hello:pattern')), 'edit-pattern');
      assert.ok(await refused(edit('ana', hello, { live_release: v1 }, 'site|hello:pattern')), 'use-app');
      await edit('pat', hello, { description: 'edit-pattern still edits the rest' }, 'site|hello:pattern');
      await edit('dev', hello, { live_release: v1 }, 'site|hello:pattern');
      releases.forgetLive(APP, 'hello');
      assert.match((await visitor()).text, /VERSION_one/);
    });
    await t('a pointer to another instance\'s release is served as an error, never another app', async () => {
      await call('admin', 'POST', 'other_app/publish');
      const otherRel = (await rowData(other)).live_release;
      await edit('admin', hello, { live_release: otherRel }, 'site|hello:pattern');
      releases.forgetLive(APP, 'hello');
      const r = await visitor();
      assert.strictEqual(r.status, 404);
      assert.doesNotMatch(r.text, /OTHER_APP/);
      await edit('admin', hello, { live_release: v2 }, 'site|hello:pattern');
      releases.forgetLive(APP, 'hello');
      assert.match((await visitor()).text, /VERSION_two/);
    });

    console.log('per-app origins:');
    const label = content.hostLabel(APP);
    await t('names in host labels: `_` → -u, `-` → -h, reversible, no `--` inside; upper case has none', async () => {
      for (const n of ['hello', 'my_app', 'a-b', 'a--b', 'x_-_y', '9lives']) {
        const l = content.hostLabel(n);
        assert.ok(!l.includes('--'), `${n} → ${l}`);
        assert.strictEqual(content.labelName(l), n);
      }
      assert.strictEqual(content.hostLabel('MyApp'), null);
      assert.strictEqual(content.labelName('a--b'), null);
    });
    await t('a template gives each app its own origin; none without an app; none for an unfit name', async () => {
      process.env.DMS_APP_CONTENT_ORIGIN = 'https://{app}--{instance}.usercontent.example.org';
      const req = { hostname: 'hub.example.org', protocol: 'https' };
      assert.strictEqual(content.contentOriginFor(req, { app: APP, instance: 'hello' }), `https://${label}--hello.usercontent.example.org`);
      assert.strictEqual(content.contentOriginFor(req), null);
      assert.strictEqual(content.contentOriginFor(req, { app: 'MyApp', instance: 'hello' }), null);
      assert.strictEqual(content.contentOriginFor(req, { app: 'a'.repeat(40), instance: 'b'.repeat(40) }), null, 'a label over 63');
      process.env.DMS_APP_CONTENT_ORIGIN = 'https://{app}.apps.example.org';
      assert.strictEqual(content.contentOriginFor(req, { app: APP, instance: 'hello' }), `https://${label}.apps.example.org`);
      for (const bad of ['https://apps.example.org/{app}', 'https://{instance}.x.org', 'https://{app}{app}.x.org', 'javascript://{app}']) {
        process.env.DMS_APP_CONTENT_ORIGIN = bad;
        assert.strictEqual(content.contentOriginFor(req, { app: APP, instance: 'hello' }), null, bad);
      }
      process.env.DMS_APP_CONTENT_ORIGIN = 'http://{app}--{instance}.localhost:4961';
      const o = await (await fetch(`${dmsBase}/_app_content/origin?app=${APP}&instance=hello`)).json();
      assert.deepStrictEqual(o, { origin: `http://${label}--hello.localhost:4961`, per_app: true });
      assert.strictEqual((await (await fetch(`${dmsBase}/_app_content/origin`)).json()).origin, null);
      assert.strictEqual((await call(null, 'GET', 'hello/live')).body.origin, `http://${label}--hello.localhost:4961`);
    });
    await t('the content origin serves only the host\'s own app', async () => {
      const own = `${label}--hello.localhost:4961`;
      assert.match((await get(`/_app/${APP}/hello/`, { host: own })).text, /VERSION_two/);
      assert.match((await get(`/_app_v/1/${APP}/hello/`, { host: own })).text, /VERSION_one/);
      assert.strictEqual((await get(`/_app/_dms/bridge.js`, { host: own })).status, 200, 'the bridge on every host');
      assert.strictEqual((await get(`/_app/${APP}/other_app/`, { host: own })).status, 404, 'another instance');
      assert.strictEqual((await get(`/_app/${APP}/other_app/`, { host: `${label}--other-uapp.localhost:4961` })).status, 200, 'that one on its own');
      assert.strictEqual((await get(`/_app/${APP}/hello/`, { host: `${label}--other-uapp.localhost:4961` })).status, 404);
      assert.strictEqual((await get(`/_app/${APP}/hello/`, { host: '127.0.0.1:4961' })).status, 404, 'a host that is no app\'s');
      assert.strictEqual((await get(`/_app/${APP}/hello/`, { host: `${label}--hello--x.localhost:4961` })).status, 404);
      const preview = new URL((await call('dev', 'POST', 'hello/preview')).body.url);
      assert.strictEqual(preview.host, own);
      assert.strictEqual((await get(preview.pathname, { host: own })).status, 200);
      assert.strictEqual((await get(preview.pathname, { host: `${label}--other-uapp.localhost:4961` })).status, 404);
    });
    await t('{app} alone: any of that app\'s instances, no other app\'s', async () => {
      process.env.DMS_APP_CONTENT_ORIGIN = 'http://{app}.apps.localhost:4961';
      assert.strictEqual((await get(`/_app/${APP}/other_app/`, { host: `${label}.apps.localhost` })).status, 200);
      assert.strictEqual((await get(`/_app/other_site/hello/`, { host: `${label}.apps.localhost` })).status, 404);
      assert.strictEqual((await get(`/_app/${APP}/hello/`, { host: 'other-usite.apps.localhost' })).status, 404);
    });
    await t('no placeholders: one shared origin, as before', async () => {
      process.env.DMS_APP_CONTENT_ORIGIN = 'https://apps.example.org';
      assert.strictEqual(content.contentOriginFor({ hostname: 'x' }, { app: APP, instance: 'hello' }), 'https://apps.example.org');
      assert.strictEqual((await get(`/_app/${APP}/other_app/`, { host: 'anything.example' })).status, 200);
      delete process.env.DMS_APP_CONTENT_ORIGIN;
    });
    await t('a local multi-tenant server: *.localhost origins by default; the plain host stays shared', async () => {
      process.env.DMS_MULTI_TENANT = '1';
      assert.strictEqual(content.contentOriginFor({ hostname: 'localhost', protocol: 'http' }, { app: APP, instance: 'hello' }), `http://${label}--hello.localhost:4961`);
      assert.strictEqual(content.contentOriginFor({ hostname: 'tenant.localhost', protocol: 'http' }, { app: APP, instance: 'hello' }), `http://${label}--hello.localhost:4961`);
      assert.strictEqual(content.contentOriginFor({ hostname: 'hub.example.org', protocol: 'http' }, { app: APP, instance: 'hello' }), 'http://hub.example.org:4961', 'not a local host: as before');
      assert.strictEqual((await get(`/_app/${APP}/hello/`, { host: `${label}--hello.localhost:4961` })).status, 200);
      assert.strictEqual((await get(`/_app/${APP}/other_app/`, { host: `${label}--hello.localhost:4961` })).status, 404);
      assert.strictEqual((await get(`/_app/${APP}/other_app/`, { host: 'localhost:4961' })).status, 200);
      delete process.env.DMS_MULTI_TENANT;
    });
  } finally {
    servers.forEach(s => s.close());
    delete process.env.DMS_APP_CONTENT_ORIGIN; delete process.env.DMS_APP_CONTENT_PORT; delete process.env.DMS_MULTI_TENANT;
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch((e) => { console.error(e); process.exit(1); });
