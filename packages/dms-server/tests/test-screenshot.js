/**
 * page_screenshot (src/screenshot; library task agent-design-systems-full-method.md, P8). No database and nothing on
 * the internet: the routes get an injected controller, judge and renderer; the browser part runs only when
 * playwright-core and a Chromium are found, against local servers.
 *
 *   - which origins a screenshot may open: the server's own, DMS_PUBLIC_URL, the extra list, a hub's `<tenant>.<root>`
 *     for that tenant's app only; never the request's Host header, another tenant, an alias domain or any other site
 *   - the rule per request in the page: allowed origins fetched, public https sub-resources proxied, the rest refused
 *   - the route: a path renders on the server's own origin; a full URL elsewhere refused; a static app's working files
 *     only for an editor (through a preview link), live files for a reader; as_user gets a session for that caller only,
 *     given only to the site's origin; the per-user limit; the record design_check reads
 *   - without a browser: a 501 that says what to install
 *   - with a browser: an off-site image, an off-site redirect of an image and of the page itself never reach the other
 *     server; the image comes back as a PNG
 *
 * Run: node tests/test-screenshot.js
 */
process.env.DMS_AUTH_MODE = 'enforce';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const express = require('express');

delete process.env.DMS_PUBLIC_URL;
delete process.env.DMS_SCREENSHOT_SITE_ORIGINS;
delete process.env.DMS_APP_CONTENT_ORIGIN;
delete process.env.DMS_MULTI_TENANT;
delete process.env.VITE_DMS_MULTI_TENANT;
delete process.env.DMS_ROOT_DOMAIN;
delete process.env.HOST;
process.env.DMS_APP_CONTENT_PORT = '5999';

const origins = require('../src/screenshot/origins');
const shot = require('../src/screenshot');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${String(e.stack || e).split('\n').slice(0, 6).join('\n      ')}`); }
};
const listen = (app, host = '127.0.0.1') => new Promise((res) => { const s = app.listen(0, host, () => res(s)); });
const withEnv = async (vars, fn) => {
  const old = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v == null) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally { for (const [k, v] of Object.entries(old)) { if (v == null) delete process.env[k]; else process.env[k] = v; } }
};

async function run() {
  console.log('\nwhich origins a screenshot may open');
  await t('the server itself, DMS_PUBLIC_URL and the extra list; nothing else on a single-site server', async () => {
    const port = 5020;
    const ok = (o) => origins.isSiteOrigin(o, 'bakery', { port, appForHost: async () => 'bakery' });
    assert(await ok('http://127.0.0.1:5020'));
    assert(await ok('http://localhost:5020/some/page'));
    for (const o of ['http://127.0.0.1:5021', 'http://127.0.0.1:22', 'http://169.254.169.254', 'https://evil.example.com', 'http://10.0.0.1:5020',
      'file:///etc/passwd', 'http://user:pw@127.0.0.1:5020', 'javascript:alert(1)', 'not a url']) {
      assert(!(await ok(o)), `${o} allowed`);
    }
    await withEnv({ DMS_PUBLIC_URL: 'https://site.example.org/', DMS_SCREENSHOT_SITE_ORIGINS: 'http://localhost:5173, junk' }, async () => {
      assert(await ok('https://site.example.org'));
      assert(await ok('http://localhost:5173'));
      assert(!(await ok('https://other.example.org')));
    });
    await withEnv({ HOST: '10.1.2.3' }, async () => {
      assert.deepStrictEqual(origins.selfOrigins(port), ['http://10.1.2.3:5020']);
      assert(!(await ok('http://127.0.0.1:5020')), 'a server bound to one address is only that');
    });
  });
  await t('a hub: <tenant>.<root> for that tenant\'s app only, on https or the server\'s port; no alias domain', async () => {
    await withEnv({ DMS_MULTI_TENANT: '1', DMS_ROOT_DOMAIN: 'hub.example.org' }, async () => {
      const appForHost = async (h) => ({ 'bakery.hub.example.org': 'bakery', 'other.hub.example.org': 'other', 'hub.example.org': 'hub' })[h.split(':')[0]] || null;
      const ok = (o, app = 'bakery') => origins.isSiteOrigin(o, app, { port: 5020, appForHost });
      assert(await ok('https://bakery.hub.example.org'));
      assert(await ok('http://bakery.hub.example.org:5020'));
      assert(!(await ok('https://other.hub.example.org')), 'another tenant');
      assert(!(await ok('https://bakery.hub.example.org:8443')), 'an odd port');
      assert(!(await ok('https://bakery-bakes.com')), 'an alias domain');
      assert(!(await ok('https://bakery.hub.example.org.evil.com')));
      assert(await ok('https://hub.example.org', 'hub'));
    });
  });
  await t('the request policy: allowed origins, proxied public https sub-resources, everything else refused', () => {
    const allowed = new Set(['http://127.0.0.1:5020']);
    const p = (u, o = {}) => origins.requestPolicy(u, { allowed, siteApp: 'bakery', ...o });
    assert.strictEqual(p('http://127.0.0.1:5020/graph', { method: 'POST' }), 'allowed');
    assert.strictEqual(p('http://127.0.0.1:5999/_app/bakery/design/index.html', { navigation: true }), 'allowed', 'the content origin');
    assert.strictEqual(p('ws://127.0.0.1:5020/sync'), 'allowed');
    assert.strictEqual(p('https://fonts.gstatic.com/s/x.woff2'), 'proxy');
    for (const [u, o] of [['https://fonts.gstatic.com/', { navigation: true }], ['https://api.example.com/x', { method: 'POST' }],
      ['http://cdn.example.com/x.png', {}], ['https://cdn.example.com:8443/x.png', {}], ['http://127.0.0.1:22/', {}],
      ['http://169.254.169.254/latest/meta-data/', {}], ['ws://evil.example.com/', {}], ['file:///etc/passwd', {}], ['data:text/html,x', {}]]) {
      assert.strictEqual(p(u, o), 'refuse', u);
    }
  });
  await t('per-app content origins: only this app\'s', () => {
    return withEnv({ DMS_APP_CONTENT_ORIGIN: 'https://{app}--{instance}.content.example.org' }, () => {
      const allowed = new Set(['https://site.example.org']);
      assert(origins.isContentUrl('https://bakery--design.content.example.org/x', 'bakery', allowed));
      assert(!origins.isContentUrl('https://other--design.content.example.org/x', 'bakery', allowed));
      assert(!origins.isContentUrl('https://evil.example.org/x', 'bakery', allowed));
    });
  });

  console.log('\nthe routes');
  const users = { dev: { id: 1, email: 'dev@example.com', project: 'bakery' }, reader: { id: 2, email: 'reader@example.com' }, busy: { id: 3, email: 'busy@example.com' } };
  const files = new Map([['dms-app.json', { path: 'dms-app.json', content: JSON.stringify({ entry: 'index.html' }), encoding: 'utf8' }]]);
  const controller = {
    findPatternRows: async (app, inst) => (app === 'bakery' && inst === 'design' ? [{ id: 9, type: 'site|design:pattern', data: { pattern_type: 'static_app' } }] : []),
    findByDataKey: async (app, types, key, value) => (files.has(value) ? { id: 10, type: types[0], data: JSON.stringify(files.get(value)) } : null),
  };
  const authorize = async ({ verb, user }) => ({ allow: user && (verb === 'read' || user.id === 1), reason: 'no grant' });
  const calls = [];
  let finalUrl = null;   // where the page ended up (null: where it was sent)
  const render = async (url, opts) => { calls.push({ url, opts }); return opts.widths.map((w) => ({ width: w, height: 800, page_height: 1200, mime: 'image/png', data: Buffer.from('png'), status: 200, final_url: finalUrl || url, blocked: [] })); };
  const sessions = [];
  const shotsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-shots-'));
  const PORT = 5020;
  const appSrv = express();
  appSrv.use(express.json());
  appSrv.use((req, res, next) => { req.availAuthContext = { user: users[req.headers['x-test-user']] || null }; next(); });
  shot.registerScreenshotRoutes(appSrv, { port: () => PORT, controller, authorize, render, sessionFor: async (u) => { sessions.push(u.id); return `token-for-${u.id}`; }, shotsDir: () => shotsDir, appForHost: async () => 'bakery' });
  const server = await listen(appSrv);
  const api = async (who, method, p, body, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, {
      method, headers: { ...(who ? { 'x-test-user': who } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  await t('signed in only', async () => {
    assert.strictEqual((await api(null, 'POST', '/_dms/screenshot/bakery', { path: '/' })).status, 401);
  });
  await t('a path renders on the server\'s own origin, signed out, at both widths', async () => {
    calls.length = 0;
    const r = await api('reader', 'POST', '/_dms/screenshot/bakery', { path: '/bakery/home' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(calls[0].url, `http://127.0.0.1:${PORT}/bakery/home`);
    assert.deepStrictEqual(calls[0].opts.widths, [1280, 390]);
    assert.strictEqual(calls[0].opts.token, null);
    assert.strictEqual(r.body.rendered_as, 'signed_out');
    assert.strictEqual(r.body.images[0].data, Buffer.from('png').toString('base64'));
  });
  await t('the Host header names nothing: a spoofed Host still renders on the server\'s own origin', async () => {
    calls.length = 0;
    const r = await api('reader', 'POST', '/_dms/screenshot/bakery', { path: '/x' }, { Host: '169.254.169.254', 'X-Forwarded-Host': 'evil.example.com' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(new URL(calls[0].url).origin, `http://127.0.0.1:${PORT}`);
    assert(![...calls[0].opts.allowed].some((o) => /169\.254|evil/.test(o)), [...calls[0].opts.allowed].join(' '));
  });
  await t('a full URL elsewhere, or a site_origin that isn\'t the site\'s, never opens', async () => {
    calls.length = 0;
    for (const p of ['https://evil.example.com/', 'http://169.254.169.254/latest/meta-data/', `http://127.0.0.1:${PORT + 1}/`, '//evil.example.com/x', 'file:///etc/passwd']) {
      const r = await api('reader', 'POST', '/_dms/screenshot/bakery', { path: p });
      assert.strictEqual(r.status, 400, p);
    }
    assert.strictEqual(calls.length, 0);
    const r = await api('reader', 'POST', '/_dms/screenshot/bakery', { path: '/x', site_origin: 'https://evil.example.com' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(new URL(calls[0].url).origin, `http://127.0.0.1:${PORT}`, 'falls back to the server itself');
    const rel = await api('reader', 'POST', '/_dms/screenshot/bakery', { path: 'x' });
    assert.strictEqual(rel.status, 400);
  });
  await t('bad widths and y are refused', async () => {
    for (const body of [{ widths: [100] }, { widths: [1280, 390, 800, 600] }, { widths: 'wide' }, { y: -1 }]) {
      assert.strictEqual((await api('reader', 'POST', '/_dms/screenshot/bakery', { path: '/', ...body })).status, 400, JSON.stringify(body));
    }
  });
  await t('as_user: a session made for that caller, handed only to the site\'s origin', async () => {
    calls.length = 0; sessions.length = 0;
    const r = await api('dev', 'POST', '/_dms/screenshot/bakery', { path: '/admin', as_user: true, widths: [1280] });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(sessions, [1]);
    assert.strictEqual(calls[0].opts.token, 'token-for-1');
    assert.deepStrictEqual(calls[0].opts.tokenOrigins, [`http://127.0.0.1:${PORT}`]);
    assert.strictEqual(r.body.rendered_as, 'user');
    assert(!JSON.stringify(r.body).includes('token-for-1'), 'the session is never returned');
  });
  await t('draft: a page\'s draft through the editor, as the caller; says which it rendered (round 2, P4)', async () => {
    assert.strictEqual((await api('dev', 'POST', '/_dms/screenshot/bakery', { path: '/edit/home', draft: true })).status, 400, 'needs as_user');
    assert.strictEqual((await api('dev', 'POST', '/_dms/screenshot/bakery', { static_app: 'design', draft: true, as_user: true })).status, 400);
    calls.length = 0;
    const r = await api('dev', 'POST', '/_dms/screenshot/bakery', { path: '/edit/home', draft: true, as_user: true, widths: [1280] });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.rendered, 'draft');
    assert.strictEqual(calls[0].opts.hideEditChrome, true);
    // the editor sent someone who may not edit on to the page
    finalUrl = `http://127.0.0.1:${PORT}/home`;
    const sent = await api('reader', 'POST', '/_dms/screenshot/bakery', { path: '/edit/home', draft: true, as_user: true, widths: [1280] });
    finalUrl = null;
    assert.strictEqual(sent.body.rendered, 'published');
    const plain = await api('dev', 'POST', '/_dms/screenshot/bakery', { path: '/home', widths: [1280] });
    assert.strictEqual(plain.body.rendered, undefined);
    assert.strictEqual(calls[calls.length - 1].opts.hideEditChrome, false);
  });
  await t('a static app: an editor gets the working files by a preview link; a reader the live files; the token never returned', async () => {
    calls.length = 0;
    const r = await api('dev', 'POST', '/_dms/screenshot/bakery', { static_app: 'design', file: 'design-system/theme.html' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.source, 'working');
    assert.match(calls[0].url, /^http:\/\/127\.0\.0\.1:5999\/_app_preview\/[^/]+\/bakery\/design\/design-system\/theme\.html$/);
    assert.strictEqual(r.body.url, 'http://127.0.0.1:5999/_app_preview/…/bakery/design/design-system/theme.html');
    assert(calls[0].opts.allowed.has('http://127.0.0.1:5999'));
    const rr = await api('reader', 'POST', '/_dms/screenshot/bakery', { static_app: 'design', file: 'index.html' });
    assert.strictEqual(rr.body.source, 'live');
    assert.strictEqual(calls[1].url, 'http://127.0.0.1:5999/_app/bakery/design/index.html');
    assert.strictEqual((await api('reader', 'POST', '/_dms/screenshot/bakery', { static_app: 'design', source: 'working' })).status, 403);
    assert.strictEqual((await api('dev', 'POST', '/_dms/screenshot/bakery', { static_app: 'design', as_user: true })).status, 400);
    assert.strictEqual((await api('dev', 'POST', '/_dms/screenshot/bakery', { static_app: 'design', file: '../../etc/passwd' })).status, 400);
    assert.strictEqual((await api('dev', 'POST', '/_dms/screenshot/bakery', { static_app: 'nope' })).status, 404);
  });
  await t('the record design_check reads: per file, per width, for the working files', async () => {
    await api('dev', 'POST', '/_dms/screenshot/bakery', { static_app: 'design', widths: [390] });
    const r = await api('reader', 'GET', '/_dms/screenshot/bakery/shots?static_app=design');
    assert.strictEqual(r.status, 200);
    assert(r.body.shots['design-system/theme.html'].desktop && r.body.shots['design-system/theme.html'].mobile);
    assert(r.body.shots['index.html'].mobile, 'the entry, by the manifest');
    assert(r.body.shots['index.html'].desktop, 'a live render counts while nothing is published (live is the working files)');
    assert(fs.existsSync(path.join(shotsDir, 'bakery.json')));
  });
  await t('the per-user limit', async () => {
    await withEnv({ DMS_SCREENSHOT_PER_USER: '2' }, async () => {
      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await api('busy', 'POST', '/_dms/screenshot/bakery', { path: '/' })).status);
      assert.deepStrictEqual(codes, [200, 200, 429]);
    });
  });
  server.close();

  console.log('\nthe browser');
  await t('no browser: a 501 that says what to install', async () => {
    const render = require('../src/screenshot/render');
    await withEnv({ DMS_SCREENSHOT_CHROME: '/nonexistent/chromium' }, async () => {
      let err = null;
      try { await render.renderShots('http://127.0.0.1:1/', { allowed: new Set(), siteApp: 'x', widths: [1280], maxHeight: 4000, maxBytes: 3e6, timeoutMs: 5000 }); } catch (e) { err = e; }
      assert(err, 'refused');
      assert.strictEqual(err.status, 501);
      assert.strictEqual(err.code, 'no_browser');
      assert.match(err.message, /npm install playwright-core/);
      await render.closeBrowser();
    });
  });

  let browserOk = true;
  try { const r = require('../src/screenshot/render'); r.executablePath(r.loadChromium()); } catch (e) { browserOk = false; console.log(`  - skipped the real-browser checks: ${e.message.slice(0, 120)}`); }
  if (browserOk) {
    // "elsewhere": a second server on another loopback address, which must never be reached
    let leaks = 0;
    const other = await listen(express().use((req, res) => { leaks++; res.type('image/png').end(Buffer.alloc(10)); }), '127.0.0.2').catch(() => null);
    const otherBase = other ? `http://127.0.0.2:${other.address().port}` : 'http://127.0.0.2:9';
    const site = express();
    site.get('/page', (req, res) => res.type('html').send(`<!doctype html><html><body style="margin:0;background:#2a6">
      <h1 style="font:48px sans-serif;color:white;padding:40px">Hello</h1>
      <img src="${otherBase}/leak.png"><img src="/redir.png"><iframe src="${otherBase}/frame"></iframe>
      <script>fetch('${otherBase}/xhr').catch(()=>{}); location.hash = 'ok';</script></body></html>`));
    site.get('/redir.png', (req, res) => res.redirect(302, `${otherBase}/leak2.png`));
    site.get('/away', (req, res) => res.redirect(302, `${otherBase}/`));
    const s = await listen(site);
    const own = `http://127.0.0.1:${s.address().port}`;
    const render = require('../src/screenshot/render');
    const opts = { allowed: new Set([own]), siteApp: 'x', widths: [1280, 390], maxHeight: 4000, maxBytes: 3e6, timeoutMs: 20000, proxy: async () => { throw new Error('no internet in tests'); } };
    await t('a page renders at both widths; nothing off-site is reached (image, redirect, frame, fetch)', async () => {
      const out = await render.renderShots(`${own}/page`, opts);
      assert.strictEqual(out.length, 2);
      assert.deepStrictEqual(out.map((o) => o.width), [1280, 390]);
      for (const o of out) assert.strictEqual(o.data.subarray(1, 4).toString(), 'PNG');
      assert.strictEqual(leaks, 0, `${leaks} requests reached the other server`);
      assert(out[0].blocked.some((u) => u.includes('/leak2.png')), `the redirect was refused: ${out[0].blocked.join(' ')}`);
    });
    await t('a page that redirects off-site is refused', async () => {
      let err = null;
      try { await render.renderShots(`${own}/away`, { ...opts, widths: [1280] }); } catch (e) { err = e; }
      assert(err && [400, 502].includes(err.status), err && err.message);
      assert.strictEqual(leaks, 0);
    });
    await t('a draft render hides the editor\'s own controls (data-dms-edit-chrome)', async () => {
      const ed = express().get('/', (req, res) => res.type('html').send(`<!doctype html><body style="margin:0;background:#fff">
        <h1 style="height:300px;margin:0">Draft</h1><div data-dms-edit-chrome style="height:900px;background:#000">editor bar</div></body>`));
      const e = await listen(ed);
      const o = `http://127.0.0.1:${e.address().port}`;
      const [hidden] = await render.renderShots(`${o}/`, { ...opts, allowed: new Set([o]), widths: [1280], fullPage: true, hideEditChrome: true });
      assert.strictEqual(hidden.edit_chrome_hidden, 1);
      assert(hidden.page_height < 1000, `the editor's element took no room: ${hidden.page_height}`);
      const [shown] = await render.renderShots(`${o}/`, { ...opts, allowed: new Set([o]), widths: [1280], fullPage: true });
      assert.strictEqual(shown.edit_chrome_hidden, undefined);
      assert(shown.page_height >= 1200, `${shown.page_height}`);
      e.close();
    });
    await t('a large image is scaled down under the cap', async () => {
      const big = express().get('/', (req, res) => res.type('html').send(`<!doctype html><body style="margin:0">${Array.from({ length: 60 }, (_, i) => `<div style="height:60px;background:hsl(${i * 37} 80% 50%)">${'noise '.repeat(80)}</div>`).join('')}</body>`));
      const b = await listen(big);
      const o = `http://127.0.0.1:${b.address().port}`;
      const [img] = await render.renderShots(`${o}/`, { ...opts, allowed: new Set([o]), widths: [1280], fullPage: true, maxBytes: 200_000 });
      assert(img.scaled, 'scaled');
      assert(img.data.length <= 200_000, `${img.data.length} bytes`);
      assert.strictEqual(img.page_height, 3600);
      b.close();
    });
    await render.closeBrowser();
    s.close();
    if (other) other.close();
  }

  fs.rmSync(shotsDir, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch((e) => { console.error(e); process.exit(1); });
