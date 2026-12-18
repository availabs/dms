/**
 * Messages — the chat pattern's tier-2 data.
 *
 * Message rows are `:data` rows in a per-channel table. The sync engine never
 * bootstraps, deltas or mirrors them (`sync.js` excludes `%:data`; `sync-manager.js:702`
 * refuses to write them to IndexedDB), so this module is the ONLY way they are read —
 * a window at a time, through UDA.
 *
 * Measured in the Phase 0 spike, 50,400 rows in one channel: newest 50 = 19 ms,
 * keyset page = 19 ms, the same read by OFFSET at depth = 127 ms. Hence keyset.
 */
import { messageType, udaEnv, createRow, editRow } from './channels.js'

export const PAGE_SIZE = 50

// DMS rows project through `data->>'col' as col` — the transform the dataWrapper applies
// client-side (buildUdaConfig.js). `id` is a real column and must NOT be wrapped.
const dcol = n => `data->>'${n}' as ${n}`
// `created_by` is a real column too: the server stamps it from the signed-in user, and it is who may
// edit or delete the message (chat.format.js, the `data@chat_message` rule) — not `author`, which an
// import writes for someone else.
const READ_ATTRS = ['id', 'created_by', ...['ts', 'body', 'format', 'author', 'thread_id', 'edited_at',
                              'deleted_at', 'reactions', 'attachments', 'source',
                              'reply_count', 'last_reply_at', 'broadcast', 'call'].map(dcol)]   // threads, then a call's state

// UDA returns the attribute expression as the key, not the bare column name.
const unwrap = row => {
  const out = { id: +row.id }
  for (const [k, v] of Object.entries(row)) {
    if (k === 'id') continue
    const m = /^data->>'([^']+)' as /.exec(k)
    out[m ? m[1] : k] = v
  }
  // jsonb objects come back as strings through ->>; parse the ones we store as objects
  for (const k of ['author', 'reactions', 'attachments', 'source', 'call']) {
    if (typeof out[k] === 'string' && out[k]) {
      try { out[k] = JSON.parse(out[k]) } catch { /* leave the raw string */ }
    }
  }
  for (const k of ['ts', 'thread_id', 'edited_at', 'deleted_at', 'reply_count', 'last_reply_at', 'created_by']) {
    if (out[k] != null && out[k] !== '') out[k] = +out[k]
  }
  if (out.broadcast != null) out.broadcast = out.broadcast === true || out.broadcast === 'true'
  return out
}

// Every reader here takes the channel's `sourceSlug` (the channel row's `source_slug`): since
// Phase 3 each channel is a source of its own, and the UDA env names the source, not the install.
async function udaWindow(falcor, { app, sourceSlug, viewId, options, from, to }) {
  const env = udaEnv(app, sourceSlug)
  const view = String(viewId)
  const opts = JSON.stringify(options)
  // Drop the cached answer first. Falcor caches by path, and a window's path is
  // (view, options, index range) — none of which changes when a new message arrives. A tail
  // re-read therefore returned the CACHED result of the same question asked a moment earlier:
  // the live tail fired, re-read, and got zero rows while the row sat in the table. Found in a
  // two-tab test; invisible in any single-tab or headless check, where the cache is cold.
  // Same reasoning as api/sourceIdBySlug.js, which drops its cache for the same kind of
  // "the answer can change between two identical questions" read.
  await falcor.invalidate(['uda', env, 'viewsById', view, 'options', opts])
  const res = await falcor.get(['uda', env, 'viewsById', view, 'options', opts,
                                'dataByIndex', { from, to }, READ_ATTRS])
  const rows = res?.json?.uda?.[env]?.viewsById?.[view]?.options?.[opts]?.dataByIndex || {}
  // A window asks for a fixed index range, and the tail of that range may not exist —
  // falcor answers those indices with an empty placeholder row. Dropping rows without an
  // id is what makes "the newest 50" of a 40-message channel 40 messages rather than 40
  // messages and ten blanks dated 1970. (Only visible against a short channel; the spike's
  // 50k-row one resolved every index.)
  return Object.keys(rows)
    .filter(k => k !== '$__path')
    .map(k => unwrap(rows[k]))
    .filter(r => Number.isFinite(r.id))
}

/**
 * The newest `limit` messages of a channel, oldest-first for rendering.
 * `before` pages backwards by KEYSET (`lt: {id}`), never OFFSET: at 50k rows OFFSET
 * costs 127 ms and climbing, keyset stays at 19 ms whatever the depth.
 */
export async function loadWindow(falcor, { app, sourceSlug, viewId, limit = PAGE_SIZE, before = null }) {
  const options = { orderBy: { id: 'desc' }, ...(before ? { lt: { id: +before } } : {}) }
  const rows = await udaWindow(falcor, { app, sourceSlug, viewId, options, from: 0, to: limit - 1 })
  return rows.reverse()   // read newest-first, render oldest-first
}

/** Anything newer than `afterId` — what a WebSocket notification sends us back for. */
export async function loadSince(falcor, { app, sourceSlug, viewId, afterId, limit = PAGE_SIZE }) {
  const options = { orderBy: { id: 'desc' }, gt: { id: +afterId } }
  const rows = await udaWindow(falcor, { app, sourceSlug, viewId, options, from: 0, to: limit - 1 })
  return rows.reverse()
}

/** One message by id, or null (a notification's text). */
export async function loadMessage(falcor, { app, sourceSlug, viewId, id }) {
  const options = { orderBy: { id: 'asc' }, gt: { id: +id - 1 } }
  const [row] = await udaWindow(falcor, { app, sourceSlug, viewId, options, from: 0, to: 0 })
  return row && +row.id === +id ? row : null
}

/** A thread: the replies pointing at one parent row id. Small by construction. */
export async function loadThread(falcor, { app, sourceSlug, viewId, parentId, limit = 200 }) {
  const options = { orderBy: { id: 'asc' }, filter: { "data->>'thread_id'": [String(parentId)] } }
  return udaWindow(falcor, { app, sourceSlug, viewId, options, from: 0, to: limit - 1 })
}

export async function countMessages(falcor, { app, sourceSlug, viewId }) {
  const env = udaEnv(app, sourceSlug)
  const view = String(viewId)
  const opts = JSON.stringify({})
  await falcor.invalidate(['uda', env, 'viewsById', view, 'options', opts, 'length'])
  const res = await falcor.get(['uda', env, 'viewsById', view, 'options', opts, 'length'])
  return +res?.json?.uda?.[env]?.viewsById?.[view]?.options?.[opts]?.length || 0
}

/**
 * Send. An ordinary create on the channel's `:data` type — the Falcor path, because sync
 * deliberately does not intercept split rows. The caller owns the optimistic state: this
 * resolves with the real row id, or throws, and the composer decides what the reader sees.
 */
export async function sendMessage(falcor, { app, sourceSlug, viewId, author, body,
                                            format = 'text', threadId = null, attachments = null,
                                            source = null, ts = Date.now() }) {
  const row = {
    ts, body, format, author,
    ...(threadId ? { thread_id: +threadId } : {}),
    ...(attachments ? { attachments } : {}),
    ...(source ? { source } : {}),
  }
  const id = await createRow(falcor, app, messageType(sourceSlug, viewId), row)
  if (!id) throw new Error('chat: the message was not saved')
  return { id, ...row }
}

/**
 * Toggle one reaction on one message.
 *
 * `who` identifies the reactor: `u:<dms id>` for a signed-in user, `s:<slack id>` for someone an
 * import brought in who has no DMS account (§6.5 — reactions outlive the accounts of the people
 * who left them). Returns the new array so the caller can render it before the write lands.
 *
 * Known limit: the whole `reactions` array is one jsonb key, so two people reacting to the same
 * message within a round trip can lose one of the two. Survivable for a reaction; it would not be
 * for message text, which is why messages are rows and reactions are a field.
 */
export function toggleReactionValue(reactions = [], emoji, who) {
  const list = Array.isArray(reactions) ? reactions.map(r => ({ ...r, users: [...(r.users || [])] })) : []
  const hit = list.find(r => r.emoji === emoji)
  if (!hit) return [...list, { emoji, users: [who], count: 1 }]
  const at = hit.users.indexOf(who)
  if (at === -1) hit.users.push(who)
  else hit.users.splice(at, 1)
  hit.count = hit.users.length
  return list.filter(r => r.count > 0)
}

export async function toggleReaction(falcor, { app, sourceSlug, viewId, message, emoji, who }) {
  const next = toggleReactionValue(message.reactions, emoji, who)
  await editRow(falcor, app, message.id, { reactions: next }, messageType(sourceSlug, viewId))
  return next
}

/**
 * Whether `userId` may edit and delete `m`: they created the row. The server decides the same thing
 * from the row's `created_by` (chat.format.js `data@chat_message`); this only says what to offer.
 * An imported message was created by whoever ran the import, so it is theirs, not its Slack author's.
 * A row read before `created_by` was projected falls back to its author, unless an import wrote it.
 */
export function isOwnMessage(m, userId) {
  if (!m || userId == null || m.pending || m.deleted_at) return false
  if (m.created_by != null && m.created_by !== '') return String(m.created_by) === String(userId)
  return !m.source && m.author?.user_id != null && String(m.author.user_id) === String(userId)
}

/** The newest of `messages` the reader may edit (Up-arrow in an empty composer), or null. */
export const lastOwnMessage = (messages = [], userId) =>
  [...messages].reverse().find(m => isOwnMessage(m, userId)) || null

/** A new body for one message: its text, its format, and `edited_at`. An edit notifies nobody (owner, 2026-11-18). */
export async function editMessage(falcor, { app, sourceSlug, viewId, id, body, format = 'text' }) {
  const patch = { body, format, edited_at: Date.now() }
  await editRow(falcor, app, id, patch, messageType(sourceSlug, viewId))
  return patch
}

/**
 * Soft delete: the row stays so the thread above it still makes sense. Its text and its list of
 * files go; the files themselves are kept, in the upload env (owner, 2026-11-18: no cascade).
 */
export async function deleteMessage(falcor, { app, sourceSlug, viewId, id }) {
  const patch = { deleted_at: Date.now(), body: '', format: 'text', attachments: null }
  await editRow(falcor, app, id, patch, messageType(sourceSlug, viewId))
  return patch
}
