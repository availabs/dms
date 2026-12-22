/**
 * The browser half of who-may-read-what in sync (planning/tasks/current/sync-per-user-permission-filtering.md):
 *   - the local copy belongs to one identity: signing in or out sends reads to the server and fetches it again;
 *   - what the server keeps back leaves the local store; its stand-ins are stored in its place;
 *   - a grant that changes what this user may see brings a full fetch, since no newer revision would;
 *   - the socket says who it is first; a burst of notices is one check;
 *   - a page room the server refused or never answered is not used to save the page's section list.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const items = new Map();
const pending = [];
const state = new Map();
const destroyed = [];

vi.mock('../src/sync/idb-store.js', () => ({
  getState: async (k) => (state.has(k) ? state.get(k) : null),
  setState: async (k, v) => { state.set(k, v); },
  removeState: async (k) => { state.delete(k); },
  initDB: async () => {}, dumpAll: async () => {},
  getItem: async (id) => items.get(String(id)) ?? null,
  getItemsByIds: async () => [],
  getItemsByAppType: async (_a, type) => [...items.values()].filter(r => r.type === type),
  getDistinctAppTypesByApp: async (app) => [...new Set([...items.values()].map(r => r.type))].map(type => ({ app, type })),
  getDistinctAppTypesByAppAndPatternPrefix: async () => [],
  upsertItemNow: async (r) => { items.set(String(r.id), r); },
  upsertItemsFromServer: async (rows) => { for (const r of rows) items.set(String(r.id), r); },
  applyChangeBatch: async (ops) => { for (const o of ops) o.action === 'delete' ? items.delete(String(o.id)) : items.set(String(o.id), o); },
  deleteItem: async (id) => { items.delete(String(id)); },
  deleteItemsByIds: async (ids) => { for (const id of ids) items.delete(String(id)); },
  updateItemData: async () => {}, createItemOffline: async () => 1, reassignItemId: async () => {}, sqliteNow: () => '',
  resetDB: async () => {}, discardAppData: async () => ({}), addPendingMutation: async () => 1,
  deletePendingMutationById: async () => {}, findFirstPendingMutation: async () => null,
  countAllPendingMutations: async () => 0, getAllPendingMutationsOrdered: async () => pending,
  altId: () => null, getPendingMutation: async () => null, deletePendingMutationsForItem: async () => 0,
  rebasePendingMutations: async () => {}, setItemTag: async () => {},
  clearRevisionWatermarks: async () => { for (const k of [...state.keys()]) if (k === 'last_revision' || k.startsWith('rev:')) state.delete(k); },
}));
vi.mock('../src/sync/yjs-store.js', () => ({
  applyLocal: (_i, d) => d, applyRemote: (_i, d) => d, initFromData: () => {}, getData: () => null,
  destroyDoc: (id) => { destroyed.push(String(id)); },
}));

const APP = 'a', PAGE = 'docs|page';
const tokenOf = (email) => `h.${btoa(JSON.stringify({ email }))}.s`;
let token, urls, reply;
class FakeWS {
  constructor() { this.readyState = 0; this.sent = []; FakeWS.last = this; }
  send(m) { this.sent.push(JSON.parse(m)); }
  close() {}
  addEventListener(_t, fn) { this.listener = fn; }
  removeEventListener() {}
}
const row = (id, type, data) => ({ id, app: APP, type, data });
const settle = () => new Promise(r => setTimeout(r, 20));
const patternRow = (ap) => row('2', 's|docs:pattern', { name: 'Docs', authPermissions: ap });

async function load() {
  vi.resetModules();
  const m = await import('../src/sync/sync-manager.js');
  const api = await import('../src/sync/index.js');
  return { m, api };
}
const start = async () => { const x = await load(); await x.api.initSync(APP, 'http://t', 's:site'); return x; };

beforeEach(() => {
  items.clear(); state.clear(); destroyed.length = 0; pending.length = 0; urls = []; token = '';
  globalThis.__SYNC_DEV = false;
  globalThis.WebSocket = FakeWS;
  globalThis.window = { localStorage: { getItem: () => token } };
  reply = { skeleton: { items: [], revision: 5 }, pattern: { items: [], revision: 5, withheld: 0 }, delta: { changes: [], revision: 6 } };
  globalThis.fetch = async (url) => {
    urls.push(url);
    const body = url.includes('/delta') ? reply.delta : url.includes('skeleton=') ? reply.skeleton : reply.pattern;
    return { ok: true, status: 200, json: async () => structuredClone(body) };
  };
});
afterEach(() => { vi.useRealTimers(); delete globalThis.window; });
const fulls = () => urls.filter(u => u.includes('bootstrap') && u.includes('pattern=')).length;

describe('the local copy belongs to one identity', () => {
  it('is reused by the same person and fetched in full for another', async () => {
    token = tokenOf('one@x');
    let { m } = await start(); await m.bootstrapPattern(PAGE); expect(fulls()).toBe(1);
    ({ m } = await start()); await m.bootstrapPattern(PAGE); expect(fulls()).toBe(1);
    token = '';
    ({ m } = await start()); await m.bootstrapPattern(PAGE); expect(fulls()).toBe(2);
  });
  it('signing in with the tab open: nothing is served locally until it is fetched again, and the socket is told', async () => {
    const { m, api } = await start();
    await m.bootstrapPattern(PAGE);
    FakeWS.last.readyState = 1; FakeWS.last.onopen(); await settle();
    expect(FakeWS.last.sent[0]).toEqual({ type: 'auth', token: '' });
    expect(FakeWS.last.sent[1].type).toBe('subscribe');
    expect(api.getSyncAPI().isLocal(APP, PAGE)).toBe(true);
    token = tokenOf('one@x');
    expect(api.getSyncAPI().isLocal(APP, PAGE)).toBe(false);
    await m.bootstrapPattern(PAGE);
    expect(fulls()).toBe(2);
    expect(api.getSyncAPI().isLocal(APP, PAGE)).toBe(true);
    expect(FakeWS.last.sent.filter(s => s.type === 'auth').at(-1).token).toBe(token);
  });
  it('an answer that arrives after the person changed is not stored', async () => {
    const { m } = await start();
    reply.pattern.items = [row('9', PAGE, { title: 'x' })];
    const f = globalThis.fetch;
    globalThis.fetch = async (u) => { const r = await f(u); if (u.includes('pattern=')) token = tokenOf('late@x'); return r; };
    await m.bootstrapPattern(PAGE);
    expect(items.has('9')).toBe(false);
  });
});

describe('what the server keeps back', () => {
  it('leaves the local store, except an edit still waiting to be sent', async () => {
    const { m } = await start();
    items.set('10', row('10', PAGE, '{"title":"mine to see"}'));
    items.set('11', row('11', 'docs|component', '{"title":"not mine"}'));
    items.set('12', row('12', 'docs|component', '{}')); pending.push({ item_id: '12' });
    items.set('13', row('13', 'other|page', '{}'));
    reply.pattern = { revision: 5, withheld: 2, items: [row('10', PAGE, { title: 'mine to see' }), row('14', PAGE, { id: 'no-access' })] };
    await m.bootstrapPattern(PAGE);
    expect([...items.keys()].sort()).toEqual(['10', '12', '13', '14']);
    expect(destroyed).toContain('11'); expect(destroyed).toContain('14');
    expect(urls.every(u => u.includes('stubs=1'))).toBe(true);
  });
});

describe('a change in what this user may see', () => {
  const warm = async () => {
    reply.skeleton.items = [patternRow({ groups: { A: ['view-page'] } })];
    reply.pattern.items = [row('14', PAGE, { id: 'no-access' })];
    const x = await start(); await x.m.bootstrapPattern(PAGE);
    expect(fulls()).toBe(1);
    return x;
  };
  it('a stand-in that became a real row', async () => {
    const { m } = await warm();
    reply.delta.changes = [{ item_id: '14', action: 'U', app: APP, type: PAGE, data: { title: 'now' }, revision: 6 }];
    reply.pattern.items = [row('14', PAGE, { title: 'now' }), row('15', 'docs|component', { title: 'its section' })];
    await m.revalidateNow(); await settle();
    expect(items.has('15')).toBe(true);
    const n = fulls(); reply.delta.changes = []; await m.revalidateNow(); await settle();
    expect(fulls()).toBe(n);
  });
  it('a pattern whose grants changed, and only then', async () => {
    const { m } = await warm();
    await m.revalidateNow(); await settle();
    expect(fulls()).toBe(1);
    reply.skeleton.items = [patternRow({ groups: { A: ['view-page'], B: ['view-page'] } })];
    await m.revalidateNow(); await settle();
    expect(fulls()).toBe(2);
    await m.revalidateNow(); await settle();
    expect(fulls()).toBe(2);
  });
});

it('a burst of notices is one check', async () => {
  const { m } = await start(); await m.bootstrapPattern(PAGE);
  vi.useFakeTimers();
  urls = [];
  for (let i = 0; i < 5; i++) await FakeWS.last.onmessage({ data: JSON.stringify({ type: 'change', action: 'U', revision: 7 + i, item: { id: '20', app: APP, type: PAGE, dataOmitted: true } }) });
  expect(items.has('20')).toBe(false);
  await vi.advanceTimersByTimeAsync(2500);
  expect(urls.filter(u => u.includes('/delta')).length).toBe(1);
});

describe('a page room', () => {
  const join = async () => {
    await start();
    FakeWS.last.readyState = 1; FakeWS.last.onopen(); await settle();
    const { joinPageStructureRoom, getStructureRooms } = await import('../src/sync/page-structure-provider.js');
    const room = joinPageStructureRoom('30', [{ id: 1, ref: 'r' }]);
    return { room, getStructureRooms, say: (m) => FakeWS.last.listener({ data: JSON.stringify({ itemId: '30', ...m }) }) };
  };
  it('names its app; answered: usable; refused: not usable, not seeded, sends nothing', async () => {
    const a = await join();
    expect(FakeWS.last.sent.find(s => s.type === 'join-room')).toEqual({ type: 'join-room', app: APP, itemId: '30' });
    a.say({ type: 'yjs-sync-step1', stateVector: btoa('\0') });
    await a.room.ready; expect(a.room.usable()).toBe(true); expect(a.room.sectionsArray.length).toBe(1);
    const b = await join();
    b.say({ type: 'room-refused', op: 'read' });
    await b.room.ready; await settle();
    expect(b.room.usable()).toBe(false); expect(b.room.sectionsArray.length).toBe(0); expect(b.getStructureRooms()).toEqual([]);
    const n = FakeWS.last.sent.length; b.room.sectionsArray.push([{ id: 2 }]); expect(FakeWS.last.sent.length).toBe(n);
  });
  it('never answered: not usable', async () => {
    const { room } = await join();
    await new Promise(r => setTimeout(r, 5100));
    await room.ready; expect(room.usable()).toBe(false);
  }, 8000);
});
