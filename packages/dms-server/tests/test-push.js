/**
 * Web Push store, auth routes and the write hook (planning/tasks/current/web-push-and-write-hook.md).
 *
 * A real SQLite auth database in a temp folder (its own config, found through DMS_DB_CONFIG_DIRS), so the
 * create script, the migration and the queries are the real ones. The push service is stubbed:
 * web-push's sendNotification is replaced, so nothing leaves the machine.
 *
 * Run: node tests/test-push.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-push-test-'));
fs.writeFileSync(path.join(dir, 'push-test-auth.config.json'),
  JSON.stringify({ type: 'sqlite', role: 'auth', filename: path.join(dir, 'auth.sqlite') }));
process.env.DMS_DB_CONFIG_DIRS = dir;
process.env.DMS_AUTH_DB_ENV = 'push-test-auth';
process.env.VAPID_PUBLIC_KEY = '';
process.env.VAPID_PRIVATE_KEY = '';
process.env.VAPID_SUBJECT = '';

const webpush = require('web-push');
const { getDb, awaitReady } = require('../src/db');
const push = require('../src/push');
const handlers = require('../src/auth/handlers/push');
const { createUserToken } = require('../src/auth/utils/crypto');
const { setWriteHook, runWriteHook } = require('../src/writeHook');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack || e.message}`); }
};

const sub = (n) => ({ endpoint: `https://push.example.test/send/${n}`, keys: { p256dh: `P${n}`, auth: `A${n}` } });
const sent = [];
let answer = () => ({ statusCode: 201 });
webpush.sendNotification = async (s, body, opts) => {
  sent.push({ endpoint: s.endpoint, body: JSON.parse(body), opts });
  const r = answer(s);
  if (r.statusCode >= 400) throw Object.assign(new Error('push service said no'), r);
  return r;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const db = getDb('push-test-auth');
  await awaitReady();
  // the schema seeds no user: this test makes its own
  await db.query("INSERT INTO users (email, password) VALUES ($1, $2)", ['push_admin@example.org', 'x']);
  await db.query("INSERT INTO users_in_groups (user_email, group_name, created_by) VALUES ($1, 'AVAIL', $1)", ['push_admin@example.org']);
  const { rows: [admin] } = await db.query('SELECT id, email, password FROM users WHERE email = $1', ['push_admin@example.org']);
  const token = await createUserToken(admin.email, admin.password, 'avail_auth');
  const topic = 'chat:app:inst';

  console.log('push store and routes:');

  await t('push is off without keys: /push/key answers null, subscribing is refused, nothing is sent', async () => {
    assert.deepStrictEqual(await handlers.pushKey(), { publicKey: null });
    await assert.rejects(handlers.pushSubscribe(db, { token, subscription: sub(1), topic }), /not set up/);
    assert.strictEqual(await push.sendToUser({ email: admin.email, topic, payload: {} }, db), 0);
  });

  const keys = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.VAPID_SUBJECT = 'mailto:test@example.org';

  await t('with keys: /push/key gives the public key', async () => {
    assert.deepStrictEqual(await handlers.pushKey(), { publicKey: keys.publicKey });
  });

  await t('subscribing needs a valid token', async () => {
    await assert.rejects(handlers.pushSubscribe(db, { token: 'nope', subscription: sub(1), topic }), e => e.code === 'invalid_token');
  });

  await t('a bad subscription, topic or page address is refused', async () => {
    await assert.rejects(handlers.pushSubscribe(db, { token, subscription: { endpoint: 'http://x.test/1', keys: { p256dh: 'p', auth: 'a' } }, topic }), /https/);
    await assert.rejects(handlers.pushSubscribe(db, { token, subscription: { endpoint: 'https://x.test/1' }, topic }), /keys/);
    await assert.rejects(handlers.pushSubscribe(db, { token, subscription: sub(1), topic: 'bad topic!' }), /topic/);
    await assert.rejects(handlers.pushSubscribe(db, { token, subscription: sub(1), topic, url: 'javascript:alert(1)' }), /http/);
  });

  await t('subscribe two devices; the list is the user\'s, per topic; subscribing again replaces', async () => {
    await handlers.pushSubscribe(db, { token, subscription: sub(1), topic, url: 'https://site.test/chat', label: 'Chrome on Linux' });
    await handlers.pushSubscribe(db, { token, subscription: sub(2), topic, url: 'https://site.test/chat', label: 'Safari on iPhone' });
    await handlers.pushSubscribe(db, { token, subscription: sub(2), topic, url: 'https://site.test/chat', label: 'Safari on iPhone' });
    await handlers.pushSubscribe(db, { token, subscription: sub(1), topic: 'other:topic' });
    const { devices } = await handlers.pushDevices(db, { token, topic });
    assert.deepStrictEqual(devices.map(d => d.label).sort(), ['Chrome on Linux', 'Safari on iPhone']);
    assert.strictEqual(await push.hasDevices(admin.email, topic, db), true);
    assert.strictEqual(await push.hasDevices(admin.email, 'nobody:here', db), false);
  });

  await t('emailsByUserId maps auth user ids to emails', async () => {
    assert.deepStrictEqual(await push.emailsByUserId([admin.id, 999999], db), { [String(admin.id)]: admin.email });
  });

  await t('send reaches every device under the topic, with a per-device link', async () => {
    sent.length = 0;
    const n = await push.sendToUser({
      email: admin.email, topic, payload: { title: 'T', body: 'B', tag: 'x', url: '/general' },
      urlFor: s => `${s.url}/general`,
    }, db);
    assert.strictEqual(n, 2);
    assert.deepStrictEqual(sent.map(s => s.body.url), ['https://site.test/chat/general', 'https://site.test/chat/general']);
    assert.strictEqual(sent[0].opts.vapidDetails.publicKey, keys.publicKey);
  });

  await t('a device the push service no longer knows (410) is removed; other failures keep it', async () => {
    answer = s => s.endpoint.endsWith('/2') ? { statusCode: 410 } : { statusCode: 500 };
    const quiet = console.warn; console.warn = () => {};
    const n = await push.sendToUser({ email: admin.email, topic, payload: { title: 'T' } }, db).finally(() => { console.warn = quiet; });
    answer = () => ({ statusCode: 201 });
    assert.strictEqual(n, 0);
    const { devices } = await handlers.pushDevices(db, { token, topic });
    assert.deepStrictEqual(devices.map(d => d.endpoint), [sub(1).endpoint]);
  });

  await t('/push/test sends to the user\'s devices, linking under the page they subscribed from', async () => {
    sent.length = 0;
    const r = await handlers.pushTest(db, { token, topic, title: 'Chat', body: 'on', url: '_settings' });
    assert.strictEqual(r.sent, 1);
    assert.strictEqual(sent[0].body.url, 'https://site.test/chat/_settings');
  });

  await t('removing a device needs it to be the user\'s own', async () => {
    await assert.rejects(handlers.pushDeviceRemove(db, { token, topic, endpoint: 'https://push.example.test/send/99' }), /No such device/);
  });

  await t('unsubscribe without a token: one topic, then all; it says which topics the device still has', async () => {
    const one = await handlers.pushUnsubscribe(db, { endpoint: sub(1).endpoint, topic });
    assert.deepStrictEqual(one.topics, ['other:topic']);
    const all = await handlers.pushUnsubscribe(db, { endpoint: sub(1).endpoint });
    assert.deepStrictEqual(all.topics, []);
    assert.strictEqual(await push.hasDevices(admin.email, topic, db), false);
  });

  await t('the newest 20 devices per user and topic are kept', async () => {
    for (let i = 100; i < 123; i++) await push.subscribe(db, admin.email, { subscription: sub(i), topic });
    const list = await push.devices(db, admin.email, topic);
    assert.strictEqual(list.length, 20);
  });

  console.log('write hook:');

  await t('runs after a change with the parsed row, and a throwing hook never throws to the writer', async () => {
    const got = [];
    setWriteHook(async (ev, ctx) => { got.push({ ev, ctx }); throw new Error('boom'); }, { marker: 1 });
    const quiet = console.error; const errs = []; console.error = (...a) => errs.push(a.join(' '));
    try {
      runWriteHook('app', { type: 'change', revision: 7, action: 'U', item: { id: 5, app: 'app', type: 'x|member', data: '{"a":1}' } });
      runWriteHook('app', { type: 'change', action: 'D', item: { id: 6, app: 'app', type: 'x|member' } });
      runWriteHook('app', { type: 'other' });
      await sleep(10);
    } finally { console.error = quiet; setWriteHook(null); }
    assert.deepStrictEqual(got.map(g => g.ev), [
      { action: 'U', app: 'app', type: 'x|member', id: 5, data: { a: 1 }, revision: 7 },
      { action: 'D', app: 'app', type: 'x|member', id: 6, data: null, revision: null },
    ]);
    assert.strictEqual(got[0].ctx.marker, 1);
    assert.strictEqual(errs.filter(e => /write-hook\] failed/.test(e)).length, 2);
  });

  await t('no hook set: nothing runs', async () => {
    runWriteHook('app', { type: 'change', action: 'I', item: { id: 1, type: 't' } });
  });

  console.log(`\n=== ${pass} passed, ${fail} failed ===`);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
