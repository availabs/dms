/**
 * Sign-in lockout (ITS #2 / #10; auth/handlers/auth.js login): the existing lock per IP, the lock per account
 * (5 failures for one address from any IP), failures stored with the address and a reason, one log line per
 * failure with the address hashed, and the same message whether or not the account exists.
 * Real SQLite auth database (temp file).
 *
 * Run: node tests/test-login-lockout.js
 */
const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync, rmSync } = require('fs');
const os = require('os');

const { SqliteAdapter } = require('../src/db/adapters/sqlite');
const { hashPassword } = require('../src/auth/utils/crypto');
const q = require('../src/auth/utils/queries');
const authH = require('../src/auth/handlers/auth');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};
const errorOf = async (p) => { try { await p; } catch (e) { return e.message; } return null; };

let db, tmp;
const lines = [];
const warn = console.warn;

const login = (email, password, clientIp) => authH.login(db, { email, password, project: 'siteA', clientIp });
const rowsFor = async (where, params) => (await db.query(`SELECT ip, user_email, reason FROM failed_logins WHERE ${where}`, params)).rows;
// move every failure back an hour: outside the 30-minute window
const age = () => db.query("UPDATE failed_logins SET attempted_at = datetime('now', '-1 hour')");

async function setup() {
  tmp = mkdtempSync(join(os.tmpdir(), 'login-lockout-'));
  db = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
  const sql = readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8')
    .split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const stmt of sql.split(';').filter(s => s.trim())) await db.query(stmt + ';');
  await q.createProject(db, 'siteA', 'test');
  await q.createGroup(db, 'siteA Public', null, 'test');
  await q.assignGroupToProject(db, 'siteA Public', 'siteA', 0, 'test');
  for (const e of ['a@t', 'b@t']) {
    await q.createUser(db, e, hashPassword('pw'));
    await q.assignUserToGroup(db, e, 'siteA Public', 'test');
  }
  console.warn = (...a) => { const s = a.join(' '); if (s.startsWith('[auth]')) lines.push(s); else warn(...a); };
}

async function run() {
  await setup();
  console.log('\nlogin lockout (ITS #2 / #10)');

  await t('a failure is stored with the address and the reason; unknown and wrong-password messages match', async () => {
    const bad = await errorOf(login('A@t', 'nope', '10.0.0.1'));
    const unknown = await errorOf(login('ghost@t', 'nope', '10.0.0.1'));
    assert.strictEqual(bad, unknown);
    assert.deepStrictEqual(await rowsFor('1=1 ORDER BY attempted_at, rowid', []), [
      { ip: '10.0.0.1', user_email: 'a@t', reason: 'bad_password' },
      { ip: '10.0.0.1', user_email: 'ghost@t', reason: 'unknown_user' },
    ]);
  });

  await t('one log line per failure, fixed format, no email in it', async () => {
    assert.strictEqual(lines.length, 2);
    for (const l of lines) assert.match(l, /^\[auth\] login_failed ip=10\.0\.0\.1 email_hash=[0-9a-f]{12} reason=(bad_password|unknown_user)$/);
    assert.ok(!lines.join(' ').includes('@'));
  });

  await t('5 failures from one IP lock that IP (existing behaviour), even with the right password', async () => {
    await db.query('DELETE FROM failed_logins'); lines.length = 0;
    for (let i = 0; i < 5; i++) await errorOf(login(i % 2 ? 'a@t' : 'b@t', 'nope', '10.0.0.2'));
    const msg = await errorOf(login('a@t', 'pw', '10.0.0.2'));
    assert.match(msg, /locked out/);
    assert.match(lines.at(-1), /reason=locked_ip$/);
    assert.ok((await login('a@t', 'pw', '10.0.0.3')).user, 'another IP still signs in');
  });

  await t('5 failures for one account from 5 IPs lock the account; other accounts unaffected', async () => {
    await db.query('DELETE FROM failed_logins'); lines.length = 0;
    for (let i = 0; i < 5; i++) await errorOf(login('a@t', 'nope', `10.1.0.${i}`));
    const msg = await errorOf(login('a@t', 'pw', '10.1.0.99'));
    assert.match(msg, /locked out/);
    assert.match(lines.at(-1), /reason=locked_account$/);
    assert.deepStrictEqual((await rowsFor("reason = 'locked_account'", []))[0], { ip: '10.1.0.99', user_email: 'a@t', reason: 'locked_account' });
    assert.ok((await login('b@t', 'pw', '10.1.0.99')).user, 'b@t signs in from the same IP');
  });

  await t('an unknown address locks the same way (no hint who has an account)', async () => {
    for (let i = 0; i < 5; i++) await errorOf(login('ghost2@t', 'nope', `10.2.0.${i}`));
    const ghost = await errorOf(login('ghost2@t', 'nope', '10.2.0.99'));
    const real = await errorOf(login('a@t', 'pw', '10.2.0.99'));
    assert.strictEqual(ghost, real);
  });

  await t('the lock ends 30 minutes after the last real failure; refused attempts do not extend it', async () => {
    await age();                                                              // the 5 failures are an hour old
    await db.query("INSERT INTO failed_logins(ip, user_email, reason) VALUES ('10.1.0.50', 'a@t', 'locked_account')");
    assert.ok((await login('a@t', 'pw', '10.1.0.98')).user);
  });

  await t('a mixed-case address counts as one account', async () => {
    await db.query('DELETE FROM failed_logins');
    for (let i = 0; i < 5; i++) await errorOf(login(i % 2 ? 'B@T' : 'b@t', 'nope', `10.3.0.${i}`));
    assert.match(await errorOf(login('b@t', 'pw', '10.3.0.99')), /locked out/);
  });

  console.warn = warn;
  console.log(`\n${pass} passed, ${fail} failed`);
  rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.warn = warn; console.error(e); process.exit(1); });
