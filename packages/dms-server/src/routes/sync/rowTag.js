'use strict';
/**
 * The stale-write guard's version of a row (planning/tasks/current/sync-stale-write-guard.md, D1 = B).
 *
 *     rowTag(data)        a short hash of a row's `data`
 *     withTag(item)       the item with `tag` added (when it carries data)
 *     staleWritesMode()   DMS_STALE_WRITES: 'log' (default) or 'enforce'
 *
 * Every row the sync routes serve (bootstrap, delta, the push response, the WebSocket broadcast) carries its
 * tag; a client sends the tag of the row it edited back as `base`, and the server refuses an update whose
 * base isn't the stored row's tag (409, with the current row so the client can correct itself). That catches
 * any change the client didn't see, including a script that wrote the row directly.
 *
 * The hash is of the parsed data with keys sorted, so the same data gives the same tag whatever text the
 * database keeps (Postgres jsonb reorders keys and adds spaces; SQLite keeps the text as written).
 */
const crypto = require('crypto');

function stable(v) {
  if (Array.isArray(v)) return `[${v.map(x => (x === undefined ? 'null' : stable(x))).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

function rowTag(data) {
  let d = data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { /* not JSON: hash the text itself */ } }
  const text = typeof d === 'string' ? d : stable(d == null ? {} : d);
  return crypto.createHash('sha1').update(text).digest('base64url').slice(0, 22);
}

const withTag = (item) => (item && item.data != null ? { ...item, tag: rowTag(item.data) } : item);

/** Whether an update that names no base is refused (`enforce`, 428) or allowed and logged (`log`). */
const staleWritesMode = () => (process.env.DMS_STALE_WRITES === 'enforce' ? 'enforce' : 'log');

module.exports = { rowTag, withTag, staleWritesMode };
