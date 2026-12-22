/**
 * DMS Sync Manager
 *
 * Orchestrates bootstrap, delta sync, WebSocket connection, and pending mutation queue.
 * Port from research/toy-sync/client/sync-manager.js, adapted for DMS:
 *   - All operations scoped by `app`
 *   - Populates sync scope registry at bootstrap
 *   - Uses DMS table/column names (data_items)
 *   - Push mutations go through /sync/push endpoint
 *   - WebSocket subscribes per-app
 */

import {
  getState, setState,
  getItem, getItemsByAppType,
  getDistinctAppTypesByApp, getDistinctAppTypesByAppAndPatternPrefix,
  upsertItemNow, upsertItemsFromServer, applyChangeBatch,
  deleteItem, deleteItemsByIds, updateItemData, createItemOffline,
  reassignItemId, sqliteNow, resetDB, discardAppData,
  addPendingMutation, deletePendingMutationById, findFirstPendingMutation,
  countAllPendingMutations, getAllPendingMutationsOrdered,
  removeState,
  altId, getPendingMutation, deletePendingMutationsForItem, rebasePendingMutations,
  setItemTag, clearRevisionWatermarks,
} from './idb-store.js';
import { isEqual } from 'lodash-es';
import { applyLocal, applyRemote, initFromData, getData, destroyDoc } from './yjs-store.js';
import { addToScope, clearScope } from './sync-scope.js';
import { isSplitType, getKind } from '../utils/type-utils.js';

// The server's stand-in for a row this user may not see: `data.id` holds this
const NO_ACCESS = 'no-access';
const NOTICE_DELAY_MS = 2000;
// Whose copy the local store is (currentUserKey), stored, and as this tab last knew it
const MIRROR_USER = 'mirror:user';
let _mirrorUser = null;
let _switching = null;

// If a delta response exceeds this many changes, discard it and do a full
// re-bootstrap for that scope instead.  This avoids applying extremely large
// change-sets that would be slower than a fresh snapshot.
const STALE_DELTA_THRESHOLD = 1000;

// Every delta request carries this client's own threshold, so the server can
// count first and decline to serialize a payload we would only measure and
// throw away. Before this, the server built the whole response — 436 MB and
// 40-120 s of ~1 GB heap, measured live 2026-09-10 — purely so the client
// could read `changes.length` off it. The server takes min(ours, its own), so
// anything it does send is under our threshold and can never be discarded
// here; see sync-delta-change-log-bloat.md item B.
function deltaQuery(params) {
  params = `${params}&stubs=1`; // stand-ins for blocked rows, as Falcor serves them
  return `${params}&maxChanges=${STALE_DELTA_THRESHOLD}`;
}

// A delta should be dropped in favour of a fresh snapshot when the server
// refused to send it (`tooLarge`), or when it sent one over our threshold
// anyway — an older server with no `tooLarge`, or one whose own threshold is
// higher than ours.
function isDeltaTooLarge(payload) {
  if (!payload) return false;
  if (payload.tooLarge) return true;
  return Array.isArray(payload.changes) && payload.changes.length > STALE_DELTA_THRESHOLD;
}

// How many changes the delta covers: the server's count when it declined to
// send them, otherwise the length of what it did send.
function deltaSize(payload) {
  if (payload?.count != null) return payload.count;
  return Array.isArray(payload?.changes) ? payload.changes.length : 0;
}

// The server's current tail revision. A `tooLarge` response deliberately
// leaves `revision` at the `since` the client asked from — advancing it there
// would push a pre-`tooLarge` client's watermark past changes it never
// received — and reports the real tail separately.
function deltaTailRevision(payload) {
  if (payload?.latestRevision != null) return payload.latestRevision;
  if (payload?.revision != null) return payload.revision;
  return null;
}

// Event bus for invalidation
const listeners = new Set();
export function onInvalidate(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function invalidate(scope) {
  if (_batchMode) return; // suppress during batch saves
  for (const fn of listeners) fn(scope);
}

// Track this tab's OWN push revisions, for echo suppression.
//
// Echo suppression cannot be keyed by item id: a WS `change` message (or a
// delta row) for an item this tab also has a mutation in flight for is NOT
// necessarily this tab's own echo — it can just as easily be a genuinely
// different client's concurrent edit to the same item, arriving while this
// tab's own push is still in flight. Item-id keying suppressed that message
// unconditionally (and still advanced the persisted revision watermark past
// it), which silently and PERMANENTLY dropped the other client's write from
// this tab's local mirror — confirmed live 2026-08-24 (see
// concurrent-page-editing-data-loss.md, Bug 9): a hard reload did not
// recover it, because `revision > sinceRev` delta filtering never re-serves
// a revision this tab already claimed to be caught up through.
//
// A revision number is a safe key: change_log.revision is a per-app
// monotonic serial, so the exact revision returned by THIS tab's own
// `/sync/push` response can only ever appear once, on the WS
// broadcast/delta row for that exact write — never on any other client's
// write. If the WS echo happens to arrive before the push's own HTTP
// response resolves (so myRevisions doesn't have it yet), the message is
// just applied as if remote — harmless, since it's this tab's own data
// (yjs-store's applyRemote no-ops on unchanged keys) — which fails open
// (redundant apply) instead of the old failure mode (silent, permanent
// drop of someone else's write).
const myRevisions = new Set();
function markMyRevision(revision) {
  if (revision == null) return;
  myRevisions.add(revision);
  // Safety net in case the echo never arrives (e.g. this exact revision
  // gets superseded by a stale-delta re-bootstrap before it's ever seen).
  setTimeout(() => myRevisions.delete(revision), 60000);
}

let ws = null;
let wsRetryDelay = 500;
const wsMaxDelay = 30000;

// API host (set during init)
let _apiHost = '';
let _app = '';
let _siteType = '';

// Track which patterns have been bootstrapped
const _loadedPatterns = new Set();
// Inflight bootstrap promises — deduplicates concurrent calls for the same pattern
const _inflightBootstraps = new Map();

// Timestamp (ms since epoch) of the last time each pattern's freshness was
// actually confirmed against the server (a successful cold/warm bootstrap) —
// set only on success, never on an offline/failed attempt. `_loadedPatterns`
// membership alone used to be trusted forever, for the life of the tab, no
// matter how long it sat idle/backgrounded — see "there must be an expiry"
// under Bug 18 in concurrent-page-editing-data-loss.md. Paired with
// WAKE_REVALIDATE_TTL_MS and revalidateLoadedScopes() below.
const _patternLastVerified = new Map();
let _skeletonLastVerified = 0;

// How long a pattern/skeleton can go without being re-confirmed against the
// server before a wake/reconnect event should force a fresh check, rather
// than trusting it's still current indefinitely.
const WAKE_REVALIDATE_TTL_MS = 30000;

export function configure(app, apiHost, siteType = '') {
  _app = app;
  _apiHost = apiHost || '';
  _siteType = siteType;
  installVisibilityWatcher();
  installDiscardListener();
  if (_DEV) console.log(`[sync] configure: app=${app} apiHost=${_apiHost} siteType=${siteType}`);
}

// Background-tab throttling/freezing (Chrome Memory Saver and similar) can
// silently delay this tab's WS reconnect indefinitely — a frozen tab's
// queued `setTimeout` for reconnect backoff simply doesn't run until the tab
// is unfrozen, and there is otherwise no visibility/focus-driven check
// anywhere in this module (confirmed by grep, 2026-09-15 — see Bug 18's
// "Grounded mechanics" section in concurrent-page-editing-data-loss.md).
// This is the fix: force an immediate reconnect check, and an independent
// content revalidation, the moment the tab becomes visible again.
//
// Live-tested 2026-09-15 (scratchpad/gap-freeze/): a frozen tab whose network
// was cut and restored while still frozen (CDP offline emulation) never saw
// its WS readyState change from OPEN at all — no onclose ever fired, because
// the browser's own network stack never noticed anything was wrong. A
// TTL/"how long since we last confirmed freshness" gate on the revalidation
// step was tried first and is WRONG here: elapsed time doesn't tell you
// whether anything was missed, and the whole point of this backstop is that
// a zombie socket gives no other signal at all. The only thing worth gating
// on is how long the tab was actually hidden — long enough that a missed
// message is plausible — not how recently a pattern was last verified.
let _visibilityWatcherInstalled = false;
let _hiddenAt = 0;
const MIN_HIDDEN_MS_TO_REVALIDATE = 2000;
function installVisibilityWatcher() {
  if (_visibilityWatcherInstalled) return;
  if (typeof document === 'undefined') return; // non-browser environment (tests)
  _visibilityWatcherInstalled = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      _hiddenAt = Date.now();
      return;
    }
    if (document.visibilityState !== 'visible') return;
    const hiddenForMs = _hiddenAt ? Date.now() - _hiddenAt : Infinity;
    if (_DEV) console.log(`[sync] tab visible again after ~${hiddenForMs}ms hidden`);
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      wsRetryDelay = 500;
      connectWS();
    }
    if (hiddenForMs < MIN_HIDDEN_MS_TO_REVALIDATE) return; // rapid alt-tab, nothing could have changed
    // Independent of WS state — a socket that still *looks* open can be a
    // zombie the browser hasn't noticed died yet. This doesn't wait for a
    // reconnect or depend on catchUp()'s unscoped watermark (gap #2); it's a
    // plain per-pattern delta fetch off each pattern's own trusted watermark.
    // Forced unconditionally (not TTL-gated) — see doc comment above for why.
    revalidateLoadedScopes(true);
  });
}

function apiUrl(path) {
  return `${_apiHost}${path}`;
}

// Matches the Authorization convention used everywhere else in this client
// (e.g. patterns/page/pages/edit/index.jsx's `Authorization: user?.token` —
// a bare token, not "Bearer "-prefixed; the server's jwtAuth middleware
// accepts both forms). /sync/push's fetch calls previously sent no auth
// header at all, so req.availAuthContext.user was always null server-side —
// invisible for create/update (only enforced when DMS_SYNC_AUTH=1) but a
// guaranteed 401 for every delete, which checks auth unconditionally
// regardless of DMS_SYNC_AUTH, even for an actually-logged-in user.
function authHeaders() {
  let token = '';
  try {
    token = (typeof window !== 'undefined' && window.localStorage.getItem('userToken')) || '';
  } catch { /* localStorage unavailable (SSR, privacy mode) */ }
  return token
    ? { 'Content-Type': 'application/json', Authorization: token }
    : { 'Content-Type': 'application/json' };
}

// --- Bootstrap / Delta ---

// Reads a watermark, returning null for "no watermark" — i.e. cold start.
//
// The Number.isFinite guard is not defensive padding: setLastRevision used to
// store a cleared watermark as `String(null)`, so profiles in the wild carry
// the literal string "null" under these keys. That row is a real row, so
// getState returns it rather than its null default, and `parseInt("null", 10)`
// is NaN — which is not `=== null`, so every caller's cold-start test failed
// and the warm delta branch ran with `since=NaN`. The server's
// `parseInt(since, 10) || 0` then turned that into since=0, i.e. a delta over
// the app's entire change_log history. Anything non-numeric now reads as cold,
// so an affected profile heals itself on the next load.
async function getLastRevision(scope = null) {
  const key = scope ? `rev:${scope}` : 'last_revision';
  const value = await getState(key);
  if (value === null || value === undefined) return null;
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

// Passing null/undefined CLEARS the watermark (deletes the key), which is what
// every "re-bootstrap from scratch" path means by it. Writing String(null)
// here instead is the bug described on getLastRevision.
async function setLastRevision(rev, scope = null) {
  const key = scope ? `rev:${scope}` : 'last_revision';
  if (rev === null || rev === undefined) {
    await removeState(key);
    return;
  }
  await setState(key, String(rev));
}

// Advances the UNSCOPED `last_revision` watermark to `revision` — the one
// catchUp() reads on every WS reconnect — never regresses it. Every scoped
// bootstrap (skeleton, or a pattern's cold/warm fetch) must call this right
// after writing its own scoped watermark.
//
// Without this, the unscoped key is only ever written by a live WS `change`
// message or by catchUp() itself succeeding — nothing writes it on the much
// more common per-pattern bootstrap/delta path. A session that mostly reads
// (navigates around, never edits, and is quiet enough to never catch a live
// broadcast) can bootstrap and warm-delta several patterns correctly — each
// advancing its OWN scoped watermark — while the unscoped one sits at
// whatever it started at (or stays `null` forever, making catchUp() a
// permanent no-op — see its own null check). Confirmed live 2026-09-14 on
// `shaun-test-app`: `last_revision` was stuck at 867575 while
// `rev:pattern:admin|page`/`rev:pattern:pattern`/`rev:skeleton:prod:site` had
// all independently advanced past 900000 — exactly this gap, not a stale/dead
// tab (Bug 18's original framing) or a stale in-memory editor snapshot (this
// file's `page-structure-provider.js` fix) — see
// concurrent-page-editing-data-loss.md, Bug 18, "Live watermark-gap
// confirmation" section.
//
// Safe to always take the max: `revision` is a single counter across the
// whole app (not per-type — see sync/CLAUDE.md), monotonically non-decreasing
// over time, so any two calls (in either order) converge on the true tip.
// Bumping the unscoped watermark forward can only make a future catchUp()
// skip changes to types this tab has never bootstrapped anyway (harmless —
// they aren't served locally until their own on-demand bootstrap runs); it
// can never cause it to miss a change to an already-scoped type, since that
// type's own bootstrap just fetched everything up to (at least) this exact
// revision.
async function bumpLastRevision(revision) {
  if (revision === null || revision === undefined) return;
  const current = await getLastRevision();
  if (current === null || revision > current) {
    await setLastRevision(revision);
  }
}

async function applyChanges(changes) {
  const ops = [];
  for (const change of changes) {
    if (myRevisions.has(change.revision)) { myRevisions.delete(change.revision); continue; }

    if (change.action === 'I' || change.action === 'U') {
      const dataStr = typeof change.data === 'string' ? change.data : JSON.stringify(change.data || {});
      if (isNoAccess(dataStr)) destroyDoc(change.item_id);
      ops.push({ action: 'upsert', id: change.item_id, app: change.app, type: change.type, data: dataStr, tag: change.tag });
    } else if (change.action === 'D') {
      ops.push({ action: 'delete', id: change.item_id });
    }
  }
  if (ops.length > 0) {
    await applyChangeBatch(ops);
  }
}

async function applyItems(items) {
  const normalized = items.map(item => ({
    id: item.id, app: item.app, type: item.type,
    data: typeof item.data === 'string' ? item.data : JSON.stringify(item.data || {}),
    created_at: item.created_at, created_by: item.created_by,
    updated_at: item.updated_at, updated_by: item.updated_by,
    tag: item.tag,
  }));
  await upsertItemsFromServer(normalized);

  // Register types in sync scope + init Yjs docs (these are cheap in-memory ops)
  for (const item of items) {
    addToScope(item.app, item.type);
    try {
      const parsed = typeof item.data === 'string' ? JSON.parse(item.data) : item.data;
      // a stand-in for a row this user can't see: nothing to edit, and nothing an earlier copy may merge into
      if (parsed?.id === NO_ACCESS) destroyDoc(item.id);
      else initFromData(item.id, parsed);
    } catch { /* ignore parse errors */ }
  }
}

const _DEV = typeof globalThis.__SYNC_DEV !== 'undefined' ? globalThis.__SYNC_DEV
  : (typeof import.meta !== 'undefined' && import.meta.env?.DEV);

// One-shot per session — the steady state finds nothing, so there is no point
// re-scanning on every skeleton bootstrap (which also runs on every
// reBootstrapLoadedScopes).
let _purgedSplitRows = false;

/**
 * Delete any split-type (`:data`) rows an earlier build wrote into the local
 * mirror.
 *
 * Those rows only ever got there via the WS broadcast, which used to ship
 * dataset-row payloads in full (see sync-ws-broadcast-split-row-payload.md).
 * They are unreachable dead weight: /sync/bootstrap and /sync/delta never
 * mention these types, so nothing refreshes them and nothing removes them —
 * a stale multi-megabyte row could sit in a browser profile indefinitely.
 * Existing profiles have to clean themselves up, hence this pass.
 *
 * Cost in the steady state is one distinct-types index scan per session.
 */
async function purgeLocalSplitRows() {
  if (_purgedSplitRows) return;
  _purgedSplitRows = true;
  try {
    const local = await getDistinctAppTypesByApp(_app);
    const splitTypes = local.filter(row => isSplitType(row.type));
    if (splitTypes.length === 0) return;
    let removed = 0;
    for (const { app, type } of splitTypes) {
      const rows = await getItemsByAppType(app, type);
      if (rows.length === 0) continue;
      await deleteItemsByIds(rows.map(r => r.id));
      removed += rows.length;
    }
    if (removed > 0) {
      console.log(`[sync] purged ${removed} locally-mirrored dataset rows across ${splitTypes.length} split types (never served by bootstrap/delta)`);
      invalidate('data_items');
    }
  } catch (err) {
    console.warn('[sync] split-row purge failed:', err.message);
  }
}

/**
 * Bootstrap the site skeleton (site row + pattern rows).
 * This is always small (<20 items) and provides the nav/route structure.
 */
export async function bootstrapSkeleton() {
  if (!_siteType) {
    console.warn('[sync] no siteType — falling back to full app bootstrap');
    return null
    //return bootstrapFull();
  }

  const scope = `skeleton:${_siteType}`;
  const me = currentUserKey();
  const lastRev = await getLastRevision(scope);
  if (_DEV) console.log(`[sync]     skeleton lastRev=${lastRev} (${lastRev === null ? 'cold' : 'warm'})`);

  try {
    // Skeleton is always small (<20 items), so we re-fetch the full snapshot
    // on every load. The server follows refs from the site row to discover
    // children (pattern items, etc.) rather than using hardcoded type conventions.
    const t0 = performance.now();
    const res = await fetch(apiUrl(`/sync/bootstrap?app=${encodeURIComponent(_app)}&skeleton=${encodeURIComponent(_siteType)}&stubs=1`), { headers: authHeaders() });
    if (!res.ok) throw new Error(`skeleton bootstrap failed: ${res.status}`);
    const { items, revision } = await res.json();
    if (currentUserKey() !== me) return; // someone else signed in meanwhile: this answer isn't theirs
    if (_DEV) console.log(`[sync]     skeleton: ${items.length} items (${(performance.now() - t0).toFixed(0)}ms)`);

    // The server response is authoritative for the skeleton. Clean up any
    // stale local items that belong to the skeleton scope but aren't in the
    // response (e.g., site row or pattern children from a previous database).
    const serverIds = new Set(items.map(i => i.id));
    const localSite = await getItemsByAppType(_app, _siteType);
    for (const row of localSite) {
      // Collect stale IDs: the site row itself + any ref children it points to
      const staleIds = [];
      if (!serverIds.has(row.id)) staleIds.push(row.id);
      try {
        const data = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {});
        for (const value of Object.values(data)) {
          if (!Array.isArray(value)) continue;
          for (const item of value) {
            // Match serverIds' actual type (String — see api/index.js's ref
            // resolution for the full explanation). This used to coerce to
            // Number, which meant this check could never match anything —
            // every ref looked "stale" here, and the resulting delete was
            // itself a silent no-op for the same reason (deleteItemsByIds
            // querying a numeric key against a string-keyed row also misses).
            // Net effect was inert rather than destructive, but still wrong.
            const refId = item?.id != null ? String(item.id) : (typeof item === 'number' ? String(item) : null);
            if (refId != null && !serverIds.has(refId)) staleIds.push(refId);
          }
        }
      } catch { /* ignore parse errors */ }
      if (staleIds.length > 0) {
        await deleteItemsByIds(staleIds);
        if (_DEV) console.log(`[sync]     skeleton: deleted ${staleIds.length} stale local items`);
      }
    }

    const accessChanged = await changesAccess(items);
    await applyItems(items);
    if (accessChanged) refetchForAccess();
    // Always add the site type to scope — even with 0 items, the site type is a valid sync target
    addToScope(_app, _siteType);
    await setLastRevision(revision, scope);
    await bumpLastRevision(revision);
    invalidate('data_items');
    console.log(`[sync] skeleton bootstrapped: ${items.length} items, rev=${revision}`);
    _skeletonLastVerified = Date.now();
  } catch (err) {
    console.warn('[sync] skeleton bootstrap failed (offline?):', err.message);
    // Offline: seed scope from whatever is in local storage
    try {
      const local = await getDistinctAppTypesByApp(_app);
      for (const row of local) addToScope(row.app, row.type);
    } catch { /* ignore */ }
  }

  await purgeLocalSplitRows();
  await flushPending();
}

/**
 * Bootstrap a specific pattern's data (pages, sections, sources, views).
 * Called on-demand when the user navigates to a pattern.
 *
 * @param {string} patternType - The full DB `type` of the item being loaded
 *   (e.g. 'my_docs|page'), as passed by api/index.js's dmsDataLoader. This is
 *   NOT the bare pattern instance name — the server (`/sync/bootstrap`,
 *   `/sync/delta`) derives the instance prefix itself (everything before the
 *   first '|') and matches all sibling types under it. This parameter was
 *   named `docType` before the type-system refactor removed `data.doc_type`
 *   entirely; renamed here for accuracy — see sync-bring-up-to-date.md Phase 1.
 * @returns {Promise<void>}
 */
export function bootstrapPattern(patternType) {
  if (!patternType) return Promise.resolve();
  const lastVerified = _patternLastVerified.get(patternType);
  const isFresh = lastVerified != null && (Date.now() - lastVerified) < WAKE_REVALIDATE_TTL_MS;
  if (_loadedPatterns.has(patternType) && isFresh) {
    if (_DEV) console.log(`[sync]     pattern '${patternType}' already loaded, skipping`);
    return Promise.resolve();
  }
  return _runPatternBootstrap(patternType);
}

// Deduplicates concurrent bootstrap/revalidate calls for the same pattern —
// shared by bootstrapPattern() (which skips entirely if already loaded and
// still within the freshness TTL) and revalidateLoadedScopes() (which always
// re-checks an already-loaded pattern on its own schedule, bypassing that
// skip on purpose).
function _runPatternBootstrap(patternType) {
  if (_inflightBootstraps.has(patternType)) {
    if (_DEV) console.log(`[sync]     pattern '${patternType}' bootstrap already inflight, waiting...`);
    return _inflightBootstraps.get(patternType);
  }
  const promise = _bootstrapPatternImpl(patternType);
  _inflightBootstraps.set(patternType, promise);
  promise.finally(() => _inflightBootstraps.delete(patternType));
  return promise;
}

async function _bootstrapPatternImpl(patternType) {
  await _switching;
  const scope = `pattern:${patternType}`;
  const me = currentUserKey();
  const lastRev = await getLastRevision(scope);
  if (_DEV) console.log(`[sync]     pattern '${patternType}' lastRev=${lastRev} (${lastRev === null ? 'cold' : 'warm'})`);

  try {
    if (lastRev === null) {
      const t0 = performance.now();
      let url = `/sync/bootstrap?app=${encodeURIComponent(_app)}&pattern=${encodeURIComponent(patternType)}&stubs=1`;
      if (_siteType) url += `&siteType=${encodeURIComponent(_siteType)}`;
      const res = await fetch(apiUrl(url), { headers: authHeaders() });
      if (!res.ok) throw new Error(`pattern bootstrap failed: ${res.status}`);
      const { items, revision, withheld } = await res.json();
      if (currentUserKey() !== me) return; // as in bootstrapSkeleton
      const tFetch = performance.now();
      if (_DEV) console.log(`[sync]     pattern '${patternType}': ${items.length} items (${(tFetch - t0).toFixed(0)}ms)`);
      if (withheld) await dropWithheld(patternType, items);
      await applyItems(items);
      // Always add the pattern type to scope — even with 0 items, creates should go through sync
      addToScope(_app, patternType);
      await setLastRevision(revision, scope);
      await bumpLastRevision(revision);
      invalidate('data_items');
      console.log(`[sync] pattern '${patternType}' bootstrapped: ${items.length} items, rev=${revision}`);
      _patternLastVerified.set(patternType, Date.now());
    } else {
      // Warm start: delta for this pattern
      const t0 = performance.now();
      let url = deltaQuery(`/sync/delta?app=${encodeURIComponent(_app)}&pattern=${encodeURIComponent(patternType)}&since=${lastRev}`);
      if (_siteType) url += `&siteType=${encodeURIComponent(_siteType)}`;
      const res = await fetch(apiUrl(url), { headers: authHeaders() });
      if (!res.ok) throw new Error(`pattern delta failed: ${res.status}`);
      const payload = await res.json();
      if (currentUserKey() !== me) return;
      const { changes = [], revision } = payload;
      if (_DEV) console.log(`[sync]     pattern '${patternType}' delta: ${deltaSize(payload)} changes (${(performance.now() - t0).toFixed(0)}ms)`);

      // Stale delta — too many changes, fall back to full re-bootstrap
      if (isDeltaTooLarge(payload)) {
        console.warn(`[sync] pattern '${patternType}' delta too large (${deltaSize(payload)} > ${STALE_DELTA_THRESHOLD}), re-bootstrapping`);
        await setLastRevision(null, scope);
        _loadedPatterns.delete(patternType);
        // Re-enter the impl, NOT the memoizing wrapper. _inflightBootstraps
        // still holds this very call's promise, so bootstrapPattern() would
        // hand it straight back and this async function would resolve its own
        // promise with itself — `TypeError: Chaining cycle detected`, raised
        // at the resolve boundary where the try/catch below cannot see it,
        // leaving the pattern permanently un-bootstrapped.
        return _bootstrapPatternImpl(patternType);
      }

      // Rows this user couldn't see before have no newer revision to bring them: only a full fetch does
      if (await changesAccess(changes)) {
        await setLastRevision(null, scope);
        refetchForAccess(patternType);
        return _bootstrapPatternImpl(patternType);
      }

      if (changes.length > 0) {
        await applyChanges(changes);
        invalidate('data_items');
      }
      await setLastRevision(revision, scope);
      await bumpLastRevision(revision);

      // Re-seed scope from local data for this pattern
      const local = await getDistinctAppTypesByAppAndPatternPrefix(_app, patternType);
      for (const row of local) addToScope(row.app, row.type);
      _patternLastVerified.set(patternType, Date.now());
    }
  } catch (err) {
    console.warn(`[sync] pattern '${patternType}' bootstrap failed (offline?):`, err.message);
    try {
      const local = await getDistinctAppTypesByAppAndPatternPrefix(_app, patternType);
      for (const row of local) addToScope(row.app, row.type);
    } catch { /* ignore */ }
  }

  _loadedPatterns.add(patternType);

  // Subscribe WebSocket to this pattern
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'subscribe', app: _app, pattern: patternType }));
  }
}

/**
 * Check if a pattern has been bootstrapped.
 */
export function isPatternLoaded(patternType) {
  return _loadedPatterns.has(patternType);
}

/**
 * Legacy full-app bootstrap (backward compat / fallback).
 */
async function bootstrapFull() {
  const lastRev = await getLastRevision();
  if (_DEV) console.log(`[sync]     lastRevision=${lastRev} (${lastRev === null ? 'cold start — full bootstrap' : 'warm start — delta sync'})`);

  try {
    if (lastRev === null) {
      const t0 = performance.now();
      const res = await fetch(apiUrl(`/sync/bootstrap?app=${encodeURIComponent(_app)}`), { headers: authHeaders() });
      if (!res.ok) throw new Error(`bootstrap failed: ${res.status}`);
      const { items, revision } = await res.json();
      const tFetch = performance.now();
      if (_DEV) console.log(`[sync]     fetched ${items.length} items (${(tFetch - t0).toFixed(0)}ms)`);
      await applyItems(items);
      const tApply = performance.now();
      if (_DEV) console.log(`[sync]     applied to local SQLite (${(tApply - tFetch).toFixed(0)}ms)`);
      await setLastRevision(revision);
      invalidate('data_items');
      console.log(`[sync] bootstrapped ${items.length} items, revision=${revision}`);
    } else {
      const t0 = performance.now();
      const res = await fetch(apiUrl(deltaQuery(`/sync/delta?app=${encodeURIComponent(_app)}&since=${lastRev}`)), { headers: authHeaders() });
      if (!res.ok) throw new Error(`delta failed: ${res.status}`);
      const payload = await res.json();
      const { changes = [], revision } = payload;
      const tFetch = performance.now();
      if (_DEV) console.log(`[sync]     delta: ${deltaSize(payload)} changes since rev ${lastRev} (${(tFetch - t0).toFixed(0)}ms)`);

      // Stale delta — too many changes, fall back to full re-bootstrap.
      // setLastRevision(null) genuinely clears the key now, so the recursive
      // call takes the cold branch. While it stored String(null) instead,
      // this recursed straight back into the warm branch with `since=NaN`,
      // which the server read as since=0 — a delta over the app's whole
      // change_log, forever.
      if (isDeltaTooLarge(payload)) {
        console.warn(`[sync] full delta too large (${deltaSize(payload)} > ${STALE_DELTA_THRESHOLD}), re-bootstrapping`);
        await setLastRevision(null);
        return bootstrapFull();
      }

      if (changes.length > 0) {
        await applyChanges(changes);
        invalidate('data_items');
        if (_DEV) console.log(`[sync]     applied ${changes.length} deltas (${(performance.now() - tFetch).toFixed(0)}ms)`);
      }
      await setLastRevision(revision);

      // Re-seed sync scope from local data (warm start)
      const local = await getDistinctAppTypesByApp(_app);
      for (const row of local) {
        addToScope(row.app, row.type);
      }
      if (_DEV) console.log(`[sync]     scope seeded: ${local.length} types from local data`);
    }
  } catch (err) {
    console.warn('[sync] bootstrap/delta failed (offline?):', err.message);

    // Still seed scope from existing local data if we're offline
    try {
      const local = await getDistinctAppTypesByApp(_app);
      for (const row of local) {
        addToScope(row.app, row.type);
      }
      if (_DEV) console.log(`[sync]     offline — scope seeded from ${local.length} local types`);
    } catch { /* ignore */ }
  }

  await flushPending();
}

// --- WebSocket ---

export function connectWS() {
  const wsHost = _apiHost.replace(/^http/, 'ws');
  const url = wsHost
    ? `${wsHost}/sync/subscribe`
    : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/sync/subscribe`;

  ws = new WebSocket(url);

  ws.onopen = () => {
    console.log('[sync] WebSocket connected');
    wsRetryDelay = 500;

    // Who we are, before anything that depends on it (a server that predates this message ignores it)
    identifySocket();
    // Subscribe to our app
    ws.send(JSON.stringify({ type: 'subscribe', app: _app }));

    // Re-subscribe to all loaded patterns
    for (const patternType of _loadedPatterns) {
      ws.send(JSON.stringify({ type: 'subscribe', app: _app, pattern: patternType }));
    }

    catchUp();
    updateStatus('connected');
    notifyWSListeners();
  };

  ws.onmessage = async (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === 'change') {
        // Skip echoes — see myRevisions' doc comment for why this must be
        // keyed by revision, not item id.
        if (myRevisions.has(msg.revision)) {
          myRevisions.delete(msg.revision);
          await setLastRevision(msg.revision);
          return;
        }

        // Dataset rows are NOT mirrored locally. /sync/bootstrap and
        // /sync/delta exclude split types by design — they live in their own
        // tables and are fetched on demand through Falcor/UDA — but this
        // handler used to apply whatever arrived, so a broadcast would parse a
        // multi-megabyte blob, run it through the Yjs merge, write it to
        // IndexedDB and register the type as locally-synced. Nothing ever read
        // that copy, nothing refreshed it, and nothing removed it.
        //
        // The invalidation is the part that matters: it debounces into
        // router.revalidate() (dmsSiteFactory.jsx), which refetches through the
        // normal on-demand path — so a dataset view still updates live. That
        // was always what drove the refresh, not the payload.
        //
        // Branch on the type, not on the server's `dataOmitted` flag, so a
        // client talking to a server that predates that flag still refuses to
        // mirror the blob.
        if (isSplitType(msg.item?.type)) {
          await setLastRevision(msg.revision);
          invalidate('data_items');
          invalidate(`data_items:${msg.item.app}+${msg.item.type}`);
          return;
        }

        // A row this user may not see (or that the server couldn't judge) arrives as a notice without
        // its contents (dms-server ws.js noticeOf). The judged delta says what became of it: nothing,
        // or a stand-in if it was readable here before. The scoped watermarks that
        // delta reads are not the one advanced here.
        if (msg.item?.dataOmitted && (msg.action === 'I' || msg.action === 'U')) {
          await setLastRevision(msg.revision);
          revalidateSoon();
          return;
        }

        if ((msg.action === 'I' || msg.action === 'U') && await changesAccess([msg.item])) refetchForAccess();
        if (msg.action === 'I' || msg.action === 'U') {
          const remoteData = typeof msg.item.data === 'string'
            ? JSON.parse(msg.item.data) : msg.item.data;
          const merged = applyRemote(msg.item.id, remoteData);
          const mergedStr = JSON.stringify(merged);

          await upsertItemNow({ id: msg.item.id, app: msg.item.app, type: msg.item.type, data: mergedStr, tag: msg.item.tag });

          // Ensure type is in scope
          addToScope(msg.item.app, msg.item.type);
        } else if (msg.action === 'D') {
          await deleteItem(msg.item.id);
        }

        await setLastRevision(msg.revision);
        invalidate('data_items');

        // Type-scoped invalidation
        if (msg.item) {
          invalidate(`data_items:${msg.item.app}+${msg.item.type}`);
        }
      }
    } catch (err) {
      console.error('[sync] ws message error:', err);
    }
  };

  ws.onclose = () => {
    console.log(`[sync] WebSocket closed, retrying in ${wsRetryDelay}ms`);
    updateStatus('disconnected');
    setTimeout(() => {
      wsRetryDelay = Math.min(wsRetryDelay * 2, wsMaxDelay);
      connectWS();
    }, wsRetryDelay);
  };

  ws.onerror = () => { /* onclose will fire */ };
}

/**
 * Cold re-bootstrap of every scope this client actually holds — the site
 * skeleton, plus each pattern loaded so far.
 *
 * catchUp's delta is app-wide, but the local mirror only ever holds the
 * skeleton and the patterns the user has navigated to, so those are the only
 * snapshots worth re-fetching when a delta is refused as too large.
 *
 * The skeleton's own watermark is deliberately left alone: bootstrapSkeleton
 * re-fetches its full snapshot on every call regardless (it reads the
 * watermark only to log cold vs. warm), so clearing it would be churn.
 */
async function reBootstrapLoadedScopes() {
  const patterns = [..._loadedPatterns];
  for (const patternType of patterns) {
    await setLastRevision(null, `pattern:${patternType}`);
    _loadedPatterns.delete(patternType);
  }
  await bootstrapSkeleton();
  for (const patternType of patterns) {
    await bootstrapPattern(patternType);
  }
}

/**
 * Force a fresh delta check for every currently-loaded pattern — each off its
 * OWN scoped watermark (the same trusted warm-delta path bootstrapPattern()
 * already uses on navigation), plus the skeleton. This is the real backstop
 * against a tab whose content has gone stale with no other signal to fix it:
 *
 * - It never depends on the unscoped `last_revision` watermark catchUpUnscoped()
 *   reads — so it can't be defeated by that cursor being null or stale on a
 *   mostly-read-only tab (gap #2, concurrent-page-editing-data-loss.md).
 * - It's a plain HTTP delta fetch per pattern, so it works even while a WS
 *   reconnect is still pending or never happens at all.
 *
 * `force` bypasses WAKE_REVALIDATE_TTL_MS — used by catchUp()'s backstop call
 * below, where a WS reconnect is already a rare enough event that the extra
 * requests are cheap. The visibility-change trigger does NOT force, so rapid
 * tab-switching doesn't spam the server with redundant deltas.
 */
async function revalidateLoadedScopes(force = false) {
  const now = Date.now();
  const patterns = [..._loadedPatterns].filter(p => (
    force || now - (_patternLastVerified.get(p) || 0) > WAKE_REVALIDATE_TTL_MS
  ));
  const jobs = patterns.map(p => _runPatternBootstrap(p));
  if (force || now - _skeletonLastVerified > WAKE_REVALIDATE_TTL_MS) {
    jobs.push(bootstrapSkeleton());
  }
  if (jobs.length === 0) return;
  if (_DEV) console.log(`[sync] revalidating ${patterns.length} pattern(s)${force ? ' (forced)' : ''}`);
  await Promise.all(jobs);
}

/**
 * Force an immediate delta re-check of every loaded pattern (+ skeleton),
 * ignoring the wake TTL. For callers that know this tab's local mirror is
 * behind the server — e.g. room-health.js after repairing a page's structure
 * room, since the writes that made it stale (CLI/Falcor, sync-off builds) are
 * never live-broadcast to this tab (Bug 20's broadcast finding).
 */
export function revalidateNow() {
  return revalidateLoadedScopes(true);
}

async function catchUp() {
  await catchUpUnscoped();
  // Backstop for gap #2 — see revalidateLoadedScopes()'s doc comment. Runs
  // unconditionally, regardless of what happened above (success, no-op, or
  // failure), so reconnect catch-up never depends solely on that one cursor.
  await revalidateLoadedScopes(true);
}

async function catchUpUnscoped() {
  try {
    const lastRev = await getLastRevision();
    if (lastRev === null) return;

    const res = await fetch(apiUrl(deltaQuery(`/sync/delta?app=${encodeURIComponent(_app)}&since=${lastRev}`)), { headers: authHeaders() });
    if (!res.ok) return;

    const payload = await res.json();
    const { changes = [], revision } = payload;

    // Stale delta — too many changes to be worth applying one at a time.
    //
    // This branch used to call bootstrapSkeleton() and return, which left the
    // unscoped `last_revision` this function reads completely untouched:
    // bootstrapSkeleton writes `rev:skeleton:<siteType>`, a different key. So
    // every WS reconnect re-requested the identical window, the server rebuilt
    // the identical multi-hundred-MB payload, and the client measured its
    // length and threw it away — for hours, with `since` never moving (890584,
    // 893395, 905516, 907608 observed live 2026-09-10).
    //
    // Advancing to the tail the server just reported is what breaks the loop.
    // The snapshots reBootstrapLoadedScopes fetches are read AFTER that
    // revision, so the client lands at or ahead of the watermark written here;
    // the worst case is the next delta redundantly re-delivering a change the
    // snapshot already contains, which applyChanges is idempotent about. The
    // watermark is written BEFORE re-bootstrapping on purpose — a failure
    // partway through leaves the loop broken rather than re-armed.
    if (isDeltaTooLarge(payload)) {
      const tail = deltaTailRevision(payload);
      console.warn(`[sync] catchUp delta too large (${deltaSize(payload)} > ${STALE_DELTA_THRESHOLD}), advancing to rev=${tail} and re-bootstrapping loaded scopes`);
      if (tail !== null && tail > lastRev) await setLastRevision(tail);
      await reBootstrapLoadedScopes();
      return;
    }

    if (changes.length > 0) {
      await applyChanges(changes);
      invalidate('data_items');
    }
    await setLastRevision(revision);
  } catch (err) {
    console.warn('[sync] catch-up failed:', err.message);
  }
}

// --- Batch mode: suppress invalidation during multi-step saves ---
let _batchMode = false;
export function beginBatch() { _batchMode = true; }
export function endBatch() {
  _batchMode = false;
  invalidate('data_items');
}

// --- Local writes + pending mutations ---

export async function localCreate(app, type, data) {
  const dataStr = typeof data === 'string' ? data : JSON.stringify(data);

  // Push to server first to get the real ID.
  // This ensures parent refs use the server-assigned ID, not a temp SQLite rowid.
  // Falls back to optimistic local-only create when offline.
  try {
    const pushUrl = apiUrl('/sync/push');
    if (_DEV) console.log(`[sync] localCreate ${app}+${type} → pushing to server first`);
    const res = await fetch(pushUrl, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'I', item: { app, type, data: dataStr } }),
    });

    if (res.ok) {
      const { item: serverItem, revision } = await res.json();
      const serverId = serverItem.id;
      if (_DEV) console.log(`[sync] localCreate → server assigned id=${serverId} rev=${revision}`);

      // Store locally with the server-assigned ID
      const serverDataStr = typeof serverItem.data === 'string'
        ? serverItem.data : JSON.stringify(serverItem.data || {});
      await upsertItemNow({ id: serverId, app, type, data: serverDataStr, tag: serverItem.tag });

      await setLastRevision(revision);
      markMyRevision(revision);

      // Initialize Yjs doc for this new item
      try {
        const parsed = typeof serverItem.data === 'string' ? JSON.parse(serverItem.data) : serverItem.data;
        initFromData(serverId, parsed || {});
      } catch { /* ignore parse errors */ }

      invalidate('data_items');
      invalidate(`data_items:${app}+${type}`);
      addToScope(app, type);

      return String(serverId);
    }
    // Non-ok response — fall through to offline path
    if (_DEV) console.warn(`[sync] localCreate push failed: ${res.status}, using offline path`);
  } catch (err) {
    if (_DEV) console.warn(`[sync] localCreate push failed (offline?):`, err.message);
  }

  // Offline fallback: optimistic local write with temp ID
  const now = sqliteNow();
  const tempId = await createItemOffline({
    app, type, data: dataStr, created_at: now, updated_at: now, created_by: null, updated_by: null,
  });

  const mutationId = await addPendingMutation({ item_id: tempId, action: 'I', app, type, data: dataStr, user: currentUserKey() });

  invalidate('data_items');
  invalidate(`data_items:${app}+${type}`);
  updateStatus('syncing');

  pushSerialized(tempId, () => pushMutation('I', { id: tempId, app, type, data: dataStr }, mutationId));
  return String(tempId);
}

export async function localUpdate(id, data) {
  // Get existing row (needed for app/type and to seed Yjs if not initialized)
  const existing = await getItem(id);
  const app = existing?.app || _app;
  const type = existing?.type || '';

  // Seed Yjs doc from local storage if not already initialized — prevents
  // partial updates from wiping fields when the in-memory doc was lost (e.g. page refresh)
  if (!getData(id) && existing?.data) {
    try {
      const existingData = typeof existing.data === 'string'
        ? JSON.parse(existing.data) : existing.data;
      initFromData(id, existingData);
    } catch { /* ignore parse errors */ }
  }

  // Merge via Yjs: the local mirror shows the whole merged row
  const merged = applyLocal(id, data);
  const dataStr = JSON.stringify(merged);
  if (_DEV) console.log(`[sync] localUpdate id=${id} app=${app} type=${type} keys=${Object.keys(data).join(',')}`);

  await updateItemData(id, dataStr, sqliteNow());

  // What goes to the server is only the keys this edit changed (the server merges them in), never the merged
  // copy: a queued copy of the whole row reverts every key someone else changed meanwhile (F2). `base` is the
  // server's version of the row this edit was made on (its tag); the server refuses the edit if the row has
  // changed since (sync-stale-write-guard.md).
  const patchStr = JSON.stringify(data);
  const mutationId = await addPendingMutation({
    item_id: existing?.id ?? id, action: 'U', app, type, data: patchStr,
    base: existing?.tag || null, user: currentUserKey(),
  });

  invalidate('data_items');
  invalidate(`data_items:${app}+${type}`);
  updateStatus('syncing');

  pushSerialized(existing?.id ?? id, () => pushMutation('U', { id: existing?.id ?? id, app, type, data: patchStr }, mutationId));
}

export async function localDelete(id) {
  const existing = await getItem(id);
  const app = existing?.app || _app;
  const type = existing?.type || '';

  const key = existing?.id ?? id;
  await deleteItem(key);

  const mutationId = await addPendingMutation({
    item_id: key, action: 'D', app, type, data: null, base: existing?.tag || null, user: currentUserKey(),
  });

  invalidate('data_items');
  invalidate(`data_items:${app}+${type}`);
  updateStatus('syncing');

  pushSerialized(key, () => pushMutation('D', { id: key, app, type }, mutationId));
}

// --- Push to server via /sync/push ---

// HTTP statuses a queued mutation can never recover from by being retried:
// the request is malformed, or it names an item that does not exist. Retrying
// these forever is what turned one bad mutation into 404 `[sync/push] error:
// invalid input syntax for type bigint: "no-access"` server-side errors
// (measured live 2026-09-10). Everything else stays retryable — 401/403
// because a login may follow, 408/429 because they are transient by
// definition, and every 5xx because a server restart genuinely can fix it.
const PERMANENT_PUSH_STATUSES = new Set([400, 404, 409, 410, 422, 428]);

// The server's refusals that mean "this edit was made on a version of the row that isn't the current one"
// (409 DMS_STALE_BASE) or "names no version" (428 DMS_BASE_REQUIRED). Both carry the current row, and the client
// corrects itself from it (healStale) instead of retrying or silently dropping the edit.
const STALE_CODES = new Set(['DMS_STALE_BASE', 'DMS_BASE_REQUIRED']);

/**
 * Push one queued mutation. `mutationId` names its pending_mutations row: the base is read from it at send time
 * (an earlier push of the same row may have moved it on, rebasePendingMutations), and a row that is gone was
 * already pushed or dropped, so nothing is sent.
 */
async function pushMutation(action, item, mutationId = null) {
  const pushUrl = apiUrl('/sync/push');
  let base = item.base ?? null;
  if (mutationId != null) {
    const queued = await getPendingMutation(mutationId);
    if (!queued) return;
    base = queued.base ?? null;
  }
  if (_DEV) console.log(`[sync] pushMutation ${action} id=${item.id} base=${base} → ${pushUrl}`);
  try {
    const res = await fetch(pushUrl, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action, item: base ? { ...item, base } : item }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let errBody = null;
      try { errBody = JSON.parse(errText); } catch { /* not JSON */ }
      if ((res.status === 409 || res.status === 428) && errBody && STALE_CODES.has(errBody.code) && errBody.current) {
        await healStale(action, item, errBody);
        return;
      }
      const httpErr = new Error(`push failed: ${res.status} ${errText}`);
      httpErr.status = res.status;
      throw httpErr;
    }
    const { item: serverItem, revision } = await res.json();
    if (_DEV) console.log(`[sync] push ${action} id=${item.id} → server id=${serverItem?.id} rev=${revision}`);

    // If the server assigned a different ID (create), update local
    if (action === 'I' && serverItem.id !== item.id) {
      // ADR 2: IndexedDB can't change a record's key via put(), so this is
      // delete-old + add-new under the hood — done as one cross-store
      // transaction with the matching pending_mutations rewrite (see
      // idb-store.js's reassignItemId), which is actually a small
      // correctness improvement over the original two independent UPDATEs.
      await reassignItemId(item.id, serverItem.id);
    }

    await setLastRevision(revision);
    markMyRevision(revision);
    _flushDelay = FLUSH_DELAY_MIN; // a push got through — reset the backoff
    if (mutationId != null) await deletePendingMutationById(mutationId);
    else await removePending(serverItem.id || item.id, action);
    if (action !== 'D' && serverItem?.tag) {
      // the row's version is now the server's answer: the next edit builds on it, and so do this client's other
      // queued edits of the row that were made on the version just replaced
      await setItemTag(serverItem.id ?? item.id, serverItem.tag);
      await rebasePendingMutations(serverItem.id ?? item.id, base, serverItem.tag);
    }
    if ((await countAllPendingMutations()) === 0) updateStatus('connected');
  } catch (err) {
    if (PERMANENT_PUSH_STATUSES.has(err.status)) {
      // Discard it instead of retrying. Same tradeoff clearPendingMutations
      // documents — the LOCAL optimistic write stays as-is, so this item can
      // remain diverged from the server until the next bootstrap/delta
      // corrects it — but without requiring someone to notice and invoke that
      // by hand, and without blocking every other queued mutation behind a
      // request that can only ever fail.
      console.error(`[sync] push ${action} PERMANENTLY REJECTED id=${item.id} (HTTP ${err.status}) — discarding queued mutation:`, err.message);
      if (mutationId != null) await deletePendingMutationById(mutationId);
      else await removePending(item.id, action);
      return;
    }
    console.error(`[sync] push ${action} FAILED id=${item.id}:`, err.message, err);
    retryFlush();
  }
}

/**
 * The server refused an edit as made on an out-of-date copy of the row (or naming no version of it), and sent
 * the row as it is now. Correct this client from it (owner, 2026-11-30: "if the client gets out of sync in this
 * way and the server tells it, it corrects itself"): take the current row into the local mirror and the row's
 * Yjs doc, drop every queued edit of the row (they were all made on the same old copy), refresh what shows it,
 * and tell the user what wasn't saved. Never a retry.
 */
async function healStale(action, item, errBody) {
  const current = errBody.current;
  const keys = (() => {
    try { return Object.keys(typeof item.data === 'string' ? JSON.parse(item.data) : (item.data || {})); } catch { return []; }
  })();
  let dropped = await deletePendingMutationsForItem(item.id);
  if (String(current.id) !== String(item.id)) dropped += await deletePendingMutationsForItem(current.id);
  const dataStr = typeof current.data === 'string' ? current.data : JSON.stringify(current.data || {});
  // one copy of the row, under the server's spelling of its id
  for (const k of [item.id, altId(item.id)]) {
    if (k != null && String(k) === String(current.id) && k !== current.id) await deleteItem(k);
  }
  await upsertItemsFromServer([{
    id: current.id, app: current.app, type: current.type, data: dataStr,
    created_at: current.created_at, created_by: current.created_by,
    updated_at: current.updated_at, updated_by: current.updated_by, tag: current.tag,
  }]);
  try {
    const parsed = JSON.parse(dataStr);
    applyRemote(current.id, parsed);
    if (String(item.id) === String(current.id) && item.id !== current.id) applyRemote(item.id, parsed);
  } catch { /* unparsable data: the mirror still has it */ }
  addToScope(current.app, current.type);
  invalidate('data_items');
  invalidate(`data_items:${current.app}+${current.type}`);
  reportConflict({
    id: current.id, app: current.app, type: current.type, action, keys, dropped,
    reason: errBody.code === 'DMS_BASE_REQUIRED' ? 'no-base' : 'stale',
  });
  if ((await countAllPendingMutations()) === 0) {
    _flushDelay = FLUSH_DELAY_MIN;
    updateStatus('connected');
  }
}

// --- Conflicts: edits the server refused (or the queue dropped) and the client corrected itself after ---

const conflictListeners = new Set();
let _conflicts = [];

/** Edits that weren't saved, newest last: { id, app, type, action, keys, reason, at }. */
export function getConflicts() { return _conflicts; }
export function onConflict(fn) { conflictListeners.add(fn); return () => conflictListeners.delete(fn); }
export function dismissConflicts() {
  _conflicts = [];
  for (const fn of conflictListeners) { try { fn(_conflicts); } catch { /* listener error */ } }
}
function reportConflict(c) {
  const entry = { ...c, at: new Date().toISOString() };
  console.warn(`[sync] edit not saved (${entry.reason}): ${entry.action} ${entry.app}+${entry.type} id=${entry.id}`
    + (entry.keys?.length ? ` keys=${entry.keys.join(',')}` : '') + ' — showing the current version');
  _conflicts = [..._conflicts.slice(-9), entry];
  for (const fn of conflictListeners) { try { fn(_conflicts); } catch { /* listener error */ } }
}

// Pushes of one row go one at a time, in order: each one's base is the version the previous one produced.
const _pushChains = new Map();
function pushSerialized(itemId, fn) {
  const k = String(itemId);
  const next = (_pushChains.get(k) || Promise.resolve()).then(fn, fn);
  _pushChains.set(k, next);
  next.finally(() => { if (_pushChains.get(k) === next) _pushChains.delete(k); });
  return next;
}

/**
 * Who this browser is signed in as, read from the stored token, so a queued edit is only ever pushed under the
 * identity that made it (F4): an edit queued signed out was replayed under the next person to sign in. Kept in
 * the local queue only.
 */
function currentUserKey() {
  let token = '';
  try { token = (typeof window !== 'undefined' && window.localStorage.getItem('userToken')) || ''; } catch { /* no storage */ }
  if (!token) return 'anon';
  try {
    const payload = token.replace(/^Bearer\s+/i, '').split('.')[1];
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return String(json.email || json.id || json.sub || 'user').toLowerCase();
  } catch {
    return 'user';
  }
}

// A queued edit older than this is dropped with a notice rather than pushed (F3): a day-old copy of a row is
// more likely to undo someone's work than to save the user's.
const MAX_PENDING_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The local store is one per browser, and holds what one person could see. For anyone else every pattern is
 * fetched in full again, which also removes what they may not see (dropWithheld).
 */
export async function ensureOwnMirror() {
  const me = currentUserKey();
  if ((await getState(MIRROR_USER)) !== me) {
    await clearRevisionWatermarks();
    await setState(MIRROR_USER, me);
  }
  _mirrorUser = me;
}

/**
 * False once someone signs in or out with this tab open: the local copy was fetched for whoever was here before.
 * Asked on every local read (index.js `isLocal`), which then goes to the server while the copy is fetched again.
 */
export function mirrorIsMine() {
  if (_mirrorUser === null || currentUserKey() === _mirrorUser) return true;
  switchMirror();
  return false;
}

function switchMirror() {
  if (_switching) return _switching;
  _switching = (async () => {
    clearScope();
    _loadedPatterns.clear();
    _patternLastVerified.clear();
    await ensureOwnMirror();
    identifySocket();
    await bootstrapSkeleton();
  })().catch(err => console.warn('[sync] switching user failed:', err.message))
    .finally(() => { _switching = null; });
  return _switching;
}

/** Tells the server who this socket is (dms-server ws.js `auth`); an empty token says signed out. */
function identifySocket() {
  if (!ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'auth', token: authHeaders().Authorization || '' }));
}

const isNoAccess = (data) => {
  try { return (typeof data === 'string' ? JSON.parse(data) : data)?.id === NO_ACCESS; } catch { return false; }
};

/**
 * Whether these incoming rows change what this user may see beyond themselves: a stand-in that is now a real row,
 * or a site / pattern row whose grants differ from the local copy's.
 */
async function changesAccess(rows) {
  for (const row of rows) {
    if (row.data == null || row.action === 'D') continue;
    const kind = getKind(row.type || '');
    const holder = kind === 'pattern' || kind === 'site';
    const local = await getItem(row.item_id ?? row.id);
    if (!local) continue;
    if (isNoAccess(local.data) !== isNoAccess(row.data)) return true;
    if (!holder) continue;
    const grantsOf = (d) => (typeof d === 'string' ? JSON.parse(d) : d)?.authPermissions ?? null;
    if (!isEqual(grantsOf(local.data), grantsOf(row.data))) return true;
  }
  return false;
}

/** Every pattern is fetched in full again: the loaded ones now (all but `except`), the rest when next opened. */
async function refetchForAccess(except = null) {
  try {
    const patterns = [..._loadedPatterns].filter(p => p !== except);
    // a fetch already under way would write its watermark after the clear and hide the gap; `except` just did
    // its own full fetch, so its watermark stands
    await Promise.allSettled([..._inflightBootstraps.values()]);
    const kept = except ? await getLastRevision(`pattern:${except}`) : null;
    await clearRevisionWatermarks();
    if (kept !== null) await setLastRevision(kept, `pattern:${except}`);
    await Promise.all(patterns.map(p => _runPatternBootstrap(p)));
  } catch (err) {
    console.warn('[sync] refetch after an access change failed:', err.message);
  }
}

/** The server kept rows back: whatever else this pattern has locally came from someone who could see it. */
async function dropWithheld(patternType, items) {
  const prefix = `${patternType.split('|')[0]}|`;
  const keep = new Set(items.map(i => String(i.id)));
  for (const p of await getAllPendingMutationsOrdered()) keep.add(String(p.item_id));
  for (const { app, type } of await getDistinctAppTypesByApp(_app)) {
    if (type !== patternType && !type.startsWith(prefix)) continue;
    const gone = (await getItemsByAppType(app, type)).filter(r => !keep.has(String(r.id))).map(r => r.id);
    if (!gone.length) continue;
    gone.forEach(destroyDoc);
    await deleteItemsByIds(gone);
  }
}

// Notices come one per change to a row this user can't see; one check covers a burst of them.
let _revalidateTimer = null;
function revalidateSoon() {
  if (_revalidateTimer) return;
  _revalidateTimer = setTimeout(() => {
    _revalidateTimer = null;
    revalidateNow().catch(err => console.warn('[sync] revalidate after a notice failed:', err));
  }, NOTICE_DELAY_MS);
}

/** The app this tab syncs, for messages about one of its rows. */
export const getSyncApp = () => _app;

/**
 * Once per browser profile: a mirror made before rows carried tags is re-fetched in full, so every row gets
 * one. Without it an untagged row's edit names no base, which an `enforce` server refuses.
 */
export async function ensureTaggedMirror() {
  const KEY = 'mirror:tags';
  if ((await getState(KEY)) === '1') return;
  await clearRevisionWatermarks();
  await setState(KEY, '1');
}

async function removePending(itemId, action) {
  const match = await findFirstPendingMutation(itemId, action);
  if (match) {
    await deletePendingMutationById(match.id);
  }

  const total = await countAllPendingMutations();
  if (total === 0) {
    _flushDelay = FLUSH_DELAY_MIN;
    updateStatus('connected');
  }
}

const FLUSH_DELAY_MIN = 500;
const FLUSH_DELAY_MAX = 30000;

let flushTimer = null;
let _flushDelay = FLUSH_DELAY_MIN;

// Exponential backoff with a ceiling. This was a flat 500 ms with no ceiling,
// so anything the server kept refusing was re-pushed twice a second for as
// long as the tab stayed open. pushMutation now discards permanently rejected
// mutations outright; this bounds the cost of everything else (an offline
// stretch, a restarting server) and resets to 500 ms as soon as a push lands.
function retryFlush() {
  if (flushTimer) return;
  const delay = _flushDelay;
  _flushDelay = Math.min(_flushDelay * 2, FLUSH_DELAY_MAX);
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    await flushPending();
  }, delay);
}

async function flushPending() {
  const rows = await getAllPendingMutationsOrdered();
  if (_DEV && rows.length > 0) console.log(`[sync] flushPending: ${rows.length} pending mutations`);
  const me = currentUserKey();
  for (const row of rows) {
    // too old to trust (F3): dropped, the user told; the mirror heals on its next bootstrap / delta
    const age = Date.now() - Date.parse(row.created_at || '');
    if (Number.isFinite(age) && age > MAX_PENDING_AGE_MS) {
      await deletePendingMutationById(row.id);
      let keys = [];
      try { keys = Object.keys(JSON.parse(row.data || '{}')); } catch { /* not JSON */ }
      reportConflict({ id: row.item_id, app: row.app, type: row.type, action: row.action, keys, dropped: 1, reason: 'expired' });
      continue;
    }
    // made by someone else in this browser (F4): kept for them, never pushed under this user's identity
    if (row.user && row.user !== me) continue;
    await pushSerialized(row.item_id, () => pushMutation(row.action, {
      id: row.item_id,
      app: row.app,
      type: row.type,
      data: row.data,
    }, row.id));
  }
  // another user's held edits don't keep this user's status at "syncing"
  const mine = (await getAllPendingMutationsOrdered()).filter(r => !r.user || r.user === me);
  if (mine.length === 0) updateStatus('connected');
}

// --- Status ---

const statusListeners = new Set();
let currentStatus = 'disconnected';

export function onStatusChange(fn) {
  statusListeners.add(fn);
  fn(currentStatus);
  return () => statusListeners.delete(fn);
}

function updateStatus(status) {
  currentStatus = status;
  for (const fn of statusListeners) fn(status);
}

export function getStatus() {
  return currentStatus;
}

// --- WebSocket access (for collab provider) ---

export function getWS() {
  return ws;
}

const wsListeners = new Set();
export function onWSChange(fn) {
  wsListeners.add(fn);
  if (ws && ws.readyState === 1) fn(ws);
  return () => wsListeners.delete(fn);
}

function notifyWSListeners() {
  for (const fn of wsListeners) fn(ws);
}

// --- Collab readiness + active room tracking ---

export function isCollabReady() {
  return ws && ws.readyState === 1;
}

// Track active collab rooms and their peer counts: itemId → peerCount
const _activeCollabRooms = new Map();
const _collabListeners = new Set();

export function registerCollabRoom(itemId) {
  _activeCollabRooms.set(itemId, _activeCollabRooms.get(itemId) || 1);
  _notifyCollabListeners();
}

export function unregisterCollabRoom(itemId) {
  _activeCollabRooms.delete(itemId);
  _notifyCollabListeners();
}

export function updateCollabPeers(itemId, count) {
  if (_activeCollabRooms.has(itemId)) {
    _activeCollabRooms.set(itemId, count);
    _notifyCollabListeners();
  }
}

export function getCollabInfo() {
  let totalPeers = 0;
  for (const count of _activeCollabRooms.values()) {
    totalPeers = Math.max(totalPeers, count);
  }
  return { rooms: _activeCollabRooms.size, peers: totalPeers };
}

export function onCollabChange(fn) {
  _collabListeners.add(fn);
  return () => _collabListeners.delete(fn);
}

function _notifyCollabListeners() {
  const info = getCollabInfo();
  for (const fn of _collabListeners) fn(info);
}

// --- Error recovery ---

/**
 * Discard every currently-queued pending mutation without pushing it again.
 * For a mutation that can never succeed (e.g. one queued against the
 * server's 'no-access' placeholder id — see the page-edit autosave guard
 * this pairs with, found live 2026-09-09), this is the only way out:
 * retryFlush() has no backoff ceiling and would otherwise hit /sync/push
 * forever, spamming the console and server on every future page load in
 * this browser profile. This only stops the retry loop — the LOCAL
 * optimistic write each discarded mutation represented is left as-is, so
 * local/server state can stay diverged for that item until the next full
 * bootstrap/delta corrects it. Same tradeoff resetAndRebootstrap makes,
 * just scoped to the stuck mutations instead of wiping all local data.
 */
export async function clearPendingMutations() {
  const rows = await getAllPendingMutationsOrdered();
  for (const row of rows) {
    await deletePendingMutationById(row.id);
  }
  if ((await countAllPendingMutations()) === 0) {
    updateStatus('connected');
  }
}

let _recovering = false;

export async function resetAndRebootstrap() {
  if (_recovering) return;
  _recovering = true;
  console.warn('[sync] resetting local database and re-bootstrapping...');
  updateStatus('recovering');

  try {
    await resetDB();

    // Clear in-memory state
    _loadedPatterns.clear();
    myRevisions.clear();
    clearScope();

    // Re-bootstrap
    await bootstrapSkeleton();

    updateStatus('connected');
  } catch (err) {
    console.error('[sync] recovery failed:', err);
    updateStatus('error');
  } finally {
    _recovering = false;
  }
}

// --- Discard local data (user menu) ---
//
// The manual escape hatch for a local mirror that has drifted from the server
// in a way sync can't heal on its own — e.g. a page the server deleted that
// this browser still serves (found 2026-09-28: page 54519, created and deleted
// by an agent's CLI test run, kept rendering on `/`). See
// planning/tasks/current/sync-discard-local-data.md.
//
// Deliberately NOT resetAndRebootstrap(): that wipes every app on the origin,
// leaves the in-memory Yjs docs and in-flight bootstraps/pushes of the old
// state running, and other tabs keep writing their pre-reset view back. Here
// the caller reloads the page right after, and every other tab of this app is
// told to reload too, so all in-memory state is rebuilt from the server.
const DISCARD_CHANNEL = 'dms-sync-discard';

// One instance per tab, used both to listen and to post: a BroadcastChannel
// instance never receives its own messages, so posting through it tells every
// OTHER tab without reloading this one out from under the caller.
let _discardChannel = null;
function installDiscardListener() {
  if (_discardChannel) return;
  if (typeof BroadcastChannel === 'undefined') return; // non-browser environment (tests)
  _discardChannel = new BroadcastChannel(DISCARD_CHANNEL);
  _discardChannel.onmessage = (e) => {
    if (e.data?.app !== _app) return;
    console.warn('[sync] local data discarded in another tab — reloading');
    window.location.reload();
  };
}

/**
 * This app's queued, not-yet-pushed edits — for the confirm prompt before a
 * discard. `creates` are offline-created items (temp ids): their only copy is
 * local, so discarding loses them outright rather than just the latest edit.
 */
export async function getPendingSummary() {
  const rows = (await getAllPendingMutationsOrdered()).filter(r => r.app === _app);
  return { total: rows.length, creates: rows.filter(r => r.action === 'I').length };
}

/**
 * Delete this app's local mirror (rows, queued edits, watermarks) and tell
 * other tabs to reload. The CALLER must reload this tab straight after —
 * nothing here rebuilds in-memory state (scope, Yjs docs, loaded patterns).
 */
export async function discardLocalData() {
  // Stop live changes landing in the store while it's being emptied, and
  // stop onclose from scheduling a reconnect.
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  const removed = await discardAppData(_app);
  console.warn(`[sync] discarded local data for ${_app}: ${removed.items} rows, ${removed.mutations} pending edits`);
  _discardChannel?.postMessage({ app: _app });
  return removed;
}

// --- Pending count ---

export async function getPendingCount() {
  return countAllPendingMutations();
}
