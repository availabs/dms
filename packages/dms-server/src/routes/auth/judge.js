'use strict';
/**
 * THE JUDGE — a pure interpreter over a row kind's rule. No I/O, no mode, no logging.
 *
 *     judge(rule, env, { op, keys, patch, split, row, maps, scope, publicRead }) → { allow, reason }
 *
 * A rule (authored in the formats beside the `permissionDomain`, stamped on rows, built-in copy in
 * ./rules.js):
 *
 *     { owner:   'self' | 'parent' | 'ancestor:<kind>' | 'site' | [ … spread ],
 *       escape:  { owner, perms },          satisfied → allow, before anything else
 *       ifOwnerBlank: { owner, perms, unless: { field, in } },
 *                                           a signed-in user on an owner granting nothing is judged there instead
 *       noChange: [verbs],                  an edit changing nothing passes on any of these
 *       appliesWhen: 'split',               the rule applies to split rows only
 *       ops: { read: [verbs], create: …, edit: { byKey, when, onlyKeys, default }, delete: …, '*': … } }
 *
 * A requirement is `[verbs]` (on the rule's owner), `{ owner, perms }`, `{ blank: owner }` (satisfied
 * when that owner grants nothing: how a rule says "a row with no grants is readable") or
 * `{ anyOf: [ … ] }`. `{ perms, creator: true }` also asks that the caller be the ROW'S CREATOR
 * (its server-stamped `created_by`; on a create, the caller is): "the author's own row".
 *
 * An edit spec's `fieldsFrom: 'rule'` says its `byKey` / `default` decide every key, ahead of any
 * vocabulary's field claims (a rule written for one kind of row whose governing vocabulary was
 * declared for another).
 *
 * `env`: `{ user, grants: { [owner]: grants | null }, holds(grants, perms), isBlank(grants), creator }`
 * (`creator`: the caller created the row being judged).
 *
 * Reads: `publicRead` passes; a kind with no `read` op is open; otherwise the `read` requirement.
 * Writes: a named verb or `*` on the owner's grants, explicitly; nothing is open by absence.
 * Any other verb (`update-source`, `auth-users`, a capability) is asked of the rule's owner by name.
 */
const { verbsForFields } = require('./vocabulary');

const allow = (reason) => ({ allow: true, reason });
const deny  = (reason, extra) => ({ allow: false, reason, ...(extra || {}) });
const list  = (v) => [].concat(v == null ? [] : v);
const STRUCTURAL = ['read', 'create', 'edit', 'delete'];

// A requirement is { owner, perms } or { anyOf: [ … ] }. Normalise the shorthands a rule may use.
const one = (c, defaultOwner) =>
  c.blank !== undefined ? { blank: c.blank === true ? defaultOwner : c.blank }
    : { owner: c.owner || defaultOwner, perms: list(c.perms), ...(c.creator === true ? { creator: true } : {}), ...(typeof c.user === 'string' ? { user: c.user } : {}) };
const req = (clause, defaultOwner) =>
  Array.isArray(clause) || typeof clause === 'string'
    ? [{ owner: defaultOwner, perms: list(clause) }]
    : clause.anyOf
      ? [{ anyOf: clause.anyOf.map(c => one(c, defaultOwner)) }]
      : [one(clause, defaultOwner)];

const key = (owner) => (Array.isArray(owner) ? owner.join('+') : owner);

const satisfied = (env, r) =>
  r.anyOf ? r.anyOf.some(alt => satisfied(env, alt))
    : r.blank !== undefined ? env.isBlank(env.grants[key(r.blank)])
    : env.holds(env.grants[key(r.owner)], r.perms) && (r.creator !== true || env.creator === true)
      && (r.user === undefined || (typeof env.userIn === 'function' && env.userIn(r.user) === true));

// `{ perms, user: '<field>' }`: the row's field (an id, or a list of ids) holds the caller's user id. Judged on
// the stored row, or on a create on what is being created. ("the player named on the row", not its creator)
function userIn(user, row, field) {
  if (!user || user.id == null || !row || typeof row !== 'object') return false;
  const v = row[field];
  return [].concat(v == null ? [] : v).some(x => x != null && String(x) === String(user.id));
}

// `ifOwnerBlank`: a signed-in user's requirements on a blank owner are checked as this clause instead.
// A `when` entry's value test: `valueNot` matches any value but that one; `value` matches that one, and
// `value: null` matches a cleared field (null, missing or '').
const valueMatches = (w, v) =>
  (w.valueNot === undefined || v !== w.valueNot) &&
  (w.value === undefined || (w.value === null ? v == null || v === '' : v === w.value));

function blankSwap(rule, env, row) {
  const c = rule.ifOwnerBlank;
  if (!c || !(env.user && env.user.authed)) return null;
  if (c.unless && list(c.unless.in).includes((row || {})[c.unless.field])) return null;
  return env.isBlank(env.grants[key(rule.owner)]) ? { owner: c.owner, perms: list(c.perms) } : null;
}

/**
 * Which requirements an edit's changed keys produce. The declaration wins: when the governing
 * vocabulary says which fields each verb governs, that answers the question for those keys. The
 * spec's own `byKey` / `when` / `onlyKeys` remain for a key no vocabulary claimed — a field judged
 * against a DIFFERENT owner's grants (the site row's `dms_envs`) — and for a chain declaring nothing.
 */
function editRequirements(spec, defaultOwner, { keys, patch, maps, scope }) {
  if (Array.isArray(spec)) return req(spec, defaultOwner);
  const out = [];
  let rest = keys;
  if (maps && spec.fieldsFrom !== 'rule') {
    const { groups, covered } = verbsForFields(keys, maps, patch, scope);
    out.push(...groups.map(perms => ({ owner: defaultOwner, perms })));
    rest = keys.filter(k => !covered.includes(k));
    if (!keys.length && groups.length) return out;
  }
  const matched = new Set();
  for (const k of rest) {
    if (spec.byKey && spec.byKey[k]) { out.push(...req(spec.byKey[k], defaultOwner)); matched.add(k); }
  }
  for (const w of spec.when || []) {
    const hit = rest.some(k => (w.keyIn ? w.keyIn.includes(k) : w.key === k) && valueMatches(w, patch[k]));
    if (hit) {
      out.push(...req(w.perms, defaultOwner));
      rest.filter(k => (w.keyIn ? w.keyIn.includes(k) : w.key === k)).forEach(k => matched.add(k));
    }
  }
  for (const o of spec.onlyKeys || []) {
    if (rest.length > 0 && rest.every(k => o.keys.includes(k))) return req(o.perms, defaultOwner);
  }
  if (spec.default && rest.some(k => !matched.has(k))) out.push(...req(spec.default, defaultOwner));
  return out;
}

function judge(rule, env, { op, keys = [], patch = {}, split = false, row = {}, maps = null, scope = 'flat', publicRead = false }) {
  if (op === 'read' && publicRead) return allow('public read');

  const applies = rule && (rule.appliesWhen !== 'split' || split);
  if (!applies) {
    if (op === 'read') return allow('read: no rule');
    return env.user && env.user.authed ? allow('signed in') : deny('sign in required');
  }

  if (rule.escape && satisfied(env, req(rule.escape, rule.owner)[0])) return allow('escape');

  const own = env.grants[key(rule.owner)];
  if (op === 'read' && rule.ops.read === undefined) return allow('read: open');

  env = { ...env, userIn: (field) => userIn(env.user, row, field) };
  const swap = blankSwap(rule, env, row);
  const check = (r) => (swap && !r.anyOf && key(r.owner) === key(rule.owner)
    ? satisfied(env, { ...swap, ...(r.creator ? { creator: true } : {}), ...(r.user !== undefined ? { user: r.user } : {}) })
    : satisfied(env, r));

  if (op === 'edit' && keys.length === 0 && rule.noChange) {
    if (check({ owner: rule.owner, perms: list(rule.noChange) })) return allow('no change');
    const blank = !swap && own != null && env.isBlank(own);
    return deny(`missing ${list(swap ? swap.perms : rule.noChange).join(' or ')}${blank ? '; blank row (no grants: edits need an explicit grant)' : ''}`, blank ? { blank: true } : undefined);
  }

  let requirements;
  if (!STRUCTURAL.includes(op)) {
    requirements = [{ owner: rule.owner, perms: list(op) }];          // a named verb, asked of the owner
  } else {
    const spec = rule.ops[op] !== undefined ? rule.ops[op] : rule.ops['*'];
    if (spec === undefined) return deny(`no rule for ${row.kind || 'row'}/${op}`);
    requirements = op === 'edit' ? editRequirements(spec, rule.owner, { keys, patch, maps, scope }) : req(spec, rule.owner);
  }

  for (const r of requirements) {
    if (!check(r)) {
      const p = r.anyOf ? r.anyOf.flatMap(a => a.perms || []) : swap && key(r.owner) === key(rule.owner) ? swap.perms : r.perms;
      // A write refused on an owner that grants nothing is refused by the blank-row rule alone
      // (owner 2026-10-29: a row with no grants is read-only). `report.js` reads the mark.
      const blank = !swap && !r.anyOf && key(r.owner) === key(rule.owner) && own != null && env.isBlank(own);
      // a requirement the caller holds the verb for but did not create the row: say so
      const byCreator = env.creator !== true && (r.anyOf ? r.anyOf.some(a => a.creator === true) : r.creator === true);
      const byUser = (r.anyOf ? r.anyOf.find(a => a.user !== undefined && !env.userIn(a.user)) : r.user !== undefined && !env.userIn(r.user) ? r : null);
      return blank ? deny(`missing ${p.join(' or ')}; blank row (no grants: edits need an explicit grant)`, { blank: true })
                   : deny(`missing ${p.join(' or ')}${byCreator ? ' as the row\'s creator' : byUser ? ` as the row's ${byUser.user}` : ''}`);
    }
  }
  return allow('granted');
}

/** Every owner a rule names: its default, plus any clause's own. */
function ownersIn(rule) {
  const out = new Map();
  const add = (o) => { if (o) out.set(key(o), o); };
  add(rule.owner);
  const walk = (n) => {
    if (n && typeof n === 'object') {
      if (typeof n.owner === 'string' || Array.isArray(n.owner)) add(n.owner);
      if (typeof n.blank === 'string' || Array.isArray(n.blank)) add(n.blank);
      for (const v of Object.values(n)) walk(v);
    }
  };
  walk(rule);
  return [...out.values()];
}

/**
 * The verbs a write NEEDS under a rule, whoever is asking: the judge's requirement step without the grants check.
 * Usage telemetry names a write by them (plat_observability E5), so an `<app> Admin`'s publish and an editor's are
 * both `publish-page`, with no type named here. One verb per requirement (a requirement is any of its verbs: the
 * first named); `*`, `read` and blank-owner requirements name nothing. Sorted. Empty when the rule says nothing (no rule, no op, an edit changing nothing):
 * the caller then names the write by its op.
 */
function verbsFor(rule, { op, keys = [], patch = {}, split = false, maps = null, scope = 'flat' }) {
  if (Array.isArray(op)) return [];
  if (!STRUCTURAL.includes(op)) return [op];
  if (!rule || !rule.ops || (rule.appliesWhen === 'split' && !split)) return [];
  if (op === 'edit' && keys.length === 0) return [];
  const spec = rule.ops[op] !== undefined ? rule.ops[op] : rule.ops['*'];
  if (spec === undefined) return [];
  const requirements = op === 'edit' ? editRequirements(spec, rule.owner, { keys, patch, maps, scope }) : req(spec, rule.owner);
  // each requirement is ANY of its verbs: it is named by its first (the one its declaration lists first)
  const out = new Set();
  for (const r of requirements) {
    const alts = r.anyOf ? r.anyOf.flatMap(a => a.perms || []) : (r.perms || []);
    const named = alts.find(p => p !== '*' && p !== 'read');
    if (named) out.add(named);
  }
  return [...out].sort();
}

module.exports = { judge, verbsFor, ownersIn, STRUCTURAL };
