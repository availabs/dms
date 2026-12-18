/**
 * Per-site CSS compiled by the server (src/css/siteCss.js).
 * Task: src/dms/planning/tasks/current/server-compiled-site-css.md
 *
 * Covers:
 *   1. A site's sheet has the core candidates, the candidates of the code theme its pattern selects (not another
 *      theme's), that theme's @theme tokens, and the classes saved in its content rows.
 *   2. Cached rows inside a section's element-data (`data`, `externalSource`, …) are not scanned.
 *   3. A sheet built before the app's first content scan finishes is rebuilt once it has (complete, not partial).
 *   4. A saved row with a new class (the controller's change notification) rebuilds the sheet with it; the hash
 *      changes and the new sheet is on disk.
 *   5. A restart (fresh module) loads the saved scan, catches up from the change log, and is complete at once.
 *   6. applyToHtml points the build's `<link data-dms-site-css>` at the sheet, with the in-browser compiler
 *      while partial; the routes serve the hashed sheet (immutable) and the site's current one (ETag, 304).
 *   6b. The site route, asked during an app's first content scan, waits for it and answers complete
 *      (DMS_CSS_SITE_WAIT_MS=0: at once, partial).
 *   9. The first sheet asked for after a pattern switches theme already has the new theme's classes (the request waits
 *      for the rebuild: design_to_live_page_round_2.md P5); after a content change the old sheet is served at once.
 *   7. A plugin the site turns on adds its release's `classes.txt` to the sheet (a version-less activation takes the
 *      current version); turning it off takes them out again.
 *
 * Needs the app's Tailwind (dms-template's node_modules); skips when it isn't there.
 * Database: DMS_TEST_DB=dms-sqlite-test (default) or dms-postgres-test.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const DB_NAME = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DB_NAME;
const CSS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'site-css-'));
process.env.DMS_CSS_DIR = CSS_DIR;
process.env.DMS_PLUGINS_DIR = path.join(CSS_DIR, 'plugins');

const TEST_APP = 'sitecss' + Date.now();
const SITE_TYPE = 'prod';
const USER = { id: 1, email: 'test@test.com', groups: ['admin'] };

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// a class's selector as it appears in minified CSS
const sel = (c) => '.' + c.replace(/[^\w-]/g, ch => '\\' + ch);
const fresh = () => {
  for (const k of Object.keys(require.cache)) if (k.includes(`${path.sep}src${path.sep}css${path.sep}`)) delete require.cache[k];
  return require('../src/css/siteCss');
};

async function waitComplete(siteCss, site) {
  for (let i = 0; i < 100; i++) {
    const s = await siteCss.sheetFor(site);
    if (s && !s.partial) return s;
    await sleep(100);
  }
  return siteCss.sheetFor(site);
}
async function waitHashChange(siteCss, site, hash) {
  for (let i = 0; i < 100; i++) {
    const s = await siteCss.sheetFor(site);
    if (s && s.hash !== hash) return s;
    await sleep(100);
  }
  return siteCss.sheetFor(site);
}

async function main() {
  try { require.resolve('@tailwindcss/node'); require.resolve('@tailwindcss/oxide'); require.resolve('tailwindcss/package.json'); }
  catch { console.log('SKIP test-site-css: Tailwind is not installed where dms-server can load it'); process.exit(0); }

  const { createController } = require('../src/routes/dms/dms.controller');
  const { getDb, awaitReady } = require('../src/db');
  getDb(DB_NAME);
  await awaitReady();   // the change log table is made by the database's init
  const controller = createController(DB_NAME);
  const siteCss = fresh();
  controller.setNotifyChange((app, msg) => siteCss.noteChange(app, msg));

  // a small manifest, as vite-plugins/dmsCssCandidates.js writes one
  const manifestFile = path.join(CSS_DIR, 'manifest', 'css-candidates.json');
  fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
  fs.writeFileSync(manifestFile, JSON.stringify({
    version: 1,
    tailwind: JSON.parse(fs.readFileSync(path.join(path.dirname(require.resolve('@tailwindcss/node')), '..', 'package.json'), 'utf8')).version,
    input: '@import "tailwindcss";\n@custom-variant dark (&:where(.dark, .dark *));\n',
    defaultTailwind: [],
    core: ['flex', 'p-4'],
    themes: {
      brand: { candidates: ['text-[#123456]'], tailwind: ['@theme { --color-brandink: #ff0000; }'] },
      other: { candidates: ['text-[#654321]'], tailwind: [] },
    },
  }));
  const site = { app: TEST_APP, type: SITE_TYPE, manifestFile };

  await controller.createData([TEST_APP, `${SITE_TYPE}:site`, { site_name: 'CSS test' }], USER, null);
  const [docsPattern] = await controller.createData([TEST_APP, `${SITE_TYPE}|docs:pattern`, { name: 'docs', theme: { selectedTheme: 'brand' } }], USER, null);
  await controller.createData([TEST_APP, 'docs|component', {
    element: {
      'element-type': 'Card',
      'element-data': JSON.stringify({
        columns: [{ name: 'a', valueClass: 'md:grid-cols-[1fr_2fr] bg-brandink p-4' }],
        data: [{ a: 'grid-cols-[9fr_9fr]' }],                       // cached rows: never scanned
        externalSource: { columns: [{ name: 'x', note: 'w-[777px]' }] },
      }),
    },
  }], USER, null);

  console.log('\n1–3. first sheet and the content scan');
  const first = await siteCss.sheetFor(site);
  check('a sheet comes back at once', !!first && typeof first.css === 'string');
  const done = await waitComplete(siteCss, site);
  check('complete after the scan', done && !done.partial);
  check('has core candidates', done.css.includes('.flex{') && done.css.includes(sel('p-4')));
  check('has the selected theme\'s candidates', done.css.includes(sel('text-[#123456]')));
  check('not another theme\'s', !done.css.includes(sel('text-[#654321]')));
  check('has a content class', done.css.includes(sel('md:grid-cols-[1fr_2fr]')));
  check('a content class using the theme\'s @theme token', done.css.includes(sel('bg-brandink')) && /--color-brandink:\s*(#ff0000|red)/i.test(done.css));
  check('cached rows are not scanned', !done.css.includes(sel('grid-cols-[9fr_9fr]')));
  check('source metadata is not scanned', !done.css.includes(sel('w-[777px]')));
  check('the sheet is on disk', fs.existsSync(path.join(CSS_DIR, TEST_APP, SITE_TYPE, `${done.hash}.css`)));

  console.log('\n4. a saved row with a new class');
  await controller.createData([TEST_APP, 'docs|page', { title: 'New', sections: [], layout: 'lg:col-span-[7]' }], USER, null);
  const after = await waitHashChange(siteCss, site, done.hash);
  check('the sheet is rebuilt', after.hash !== done.hash);
  check('with the new class', after.css.includes(sel('lg:col-span-[7]')));
  check('the new sheet is on disk', fs.existsSync(path.join(CSS_DIR, TEST_APP, SITE_TYPE, `${after.hash}.css`)));

  console.log('\n5. a restart');
  await sleep(2500);   // the content set is saved 2 s after the last change
  const saved = JSON.parse(fs.readFileSync(path.join(CSS_DIR, TEST_APP, 'content.json'), 'utf8'));
  check('the content scan is saved with its revision', saved.candidates.includes('lg:col-span-[7]') && saved.revision > 0);
  const restarted = fresh();
  // written while the server was "down": only the change log has it
  await controller.createData([TEST_APP, 'docs|page', { title: 'Offline', sections: [], layout: 'xl:gap-[13px]' }], USER, null);
  let r = await restarted.sheetFor(site);
  for (let i = 0; i < 50 && (!r || r.partial); i++) { await sleep(100); r = await restarted.sheetFor(site); }
  r = await waitComplete(restarted, site);
  check('complete without a rescan', r && !r.partial && r.css.includes(sel('lg:col-span-[7]')));
  check('caught up from the change log', r.css.includes(sel('xl:gap-[13px]')));

  console.log('\n5b. a deploy whose manifest no longer has a class the content uses');
  check('the saved content set keeps classes that are also core (p-4)', saved.candidates.includes('p-4') && saved.v === 2);
  const manifest2 = path.join(CSS_DIR, 'manifest2', 'css-candidates.json');
  fs.mkdirSync(path.dirname(manifest2), { recursive: true });
  const m2 = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  m2.core = ['flex'];   // p-4 is no longer core
  fs.writeFileSync(manifest2, JSON.stringify(m2));
  const s2 = await waitComplete(restarted, { ...site, manifestFile: manifest2 });
  check('the content class is still in the sheet', s2.css.includes(sel('p-4')));
  // a saved scan of the old format (without v) is rescanned, not trusted
  const old = JSON.parse(fs.readFileSync(path.join(CSS_DIR, TEST_APP, 'content.json'), 'utf8'));
  fs.writeFileSync(path.join(CSS_DIR, TEST_APP, 'content.json'), JSON.stringify({ revision: old.revision, candidates: [] }));
  const rescanned = fresh();
  const s3 = await waitComplete(rescanned, site);
  check('a saved scan of an older format is rescanned', s3.css.includes(sel('md:grid-cols-[1fr_2fr]')));

  console.log('\n6. head and routes');
  const html = '<head><link rel="stylesheet" data-dms-site-css href="https://api.example/_dms/css/site/a/b.css"></head>';
  const out = siteCss.applyToHtml(html, siteCss.headInfo(after));
  check('the link points at the hashed sheet', out.includes(`href="/_dms/css/${TEST_APP}/${SITE_TYPE}/${after.hash}.css"`) && !out.includes('tailwindcss/browser'));
  const partialOut = siteCss.applyToHtml(html, siteCss.headInfo({ ...after, partial: true }));
  check('partial: the in-browser compiler comes with it', partialOut.includes('@tailwindcss/browser@') && partialOut.includes('text/tailwindcss'));
  check('no sheet: the build\'s link stays', siteCss.applyToHtml(html, siteCss.headInfo(null)) === html);

  const express = require('express');
  const app = express();
  siteCss.registerRoutes(app, { defaultManifest: () => manifestFile });
  const server = app.listen(0);
  const port = server.address().port;
  const get = (p, headers = {}) => new Promise((resolve, reject) => {
    http.get({ port, path: p, headers }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); }).on('error', reject);
  });
  const hashed = await get(`/_dms/css/${TEST_APP}/${SITE_TYPE}/${after.hash}.css`);
  check('hashed sheet: 200, immutable', hashed.status === 200 && /immutable/.test(hashed.headers['cache-control']) && hashed.body.length > 100);
  const named = await get(`/_dms/css/site/${TEST_APP}/${SITE_TYPE}.css`);
  check('site sheet: 200 with an ETag', named.status === 200 && !!named.headers.etag);
  const again = await get(`/_dms/css/site/${TEST_APP}/${SITE_TYPE}.css`, { 'If-None-Match': named.headers.etag });
  check('site sheet: 304 when unchanged', again.status === 304);
  const bad = await get(`/_dms/css/${TEST_APP}/${SITE_TYPE}/nothex.css`);
  check('a name that isn\'t a hash is not served', bad.status === 404 || bad.status === 200 && bad.body === '' || bad.status >= 400);
  server.close();

  console.log('\n6b. the site route during a first content scan (a Netlify page has no in-browser compiler to fall back on)');
  const firstRequest = async (env) => {
    await sleep(2500);   // an earlier module's delayed save of the content set must not land after the delete
    fs.rmSync(path.join(CSS_DIR, TEST_APP, 'content.json'), { force: true });   // a server that never scanned this app
    if (env == null) delete process.env.DMS_CSS_SITE_WAIT_MS; else process.env.DMS_CSS_SITE_WAIT_MS = env;
    // a slow content scan (a big app's takes seconds): each batch of the full scan waits 1.5 s
    const db = getDb(DB_NAME);
    const query = db.query;
    db.query = async function (sql, ...rest) {
      if (/ORDER BY id LIMIT/.test(String(sql))) await sleep(1500);
      return query.call(this, sql, ...rest);
    };
    const mod = fresh();
    const a = express();
    mod.registerRoutes(a, { defaultManifest: () => manifestFile });
    const srv = a.listen(0);
    const p = srv.address().port;
    const res = await new Promise((resolve, reject) => {
      http.get({ port: p, path: `/_dms/css/site/${TEST_APP}/${SITE_TYPE}.css` }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body: b })); }).on('error', reject);
    });
    srv.close();
    db.query = query;
    return res;
  };
  const waited = await firstRequest(null);
  check('waits: the first answer is the complete sheet', waited.status === 200 && !/-p"$/.test(waited.headers.etag || '') && /max-age=60/.test(waited.headers['cache-control']));
  check('waits: with the content classes', waited.body.includes(sel('md:grid-cols-[1fr_2fr]')) && waited.body.includes(sel('xl:gap-[13px]')));
  const noWait = await firstRequest('0');
  check('DMS_CSS_SITE_WAIT_MS=0: answers at once, partial and briefly cached', noWait.status === 200 && /-p"$/.test(noWait.headers.etag || '') && /max-age=10/.test(noWait.headers['cache-control']));
  delete process.env.DMS_CSS_SITE_WAIT_MS;
  await sleep(3000);   // let the last scan finish before the folder goes

  console.log('\n7. a plugin the site turns on');
  // an installed release, as the installer leaves it (store.js releaseIndex)
  const rel = path.join(process.env.DMS_PLUGINS_DIR, 'csstest', '1.0.0');
  fs.mkdirSync(rel, { recursive: true });
  fs.writeFileSync(path.join(rel, 'classes.txt'), 'bg-[var(--plugin-bg)]\nmax-md:text-[31px]\nnot-a-class\n');
  fs.writeFileSync(path.join(rel, 'index.json'), JSON.stringify({ name: 'csstest', version: '1.0.0', entries: { classes: 'classes.txt' }, files: [{ path: 'classes.txt' }] }));
  fs.writeFileSync(path.join(rel, '.dms-release.json'), '{}');
  fs.writeFileSync(path.join(process.env.DMS_PLUGINS_DIR, 'csstest', 'current.json'), JSON.stringify({ version: '1.0.0' }));
  const before = await waitComplete(siteCss, site);
  check('not in the sheet before it is turned on', !before.css.includes(sel('bg-[var(--plugin-bg)]')));
  const [act] = await controller.createData([TEST_APP, `${SITE_TYPE}|csstest:plugin_activation`, { plugin: 'csstest', enabled: true }], USER, null);
  const on = await waitHashChange(siteCss, site, before.hash);
  check('turned on: the plugin\'s classes are in the sheet', on.css.includes(sel('bg-[var(--plugin-bg)]')) && on.css.includes(sel('max-md:text-[31px]')));
  check('the sheet names the plugin and its version', (on.plugins || []).includes('csstest 1.0.0'));
  await controller.setDataById(act.id, { enabled: false }, USER, TEST_APP, `${SITE_TYPE}|csstest:plugin_activation`);
  const off = await waitHashChange(siteCss, site, on.hash);
  check('turned off: they are gone again', !off.css.includes(sel('bg-[var(--plugin-bg)]')) && !(off.plugins || []).length);

  console.log('\n8. a theme published from a draft (plugins/themeRelease.js; agent-themes-from-chat.md P3)');
  {
    const release = require('../src/plugins/themeRelease');
    const draft = (bg) => ({ name: 'drafted_theme', theme: { layout: { wrapper: `${bg} min-h-[41vh]` }, button: { styles: [{ name: 'default', button: 'px-[17px] rounded-[7px]' }] } } });
    const v1 = release.publishDraft({ draft: draft('bg-[#0b3d5c]'), draftId: 1, app: TEST_APP, user: USER, dir: process.env.DMS_PLUGINS_DIR });
    const v2 = release.publishDraft({ draft: draft('bg-[#5c0b3d]'), draftId: 1, app: TEST_APP, user: USER, dir: process.env.DMS_PLUGINS_DIR });
    check('two versions built', v1.version === '1.0.0' && v2.version === '1.1.0', JSON.stringify([v1.version, v2.version]));
    const store = require('../src/plugins/store');
    store.setCurrentVersion('drafted_theme', '1.1.0', process.env.DMS_PLUGINS_DIR);
    const before8 = await waitComplete(siteCss, site);
    const [act8] = await controller.createData([TEST_APP, `${SITE_TYPE}|drafted_theme:plugin_activation`, { plugin: 'drafted_theme', enabled: true, version: '1.0.0' }], USER, null);
    const on8 = await waitHashChange(siteCss, site, before8.hash);
    check('switched to 1.0.0: its classes.txt is in the sheet', on8.css.includes(sel('bg-[#0b3d5c]')) && on8.css.includes(sel('min-h-[41vh]')) && on8.css.includes(sel('px-[17px]')));
    check('the version the site is on, not the current one', !on8.css.includes(sel('bg-[#5c0b3d]')) && (on8.plugins || []).includes('drafted_theme 1.0.0'));
    await controller.setDataById(act8.id, { version: '1.1.0' }, USER, TEST_APP, `${SITE_TYPE}|drafted_theme:plugin_activation`);
    const v2on = await waitHashChange(siteCss, site, on8.hash);
    check('switched to 1.1.0: its classes replace them', v2on.css.includes(sel('bg-[#5c0b3d]')) && !v2on.css.includes(sel('bg-[#0b3d5c]')));
  }

  console.log('\n9. the first page after a theme switch');
  {
    const settled = await waitComplete(siteCss, site);
    await controller.setDataById(docsPattern.id, { theme: { selectedTheme: 'other' } }, USER, TEST_APP, `${SITE_TYPE}|docs:pattern`);
    const firstAfter = await siteCss.sheetFor(site);
    check('the first sheet after the switch has the new theme\'s classes', firstAfter.hash !== settled.hash
      && firstAfter.css.includes(sel('text-[#654321]')) && !firstAfter.css.includes(sel('text-[#123456]')));
    await controller.createData([TEST_APP, 'docs|page', { title: 'Later', sections: [], layout: 'gap-[19px]' }], USER, null);
    const firstAfterContent = await siteCss.sheetFor(site);
    check('after a content change the old sheet is served at once (rebuilt in the background)', firstAfterContent.hash === firstAfter.hash);
    const rebuilt = await waitHashChange(siteCss, site, firstAfter.hash);
    check('…and then rebuilt with the new class', rebuilt.css.includes(sel('gap-[19px]')));
  }

  fs.rmSync(CSS_DIR, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
