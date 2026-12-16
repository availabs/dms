/**
 * Files in from outside an agent (src/file_intake; library task agent-design-systems-full-method.md, P7), under
 * enforce. Nothing here reaches the internet: the guard's refusals happen before any connection, and the fetches
 * that succeed go to a local test server the guard is told (by an option only tests pass) to allow.
 *
 *   - the address guard: private, loopback, link-local, CGNAT, multicast, reserved and their IPv6 forms (v4-mapped,
 *     NAT64, 6to4, Teredo, ULA, link-local) refused; a name that resolves to any of them refused; http refused;
 *     every redirect hop checked; redirect cap; size cap (declared and streamed, after gzip); timeout
 *   - file types by their bytes; the SVG rule; font stylesheets read for their faces (latin only when labelled)
 *   - the routes: an upload link for a static app and for a theme draft, made only by someone who may write the
 *     target; the page's GET and POST only for the same account, only before it expires, only fonts and images;
 *     what arrives is a row written as the caller (the write checks apply); import into an app and a draft,
 *     a stylesheet's fonts with the @font-face text and the theme `fonts` entries; private URLs refused
 *
 * Run: DMS_TEST_DB=cli-test DMS_DB_ENV=cli-test node --require ./tests/no-remote-dms.js tests/test-file-intake.js
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB;
process.env.DMS_AUTH_MODE = 'enforce';
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const assert = require('assert');
const express = require('express');
const { pathToFileURL } = require('url');
const { createTestGraph } = require('./graph');
const { guardedFetch, isPublicAddress } = require('../src/file_intake/guard');
const types = require('../src/file_intake/fileTypes');
const fonts = require('../src/file_intake/fonts');
const intake = require('../src/file_intake');
const content = require('../src/app_content');
const { registerWriteCheck } = require('../src/routes/dms/write-checks');
const { clearSnapshots } = require('../src/routes/auth');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${String(e.stack || e).split('\n').slice(0, 5).join('\n      ')}`); }
};
const codeOf = async (p) => { try { await p; return null; } catch (e) { return e.code || e.message; } };
const listen = (app) => new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const WOFF2 = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 2)]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#a33"/></svg>';

async function run() {
  console.log('\nthe address guard');
  await t('public addresses pass, every private kind is refused', () => {
    for (const ip of ['8.8.8.8', '142.250.72.10', '2607:f8b0:4004:800::200e', '2a00:1450:4001:82a::200a']) assert(isPublicAddress(ip), ip);
    for (const ip of ['127.0.0.1', '127.9.9.9', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
      '100.64.0.1', '100.127.255.254', '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.2.5',
      '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::127.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', '2001:0:4136:e378::1',
      'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%eth0', 'fec0::1', 'ff02::1', '2001:db8::1', 'not an ip', '']) {
      assert(!isPublicAddress(ip), `${ip} passed`);
    }
  });
  await t('refused before any connection: literal private hosts, a name resolving to one, http, odd ports', async () => {
    const opts = { maxBytes: 1000, timeoutMs: 2000 };
    for (const u of ['https://127.0.0.1/x.png', 'https://[::1]/x.png', 'https://10.0.0.1/x', 'https://169.254.169.254/latest/meta-data/',
      'https://100.64.0.1/', 'https://[::ffff:127.0.0.1]/', 'https://[fe80::1]/', 'https://0.0.0.0/', 'https://2130706433/', 'https://0x7f.1/']) {
      assert.strictEqual(await codeOf(guardedFetch(u, opts)), 'private_address', u);
    }
    const toPrivate = async () => [{ address: '10.9.8.7', family: 4 }];
    assert.strictEqual(await codeOf(guardedFetch('https://fonts.example.test/a.css', { ...opts, lookup: toPrivate })), 'private_address');
    const mixed = async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }];
    assert.strictEqual(await codeOf(guardedFetch('https://mixed.example.test/', { ...opts, lookup: mixed })), 'private_address', 'one private answer refuses the name');
    assert.strictEqual(await codeOf(guardedFetch('http://example.org/x.png', opts)), 'not_https');
    assert.strictEqual(await codeOf(guardedFetch('file:///etc/passwd', opts)), 'not_https');
    assert.strictEqual(await codeOf(guardedFetch('https://example.org:8443/x', opts)), 'bad_port');
    assert.strictEqual(await codeOf(guardedFetch('https://u:p@example.org/x', opts)), 'bad_url');
    assert.strictEqual(await codeOf(guardedFetch('not a url', opts)), 'bad_url');
  });

  // a local server standing in for the internet; the guard told to allow 127.0.0.1 (and only that) for these
  let hits = 0;
  const net = http.createServer((req, res) => {
    hits++;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/logo.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    if (u.pathname === '/mark.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(SVG); }
    if (u.pathname === '/evil.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'); }
    if (u.pathname === '/page.html') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end('<!doctype html><script>alert(1)</script>'); }
    if (u.pathname === '/redirect') { res.writeHead(302, { Location: `/logo.png` }); return res.end(); }
    if (u.pathname === '/to-loopback6') { res.writeHead(302, { Location: `http://[::1]:${net.address().port}/logo.png` }); return res.end(); }
    if (u.pathname === '/to-metadata') { res.writeHead(301, { Location: 'http://169.254.169.254/latest/meta-data/' }); return res.end(); }
    if (u.pathname === '/loop') { res.writeHead(302, { Location: '/loop' }); return res.end(); }
    if (u.pathname === '/big') { res.writeHead(200, { 'Content-Length': '5000' }); return res.end(Buffer.alloc(5000)); }
    if (u.pathname === '/big-chunked') { res.writeHead(200); for (let i = 0; i < 10; i++) res.write(Buffer.alloc(1000)); return res.end(); }
    if (u.pathname === '/bomb') { res.writeHead(200, { 'Content-Encoding': 'gzip' }); return res.end(zlib.gzipSync(Buffer.alloc(200000))); }
    if (u.pathname === '/gz.png') { res.writeHead(200, { 'Content-Encoding': 'gzip' }); return res.end(zlib.gzipSync(PNG)); }
    if (u.pathname === '/slow') return;   // never answers
    if (u.pathname === '/fonts.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end([
        '/* cyrillic */', '@font-face { font-family: \'Fraunces\'; font-style: normal; font-weight: 400 700; font-display: swap; src: url(/f/fraunces-cyr.woff2) format(\'woff2\'); unicode-range: U+0400-045F; }',
        '/* latin */', '@font-face { font-family: \'Fraunces\'; font-style: normal; font-weight: 400 700; font-display: swap; src: url(/f/fraunces-latin.woff2) format(\'woff2\'); unicode-range: U+0000-00FF, U+0131; }',
        '/* latin */', '@font-face { font-family: \'Fraunces\'; font-style: italic; font-weight: 400; src: url(/f/fraunces-italic.woff2) format(\'woff2\'); unicode-range: U+0000-00FF; }',
      ].join('\n'));
    }
    if (u.pathname === '/variable.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' });
      return res.end(['/* latin */', "@font-face { font-family: 'Vary'; font-weight: 400; src: url(/f/vary.woff2) format('woff2'); }",
        '/* latin */', "@font-face { font-family: 'Vary'; font-weight: 700; src: url(/f/vary.woff2) format('woff2'); }"].join('\n'));
    }
    if (u.pathname.startsWith('/f/')) { res.writeHead(200, { 'Content-Type': 'font/woff2' }); return res.end(WOFF2); }
    if (u.pathname === '/bad-fonts.css') { res.writeHead(200, { 'Content-Type': 'text/css' }); return res.end(`@font-face { font-family: X; src: url(http://[::1]:${net.address().port}/f/x.woff2) format('woff2'); }`); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => net.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${net.address().port}`;
  const local = { allowHttp: true, isAllowed: (ip) => ip === '127.0.0.1', timeoutMs: 1500 };

  await t('a file from an allowed address; a redirect followed', async () => {
    const r = await guardedFetch(`${base}/logo.png`, { ...local, maxBytes: 1000 });
    assert(r.body.equals(PNG));
    const r2 = await guardedFetch(`${base}/redirect`, { ...local, maxBytes: 1000 });
    assert(r2.body.equals(PNG));
    assert(r2.url.endsWith('/logo.png'));
  });
  await t('each redirect hop is checked: to ::1 and to the metadata address refused', async () => {
    assert.strictEqual(await codeOf(guardedFetch(`${base}/to-loopback6`, { ...local, maxBytes: 1000 })), 'private_address');
    const before = hits;
    assert.strictEqual(await codeOf(guardedFetch(`${base}/to-metadata`, { ...local, maxBytes: 1000 })), 'private_address');
    assert.strictEqual(hits - before, 1, 'only the first hop was requested');
  });
  await t('redirects capped, size capped (declared, streamed, decompressed), timeout', async () => {
    assert.strictEqual(await codeOf(guardedFetch(`${base}/loop`, { ...local, maxBytes: 1000 })), 'redirects');
    assert.strictEqual(await codeOf(guardedFetch(`${base}/big`, { ...local, maxBytes: 1000 })), 'too_big');
    assert.strictEqual(await codeOf(guardedFetch(`${base}/big-chunked`, { ...local, maxBytes: 1000 })), 'too_big');
    assert.strictEqual(await codeOf(guardedFetch(`${base}/bomb`, { ...local, maxBytes: 10000 })), 'too_big');
    assert((await guardedFetch(`${base}/gz.png`, { ...local, maxBytes: 1000 })).body.equals(PNG));
    assert.strictEqual(await codeOf(guardedFetch(`${base}/slow`, { ...local, maxBytes: 1000, timeoutMs: 300 })), 'timeout');
  });

  console.log('\nfile types and the SVG rule');
  await t('fonts and images by their bytes; anything else refused', () => {
    assert.strictEqual(types.classify(PNG).ext, 'png');
    assert.strictEqual(types.classify(WOFF2).kind, 'font');
    assert.strictEqual(types.classify(Buffer.from(SVG)).ext, 'svg');
    assert.strictEqual(types.classify(Buffer.from([0, 0, 1, 0, 1, 0, 16, 16])).ext, 'ico');
    assert.throws(() => types.classify(Buffer.from('<!doctype html><p>x')), /isn't a font/);
    assert.throws(() => types.classify(Buffer.from('%PDF-1.7')), /isn't a font/);
  });
  await t('an SVG is a plain drawing or nothing', () => {
    const bad = {
      script: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      prefixed: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/2000/svg"><x:script>alert(1)</x:script></svg>',
      handler: '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)"/></svg>',
      foreign: '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>',
      jsHref: '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><text>x</text></a></svg>',
      entityHref: '<svg xmlns="http://www.w3.org/2000/svg"><a href="&#106;avascript:alert(1)"><text>x</text></a></svg>',
      external: '<svg xmlns="http://www.w3.org/2000/svg"><use href="https://example.org/s.svg#a"/></svg>',
      cssUrl: '<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:url(https://example.org/x)}</style></svg>',
      importCss: '<svg xmlns="http://www.w3.org/2000/svg"><style>@import "x.css";</style></svg>',
      doctype: '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"/>',
      setHref: '<svg xmlns="http://www.w3.org/2000/svg"><a><set attributeName="href" to="javascript:alert(1)"/></a></svg>',
    };
    for (const [k, s] of Object.entries(bad)) assert(types.svgProblems(Buffer.from(s)).length, `${k} passed`);
    const good = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- mark -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient><path id="p" d="M0 0h10"/></defs><use xlink:href="#p"/><rect fill="url(#g)" width="10" height="10"/><image href="data:image/png;base64,iVBORw0KGgo="/></svg>';
    assert.deepStrictEqual(types.svgProblems(Buffer.from(good)), []);
  });
  await t('a font stylesheet: latin faces only when labelled, sources resolved, values cleaned', () => {
    const css = `/* cyrillic */ @font-face { font-family: 'A'; src: url(a-cyr.woff2) format('woff2'); }
/* latin */ @font-face { font-family: 'A"</style><script>'; font-weight: 400; src: url(a.woff2) format('woff2'); }`;
    const f = fonts.parseFontCss(css, 'https://fonts.gstatic.com/s/a/');
    assert.strictEqual(f.length, 1);
    assert.strictEqual(f[0].src, 'https://fonts.gstatic.com/s/a/a.woff2');
    assert.strictEqual(f[0].family, 'Astylescript');
    const text = fonts.faceCss([{ ...f[0], url: 'fonts/a-400.woff2' }]);
    assert(!/[<>]/.test(text) && /url\("fonts\/a-400\.woff2"\) format\("woff2"\)/.test(text), text);
    assert.strictEqual(fonts.parseFontCss('@font-face{font-family:B;src:url(b.woff)}', 'https://x.test/').length, 1, 'an unlabelled stylesheet keeps all');
  });

  // ---- the routes, over a real site ----
  const client = path.resolve(__dirname, '../../dms/src/patterns');
  const { fileFormat } = await import(pathToFileURL(path.join(client, 'static_app/static_app.format.js')).href);
  const appInstanceFormat = (await import(pathToFileURL(path.join(client, 'static_app/appInstance.format.js')).href)).default;
  const { deriveAuthVocabulary } = await import(pathToFileURL(path.join(client, 'deriveAuthVocabulary.js')).href);
  const { deriveAuthRules } = await import(pathToFileURL(path.join(client, 'deriveAuthRules.js')).href);
  const { PATTERN_ROW_DOMAIN } = await import(pathToFileURL(path.join(client, 'patternRow.domain.js')).href);

  const { getDb, awaitReady } = require('../src/db');
  getDb(DMS_DB);
  await awaitReady();
  const APP = `file_intake_${Date.now()}`;
  const users = {
    admin: { id: 1, authed: true, email: 'admin@x', groups: [`${APP} Admin`] },
    dev: { id: 8, authed: true, email: 'dev@x', groups: ['Themers'] },   // edit-app on the app, manage-themes
    ana: { id: 5, authed: true, email: 'ana@x', groups: [] },            // use-app only
  };
  const root = createTestGraph(DMS_DB, { user: users.admin });
  await root.ready;
  const controller = root.controller;
  registerWriteCheck(content.FILE_KIND, content.fileWriteCheck((a, type, p) => controller.findByDataKey(a, [type], 'path', p).catch(() => null)));
  require('../src/plugins/themeRoutes').registerDraftWriteCheck({ controller });

  const authRules = deriveAuthRules({ instance: appInstanceFormat, formats: [fileFormat] });
  const authVocabulary = deriveAuthVocabulary({ self: PATTERN_ROW_DOMAIN, instance: appInstanceFormat, formats: [fileFormat] });
  const grants = { groups: { public: ['view-app'], authenticated: ['use-app'] }, users: { 8: ['edit-app'] } };
  const insert = async (type, data) => +(await controller.createData([APP, type, data], null))[0].id;
  const design = await insert('site|design:pattern', { name: 'Design', pattern_type: 'static_app', authRules, authVocabulary, authPermissions: grants });
  const SITE_SELF = [{ value: 'manage-themes', implies: ['read', 'edit'], fields: ['theme_refs'] }];
  const siteId = await insert('site:site', {
    site_name: 'intake test', patterns: [{ id: design }],
    authPermissions: { groups: { Themers: ['manage-themes'] } }, authVocabulary: { self: SITE_SELF, descendants: [] },
  });
  clearSnapshots();
  const graphs = {};
  const graphOf = (u) => graphs[u.id] || (graphs[u.id] = createTestGraph(DMS_DB, { user: u }));
  for (const u of Object.values(users)) await graphOf(u).ready;
  const draftId = +Object.keys((await graphOf(users.dev).callAsync(['dms', 'data', 'create'], [APP, 'site|theme_draft', { name: 'rye', theme: { layout: { wrapper: 'p-4' } }, files: {}, parent_id: siteId }])).jsonGraph.dms.data.byId).find((k) => k !== '$__path');
  assert(draftId > 0);

  const dms = express();
  dms.use(express.raw({ limit: '50mb', type: 'application/octet-stream' }));
  dms.use(express.json());
  dms.use((req, res, next) => { req.availAuthContext = { user: users[req.headers['x-test-user']] || null }; next(); });
  // the writes as the caller: the test graph for that user, the same routes /graph serves
  const routerFor = ({ user }) => ({ call: (p, a) => ({ subscribe: (ok, err) => graphOf(user).callAsync(p, a).then(ok, err) }) });
  intake.registerFileIntakeRoutes(dms, { controller, routerFor, fetchOptions: local });
  const server = await listen(dms);
  const api = async (who, method, p, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, {
      method, headers: { ...(who ? { 'x-test-user': who } : {}), ...(body === undefined ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }), ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const fileRow = async (p) => { const r = await controller.findByDataKey(APP, ['design|file'], 'path', p); return r && (typeof r.data === 'string' ? JSON.parse(r.data) : r.data); };
  const draftFiles = async () => { const [r] = await controller.getDataById([draftId], ['data'], APP); const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; return d.files || {}; };

  console.log('\nupload links');
  let link, draftLink;
  await t('signed out, or without the right to write the target: no link', async () => {
    assert.strictEqual((await api(null, 'POST', `/_dms/files/${APP}/upload_links`, { into: { static_app: 'design' } })).status, 401);
    assert.strictEqual((await api('ana', 'POST', `/_dms/files/${APP}/upload_links`, { into: { static_app: 'design' } })).status, 403);
    assert.strictEqual((await api('ana', 'POST', `/_dms/files/${APP}/upload_links`, { into: { theme_draft: draftId } })).status, 403);
    assert.strictEqual((await api('dev', 'POST', `/_dms/files/${APP}/upload_links`, { into: { static_app: 'nope' } })).status, 404);
    assert.strictEqual((await api('dev', 'POST', `/_dms/files/${APP}/upload_links`, { into: {} })).status, 400);
  });
  await t('an editor gets a link to the upload page, for a static app and for a draft', async () => {
    const r = await api('dev', 'POST', `/_dms/files/${APP}/upload_links`, { into: { static_app: 'design' }, note: 'Your logo, please\n(PNG or SVG)' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert(/^\/auth\/upload\?link=/.test(r.body.path), r.body.path);
    assert.strictEqual(r.body.target.name, 'Design');
    assert(Date.parse(r.body.expires_at) > Date.now() + 25 * 60 * 1000);
    link = r.body.link;
    const d = await api('dev', 'POST', `/_dms/files/${APP}/upload_links`, { into: { theme_draft: draftId } });
    assert.strictEqual(d.status, 200, JSON.stringify(d.body));
    draftLink = d.body.link;
  });
  await t('the page: the same account only; a forged, altered or expired link is refused', async () => {
    const mine = await api('dev', 'GET', `/_dms/files/uploads/${link}`);
    assert.strictEqual(mine.status, 200);
    assert.strictEqual(mine.body.note, 'Your logo, please (PNG or SVG)');
    assert.strictEqual(mine.body.target.kind, 'static_app');
    assert.strictEqual((await api(null, 'GET', `/_dms/files/uploads/${link}`)).status, 401);
    const other = await api('admin', 'GET', `/_dms/files/uploads/${link}`);
    assert.strictEqual(other.status, 403);
    assert.strictEqual(other.body.code, 'other_user');
    assert.strictEqual((await api('admin', 'POST', `/_dms/files/uploads/${link}?name=logo.png`, PNG)).status, 403);
    const [body, mac] = link.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), u: '1' })).toString('base64url');
    assert.strictEqual((await api('admin', 'GET', `/_dms/files/uploads/${forged}.${mac}`)).status, 410);
    const expired = intake.signLink({ a: APP, u: '8', k: 'static_app', t: 'design', n: '', f: '', e: Math.floor(Date.now() / 1000) - 5 });
    assert.strictEqual((await api('dev', 'GET', `/_dms/files/uploads/${expired}`)).status, 410);
    assert.strictEqual((await api('dev', 'GET', '/_dms/files/uploads/nonsense')).status, 410);
  });
  await t('a file arrives as a file row of the app; its type is judged by its bytes', async () => {
    const r = await api('dev', 'POST', `/_dms/files/uploads/${link}?name=${encodeURIComponent('Our Logo!.PNG')}`, PNG);
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.deepStrictEqual(r.body.files.map((f) => [f.path, !!f.created]), [['images/our-logo.png', true]]);
    const row = await fileRow('images/our-logo.png');
    assert.strictEqual(row.encoding, 'base64');
    assert.strictEqual(row.mime, 'image/png');
    assert(Buffer.from(row.content, 'base64').equals(PNG));
    const svg = await api('dev', 'POST', `/_dms/files/uploads/${link}?name=mark.txt`, Buffer.from(SVG));
    assert.strictEqual(svg.status, 200, JSON.stringify(svg.body));
    assert.strictEqual(svg.body.files[0].path, 'images/mark.svg');
    const again = await api('dev', 'POST', `/_dms/files/uploads/${link}?name=Our Logo!.PNG`, PNG);
    assert(again.body.files[0].unchanged);
  });
  await t('not a font or image, an SVG with script, too big: refused, nothing stored', async () => {
    const html = await api('dev', 'POST', `/_dms/files/uploads/${link}?name=x.png`, Buffer.from('<!doctype html><script>alert(1)</script>'));
    assert.strictEqual(html.status, 400);
    assert.strictEqual(html.body.code, 'file_type');
    const evil = await api('dev', 'POST', `/_dms/files/uploads/${link}?name=e.svg`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'));
    assert.strictEqual(evil.status, 400);
    assert(/event handler/.test(evil.body.error), evil.body.error);
    process.env.DMS_FILE_IN_MAX_BYTES = '30';
    const big = await api('dev', 'POST', `/_dms/files/uploads/${link}?name=big.png`, PNG);
    delete process.env.DMS_FILE_IN_MAX_BYTES;
    assert.strictEqual(big.status, 413);
    assert.strictEqual(await fileRow('images/x.png'), null);
    assert.strictEqual(await fileRow('images/e.svg'), null);
  });
  await t('into a draft: the draft\'s files, through its write check', async () => {
    const r = await api('dev', 'POST', `/_dms/files/uploads/${draftLink}?name=logo.svg`, Buffer.from(SVG));
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const files = await draftFiles();
    assert.deepStrictEqual(Object.keys(files), ['images/logo.svg']);
    assert.strictEqual(Buffer.from(files['images/logo.svg'].content, 'base64').toString(), SVG);
    const ico = await api('dev', 'POST', `/_dms/files/uploads/${draftLink}?name=f.ico`, Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 0, 0, 0, 0]));
    assert.strictEqual(ico.status, 400, 'the draft check refuses what a theme can\'t carry');
    assert(/only fonts/.test(ico.body.error), ico.body.error);
  });
  await t('a link outlives no right: once the grant is gone, the upload is refused', async () => {
    const saved = users.dev.groups;
    users.dev.groups = [];
    clearSnapshots();
    const r = await api('dev', 'POST', `/_dms/files/uploads/${draftLink}?name=late.png`, PNG);
    users.dev.groups = saved;
    clearSnapshots();
    assert.strictEqual(r.status, 403);
  });

  await t('the content origin serves an uploaded SVG as image/svg+xml under a sandboxing policy', async () => {
    const s = await listen(content.createContentApp({ controller, bridge: () => null }));
    const res = await fetch(`http://127.0.0.1:${s.address().port}/_app/${APP}/design/images/mark.svg`);
    s.close();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('content-type'), 'image/svg+xml');
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    const csp = res.headers.get('content-security-policy');
    assert(/default-src 'none'/.test(csp) && /\bsandbox\b/.test(csp) && !/script-src/.test(csp), csp);
  });

  console.log('\nimport by URL');
  await t('a private address is refused for the route too, before anything is fetched', async () => {
    // the route's own guard, not the tests' local allowance
    const strict = express();
    strict.use(express.json());
    strict.use((req, res, next) => { req.availAuthContext = { user: users.dev }; next(); });
    intake.registerFileIntakeRoutes(strict, { controller, routerFor });
    const s = await listen(strict);
    const before = hits;
    for (const url of [`${base}/logo.png`, `https://127.0.0.1:${net.address().port}/logo.png`, 'https://169.254.169.254/', 'https://[::1]/x.png']) {
      const res = await fetch(`http://127.0.0.1:${s.address().port}/_dms/files/${APP}/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, into: { static_app: 'design' } }) });
      const b = await res.json();
      assert.strictEqual(res.status, 400, url);
      assert(['private_address', 'not_https', 'bad_port'].includes(b.code), `${url}: ${b.code}`);
    }
    assert.strictEqual(hits, before, 'the local server was never reached');
    s.close();
  });
  await t('who may: signed out 401, a reader 403 (and nothing fetched)', async () => {
    const before = hits;
    assert.strictEqual((await api(null, 'POST', `/_dms/files/${APP}/import`, { url: `${base}/logo.png`, into: { static_app: 'design' } })).status, 401);
    assert.strictEqual((await api('ana', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/logo.png`, into: { static_app: 'design' } })).status, 403);
    assert.strictEqual(hits, before);
  });
  await t('an image into the app, at a path asked for (its extension follows the bytes)', async () => {
    const r = await api('dev', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/redirect`, into: { static_app: 'design' }, path: 'brand/logo.jpg' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.files[0].path, 'brand/logo.png');
    assert((await fileRow('brand/logo.png')) !== null);
    const bad = await api('dev', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/page.html`, into: { static_app: 'design' } });
    assert.strictEqual(bad.body.code, 'file_type');
    const evil = await api('dev', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/evil.svg`, into: { static_app: 'design' } });
    assert.strictEqual(evil.body.code, 'file_type');
  });
  await t('a font stylesheet into the app: its latin font files, and the @font-face text', async () => {
    const r = await api('dev', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/fonts.css`, into: { static_app: 'design' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.deepStrictEqual(r.body.files.map((f) => f.path).sort(), ['fonts/fraunces-400-700.woff2', 'fonts/fraunces-400-italic.woff2']);
    assert.deepStrictEqual(r.body.families, ['Fraunces']);
    assert(/font-family: "Fraunces";[\s\S]*src: url\("fonts\/fraunces-400-700\.woff2"\) format\("woff2"\)/.test(r.body.font_face_css), r.body.font_face_css);
    assert(!/cyr/.test(JSON.stringify(r.body)));
    assert((await fileRow('fonts/fraunces-400-700.woff2')).mime === 'font/woff2');
  });
  await t('a font stylesheet into a draft: the theme `fonts` entries, a draft path each', async () => {
    const r = await api('dev', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/fonts.css`, into: { theme_draft: draftId } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.theme_fonts[0].type, 'face');
    assert.strictEqual(r.body.theme_fonts[0].sources[0].url, './fonts/fraunces-400-700.woff2');
    assert.strictEqual(r.body.theme_fonts[0].weight, '400 700');
    assert(Object.keys(await draftFiles()).includes('fonts/fraunces-400-700.woff2'));
    // the entries pass the draft check as they are
    const { checkDraft } = require('../src/plugins/themeRelease');
    const [row] = await controller.getDataById([draftId], ['data'], APP);
    const d = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
    assert.deepStrictEqual(checkDraft({ ...d, theme: { ...d.theme, fonts: r.body.theme_fonts } }, { publish: true }).problems, []);
  });
  await t('one file for several weights (a variable font) is stored once, named for its weights', async () => {
    const r = await api('dev', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/variable.css`, into: { static_app: 'design' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.deepStrictEqual(r.body.files.map((f) => f.path), ['fonts/vary-400-700.woff2']);
    assert.strictEqual((r.body.font_face_css.match(/vary-400-700\.woff2/g) || []).length, 2);
  });
  await t('a stylesheet naming a font file on a private address: refused', async () => {
    const r = await api('dev', 'POST', `/_dms/files/${APP}/import`, { url: `${base}/bad-fonts.css`, into: { static_app: 'design' } });
    assert.strictEqual(r.body.code, 'private_address');
  });

  server.close();
  net.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch((e) => { console.error(e); process.exit(1); });
