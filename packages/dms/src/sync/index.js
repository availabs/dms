/**
 * DMS Sync — Public API
 *
 * Entry point for the local-first sync system.
 * Opt-in via VITE_DMS_SYNC=1 environment variable.
 *
 * Usage:
 *   import { initSync, isReady } from './sync';
 *   await initSync('myapp', 'http://localhost:3001');
 */

import { initDB, getItem, getItemsByIds, getItemsByAppType, dumpAll } from './idb-store.js';
import { configure, bootstrapSkeleton, bootstrapPattern, isPatternLoaded,
         connectWS, localCreate, localUpdate, localDelete,
         beginBatch, endBatch,
         onInvalidate, onStatusChange, getStatus, getWS, onWSChange, getPendingCount,
         isCollabReady,
         registerCollabRoom, unregisterCollabRoom, updateCollabPeers, getCollabInfo, onCollabChange,
         resetAndRebootstrap, clearPendingMutations, ensureTaggedMirror, ensureOwnMirror, mirrorIsMine,
         getConflicts, onConflict, dismissConflicts } from './sync-manager.js';
import { isLocal as inScope, addToScope, getSyncedTypes, clearScope } from './sync-scope.js';

// Served locally only while the local copy was fetched for whoever is signed in now
const isLocal = (app, type) => mirrorIsMine() && inScope(app, type);

let _ready = false;
let _initPromise = null;

const _DEV = import.meta.env?.DEV;

/**
 * Initialize the sync system.
 *
 * Loads only the site skeleton (site + pattern rows) initially.
 * Pattern data is loaded on-demand via bootstrapPattern().
 *
 * @param {string} app - DMS application name
 * @param {string} [apiHost] - API host URL (e.g., 'http://localhost:3001').
 * @param {string} [siteType] - Site type for skeleton bootstrap.
 * @returns {Promise<Object>} Sync API
 */
export async function initSync(app, apiHost = '', siteType = '') {
  if (_initPromise) return _initPromise;

  _initPromise = (async () => {
    const t0 = performance.now();
    if (_DEV) console.log('[sync] starting init for app:', app, 'siteType:', siteType);

    configure(app, apiHost, siteType);

    const t1 = performance.now();
    if (_DEV) console.log('[sync]   initDB (IndexedDB)...');
    await initDB();
    const t2 = performance.now();
    if (_DEV) console.log(`[sync]   initDB done (${(t2 - t1).toFixed(0)}ms)`);

    if (_DEV && typeof globalThis !== 'undefined') {
      globalThis.__dmsSyncDump = dumpAll;
    }

    // a mirror made before rows carried tags is re-fetched in full once (the stale-write guard's versions)
    await ensureTaggedMirror();
    // and one made for someone else is re-fetched for whoever is here now
    await ensureOwnMirror();

    if (_DEV) console.log('[sync]   skeleton bootstrap...');
    await bootstrapSkeleton();
    const t3 = performance.now();
    if (_DEV) console.log(`[sync]   skeleton bootstrap done (${(t3 - t2).toFixed(0)}ms)`);

    if (_DEV) console.log('[sync]   connectWS...');
    connectWS();

    _ready = true;
    const total = performance.now() - t0;
    if (_DEV) {
      console.log(`[sync] initialized in ${total.toFixed(0)}ms (initDB: ${(t2 - t1).toFixed(0)}ms, skeleton: ${(t3 - t2).toFixed(0)}ms)`);
    } else {
      console.log('[sync] initialized for app:', app);
    }
    return getSyncAPI();
  })();

  return _initPromise;
}

/**
 * Check if sync is initialized and ready.
 */
export function isReady() {
  return _ready;
}

/**
 * Get the sync API object (after init).
 */
export function getSyncAPI() {
  return {
    getItem,
    getItemsByIds,
    getItemsByAppType,
    localCreate,
    localUpdate,
    localDelete,
    beginBatch,
    endBatch,
    isLocal,
    addToScope,
    getSyncedTypes,
    onInvalidate,
    onStatusChange,
    getStatus,
    getWS,
    onWSChange,
    getPendingCount,
    bootstrapPattern,
    isPatternLoaded,
    isCollabReady,
    resetAndRebootstrap,
    clearPendingMutations,
    getConflicts,
    onConflict,
    dismissConflicts,
  };
}

// Re-export key functions for direct import
export {
  getItem,
  getItemsByIds,
  getItemsByAppType,
  localCreate,
  localUpdate,
  localDelete,
  beginBatch,
  endBatch,
  isLocal,
  addToScope,
  getSyncedTypes,
  onInvalidate,
  onStatusChange,
  getStatus,
  getWS,
  onWSChange,
  getPendingCount,
  bootstrapPattern,
  isPatternLoaded,
  isCollabReady,
  resetAndRebootstrap,
  clearPendingMutations,
  getConflicts,
  onConflict,
  dismissConflicts,
};
