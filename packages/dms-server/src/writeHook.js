'use strict';
/**
 * The app's write hook (DMS_WRITE_HOOK; web-push-and-write-hook.md): one function an app registers, called
 * after every committed row write, from both write paths (the Falcor create/edit/delete calls and
 * /sync/push), with
 *
 *     ({ action: 'I' | 'U' | 'D', app, type, id, data, revision }, ctx)
 *
 * `data` is the row as it now stands (null for a delete). `ctx` is what the hook may read with:
 * `{ controller, authDb, push }` (the dms controller the Falcor routes serve from, the auth database,
 * src/push). The library never looks at the type: the hook decides what concerns it.
 *
 * It never blocks or fails a write. It runs after the commit (the same moment the WebSocket broadcast
 * goes out), is not awaited, and anything it throws is logged.
 */
let hook = null;
let hookCtx = {};

function setWriteHook(fn, ctx = {}) {
  hook = typeof fn === 'function' ? fn : null;
  hookCtx = ctx;
}

const parse = (d) => {
  if (typeof d !== 'string') return d ?? null;
  try { return JSON.parse(d); } catch { return null; }
};

/** Called with each change broadcast (index.js notifyAll): `msg` is `{ type: 'change', revision, action, item }`. */
function runWriteHook(app, msg) {
  if (!hook || msg?.type !== 'change' || !msg.item) return;
  const event = {
    action: msg.action, app: msg.item.app || app, type: msg.item.type, id: msg.item.id,
    data: msg.action === 'D' ? null : parse(msg.item.data), revision: msg.revision ?? null,
  };
  Promise.resolve()
    .then(() => hook(event, hookCtx))
    .catch(e => console.error(`[write-hook] failed for ${event.app}/${event.type}#${event.id}: ${e?.message || e}`));
}

module.exports = { setWriteHook, runWriteHook };
