'use strict';
/**
 * GRANTS — the stored shape, and the one name-match over it.
 *
 * A grant is `{ groups: { [name]: [verb…] }, users: { [id]: [verb…] } }`, optionally keyed by
 * subdomain (`{ '*': {…}, 'sub': {…} }`) or split by scope (`{ self: {…}, descendants: {…} }`).
 * Everything here is pure and reads nothing but its arguments.
 *
 * Mirrors the client's dms-manager/auth/permissions.js (`resolveSubdomainAuthPermissions`, `hasAuthGrants`,
 * `mergeAuthPermissions`); the two packages share no code, so keep them in step.
 */

const parseJson = (v) => {
  if (v == null) return null;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return null; } }
  return v;
};

const asList = (p) => (Array.isArray(p) ? p : p ? [p] : []);

/**
 * A stored grant resolved for one subdomain. A `'*'` key marks the subdomain-keyed form: the
 * subdomain's entry wins, `'*'` is the fallback. Anything else is returned parsed.
 */
function resolveAuthPermissions(raw, subdomain = '') {
  const parsed = parseJson(raw);
  if (!parsed || typeof parsed !== 'object') return {};
  if (parsed['*'] !== undefined) return parseJson(parsed[subdomain] !== undefined ? parsed[subdomain] : parsed['*']) || {};
  return parsed;
}

/**
 * The bucket of a scoped grant. A grant split into `self` / `descendants` answers two questions —
 * "may you do this to the row?" and "may you do this to what is beneath it?" — and the caller says
 * which it is asking. A flat grant means both.
 */
function scopeOf(ap, scope) {
  if (!ap || typeof ap !== 'object') return {};
  if (ap.self === undefined && ap.descendants === undefined) return ap;
  return (scope === 'self' ? ap.self : ap.descendants) || {};
}

/** Grants naming someone besides the `public` group (the Access editor seeds `public` into everything it saves). */
const hasGrants = (ap) =>
  Object.keys((ap && ap.groups) || {}).some(g => g !== 'public') || Object.keys((ap && ap.users) || {}).length > 0;

/**
 * Whether `user` holds one of `perms` on `ap`: their own entry, one of their groups, `public`, or
 * (signed in) `authenticated`, holding the verb or `*`. `authenticated` is a built-in grantee like
 * `public`: every signed-in user carries it, nobody signed out does, and no one is a member of it. No "nothing set ⇒ open" — that rule belongs to the judge, where it is
 * written per op (reads on a blank owner pass; edits need a grant).
 */
function holds(user, ap, perms) {
  const want = asList(perms);
  if (!want.length) return true;
  const groups = (ap && ap.groups) || {};
  const users = (ap && ap.users) || {};
  const mine = [...new Set([...((user && user.groups) || []), 'public', ...(user && user.authed ? ['authenticated'] : [])])];
  const held = [
    ...asList(user && user.id != null ? users[user.id] : null),
    ...mine.flatMap(g => asList(groups[g])),
  ];
  return held.some(p => p === '*' || want.includes(p));
}

/**
 * What reaches a row without naming anyone on it, read from one grants value:
 *
 *     reach: { inherit: false }    only this row's own grants apply, to it and everything under it
 *     reach: { override: false }   the `<app> Admin` shortcut does not apply to it or anything under it
 *
 * Both default to on (`true`); only an explicit `false` turns one off. `view: false`, the older
 * source-only spelling, is read as `inherit: false`, forever (planning/tasks/current/auth-reach.md).
 * `reach` and `view` sit beside `groups` / `users` and are neither: every loop over a grants
 * object's principals reads `groups` and `users` by name.
 */
function reachOf(ap) {
  const r = ap && typeof ap === 'object' && ap.reach && typeof ap.reach === 'object' ? ap.reach : {};
  return { inherit: !(r.inherit === false || (ap && ap.view === false)), override: r.override !== false };
}

/**
 * An edit's grants value with the stored `reach` carried over when the edit leaves the key out
 * entirely: a writer that rebuilds `{ groups, users }` from scratch (an older client) cannot drop a
 * row's reach by accident. To clear it, a writer sends `reach: {}` (or `null`). Returns `next`
 * unchanged when there is nothing to carry.
 */
function carryReach(stored, next) {
  const s = storedGrants(stored);
  const n = typeof next === 'string' ? storedGrants(next) : next;
  if (!s || s.reach === undefined || !n || typeof n !== 'object' || Array.isArray(n) || 'reach' in n) return next;
  return { ...n, reach: s.reach };
}

/** Mirrors dms-manager/auth/admin.js isAppAdmin: membership of the group named `<app> Admin`. */
const isAppAdmin = (user, app) => !!app && ((user && user.groups) || []).some(g => g === `${app} Admin`);

/** `override` on `base`, per principal: `[]` revokes an inherited entry, a non-empty list replaces it. */
function mergeAuthPermissions(base = {}, override) {
  if (!override) return base || {};
  const out = { groups: { ...((base && base.groups) || {}) }, users: { ...((base && base.users) || {}) } };
  for (const key of ['users', 'groups']) {
    for (const [who, perms] of Object.entries((override && override[key]) || {})) {
      if (Array.isArray(perms) && perms.length === 0) delete out[key][who];
      else out[key][who] = perms;
    }
  }
  return out;
}

/** Union of several grants: a verb granted by any wins. */
function unionAuthPermissions(list) {
  const out = { groups: {}, users: {} };
  for (const ap of list) {
    for (const key of ['groups', 'users']) {
      for (const [who, perms] of Object.entries((ap && ap[key]) || {})) {
        out[key][who] = [...new Set([...(out[key][who] || []), ...asList(perms)])];
      }
    }
  }
  return out;
}

/**
 * EXPLICIT VERBS: a verb that reaches past the site it is granted on (the auth pattern's all-sites pages
 * read every site's accounts). It is held only by a PERSON the grants name for it:
 *   - `*` does not cover it, `<app> Admin` does not pass, and a group cannot hold it (whoever manages a
 *     group's members would be handing it out);
 *   - a write that gives it to someone is refused unless the writer holds it on that site (index.js
 *     explicitWrite), so the first holder on a site comes from the server (scripts/grant-all-sites.js).
 * Named here and not read from the formats: a site whose formats are not registered must be held to it too.
 * Task: planning/tasks/current/auth-all-sites-verbs-and-site-defaults.md (library planning).
 */
const ALL_SITES = 'all-sites';
const EXPLICIT_VERBS = [ALL_SITES];

/** Whether the grants name `user` (by id) for the explicit verb `perm`. */
function holdsNamed(user, ap, perm) {
  if (!user || user.id == null) return false;
  return asList(((ap && ap.users) || {})[user.id]).includes(perm);
}

/** `users:<id>` / `groups:<name>` for every principal a grants value gives `perm`, at any depth (per-subdomain grants nest). */
function namedFor(value, perm, out = new Set()) {
  const v = typeof value === 'string' ? parseJson(value) : value;
  if (!v || typeof v !== 'object') return out;
  if (Array.isArray(v)) { v.forEach(x => namedFor(x, perm, out)); return out; }
  for (const [k, inner] of Object.entries(v)) {
    if ((k === 'users' || k === 'groups') && inner && typeof inner === 'object' && !Array.isArray(inner)) {
      for (const [who, perms] of Object.entries(inner)) if (asList(perms).includes(perm)) out.add(`${k}:${who}`);
    } else if (inner && typeof inner === 'object') namedFor(inner, perm, out);
  }
  return out;
}

/** The keys of a row's `data` that hold grants: `authPermissions` on DMS rows, `auth_permissions` on sources. */
const GRANT_KEYS = ['authPermissions', 'auth_permissions'];

/**
 * One grants value in its STORED form: a JSON object, or null. A JSON string of an object (what the
 * permissions editor sent until 2026-11-12, and what an old client bundle still sends) is parsed.
 * Anything that names no grants — '', an array, a string that is not JSON — becomes null, which is
 * how every reader already treated it. The database holds each app's table to this
 * (`grant_shape` check, db/table-resolver.js SHAPE_CHECKS).
 */
function storedGrants(v) {
  const parsed = typeof v === 'string' ? parseJson(v) : v;
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}

/**
 * A write's payload (a create's data or an edit's patch) with its grant keys in the stored form.
 * A payload that carries neither key, or carries them as objects already, is returned exactly as it
 * came — a JSON string stays a string, so ids past double precision elsewhere in it are not
 * re-parsed (as routes/dms/parentId.js stripParentId). Dataset rows (`…:data`) are not touched: a
 * dataset may have a column of its own by either name.
 */
function normaliseGrants(data, type = '') {
  if (!data || (typeof type === 'string' && type.endsWith(':data'))) return data;
  if (typeof data === 'string' && !GRANT_KEYS.some(k => data.includes(k))) return data;
  const obj = typeof data === 'string' ? parseJson(data) : data;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return data;
  let out = null;
  for (const k of GRANT_KEYS) {
    if (!(k in obj)) continue;
    const v = obj[k];
    if (v === null || (typeof v === 'object' && !Array.isArray(v))) continue;
    out = out || { ...obj };
    out[k] = storedGrants(v);
  }
  return out || data;
}

module.exports = {
  ALL_SITES, EXPLICIT_VERBS, holdsNamed, namedFor,
  GRANT_KEYS, storedGrants, normaliseGrants, reachOf, carryReach,
  parseJson, asList, resolveAuthPermissions, scopeOf, hasGrants, holds, isAppAdmin,
  mergeAuthPermissions, unionAuthPermissions,
};
