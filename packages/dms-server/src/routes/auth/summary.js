'use strict';
/**
 * THE ACCESS SUMMARY — what a site's stored grants say, laid out for the Access pages.
 *
 *     siteAccessSummary(app, { subdomain, controller }) → {
 *       mode,                                  log | enforce (settings.js)
 *       site:       { id, type, grants, stored },   the site row's own grants (site verbs live there, rule 3)
 *       containers: [{ id, type, kind, instance, grants: { self, descendants }, reach, stored,
 *                      rows: { [kind]: count },             what sits beneath it, by row kind
 *                      exceptions: [{ id, type, kind, label, grants, reach, count }] }],
 *       skipped:    [{ id, type, reason }] }   rows whose grants are not well formed
 *
 * A CONTAINER is a row directly beneath the site (a pattern, a data environment): the row whose grants
 * the rows under it inherit. An EXCEPTION is a row beneath a container that carries grants of its own
 * (a page, a source), which is where a principal's access departs from the container's. Rows of one
 * kind under one container that say exactly the same thing are ONE exception with a `count` (a site can
 * hold 60,000 sections with the same grant); `id`, `type` and `label` are then the first row's, and
 * `label` is null when `count` is more than 1. `stored` is the
 * row's grants as they are kept (`{ key, value }`: which key of `data`, and its value unresolved), for a
 * page that edits them in place and must write back the shape it found.
 *
 * This reads and arranges; it judges nothing. Ancestry is `owners.js`'s walk (`parentOf` /
 * `ancestors`), a row's grants are `owners.js grantsOf` (resolved for the subdomain, by scope), reach is
 * `rowReach`. How an exception's grants combine with its container's is `grants.js
 * mergeAuthPermissions`, applied by the reader with the same per-principal rule the judge uses.
 * Nothing here names a kind, a verb or a pattern type.
 *
 * Only rows that carry grants are read, and only their grants, parent and name (`getGrantRows`), plus
 * one count per row type.
 */
const { appSnapshot, parentOf, ancestors, grantsOf, rowReach, wrap } = require('./owners');
const { authMode } = require('./settings');
const { parseJson } = require('./grants');
const { readGrants } = require('../../auth/utils/siteGrants');

/** A row's grants as stored: the key of `data` they are under (the one the walk reads) and the value, parsed. */
function storedOf(row) {
  const key = row.data.authPermissions !== undefined || row.data.auth_permissions === undefined ? 'authPermissions' : 'auth_permissions';
  const value = parseJson(row.data[key]);
  return { key, value: value && typeof value === 'object' && !Array.isArray(value) ? value : null };
}

const principals = (g) => ({ groups: (g && g.groups) || {}, users: (g && g.users) || {} });
const names = (g) => Object.keys(g.groups).length + Object.keys(g.users).length;

/** One string per distinct grant: principals and their verbs in a fixed order, then reach. */
const sorted = (o) => Object.keys(o).sort().map(k => [k, [].concat(o[k] || []).slice().sort()]);
const sameAs = (kind, grants, reach) => JSON.stringify([kind, sorted(grants.groups), sorted(grants.users), !!reach.inherit, !!reach.override]);

/** The row directly beneath the site that `row` sits under (the row itself when it is one), or null. */
function containerOf(snap, row) {
  let top = row;
  for (const a of ancestors(snap, row)) {
    if (a === snap.site) return top;
    top = a;
  }
  return null;   // the walk never reached the site row: a parent that is not stored
}

async function siteAccessSummary(app, { subdomain = '', controller } = {}) {
  const snap = await appSnapshot(app, { fresh: 'recent' });
  const out = { mode: authMode(), site: null, containers: [], skipped: [] };
  if (!snap.site) return out;
  out.site = { id: snap.site.id, type: snap.site.type, grants: principals(grantsOf(snap.site, 'self', subdomain)), stored: storedOf(snap.site) };

  const byId = new Map();
  const alike = new Map();   // container id → (what a row says → its exception)
  const entry = (row) => {
    if (!byId.has(String(row.id))) {
      byId.set(String(row.id), {
        id: row.id, type: row.type, kind: row.kind, instance: row.instance,
        grants: { self: principals(grantsOf(row, 'self', subdomain)), descendants: principals(grantsOf(row, 'descendants', subdomain)) },
        reach: rowReach(row, subdomain), stored: storedOf(row), rows: {}, exceptions: [],
      });
      alike.set(String(row.id), new Map());
    }
    return byId.get(String(row.id));
  };
  for (const row of snap.rows) if (row !== snap.site && parentOf(snap, row) === snap.site) entry(row);

  for (const r of await controller.getGrantRows(app)) {
    const row = snap.byId.get(String(r.id)) || wrap(r, app);
    if (row === snap.site || byId.has(String(row.id))) continue;
    const stored = row.data.authPermissions !== undefined ? row.data.authPermissions : row.data.auth_permissions;
    const read = readGrants(stored);
    if (read.empty) continue;
    if (read.malformed) { out.skipped.push({ id: row.id, type: row.type, reason: read.malformed }); continue; }
    const grants = principals(grantsOf(row, 'self', subdomain));
    const reach = rowReach(row, subdomain);
    if (!names(grants) && reach.inherit && reach.override) continue;
    const top = containerOf(snap, row);
    if (!top || top === snap.site) continue;
    const container = entry(top);
    const seen = alike.get(String(top.id));
    const key = sameAs(row.kind, grants, reach);
    const first = seen.get(key);
    if (first) { first.count++; first.label = null; continue; }
    const label = row.data.title || row.data.name || row.data.display_name || null;
    const exception = { id: row.id, type: row.type, kind: row.kind, label: typeof label === 'string' ? label : null, grants, reach, count: 1 };
    seen.set(key, exception);
    container.exceptions.push(exception);
  }

  for (const { type, count } of await controller.getTypeCounts(app)) {
    const row = wrap({ id: null, type }, app);
    const top = containerOf(snap, row);
    if (!top || top === snap.site || !byId.has(String(top.id)) || !row.kind) continue;
    const rows = byId.get(String(top.id)).rows;
    rows[row.kind] = (rows[row.kind] || 0) + +count;
  }

  out.containers = [...byId.values()];
  return out;
}

/**
 * The summary narrowed to what names one person: their own id, the groups given, and the two built-in
 * grantees. For "your access" on the account page, which anyone signed in may read about themselves.
 */
function narrowTo(summary, { id, groups = [] }) {
  const keep = new Set([...groups, 'public', 'authenticated']);
  const cut = (g) => ({
    groups: Object.fromEntries(Object.entries(g.groups).filter(([n]) => keep.has(n))),
    users: id != null && g.users[id] !== undefined ? { [id]: g.users[id] } : {},
  });
  return {
    mode: summary.mode,
    site: summary.site && { id: summary.site.id, grants: cut(summary.site.grants) },
    // `stored` names everyone the row grants: never part of what one person is shown about themselves
    containers: summary.containers.map(({ stored, ...c }) => ({
      ...c,
      grants: { self: cut(c.grants.self), descendants: cut(c.grants.descendants) },
      exceptions: c.exceptions.map(e => ({ ...e, grants: cut(e.grants) }))
        .filter(e => names(e.grants) || !e.reach.inherit),
    })),
    skipped: [],
  };
}

// ---- the cached copy -------------------------------------------------------------------------------
// Reading the summary scans the site's whole table for rows that carry grants: 30 seconds on a site
// with 340,000 rows, on every Access page. So one copy is kept per site and subdomain.
//   - younger than FRESH_MS: served as it is;
//   - older: served as it is, and read again behind it, so nobody waits for the scan twice;
//   - after a write that can change it (`noteGrantsChange`, called by the write path's `authorize`):
//     read again before anything is served, so an edit to access shows on the next load.
// A change made straight in the database (a script) shows within FRESH_MS.
const FRESH_MS = 5 * 60 * 1000;
const SETTLE_MS = 5 * 1000;       // a read begun this soon after a write may have missed it: never kept
const changed = new Map();        // app → when a write last may have changed its summary

/** A write that may change the site's summary: a grant set or removed, a container made or deleted. */
function noteGrantsChange(app) { if (app != null) changed.set(String(app), Date.now()); }

/**
 * @param {{ getController: () => object, now?: () => number }} opts - the DMS controller
 *   (dms.controller createController); `now` is a test's clock
 */
function createSiteAccess({ getController, now = Date.now }) {
  const cache = new Map();   // `${app}|${subdomain}` → { value, started, pending, pendingStarted }
  const summary = (app, subdomain = '') => {
    const key = `${app}|${subdomain}`;
    const e = cache.get(key) || {};
    const since = changed.get(String(app)) || 0;
    const kept = e.value !== undefined && e.started > since + SETTLE_MS;
    if (kept && now() - e.started < FRESH_MS) return Promise.resolve(e.value);
    if (!e.pending || e.pendingStarted <= since) {
      const started = now();
      e.pendingStarted = started;
      e.pending = siteAccessSummary(app, { subdomain, controller: getController() })
        .then(value => { if (e.pendingStarted === started) { e.value = value; e.started = started; } return value; })
        .finally(() => { if (e.pendingStarted === started) e.pending = null; });
      cache.set(key, e);
    }
    if (!kept) return e.pending;
    e.pending.catch(() => {});   // the copy being served stands if the read behind it fails
    return Promise.resolve(e.value);
  };
  return { summary };
}

module.exports = { siteAccessSummary, narrowTo, containerOf, createSiteAccess, noteGrantsChange, FRESH_MS, SETTLE_MS };
