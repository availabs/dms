/**
 * Web analytics, part of every app (src/dms/planning/tasks/current/platform-web-analytics.md):
 *   - the per-app table (db/table-resolver.js ensureAnalyticsTable), both split modes' names;
 *   - the public collector POST /_dms/visits (and the first path, /_dms/analytics/events): app + type routing, the drops (unknown app, a type
 *     the app doesn't have, tracking off, another app's host, the rate limit),
 *     the stored flags (bot_ua, bot_viewport, bot_hint, unverified_host, dev_host), listing a host clearing unverified_host;
 *   - the Settings routes /_dms/apps/:app/analytics(/top|/settings): 401 / 403 / manage-themes, counts
 *     that leave flagged rows out;
 *   - headTag(req) for the SSR page head.
 * The caller and the judge are stubbed (`x-user` header; grants per app), as in test-app-routes.js; the
 * database is real (DMS_TEST_DB, default dms-sqlite-test).
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');

const DB_NAME = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DB_NAME;
delete process.env.DMS_MULTI_TENANT;
delete process.env.VITE_DMS_MULTI_TENANT;
process.env.DMS_ANALYTICS_RATE_PER_MIN = '40';
delete process.env.NODE_ENV;

const STAMP = Date.now();
const APP = `analytics${STAMP}`;        // its hosts come from a hosted site + its allowed list
const OPEN_APP = `analyticsopen${STAMP}`; // no hosts known anywhere: rows stored as unverified_host
process.env.DMS_APP = APP;
process.env.DMS_TYPE = 'prod';

const USERS = {
  1: { id: 1, email: 'themes@test', grants: { [APP]: ['manage-themes'], [OPEN_APP]: ['manage-themes'] } },
  2: { id: 2, email: 'nobody@test', grants: {} },
};

const stub = (rel, exports) => {
  const file = require.resolve(path.join('../src/routes', rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('auth/requestUser', {
  requireUser: (req, res) => {
    const u = USERS[req.get('x-user')];
    if (!u) { res.status(401).json({ error: 'sign in' }); return null; }
    return u;
  },
});
stub('auth', { siteCan: async (app, user, verbs) => verbs.some(v => (user.grants[app] || []).includes(v)) });

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); }
}

const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  bot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};
let seq = 0;
const ev = (over = {}) => ({
  name: 'pageview', url: `https://www.example-site.org/page/${++seq}`, hostname: 'www.example-site.org',
  referrer: 'https://www.google.com/search?q=x', title: 'A page', screen: '1920x1080', language: 'en-US',
  session_id: `s-${over.session || 'a'}`, ts: Date.now(), ...over,
});

async function main() {
  const { createController } = require('../src/routes/dms/dms.controller');
  const { getDb, awaitReady } = require('../src/db');
  const resolver = require('../src/db/table-resolver');
  const db = getDb(DB_NAME);
  await awaitReady();
  const ctl = createController(DB_NAME);
  await ctl.createData([APP, 'prod:site', { site_name: 'Analytics test' }], { id: 1, email: 'test@test' }, null);
  await ctl.createData([APP, 'staging:site', { site_name: 'Analytics test (staging)' }], { id: 1, email: 'test@test' }, null);
  await ctl.createData([OPEN_APP, 'prod:site', { site_name: 'Open analytics test' }], { id: 1, email: 'test@test' }, null);

  // a hosted site serving www.example-site.org, built for APP
  const sitesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-sites-'));
  fs.mkdirSync(path.join(sitesDir, 'example', 'builds', 'b1', 'client'), { recursive: true });
  fs.writeFileSync(path.join(sitesDir, 'example', 'site.json'), JSON.stringify({ hosts: ['www.example-site.org', '*.example-site.org'], live: 'b1' }));
  fs.writeFileSync(path.join(sitesDir, 'example', 'builds', 'b1', 'client', 'deploy-info.json'), JSON.stringify({ env: { VITE_DMS_APP: APP, VITE_DMS_TYPE: 'prod' } }));

  const express = require('express');
  const server = express();
  const analytics = require('../src/routes/analytics');
  analytics.registerAnalyticsCollector(server, { sitesDir });
  server.use(express.json());
  analytics.registerAnalyticsRoutes(server);
  const http = server.listen(0);
  const base = `http://127.0.0.1:${http.address().port}`;

  const post = async (body, headers = {}, route = '/_dms/visits') => {
    const res = await fetch(`${base}${route}`, {
      method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'content-type': 'text/plain;charset=UTF-8', 'user-agent': UA.chromeWin, ...headers },
    });
    return { status: res.status, json: await res.json(), cors: res.headers.get('access-control-allow-origin') };
  };
  const call = async (method, p, { user, body } = {}) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(user ? { 'x-user': String(user) } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text };
  };
  const tableOf = (app) => resolver.resolveAnalyticsTable(app, db.type, 'per-app').fullName;
  const rowsOf = async (app) => (await db.query(`SELECT * FROM ${tableOf(app)} ORDER BY id`)).rows;
  const isBot = (v) => v === true || v === 1;   // Postgres boolean, SQLite 0/1
  const collect = require('../src/routes/analytics/collect');
  const chrome = (v) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;

  console.log('\nthe per-app table');
  await t('names: per-app and legacy, Postgres and SQLite', async () => {
    assert.strictEqual(resolver.resolveAnalyticsTable('My-App', 'postgres', 'per-app').fullName, 'dms_my_app.analytics');
    assert.strictEqual(resolver.resolveAnalyticsTable('My-App', 'sqlite', 'per-app').fullName, 'analytics__my_app');
    assert.strictEqual(resolver.resolveAnalyticsTable('x', 'postgres', 'legacy').fullName, 'dms.analytics');
    assert.strictEqual(resolver.resolveAnalyticsTable('x', 'sqlite', 'legacy').fullName, 'analytics');
  });

  console.log('\nthe collector');
  await t('a bad body is a 400; an unknown app or a type it lacks is dropped', async () => {
    assert.strictEqual((await post('not json')).status, 400);
    const unknown = await post({ app: 'no_such_app_x', type: 'prod', events: [ev()] });
    assert.deepStrictEqual([unknown.json.ok, unknown.json.dropped], [false, 1]);
    const badType = await post({ app: APP, type: 'nope', events: [ev()] });
    assert.match(badType.json.reason, /not a site/);
  });
  await t('first pageview creates the app\'s table and writes a clean row, by app and type', async () => {
    const r = await post({ app: APP, type: 'prod', events: [ev({ session: 'one' })] }, { origin: 'https://www.example-site.org' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.inserted, 1);
    assert.strictEqual(r.cors, '*');
    const [row] = await rowsOf(APP);
    assert.strictEqual(row.app, APP);
    assert.strictEqual(row.type, 'prod');
    assert.strictEqual(row.session_id, 's-one');
    assert.strictEqual(row.flags, '');
    assert.strictEqual(row.browser, 'Chrome');
    assert.strictEqual(row.device, 'desktop');
    assert.strictEqual(row.referrer_domain, 'google.com');
    assert.match(row.url_path, /^\/page\/\d+$/);
  });
  await t('the first path, /_dms/analytics/events, still answers (builds made before the rename)', async () => {
    const r = await post({ app: APP, type: 'prod', events: [ev({ url: 'https://www.example-site.org/oldpath' })] }, { origin: 'https://www.example-site.org' }, '/_dms/analytics/events');
    assert.strictEqual(r.json.inserted, 1);
    assert.ok((await rowsOf(APP)).some(x => x.url_path === '/oldpath'));
  });
  await t('the other site type of the same app goes to the same table under its own type', async () => {
    await post({ app: APP, type: 'staging', events: [ev({ session: 'stg', hostname: 'staging.example-site.org', url: 'https://staging.example-site.org/x' })] }, { origin: 'https://staging.example-site.org' });
    const rows = await rowsOf(APP);
    assert.strictEqual(rows[rows.length - 1].type, 'staging');
  });
  await t('bots are stored flagged, not dropped: bot_viewport, bot_ua, bot_hint', async () => {
    await post({ app: APP, type: 'prod', events: [ev({ session: 'crawler', screen: '412x915' })] }, { origin: 'https://www.example-site.org' });
    await post({ app: APP, type: 'prod', events: [ev({ session: 'google' })] }, { origin: 'https://www.example-site.org', 'user-agent': UA.bot });
    await post({ app: APP, type: 'prod', events: [ev({ session: 'hint', bot_hint: true })] }, { origin: 'https://www.example-site.org' });
    await post({ app: APP, type: 'prod', events: [ev({ session: 'phone', screen: '390x844' })] }, { origin: 'https://www.example-site.org', 'user-agent': UA.iphone });
    const rows = await rowsOf(APP);
    const bySession = Object.fromEntries(rows.map(r => [r.session_id, r]));
    assert.strictEqual(bySession['s-crawler'].flags, 'bot_viewport');
    assert.match(bySession['s-google'].flags, /bot_ua/);
    assert.strictEqual(bySession['s-hint'].flags, 'bot_hint');
    assert.strictEqual(bySession['s-phone'].flags, '', 'a real phone is not a bot');
    assert.strictEqual(bySession['s-phone'].device, 'mobile');
    for (const s of ['s-crawler', 's-google', 's-hint']) assert.ok(isBot(bySession[s].bot), `${s} has bot set`);
    assert.ok(!isBot(bySession['s-phone'].bot));
  });
  await t('bot_stale: a Chrome far behind the newest in the app\'s own traffic', async () => {
    const store = require('../src/routes/analytics/store');
    const S_APP = `analyticsstale${STAMP}`;
    await ctl.createData([S_APP, 'prod:site', { site_name: 'Stale' }], USERS[1], null);
    await store.writeSettings(S_APP, { allowed_hosts: ['stale.example.org'] }, USERS[1]);
    // the app's recent traffic: 25 rows on Chrome 158 (written directly: the collector's limit is 40 a minute here)
    await store.insertRows(S_APP, Array.from({ length: 25 }, (_, i) => collect.buildRow(
      ev({ session: `cur${i}`, hostname: 'stale.example.org', url: `https://stale.example.org/p${i}` }),
      { app: S_APP, type: 'prod', ip: '10.1.1.1', userAgent: chrome(158) })));
    store.forgetSettings(S_APP);
    assert.strictEqual(await store.newestChromeFor(S_APP), 158);
    const send = (v, p) => post({ app: S_APP, type: 'prod', events: [ev({ session: `v${v}`, hostname: 'stale.example.org', url: `https://stale.example.org${p}` })] },
      { origin: 'https://stale.example.org', 'user-agent': chrome(v) });
    await send(145, '/old');
    await send(152, '/a_little_behind');
    const by = Object.fromEntries((await rowsOf(S_APP)).map(r => [r.url_path, r]));
    assert.strictEqual(by['/old'].flags, 'bot_stale');
    assert.ok(isBot(by['/old'].bot));
    assert.strictEqual(by['/a_little_behind'].flags, '');
    assert.ok(!isBot(by['/a_little_behind'].bot));
  });
  await t('a table made before the bot column gets it on first use, set from the stored flags', async () => {
    const store = require('../src/routes/analytics/store');
    const O_APP = `analyticsold${STAMP}`;
    const row = (p, ua) => collect.buildRow(ev({ url: `https://o.example.org${p}`, hostname: 'o.example.org' }), { app: O_APP, type: 'prod', ip: '10.3.3.3', userAgent: ua });
    await store.insertRows(O_APP, [row('/crawler', UA.bot), row('/person', UA.chromeWin), { ...row('/elsewhere', UA.chromeWin), flags: 'unverified_host' }]);
    await db.query(`ALTER TABLE ${tableOf(O_APP)} DROP COLUMN bot`);
    resolver.clearCaches();
    await store.tableFor(O_APP);
    const by = Object.fromEntries((await rowsOf(O_APP)).map(r => [r.url_path, r]));
    assert.ok(isBot(by['/crawler'].bot));
    assert.ok(!isBot(by['/person'].bot));
    assert.ok(!isBot(by['/elsewhere'].bot), 'an unknown host is left out, but it is not a bot');
  });
  await t('reclassify-analytics-bots: newest Chrome judged month by month; dry run, --apply, a repeat changes nothing', async () => {
    const store = require('../src/routes/analytics/store');
    const H_APP = `analyticshist${STAMP}`;
    const rowsFor = (month, v, n) => Array.from({ length: n }, (_, i) => collect.buildRow(
      ev({ session: `${month}-${v}-${i}`, ts: 0, url: `https://h.example.org/${v}/${i}`, hostname: 'h.example.org' }),
      { app: H_APP, type: 'prod', ip: '10.2.2.2', userAgent: chrome(v) }, new Date(`${month}-15T12:00:00Z`)));
    // January: Chrome 150 in use, 140 is stale. February: 158 in use, 147 is stale, 150 is exactly 8 behind (kept)
    await store.insertRows(H_APP, [...rowsFor('2026-01', 150, 30), ...rowsFor('2026-01', 140, 5),
      ...rowsFor('2026-02', 158, 30), ...rowsFor('2026-02', 147, 5), ...rowsFor('2026-02', 150, 5)]);
    const { execFileSync } = require('child_process');
    const run = (...extra) => execFileSync(process.execPath, [path.join(__dirname, '../src/scripts/reclassify-analytics-bots.js'),
      '--app', H_APP, '--db', DB_NAME, ...extra], { encoding: 'utf8', env: { ...process.env } });
    const staleCount = async () => (await rowsOf(H_APP)).filter(r => r.flags === 'bot_stale' && isBot(r.bot)).length;
    const dry = run();
    assert.match(dry, /Would flag up to 10 rows/, dry);
    assert.strictEqual(await staleCount(), 0, 'the dry run wrote nothing');
    const applied = run('--apply');
    assert.match(applied, /Done: 10 rows flagged bot_stale/, applied);
    const rows = await rowsOf(H_APP);
    const flaggedPaths = rows.filter(r => r.flags === 'bot_stale').map(r => r.url_path.split('/')[1]);
    assert.deepStrictEqual([...new Set(flaggedPaths)].sort(), ['140', '147']);
    assert.strictEqual(await staleCount(), 10);
    assert.match(run('--apply'), /Done: 0 rows flagged bot_stale/);
  });
  await t('a host of another app is dropped; the app\'s allowed list lets a Netlify host in', async () => {
    const foreign = await post({ app: APP, type: 'prod', events: [ev({ hostname: 'evil.example.com', url: 'https://evil.example.com/' })] }, { origin: 'https://evil.example.com' });
    assert.strictEqual(foreign.json.inserted, 0);
    const store = require('../src/routes/analytics/store');
    await store.writeSettings(APP, { allowed_hosts: ['hazard.example.gov'] }, USERS[1]);
    const listed = await post({ app: APP, type: 'prod', events: [ev({ hostname: 'hazard.example.gov', url: 'https://hazard.example.gov/' })] }, { origin: 'https://hazard.example.gov' });
    assert.strictEqual(listed.json.inserted, 1);
  });
  await t('an app with no known hosts: rows are kept, flagged unverified_host', async () => {
    const r = await post({ app: OPEN_APP, type: 'prod', events: [ev({ hostname: 'somewhere.org', url: 'https://somewhere.org/' })] }, { origin: 'https://somewhere.org' });
    assert.strictEqual(r.json.inserted, 1);
    const [row] = await rowsOf(OPEN_APP);
    assert.strictEqual(row.flags, 'unverified_host');
  });
  await t('a developer\'s localhost: stored flagged dev_host on any server; unflagged with ALLOW_DEV_HOSTS', async () => {
    process.env.NODE_ENV = 'development';
    try {
      const dev = await post({ app: APP, type: 'prod', events: [ev({ hostname: 'localhost', url: 'http://localhost:5173/devpage' })] }, { origin: 'http://localhost:5173' });
      assert.strictEqual(dev.json.inserted, 1);
    } finally { delete process.env.NODE_ENV; }
    process.env.DMS_ANALYTICS_ALLOW_DEV_HOSTS = '1';
    try {
      await post({ app: APP, type: 'prod', events: [ev({ hostname: 'localhost', url: 'http://localhost:5173/devallowed' })] }, { origin: 'http://localhost:5173' });
    } finally { delete process.env.DMS_ANALYTICS_ALLOW_DEV_HOSTS; }
    const rows = await rowsOf(APP);
    assert.strictEqual(rows.find(r => r.url_path === '/devpage').flags, 'dev_host');
    assert.strictEqual(rows.find(r => r.url_path === '/devallowed').flags, '');
  });
  await t('listing a host clears unverified_host on the rows it already sent (other flags stay)', async () => {
    const store = require('../src/routes/analytics/store');
    const R_APP = `analyticsreverify${STAMP}`;
    await ctl.createData([R_APP, 'prod:site', { site_name: 'Reverify' }], USERS[1], null);
    const send = (host, path, ua) => post({ app: R_APP, type: 'prod', events: [ev({ hostname: host, url: `https://${host}${path}` })] }, { origin: `https://${host}`, ...(ua ? { 'user-agent': ua } : {}) });
    await send('hazard.example.gov', '/a');
    await send('albany.hazard.example.gov', '/b');
    await send('albany.hazard.example.gov', '/c', UA.bot);
    await send('elsewhere.org', '/d');
    assert.ok((await rowsOf(R_APP)).every(r => r.flags.split(',').includes('unverified_host')));
    await store.writeSettings(R_APP, { allowed_hosts: 'hazard.example.gov\n*.hazard.example.gov' }, USERS[1]);
    const by = Object.fromEntries((await rowsOf(R_APP)).map(r => [r.url_path, r.flags]));
    assert.strictEqual(by['/a'], '');
    assert.strictEqual(by['/b'], '');
    assert.strictEqual(by['/c'], 'bot_ua');
    assert.strictEqual(by['/d'], 'unverified_host');
  });
  await t('tracking turned off for the app: everything dropped', async () => {
    const store = require('../src/routes/analytics/store');
    await store.writeSettings(OPEN_APP, { enabled: false }, USERS[1]);
    const r = await post({ app: OPEN_APP, type: 'prod', events: [ev()] }, { origin: 'https://somewhere.org' });
    assert.match(r.json.reason, /off/);
    await store.writeSettings(OPEN_APP, { enabled: true }, USERS[1]);
  });
  await t('the rate limit (40 a minute here) caps one IP', async () => {
    const events = Array.from({ length: 50 }, () => ev({ session: 'burst' }));
    const r = await post({ app: OPEN_APP, type: 'prod', events }, { origin: 'https://somewhere.org' });
    assert.ok(r.json.inserted < 50 && r.json.inserted <= 40, JSON.stringify(r.json));
    const again = await post({ app: OPEN_APP, type: 'prod', events: [ev()] }, { origin: 'https://somewhere.org' });
    assert.strictEqual(again.json.reason, 'rate limit');
  });

  console.log('\nthe Settings routes');
  const A = `/_dms/apps/${APP}/analytics`;
  await t('signed out 401; without manage-themes 403; an unknown app 404', async () => {
    assert.strictEqual((await call('GET', A)).status, 401);
    assert.strictEqual((await call('GET', A, { user: 2 })).status, 403);
    assert.strictEqual((await call('GET', '/_dms/apps/no_such_app_x/analytics', { user: 1 })).status, 404);
  });
  await t('the summary counts clean rows and says how many were left out', async () => {
    const r = await call('GET', `${A}?days=7`, { user: 1 });
    assert.strictEqual(r.status, 200, r.text);
    const rows = await rowsOf(APP);
    const clean = rows.filter(x => x.flags === '');
    assert.strictEqual(r.json.summary.totals.pageviews, clean.length);
    assert.strictEqual(r.json.summary.totals.flagged, rows.length - clean.length);
    assert.strictEqual(r.json.summary.totals.sessions, new Set(clean.map(x => x.session_id)).size);
    assert.strictEqual(r.json.summary.totals.bots, rows.filter(x => isBot(x.bot)).length);
    assert.strictEqual(r.json.summary.totals.all_events, rows.length);
    assert.strictEqual(r.json.summary.by_day.reduce((n, d) => n + d.bots, 0), r.json.summary.totals.bots);
    // the stacked chart: per-host counts add up to each day's pageviews; the busiest host comes first
    assert.strictEqual(r.json.summary.hosts[0], 'www.example-site.org');
    for (const d of r.json.summary.by_day) assert.strictEqual(Object.values(d.hosts).reduce((n, v) => n + v, 0), d.pageviews, d.day);
    // back one window: the 7 days before these, where nothing happened
    const back = await call('GET', `${A}?days=7&offset=1`, { user: 1 });
    assert.strictEqual(back.json.summary.offset, 1);
    assert.strictEqual(back.json.summary.totals.pageviews, 0);
    assert.ok(Math.abs(new Date(r.json.summary.from) - new Date(back.json.summary.to)) < 60000, 'the earlier window ends where this one starts');
    const backTop = await call('GET', `${A}/top?dim=pages&days=7&offset=1`, { user: 1 });
    assert.deepStrictEqual(backTop.json.rows, []);
    assert.ok(r.json.summary.by_day.length >= 1);
    assert.deepStrictEqual(r.json.types.sort(), ['prod', 'staging']);
    assert.deepStrictEqual(r.json.hosted_hosts, ['www.example-site.org', '*.example-site.org']);
    const prodOnly = await call('GET', `${A}?days=7&type=staging`, { user: 1 });
    assert.strictEqual(prodOnly.json.summary.totals.pageviews, 1);
  });
  await t('top lists: pages and referrers leave flagged rows out; flags lists them', async () => {
    const referrers = await call('GET', `${A}/top?dim=referrers&days=7`, { user: 1 });
    assert.strictEqual(referrers.json.rows[0].value, 'google.com');
    const flags = await call('GET', `${A}/top?dim=flags&days=7`, { user: 1 });
    const names = flags.json.rows.map(r => r.value).sort();
    assert.deepStrictEqual(names, ['bot_hint', 'bot_ua', 'bot_viewport', 'dev_host']);
    assert.strictEqual((await call('GET', `${A}/top?dim=password`, { user: 1 })).status, 400);
  });
  await t('settings: allowed hosts are checked; the switch saves', async () => {
    const bad = await call('POST', `${A}/settings`, { user: 1, body: { allowed_hosts: 'not a host!' } });
    assert.strictEqual(bad.status, 400);
    const ok = await call('POST', `${A}/settings`, { user: 1, body: { allowed_hosts: 'a.org, *.b.org', do_not_track: true } });
    assert.strictEqual(ok.status, 200, ok.text);
    assert.deepStrictEqual(ok.json.settings.allowed_hosts, ['a.org', '*.b.org']);
    assert.strictEqual(ok.json.settings.do_not_track, true);
    assert.strictEqual((await call('POST', `${A}/settings`, { user: 2, body: { enabled: false } })).status, 403);
  });

  console.log('\nthe SSR head tag');
  await t('the server\'s own app and type, with its settings', async () => {
    require('../src/routes/analytics/store').forgetSettings();
    const tag = await analytics.headTag({ headers: { host: 'www.example-site.org' } });
    assert.match(tag, /^<script>window\.__DMS_ANALYTICS__=/);
    const config = JSON.parse(tag.slice(tag.indexOf('=') + 1, tag.indexOf('</script>')));
    assert.deepStrictEqual(config, { app: APP, type: 'prod', doNotTrack: true });
  });

  http.close();
  fs.rmSync(sitesDir, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
