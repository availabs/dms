/**
 * IndexedDB Storage for DMS Sync
 *
 * Replaces the wa-sqlite WASM Web Worker (worker.js + db-client.js) with
 * direct IndexedDB access from the main thread. See
 * sync-replace-sqlite-with-indexeddb.md for why: the query surface this
 * module needs to serve is fully enumerated (exact-key gets, exact/prefix
 * (app,type) matches, and simple ordered/counted scans over
 * pending_mutations) — nothing here needs a SQL engine, and IndexedDB is
 * already async and non-blocking on the main thread, so the extra
 * postMessage round trip a worker would add has no offsetting benefit.
 *
 * Object stores (see ADR-backed schema design in the task file):
 *   data_items       keyPath 'id', indexes: by_app (app), by_app_type ([app, type])
 *   sync_state       keyPath 'key'
 *   pending_mutations keyPath 'id' autoIncrement, index: by_item_id (item_id)
 */

const DB_NAME = 'dms-sync';
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains('data_items')) {
        // autoIncrement matches SQLite's `id INTEGER PRIMARY KEY` — createItemOffline
        // (the offline-create fallback) inserts without an explicit id and relies on
        // an auto-generated key, same as the original schema's implicit rowid.
        const store = db.createObjectStore('data_items', { keyPath: 'id', autoIncrement: true });
        store.createIndex('by_app', 'app');
        store.createIndex('by_app_type', ['app', 'type']);
      }
      if (!db.objectStoreNames.contains('sync_state')) {
        db.createObjectStore('sync_state', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('pending_mutations')) {
        const store = db.createObjectStore('pending_mutations', { keyPath: 'id', autoIncrement: true });
        store.createIndex('by_item_id', 'item_id');
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function initDB() {
  if (!dbPromise) dbPromise = openDB();
  return dbPromise;
}

/**
 * Drop and recreate all three object stores' contents. Matches worker.js's
 * old DROP TABLE + re-create behavior in effect (empty stores), without the
 * closer/reopen dance a full indexedDB.deleteDatabase() would need.
 */
export async function resetDB() {
  const db = await initDB();
  await promisifyTx(db.transaction(['data_items', 'sync_state', 'pending_mutations'], 'readwrite'), (tx) => {
    tx.objectStore('data_items').clear();
    tx.objectStore('sync_state').clear();
    tx.objectStore('pending_mutations').clear();
  });
}

/**
 * Discard one app's local mirror: its data_items rows and pending_mutations,
 * in one cross-store transaction. Backs the user menu's "Discard local data".
 *
 * Unlike resetDB() this leaves other apps' rows alone — several apps can share
 * one origin (every site run on localhost:5173, for one), and their queued
 * edits aren't this user's to throw away. sync_state is cleared whole, though:
 * its watermark keys (`last_revision`, `rev:<scope>`) carry no app, so there is
 * no telling this app's apart. A missing watermark only means a cold bootstrap,
 * which is harmless for the other apps.
 *
 * @returns {{ items: number, mutations: number }} how many rows were removed
 */
export async function discardAppData(app) {
  const db = await initDB();
  const removed = { items: 0, mutations: 0 };
  await promisifyTx(db.transaction(['data_items', 'sync_state', 'pending_mutations'], 'readwrite'), (tx) => {
    tx.objectStore('data_items').index('by_app').openCursor(IDBKeyRange.only(app)).onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      cursor.delete();
      removed.items += 1;
      cursor.continue();
    };
    // No app index on pending_mutations; the queue is small, so scan it.
    tx.objectStore('pending_mutations').openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      if (cursor.value.app === app) {
        cursor.delete();
        removed.mutations += 1;
      }
      cursor.continue();
    };
    tx.objectStore('sync_state').clear();
  });
  return removed;
}

// --- Promise helpers ---

function promisifyRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Run `work(tx)` synchronously against a freshly-opened transaction (issuing
 * whatever requests it needs), then resolve when the whole transaction
 * commits. `work` may return a value to thread through as the resolved value.
 */
function promisifyTx(tx, work) {
  return new Promise((resolve, reject) => {
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
    result = work(tx);
  });
}

async function store(name, mode = 'readonly') {
  const db = await initDB();
  return db.transaction(name, mode).objectStore(name);
}

// --- sync_state ---

export async function getState(key) {
  const s = await store('sync_state');
  const row = await promisifyRequest(s.get(key));
  return row ? row.value : null;
}

export async function setState(key, value) {
  const s = await store('sync_state', 'readwrite');
  await promisifyRequest(s.put({ key, value }));
}

/**
 * Delete a sync_state key entirely.
 *
 * Distinct from `setState(key, null)` on purpose: `setState` stores whatever it
 * is given verbatim, so writing a null through it leaves a real row behind
 * whose value is not a number. Callers that mean "forget this watermark" need
 * the key gone, so the next `getState` returns the null default and the
 * cold-start branch is taken. See sync-manager's setLastRevision.
 */
export async function removeState(key) {
  const s = await store('sync_state', 'readwrite');
  await promisifyRequest(s.delete(key));
}

// --- data_items: reads ---

/**
 * The other spelling of a row id. Postgres serves bigint ids as strings (`"1"`), SQLite as numbers, and callers
 * pass either; IndexedDB keys are type-strict, so a lookup by the wrong spelling finds nothing. That is how a
 * pushed mutation queued under `1` was never removed after the server answered with `"1"`, and was replayed on
 * every load (sync-stale-write-guard.md, F3). Every by-id lookup here tries both spellings.
 */
export function altId(id) {
  if (typeof id === 'number' && Number.isInteger(id)) return String(id);
  if (typeof id === 'string' && /^\d+$/.test(id)) return Number(id);
  return null;
}

export async function getItem(id) {
  const s = await store('data_items');
  const row = await promisifyRequest(s.get(id));
  if (row || altId(id) === null) return row;
  return promisifyRequest(s.get(altId(id)));
}

export async function getItemsByIds(ids) {
  if (!ids.length) return [];
  const s = await store('data_items');
  // both spellings of each id (altId): SQLite serves numeric ids, callers often pass strings ("64"), so a page's
  // sections came back empty after client navigation with sync on (stage4-app-platform-gaps.md)
  const rows = await Promise.all(ids.map(async (id) => {
    const row = await promisifyRequest(s.get(id));
    return row || altId(id) === null ? row : promisifyRequest(s.get(altId(id)));
  }));
  return rows.filter(Boolean);
}

/**
 * Full rows for an exact (app, type) match, ordered by id. Covers both
 * sync-manager.js's stale-item check (which only needs id/data) and
 * api/index.js's loadFromLocalDB (which needs every column) — same shape,
 * one function.
 */
export async function getItemsByAppType(app, type) {
  const s = await store('data_items');
  const idx = s.index('by_app_type');
  const rows = await promisifyRequest(idx.getAll(IDBKeyRange.only([app, type])));
  return rows.sort((a, b) => a.id - b.id);
}

/**
 * Distinct (app, type) pairs for every item under `app`.
 */
export async function getDistinctAppTypesByApp(app) {
  const s = await store('data_items');
  const idx = s.index('by_app');
  const rows = await promisifyRequest(idx.getAll(IDBKeyRange.only(app)));
  return dedupeAppType(rows);
}

/**
 * Distinct (app, type) pairs matching `type === patternType` OR
 * `type LIKE patternType || '|%'`. IndexedDB has no LIKE — the prefix half
 * is a compound-index range query, the exact half a point lookup on the same
 * index; results are merged and deduped in JS. Pattern-scoped result sets
 * are small (one pattern's own items), so two small queries plus a JS merge
 * is simpler and more debuggable than manufacturing a single derived sort
 * key that unifies both cases into one range.
 */
export async function getDistinctAppTypesByAppAndPatternPrefix(app, patternType) {
  const s = await store('data_items');
  const idx = s.index('by_app_type');

  const exact = await promisifyRequest(idx.getAll(IDBKeyRange.only([app, patternType])));
  const prefixLower = `${patternType}|`;
  const prefixUpper = `${patternType}|￿`;
  const prefixed = await promisifyRequest(
    idx.getAll(IDBKeyRange.bound([app, prefixLower], [app, prefixUpper]))
  );

  return dedupeAppType([...exact, ...prefixed]);
}

function dedupeAppType(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = `${row.app} ${row.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ app: row.app, type: row.type });
  }
  return out;
}

// --- data_items: writes ---

/**
 * Matches SQLite's `datetime('now')` output format ('YYYY-MM-DD HH:MM:SS',
 * UTC) — used wherever the original SQL stamped a timestamp with
 * `datetime('now')`, so any code that formats/compares these strings sees no
 * change in shape.
 */
export function sqliteNow() {
  return new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
}

/**
 * Single-item upsert with "now" timestamps — mirrors the locally-originated
 * / WS-pushed write paths (WS change handler, localCreate) which all ran the
 * same `INSERT ... VALUES (..., datetime('now'), datetime('now'))
 * ON CONFLICT(id) DO UPDATE SET app=,type=,data=,updated_at=datetime('now')`
 * shape. Note the ON CONFLICT SET list is narrower than the INSERT column
 * list — on conflict, created_at/created_by/updated_by are preserved from
 * the existing row, not overwritten. A blind put() can't express that (it
 * always writes the whole record), so this reads first and merges.
 */
export async function upsertItemNow({ id, app, type, data, tag }) {
  const s = await store('data_items', 'readwrite');
  const existing = await promisifyRequest(s.get(id));
  const now = sqliteNow();
  // `tag`: the server's version of the row (dms-server routes/sync/rowTag.js), the base of this client's next edit
  const record = existing
    ? { ...existing, app, type, data, updated_at: now, ...(tag ? { tag } : {}) }
    : { id, app, type, data, created_at: now, created_by: null, updated_at: now, updated_by: null, ...(tag ? { tag } : {}) };
  await promisifyRequest(s.put(record));
}

/**
 * Batched upsert of full server-supplied items (bootstrap/delta apply) — the
 * IndexedDB equivalent of applyItems' UPSERT_SQL. Same conflict-preserving
 * shape as upsertItemNow, but on conflict the new `updated_at` comes from the
 * server payload (not "now"), matching `updated_at = excluded.updated_at`.
 * Chunked at the same 500-item boundary the original used, though the reason
 * has changed: that limit existed to bound postMessage payload size, which
 * no longer applies without a worker. Kept anyway as a soft cap on how long
 * any single transaction stays open during a large pattern bootstrap.
 */
export async function upsertItemsFromServer(items) {
  const CHUNK = 500;
  const db = await initDB();
  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = items.slice(i, i + CHUNK);
    await promisifyTx(db.transaction('data_items', 'readwrite'), (tx) => {
      const s = tx.objectStore('data_items');
      for (const item of chunk) {
        s.get(item.id).onsuccess = (e) => {
          const existing = e.target.result;
          const record = existing
            ? { ...existing, app: item.app, type: item.type, data: item.data, updated_at: item.updated_at, tag: item.tag }
            : item;
          s.put(record);
        };
      }
    });
  }
}

/**
 * Applies a delta batch (mixed upserts + deletes) in one transaction — the
 * IndexedDB equivalent of applyChanges' single execBatch() call. Each
 * upsert follows the same conflict-preserving "now" semantics as
 * upsertItemNow (inlined here rather than calling it, so the whole batch —
 * upserts and deletes together — commits as one transaction, matching the
 * original's single BEGIN...COMMIT).
 *
 * @param {Array<{action:'upsert', id, app, type, data} | {action:'delete', id}>} ops
 */
export async function applyChangeBatch(ops) {
  const db = await initDB();
  const now = sqliteNow();
  await promisifyTx(db.transaction('data_items', 'readwrite'), (tx) => {
    const s = tx.objectStore('data_items');
    for (const op of ops) {
      if (op.action === 'delete') {
        s.delete(op.id);
        continue;
      }
      s.get(op.id).onsuccess = (e) => {
        const existing = e.target.result;
        const record = existing
          ? { ...existing, app: op.app, type: op.type, data: op.data, updated_at: now, tag: op.tag }
          : { id: op.id, app: op.app, type: op.type, data: op.data, created_at: now, created_by: null, updated_at: now, updated_by: null, tag: op.tag };
        s.put(record);
      };
    }
  });
}

export async function deleteItem(id) {
  const s = await store('data_items', 'readwrite');
  await promisifyRequest(s.delete(id));
}

export async function deleteItemsByIds(ids) {
  if (!ids.length) return;
  const db = await initDB();
  await promisifyTx(db.transaction('data_items', 'readwrite'), (tx) => {
    const s = tx.objectStore('data_items');
    for (const id of ids) s.delete(id);
  });
}

/**
 * Partial update: SQL's `UPDATE data_items SET data = ?, updated_at = ? WHERE id = ?`
 * touches only two columns. IndexedDB's put() always writes the whole
 * record, so this reads the existing row first and merges — the caller
 * (localUpdate) already reads the row separately for its own purposes, but
 * this stays self-contained rather than trusting a caller-supplied stale copy.
 */
export async function updateItemData(id, data, updatedAt) {
  const s = await store('data_items', 'readwrite');
  let existing = await promisifyRequest(s.get(id));
  if (!existing && altId(id) !== null) existing = await promisifyRequest(s.get(altId(id)));
  if (!existing) return;
  await promisifyRequest(s.put({ ...existing, data, updated_at: updatedAt }));
}

/**
 * Auto-id insert for the offline-create fallback. IndexedDB's add() returns
 * the generated key directly — a more direct equivalent than SQLite's
 * separate `last_insert_rowid()` follow-up query.
 */
export async function createItemOffline(fields) {
  const s = await store('data_items', 'readwrite');
  const id = await promisifyRequest(s.add(fields));
  return id;
}

/**
 * ADR 2: reassign a data_items row's primary key (offline temp id → the
 * server-assigned real id), and rewrite any pending_mutations rows pointing
 * at the old id — both in one cross-store transaction. IndexedDB can't
 * change a record's key via put(), so this is delete-old + add-new rather
 * than an UPDATE; wrapping both stores in one transaction is a small
 * correctness improvement over the original two-independent-UPDATEs SQL
 * (see the task file's ADR 2 for why).
 */
export async function reassignItemId(oldId, newId) {
  const db = await initDB();
  await promisifyTx(db.transaction(['data_items', 'pending_mutations'], 'readwrite'), (tx) => {
    const items = tx.objectStore('data_items');
    const mutations = tx.objectStore('pending_mutations');

    items.get(oldId).onsuccess = (e) => {
      const existing = e.target.result;
      if (!existing) return;
      items.delete(oldId);
      items.put({ ...existing, id: newId });
    };

    const idx = mutations.index('by_item_id');
    idx.openCursor(IDBKeyRange.only(oldId)).onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      cursor.update({ ...cursor.value, item_id: newId });
      cursor.continue();
    };
  });
}

// --- pending_mutations ---

/** Queue a mutation; returns its pending_mutations id. */
export async function addPendingMutation(fields) {
  const s = await store('pending_mutations', 'readwrite');
  return promisifyRequest(s.add({ created_at: new Date().toISOString(), ...fields }));
}

export async function deletePendingMutationById(id) {
  const s = await store('pending_mutations', 'readwrite');
  await promisifyRequest(s.delete(id));
}

/**
 * Lowest-id pending_mutations row matching (item_id, action). The by_item_id
 * index isn't compound with action (pending-mutations-per-item counts are
 * always small in practice, so filtering by action in JS after the index
 * lookup is simpler than a compound index for a rarely-hot path).
 */
export async function findFirstPendingMutation(itemId, action) {
  const rows = await getPendingMutationsForItem(itemId);
  const matches = rows.filter(r => r.action === action).sort((a, b) => a.id - b.id);
  return matches[0] || null;
}

/** Every queued mutation of a row, under either spelling of its id, oldest first. */
export async function getPendingMutationsForItem(itemId) {
  const s = await store('pending_mutations');
  const idx = s.index('by_item_id');
  const rows = await promisifyRequest(idx.getAll(IDBKeyRange.only(itemId)));
  const alt = altId(itemId);
  const more = alt === null ? [] : await promisifyRequest(idx.getAll(IDBKeyRange.only(alt)));
  return [...rows, ...more].sort((a, b) => a.id - b.id);
}

export async function getPendingMutation(id) {
  const s = await store('pending_mutations');
  return (await promisifyRequest(s.get(id))) || null;
}

/** Drop every queued mutation of a row (the server refused one as stale: the rest were made on the same old copy). */
export async function deletePendingMutationsForItem(itemId) {
  const rows = await getPendingMutationsForItem(itemId);
  if (!rows.length) return 0;
  const s = await store('pending_mutations', 'readwrite');
  for (const r of rows) s.delete(r.id);
  await new Promise((resolve, reject) => { s.transaction.oncomplete = resolve; s.transaction.onerror = () => reject(s.transaction.error); });
  return rows.length;
}

/**
 * After this client's own push of a row lands, its other queued mutations of that row that were made on the
 * same version now build on the version the server answered with: move their base along.
 */
export async function rebasePendingMutations(itemId, fromTag, toTag) {
  if (!fromTag || !toTag || fromTag === toTag) return;
  const rows = (await getPendingMutationsForItem(itemId)).filter(r => r.base === fromTag);
  if (!rows.length) return;
  const s = await store('pending_mutations', 'readwrite');
  for (const r of rows) s.put({ ...r, base: toTag });
  await new Promise((resolve, reject) => { s.transaction.oncomplete = resolve; s.transaction.onerror = () => reject(s.transaction.error); });
}

/** Record the server's version of a row (a push's answer), without touching its data. */
export async function setItemTag(id, tag) {
  if (!tag) return;
  const s = await store('data_items', 'readwrite');
  let existing = await promisifyRequest(s.get(id));
  if (!existing && altId(id) !== null) existing = await promisifyRequest(s.get(altId(id)));
  if (existing) await promisifyRequest(s.put({ ...existing, tag }));
}

/**
 * Forget every revision watermark, so the next bootstrap of each scope is a full one. Run once on a mirror made
 * before rows carried tags: its rows would otherwise stay untagged until they next changed, and an edit of an
 * untagged row names no base.
 */
export async function clearRevisionWatermarks() {
  const db = await initDB();
  await promisifyTx(db.transaction('sync_state', 'readwrite'), (tx) => {
    tx.objectStore('sync_state').openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      const k = String(cursor.key);
      if (k === 'last_revision' || k.startsWith('rev:')) cursor.delete();
      cursor.continue();
    };
  });
}

export async function countAllPendingMutations() {
  const s = await store('pending_mutations');
  return promisifyRequest(s.count());
}

export async function getAllPendingMutationsOrdered() {
  const s = await store('pending_mutations');
  const rows = await promisifyRequest(s.getAll());
  return rows.sort((a, b) => a.id - b.id);
}

// --- Dev debugging helper ---

/**
 * Dumps all three object stores to the console. IndexedDB browsing in
 * DevTools' Application tab is materially worse than `SELECT * FROM
 * data_items` was — this closes most of that gap for the common "what's
 * actually in local storage right now" need. Wired to
 * globalThis.__dmsSyncDump() in sync/index.js.
 */
export async function dumpAll() {
  const db = await initDB();
  const dump = {};
  for (const name of ['data_items', 'sync_state', 'pending_mutations']) {
    const s = db.transaction(name).objectStore(name);
    dump[name] = await promisifyRequest(s.getAll());
  }
  console.table(dump.data_items);
  console.table(dump.sync_state);
  console.table(dump.pending_mutations);
  return dump;
}
