/**
 * Who gets what from sync (planning/tasks/current/sync-per-user-permission-filtering.md): the bulk reads, the
 * broadcast and the live-edit rooms follow the same grants as the Falcor reads and the saves.
 *
 * Run: DMS_TEST_DB=dms-sqlite-test node tests/test-sync-access.js
 */
const DMS_DB = process.env.DMS_TEST_DB || 'dms-sqlite-test';
process.env.DMS_DB_ENV = DMS_DB;
delete process.env.DMS_AUTH_MODE; delete process.env.DMS_AUTH_ANON; delete process.env.DMS_SYNC_ROOMS; delete process.env.DMS_SYNC_AUTH;
const assert = require('assert');
const http = require('http');
const express = require('express');
const WebSocket = require('ws');
const Y = require('yjs');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const warn = console.warn;
console.warn = (...a) => { if (!String(a[0]).includes('would-deny')) warn(...a); };

async function run() {
  const { getDb, awaitReady } = require('../src/db');
  getDb(DMS_DB); await awaitReady();
  const db = getDb(DMS_DB);
  const AUTH = require('../src/routes/auth');
  const { createTestGraph } = require('./graph');
  const { createSyncRoutes } = require('../src/routes/sync/sync');
  const { initWebSocket, notifyChange, getWSS } = require('../src/routes/sync/ws');
  const APP = `access_${Date.now()}`;
  const controller = require('../src/routes/dms/dms.controller').createController(DMS_DB);
  const insert = async (type, data) => +(await controller.createData([APP, type, data], null))[0].id;

  const users = {
    admin: { authed: true, id: 90, email: 'admin@x', project: APP, groups: [`${APP} Admin`] },
    editor: { authed: true, id: 20, email: 'editor@x', project: APP, groups: ['Staff'] },
    reader: { authed: true, id: 21, email: 'reader@x', project: APP, groups: ['Readers'] },
    onePage: { authed: true, id: 22, email: 'one@x', project: APP, groups: ['Nobody'] },
  };
  const grants = (groups, u = {}) => ({ groups, users: u });

  // an open pattern with one restricted page, and a restricted pattern
  const openPat = await insert('prod|docs:pattern', { name: 'Docs', pattern_type: 'page', base_url: '/docs', filters: ['f'], authPermissions: grants({ public: ['view-page'], Staff: ['*'], Readers: ['view-page'] }) });
  const closedPat = await insert('prod|team:pattern', { name: 'Team', pattern_type: 'page', base_url: '/team', config: 'internal', authPermissions: grants({ Staff: ['*'], Readers: ['view-page'] }) });
  await insert('prod:site', { site_name: 's', patterns: [openPat, closedPat].map(id => ({ id, ref: `${APP}+pattern` })) });
  const page = async (inst, data) => {
    const id = await insert(`${inst}|page`, { ...data });
    const sec = await insert(`${inst}|component`, { title: `section of ${data.title}` });
    await db.promise(`UPDATE ${await require('../src/routes/uda/utils').dmsMainTable(db, APP, require('../src/db').loadConfig(DMS_DB).splitMode)} SET data = $1 WHERE id = $2`,
      [JSON.stringify({ title: `section of ${data.title}`, parent_id: id }), sec]);
    await controller.setDataById(id, { draft_sections: [{ id: sec, ref: `${APP}+${inst}|component` }] }, null);
    return { id, sec };
  };
  const open = await page('docs', { title: 'open', url_slug: 'open' });
  const own = await page('docs', { title: 'own', url_slug: 'own', authPermissions: grants({ public: [], Readers: [], Staff: ['*'] }, { 22: ['view-page'] }) });
  const team = await page('team', { title: 'team', url_slug: 'team' });
  AUTH.clearSnapshots();

  const app = express();
  app.use(express.json());
  app.use((req, _r, next) => { req.availAuthContext = { user: users[req.headers.authorization] || null }; next(); });
  app.use(createSyncRoutes(DMS_DB));
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  initWebSocket(server, db, { userFor: async (tok) => users[tok] || null });
  createSyncRoutes._notifyChange = notifyChange;
  const get = async (who, q) => (await fetch(`http://localhost:${port}/sync/${q}`, { headers: who ? { authorization: who } : {} })).json();
  const push = (who, item, action = 'U') => fetch(`http://localhost:${port}/sync/push`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { authorization: who } : {}) }, body: JSON.stringify({ action, item: { app: APP, ...item } }) });
  const ids = (r) => (r.items || r.changes).map(i => +(i.item_id ?? i.id));
  const boot = (who, scope) => get(who, `bootstrap?app=${APP}&${scope}`);
  const pat = (p) => `pattern=${encodeURIComponent(p)}`;

  console.log('\nbulk reads');
  await t('bootstrap: signed out gets the open page and its section only', async () => {
    const r = await boot(null, pat('docs|page'));
    assert(ids(r).includes(open.id) && ids(r).includes(open.sec), 'open');
    assert(!ids(r).includes(own.id), 'restricted page'); assert(!ids(r).includes(own.sec), 'its section');
    assert.strictEqual(r.withheld, 2);
    assert.deepStrictEqual(ids(await boot(null, pat('team|page'))), []);
  });
  await t('the whole-app and single-type scopes follow the same rule', async () => {
    for (const scope of ['', 'type=' + encodeURIComponent('team|component'), 'type=' + encodeURIComponent('team|page')]) {
      const got = ids(await boot(null, scope));
      for (const id of [own.id, own.sec, team.id, team.sec, closedPat]) assert(!got.includes(id), `${scope} ${id}`);
    }
  });
  await t('readers, a person named on one page, editors and admins get what they are granted', async () => {
    assert(ids(await boot('reader', pat('team|page'))).includes(team.sec));
    const one = ids(await boot('onePage', pat('docs|page')));
    assert(one.includes(own.id) && one.includes(own.sec));
    for (const who of ['editor', 'admin']) {
      const r = await boot(who, '');
      for (const id of [open.id, open.sec, own.id, own.sec, team.id, team.sec, closedPat]) assert(ids(r).includes(id), `${who} ${id}`);
      assert.strictEqual(r.withheld, 0);
    }
  });
  await t('stubs=1: a stand-in for a blocked page and pattern, never for a section', async () => {
    const r = await boot(null, `${pat('docs|page')}&stubs=1`);
    const row = r.items.find(i => +i.id === own.id);
    assert.deepStrictEqual(row.data, { id: 'no-access' }); assert.strictEqual(row.tag, undefined);
    assert(!ids(r).includes(own.sec));
    const sk = (await boot(null, 'skeleton=prod:site&stubs=1')).items.find(i => +i.id === closedPat);
    assert.strictEqual(sk.data.id, 'no-access'); assert.strictEqual(sk.data.base_url, '/team'); assert.strictEqual(sk.data.config, undefined);
  });
  await t('delta: judged on the grants as they are now', async () => {
    const q = `delta?app=${APP}&since=0`;
    const anon = await get(null, q);
    assert(ids(anon).includes(open.id));
    for (const id of [own.id, own.sec, team.id, closedPat]) assert(!ids(anon).includes(id), `${id}`);
    assert(ids(await get('editor', q)).includes(team.id));
  });

  console.log('\nthe socket');
  const connect = async (who) => {
    const ws = new WebSocket(`ws://localhost:${port}/sync/subscribe`);
    const got = [];
    ws.on('message', m => got.push(JSON.parse(m)));
    await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
    const send = (m) => ws.send(JSON.stringify(m));
    if (who !== undefined) send({ type: 'auth', token: who || '' });
    send({ type: 'subscribe', app: APP });
    await sleep(60);
    return { ws, got, send, of: (type, id) => got.filter(m => m.type === type && (id === undefined || +(m.itemId ?? m.item?.id) === id)) };
  };
  const upd = (n) => { const d = new Y.Doc(); d.getArray('draft_sections').push([{ id: n }]); return Buffer.from(Y.encodeStateAsUpdate(d)).toString('base64'); };
  await t('a broadcast carries contents only to who may read the row', async () => {
    const [ed, rd, anon, old] = [await connect('editor'), await connect('reader'), await connect(''), await connect(undefined)];
    assert.strictEqual((await push('editor', { id: team.id, type: 'team|page', data: { title: 'team 2' } })).status, 200);
    assert.strictEqual((await push('editor', { id: open.id, type: 'docs|page', data: { title: 'open 2' } })).status, 200);
    await push('editor', { id: team.sec, type: 'team|component', data: { title: 'sec 2' } });
    await sleep(300);
    for (const c of [ed, rd]) assert(c.of('change', team.id)[0].item.data, 'granted');
    for (const c of [anon, old]) {
      for (const id of [team.id, team.sec]) {
        const { item } = c.of('change', id)[0];
        assert.strictEqual(item.data, undefined); assert.strictEqual(item.tag, undefined); assert.strictEqual(item.dataOmitted, true);
      }
      assert(c.of('change', open.id)[0].item.data, 'the open page');
    }
    for (const c of [ed, rd, anon, old]) c.ws.close();
  });
  await t('rooms: joining needs read, changing needs edit; a refusal is said', async () => {
    const [ed, rd, anon] = [await connect('editor'), await connect('reader'), await connect('')];
    ed.send({ type: 'join-room', app: APP, itemId: String(team.id) }); await sleep(100);
    ed.send({ type: 'yjs-update', app: APP, itemId: String(team.id), update: upd(1) }); await sleep(100);
    rd.send({ type: 'join-room', itemId: String(team.id) });       // app taken from the subscription
    anon.send({ type: 'join-room', app: APP, itemId: String(team.id) }); await sleep(100);
    assert.strictEqual(ed.of('yjs-sync-step1').length, 1);
    assert.strictEqual(rd.of('yjs-sync-step2').length, 1);
    assert.strictEqual(anon.of('yjs-sync-step1').length + anon.of('yjs-sync-step2').length, 0);
    assert.strictEqual(anon.of('room-refused')[0].op, 'read');
    process.env.DMS_AUTH_MODE = 'enforce';
    rd.send({ type: 'yjs-update', app: APP, itemId: String(team.id), update: upd(2) });
    anon.send({ type: 'yjs-update', app: APP, itemId: String(team.id), update: upd(3) }); await sleep(100);
    delete process.env.DMS_AUTH_MODE;
    assert.strictEqual(ed.of('yjs-update').length, 0, 'nothing relayed');
    assert.strictEqual(rd.of('room-refused')[0].op, 'edit');
    for (const c of [ed, rd, anon]) c.ws.close();
  });
  await t('signing in on an open socket changes what it may do', async () => {
    const c = await connect('');
    c.send({ type: 'join-room', app: APP, itemId: String(team.id) }); await sleep(80);
    c.send({ type: 'auth', token: 'editor' });
    c.send({ type: 'join-room', app: APP, itemId: String(team.id) }); await sleep(100);
    assert.strictEqual(c.of('yjs-sync-step1').length, 1);
    c.ws.close();
  });
  await t('an update followed at once by leaving is kept', async () => {
    const c = await connect('editor'); const id = String(open.id); const n = Date.now();
    c.send({ type: 'join-room', app: APP, itemId: id }); c.send({ type: 'yjs-update', app: APP, itemId: id, update: upd(n) }); c.send({ type: 'leave-room', app: APP, itemId: id });
    await sleep(300);
    c.send({ type: 'join-room', app: APP, itemId: id }); await sleep(100);
    // by content, not count: a test database reused between runs may hold older state under this id
    const d = new Y.Doc(); Y.applyUpdate(d, Buffer.from(c.of('yjs-sync-step2').at(-1).update, 'base64'));
    assert(d.getArray('draft_sections').toArray().some(x => x.id === n), 'kept');
    c.ws.close();
  });
  await t('a client older than `auth` still joins, until DMS_SYNC_ROOMS=enforce', async () => {
    const old = await connect(undefined);
    old.send({ type: 'join-room', itemId: String(open.id) }); await sleep(100);
    assert.strictEqual(old.of('yjs-sync-step1').length, 1);
    process.env.DMS_SYNC_ROOMS = 'enforce';
    old.send({ type: 'join-room', itemId: String(team.id) }); await sleep(100);
    delete process.env.DMS_SYNC_ROOMS;
    assert.strictEqual(old.of('yjs-sync-step1', team.id).length, 0);
    old.ws.close();
  });

  console.log('\nsigned-out saves');
  const save = async (who) => (await push(who, { id: open.id, type: 'docs|page', data: { title: `t${Math.random()}` } })).status;
  await t('the default is unchanged; DMS_AUTH_ANON=enforce refuses a signed-out save on both paths, and only that', async () => {
    assert.strictEqual(await save(null), 200);
    process.env.DMS_AUTH_ANON = 'enforce';
    assert.strictEqual(await save(null), 401);
    const g = createTestGraph(DMS_DB, { user: null }); await g.ready;
    const res = await g.callAsync(['dms', 'data', 'edit'], [APP, open.id, { title: 'falcor' }]).then(r => JSON.stringify(r), e => JSON.stringify(e) + e);
    assert(/Sign in/.test(res), res.slice(0, 200));
    assert.strictEqual(await save('reader'), 200, 'a signed-in refusal still follows the mode');
    assert.strictEqual(await save('editor'), 200);
    delete process.env.DMS_AUTH_ANON;
  });

  await t('a signing secret that is missing, the public default or short is reported', () => {
    const { secretProblem } = require('../src/auth/utils/crypto');
    assert(secretProblem('')); assert(secretProblem('short')); assert.strictEqual(secretProblem('x'.repeat(40)), null);
  });

  if (process.env.BENCH) {
    const N = +process.env.BENCH;
    const items = Array.from({ length: N }, (_, i) => ({ id: 1e6 + i, app: APP, type: i % 8 ? 'team|component' : 'team|page', data: { title: 'x'.repeat(2000), parent_id: i % 8 ? 1e6 + i - (i % 8) : undefined } }));
    for (const u of [null, users.reader]) { const t0 = Date.now(); await AUTH.readableItems(items, { app: APP, user: u }); console.log(`BENCH ${N} rows ${u ? 'reader' : 'anon'}: ${Date.now() - t0} ms`); }
  }

  for (const c of getWSS().clients) c.terminate();
  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
