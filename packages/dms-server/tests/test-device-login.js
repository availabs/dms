/**
 * Browser-approval ("device") sign-in (auth/handlers/device.js; planning/tasks/current/dms-mcp-server.md):
 * start → approve (or deny) by a signed-in user of the same project → poll for a token. Codes are single use,
 * expire, are stored hashed, refuse another project, and polls faster than `interval` are slowed down. The
 * token is an ordinary session token: signing out everywhere revokes it.
 * Real SQLite auth database (temp file).
 *
 * Run: node tests/test-device-login.js
 */
const assert = require('assert');
const { join } = require('path');
const { readFileSync, mkdtempSync, rmSync } = require('fs');
const os = require('os');

const { SqliteAdapter } = require('../src/db/adapters/sqlite');
const { hashPassword, createUserToken } = require('../src/auth/utils/crypto');
const { verifyAndGetUser } = require('../src/auth/jwt');
const q = require('../src/auth/utils/queries');
const authH = require('../src/auth/handlers/auth');
const dev = require('../src/auth/handlers/device');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};
const refused = async (p, re) => {
  let err;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, 'expected a refusal');
  assert.ok(re.test(err.message) || re.test(err.code || ''), `${err.code}: ${err.message}`);
};

let db, tmp;
const tok = {};
const userRow = async (email) => (await q.getUserByEmail(db, email)).rows[0];
const tokenFor = async (email, project) => {
  const u = await userRow(email);
  return createUserToken(email, u.password, project, u.session_version);
};
// a poll that is never too soon: forget the last poll first (the interval is tested on its own)
const poll = async (device_code) => {
  await db.query('UPDATE device_codes SET last_poll_at = NULL WHERE device_code_hash = $1', [dev.hashDeviceCode(device_code)]);
  return dev.deviceToken(db, { device_code });
};

async function setup() {
  tmp = mkdtempSync(join(os.tmpdir(), 'device-login-'));
  db = new SqliteAdapter({ filename: join(tmp, 'auth.sqlite') });
  const sql = readFileSync(join(__dirname, '../src/db/sql/auth/auth_tables.sqlite.sql'), 'utf8')
    .split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const stmt of sql.split(';').filter(s => s.trim())) await db.query(stmt + ';');
  for (const p of ['siteA', 'siteB']) {
    await q.createProject(db, p, 'test');
    await q.createGroup(db, `${p} Public`, null, 'test');
    await q.assignGroupToProject(db, `${p} Public`, p, 0, 'test');
  }
  const hash = hashPassword('pw');
  await q.createUser(db, 'a@t', hash);
  await q.assignUserToGroup(db, 'a@t', 'siteA Public', 'test');
  await q.createUser(db, 'b@t', hash);
  await q.assignUserToGroup(db, 'b@t', 'siteB Public', 'test');
  await q.assignUserToGroup(db, 'b@t', 'siteA Public', 'test');
  tok.a = await tokenFor('a@t', 'siteA');
  tok.bOnB = await tokenFor('b@t', 'siteB');
}

async function main() {
  await setup();
  console.log('device sign-in');

  await t('start: codes, a short user code, 10 minutes, a 5 second interval; the device code is stored hashed', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA', client_name: 'dms-mcp', verification_base: 'http://127.0.0.1:4892/auth/device' });
    assert.match(s.user_code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.strictEqual(s.expires_in, 600);
    assert.strictEqual(s.interval, 5);
    assert.strictEqual(s.verification_url, `http://127.0.0.1:4892/auth/device?code=${s.user_code}`);
    const { rows } = await db.query('SELECT * FROM device_codes');
    const row = rows.find(r => r.user_code === dev.normalizeUserCode(s.user_code));
    assert.ok(row);
    assert.notStrictEqual(row.device_code_hash, s.device_code);
    assert.ok(!JSON.stringify(rows).includes(s.device_code), 'the device code itself is not stored');
  });

  await t('start: an unknown project is refused', async () => {
    await refused(dev.deviceStart(db, { project: 'nope' }), /does not exist/);
  });

  await t('no token before approval; show needs a sign-in and names the program', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA', client_name: 'dms-mcp' });
    assert.strictEqual((await poll(s.device_code)).state, 'pending');
    await refused(dev.deviceShow(db, { user_code: s.user_code }), /invalid_token/);
    const shown = await dev.deviceShow(db, { token: tok.a, user_code: s.user_code.toLowerCase().replace('-', ' ') });
    assert.strictEqual(shown.client_name, 'dms-mcp');
    assert.strictEqual(shown.project, 'siteA');
  });

  let approvedToken;
  await t('approve → one token for the approving user and project; the code then works no more', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA', client_name: 'dms-mcp' });
    await dev.deviceApprove(db, { token: tok.a, user_code: s.user_code });
    const r = await poll(s.device_code);
    assert.strictEqual(r.state, 'approved');
    assert.strictEqual(r.user.email, 'a@t');
    const user = await verifyAndGetUser(r.token, db);
    assert.strictEqual(user.email, 'a@t');
    assert.strictEqual(user.project, 'siteA');
    approvedToken = r.token;
    // single use
    assert.strictEqual((await poll(s.device_code)).state, 'expired');
    await refused(dev.deviceApprove(db, { token: tok.a, user_code: s.user_code }), /unknown_code/);
  });

  await t('a code is approved twice only once', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA' });
    await dev.deviceApprove(db, { token: tok.a, user_code: s.user_code });
    await refused(dev.deviceApprove(db, { token: tok.a, user_code: s.user_code }), /answered/);
  });

  await t('another project is refused: a token signed in to siteB cannot approve a siteA code', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA' });
    await refused(dev.deviceApprove(db, { token: tok.bOnB, user_code: s.user_code }), /wrong_project/);
    assert.strictEqual((await poll(s.device_code)).state, 'pending');
  });

  await t('deny → the poll is told so, once', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA' });
    await dev.deviceDeny(db, { token: tok.a, user_code: s.user_code });
    assert.strictEqual((await poll(s.device_code)).state, 'denied');
    assert.strictEqual((await poll(s.device_code)).state, 'expired');
  });

  await t('expired codes give no token and cannot be approved', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA' });
    await db.query('UPDATE device_codes SET expires_at = $1 WHERE device_code_hash = $2', [Date.now() - 1, dev.hashDeviceCode(s.device_code)]);
    await refused(dev.deviceApprove(db, { token: tok.a, user_code: s.user_code }), /unknown_code/);
    assert.strictEqual((await poll(s.device_code)).state, 'expired');
  });

  await t('a wrong device code is expired, not an error', async () => {
    assert.strictEqual((await dev.deviceToken(db, { device_code: 'made-up' })).state, 'expired');
  });

  await t('polling faster than the interval: slow_down, and the interval grows', async () => {
    const s = await dev.deviceStart(db, { project: 'siteA' });
    assert.strictEqual((await dev.deviceToken(db, { device_code: s.device_code })).state, 'pending');
    const fast = await dev.deviceToken(db, { device_code: s.device_code });
    assert.strictEqual(fast.state, 'slow_down');
    assert.strictEqual(fast.interval, 10);
    // approved meanwhile, a too-soon poll still gets no token
    await dev.deviceApprove(db, { token: tok.a, user_code: s.user_code });
    assert.strictEqual((await dev.deviceToken(db, { device_code: s.device_code })).state, 'slow_down');
    assert.strictEqual((await poll(s.device_code)).state, 'approved');
  });

  await t('the token is revoked by signing out everywhere, like any sign-in', async () => {
    await authH.sessionsRevoke(db, { token: tok.a });
    let err;
    try { await verifyAndGetUser(approvedToken, db); } catch (e) { err = e; }
    assert.ok(err, 'the device token stopped verifying');
  });

  await t('signed out everywhere between approval and poll: no token', async () => {
    const fresh = await tokenFor('a@t', 'siteA');
    const s = await dev.deviceStart(db, { project: 'siteA' });
    await dev.deviceApprove(db, { token: fresh, user_code: s.user_code });
    await authH.sessionsRevoke(db, { token: fresh });
    assert.strictEqual((await poll(s.device_code)).state, 'denied');
  });

  await t('guessing user codes is limited per user', async () => {
    const guesser = await tokenFor('b@t', 'siteA');
    let limited = false;
    for (let i = 0; i < 12; i++) {
      try { await dev.deviceShow(db, { token: guesser, user_code: 'AAAA-AAAA' }); } catch (e) { if (e.code === 'rate_limited') limited = true; }
    }
    assert.ok(limited);
  });
}

main()
  .catch((e) => { fail++; console.error(e); })
  .finally(() => {
    try { db?.close?.(); } catch {}
    try { rmSync(tmp, { recursive: true, force: true }); } catch {}
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  });
