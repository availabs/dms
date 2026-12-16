// The host side of the static-app bridge: what the DMS page does with a message from the app's iframe.
// Pure (no React, no DOM beyond the event it is handed), so the checks are tested on their own
// (bridgeHost.test.js). The app side is ./bridge/dms-bridge.js.
//
// The app runs on another origin and never holds the user's token. Each call it makes is a
// postMessage; this module
//   1. ignores any message whose origin is not the app content origin, or whose source is not the
//      app's own iframe window (another frame, another tab, the page itself);
//   2. refuses an op it doesn't know, and a row kind the app's manifest didn't declare;
//   3. reads and writes only `{instance}|record` rows of this pattern, checking on a get / update /
//      delete that the stored row IS one, of the declared kind, before touching it;
//   4. strips the keys an app may not set (row columns, grants, rules, parentage, `kind`);
// and then makes the request through the page's own api layer, as the user. The server judges it as any
// other request: this is not where permission is decided, only what an app may ask for.

export const BRIDGE_TAG = 'dms_bridge'
export const BRIDGE_VERSION = 1
export const ROW_OPS = ['list', 'get', 'create', 'update', 'delete']
export const OPS = ['user', ...ROW_OPS]

// never written from an app: row columns, auth, parentage, and `kind` (set from the call, never the data)
export const RESERVED_KEYS = [
  'id', 'app', 'type', 'kind', 'created_at', 'created_by', 'updated_at', 'updated_by',
  'authPermissions', 'auth_permissions', 'authRules', 'ruleVariants', 'authVocabulary', 'childRefs',
  'parent_id', 'public', 'reach',
]
const MAX_DATA_BYTES = 1024 * 1024

export class BridgeError extends Error {
  constructor(code, message) { super(message); this.code = code }
}

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype
const isId = (v) => (typeof v === 'number' && Number.isInteger(v) && v > 0) || (typeof v === 'string' && /^[1-9][0-9]{0,18}$/.test(v))

/**
 * Whether a message event may be answered at all. `null` means: drop it without a reply (it is not
 * ours to answer, and replying would tell a stranger the bridge exists). Otherwise the request.
 */
export function acceptMessage(event, { contentOrigin, frameWindow }) {
  if (!event || !contentOrigin || !frameWindow) return null
  if (event.origin !== contentOrigin) return null
  if (event.source !== frameWindow) return null
  const d = event.data
  if (!isPlainObject(d) || d[BRIDGE_TAG] !== BRIDGE_VERSION) return null
  if (d.type === 'hello') return { type: 'hello' }
  if (d.type !== 'request' || typeof d.id !== 'string' || d.id.length > 64) return null
  return { type: 'request', id: d.id, op: d.op, kind: d.kind, args: Array.isArray(d.args) ? d.args : [] }
}

/** Throws a BridgeError unless the request is one this app may make. */
export function checkRequest(req, { kinds = [] } = {}) {
  if (!OPS.includes(req.op)) throw new BridgeError('bad_request', `Unknown call "${String(req.op)}".`)
  if (req.op === 'user') return
  if (typeof req.kind !== 'string' || !kinds.includes(req.kind)) {
    throw new BridgeError('kind_not_declared', `This app's dms-app.json doesn't list the kind "${String(req.kind)}".`)
  }
  const [a, b] = req.args
  if (['get', 'update', 'delete'].includes(req.op) && !isId(a)) throw new BridgeError('bad_request', 'Give the row id.')
  if (req.op === 'create' && !isPlainObject(a)) throw new BridgeError('bad_request', 'Give the new row as an object.')
  if (req.op === 'update' && !isPlainObject(b)) throw new BridgeError('bad_request', 'Give the changes as an object.')
  const data = req.op === 'create' ? a : req.op === 'update' ? b : null
  if (data && JSON.stringify(data).length > MAX_DATA_BYTES) throw new BridgeError('too_large', 'The row is larger than 1 MB.')
}

/** The app's data with the reserved keys removed. */
export function cleanData(data) {
  const out = {}
  for (const [k, v] of Object.entries(data || {})) if (!RESERVED_KEYS.includes(k)) out[k] = v
  return out
}

/** What the app sees of a record row: its fields, its id, kind and owner, and when and by whom it was made. */
export function toAppRow(row) {
  const { app, type, authPermissions, auth_permissions, parent_id, ...rest } = row || {}
  return { ...rest, id: String(row.id) }
}

/** What the app sees of the user: never the token. */
export function toAppUser(user) {
  if (!user || user.id == null || user.authed === false) return null
  return { id: String(user.id), email: user.email || null, groups: Array.isArray(user.groups) ? [...user.groups] : [] }
}

const isRecordOf = (row, recordType, kind) => !!row && row.id != null && row.id !== 'no-access'
  && row.type === recordType && row.kind === kind

/**
 * Answers one checked request. `api` is the page's api layer, bound to this pattern's record format:
 *   list(kind)          → rows of `recordType` (may hold other kinds and `no-access` stubs: filtered here)
 *   get(id)             → the row, or null
 *   create(data)        → { id }
 *   update(id, patch)
 *   remove(id)
 */
export async function handleRequest(req, { user, recordType, kinds, api }) {
  checkRequest(req, { kinds })
  const { op, kind, args } = req
  if (op === 'user') return toAppUser(user)

  const stored = async (id) => {
    const row = await api.get(String(id))
    if (!isRecordOf(row, recordType, kind)) throw new BridgeError('not_found', `No ${kind} with id ${id}.`)
    return row
  }

  if (op === 'list') {
    const rows = await api.list(kind)
    return (rows || []).filter(r => isRecordOf(r, recordType, kind)).map(toAppRow)
  }
  if (op === 'get') return toAppRow(await stored(args[0]))
  if (op === 'create') {
    const res = await api.create({ ...cleanData(args[0]), kind })
    const id = res && res.id != null ? String(res.id) : null
    if (!id) throw new BridgeError('failed', 'The row was not created.')
    const row = await api.get(id)
    return row ? toAppRow(row) : { ...cleanData(args[0]), kind, id }
  }
  if (op === 'update') {
    await stored(args[0])
    await api.update(String(args[0]), cleanData(args[1]))
    return toAppRow(await stored(args[0]))
  }
  if (op === 'delete') {
    await stored(args[0])
    await api.remove(String(args[0]))
    return { id: String(args[0]), deleted: true }
  }
  throw new BridgeError('bad_request', `Unknown call "${String(op)}".`)
}

/** A refused or failed call, as the app receives it: `{ code, message }`. */
// `signedIn`: whether the page has a user. The browser's Falcor client hands a refused write over as an
// Error reading "[object Object]", the server's reason lost; then a signed-out caller is told to sign in
// and a signed-in one that the server refused.
export function errorReply(e, { signedIn = true } = {}) {
  if (e instanceof BridgeError) return { code: e.code, message: e.message }
  let message = messageOf(e)
  if (!message || message === '[object Object]') {
    return signedIn ? { code: 'refused', message: 'The server refused this request.' }
      : { code: 'sign_in_required', message: 'Sign in to do this.' }
  }
  const code = /sign in/i.test(message) ? 'sign_in_required' : /not authorized/i.test(message) ? 'forbidden' : 'failed'
  return { code, message }
}

// a refusal's text, whatever shape the data layer handed it over in (an Error, a Falcor error value or
// list of them, a string)
function messageOf(e, depth = 0) {
  if (e == null || depth > 4) return ''
  if (typeof e === 'string') return e
  if (Array.isArray(e)) return e.map(x => messageOf(x, depth + 1)).find(Boolean) || ''
  if (typeof e === 'object') {
    for (const k of ['message', 'value', 'error', 'json']) {
      const m = messageOf(e[k], depth + 1)
      if (m) return m
    }
  }
  return ''
}
