/**
 * Theme drafts built into plugin releases (src/plugins/themeRelease.js, themeRoutes.js; agent-themes-from-chat.md P3).
 *
 * No database: the routes run on an express app with stub auth (a header names the user; user 1 holds manage-themes
 * on site `siteA`) and a stub controller holding the draft rows. Covers: the draft check (names, files by type and
 * magic bytes, caps, markup and script URLs, prototype keys, font sources, unresolved references); the generated
 * client entry with a hostile theme (it is imported and must give the theme back unchanged, with no side effect);
 * classes.txt and index.json; publish: immutable versions, the name owned by the site that built it, a name taken by
 * a URL-installed plugin refused, the current version set and nothing else; the routes' 401 / 403 / 404; the URL
 * installer still refuses an unsigned release.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const express = require('express');
const { pathToFileURL } = require('url');
const release = require('../src/plugins/themeRelease');
const store = require('../src/plugins/store');
const { registerThemeRoutes } = require('../src/plugins/themeRoutes');
const { registerFileRoutes } = require('../src/plugins/routes');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};

// smallest files that pass the magic-byte check
const WOFF2 = Buffer.concat([Buffer.from('wOF2'), crypto.randomBytes(60)]).toString('base64');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(40)]).toString('base64');

const good = () => ({
  name: 'harbor',
  theme: {
    layout: { wrapper: 'bg-[#0b3d5c] text-white min-h-screen' },
    button: { options: { activeStyle: 0 }, styles: [{ name: 'default', button: 'px-4 py-2 rounded-[6px] bg-[#f2b134]' }] },
    logo: { img: './images/logo.png' },
    fonts: [
      { type: 'google', href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap' },
      { type: 'face', family: 'Harbor Sans', weight: 400, display: 'swap', sources: [{ url: './fonts/harbor.woff2', format: 'woff2' }] },
    ],
  },
  files: { 'fonts/harbor.woff2': { content: WOFF2 }, 'images/logo.png': { content: PNG } },
});

async function run() {
  console.log('\ndraft check');
  await t('a good draft has no problems; its classes are listed, its file references are not', async () => {
    const r = release.checkDraft(good(), { publish: true });
    assert.deepStrictEqual(r.problems, []);
    assert(r.classes.includes('bg-[#0b3d5c]') && r.classes.includes('rounded-[6px]'));
    assert(!r.classes.some(c => c.startsWith('./')));
    assert.deepStrictEqual(r.refs, ['./fonts/harbor.woff2', './images/logo.png']);
  });
  const problemsOf = (mut, opts) => { const d = good(); mut(d); return release.checkDraft(d, opts).problems.join(' | '); };
  await t('names: lowercase, digits, underscores', async () => {
    assert.match(problemsOf(d => { d.name = 'Harbor Theme'; }), /name/);
    assert.match(problemsOf(d => { d.name = '../x'; }), /name/);
  });
  await t('markup, script URLs and documents in data URLs are refused anywhere in the theme', async () => {
    assert.match(problemsOf(d => { d.theme.layout.wrapper = 'p-4 </style><script>alert(1)</script>'; }), /contains "<"/);
    assert.match(problemsOf(d => { d.theme.logo.link = 'JavaScript:alert(1)'; }), /javascript: URL/);
    assert.match(problemsOf(d => { d.theme.logo.img = 'data:text/html;base64,PHNjcmlwdD4='; }), /data: URL/);
    assert.match(problemsOf(d => { d.theme.x = { 'a<b': 'p-1' }; }), /theme key/);
  });
  await t('prototype keys are refused', async () => {
    const d = good();
    d.theme = JSON.parse('{"__proto__": {"polluted": "yes"}, "layout": {"constructor": "x"}}');
    const p = release.checkDraft(d).problems.join(' | ');
    assert.match(p, /__proto__: not allowed/);
    assert.match(p, /constructor: not allowed/);
    assert.strictEqual({}.polluted, undefined);
  });
  await t('files: fonts and images only, checked by their bytes; an SVG only as a plain drawing; CSS and JS refused', async () => {
    assert.match(problemsOf(d => { d.files['images/x.svg'] = { content: Buffer.from('<svg onload="alert(1)"/>').toString('base64') }; }), /plain drawing.*event handler/);
    assert.match(problemsOf(d => { d.files['images/x.svg'] = { content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64') }; }), /plain drawing.*<script>/);
    assert.match(problemsOf(d => { d.files['images/x.svg'] = { content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.org/t.png"/></svg>').toString('base64') }; }), /plain drawing.*links to/);
    assert.match(problemsOf(d => { d.files['images/x.svg'] = { content: Buffer.from('<html><body>not svg</body></html>').toString('base64') }; }), /isn't a svg file/);
    const plain = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#a33"/></linearGradient></defs><circle cx="5" cy="5" r="4" fill="url(#g)"/></svg>';
    assert.doesNotMatch(problemsOf(d => { d.files['images/mark.svg'] = { content: Buffer.from(plain).toString('base64') }; }), /mark\.svg/);
    assert.match(problemsOf(d => { d.files['app.js'] = { content: Buffer.from('alert(1)').toString('base64') }; }), /only fonts/);
    assert.match(problemsOf(d => { d.files['images/fake.png'] = { content: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') }; }), /isn't a png file/);
    assert.match(problemsOf(d => { d.files['../up.png'] = { content: PNG }; }), /isn't a file path/);
    assert.match(problemsOf(d => { d.files['.hidden/x.png'] = { content: PNG }; }), /isn't a file path/);
    assert.match(problemsOf(d => { d.files['images/b.png'] = { content: 'not base64!!' }; }), /not base64/);
  });
  await t('size caps: one file, all files, the theme', async () => {
    const big = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(release.LIMITS.fileBytes)]).toString('base64');
    assert.match(problemsOf(d => { d.files['fonts/big.woff2'] = { content: big }; }), /at most 1048576/);
    assert.match(problemsOf(d => { for (let i = 0; i < 41; i++) d.files[`images/${i}.png`] = { content: PNG }; }), /at most 40/);
    assert.match(problemsOf(d => { d.theme.blob = 'x'.repeat(release.LIMITS.stringChars + 1); }), /at most 8000/);
    assert.match(problemsOf(d => { d.theme.big = Array.from({ length: 200 }, () => 'y'.repeat(7000)); }), /bytes as JSON/);
  });
  await t('fonts: stylesheets from font services only; faces from draft files or a font service; no tailwind blocks', async () => {
    assert.match(problemsOf(d => { d.theme.fonts[0].href = 'https://evil.example/steal.css'; }), /fonts\[0\]\.href/);
    assert.match(problemsOf(d => { d.theme.fonts[0].href = 'http://fonts.googleapis.com/css2?family=Inter'; }), /fonts\[0\]\.href/);
    assert.match(problemsOf(d => { d.theme.fonts[1].sources[0].url = 'https://evil.example/f.woff2'; }), /sources\[0\]\.url/);
    assert.match(problemsOf(d => { d.theme.fonts[1].sources[0].url = './images/logo.png'; }), /a font file/);
    assert.match(problemsOf(d => { d.theme.fonts[1].family = 'X; } body { display:none'; }), /family/);
    assert.match(problemsOf(d => { d.theme.fonts.push({ type: 'tailwind', content: '@theme { --color-x: red; }' }); }), /tailwind/);
  });
  await t('a reference to a missing file: a warning while drafting, a problem to publish', async () => {
    const d = good(); delete d.files['images/logo.png'];
    const draftCheck = release.checkDraft(d);
    assert.deepStrictEqual(draftCheck.problems, []);
    assert.match(draftCheck.warnings.join(' '), /images\/logo\.png/);
    assert.match(release.checkDraft(d, { publish: true }).problems.join(' '), /doesn't have/);
  });

  console.log('\nbuilder');
  const hostile = {
    name: 'hostile',
    theme: {
      a: '"; globalThis.__pwned = 1; //',
      b: '`${globalThis.__pwned = 2}`',
      c: "'); globalThis.__pwned = 3; ('",
      d: 'line\u2028separator\u2029paragraph',
      e: '\\"); globalThis.__pwned = 4; //',
      f: '*/ globalThis.__pwned = 5; /*',
      g: '\n globalThis.__pwned = 6;',
      'h"]; globalThis.__pwned = 7; ["': 'p-1',
      nested: [{ x: 'rounded-[3px] \\u0022' }],
    },
  };
  await t('a hostile theme comes back from the generated entry unchanged, and runs nothing', async () => {
    const built = release.buildRelease(hostile, '1.0.0');
    const entry = built.files.get('theme.mjs').toString();
    assert(!entry.includes('<') && !/[\u2028\u2029]/.test(entry), 'no "<" or line separators in the entry');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-entry-'));
    fs.writeFileSync(path.join(tmp, 'theme.mjs'), entry);
    const mod = await import(pathToFileURL(path.join(tmp, 'theme.mjs')).href);
    assert.strictEqual(globalThis.__pwned, undefined);
    const got = {};
    mod.default.register({ registerThemes: (m) => Object.assign(got, m) });
    assert.deepStrictEqual(Object.keys(got), ['hostile']);
    assert.deepStrictEqual(await got.hostile(), hostile.theme);
    assert.strictEqual(globalThis.__pwned, undefined);
    assert.deepStrictEqual([mod.default.name, mod.default.version, mod.default.api], ['hostile', '1.0.0', '^1.0']);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  await t('the entry has the same text whatever the theme, but for the four JSON strings', async () => {
    const a = release.clientEntry({ name: 'n', version: '1.0.0', theme: { x: 'p-1' }, files: [] }).split('\n');
    const b = release.clientEntry({ name: 'n', version: '1.0.0', theme: hostile.theme, files: ['files/a.png'] }).split('\n');
    const differ = a.map((l, i) => (l === b[i] ? null : i)).filter(i => i !== null);
    assert.deepStrictEqual(differ, [3, 4]);   // THEME and FILES only
  });
  await t('"./<path>" becomes the release file URL; classes.txt and index.json as `dms plugin pack` writes them', async () => {
    const built = release.buildRelease(good(), '2.3.0');
    assert.deepStrictEqual([...built.files.keys()].sort(), ['classes.txt', 'files/fonts/harbor.woff2', 'files/images/logo.png', 'theme.json', 'theme.mjs']);
    const classes = built.files.get('classes.txt').toString().trim().split('\n');
    assert(classes.includes('bg-[#f2b134]') && !classes.some(c => c.startsWith('./')));
    for (const f of built.index.files) {
      const b = built.files.get(f.path);
      assert.strictEqual(f.size, b.length);
      assert.strictEqual(f.sha512, crypto.createHash('sha512').update(b).digest('hex'));
    }
    assert.deepStrictEqual(built.index.entries, { client: 'theme.mjs', ssr: 'theme.mjs', classes: 'classes.txt' });
    assert.deepStrictEqual(built.index.contributes, { themes: ['harbor'] });
    assert.deepStrictEqual(require('../src/plugins/index').validateManifest(built.index, { release: true }), []);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-entry-'));
    fs.writeFileSync(path.join(tmp, 'theme.mjs'), built.files.get('theme.mjs'));
    // the server render defines window (and location): the store folder's file: URL still gives the served path
    globalThis.window = globalThis.window || {};
    globalThis.location = new URL('http://site.test/page');
    const mod = await import(pathToFileURL(path.join(tmp, 'theme.mjs')).href);
    delete globalThis.location; delete globalThis.window;
    let loader; mod.default.register({ registerThemes: (m) => { loader = m.harbor; } });
    const theme = await loader();
    assert.strictEqual(theme.logo.img, '/_dms/plugins/harbor/2.3.0/files/images/logo.png');
    assert.strictEqual(theme.fonts[1].sources[0].url, '/_dms/plugins/harbor/2.3.0/files/fonts/harbor.woff2');
    assert.strictEqual(theme.layout.wrapper, 'bg-[#0b3d5c] text-white min-h-screen');
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  await t('a draft with problems is not built', async () => {
    assert.throws(() => release.buildRelease({ ...good(), theme: { x: '<b>' } }, '1.0.0'), /problems/);
  });

  console.log('\npublish and the routes');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-release-'));
  const rows = new Map([
    [10, { id: 10, app: 'siteA', type: 'prod|theme_draft', data: good() }],
    [11, { id: 11, app: 'siteA', type: 'prod|theme_draft', data: { ...good(), theme: { x: '<script>' } } }],
    [12, { id: 12, app: 'siteA', type: 'prod|page', data: good() }],
    [20, { id: 20, app: 'siteB', type: 'prod|theme_draft', data: good() }],
  ]);
  const controller = {
    getDataById: async (ids, attrs, app) => ids.map(id => rows.get(id)).filter(r => r && r.app === app),
  };
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { const id = +req.headers['x-user'] || 0; req.user = id ? { id, email: `u${id}@x` } : null; next(); });
  registerFileRoutes(app, { dir });
  registerThemeRoutes(app, {
    dir, controller,
    requireUser: (req, res) => req.user || (res.status(401).json({ error: 'sign in' }), null),
    siteCan: async (site, user, perms) => perms.includes('manage-themes') && ((site === 'siteA' && user.id === 1) || (site === 'siteB' && user.id === 2)),
  });
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, p, { user, body } = {}) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(user ? { 'x-user': String(user) } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* text */ }
    return { status: res.status, text, json, headers: res.headers };
  };

  await t('signed out 401; without manage-themes on the site 403', async () => {
    assert.strictEqual((await call('POST', '/_dms/themes/siteA/drafts/10/publish')).status, 401);
    assert.strictEqual((await call('POST', '/_dms/themes/siteA/drafts/10/publish', { user: 2 })).status, 403);
    assert.strictEqual((await call('GET', '/_dms/themes/siteA/drafts/10/check', { user: 2 })).status, 403);
    assert(!fs.existsSync(path.join(dir, 'harbor')));
  });
  await t('only the site\'s own theme drafts: another site\'s row or another kind is 404', async () => {
    assert.strictEqual((await call('GET', '/_dms/themes/siteA/drafts/20/check', { user: 1 })).status, 404);
    assert.strictEqual((await call('GET', '/_dms/themes/siteA/drafts/12/check', { user: 1 })).status, 404);
    assert.strictEqual((await call('POST', '/_dms/themes/siteA/drafts/20/publish', { user: 1 })).status, 404);
  });
  await t('check: what publish would find, and the version it would make', async () => {
    const r = await call('GET', '/_dms/themes/siteA/drafts/10/check', { user: 1 });
    assert.strictEqual(r.status, 200, r.text);
    assert.strictEqual(r.json.ok, true);
    assert.strictEqual(r.json.next_version, '1.0.0');
    const bad = await call('GET', '/_dms/themes/siteA/drafts/11/check', { user: 1 });
    assert.strictEqual(bad.json.ok, false);
  });
  await t('a draft with problems is not published', async () => {
    const r = await call('POST', '/_dms/themes/siteA/drafts/11/publish', { user: 1 });
    assert.strictEqual(r.status, 400);
    assert(r.json.problems.length);
  });
  let v1Index;
  await t('publish: 1.0.0, made current, its files served; then 1.1.0', async () => {
    const r = await call('POST', '/_dms/themes/siteA/drafts/10/publish', { user: 1 });
    assert.strictEqual(r.status, 200, r.text);
    assert.deepStrictEqual([r.json.name, r.json.version, r.json.client_url], ['harbor', '1.0.0', '/_dms/plugins/harbor/1.0.0/client.js']);
    assert.strictEqual(store.currentVersion('harbor', dir), '1.0.0');
    v1Index = fs.readFileSync(path.join(dir, 'harbor', '1.0.0', 'index.json'), 'utf8');
    const entry = await call('GET', '/_dms/plugins/harbor/1.0.0/client.js');
    assert.strictEqual(entry.status, 200);
    const font = await call('GET', '/_dms/plugins/harbor/1.0.0/files/fonts/harbor.woff2');
    assert.strictEqual(font.status, 200);
    assert.strictEqual(font.headers.get('content-type'), 'font/woff2');
    assert.strictEqual((await call('GET', '/_dms/plugins/harbor/1.0.0/.dms-release.json')).status, 404);
    rows.get(10).data.theme.layout.wrapper = 'bg-[#123456]';
    const r2 = await call('POST', '/_dms/themes/siteA/drafts/10/publish', { user: 1 });
    assert.strictEqual(r2.json.version, '1.1.0');
    assert.strictEqual(store.currentVersion('harbor', dir), '1.1.0');
  });
  await t('versions are immutable: publishing 1.0.0 again is refused and changes nothing', async () => {
    const r = await call('POST', '/_dms/themes/siteA/drafts/10/publish', { user: 1, body: { version: '1.0.0' } });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'harbor', '1.0.0', 'index.json'), 'utf8'), v1Index);
    assert(fs.readFileSync(path.join(dir, 'harbor', '1.0.0', 'classes.txt'), 'utf8').includes('bg-[#0b3d5c]'));
    assert(!fs.readFileSync(path.join(dir, 'harbor', '1.0.0', 'classes.txt'), 'utf8').includes('bg-[#123456]'));
  });
  await t('the name belongs to the site that built it: another site\'s draft of that name is refused', async () => {
    const r = await call('POST', '/_dms/themes/siteB/drafts/20/publish', { user: 2 });
    assert.strictEqual(r.status, 409, r.text);
    assert.match(r.json.error, /taken/);
    assert.deepStrictEqual(store.listInstalled(dir).find(p => p.name === 'harbor').versions.sort(), ['1.0.0', '1.1.0']);
  });
  await t('a name a URL-installed plugin has is refused', async () => {
    const other = path.join(dir, 'urlplugin', '1.0.0');
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, '.dms-release.json'), JSON.stringify({ url: 'https://x/index.json' }));
    fs.writeFileSync(path.join(other, 'index.json'), JSON.stringify({ name: 'urlplugin', version: '1.0.0' }));
    assert.throws(() => release.publishDraft({ draft: { ...good(), name: 'urlplugin' }, app: 'siteA', dir }), /taken/);
  });
  await t('the releases list: the site\'s own theme plugins only', async () => {
    const r = await call('GET', '/_dms/themes/siteA/releases', { user: 1 });
    assert.deepStrictEqual(r.json, [{ name: 'harbor', versions: ['1.0.0', '1.1.0'], current: '1.1.0' }]);
    assert.deepStrictEqual((await call('GET', '/_dms/themes/siteB/releases', { user: 2 })).json, []);
  });

  console.log('\nthe URL installer is unchanged');
  await t('an unsigned remote release is still refused without DMS_PLUGIN_ALLOW_UNSIGNED', async () => {
    const prev = process.env.DMS_PLUGIN_ALLOW_UNSIGNED;
    delete process.env.DMS_PLUGIN_ALLOW_UNSIGNED;
    delete require.cache[require.resolve('../src/plugins/installer')];
    const { installRelease } = require('../src/plugins/installer');
    const built = release.buildRelease({ ...good(), name: 'remote_theme' }, '1.0.0');
    const fetchImpl = async (url) => {
      const body = url.endsWith('index.json') ? Buffer.from(JSON.stringify(built.index)) : built.files.get(new URL(url).pathname.replace(/^\/r\//, ''));
      return { ok: !!body, status: body ? 200 : 404, headers: { get: () => null }, arrayBuffer: async () => body };
    };
    await assert.rejects(installRelease({ url: 'https://elsewhere.example/r/index.json', dir, fetchImpl }), /no signature verifier/);
    assert(!fs.existsSync(path.join(dir, 'remote_theme')));
    if (prev !== undefined) process.env.DMS_PLUGIN_ALLOW_UNSIGNED = prev;
  });

  srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
