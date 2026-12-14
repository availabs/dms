// THE ONE CHECK the browser asks: may this user do this? (planning: auth-allow-one-client-check.md)
//
// It answers what dms-server's `authorize` answers (routes/auth/index.js), from the same rule and the
// same grants, through the same interpreter (./judge.js, a verified copy of the server's). The server
// still decides every request; this is for what the UI offers.
//
//   can({ user, app, rule, owners, op, row })  →  { allow, reason }
//
//   rule     the row kind's rule, as its format declares it (`format.rules[kind]`)
//   owners   the stored `authPermissions` of the rows the rule's owner positions name, nearest first:
//            { parent, 'ancestor:pattern', site, … }. DATA a pattern passes in its route config
//            (`authOwners`), never code. `self` is read off `row`.
//   op       a structural op on a row ('read' | 'create' | 'edit' | 'delete') or a permission name
//            asked of the rule's owner ('publish-page', 'update-source'), as the server takes either
//   keys     for an edit, the fields that would change; omit to ask about editing the row in general
//   row      the row asked about (its `authPermissions` are the `self` grants, its `created_by` says
//            whether the user made it). Omit for a permission name; for a create, the row being made.
//   split    the row is a dataset (`:data`) row: a rule that `appliesWhen: 'split'` (the datasets `data`
//            rule and its variants) is judged only then, as on the server
//
// An owner position that was not passed holds nothing, so a rule that needs it refuses: closed, as on
// the server when an owner cannot be found. There is no "nothing granted, so allow" here: whether blank
// grants open an op is what the rule says (`{ blank: true }`).
//
// NOT judged here (server only): sealed rows, `serverOnly` kinds, rule variants an ancestor names, and
// the checks on writing `authPermissions` / `authRules` themselves.
import { judge, judgeEnv, ownersIn, resolveAuthPermissions, scopeOf, reachOf, isAppAdmin, mergeAuthPermissions, parseJson } from './judge.js'

const SELF = 'self'
const ANY_FIELD = '*'
const keyOf = (owner) => (Array.isArray(owner) ? owner.join('+') : owner)

// the `reach` a stored authPermissions declares, over every shape it is stored in (owners.js rowReach)
function storedReach(raw, subdomain) {
  const stored = parseJson(raw)
  if (!stored || typeof stored !== 'object') return { inherit: true, override: true }
  const resolved = resolveAuthPermissions(stored, subdomain)
  const all = [stored, resolved, resolved && resolved.self, resolved && resolved.descendants].map(reachOf)
  return { inherit: all.every(r => r.inherit), override: all.every(r => r.override) }
}

export function can({ user = null, app, rule, owners = {}, op = 'read', row = null, subdomain = '', keys = [], patch = {}, maps = null, scope = 'flat', split = false } = {}) {
  // An edit asked about without saying which fields ("may this user edit this row?") is judged as a change
  // to a field no verb names, so the rule's `default` answers. With no keys at all the interpreter would
  // judge a save that changes nothing (`noChange`), which is a different and weaker question.
  if (op === 'edit' && !keys.length) keys = [ANY_FIELD]
  const selfRaw = row && (row.authPermissions !== undefined ? row.authPermissions : row.auth_permissions)
  // the walk from the row upward: the row itself (not on a create, which is judged in its parent), then
  // the passed owners in the order given (nearest first)
  const chain = [
    ...(op === 'create' || !row ? [] : [[SELF, selfRaw]]),
    ...Object.entries(owners || {}).filter(([pos]) => pos !== SELF),
  ]

  // reach along the walk (owners.js reachFor): the nearest `inherit: false` cuts off everything above it
  let cutAt = -1, override = true
  chain.forEach(([, raw], i) => {
    const r = storedReach(raw, subdomain)
    if (!r.override) override = false
    if (!r.inherit && cutAt < 0) cutAt = i
  })
  const limited = cutAt >= 0 || !override

  // `<app> Admin` may do everything, unless the row or one above it says `reach.override: false`
  if (isAppAdmin(user, app) && override) return { allow: true, reason: `${app} Admin` }

  const at = (pos) => {
    if (pos === SELF) return op === 'create' || !row ? { groups: {}, users: {} } : scopeOf(resolveAuthPermissions(selfRaw, subdomain), 'self')
    const i = chain.findIndex(([p]) => p === pos)
    if (i < 0 || (cutAt >= 0 && i > cutAt)) return null
    return scopeOf(resolveAuthPermissions(chain[i][1], subdomain), 'descendants')
  }
  const grantsAt = (owner) => {
    let g
    if (Array.isArray(owner)) {
      const parts = owner.map(at)
      g = parts.every(p => p == null) ? null : parts.reduce((acc, p) => (p == null ? acc : mergeAuthPermissions(acc || {}, p)), null)
    } else g = at(owner)
    if (!g || !limited) return g
    const own = g.reach && typeof g.reach === 'object' ? g.reach : {}
    return { ...g, reach: { ...own, ...(cutAt >= 0 ? { inherit: false } : {}), ...(override ? {} : { override: false }) } }
  }

  const grants = {}
  if (rule) for (const owner of ownersIn(rule)) grants[keyOf(owner)] = grantsAt(owner)

  const creator = !!(user && user.id != null)
    && (op === 'create' || (row && row.created_by != null && String(row.created_by) === String(user.id)))

  return judge(rule, judgeEnv(user, grants, { creator }), { op, keys, patch, row: row || {}, maps, scope, split })
}
