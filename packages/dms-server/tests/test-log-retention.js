/**
 * Log retention (src/auth/retention.js; ITS #9): off unless DMS_LOG_RETENTION_DAYS is set (nothing deleted, no timer);
 * a bad value deletes nothing; when set, failed_logins and logins older than the window go, newer stay, each user's
 * latest sign-in per site stays however old; more rows than a batch all go; old request log files go, other files
 * and newer ones stay.
 * SQLite by default (its own temp auth DB); Postgres with DMS_TEST_PG=1 against the Docker test container
 * (`node tests/postgres-docker.js run tests/test-log-retention.js`).
 *
 * Run: node tests/test-log-retention.js
 */
const assert = require('assert');
const { join } = require('path');
const fs = require('fs');
const os = require('os');

const R = require('../src/auth/retention');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};

const PG = process.env.DMS_TEST_PG === '1' || /postgres/.test(process.env.DMS_TEST_DB || '');
let db, tmp;
const ago = (days) => (PG ? `NOW() - INTERVAL '${days} days'` : `datetime('now', '-${days} days')`);
const count = async (table, where = '1=1') => +(await db.query(`SELECT COUNT(1) AS n FROM ${table} WHERE ${where}`)).rows[0].n;

async function setup() {
  tmp = fs.mkdtempSync(join(os.tmpdir(), 'log-retention-'));
  if (PG) {
    const { PostgresAdapter } = require('../src/db/adapters/postgres');
    db = new PostgresAdapter({ host: 'localhost', port: 5499, database: 'dms_test', user: 'dms_test', password: 'dms_test' });
    await db.query('DROP TABLE IF EXISTS failed_logins'); await db.query('DROP TABLE IF EXISTS logins');
    await db.query('CREATE TABLE logins (user_email text NOT NULL, project_name text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL)');
    await db.query('CREATE TABLE failed_logins (ip text NOT NULL, attempted_at timestamp with time zone DEFAULT now() NOT NULL, user_email text, reason text)');
  } else {
    const { SqliteAdapter } = require('../src/db/adapters/sqlite');
    db = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
    await db.query("CREATE TABLE logins (user_email TEXT NOT NULL, project_name TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')) NOT NULL)");
    await db.query("CREATE TABLE failed_logins (ip TEXT NOT NULL, attempted_at TEXT DEFAULT (datetime('now')) NOT NULL, user_email TEXT, reason TEXT)");
  }
}

async function seed() {
  await db.query('DELETE FROM logins'); await db.query('DELETE FROM failed_logins');
  // a@t on siteA: 200, 120 and 10 days ago; on siteB: only 300 days ago (latest there); b@t: only 400 days ago
  for (const [e, p, d] of [['a@t', 'siteA', 200], ['a@t', 'siteA', 120], ['a@t', 'siteA', 10], ['a@t', 'siteB', 300], ['b@t', 'siteA', 400]]) {
    await db.query(`INSERT INTO logins(user_email, project_name, created_at) VALUES ($1, $2, ${ago(d)})`, [e, p]);
  }
  for (const d of [200, 95, 30, 1]) await db.query(`INSERT INTO failed_logins(ip, user_email, reason, attempted_at) VALUES ('1.1.1.1', 'a@t', 'bad_password', ${ago(d)})`);
}

async function run() {
  await setup();
  console.log(`\nlog retention (ITS #9) on ${PG ? 'Postgres' : 'SQLite'}`);
  const saved = process.env.DMS_LOG_RETENTION_DAYS;

  await t('unset: off, nothing deleted, no timer started', async () => {
    delete process.env.DMS_LOG_RETENTION_DAYS;
    await seed();
    assert.strictEqual(R.retentionDays(), null);
    assert.strictEqual(await R.runRetention({ authDb: db }), null);
    assert.strictEqual(await count('logins'), 5);
    assert.strictEqual(await count('failed_logins'), 4);
    const stop = R.startLogRetention({ getAuthDb: () => { throw new Error('should not run'); } });
    stop();
  });

  await t('a bad value deletes nothing', async () => {
    for (const v of ['abc', '0', '-5', '1.5']) {
      process.env.DMS_LOG_RETENTION_DAYS = v;
      assert.ok(Number.isNaN(R.retentionDays()), v);
      assert.strictEqual(await R.runRetention({ authDb: db }), null);
    }
    assert.strictEqual(await count('logins'), 5);
  });

  await t('90 days: older failures go; older logins go except each user\'s latest per site', async () => {
    process.env.DMS_LOG_RETENTION_DAYS = '90';
    const r = await R.runRetention({ authDb: db });
    assert.deepStrictEqual({ f: r.failed_logins, l: r.logins }, { f: 2, l: 2 });
    assert.strictEqual(await count('failed_logins'), 2);
    const left = (await db.query('SELECT user_email, project_name FROM logins ORDER BY user_email, project_name')).rows
      .map(x => `${x.user_email} ${x.project_name}`);
    assert.deepStrictEqual(left, ['a@t siteA', 'a@t siteB', 'b@t siteA']);
    assert.strictEqual(await count('logins', `user_email = 'a@t' AND project_name = 'siteA' AND created_at > ${ago(30)}`), 1);
  });

  await t('a second run deletes nothing more', async () => {
    const r = await R.runRetention({ authDb: db });
    assert.deepStrictEqual({ f: r.failed_logins, l: r.logins }, { f: 0, l: 0 });
  });

  await t('a longer window keeps more (365 days)', async () => {
    await seed();
    process.env.DMS_LOG_RETENTION_DAYS = '365';
    const r = await R.runRetention({ authDb: db });
    assert.deepStrictEqual({ f: r.failed_logins, l: r.logins }, { f: 0, l: 0 });
  });

  await t('more rows than one batch all go', async () => {
    await db.query('DELETE FROM failed_logins');
    const n = R.BATCH * 2 + 7;
    if (PG) await db.query(`INSERT INTO failed_logins(ip, attempted_at) SELECT 'x', NOW() - INTERVAL '100 days' FROM generate_series(1, ${n})`);
    else await db.query(`INSERT INTO failed_logins(ip, attempted_at) WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${n}) SELECT 'x', datetime('now', '-100 days') FROM s`);
    await db.query(`INSERT INTO failed_logins(ip, attempted_at) VALUES ('y', ${ago(1)})`);
    process.env.DMS_LOG_RETENTION_DAYS = '90';
    const r = await R.runRetention({ authDb: db });
    assert.strictEqual(r.failed_logins, n);
    assert.strictEqual(await count('failed_logins'), 1);
  });

  await t('request log files older than the window go; newer ones and other files stay', async () => {
    process.env.DMS_LOG_RETENTION_DAYS = '90';
    const dir = join(tmp, 'logs');
    fs.mkdirSync(dir);
    const old = (Date.now() - 100 * 86400000) / 1000;
    for (const f of ['requests-old.jsonl', 'other-old.log']) { fs.writeFileSync(join(dir, f), '{}'); fs.utimesSync(join(dir, f), old, old); }
    fs.writeFileSync(join(dir, 'requests-new.jsonl'), '{}');
    const r = await R.runRetention({ authDb: db, logsDir: dir });
    assert.strictEqual(r.request_logs, 1);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['other-old.log', 'requests-new.jsonl']);
    assert.strictEqual(R.pruneRequestLogs(join(tmp, 'missing'), 90), 0);
  });

  if (saved === undefined) delete process.env.DMS_LOG_RETENTION_DAYS; else process.env.DMS_LOG_RETENTION_DAYS = saved;
  if (PG) { await db.query('DROP TABLE IF EXISTS failed_logins'); await db.query('DROP TABLE IF EXISTS logins'); }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
