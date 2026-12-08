/**
 * Web analytics on Postgres: showing an app's analytics in a DataManager (routes/analytics/expose.js;
 * platform-web-analytics.md §6, decisions D1 and D6).
 *
 *   - same database (dama-postgres-test is the DMS test database): mode `view`, a Postgres VIEW in the
 *     pgEnv's `analytics` schema over dms_<app>.analytics; new rows show at once; removing it drops the
 *     view and leaves the app's rows;
 *   - another database (a temp one made here): mode `copy`, a table appended in id order; a second run
 *     copies only the new rows, a repeat copies nothing; flags travel; syncAll finds it;
 *   - refused: a pgEnv the site doesn't use, the same pgEnv twice.
 *
 * Run: npm run test:pg:analytics (Docker harness). Caller and judge stubbed as in test-analytics.js.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { Client } = require('pg');

const harness = require('./postgres-docker.js');
const DMS_DB = 'dms-postgres-test';
const SAME_PGENV = 'dama-postgres-test';
process.env.DMS_DB_ENV = DMS_DB;
delete process.env.DMS_MULTI_TENANT;
delete process.env.NODE_ENV;

const STAMP = Date.now();
const APP = `analyticspg${STAMP}`;
const COPY_DB = `analytics_copy_${STAMP}`;
const COPY_PGENV = `tmp-analytics-copy-${STAMP}`;   // no "-test": .gitignore covers a leftover
process.env.DMS_APP = APP;
process.env.DMS_TYPE = 'prod';

const USERS = { 1: { id: 1, email: 'themes@test', grants: { [APP]: ['manage-themes'] } } };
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
  catch (e) { failed++; console.log(`  ✗ ${name}: ${String(e.message).slice(-1500)}`); }
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
let seq = 0;
const ev = (over = {}) => ({
  name: 'pageview', url: `https://www.pg-site.org/p/${++seq}`, hostname: 'www.pg-site.org', screen: '1920x1080',
  session_id: `s-${over.session || 'a'}`, ts: Date.now(), ...over,
});

async function main() {
  const { configDir } = require('../src/db/config.js');
  const admin = new Client({ host: 'localhost', port: harness.PORT, user: harness.USER, password: harness.PASS, database: harness.DB || 'dms_test' });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${COPY_DB}`);
  await admin.end();
  const copyConfig = path.join(configDir, `${COPY_PGENV}.config.json`);
  fs.writeFileSync(copyConfig, JSON.stringify({ type: 'postgres', role: 'dama', host: 'localhost', port: harness.PORT, user: harness.USER, password: harness.PASS, database: COPY_DB }));

  try {
    const { getDb, awaitReady } = require('../src/db');
    const dms = getDb(DMS_DB);
    const same = getDb(SAME_PGENV);
    const other = getDb(COPY_PGENV);
    await awaitReady();
    const { createController } = require('../src/routes/dms/dms.controller');
    await createController(DMS_DB).createData([APP, 'prod:site', { site_name: 'Analytics PG test' }], { id: 1, email: 'test@test' }, null);
    const pgEnvs = require('../src/routes/tenants/pgEnvs');
    await pgEnvs.attach({ app: APP, pgEnv: SAME_PGENV });
    await pgEnvs.attach({ app: APP, pgEnv: COPY_PGENV });

    const express = require('express');
    const server = express();
    const analytics = require('../src/routes/analytics');
    const store = require('../src/routes/analytics/store');
    const expose = require('../src/routes/analytics/expose');
    analytics.registerAnalyticsCollector(server, {});
    server.use(express.json());
    analytics.registerAnalyticsRoutes(server);
    const http = server.listen(0);
    const base = `http://127.0.0.1:${http.address().port}`;
    const post = async (events) => (await fetch(`${base}/_dms/visits`, {
      method: 'POST', body: JSON.stringify({ app: APP, type: 'prod', events }),
      headers: { 'content-type': 'text/plain', 'user-agent': UA, origin: 'https://www.pg-site.org' },
    })).json();
    const call = async (method, p, body) => {
      const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-user': '1' }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, json: await res.json() };
    };
    const A = `/_dms/apps/${APP}/analytics`;
    const count = async (db, table, where = '') => Number((await db.query(`SELECT count(*) AS n FROM ${table} ${where}`)).rows[0].n);

    console.log('\nthe app\'s table on Postgres');
    await t('the collector writes dms_<app>.analytics (an unverified host, flagged; a crawler, flagged)', async () => {
      const r = await post([ev({ session: 'one' }), ev({ session: 'one' }), ev({ session: 'bot', screen: '400x800' })]);
      assert.strictEqual(r.inserted, 3, JSON.stringify(r));
      const { rows } = await dms.query(`SELECT flags FROM ${(await store.tableFor(APP)).table} ORDER BY id`);
      assert.deepStrictEqual(rows.map(x => x.flags), ['unverified_host', 'unverified_host', 'bot_viewport,unverified_host']);
      await store.writeSettings(APP, { allowed_hosts: ['www.pg-site.org'] }, USERS[1]);
      const r2 = await post([ev({ session: 'two' })]);
      assert.strictEqual(r2.inserted, 1);
    });
    await t('the summary on Postgres: listing the host counted the earlier rows (three clean pageviews), the crawler stays flagged', async () => {
      const r = await call('GET', `${A}?days=7`);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.deepStrictEqual([r.json.summary.totals.pageviews, r.json.summary.totals.flagged], [3, 1]);
      assert.deepStrictEqual(r.json.pgEnvs.sort(), [COPY_PGENV, SAME_PGENV].sort());
    });

    console.log('\nshown in a DataManager on the same database: a view');
    let viewExposure;
    await t('expose → a source + view in the pgEnv, table analytics.<view> is a Postgres VIEW', async () => {
      const r = await call('POST', `${A}/expose`, { pgEnv: SAME_PGENV });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      viewExposure = r.json.exposures.find(e => e.pgEnv === SAME_PGENV);
      assert.strictEqual(viewExposure.mode, 'view');
      const { rows: [v] } = await same.query('SELECT v.table_schema, v.table_name, s.type, s.categories, s.metadata FROM data_manager.views v JOIN data_manager.sources s USING (source_id) WHERE v.view_id = $1', [viewExposure.view_id]);
      assert.strictEqual(v.table_schema, 'analytics');
      assert.strictEqual(v.type, 'dms_analytics');
      assert.deepStrictEqual(v.categories, [['Analytics']]);
      assert.ok(v.metadata.columns.some(c => c.name === 'flags' && c.description));
      const { rows: [kind] } = await same.query(`SELECT c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'analytics' AND c.relname = $1`, [v.table_name]);
      assert.strictEqual(kind.relkind, 'v');
      assert.strictEqual(await count(same, viewExposure.table), 4);
    });
    await t('new pageviews show in the view at once', async () => {
      await post([ev({ session: 'three' })]);
      assert.strictEqual(await count(same, viewExposure.table), 5);
    });
    await t('the same pgEnv twice is refused', async () => {
      assert.strictEqual((await call('POST', `${A}/expose`, { pgEnv: SAME_PGENV })).status, 409);
    });
    await t('a pgEnv the site doesn\'t use is refused', async () => {
      const r = await call('POST', `${A}/expose`, { pgEnv: 'not-attached-env' });
      assert.strictEqual(r.status, 400);
    });

    console.log('\nshown in a DataManager on another database: a copy');
    let copyExposure;
    await t('expose → mode copy, a real table; the first copy brings every row, flags included', async () => {
      const r = await call('POST', `${A}/expose`, { pgEnv: COPY_PGENV });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      copyExposure = r.json.exposures.find(e => e.pgEnv === COPY_PGENV);
      assert.strictEqual(copyExposure.mode, 'copy');
      await expose.syncCopy(APP, copyExposure);   // the background first copy may still be running: this waits or no-ops
      for (let i = 0; i < 50 && (await count(other, copyExposure.table)) < 5; i++) await new Promise(r => setTimeout(r, 100));
      assert.strictEqual(await count(other, copyExposure.table), 5);
      assert.strictEqual(await count(other, copyExposure.table, `WHERE flags LIKE '%bot_viewport%'`), 1);
      assert.strictEqual(await count(other, copyExposure.table, `WHERE bot`), 1, 'the bot column is copied');
    });
    await t('the next run copies only the new rows; a repeat copies nothing', async () => {
      await post([ev({ session: 'four' }), ev({ session: 'four' })]);
      const first = await expose.syncCopy(APP, copyExposure);
      assert.strictEqual(first.copied, 2);
      const again = await expose.syncCopy(APP, copyExposure);
      assert.strictEqual(again.copied, 0);
      assert.strictEqual(await count(other, copyExposure.table), 7);
      const { rows: [v] } = await other.query('SELECT metadata FROM data_manager.views WHERE view_id = $1', [copyExposure.view_id]);
      assert.ok(v.metadata.analytics.last_copied_at);
    });
    await t('the hourly job (syncAll) finds the copy', async () => {
      await post([ev({ session: 'five' })]);
      await expose.syncAll();
      assert.strictEqual(await count(other, copyExposure.table), 8);
    });
    await t('the Settings page reports the copy\'s last run and lag', async () => {
      const r = await call('GET', A);
      const e = r.json.exposures.find(x => x.pgEnv === COPY_PGENV);
      assert.ok(e.status && e.status.at && e.status.error === null);
      assert.strictEqual(e.lag, 0);
    });

    console.log('\nremoving');
    await t('unexpose drops the view and the copy, and the source rows; the app\'s rows stay', async () => {
      const before = await count(dms, (await store.tableFor(APP)).table);
      for (const e of [viewExposure, copyExposure]) {
        const r = await call('POST', `${A}/unexpose`, { source_id: e.source_id });
        assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      }
      assert.strictEqual(await count(dms, (await store.tableFor(APP)).table), before);
      assert.strictEqual((await same.query('SELECT to_regclass($1) AS t', [viewExposure.table])).rows[0].t, null);
      assert.strictEqual((await other.query('SELECT to_regclass($1) AS t', [copyExposure.table])).rows[0].t, null);
      assert.strictEqual(await count(same, 'data_manager.sources', `WHERE source_id = ${+viewExposure.source_id}`), 0);
      const r = await call('GET', A);
      assert.deepStrictEqual(r.json.exposures, []);
    });

    console.log('\nimporting an older DAMA analytics view (scripts/import-analytics-history.js)');
    await t('dry run writes nothing; --apply imports with flags; a repeat imports nothing; live twins are skipped', async () => {
      // a legacy-shaped table (the avail-falcor collector's columns that the import reads) + its view row
      await same.query('CREATE SCHEMA IF NOT EXISTS analytics');
      await same.query(`CREATE TABLE analytics.legacy_${STAMP} (
        event_id uuid NOT NULL DEFAULT gen_random_uuid(), ip inet, created_at timestamptz DEFAULT now(),
        url_path varchar(500) NOT NULL, url_query varchar(500), referrer_path varchar(500), referrer_query varchar(500),
        referrer_domain varchar(500), page_title varchar(500), event_type varchar(100) DEFAULT 'event', event_name varchar(100),
        utm_source varchar(100), utm_medium varchar(100), utm_campaign varchar(100), utm_term varchar(100), utm_content varchar(100),
        gclid varchar(100), host varchar(500), useragent text, device text, browser text, os text, country text)`);
      await same.query(`INSERT INTO analytics.legacy_${STAMP} (ip, created_at, url_path, event_name, gclid, host, useragent, device, browser, os) VALUES
        ('10.0.0.1', now() - interval '400 days', '/a', 'pageview', 'g1', 'www.old.org', '${UA}', 'desktop', 'Chrome', 'Windows'),
        ('10.0.0.2', now() - interval '399 days', '/b', 'pageview', 'g2', 'www.old.org', '${UA}', 'mobile', 'Chrome', 'Mac OS'),
        ('10.0.0.3', now() - interval '398 days', '/c', 'pageview', 'g3', 'localhost', '${UA}', 'desktop', 'Chrome', 'Linux'),
        ('10.0.0.4', now() - interval '397 days', '/d', 'pageview', 'g4', 'www.old.org', 'Googlebot/2.1', 'desktop', 'Unknown', 'Unknown')`);
      await same.query(`INSERT INTO analytics.legacy_${STAMP} (created_at, url_path, event_name, gclid, host, useragent, device, browser, os)
        SELECT now() - interval '300 days' + (g || ' seconds')::interval, '/loop', 'pageview', 'runaway', 'www.old.org', '${UA}', 'desktop', 'Chrome', 'Windows' FROM generate_series(1, 3001) g`);
      const { rows: [src] } = await same.query(`INSERT INTO data_manager.sources (name, type) VALUES ($1, 'analytics') RETURNING source_id`, [`legacy_${STAMP}`]);
      const { rows: [v] } = await same.query(`INSERT INTO data_manager.views (source_id, table_schema, table_name, data_table) VALUES ($1, 'analytics', $2, $3) RETURNING view_id`,
        [src.source_id, `legacy_${STAMP}`, `analytics.legacy_${STAMP}`]);

      const { execFileSync } = require('child_process');
      const run = (...extra) => execFileSync(process.execPath, [path.join(__dirname, '../src/scripts/import-analytics-history.js'),
        '--pg-env', SAME_PGENV, '--view', String(v.view_id), '--app', APP, '--db', DMS_DB, ...extra], { encoding: 'utf8', env: { ...process.env } });
      const table = (await store.tableFor(APP)).table;
      const before = await count(dms, table);
      const dry = run('--batch', '300');   // paging: a dry run reads every batch
      assert.match(dry, /DRY RUN/);
      assert.strictEqual(await count(dms, table), before, 'the dry run wrote nothing');
      const applied = run('--apply');   // the default batch: 3,005 rows × 24 columns is over Postgres's 65,535 parameters in one INSERT
      assert.match(applied, /3005 rows written/, applied);
      assert.strictEqual(await count(dms, table, `WHERE import_key IS NOT NULL`), 3005);
      const flagOf = async (p) => (await dms.query(`SELECT flags FROM ${table} WHERE import_key IS NOT NULL AND url_path = $1 LIMIT 1`, [p])).rows[0].flags;
      assert.strictEqual(await flagOf('/a'), '');
      assert.strictEqual(await flagOf('/b'), 'bot_viewport');
      assert.strictEqual(await flagOf('/c'), 'dev_host');
      assert.strictEqual(await flagOf('/d'), 'bot_ua');
      assert.strictEqual(await flagOf('/loop'), 'import_runaway');
      const { rows: [a] } = await dms.query(`SELECT session_id, host(ip) AS ip, type FROM ${table} WHERE import_key IS NOT NULL AND url_path = '/a'`);
      assert.deepStrictEqual([a.session_id, a.ip, a.type], ['g1', '10.0.0.1', 'prod']);
      const again = run('--apply');
      assert.match(again, /0 rows written \(3005 imported before, 0 live twins\)/, again);
      assert.strictEqual(await count(dms, table, `WHERE import_key IS NOT NULL`), 3005);

      // the side-by-side days: an old row whose live twin is in the table is skipped; one the new
      // collector never saw (a blocklist stopped that post) is imported
      const { rows: [live] } = await dms.query(`SELECT session_id, url_path, event_name, created_at FROM ${table} WHERE import_key IS NULL ORDER BY id DESC LIMIT 1`);
      await same.query(`INSERT INTO analytics.legacy_${STAMP} (created_at, url_path, event_name, gclid, host, useragent, device, browser, os) VALUES
        ($1::timestamptz + interval '2 seconds', $2, $3, $4, 'www.old.org', '${UA}', 'desktop', 'Chrome', 'Windows'),
        ($1::timestamptz + interval '3 seconds', '/blocked', 'pageview', 'blocked-visitor', 'www.old.org', '${UA}', 'desktop', 'Chrome', 'Windows')`,
        [live.created_at, live.url_path, live.event_name, live.session_id]);
      const overlap = run('--apply');
      assert.match(overlap, /skipped, a live twin already in .*: 1/, overlap);
      assert.match(overlap, /1 rows written \(3005 imported before, 1 live twins\)/, overlap);
      assert.strictEqual(await count(dms, table, `WHERE import_key IS NOT NULL AND url_path = '/blocked'`), 1);
      assert.strictEqual(await count(dms, table, `WHERE session_id = '${live.session_id}' AND url_path = '${live.url_path}' AND import_key IS NOT NULL`), 0);
      assert.strictEqual(await count(dms, table, `WHERE import_key IS NOT NULL AND bot`), await count(dms, table, `WHERE import_key IS NOT NULL AND flags LIKE '%bot\\_%'`),
        'imported rows carry bot from their flags');
    });

    await t('a copy of 3,000+ rows: the first run goes in several INSERTs (Postgres\'s 65,535-parameter limit)', async () => {
      const total = await count(dms, (await store.tableFor(APP)).table);
      assert.ok(total > 3000, `${total} rows`);
      const r = await call('POST', `${A}/expose`, { pgEnv: COPY_PGENV });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      const big = r.json.exposures.find(e => e.pgEnv === COPY_PGENV);
      await expose.syncCopy(APP, big);
      for (let i = 0; i < 100 && (await count(other, big.table)) < total; i++) await new Promise(r => setTimeout(r, 100));
      assert.strictEqual(await count(other, big.table), total);
      assert.strictEqual(await count(other, big.table, 'WHERE bot'), await count(dms, (await store.tableFor(APP)).table, 'WHERE bot'));
      await call('POST', `${A}/unexpose`, { source_id: big.source_id });
    });

    http.close();
  } finally {
    // close the temp database's pool before dropping it, or its idle connections error out when FORCE ends them
    try { await require('../src/db').getDb(COPY_PGENV).pool.end(); } catch { /* never opened */ }
    fs.rmSync(copyConfig, { force: true });
    const admin2 = new Client({ host: 'localhost', port: harness.PORT, user: harness.USER, password: harness.PASS, database: harness.DB || 'dms_test' });
    await admin2.connect();
    await admin2.query(`DROP DATABASE IF EXISTS ${COPY_DB} WITH (FORCE)`).catch(e => console.warn(`could not drop ${COPY_DB}: ${e.message}`));
    await admin2.end();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
