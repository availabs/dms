/**
 * The client half of the stale-write guard (planning/tasks/current/sync-stale-write-guard.md).
 *
 * The incident: a browser's queued copy of a whole site row, made a day earlier, was pushed again on every load
 * and — once someone signed in there — overwrote the live row. Covered here:
 *   - an edit pushes only the keys it changed, with the row's tag as its base (F2, the guard);
 *   - a 409 (stale) or 428 (no base) refusal corrects the client: the server's row in the mirror and the Yjs doc,
 *     every queued edit of the row dropped, the user told, no retry (R1);
 *   - a push that lands moves the row's tag on and rebases the row's other queued edits;
 *   - a queued edit is pushed by its own id, whatever spelling of the row id the server answers with (F3);
 *   - another user's queued edit is held, never pushed under this user (F4); a day-old one is dropped (F3);
 *   - delta and broadcast rows carry their tag into the mirror.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const items = new Map();       // id (as given) → record
const pending = new Map();     // mutation id → row
const state = new Map();
let nextMutation = 1;
const remote = [];             // applyRemote calls

const alt = (id) => (typeof id === 'number' ? String(id) : (typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : null));
const findItem = (id) => items.get(id) ?? (alt(id) !== null ? items.get(alt(id)) : undefined);
const sameItem = (a, b) => String(a) === String(b);

vi.mock('../src/sync/idb-store.js', () => ({
  altId: (id) => alt(id),
  getState: async (k) => (state.has(k) ? state.get(k) : null),
  setState: async (k, v) => { state.set(k, v); },
  removeState: async (k) => { state.delete(k); },
  getItem: async (id) => findItem(id) ?? null,
  getItemsByIds: async () => [],
  getItemsByAppType: async () => [],
  getDistinctAppTypesByApp: async () => [],
  getDistinctAppTypesByAppAndPatternPrefix: async () => [],
  upsertItemNow: async (row) => { const prev = items.get(row.id) || {}; items.set(row.id, { ...prev, ...row, ...(row.tag ? {} : { tag: prev.tag }) }); },
  upsertItemsFromServer: async (rows) => { for (const r of rows) items.set(r.id, { ...(items.get(r.id) || {}), ...r }); },
  applyChangeBatch: async (ops) => {
    for (const op of ops) {
      if (op.action === 'delete') items.delete(op.id);
      else items.set(op.id, { ...(items.get(op.id) || {}), id: op.id, app: op.app, type: op.type, data: op.data, tag: op.tag });
    }
  },
  deleteItem: async (id) => { items.delete(id); },
  deleteItemsByIds: async (ids) => { for (const id of ids) items.delete(id); },
  updateItemData: async (id, data) => { const r = findItem(id); if (r) items.set(r.id, { ...r, data }); },
  createItemOffline: async () => 9999,
  reassignItemId: async () => {},
  sqliteNow: () => '2026-12-01T00:00:00Z',
  resetDB: async () => {},
  discardAppData: async () => ({ items: 0, mutations: 0 }),
  addPendingMutation: async (fields) => { const id = nextMutation++; pending.set(id, { id, created_at: new Date().toISOString(), ...fields }); return id; },
  deletePendingMutationById: async (id) => { pending.delete(id); },
  findFirstPendingMutation: async (itemId, action) => [...pending.values()].find(r => sameItem(r.item_id, itemId) && r.action === action) || null,
  countAllPendingMutations: async () => pending.size,
  getAllPendingMutationsOrdered: async () => [...pending.values()].sort((a, b) => a.id - b.id),
  getPendingMutation: async (id) => pending.get(id) || null,
  deletePendingMutationsForItem: async (itemId) => {
    let n = 0;
    for (const [k, r] of pending) if (sameItem(r.item_id, itemId)) { pending.delete(k); n++; }
    return n;
  },
  rebasePendingMutations: async (itemId, from, to) => {
    for (const [k, r] of pending) if (sameItem(r.item_id, itemId) && r.base === from) pending.set(k, { ...r, base: to });
  },
  setItemTag: async (id, tag) => { const r = findItem(id); if (r) items.set(r.id, { ...r, tag }); },
  clearRevisionWatermarks: async () => { for (const k of [...state.keys()]) if (k === 'last_revision' || k.startsWith('rev:')) state.delete(k); },
}));

vi.mock('../src/sync/yjs-store.js', () => ({
  applyLocal: (_id, d) => d,
  applyRemote: (id, d) => { remote.push({ id, d }); return d; },
  initFromData: () => {},
  getData: () => ({}),
}));

vi.mock('../src/sync/sync-scope.js', () => ({
  addToScope: () => {},
  clearScope: () => {},
  isLocal: () => true,
  getSyncedTypes: () => [],
}));

const APP = 'wcdb';
const SITE = { id: '1', app: APP, type: 'hub:site' };

class FakeWS {
  constructor() { this.readyState = 1; this.sent = []; FakeWS.last = this; }
  send(m) { this.sent.push(m); }
  close() {}
}

let pushes = [];
let answer = () => ({ status: 200, body: {} });

async function loadSyncManager() {
  vi.resetModules();
  globalThis.__SYNC_DEV = false;
  globalThis.WebSocket = FakeWS;
  globalThis.fetch = async (url, opts = {}) => {
    if (url.includes('/sync/push')) {
      const body = JSON.parse(opts.body);
      pushes.push(body);
      const { status, body: out } = answer(body);
      return { ok: status < 300, status, json: async () => out, text: async () => JSON.stringify(out) };
    }
    throw new Error(`unrouted fetch: ${url}`);
  };
  const mod = await import('../src/sync/sync-manager.js');
  mod.configure(APP, 'http://test', 'hub');
  return mod;
}

const settle = async () => { for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 0)); };

// a JWT-shaped token for `email` (only the payload is read, never verified, client-side)
const tokenFor = (email) => `h.${Buffer.from(JSON.stringify({ email })).toString('base64url')}.s`;
function signIn(email) {
  const store = new Map(email ? [['userToken', tokenFor(email)]] : []);
  globalThis.window = { localStorage: { getItem: (k) => store.get(k) ?? null } };
}

beforeEach(() => {
  items.clear(); pending.clear(); state.clear(); remote.length = 0;
  nextMutation = 1; pushes = [];
  answer = () => ({ status: 200, body: {} });
  signIn('owner@example.org');
  items.set('1', { ...SITE, data: JSON.stringify({ patterns: [2, 3, 7], title: 'Hub' }), tag: 'T0' });
});

describe('an edit is a patch on a named version', () => {
  it('pushes only the keys it changed, with the row tag as its base', async () => {
    answer = (b) => ({ status: 200, body: { item: { ...SITE, data: { patterns: [2, 3, 7], title: 'New' }, tag: 'T1' }, revision: 5 } });
    const sync = await loadSyncManager();
    await sync.localUpdate(1, { title: 'New' });   // the editor's spelling of the id: a number
    await settle();
    expect(pushes).toHaveLength(1);
    expect(pushes[0].action).toBe('U');
    expect(JSON.parse(pushes[0].item.data)).toEqual({ title: 'New' });   // not the merged row
    expect(pushes[0].item.base).toBe('T0');
    expect(pending.size).toBe(0);                                        // removed, though the server said "1"
    expect(items.get('1').tag).toBe('T1');                               // the next edit builds on T1
  });

  it('a second edit queued meanwhile is rebased onto the first one\'s answer, not refused', async () => {
    let n = 0;
    answer = (b) => {
      n++;
      if (b.item.base !== (n === 1 ? 'T0' : 'T1')) return { status: 409, body: { code: 'DMS_STALE_BASE', current: { ...SITE, data: {}, tag: 'TX' } } };
      return { status: 200, body: { item: { ...SITE, data: {}, tag: n === 1 ? 'T1' : 'T2' }, revision: 5 + n } };
    };
    const sync = await loadSyncManager();
    await Promise.all([sync.localUpdate('1', { title: 'a' }), sync.localUpdate('1', { title: 'b' })]);
    await settle();
    expect(pushes.map(p => p.item.base)).toEqual(['T0', 'T1']);
    expect(sync.getConflicts()).toHaveLength(0);
    expect(items.get('1').tag).toBe('T2');
  });
});

describe('the client corrects itself when the server says it is out of date (R1)', () => {
  const current = { ...SITE, data: { patterns: [2, 3, 7, 9], title: 'Hub' }, tag: 'T9', updated_at: '2026-12-01T10:00:00Z' };

  for (const [status, code] of [[409, 'DMS_STALE_BASE'], [428, 'DMS_BASE_REQUIRED']]) {
    it(`${status} ${code}: takes the server row, drops the row's queued edits, tells the user, no retry`, async () => {
      answer = () => ({ status, body: { error: 'refused', code, current } });
      const sync = await loadSyncManager();
      const seen = [];
      sync.onConflict((list) => seen.push(list.length));
      // an older queued edit of the same row, made on the same old copy
      pending.set(50, { id: 50, item_id: '1', action: 'U', app: APP, type: SITE.type, data: '{"patterns":[2,3]}', base: 'T0', user: 'owner@example.org', created_at: new Date().toISOString() });
      nextMutation = 51;
      await sync.localUpdate('1', { patterns: [2, 3] });
      await settle();
      expect(pushes).toHaveLength(1);                         // pushed once, never retried
      expect(pending.size).toBe(0);                           // every queued edit of the row dropped
      const row = items.get('1');
      expect(JSON.parse(row.data).patterns).toEqual([2, 3, 7, 9]);   // the mirror now has the server's row
      expect(row.tag).toBe('T9');
      expect(remote.some(r => String(r.id) === '1' && r.d.patterns.length === 4)).toBe(true);   // and the Yjs doc
      const conflicts = sync.getConflicts();
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0]).toMatchObject({ app: APP, type: SITE.type, reason: status === 409 ? 'stale' : 'no-base', keys: ['patterns'] });
      expect(seen.at(-1)).toBe(1);
      sync.dismissConflicts();
      expect(sync.getConflicts()).toHaveLength(0);
    });
  }
});

describe('the queue (F3, F4)', () => {
  it('holds another user\'s queued edit instead of pushing it under this user', async () => {
    pending.set(1, { id: 1, item_id: '1', action: 'U', app: APP, type: SITE.type, data: '{"patterns":[2,3]}', base: 'T0', user: 'anon', created_at: new Date().toISOString() });
    nextMutation = 2;
    signIn('owner@example.org');
    const sync = await loadSyncManager();
    await sync.bootstrapSkeleton().catch(() => {});   // the flush runs after the skeleton (fetch fails here: fine)
    // flushPending is internal: drive it through the path the skeleton bootstrap takes on success
    globalThis.fetch = async (url, opts = {}) => {
      if (url.includes('/sync/bootstrap')) return { ok: true, status: 200, json: async () => ({ items: [], revision: 10 }) };
      if (url.includes('/sync/push')) { pushes.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({ item: { ...SITE, data: {}, tag: 'T1' }, revision: 11 }) }; }
      throw new Error(url);
    };
    await sync.bootstrapSkeleton();
    await settle();
    expect(pushes).toHaveLength(0);
    expect(pending.has(1)).toBe(true);
  });

  it('drops a queued edit older than a day, and says so', async () => {
    pending.set(1, { id: 1, item_id: '1', action: 'U', app: APP, type: SITE.type, data: '{"patterns":[2,3]}', base: 'T0', user: 'owner@example.org', created_at: new Date(Date.now() - 26 * 3600 * 1000).toISOString() });
    nextMutation = 2;
    const sync = await loadSyncManager();
    globalThis.fetch = async (url, opts = {}) => {
      if (url.includes('/sync/bootstrap')) return { ok: true, status: 200, json: async () => ({ items: [], revision: 10 }) };
      if (url.includes('/sync/push')) { pushes.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({}) }; }
      throw new Error(url);
    };
    await sync.bootstrapSkeleton();
    await settle();
    expect(pushes).toHaveLength(0);
    expect(pending.size).toBe(0);
    expect(sync.getConflicts()[0]).toMatchObject({ reason: 'expired', keys: ['patterns'] });
  });

  it('pushes a legacy queued edit (no owner, no base) once; a 428 then corrects the client', async () => {
    pending.set(1, { id: 1, item_id: 1, action: 'U', app: APP, type: SITE.type, data: '{"patterns":[2,3]}', created_at: new Date().toISOString() });
    nextMutation = 2;
    const sync = await loadSyncManager();
    globalThis.fetch = async (url, opts = {}) => {
      if (url.includes('/sync/bootstrap')) return { ok: true, status: 200, json: async () => ({ items: [], revision: 10 }) };
      if (url.includes('/sync/push')) {
        pushes.push(JSON.parse(opts.body));
        const out = { code: 'DMS_BASE_REQUIRED', current: { ...SITE, data: { patterns: [2, 3, 7] }, tag: 'T5' } };
        return { ok: false, status: 428, json: async () => out, text: async () => JSON.stringify(out) };
      }
      throw new Error(url);
    };
    await sync.bootstrapSkeleton();
    await settle();
    expect(pushes).toHaveLength(1);
    expect(pushes[0].item.base).toBeUndefined();
    expect(pending.size).toBe(0);
    expect(items.get('1').tag).toBe('T5');
  });
});

describe('served rows carry their tag into the mirror', () => {
  it('a broadcast change sets the row tag', async () => {
    const sync = await loadSyncManager();
    sync.connectWS();
    await FakeWS.last.onmessage({ data: JSON.stringify({ type: 'change', revision: 20, action: 'U', item: { ...SITE, data: { title: 'x' }, tag: 'TB' } }) });
    await settle();
    expect(items.get('1').tag).toBe('TB');
  });

  it('a mirror made before tags is re-fetched in full once', async () => {
    state.set('rev:pattern:wcdb_main|page', '900'); state.set('last_revision', '950');
    const sync = await loadSyncManager();
    await sync.ensureTaggedMirror();
    expect(state.has('rev:pattern:wcdb_main|page')).toBe(false);
    expect(state.has('last_revision')).toBe(false);
    expect(state.get('mirror:tags')).toBe('1');
    state.set('rev:pattern:wcdb_main|page', '960');
    await sync.ensureTaggedMirror();                       // only once
    expect(state.get('rev:pattern:wcdb_main|page')).toBe('960');
  });
});
