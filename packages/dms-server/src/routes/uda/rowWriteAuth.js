'use strict';
/**
 * Who may write a row of an external (DAMA) source: `uda.data.create / edit / delete`
 * (planning/tasks/current/external-source-row-ownership.md).
 *
 *   1. `edit-source-data` on the source (or `<app> Admin`): any write, as before.
 *   2. An edit of a row the caller owns: the source declares `metadata.rowOwnership = { column, columns? }`
 *      and the row's `column` holds the caller's auth user id. Only `columns` may change (every declared
 *      column but the owner column and the PK when `columns` is absent). The write is narrowed to the
 *      columns that actually changed, because a DataWrapper sends every editable column on each edit.
 *      With `create: true` the caller may also create rows: the server writes their id into `column`, whatever
 *      the row says, and keeps only `columns` plus `createColumns`. Whether the new row may point where it
 *      points (at someone else's parent row, say) is the data's rule: a constraint or trigger, which sees the
 *      stamped owner. With `delete: true` they may delete a row they own.
 *   3. Anything else is refused through `applyMode`: refused under `DMS_AUTH_MODE=enforce`, allowed and
 *      logged under `log`.
 *
 * The rule is data on the source; nothing here names a source, app or column.
 */
const { authorize, applyMode } = require('../auth');
const { refusal } = require('../auth/requestUser');
const { readExternalRow, buildRowPayload } = require('./uda.controller');

// One value as comparable text: what a stored column and an incoming (coerced) value are compared on.
function comparable(value) {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function sameValue(stored, incoming) {
  const a = comparable(stored);
  const b = comparable(incoming);
  if (a === b) return true;
  if (a === null || b === null) return false;
  // numbers: NUMERIC comes back from pg as text ("5.00"), an edit sends 5
  if (a.trim() !== '' && b.trim() !== '' && Number.isFinite(Number(a)) && Number.isFinite(Number(b))) return Number(a) === Number(b);
  // timestamps: a Date from pg against the string an edit sends
  if (stored instanceof Date) { const t = Date.parse(b); return Number.isFinite(t) && t === stored.getTime(); }
  return false;
}

/** The incoming columns whose value differs from the stored row's (the PK never counts). */
function changedColumns(stored, row, columns, pkCol) {
  const payload = buildRowPayload(row, columns);
  return Object.keys(payload).filter(k => k !== pkCol && !sameValue(stored[k], payload[k]));
}

/** The source's ownership declaration, or null when it has none (or a malformed one). */
function ownershipOf(metadata) {
  const o = metadata && metadata.rowOwnership;
  if (!o || typeof o !== 'object' || typeof o.column !== 'string') return null;
  return {
    column: o.column,
    columns: Array.isArray(o.columns) ? o.columns : null,
    createColumns: Array.isArray(o.createColumns) ? o.createColumns : [],
    create: o.create === true,
    delete: o.delete === true,
  };
}

const ownsRow = (own, user, stored) =>
  user.id != null && stored && stored[own.column] != null && String(stored[own.column]) === String(user.id);

/**
 * The owner path (2 above): null when it allows the write with `{ only, stamp? }`, else the reason it doesn't.
 * `only`: the columns the write may set; `stamp`: values the server sets itself (the owner column on a create).
 */
function ownerEdit({ user, op, metadata, columns, pkCol, stored, row }) {
  const own = ownershipOf(metadata);
  if (!own) return { reason: 'needs edit-source-data' };
  const editable = own.columns || columns.map(c => c && c.name).filter(n => n && n !== own.column && n !== pkCol);
  if (op === 'create') {
    if (!own.create) return { reason: 'needs edit-source-data (row owners may not create rows here)' };
    if (user.id == null) return { reason: 'needs edit-source-data, or a user id to own the row' };
    const allowed = [...new Set([...editable, ...own.createColumns])].filter(n => n !== own.column);
    const sent = Object.keys(buildRowPayload(row, columns));
    const refused = sent.filter(k => k !== own.column && !allowed.includes(k));
    if (refused.length) return { reason: `a row owner can't set ${refused.join(', ')}` };
    return { only: sent.filter(k => allowed.includes(k)), stamp: { [own.column]: user.id } };
  }
  if (op === 'delete') {
    if (!own.delete) return { reason: 'needs edit-source-data (row owners may not delete rows here)' };
    if (!stored) return { reason: 'row not found' };
    if (!ownsRow(own, user, stored)) return { reason: `needs edit-source-data, or to own the row (${own.column})` };
    return { only: [] };
  }
  if (op !== 'edit') return { reason: 'needs edit-source-data' };
  if (!stored) return { reason: 'row not found' };
  if (!ownsRow(own, user, stored)) return { reason: `needs edit-source-data, or to own the row (${own.column})` };
  const changed = changedColumns(stored, row, columns, pkCol);
  const refused = changed.filter(k => k === own.column || !editable.includes(k));
  if (refused.length) return { reason: `a row owner can't change ${refused.join(', ')}` };
  return { only: changed };
}

/**
 * Throws when `router.user` may not do `op` (`create` | `edit` | `delete`) to row `id` of `viewId`.
 * Returns `{ only, stamp, unchanged }`: the columns the write may set (null: no limit), the values the server
 * sets itself (an owner's create: the owner column), and, for an owner's edit that changes nothing, the stored
 * row to answer with instead of writing.
 */
async function authorizeExternalRowWrite(router, { env, viewId, op, id, row }) {
  const user = router && router.user;
  if (!user) throw new Error(`Sign in to ${op} rows`);
  const subdomain = (router && router.subdomain) || '';
  const app = (router && router.requestApp) || null;

  const { sourceId, metadata, columns, pkCol, stored } = await readExternalRow(env, viewId, op === 'create' ? undefined : id);
  const granted = await authorize({ env, sourceId, verb: 'edit-source-data', user, app, subdomain, fresh: true });
  if (granted.allow) return { only: null };

  const owner = ownerEdit({ user, op, metadata, columns, pkCol, stored, row });
  if (owner.only) {
    if (op === 'edit') return { only: owner.only, unchanged: owner.only.length ? null : { ...stored, id: stored[pkCol] } };
    return { only: owner.only, stamp: owner.stamp || null };
  }

  const reason = `${owner.reason} on source ${sourceId}`;
  const ctx = {
    guard: 'data', kind: `${op} row`, target: `${env}/${viewId}/${id ?? 'new'}`,
    perms: ['edit-source-data'], user, app: app || '',
  };
  if (applyMode({ allow: false, reason, reachLimited: granted.reachLimited }, ctx)) return { only: null };
  throw refusal(user ? `Not authorized: ${reason}` : 'Sign in to do this', user);
}

module.exports = { authorizeExternalRowWrite, changedColumns, ownerEdit, sameValue };
