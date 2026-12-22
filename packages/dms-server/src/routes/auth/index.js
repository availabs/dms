'use strict';
/**
 * THE AUTH LAYER — one question, asked the same way everywhere.
 *
 *     authorize({ row | env+sourceId | env+viewId | env | app+patternId, verb, fields, patch, user, app, subdomain })
 *       → { allow, reason, write? }                                  pure: no mode, no logging
 *
 *     applyMode(decision, ctx) → boolean                             the mode, applied (report.js)
 *
 *     assertDataWrite(router, op, app, row, patch, opts)             Falcor / REST write guard: throws
 *     requireCan(req, res, subject)                                  Express guard: answers 401/403
 *     assertCan(router, subject)                                     Falcor guard: throws
 *     readableSources({ env, sourceIds, … })                         a listing, judged once
 *
 * **Given a row and the grants its owners carry, may this user do this verb to it?** `verb` is one
 * of the four structural ops — `read`, `create`, `edit`, `delete` — or any verb a format declares
 * (`update-source`, `auth-users`, …), which is asked of the row's owner by name.
 *
 * THE THREE RULES this folder is built on (planning/tasks/current/auth-grants-on-the-owner-row.md):
 *   1. A row's parent is named by its type path, or by a reference from a parent inside that path's
 *      container (`parent_id`, stamped from a `dms-format` attribute). The reference wins when present.
 *   2. A rule's owner positions are resolved by walking those parents: `self`, `parent`,
 *      `ancestor:<kind>`, `site`. Nothing here names a kind or a pattern type.
 *   3. A verb is granted on the row that owns its subject. Site-level verbs live on the site row.
 *
 *   owners.js      which rows govern this one: one snapshot, one walk over parentage
 *   formats.js     the site's declarations (rules, vocabulary, childRefs), registered by scripts/register-formats.js
 *   rules.js       the built-in rules, for a kind neither the table nor a stamp declares
 *   judge.js       the interpreter over a rule
 *   vocabulary.js  which verb governs which field, from the declared `permissionDomain`
 *   grants.js      the stored grant shape and the name-match
 *   report.js      `DMS_AUTH_MODE`: `log` allows and records a would-deny, `enforce` refuses
 *   requestUser.js who is asking (not authorization)
 *   settings.js    the one flag, and the `NO_CHANGE` sentinel
 */
const { isEqual } = require('lodash');
const { getKind, getParent, isSplitType } = require('#db/type-utils.js');
const { parseJson, holds, hasGrants, isAppAdmin, resolveAuthPermissions, reachOf, carryReach, storedGrants, GRANT_KEYS, EXPLICIT_VERBS, holdsNamed, namedFor } = require('./grants');
const RULES = require('./rules');
const { noteGrantsChange } = require('./summary');
const owners = require('./owners');
const { appSnapshot, grantsAt, ruleFor, mapsFor, sourceOfView, clearSnapshots, isDmsEnv } = owners;
const { judge, verbsFor, ownersIn, STRUCTURAL } = require('./judge');
const { applyMode, refuse } = require('./report');
const { authMode, sectionsMode, NO_CHANGE } = require('./settings');
const { childRefsOf } = require('./vocabulary');
const { requireUser, requireUserOrOpen, requireFalcorUser, refusal, requestApp, ANON_CALLER } = require('./requestUser');
const { getSubdomain } = require('../../utils/subdomain');

// ---- planEdit -----------------------------------------------------------------------------------

// Row columns some clients copy into a whole-row save. Timestamps / authors are never judged and
// never written; `id` / `app` / `type` count as unchanged when they equal the row's own column.
const ECHO_ONLY = ['created_at', 'updated_at', 'created_by', 'updated_by'];
const ROW_KEYS = ['id', 'app', 'type'];

/**
 * What an edit changes and what it writes. A key equal to the stored value is not a change and is
 * not written: `write` holds only the changed keys, each of which was judged. `replace` (sync/push
 * onto an existing row) treats a stored key the patch leaves out as removed, and writes the full new
 * data. Without the stored row (a split row that was not found) every key is a change and the patch is
 * written as sent.
 */
function planEdit(row, patch, { replace = false } = {}) {
  const p = parseJson(patch) || {};
  const s = parseJson(row && row.data);
  if (!s) return { keys: Object.keys(p).filter(k => !ECHO_ONLY.includes(k)), write: p };
  const unchanged = (k) => isEqual(p[k], s[k]) || (ROW_KEYS.includes(k) && row[k] != null && String(p[k]) === String(row[k]));
  const sent = Object.keys(p).filter(k => !ECHO_ONLY.includes(k));
  const changed = sent.filter(k => !unchanged(k));
  const removed = replace ? Object.keys(s).filter(k => !ECHO_ONLY.includes(k) && !(k in p)) : [];
  const pick = (obj, ks) => Object.fromEntries(ks.map(k => [k, obj[k]]));
  const write = replace
    ? { ...pick(s, Object.keys(s).filter(k => ECHO_ONLY.includes(k))), ...pick(s, sent.filter(unchanged)), ...pick(p, changed) }
    : pick(p, changed);
  return { keys: [...changed, ...removed], write };
}

// ---- authorize ----------------------------------------------------------------------------------

const allow = (reason) => ({ allow: true, reason });
const deny  = (reason) => ({ allow: false, reason });

// A limited `reach` (or the older `view: false`) beside blank grants means "no one", not "everyone".
const isBlank = (ap) => { if (ap == null || hasGrants(ap)) return false; const r = reachOf(ap); return r.inherit && r.override; };

/**
 * The guard rail on `reach.override: false`: refused on a row whose kind's rule says `adminAlways`
 * (the site and pattern rows: sealing one would lock the site's admins out of the site). Read from
 * the rule the row is judged by, and from the built-in copy, so a site whose `formats` rows were
 * registered before the flag existed is still guarded. Only a write that SETS it is refused.
 */
function sealRefused(snap, r, op, row, patch, keys) {
  if (op !== 'create' && op !== 'edit') return null;
  const incoming = parseJson(patch) || (op === 'create' ? parseJson(row && row.data) : null) || {};
  const sealing = GRANT_KEYS.some(k => (op === 'create' || keys.includes(k)) && !reachOf(storedGrants(incoming[k])).override);
  if (!sealing) return null;
  let declared = null;
  try { declared = ruleFor(snap, r).rule; } catch { /* a malformed stamp: the built-in copy still answers */ }
  const builtIn = RULES[r.kind] || null;
  if (!((declared && declared.adminAlways) || (builtIn && builtIn.adminAlways))) return null;
  return deny(`reach.override: false is refused on a ${r.kind} row: it would lock the site's admins out`);
}

/**
 * Giving someone an explicit verb (grants.js EXPLICIT_VERBS) is refused unless the writer holds it by
 * name on this site's row, and always refused for a group or on a create (a new row has no holder yet).
 * Checked before the `<app> Admin` shortcut and enforced under every mode: a site's admins edit their
 * own site row, and this verb reaches every other site. Taking it away is an ordinary grants edit.
 */
function explicitWrite(snap, r, op, row, patch, keys, user, subdomain) {
  if (op !== 'create' && op !== 'edit') return null;
  const incoming = parseJson(patch) || (op === 'create' ? parseJson(row && row.data) : null) || {};
  const stored = op === 'edit' ? (r && r.data) || {} : {};
  for (const verb of EXPLICIT_VERBS) {
    const added = [];
    for (const k of GRANT_KEYS) {
      if (!(k in incoming) || (op === 'edit' && !keys.includes(k))) continue;
      const had = namedFor(stored[k], verb);
      for (const who of namedFor(incoming[k], verb)) if (!had.has(who)) added.push(who);
    }
    if (!added.length) continue;
    const refuse = (why) => ({ ...deny(`${verb}: ${why}`), enforced: true });
    if (added.some(w => w.startsWith('groups:'))) return refuse('it is given to people, not to groups');
    if (op === 'create' || !snap.site) return refuse('it cannot be given on a new row');
    if (!holdsNamed(user, grantsAt(snap, snap.site, 'site', { subdomain }), verb)) return refuse('only someone who holds it on this site can give it');
  }
  return null;
}

/**
 * Writing a row's stamped auth rules is an escalation (whoever rewrites them can grant themselves
 * anything they govern), so it is checked in code, never by a rule: site `*`, or on a pattern row
 * `edit-pattern-permissions` held on the pattern itself. `ruleVariants` (which declared variant of a
 * kind's rule governs the rows beneath this one, owners.js `variantFor`) is the same escalation and
 * the same check. A create may set either: nothing is beneath a new row yet.
 */
const RULE_KEYS = ['authRules', 'ruleVariants'];
function rulesWrite(snap, row, op, keys, user, subdomain) {
  if (op !== 'edit' || !keys.some(k => RULE_KEYS.includes(k))) return null;
  if (holds(user, grantsAt(snap, row, 'site', { subdomain }), ['*'])) return null;
  if (row.kind === 'pattern' && holds(user, grantsAt(snap, row, 'self', { subdomain }), ['edit-pattern-permissions'])) return null;
  return deny(`${row.kind} ${keys.filter(k => RULE_KEYS.includes(k)).join(', ')}: ${row.kind === 'pattern' ? 'missing edit-pattern-permissions' : 'missing site *'}`);
}

/**
 * May `user` do `verb` to the row the address names? Returns `{ allow, reason }`, plus `write` (the
 * data to store) for an edit judged against its stored row. Pure: the caller applies the mode.
 *
 * `fields`: the keys an edit changes (default: `planEdit(row, patch).keys`). `fresh`: skip the
 * snapshot cache (a write path); by default any verb but `read` is judged fresh. A caller asking about
 * another verb only to decide what a READ shows (sourceRedaction.js: may this reader see the secrets?)
 * passes `fresh: false`, or a listing reloads the app snapshot once per row. `app`: for an external
 * env, the site whose env row locates it.
 */
async function authorize({ row, env, sourceId, viewId, patternId, verb = 'read', fields, patch, replace = false, user = null, app, subdomain = '', fresh }) {
  const op = Array.isArray(verb) ? verb : String(verb);
  // A write is judged on what is stored now. A read may use the snapshot; on a miss it retries on a
  // recent one (one reload per app per few seconds, shared by every miss in that window), so a
  // listing of unmirrored sources can't reload the snapshot once per source.
  fresh = fresh ?? op !== 'read';
  let subject = await owners.snapshotFor({ row, env, sourceId, viewId, app, patternId, fresh }).catch(e => ({ error: `lookup failed: ${e.message}` }));
  if (subject.error && !fresh) subject = await owners.snapshotFor({ row, env, sourceId, viewId, app, patternId, fresh: 'recent' }).catch(e => ({ error: `lookup failed: ${e.message}` }));
  if (subject.error) return deny(subject.error);
  const { snap } = subject;
  const r = subject.row;
  const plan = op === 'edit' && row ? planEdit(row, patch, { replace }) : null;
  const keys = fields != null ? [].concat(fields) : plan ? plan.keys : [];
  const write = plan ? plan.write : patch;

  const siteApp = snap.app || app || null;
  // a write that can change the site's access summary drops its cached copy (summary.js): a grant set
  // or removed on any row, or a row directly beneath the site made or deleted
  if (op !== 'read' && siteApp) {
    const has = (d) => { const o = parseJson(d) || {}; return GRANT_KEYS.some(k => o[k] != null); };
    const container = (op === 'create' || op === 'delete') && r && snap.site && owners.parentOf(snap, r) === snap.site;
    if (container || (op === 'edit' ? keys.some(k => GRANT_KEYS.includes(k)) : has(op === 'create' ? (patch || (row && row.data)) : r && r.data))) noteGrantsChange(siteApp);
  }
  // `reach` along the walk (owners.js reachFor). No reach anywhere above → `open`, today's path exactly.
  let reach;
  try { reach = owners.reachFor(snap, r, { op, subdomain }); } catch (e) { return deny(`lookup failed: ${e.message}`); }
  // A write's decision carries `needs`: the verbs its format's rule requires, whoever is asking (judge.js
  // verbsFor), which usage telemetry names the write by (plat_observability E5). Worked out on every write
  // decision, allowed or not, since `log` mode lets a refused write through; not at all with usage off.
  const needs = () => {
    try {
      const { rule } = ruleFor(snap, r);
      const { maps, scope } = mapsFor(snap, r);
      return verbsFor(rule, { op, keys, patch: parseJson(patch) || {}, split: isSplitType((r && r.type) || ''), maps, scope });
    } catch { return []; }
  };
  // a decision about a reach-limited row is enforced whatever DMS_AUTH_MODE says (report.js applyMode)
  const mark = (d) => {
    const o = reach.limited ? { ...d, reachLimited: true } : d;
    return op !== 'read' && !Array.isArray(op) && require('../../telemetry/usage').on() ? { ...o, needs: needs() } : o;
  };

  const sealed = sealRefused(snap, r, op, row, patch, keys);
  if (sealed) return mark(sealed);
  // A row kind only the server writes (its rule says `serverOnly`: a plugin's install record, written by the
  // installer, dms-plugin-system.md) is refused to every caller of the general write path, `<app> Admin`
  // included, under every mode (report.js applyMode). `serverOnly: ['edit', 'delete']` names the ops refused so
  // (an immutable kind: a static app's blob rows, created through the row API, never changed there).
  if (op !== 'read') {
    let own = null;
    try { own = ruleFor(snap, r).rule; } catch { own = null; }
    const only = own && own.serverOnly;
    if (only === true || (Array.isArray(only) && [].concat(op).some(o => only.includes(o)))) {
      return { ...deny(only === true ? `${r.kind}: written by the server only` : `${r.kind}: can't ${[].concat(op).join(' or ')} (only the server may)`), enforced: true };
    }
  }
  const explicit = explicitWrite(snap, r, op, row, patch, keys, user, subdomain);
  if (explicit) return mark(explicit);
  // `<app> Admin` is allowed everything, unless the row or one above it says `reach.override: false`
  if (isAppAdmin(user, siteApp) && reach.override) return mark({ ...allow(`${siteApp} Admin`), write });

  try {
    const fixed = rulesWrite(snap, r, op, keys, user, subdomain);
    if (fixed) return mark(fixed);
    const { rule } = ruleFor(snap, r);
    const grants = {};
    if (rule) for (const owner of ownersIn(rule)) grants[Array.isArray(owner) ? owner.join('+') : owner] = grantsAt(snap, r, owner, { op, subdomain, reach });
    const { maps, scope, publicRead } = mapsFor(snap, r);
    // `creator`: the caller made this row — its server-stamped `created_by` (dms.controller.js, from the
    // verified user; no client sets it) is theirs. On a create the caller is about to be.
    const creator = !!(user && user.id != null)
      && (op === 'create' || (row && row.created_by != null && String(row.created_by) === String(user.id)));
    // a public-read declaration does not open a row whose reach is limited: it is judged on its grants
    const d = judge(rule, { user, grants, holds: (ap, perms) => (ap == null ? false : holds(user, ap, perms)), isBlank, creator }, {
      op: Array.isArray(op) ? op : op, keys, patch: parseJson(patch) || {}, split: isSplitType(r.type),
      // a create is judged on what is being created: the patch, or (the data routes) the new row's data
      row: (op === 'create' ? parseJson(patch) || parseJson(r.data) : parseJson(r.data)) || {}, maps, scope, publicRead: publicRead && !reach.limited,
    });
    return mark(d.allow ? { ...d, write } : d);
  } catch (e) {
    // a rule that can't be used refuses its own rows; it is not an outage (readableItems throws on those)
    return mark(deny(`${e.code === 'DMS_BAD_RULE' ? 'unusable rule' : 'lookup failed'}: ${e.message}`));
  }
}

// ---- the guards: one per transport --------------------------------------------------------------

/** The subject, for a refusal's message: `source 12`, `view 7`, `pattern app/3`, `page 1234`. */
const subjectLabel = ({ row, env, sourceId, viewId, patternId, app }) =>
  sourceId !== undefined ? `source ${sourceId}` : viewId !== undefined ? `view ${viewId}`
    : patternId != null ? `pattern ${app}/${patternId}` : env !== undefined ? `env ${env}`
    : `${getKind((row && row.type) || '') || 'row'} ${(row && row.id) ?? 'new'}`;

/** What a refusal is filed under. */
function reportCtx({ row, env, sourceId, viewId, patternId, app, verb, user }, subjectRow) {
  const kind = subjectRow ? subjectRow.kind : (sourceId !== undefined ? 'source' : viewId !== undefined ? 'view' : patternId != null ? 'pattern' : env !== undefined ? 'dmsenv' : 'row');
  const id = (row && row.id) ?? sourceId ?? viewId ?? patternId ?? (env !== undefined ? env : 'new');
  const op = Array.isArray(verb) ? verb.join(' or ') : verb;
  return {
    guard: op === 'read' ? 'read' : 'data',
    kind: `${op} ${kind}`,
    target: env !== undefined ? (sourceId !== undefined || viewId !== undefined ? `${env}/${id}` : env) : patternId != null ? `${app}/${patternId}` : `${id} ${(row && row.type) || ''}`.trim(),
    perms: STRUCTURAL.includes(op) ? [] : [].concat(verb),
    user, app: app || (row && row.app) || (isDmsEnv(env) ? env.split('+')[0] : '') || '',
  };
}

/**
 * An edit's patch with each grants value it carries given the stored row's `reach` back when the
 * value leaves `reach` out (grants.js carryReach): a writer rebuilding `{ groups, users }` from scratch
 * keeps the row's reach. A patch naming no grants key is returned exactly as it came.
 */
function withStoredReach(row, patch) {
  const stored = parseJson(row && row.data);
  if (!stored || !patch || !GRANT_KEYS.some(k => stored[k] != null)) return patch;
  if (typeof patch === 'string' && !GRANT_KEYS.some(k => patch.includes(k))) return patch;
  const p = parseJson(patch);
  if (!p || typeof p !== 'object' || Array.isArray(p)) return patch;
  let out = null;
  for (const k of GRANT_KEYS) {
    if (!(k in p)) continue;
    const next = carryReach(stored[k], p[k]);
    if (next !== p[k]) { out = out || { ...p }; out[k] = next; }
  }
  return out || patch;
}

/**
 * The DMS write guard: judges `op` on `row` and returns the data to write — or `NO_CHANGE` when a
 * save of a stored row changes nothing (`skipNoChange`), which is then never judged. Throws on a
 * refusal under `enforce`: 403 for a signed-in user, 401 for an anonymous one (REST callers read
 * `status`). `router` is the Falcor route's `this` or `{ user, subdomain }`.
 */
async function assertDataWrite(router, op, app, row, patch, { replace = false, skipNoChange = false, mode } = {}) {
  const user = (router && router.user) || null;
  const subdomain = (router && router.subdomain) || '';
  if (op === 'edit') patch = withStoredReach(row, patch);
  // a split (dataset) row is judged even when nothing changes: an empty edit still needs the verb
  if (skipNoChange && op === 'edit' && !isSplitType((row && row.type) || '') && parseJson(row && row.data) && planEdit(row, patch, { replace }).keys.length === 0) return NO_CHANGE;
  const d = await authorize({ row, verb: op, patch, replace, user, app, subdomain, fresh: true });
  if (applyMode(d, { ...reportCtx({ row, app, verb: op, user }, { kind: getKind(row.type || '') }), mode })) {
    // usage telemetry (E5): counted once the write commits (dms.controller.js appendChangeLog)
    require('../../telemetry/usage').note(router && router.reqMeta, {
      app: app || (row && row.app) || '', userId: user && user.id, kind: getKind((row && row.type) || ''), op, needs: d.needs });
    return d.write !== undefined ? d.write : patch;
  }
  throw refusal(user ? `Not authorized: ${d.reason}` : 'Sign in to do this', user);
}

/**
 * Express: `subject` names what is asked (`{ source | view | env | pattern | row, verb, env, app }`) and
 * the response is answered on a refusal (401 / 403). Returns the user, or null when refused. A
 * route that was open to anyone passes `open: true`: an anonymous caller is then judged by
 * `requireUserOrOpen` (allowed and logged under `log`, refused under `enforce`). `env: true` with no
 * source or view asks the verb of the env itself (`create-source` on `:pgEnv`).
 */
async function requireCan(req, res, { source, view, pattern, row, verb, fields, env, app, open = false, mode } = {}) {
  const user = open ? requireUserOrOpen(req, res) : requireUser(req, res);
  if (!user) return user;
  const site = app || requestApp(req) || null;
  const pgEnv = env === true ? (req.params.pgEnv || req.params.env) : env || req.params.pgEnv || req.params.env;
  const address = row ? { row, app: site }
    : source !== undefined ? { env: pgEnv, sourceId: +source, app: site }
    : view !== undefined ? { env: pgEnv, viewId: +view, app: site }
    : pattern ? { app: pattern.app || site, patternId: pattern.patternId ?? pattern.id }
    : pgEnv !== undefined ? { env: pgEnv, app: site }
    : null;
  if (user === ANON_CALLER) {
    // `log` let an anonymous caller through an open route; a reach-limited subject still refuses one
    if (!address) return user;
    const d = await authorize({ ...address, verb, fields, user: null, subdomain: req.headers ? getSubdomain(req) : '' });
    if (d.allow || !d.reachLimited) return user;
    applyMode(d, { ...reportCtx({ ...address, verb, user: null }), mode });
    res.status(401).json({ error: 'Sign in to do this' });
    return null;
  }
  if (!address) {
    res.status(403).json({ error: `requires ${[].concat(verb).join(' or ')}: nothing to judge it on` });
    return null;
  }
  const d = await authorize({ ...address, verb, fields, user, subdomain: req.headers ? getSubdomain(req) : '' });
  if (applyMode(d, { ...reportCtx({ ...address, verb, user }), mode })) return user;
  res.status(403).json({ error: `Not authorized: ${d.reason} on ${subjectLabel(address)}` });
  return null;
}

/** Falcor: throws on a refusal. `router` is the route's `this` (user, subdomain, requestApp). */
async function assertCan(router, { env, source, view, pattern, row, verb, fields, app, mode } = {}) {
  const user = requireFalcorUser(router);
  const subdomain = (router && router.subdomain) || '';
  const site = app || (router && router.requestApp) || null;
  const address = row ? { row, app: site }
    : source !== undefined ? { env, sourceId: +source, app: site }
    : view !== undefined ? { env, viewId: +view, app: site }
    : pattern ? { app: pattern.app || site, patternId: pattern.patternId ?? pattern.id }
    : env !== undefined ? { env, app: site }
    : null;
  if (!address) throw refusal(`Not authorized: needs ${[].concat(verb).join(' or ')}: nothing to judge it on`, user);
  const d = await authorize({ ...address, verb, fields, user, subdomain });
  if (applyMode(d, { ...reportCtx({ ...address, verb, user }), mode })) return user;
  throw refusal(`Not authorized: ${d.reason} on ${subjectLabel(address)}`, user);
}

/**
 * Site-level `perms` for `user` on `app` (`<app> Admin` always). The subject is the site row's own
 * verbs (themes, tenants, domains), never a content row, and a site row cannot refuse the override
 * (`adminAlways`), so `reach` has nothing to say here.
 */
/** Whether the site row of `app` names `user` for the explicit verb `perm` (grants.js; no `*`, no admin shortcut). */
async function siteHoldsNamed(app, user, perm, subdomain = '') {
  if (!app || !user) return false;
  const snap = await appSnapshot(app);
  return !!snap.site && holdsNamed(user, grantsAt(snap, snap.site, 'site', { subdomain }), perm);
}

async function siteCan(app, user, perms, subdomain = '') {
  if (isAppAdmin(user, app)) return true;
  const snap = await appSnapshot(app);
  return holds(user, grantsAt(snap, snap.site, 'site', { subdomain }), perms);
}

/**
 * Whether a DMS row's `reach` is limited (on itself or a row above it). `row`: `{ id, app, type, data }`.
 * Cheap: one cached snapshot, one walk. For readers that hand out rows without judging them.
 */
async function reachLimited(row, { app, subdomain = '' } = {}) {
  const a = app || (row && row.app);
  if (!row || !row.type || !a) return false;
  const snap = await appSnapshot(a);
  const known = row.id != null ? snap.byId.get(String(row.id)) : null;
  // the row as handed over carries its own (possibly newer) data; the snapshot gives its place on the walk
  const r = known ? { ...known, data: parseJson(row.data) || known.data } : owners.wrap(row, a);
  try { return owners.reachFor(snap, r, { subdomain }).limited; } catch { return true; }
}

/** The page pattern's `childRefs`, for a site that has registered none and a pattern row with no stamp (as rules.js). */
const BUILT_IN_CHILD_REFS = { page: { sections: 'component', draft_sections: 'component', history: 'page-edit' } };

/**
 * Which attributes of which kinds list other rows, and the kinds they list: every `childRefs` the site declares
 * (`formats`, or a pattern row's stamp) and the built-in. → `[{ kind, attribute, child }]`
 */
function listingsOf(snap) {
  const maps = [BUILT_IN_CHILD_REFS];
  for (const f of snap.formats ? snap.formats.byKey.values() : []) if (f.childRefs) maps.push(f.childRefs);
  for (const r of snap.byId.values()) { const c = r.kind === 'pattern' && childRefsOf(r); if (c) maps.push(c); }
  const seen = new Map();
  for (const m of maps) {
    for (const [kind, attrs] of Object.entries(m)) {
      for (const [attribute, child] of Object.entries(attrs || {})) seen.set(`${kind}.${attribute}`, { kind, attribute, child });
    }
  }
  return [...seen.values()];
}

/**
 * Is `row` as private as the page that holds it? Kinds some row lists that say nothing about reads themselves: a
 * section, a page's edit history. (`cms-section`: a section from before the type refactor.)
 */
const followsItsPage = (snap, row, listings) => {
  const kind = getKind(row.type || '');
  if (!(kind === 'cms-section' || listings.some(l => l.child === kind))) return false;
  return !owners.saysWhoReads(snap, owners.wrap(row, snap.app));
};

/**
 * Which items of a read (Falcor by id, a dataset query over page rows, sync bootstrap / delta / broadcast) this
 * user may have: an array of booleans, in order. Each row is judged as a read. `rowOf(item)` →
 * `{ id, app, type, data, created_by }`; an item with no data (a delete) passes.
 *
 * A row whose kind has no `read` rule of its own (a page's section) is as private as what holds it. It is readable
 * when any of these is, and they are asked cheapest first:
 *   1. a page in the same batch that lists it;
 *   2. its recorded parent (`parent_id`: the page that last saved it);
 *   3. a page of its own pattern that lists it (a section can be on several pages);
 *   4. only when its parent is unknown and no page of its own pattern lists it: a page of another pattern that does.
 *      A section its own pattern uses is never opened from outside, or listing a row would be a way to read it.
 * A row none of them settles follows its nearest container with a read rule (the pattern).
 *
 * `loadRows` / `loadListers`: routes/sync/grantRows.js `rowLookups`. `current: false`: the batch holds older versions
 * of its rows (a delta), so what a page lists now is looked up, not read from the batch.
 *
 * Throws when a lookup fails: an outage must not read as "nothing here for you".
 */
async function readableItems(items, { app, user = null, subdomain = '', rowOf = (x) => x, loadRows = async () => [], loadListers = async () => new Map(), current = true } = {}) {
  if (!items.length) return [];
  const snap = await appSnapshot(app);
  const read = async (row) => {
    const d = await authorize({ row, verb: 'read', user, app, subdomain });
    if (!d.allow && /^lookup failed/.test(d.reason || '')) throw new Error(d.reason);
    return d.allow;
  };
  const hasReadRule = (r) => owners.saysWhoReads(snap, r);
  const listings = listingsOf(snap);
  const rows = items.map((item) => {
    const row = rowOf(item);
    return row && row.data != null ? { ...row, app, data: parseJson(row.data) || {} } : null;
  });
  const out = new Array(items.length).fill(true);
  const listed = new Set();     // `<container>/<id>` the readable rows of this batch list
  const verdicts = new Map();   // row id → may read it
  let held = [];                // rows that follow what holds them
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    out[i] = await read(row);
    const r = (row.id != null && snap.byId.get(String(row.id))) || owners.wrap(row, app);
    if (!hasReadRule(r)) {
      const within = getParent(row.type || '');
      const parent = /^\d+$/.test(String(row.data.parent_id ?? '')) ? String(row.data.parent_id) : null;
      if (out[i]) held.push({ i, id: String(row.id), within, parent, holder: owners.readOwner(snap, r), listable: followsItsPage(snap, row, listings) });
      continue;
    }
    verdicts.set(String(row.id), out[i]);
    if (!out[i] || !current) continue;
    for (const { kind, attribute } of listings) {
      if (kind !== r.kind) continue;
      for (const x of [].concat(row.data[attribute] ?? [])) { const id = x && typeof x === 'object' ? x.id : x; if (id != null) listed.add(`${getParent(row.type)}/${id}`); }
    }
  }

  const judgeRows = async (ids) => {
    const missing = [...new Set(ids)].filter(id => id && !verdicts.has(id));
    for (const row of missing.length ? await loadRows(missing) : []) {
      if (row.app && row.app !== app) continue;
      const r = { ...row, app, data: parseJson(row.data) || {} };
      if (hasReadRule(owners.wrap(r, app))) verdicts.set(String(r.id), await read(r));
    }
  };
  // 1, 2
  held = held.filter(h => !listed.has(`${h.within}/${h.id}`));
  await judgeRows(held.map(h => h.parent));
  held = held.filter(h => !(h.parent && verdicts.get(h.parent)));
  // 3, 4
  const listers = listings.map(({ kind, attribute }) => ({ kind, attribute }));
  const lookUp = async (some, within) => {
    if (!some.length) return;
    const found = await loadListers(listers, [...new Set(some.map(h => h.id))], within);
    for (const h of some) {
      const all = found.get(h.id) || [];
      const own = all.filter(p => p.within === h.within);
      h.pages = (own.length || (h.parent && verdicts.has(h.parent)) ? own : all).map(p => p.id);
    }
  };
  const listable = held.filter(h => h.listable);
  if (listable.length > 1000) await lookUp(listable, null);     // a whole site: one pass over every page's lists
  else {
    for (const within of new Set(listable.map(h => h.within).filter(Boolean))) await lookUp(listable.filter(h => h.within === within), within);
    await lookUp(listable.filter(h => !(h.pages && h.pages.length) && !(h.parent && verdicts.has(h.parent))), null);
  }
  await judgeRows(held.flatMap(h => h.pages || []));

  const holders = new Map();
  for (const { i, parent, pages = [], holder } of held) {
    const known = [parent, ...pages].filter(id => id && verdicts.has(id));
    if (known.length) { out[i] = known.some(id => verdicts.get(id)); continue; }
    if (!holder) continue;
    if (!holders.has(holder)) holders.set(holder, await read({ id: holder.id, app, type: holder.type, data: holder.data }));
    out[i] = holders.get(holder);
  }
  return out;
}

/**
 * `readableItems` for the reads that were open until 2026-12-22 (a section by id, page rows through the dataset
 * routes, an edit's reply), with `DMS_AUTH_SECTIONS` applied: a refusal bites unless it is `log`, and is recorded either way.
 */
async function readableRows(rows, { app, user = null, subdomain = '', kind = 'section', ...lookups }) {
  const ok = await readableItems(rows, { app, user, subdomain, ...lookups });
  return ok.map((allow, i) => allow || applyMode({ allow, reason: 'its page is not readable' }, {
    guard: 'read', kind: `read ${kind}`, target: `${rows[i].id} ${rows[i].type}`, user, app, mode: sectionsMode(), dedupe: true,
  }));
}

/** `readableRows` for the sections among `rows` (a Falcor by-id answer); every other kind passes: its own rule judges it. */
async function readableSections(rows, opts) {
  const snap = await appSnapshot(opts.app);
  const listings = listingsOf(snap);
  const at = rows.map((r, i) => (r.type && followsItsPage(snap, r, listings) ? i : -1)).filter(i => i >= 0);
  const out = new Array(rows.length).fill(true);
  if (!at.length) return out;
  const ok = await readableRows(at.map(i => rows[i]), opts);
  at.forEach((i, n) => { out[i] = ok[n]; });
  return out;
}

/** The `:dmsenv` row an env address names (see owners.js `snapshotFor`), or null. */
async function envRowFor(env, app) {
  const { row, error } = await owners.snapshotFor({ env, app, fresh: true });
  return error ? null : row;
}

/** A content pattern row of `app` by id or instance name (never the site's admin / auth rows), or null. */
async function patternRow(app, { id, instance } = {}) {
  const snap = await appSnapshot(app, { fresh: true });
  return snap.rows.find(r => r.kind === 'pattern'
    && (id != null ? String(r.id) === String(id) : true)
    && (instance ? r.instance === instance : true)
    && !['admin', 'auth'].includes(r.data.pattern_type)) || null;
}

/** May `user` read this source / view? The mode applied; a refused read under `log` is logged once per ten minutes. */
async function canRead({ env, sourceId, viewId, row, user, app, subdomain = '', mode, kind }) {
  const d = await authorize({ env, sourceId, viewId, row, verb: 'read', user, app, subdomain });
  const ctx = reportCtx({ env, sourceId, viewId, row, app, verb: 'read', user });
  return applyMode(d, { ...ctx, kind: kind ? `read ${kind}` : ctx.kind, mode, dedupe: true });
}

/** The ids of `sourceIds` the user may read, in order (all of them under `log`). */
async function readableSources({ env, sourceIds, user, app, subdomain = '', kind = 'list' }) {
  const out = [];
  for (const id of sourceIds) if (await canRead({ env, sourceId: id, user, app, subdomain, kind })) out.push(id);
  return out;
}

module.exports = {
  authorize, planEdit, applyMode, refuse, assertDataWrite, requireCan, assertCan, canRead, readableSources,
  siteCan, siteHoldsNamed, patternRow, envRowFor, sourceOfView, clearSnapshots, reachLimited, readableItems, readableRows, readableSections,
  authMode, NO_CHANGE, isAppAdmin, holds, hasGrants, resolveAuthPermissions,
};
