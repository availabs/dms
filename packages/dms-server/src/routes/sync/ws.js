/**
 * WebSocket Module for Sync
 *
 * Provides two message routing modes:
 *   1. Per-app broadcast — change_log notifications sent to all clients subscribed to an app
 *   2. Per-item rooms — Yjs binary updates routed only to clients editing the same item
 *
 * Port from research/toy-sync/server/ws.js, adapted for per-app subscriptions.
 */

const { WebSocketServer } = require('ws');
const { logEntry, initLogFile, isEnabled: isLoggingEnabled } = require('../../middleware/request-logger');
const { isSplitType, resolveSplitMode } = require('#db/table-resolver.js');
const { getKind } = require('#db/type-utils.js');
const { loadGrantRows, rowLookups } = require('./grantRows');

const { getSubdomain } = require('../../utils/subdomain');

let wss = null;

// Per-app subscriber sets: app → Set<WebSocket>
const appSubscribers = new Map();

// Room management: itemId → Set<WebSocket>
const rooms = new Map();

// Server-side Yjs docs: itemId → Y.Doc (lazy-loaded when collab is used)
// Yjs import is deferred since it's optional for Phase 1
let Y = null;
let awarenessProtocol = null;
const yjsDocs = new Map();
// In-flight yjs_states load per itemId — see getOrCreateYDoc's comment for
// why this must exist (a real, live-reproduced duplication bug, not a
// hypothetical). Entries are removed once the load settles.
const yjsDocLoads = new Map();
const awarenesses = new Map();

// Flush timers: itemId → timeout
const flushTimers = new Map();
const FLUSH_DELAY = 2000;

// Heartbeat: detect dead connections that didn't send a close frame.
// Without this, zombie connections accumulate in appSubscribers and their
// outgoing message buffers grow indefinitely (the primary OOM cause).
const PING_INTERVAL = 30_000; // 30 seconds
const MAX_BUFFERED = 1024 * 1024; // 1 MB — skip sending to slow/stuck clients

// ---- Diagnostic stats (for OOM debugging) ----
const STATS_INTERVAL = 30_000; // Log stats every 30 seconds
const _stats = {
  broadcastCount: 0,       // Total notifyChange calls
  broadcastMsgBytes: 0,    // Cumulative bytes serialized for broadcast
  broadcastRecipients: 0,  // Cumulative recipients across all broadcasts
  broadcastSkipped: 0,     // Sends skipped due to bufferedAmount or readyState
  roomMsgCount: 0,         // Total room-level messages relayed
  messagesReceived: 0,     // Total inbound WS messages
  roomsUnidentified: 0,    // Room joins by clients that never said who they are (older than `auth`)
  connectionsOpened: 0,
  connectionsClosed: 0,
  peakConnections: 0,
};

// Database reference (set during init)
let _db = null;
let _dbType = null;
let _userFor = async () => null;   // token → user or null (auth/jwt.js userForToken)

function tbl(name) {
  return _dbType === 'postgres' ? `dms.${name}` : name;
}

function getRoom(itemId) {
  if (!rooms.has(itemId)) rooms.set(itemId, new Set());
  return rooms.get(itemId);
}

function getAppSet(app) {
  if (!appSubscribers.has(app)) appSubscribers.set(app, new Set());
  return appSubscribers.get(app);
}

/**
 * Send a message to a WebSocket client, skipping if the send buffer is too large.
 * This prevents memory accumulation when a client is slow or its connection is stuck.
 */
function safeSend(ws, payload) {
  if (ws.readyState !== 1) { _stats.broadcastSkipped++; return; }
  if (ws.bufferedAmount > MAX_BUFFERED) { _stats.broadcastSkipped++; return; }
  ws.send(payload);
}

// ---- Yjs doc management (for Phase 4 collab) ----

async function loadYjs() {
  if (Y) return;
  try {
    Y = require('yjs');
    awarenessProtocol = require('y-protocols/awareness');
  } catch {
    // yjs not installed — room-based collab not available
  }
}

// Fetch (creating + loading if needed) the server-side Y.Doc for `itemId`.
//
// Concurrency note — this function is called from the `join-room` handler,
// and it is NOT safe to assume only one join arrives at a time: multiple
// clients (e.g. several stale browser tabs all reconnecting once a dev
// server restarts) can send `join-room` for the same itemId within the same
// event-loop tick, well before the first call's DB load has resolved. An
// earlier version of this function registered the new Y.Doc into `yjsDocs`
// BEFORE awaiting the `yjs_states` SELECT:
//   const ydoc = new Y.Doc(); yjsDocs.set(itemId, ydoc); await db.promise(...)
// which closed the "two different Y.Doc instances" race but opened a worse
// one: every join that arrived while that SELECT was still in flight got the
// same (correctly shared) but STILL-EMPTY doc back, computed an empty state
// vector for its own `yjs-sync-step1`, and — per page-structure-provider.js's
// client-side seed logic (concurrent-page-editing-data-loss.md's "Bug 12")
// — concluded the room was genuinely empty and safely seedable. Each such
// client then seeded from its own last-known-good local `draft_sections`
// copy; since Yjs has no identity linking a fresh seed-insert to
// already-persisted content, every racing client's copy (plus whatever the
// DB load eventually applied) landed in the merged array as a separate set
// of entries — live-reproduced 2026-08-25 against a real page (not a
// synthetic test): a room's `draft_sections` array jumped from 10 correct
// entries to 59 (six duplicate copies) in a single write, with no
// intervening edit, immediately after a dev server restart. This was
// exactly the "known remaining edge case" the Bug 12 write-up flagged as
// needing server-side coordination to close — this is that coordination:
// concurrent callers for the same itemId now await the SAME in-flight load
// promise, and the doc is only published to `yjsDocs` (so `join-room` can
// compute a state vector / send step1) once that load has actually
// completed — so no caller can ever observe a not-yet-loaded doc as empty.
async function getOrCreateYDoc(itemId) {
  if (yjsDocs.has(itemId)) return yjsDocs.get(itemId);
  if (yjsDocLoads.has(itemId)) return yjsDocLoads.get(itemId);
  if (!Y) await loadYjs();
  if (!Y) return null;

  const loadPromise = (async () => {
    const ydoc = new Y.Doc();

    // Try to load persisted state
    if (_db) {
      try {
        const row = await _db.promise(
          `SELECT state FROM ${tbl('yjs_states')} WHERE item_id = $1`, [itemId]
        );
        if (row[0]?.state) {
          const buf = row[0].state instanceof Buffer ? row[0].state : Buffer.from(row[0].state);
          Y.applyUpdate(ydoc, new Uint8Array(buf));
        }
      } catch (err) {
        console.warn(`[ws] failed to load Yjs state for ${itemId}:`, err.message);
      }
    }

    yjsDocs.set(itemId, ydoc);
    return ydoc;
  })();
  yjsDocLoads.set(itemId, loadPromise);
  try {
    return await loadPromise;
  } finally {
    yjsDocLoads.delete(itemId);
  }
}

function getOrCreateAwareness(itemId, ydoc) {
  if (awarenesses.has(itemId)) return awarenesses.get(itemId);
  if (!awarenessProtocol) return null;
  const awareness = new awarenessProtocol.Awareness(ydoc);
  awarenesses.set(itemId, awareness);
  return awareness;
}

function scheduleFlush(itemId) {
  if (flushTimers.has(itemId)) clearTimeout(flushTimers.get(itemId));
  flushTimers.set(itemId, setTimeout(() => flushYjsState(itemId), FLUSH_DELAY));
}

async function flushYjsState(itemId) {
  flushTimers.delete(itemId);
  const ydoc = yjsDocs.get(itemId);
  if (!ydoc || !Y || !_db) return;

  try {
    const state = Y.encodeStateAsUpdate(ydoc);
    const now = _dbType === 'postgres' ? 'NOW()' : "datetime('now')";
    await _db.promise(
      `INSERT INTO ${tbl('yjs_states')} (item_id, state, updated_at) VALUES ($1, $2, ${now})
       ON CONFLICT(item_id) DO UPDATE SET state = excluded.state, updated_at = ${now}`,
      [itemId, Buffer.from(state)]
    );
  } catch (err) {
    console.warn(`[ws] failed to flush Yjs state for ${itemId}:`, err.message);
  }
}

function cleanupRoom(itemId) {
  const room = rooms.get(itemId);
  if (room && room.size === 0) {
    rooms.delete(itemId);
    flushYjsState(itemId).then(() => {
      if (!rooms.has(itemId) || rooms.get(itemId).size === 0) {
        const ydoc = yjsDocs.get(itemId);
        if (ydoc) { ydoc.destroy(); yjsDocs.delete(itemId); }
        const awareness = awarenesses.get(itemId);
        if (awareness) { awareness.destroy(); awarenesses.delete(itemId); }
        if (flushTimers.has(itemId)) {
          clearTimeout(flushTimers.get(itemId));
          flushTimers.delete(itemId);
        }
      }
    });
  }
}

function broadcastToRoom(itemId, msg, excludeWs = null) {
  const room = rooms.get(itemId);
  if (!room) return;
  const payload = typeof msg === 'string' ? msg : JSON.stringify(msg);
  _stats.roomMsgCount++;
  for (const client of room) {
    if (client !== excludeWs) {
      safeSend(client, payload);
    }
  }
}

// ---- Connection cleanup ----

/**
 * Remove a WebSocket from all app subscriptions and rooms.
 * Called on close and when ping detects a dead connection.
 */
function cleanupConnection(ws) {
  // Unsubscribe from all apps
  if (ws._apps) {
    for (const app of ws._apps) {
      const subs = appSubscribers.get(app);
      if (subs) {
        subs.delete(ws);
        if (subs.size === 0) appSubscribers.delete(app);
      }
    }
    ws._apps.clear();
  }
  if (ws._patterns) ws._patterns.clear();

  // Leave all rooms
  if (ws._rooms) {
    for (const itemId of ws._rooms) {
      const room = rooms.get(itemId);
      if (room) { room.delete(ws); cleanupRoom(itemId); }
    }
    ws._rooms.clear();
  }
}

// ---- Message handling ----

/** Who a socket is, asked each time: a token expires, is signed out or loses a group while the socket stays open. */
const socketUser = (ws) => (ws._token ? _userFor(ws._token) : Promise.resolve(null));

const grantRows = async (app, ids) => (_db ? loadGrantRows(_db, await mainTableOf(app), ids) : []);

async function mainTableOf(app) {
  const { dmsMainTable } = require('../uda/utils');
  let splitMode;
  try { splitMode = require('#db/config.js').loadConfig(process.env.DMS_DB_ENV || 'dms-sqlite').splitMode; } catch { /* the resolver's default */ }
  return dmsMainTable(_db, app, splitMode || resolveSplitMode());
}

/**
 * ROOM ACCESS. Joining a row's room hands over its live-edit state, so it needs what reading the row needs;
 * changing that state needs what saving the row needs (a signed-in user, then the site's auth mode, as a save).
 *
 * A client says who it is with `{ type: 'auth', token }` as its first message (an empty token: signed out). It is
 * told of a refusal (`room-refused`) and goes on with ordinary saves. A client from before that message can't be
 * told, and its page editor would take the silence for an empty page and save it so: DMS_SYNC_ROOMS=enforce covers
 * those too, once every site has been redeployed (`unidentifiedRoomJoins` in the stats line stays at zero).
 */
const ROOM_TTL = 60_000;
const roomsEnforced = () => String(process.env.DMS_SYNC_ROOMS || '').toLowerCase() === 'enforce';

async function judgeRoom(ws, app, itemId, op) {
  const user = await socketUser(ws);
  if (!app || !/^\d+$/.test(String(itemId)) || (op === 'edit' && !user)) return false;
  const [row] = await grantRows(app, [Number(itemId)]);
  if (!row) return false;
  if (op === 'read') return mayRead(app, { ...row, app }, user, ws._subdomain || '');
  const { authorize, applyMode } = require('../auth');
  const kind = getKind(row.type);
  const d = await authorize({ row: { ...row, app }, verb: 'edit', fields: [kind === 'page' ? 'draft_sections' : 'element'], user, app, subdomain: ws._subdomain || '', fresh: false });
  return applyMode(d, { guard: 'data', kind: `live edit ${kind}`, target: `${itemId} ${row.type}`, user, app, dedupe: true });
}

async function roomAllowed(ws, msg, op) {
  if (!ws._identified && !roomsEnforced()) {
    if (op === 'read') _stats.roomsUnidentified++;
    return true;
  }
  const app = msg.app || (ws._apps.size === 1 ? [...ws._apps][0] : null);
  const key = `${op}|${app}|${msg.itemId}`;
  const hit = ws._roomRights.get(key);
  if (hit && Date.now() - hit.at < ROOM_TTL) return hit.ok;
  const ok = await judgeRoom(ws, app, msg.itemId, op).catch((e) => { console.error('[ws] room check failed:', e.message); return false; });
  ws._roomRights.set(key, { at: Date.now(), ok });
  if (!ok) safeSend(ws, JSON.stringify({ type: 'room-refused', itemId: msg.itemId, op }));
  return ok;
}

/**
 * One room's messages from one socket run in order: each may wait on a check or a load, and a `leave-room`
 * overtaking an update would store the room without it. Everything else runs as it arrives.
 */
function receive(ws, rawData) {
  _stats.messagesReceived++;
  let msg;
  try { msg = JSON.parse(rawData); } catch (err) { console.error('[ws] message handling error:', err); return; }
  if (!msg || typeof msg !== 'object') return;
  if (msg.itemId == null) { handleMessage(ws, msg); return; }
  const prev = ws._roomChains.get(msg.itemId);
  const next = prev ? prev.then(() => handleMessage(ws, msg)) : handleMessage(ws, msg);
  ws._roomChains.set(msg.itemId, next);
  next.then(() => { if (ws._roomChains.get(msg.itemId) === next) ws._roomChains.delete(msg.itemId); });
}

async function handleMessage(ws, msg) {
  try {
    // Who this socket is; again whenever the client signs in or out
    if (msg.type === 'auth') {
      ws._identified = true;
      ws._token = typeof msg.token === 'string' ? msg.token.replace(/^Bearer\s+/i, '') : '';
      ws._roomRights.clear();
      return;
    }

    // Subscribe to app-level change notifications
    // Optionally scoped to a pattern's doc_type
    if (msg.type === 'subscribe') {
      const { app, pattern } = msg;
      if (!app) return;
      if (!ws._apps) ws._apps = new Set();
      ws._apps.add(app);
      getAppSet(app).add(ws);

      // Track pattern subscriptions for filtered broadcasting
      if (pattern) {
        if (!ws._patterns) ws._patterns = new Set();
        ws._patterns.add(pattern);
      }
      return;
    }

    // Join a per-item room (for collaborative editing)
    if (msg.type === 'join-room') {
      const { itemId } = msg;
      if (!itemId) return;
      if (!(await roomAllowed(ws, msg, 'read')) || ws.readyState !== 1) return;
      if (!ws._rooms) ws._rooms = new Set();
      ws._rooms.add(itemId);
      getRoom(itemId).add(ws);

      // Send Yjs sync state if available
      const ydoc = await getOrCreateYDoc(itemId);
      if (ydoc && Y) {
        const sv = Y.encodeStateVector(ydoc);
        safeSend(ws, JSON.stringify({
          type: 'yjs-sync-step1',
          itemId,
          stateVector: Buffer.from(sv).toString('base64'),
        }));

        const update = Y.encodeStateAsUpdate(ydoc);
        if (update.length > 2) {
          safeSend(ws, JSON.stringify({
            type: 'yjs-sync-step2',
            itemId,
            update: Buffer.from(update).toString('base64'),
          }));
        }

        const awareness = getOrCreateAwareness(itemId, ydoc);
        if (awareness) {
          const states = awarenessProtocol.encodeAwarenessUpdate(
            awareness, Array.from(awareness.getStates().keys())
          );
          if (states.length > 1) {
            safeSend(ws, JSON.stringify({
              type: 'yjs-awareness', itemId,
              update: Buffer.from(states).toString('base64'),
            }));
          }
        }
      }

      // Notify all room members of updated peer count
      broadcastToRoom(itemId, { type: 'room-peers', itemId, count: getRoom(itemId).size });
      return;
    }

    // Leave a per-item room
    if (msg.type === 'leave-room') {
      const { itemId } = msg;
      if (!itemId) return;
      if (ws._rooms) ws._rooms.delete(itemId);
      const room = rooms.get(itemId);
      if (room) {
        room.delete(ws);
        // Notify remaining members of updated peer count
        if (room.size > 0) {
          broadcastToRoom(itemId, { type: 'room-peers', itemId, count: room.size });
        }
        cleanupRoom(itemId);
      }
      return;
    }

    // Yjs binary update relay
    if (msg.type === 'yjs-update') {
      const { itemId, update } = msg;
      if (!itemId || !update) return;
      if (!(await roomAllowed(ws, msg, 'edit'))) return;
      const binaryUpdate = new Uint8Array(Buffer.from(update, 'base64'));
      const ydoc = await getOrCreateYDoc(itemId);
      if (ydoc && Y) {
        Y.applyUpdate(ydoc, binaryUpdate);
        scheduleFlush(itemId);
      }
      broadcastToRoom(itemId, { type: 'yjs-update', itemId, update }, ws);
      return;
    }

    // Yjs sync response (client → server after sync-step1)
    if (msg.type === 'yjs-sync-response') {
      const { itemId, update } = msg;
      if (!itemId || !update) return;
      if (!(await roomAllowed(ws, msg, 'edit'))) return;
      const binaryUpdate = new Uint8Array(Buffer.from(update, 'base64'));
      const ydoc = await getOrCreateYDoc(itemId);
      if (ydoc && Y) {
        Y.applyUpdate(ydoc, binaryUpdate);
        scheduleFlush(itemId);
      }
      broadcastToRoom(itemId, { type: 'yjs-update', itemId, update }, ws);
      return;
    }

    // Yjs awareness update relay
    if (msg.type === 'yjs-awareness') {
      const { itemId, update } = msg;
      if (!itemId || !update) return;
      if (!(await roomAllowed(ws, msg, 'edit'))) return;
      const binaryUpdate = new Uint8Array(Buffer.from(update, 'base64'));
      const ydoc = await getOrCreateYDoc(itemId);
      if (ydoc && awarenessProtocol) {
        const awareness = getOrCreateAwareness(itemId, ydoc);
        if (awareness) {
          awarenessProtocol.applyAwarenessUpdate(awareness, binaryUpdate, ws);
        }
      }
      broadcastToRoom(itemId, { type: 'yjs-awareness', itemId, update }, ws);
      return;
    }

  } catch (err) {
    console.error('[ws] message handling error:', err);
  }
}

// ---- Public API ----

/**
 * Initialize WebSocket server attached to an HTTP server.
 * @param {http.Server} server - The HTTP server returned by app.listen()
 * @param {Object} [db] - Database adapter for yjs_states persistence
 * @param {(token: string) => Promise<object|null>} [opts.userFor] - the user a client's token names
 */
function initWebSocket(server, db = null, { userFor } = {}) {
  _db = db;
  _userFor = userFor || (async () => null);
  _dbType = db?.type || 'sqlite';

  wss = new WebSocketServer({ server, path: '/sync/subscribe' });

  wss.on('connection', (ws, req) => {
    ws._subdomain = getSubdomain(req);
    ws._apps = new Set();
    ws._rooms = new Set();
    ws._roomRights = new Map();
    ws._roomChains = new Map();
    ws.isAlive = true;
    _stats.connectionsOpened++;
    if (wss.clients.size > _stats.peakConnections) {
      _stats.peakConnections = wss.clients.size;
    }

    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data) => receive(ws, data));
    ws.on('close', () => { _stats.connectionsClosed++; cleanupConnection(ws); });

    ws.on('error', (err) => {
      console.error('[ws] error:', err.message);
    });
  });

  // Heartbeat: ping all clients periodically to detect dead connections.
  // If a client doesn't respond to a ping within one interval, terminate it.
  // This is critical — without it, zombie connections accumulate in
  // appSubscribers and their outgoing message buffers grow until OOM.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        cleanupConnection(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, PING_INTERVAL);
  heartbeat.unref();

  // Periodic stats reporter — logs memory, connection counts, and broadcast stats
  // to help diagnose OOM patterns. Writes to the request logger's JSONL file.
  if (isLoggingEnabled()) initLogFile();

  const statsInterval = setInterval(() => {
    const mem = process.memoryUsage();
    const clientCount = wss.clients.size;

    // Per-app subscriber breakdown
    const appCounts = {};
    for (const [app, subs] of appSubscribers) {
      appCounts[app] = subs.size;
    }

    // Buffered amounts across all clients
    let totalBuffered = 0;
    let maxBuffered = 0;
    for (const ws of wss.clients) {
      totalBuffered += ws.bufferedAmount;
      if (ws.bufferedAmount > maxBuffered) maxBuffered = ws.bufferedAmount;
    }

    const entry = {
      _type: 'sync-stats',
      timestamp: new Date().toISOString(),
      memory: {
        heapUsedMB: +(mem.heapUsed / 1048576).toFixed(1),
        heapTotalMB: +(mem.heapTotal / 1048576).toFixed(1),
        rssMB: +(mem.rss / 1048576).toFixed(1),
        externalMB: +(mem.external / 1048576).toFixed(1),
        arrayBuffersMB: +((mem.arrayBuffers || 0) / 1048576).toFixed(1),
      },
      ws: {
        clients: clientCount,
        peak: _stats.peakConnections,
        opened: _stats.connectionsOpened,
        closed: _stats.connectionsClosed,
        rooms: rooms.size,
        yjsDocs: yjsDocs.size,
        roomsUnidentified: _stats.roomsUnidentified,
      },
      subscribers: appCounts,
      broadcast: {
        count: _stats.broadcastCount,
        totalKB: +(_stats.broadcastMsgBytes / 1024).toFixed(1),
        recipients: _stats.broadcastRecipients,
        skipped: _stats.broadcastSkipped,
      },
      inbound: {
        messages: _stats.messagesReceived,
        roomRelays: _stats.roomMsgCount,
      },
      buffers: totalBuffered > 0 ? {
        totalKB: +(totalBuffered / 1024).toFixed(1),
        maxKB: +(maxBuffered / 1024).toFixed(1),
      } : undefined,
    };

    logEntry(entry);
    console.log(`[sync-stats] heap=${entry.memory.heapUsedMB}/${entry.memory.heapTotalMB}MB rss=${entry.memory.rssMB}MB clients=${clientCount} broadcasts=${_stats.broadcastCount} broadcastKB=${entry.broadcast.totalKB} unidentifiedRoomJoins=${_stats.roomsUnidentified}`);
  }, STATS_INTERVAL);
  statsInterval.unref();

  wss.on('close', () => {
    clearInterval(heartbeat);
    clearInterval(statsInterval);
  });

  return wss;
}

/**
 * Broadcast a message to all clients subscribed to a specific app.
 * Called by the controller's appendChangeLog or by sync push endpoint.
 * @param {string} app - Application name
 * @param {Object} msg - Message to broadcast
 */
/**
 * Check if a change's item type matches a pattern subscription.
 * A pattern matches if the item type equals the pattern, starts with
 * pattern + '|' (a child type, e.g. subscribing to 'my_docs|page' also
 * wants 'my_docs|page|history'), OR starts with the pattern's own instance
 * prefix + '|' (a SIBLING type under the same instance — e.g. subscribing
 * to 'my_docs|page' must also match 'my_docs|component', since a page's
 * sections are a sibling type, not a child of the page's own type string).
 * Mirrors sync.js's bootstrap/delta instancePrefix matching exactly — those
 * REST endpoints already handle this sibling relationship; this filter
 * didn't, so a client subscribed only to a page's pattern type never
 * received the live WS broadcast for an edit to one of that page's own
 * sections. Found live 2026-08-24 investigating cross-tab data loss — see
 * concurrent-page-editing-data-loss.md Bug 10.
 */
function typeMatchesPattern(itemType, pattern) {
  if (itemType === pattern || itemType.startsWith(pattern + '|')) return true;
  const pipeIdx = pattern.indexOf('|');
  if (pipeIdx !== -1) {
    const instancePrefix = pattern.substring(0, pipeIdx);
    if (itemType.startsWith(instancePrefix + '|')) return true;
  }
  return false;
}

/**
 * Reduce a dataset-row (split-type) change to a notification.
 *
 * The pull path deliberately never delivers these rows: they live in their own
 * `data_items__<source>` tables, they can be arbitrarily large, and they are
 * fetched on demand through Falcor/UDA instead — `/sync/bootstrap` and
 * `/sync/delta` both filter them out (isSyncExcluded in sync.js). The push
 * path did the opposite and shipped them in full: 7.7 MB per write for
 * `jurisdictions|1346450:data`, 3,306 writes in 30 days, to whichever clients
 * happened to have no pattern subscription at that moment.
 *
 * Stripping `data` leaves the notification — revision, action, and the item's
 * id/app/type — which is all a client needs, because the invalidation it
 * triggers is what actually refreshes a dataset view (via router.revalidate →
 * Falcor refetch), not this payload. Nothing ever read the mirrored copy.
 *
 * `dataOmitted` makes the wire format self-describing and shows up in the
 * broadcast log. Clients branch on the TYPE rather than this flag, so an older
 * client sees a `:data` message with no data (harmless — the same invalidation
 * still fires) and a newer client refuses to mirror a blob even from a server
 * that predates this change.
 *
 * See sync-ws-broadcast-split-row-payload.md.
 */
function stripSplitRowData(msg) {
  const type = msg?.item?.type;
  if (!type || !isSplitType(type) || msg.item.data === undefined) return msg;
  const item = { ...msg.item, dataOmitted: true };
  delete item.data;
  delete item.tag;
  return { ...msg, item };
}

function isSkeletonType(itemType) {
  if (itemType.endsWith('|pattern')) return true; // legacy format
  const kind = getKind(itemType);
  return kind === 'pattern' || kind === 'site';
}

/** A change without its contents: which row changed, for a client that may not see it (or can't be told apart). */
function noticeOf(msg) {
  const item = { ...msg.item, dataOmitted: true };
  delete item.data;
  delete item.tag;   // a hash of data this client may not see
  return { ...msg, item };
}

/**
 * Whether `user` may read a changed row, judged as `/sync/delta` judges it. A failed lookup reads as no: the
 * client gets the notice and asks the delta, which answers with an error rather than a wrong answer.
 */
async function mayRead(app, item, user, subdomain) {
  try {
    const { readableItems } = require('../auth');
    const a = item.app || app;
    const [ok] = await readableItems([item], { app: a, user, subdomain, ...(_db ? rowLookups(_db, await mainTableOf(a), a) : {}) });
    return ok;
  } catch (e) {
    console.error('[ws] read check failed, sending a notice only:', e.message);
    return false;
  }
}

// One chain per app, so the read check (async: it may load the app's auth snapshot) never reorders
// an app's broadcasts.
const sendChains = new Map();

function notifyChange(app, msg) {
  if (!appSubscribers.get(app)) return;
  const prev = sendChains.get(app) || Promise.resolve();
  const next = prev
    .then(() => broadcastChange(app, msg))
    .catch((e) => console.error('[ws] broadcast failed:', e.message));
  sendChains.set(app, next);
  next.then(() => { if (sendChains.get(app) === next) sendChains.delete(app); });
}

async function broadcastChange(app, msg) {
  const subs = appSubscribers.get(app);
  if (!subs) return;
  // Strip BEFORE serializing: JSON.stringify runs once, unconditionally, ahead
  // of any per-client filtering, so a single subscriber anywhere on the app was
  // enough to pay the full multi-megabyte allocation even when the filter then
  // dropped every recipient.
  const outbound = stripSplitRowData(msg);
  const payload = JSON.stringify(outbound);
  _stats.broadcastCount++;
  _stats.broadcastMsgBytes += payload.length;
  // Contents go only to who may read the row; everyone else gets the notice. One verdict per person.
  const hasContents = outbound.item?.data != null;
  const notice = hasContents ? JSON.stringify(noticeOf(outbound)) : payload;
  const verdicts = new Map();

  const itemType = outbound.item?.type;
  let recipientCount = 0;

  let noticeCount = 0;
  for (const client of [...subs]) {
    // If client has pattern subscriptions, only send if the change matches one
    if (client._patterns && client._patterns.size > 0 && itemType) {
      let matches = false;
      for (const pat of client._patterns) {
        if (typeMatchesPattern(itemType, pat)) { matches = true; break; }
      }
      // Skeleton rows (the site row and its pattern rows) go to every subscriber:
      // every tab holds them (bootstrapSkeleton) and builds its routes, themes and
      // user menu from them. We can't know the client's siteType here, so match by
      // kind. `{site}|{name}:pattern` / `{name}:site` are the current type format;
      // the old check only knew the legacy `…|pattern`, so after the type refactor
      // an edit to any pattern or site row never reached a pattern-subscribed tab.
      if (!matches && !isSkeletonType(itemType)) {
        _stats.broadcastSkipped++;
        continue;
      }
    }
    let ok = true;
    if (hasContents) {
      const user = await socketUser(client);
      const who = `${user ? user.id : ''}|${user ? user.project : ''}|${client._subdomain || ''}`;
      if (!verdicts.has(who)) verdicts.set(who, await mayRead(app, outbound.item, user, client._subdomain || ''));
      ok = verdicts.get(who);
    }
    if (!ok) noticeCount++;
    safeSend(client, ok ? payload : notice);
    recipientCount++;
  }

  _stats.broadcastRecipients += recipientCount;

  logEntry({
    _type: 'sync-broadcast',
    timestamp: new Date().toISOString(),
    app,
    action: msg.action,
    revision: msg.revision,
    itemId: msg.item?.id,
    itemType,
    payloadKB: +(payload.length / 1024).toFixed(1),
    dataOmitted: outbound.item?.dataOmitted === true,
    recipients: recipientCount,
    notices: noticeCount,
  });
}

/**
 * Get the WebSocketServer instance (for testing/inspection).
 */
function getWSS() {
  return wss;
}

// For the telemetry sampler (telemetry/process.js): current counts, and broadcasts since the last call.
let _lastBroadcast = { count: 0, bytes: 0 };
function stats() {
  const out = {
    clients: wss ? wss.clients.size : 0,
    rooms: rooms.size,
    broadcasts: _stats.broadcastCount - _lastBroadcast.count,
    broadcastKB: (_stats.broadcastMsgBytes - _lastBroadcast.bytes) / 1024,
  };
  _lastBroadcast = { count: _stats.broadcastCount, bytes: _stats.broadcastMsgBytes };
  return out;
}

module.exports = {
  initWebSocket,
  stats,
  notifyChange,
  getWSS,
  // Exposed for testing
  stripSplitRowData,
  noticeOf,
};
