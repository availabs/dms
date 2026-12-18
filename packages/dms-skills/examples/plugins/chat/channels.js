/**
 * Channel and membership rows — the chat pattern's tier-1 data.
 *
 * Tier 1 (here) is ordinary DMS rows in the app's main table: small, bounded by the
 * team rather than by the talking, synced to the local mirror and wanted offline.
 * Tier 2 — the messages — lives in per-channel `:data` tables and is read a window at
 * a time (./messages.js). The split is the whole design; see
 * planning/tessera/tasks/current/chat-pattern-implementation.md §3.
 *
 * Every write here goes through the plain `dms.data` Falcor calls, the same path
 * qa/install.js uses, so one code path serves the install hook, the UI and the Slack
 * importer (§6.6 — the importer must not write rows behind this module's back).
 *
 * PRIVACY IS THE SOURCE'S (Phase 3, 2026-11-08). Each channel is a SOURCE of its own, with one
 * view, so a channel's messages are judged by the datasets rules every other source is judged by
 * (dms-server routes/auth/rules.js `source`, `view`, `data`): a source with no grants is open, a
 * source with grants is read by its grantees and the env's, and a message is written by whoever
 * holds `edit-source-data` on either. Membership IS the grant list on the source row
 * (`auth_permissions`); `channelGrants` below is the translation. The install's `:dmsenv` row is
 * every channel's parent: whoever the pattern lets create channels holds `create-source` there,
 * and the pattern's `*` holders hold `*` — the site-admin escape that reaches every channel.
 */

// ── types ──────────────────────────────────────────────────────────────────
// One env per install, one source per channel, one view per source — so each channel's history
// is its own physical table AND its own grant list.
import { MESSAGE_RULE } from './chat.format.js'

export const envSlug = instance => `chat_${instance}_env`
export const envType = (siteInstance, instance) => `${siteInstance}|${envSlug(instance)}:dmsenv`
export const channelType = instance => `${instance}|channel`
export const memberType = instance => `${instance}|member`
export const profileType = instance => `${instance}|profile`
export const channelSourceSlug = (instance, slug) => `chat_${instance}_${slug}`
export const sourceType = (instance, slug) => `${envSlug(instance)}|${channelSourceSlug(instance, slug)}:source`
export const viewType = (instance, slug) => `${channelSourceSlug(instance, slug)}|${slug}:view`

/**
 * A channel's message type. NOTE the view's ROW ID, not its name — `{source}|{viewId}:data`
 * (cli/docs/TYPES.md). Built from the channel row's stored `source_slug` and `view_id`, which is
 * why a channel cannot be addressed until both rows exist. Getting this wrong reads as length 0
 * rather than as an error (found in the Phase 0 spike).
 */
export const messageType = (sourceSlug, viewId) => `${sourceSlug}|${viewId}:data`

/** The UDA env for a channel's messages: `{app}+{sourceSlug}` — the '+' is what marks it DMS. */
export const udaEnv = (app, sourceSlug) => `${app}+${sourceSlug}`

// The columns a message row carries. UDA projects ONLY what the source declares here —
// an undeclared column fails the read with `column "x" does not exist`, not an empty value.
export const MESSAGE_ATTRIBUTES = [
  { name: 'ts', display_name: 'Sent at', type: 'number' },
  { name: 'body', display_name: 'Body', type: 'text' },
  { name: 'format', display_name: 'Format', type: 'text' },
  { name: 'author', display_name: 'Author', type: 'text' },
  { name: 'thread_id', display_name: 'Thread', type: 'number' },
  { name: 'edited_at', display_name: 'Edited at', type: 'number' },
  { name: 'deleted_at', display_name: 'Deleted at', type: 'number' },
  { name: 'reactions', display_name: 'Reactions', type: 'text' },
  { name: 'attachments', display_name: 'Attachments', type: 'text' },
  { name: 'source', display_name: 'Source', type: 'text' },
]

/**
 * A channel slug: lowercase, hyphens — the platform's identifier convention, and the channel's
 * URL. Shared by the New channel dialog, the install hook and the Slack importer, so that an
 * imported `#flood-plan` and a hand-made one land on the same string.
 */
export const toSlug = s => String(s || '').toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)

// ── grants: membership as the source row's grant list ──────────────────────

/** What a member holds on the channel's source: read the window, post. */
export const MEMBER_VERBS = ['view-source', 'edit-source-data']
/**
 * What a channel admin holds: a member, plus the channel row's source (`update-source`: rename,
 * archive, the view list), its member list (`edit-source-permissions`), its one view
 * (`create-view`: the view rule's create verb, asked of the source at creation) and its deletion
 * (`delete-source`). Measured against the access log on chat_spike, 2026-11-08: without
 * `create-view` the creator's own view creation is a would-deny, without `delete-source` the
 * channel's deletion is.
 */
export const ADMIN_VERBS = ['view-source', 'edit-source-data', 'update-source', 'edit-source-permissions', 'create-view', 'delete-source']

/** The vocabulary the Members dialog offers, in the words of a chat (the verbs are the datasets'). */
export const CHANNEL_PERMISSION_DOMAIN = [
  { label: 'Read', value: 'view-source' },
  { label: 'Post', value: 'edit-source-data' },
  { label: 'Manage channel', value: 'update-source' },
  { label: 'Manage members', value: 'edit-source-permissions' },
  { label: 'Add a view', value: 'create-view' },
  { label: 'Delete channel', value: 'delete-source' },
]

const parse = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v) } catch { return null } }

/**
 * A stored grant as `{ groups, users }`, whatever shape it is in: flat, a JSON string, or keyed by
 * subdomain (`{ '*': …, sub: … }` — the subdomain's entry, else `'*'`). Mirrors the server's
 * grants.js `resolveAuthPermissions` + the client's utils/auth.js.
 */
export function resolveGrants(raw, subdomain = '') {
  let g = parse(raw)
  if (!g || typeof g !== 'object') return { groups: {}, users: {} }
  if (g['*'] !== undefined) g = parse(g[subdomain] !== undefined ? g[subdomain] : g['*']) || {}
  if (g.self !== undefined || g.descendants !== undefined) g = g.descendants || g.self || {}
  return { groups: { ...(g.groups || {}) }, users: { ...(g.users || {}) } }
}

/** Grants naming someone besides `public` — the server's "is this row blank?" (grants.js hasGrants). */
export const hasGrants = g => {
  const r = resolveGrants(g)
  return Object.keys(r.groups).some(k => k !== 'public' && [].concat(r.groups[k] || []).length) || Object.keys(r.users).length > 0
}

/** Whether `user` holds one of `verbs` on a grant — their own entry, a group, or `public` (server grants.js `holds`). */
export function holdsVerb(user, grants, verbs) {
  const g = resolveGrants(grants)
  const want = [].concat(verbs)
  const mine = [...new Set([...(user?.groups || []), 'public'])]
  const held = [
    ...(user?.id != null ? [].concat(g.users[user.id] || []) : []),
    ...mine.flatMap(k => [].concat(g.groups[k] || [])),
  ]
  return held.some(p => p === '*' || want.includes(p))
}

const addVerbs = (out, kind, who, verbs) => {
  if (!verbs.length) return
  out[kind][who] = [...new Set([...(out[kind][who] || []), ...verbs])]
}

/**
 * The grant list a new channel's source row starts with. A blank source is OPEN on read (owner,
 * 2026-10-29), so a channel that is meant to be private carries its grants from the moment it
 * exists — this is written WITH the source row, never after.
 *
 *   site    everyone the pattern lets in is a member: each principal granted anything on the
 *           pattern becomes a member, a `*` holder stays `*`. The pattern row's grants are what
 *           "can open this chat" means, so an "everyone" channel copies them. (A pattern granting
 *           nobody yields a blank source: open to read, and a post then needs a grant.)
 *   group   one auth group's members
 *   invite  the people named (`members`, user ids); the creator, and whoever they add later
 *   dm      the participants; the same as invite with no admin
 *
 * The creator is the channel's admin, on every kind but a DM.
 */
export function channelGrants({ visibility = 'site', group = null, members = [], createdBy = null, patternGrants = null, subdomain = '' } = {}) {
  const out = { groups: {}, users: {} }
  if (visibility === 'site') {
    const p = resolveGrants(patternGrants, subdomain)
    for (const kind of ['groups', 'users']) {
      for (const [who, raw] of Object.entries(p[kind])) {
        const verbs = [].concat(raw || [])
        if (!verbs.length) continue
        addVerbs(out, kind, who, verbs.includes('*') ? ['*'] : MEMBER_VERBS)
      }
    }
  } else if (visibility === 'group') {
    if (group) addVerbs(out, 'groups', group, MEMBER_VERBS)
  } else {
    for (const id of members) if (id != null) addVerbs(out, 'users', String(id), MEMBER_VERBS)
  }
  if (createdBy != null && visibility !== 'dm') out.users[String(createdBy)] = [...ADMIN_VERBS]
  return out
}

/**
 * The install's env row grants, from the pattern's: whoever may create a channel holds
 * `create-source` there (a channel is a source), and a `*` holder holds `*` — the site-admin
 * escape, which is also the one grant that reaches every channel's messages.
 */
export function envGrants(patternGrants, subdomain = '') {
  const p = resolveGrants(patternGrants, subdomain)
  const out = { groups: {}, users: {} }
  for (const kind of ['groups', 'users']) {
    for (const [who, raw] of Object.entries(p[kind])) {
      const verbs = [].concat(raw || [])
      if (verbs.includes('*')) addVerbs(out, kind, who, ['*'])
      else if (verbs.includes('create-page')) addVerbs(out, kind, who, ['create-source'])
    }
  }
  return out
}

// ── low-level row helpers ──────────────────────────────────────────────────

const newId = res => {
  const byId = res?.json?.dms?.data?.byId || {}
  const id = Object.keys(byId).find(k => k !== '$__path')
  return id ? +id : null
}

export async function createRow(falcor, app, type, data) {
  return newId(await falcor.call(['dms', 'data', 'create'], [app, type, data]))
}

// dms.data.edit takes [app, id, data] — and a 4th `type` arg for a split row, without
// which the update silently no-ops against the main table (cli raw.js:169).
export async function editRow(falcor, app, id, data, rowType) {
  const args = rowType ? [app, +id, data, rowType] : [app, +id, data]
  await falcor.call(['dms', 'data', 'edit'], args)
}

export async function deleteRow(falcor, app, type, id) {
  await falcor.call(['dms', 'data', 'delete'], [app, type, +id])
}

export async function listRows(falcor, app, type, attributes = ['id', 'data'], { fresh = true } = {}) {
  const key = `${app}+${type}`
  // Drop the cached answer first, for the same reason the message window does (messages.js):
  // falcor caches by path, and "the channels" / "my memberships" are the same path before and
  // after someone joins or creates one. Without this, a list re-read after a write returns the
  // list from before it — which is exactly what joining a channel looked like: the row was
  // written, the dialog never showed it.
  if (fresh) await falcor.invalidate(['dms', 'data', key])
  // Read from the RESPONSE, never from getCache(): the browser's avl-falcor and the CLI's
  // lightweight client disagree about the cache's shape, and this module runs in both (the
  // Slack importer imports it under plain Node). `res.json` is the shape they share — it is
  // the idiom the library itself uses (api/sourceIdBySlug.js).
  const lenRes = await falcor.get(['dms', 'data', key, 'length'])
  const length = lenRes?.json?.dms?.data?.[key]?.length || 0
  if (!length) return []
  const res = await falcor.get(['dms', 'data', key, 'byIndex', { from: 0, to: length - 1 }, attributes])
  const rows = res?.json?.dms?.data?.[key]?.byIndex || {}
  // A row the reader may not read is listed with `id` and `data` both 'no-access' (dms.route.js
  // dataByIdResponse): a DM's channel and membership rows, for anyone who is not in it. Dropped here,
  // so no caller sees a row with no id (and a string spread into an object).
  return Object.keys(rows)
    .filter(k => k !== '$__path')
    .map(k => ({ id: +rows[k]?.id, data: parse(rows[k]?.data) }))
    .filter(r => Number.isFinite(r.id) && r.data && typeof r.data === 'object')
    .map(r => ({ id: r.id, ...r.data }))
}

/**
 * Rows by id, as the server lets THIS reader see them. A row the reader may not read comes back
 * with `data: 'no-access'` (dms.route.js dataByIdResponse) and is reported as `readable: false` —
 * this is how the rail learns which channels' sources the reader may open, without a second
 * vocabulary: the server's one read judgement, asked of the source rows.
 */
export async function readRows(falcor, app, ids = []) {
  const want = [...new Set(ids.filter(id => id != null).map(String))]
  if (!want.length) return {}
  await falcor.invalidate(['dms', 'data', app, 'byId'])
  // one get per id: the browser client batches concurrent gets into one request and the CLI's
  // lightweight client does not expand a list of keys in a path (it sends them as one key)
  const rows = await Promise.all(want.map(id => falcor.get(['dms', 'data', app, 'byId', id, ['id', 'data']])
    .then(res => res?.json?.dms?.data?.[app]?.byId?.[id])))
  const out = {}
  for (const [i, id] of want.entries()) {
    // the browser client hands back the atom's object; the CLI's lightweight client, the stored string
    const data = parse(rows[i]?.data)
    out[id] = data && data !== 'no-access' && typeof data === 'object'
      ? { id: +id, readable: true, ...data }
      : { id: +id, readable: false }
  }
  return out
}

// ── the install's env ──────────────────────────────────────────────────────

/** What the env row names for the rows beneath it (dms-server owners.js `variantFor`). */
export const ENV_RULE_VARIANTS = Object.freeze({ data: MESSAGE_RULE })

/** The install's `:dmsenv` row, made once (idempotent: adopts one that exists). Its grants are `envGrants`. */
export async function ensureChatEnv(falcor, { app, siteInstance, instance, installName = instance, patternGrants = null, subdomain = '' }) {
  const type = envType(siteInstance, instance)
  const have = await listRows(falcor, app, type)
  if (have.length) return { id: have[0].id, type, created: false }
  const id = await createRow(falcor, app, type, {
    name: `${installName} — chat`,
    sources: [],
    authPermissions: envGrants(patternGrants, subdomain),
    // the message rows under this env are judged by chat's own variant of the `data` rule (only their
    // author edits or deletes them; chat.format.js). Set at create; changing it later takes site `*`.
    ruleVariants: ENV_RULE_VARIANTS,
  })
  if (!id) throw new Error(`chat: could not create the env row ${type}`)
  return { id, type, created: true }
}

// ── channels ───────────────────────────────────────────────────────────────

/**
 * Create a channel: its SOURCE (with the grants that make it private, or not), the source's one
 * view (which mints the message table), then the channel row that points at both. In that order,
 * because the channel row stores `view_id` and a channel without one cannot be read from.
 *
 * ONE code path for the install hook, the UI's New channel dialog and the Slack importer.
 * `counters` lets an importer set `message_count` / `last_message_id` once at the end instead of
 * updating the row per message (§6.6). `grants` overrides `channelGrants` when a caller (an
 * import) already knows the list.
 */
export async function createChannel(falcor, { app, instance, slug, name, topic = '', purpose = '',
                                              visibility = 'site', group = null, members = [], createdBy = null,
                                              patternGrants = null, subdomain = '', grants = null,
                                              finalGrants = null, rowGrants = null, extra = null,
                                              source = null, counters = {} }) {
  const srcSlug = channelSourceSlug(instance, slug)
  const auth_permissions = grants || channelGrants({ visibility, group, members, createdBy, patternGrants, subdomain })
  const sourceId = await createRow(falcor, app, sourceType(instance, slug), {
    name: `#${slug} — messages`,
    doc_type: srcSlug,
    type: 'internal_table',
    // UDA projects ONLY the columns declared here. An undeclared column fails the read
    // with `column "x" does not exist`, so this list is load-bearing, not documentation.
    config: JSON.stringify({ attributes: MESSAGE_ATTRIBUTES }),
    metadata: { columns: MESSAGE_ATTRIBUTES },
    auth_permissions,
    views: [],
  })
  if (!sourceId) throw new Error(`chat: could not create the source row for #${slug}`)

  const viewId = await createRow(falcor, app, viewType(instance, slug), {
    name: slug, view_type: 'internal', source_id: sourceId,
  })
  if (!viewId) throw new Error(`chat: could not create the view row for #${slug}`)
  // the source lists its views, as every datasets source does: prune-unlisted-views.js deletes a
  // view no source lists, and retype-views-to-source.js reads the list as the owner of record
  // `finalGrants`: what the source keeps once its view exists. A DM's source is made with its creator
  // able to add the view (`create-view`, `update-source`: the env's grants don't reach it) and ends
  // with the participants' verbs only, in this same write, so nobody keeps a way to change it.
  await editRow(falcor, app, sourceId, {
    views: [{ ref: `${app}+${srcSlug}|view`, id: viewId }],
    ...(finalGrants ? { auth_permissions: finalGrants } : {}),
  })

  // `rowGrants`: the channel row's own grants (a DM's: its participants, with `reach`), written with
  // the row so the row is never readable by anyone else. Other channels' rows carry none.
  const channelId = await createRow(falcor, app, channelType(instance), {
    slug, name: visibility === 'dm' ? '' : (name || slug), topic, purpose, visibility, group,
    ...(rowGrants ? { authPermissions: rowGrants } : {}),
    ...(extra || {}),
    archived: false,
    created_by: createdBy, created_at: Date.now(),
    source_id: sourceId, source_slug: srcSlug, source_type: sourceType(instance, slug),
    view_id: viewId, view_type: viewType(instance, slug),
    message_type: messageType(srcSlug, viewId),
    last_message_id: counters.last_message_id ?? null,
    last_message_at: counters.last_message_at ?? null,
    message_count: counters.message_count ?? 0,
    ...(source ? { source } : {}),
  })
  return { channelId, sourceId, viewId, sourceSlug: srcSlug, messageType: messageType(srcSlug, viewId) }
}

export const listChannels = (falcor, app, instance) => listRows(falcor, app, channelType(instance))

/**
 * The source rows of these channels, as THIS reader may see them: `{ [sourceId]: { readable, auth_permissions, … } }`.
 * A channel whose source is not readable is one the reader is not a member of.
 */
export const readChannelSources = (falcor, app, channels = []) => readRows(falcor, app, channels.map(c => c.source_id))

/** Replace a channel's grant list — the Members dialog's one write. */
export const setChannelGrants = (falcor, app, channel, grants) => editRow(falcor, app, channel.source_id, { auth_permissions: grants })

/** Move a channel's counters forward. Monotonic by construction: never moves them back. */
export async function bumpChannel(falcor, app, channel, { messageId, at, count = 1 }) {
  const next = {
    last_message_id: Math.max(+channel.last_message_id || 0, +messageId || 0),
    last_message_at: Math.max(+channel.last_message_at || 0, +at || 0),
    message_count: (+channel.message_count || 0) + count,
  }
  await editRow(falcor, app, channel.id, next)
  return next
}

/** Set the counters outright — what an import does once, at the end. */
export async function setChannelCounters(falcor, app, channelId, counters) {
  await editRow(falcor, app, channelId, counters)
}

export const archiveChannel = (falcor, app, channelId, archived = true) =>
  editRow(falcor, app, channelId, { archived })

/**
 * Delete a channel: everyone's membership rows for it, the channel row, then its source (the
 * server cascades the view and the message table). Memberships first, so a delete that stops
 * partway leaves a channel with no members rather than members of no channel.
 */
export async function deleteChannel(falcor, { app, instance, channel }) {
  const rows = (await listMembers(falcor, app, instance)).filter(m => +m.channel_id === +channel.id)
  for (const m of rows) await deleteRow(falcor, app, memberType(instance), m.id)
  await deleteRow(falcor, app, channelType(instance), channel.id)
  if (channel.source_id && channel.source_type) await deleteRow(falcor, app, channel.source_type, channel.source_id)
}

// ── membership + read state ────────────────────────────────────────────────

export const listMembers = (falcor, app, instance) => listRows(falcor, app, memberType(instance))

// `displayName`: the name this person posts under in this install, when one is known (the Slack
// import knows it). The composer reads it back through `postingName`.
// `show`: where it sits in the rail (see "the reader's own rail" below); left off, it is shown.
// `grants`: the row's own grants — a DM's membership rows carry the DM's (dmGrants), so who messages
// whom is not readable by anyone outside it.
export const joinChannel = (falcor, { app, instance, channelId, userId, lastReadId = null, readCount = 0, displayName = null, show, grants = null }) =>
  createRow(falcor, app, memberType(instance), {
    channel_id: channelId, user_id: userId, joined_at: Date.now(),
    ...(grants ? { authPermissions: grants } : {}),
    // no `notify`: a level nobody chose is the reader's default (notifications.js levelFor)
    last_read_id: lastReadId, read_count: readCount,
    ...(displayName ? { display_name: displayName } : {}),
    ...(show !== undefined ? { show_in_channels: show } : {}),
  })

/**
 * The name a signed-in user's new messages carry: their profile's, else the one on their
 * membership rows (so a post reads as their imported history does), else the account's name,
 * else its email. `members` is this user's own membership rows.
 */
export const postingName = (user, members = [], profile = null) =>
  profile?.display_name || members.find(m => m.display_name)?.display_name || user?.name || user?.email || 'You'

// ── the reader's own rail: which channels are in it, and in which channel group ─────────────
//
// TWO facts per user per channel (planning/tessera/tasks/current/chat-rail-resize-and-curated-channels.md):
//   in the channel   the server lets them read its source (a site-wide channel: everyone; any
//                    other: its grantees). Asked of the server, never stored here.
//   in their rail    their membership row's `show_in_channels`:
//                      false            a member who keeps it out of the rail
//                      true / absent    in the rail, in the default channel group
//                      '<group id>'     in the rail, in that channel group of theirs
//                    and no membership row at all: never added, so not in the rail.
// A "channel group" is the reader's own sorting of their rail (the list is on their profile row).
// It is NOT an auth group: it grants nothing and nobody else sees it.

/** Whether a membership row puts its channel in the rail. No row: no. */
export const isShown = member => !!member && member.show_in_channels !== false

/** The channel group a membership row names, or null for the default group. */
export const channelGroupOf = member =>
  typeof member?.show_in_channels === 'string' && member.show_in_channels ? member.show_in_channels : null

/** Put a channel in the rail (`true`, or a channel group's id) or take it out (`false`). */
export const setShown = (falcor, app, memberId, value) =>
  editRow(falcor, app, memberId, { show_in_channels: value })

// ── the reader's profile: one row per user per install ────────────────────────────────────

/** This user's profile row for the install, or null. */
export async function getProfile(falcor, app, instance, userId) {
  if (userId == null) return null
  const rows = await listRows(falcor, app, profileType(instance))
  return rows.find(p => +p.user_id === +userId) || null
}

/**
 * Merge `patch` into the user's profile row, creating it on the first save. Returns the profile
 * as it now stands (with its id).
 */
export async function saveProfile(falcor, { app, instance, userId, profile = null, patch }) {
  if (userId == null) return profile
  if (profile?.id) {
    await editRow(falcor, app, profile.id, patch)
    return { ...profile, ...patch }
  }
  const data = { user_id: userId, ...patch }
  const id = await createRow(falcor, app, profileType(instance), data)
  return { id, ...data }
}

/** A new channel group's id: short, unique within one profile's list. */
export const newChannelGroupId = (groups = []) => {
  let id
  do { id = `g${Math.random().toString(36).slice(2, 8)}` } while (groups.some(g => g.id === id))
  return id
}

// reading a channel also clears what was addressed to the reader in it (mentions.js)
export const markRead = (falcor, app, memberId, { lastReadId, readCount }) =>
  editRow(falcor, app, memberId, { last_read_id: lastReadId, read_count: readCount, mention_count: 0 })

/** The reader's notification level for one channel, as their own choice (notifications.js). */
export const setNotify = (falcor, app, memberId, level) =>
  editRow(falcor, app, memberId, { notify: level, notify_set: true })

/**
 * Unread, with no query: both numbers are already in rows the mirror holds.
 * This is the whole reason the counters are denormalised onto the channel row.
 */
export function unreadFor(channel, member) {
  const last = +channel?.last_message_id || 0
  const read = +member?.last_read_id || 0
  return {
    unread: last > read,
    count: Math.max(0, (+channel?.message_count || 0) - (+member?.read_count || 0)),
  }
}

// ── direct messages ────────────────────────────────────────────────────────
//
// A DM is a channel (planning/tessera/tasks/current/chat-direct-messages.md): `visibility: 'dm'`, its
// own source and message table, `participants` (sorted user ids, the reader included) and the slug
// `dm-<ids>`, so one set of people always resolves to one channel. Its participants never change;
// adding someone is a new DM. Nobody deletes one; a participant hides it.
//
// PRIVATE, INCLUDING FROM SITE ADMINS, by grants and data alone (auth-reach.md): the DM's source, its
// channel row and its membership rows each carry the participants' grants and
// `reach: { inherit: false, override: false }`. `inherit: false` cuts the env's and the pattern's grants
// (and the site's `*` escape); `override: false` turns off the `<app> Admin` shortcut. Nobody holds
// `edit-source-permissions` on its source. Offered only when the server enforces `reach`
// (`useServerCapabilities().reach`): an older server ignores it and would leave a DM open.

export const DM_REACH = Object.freeze({ inherit: false, override: false })
/** The channel row: read it (`view-page`) and move its counters (`edit-page`, the channel rule's edit). */
export const DM_CHANNEL_VERBS = ['view-page', 'edit-page']
/** A membership row: read it and keep one's read position on it (the member rule asks `view-page` for both). */
export const DM_MEMBER_VERBS = ['view-page']

/** A DM's people as sorted id strings: DMS user ids only (numeric), no repeats. */
export const dmIds = (ids = []) =>
  [...new Set([].concat(ids).filter(x => x != null && /^\d+$/.test(String(x))).map(x => String(+x)))].sort((a, b) => +a - +b)

export const dmSlug = ids => `dm-${dmIds(ids).join('-')}`

const DM_SLUG = /^dm-(\d+(?:-\d+)*)$/
/** The ids a DM slug names, or null for any other slug. */
export const dmIdsFromSlug = slug => {
  const m = DM_SLUG.exec(String(slug || ''))
  if (!m) return null
  const ids = dmIds(m[1].split('-'))
  return ids.join('-') === m[1] ? ids : null
}

export const isDm = c => c?.visibility === 'dm'

/** A DM's participants as id strings: the row's list, else its slug's. */
export const dmParticipants = c => dmIds(Array.isArray(c?.participants) ? c.participants : (dmIdsFromSlug(c?.slug) || []))

/** The DM for exactly these people among `channels`, or null. The oldest wins if two were made at once. */
export const findDm = (channels = [], ids = []) => {
  const slug = dmSlug(ids)
  return channels.filter(c => isDm(c) && c.slug === slug).sort((a, b) => +a.id - +b.id)[0] || null
}

/** The grants a DM's rows carry: each participant holds `verbs`, nothing reaches them from above. */
export const dmGrants = (ids, verbs) => ({
  groups: {},
  users: Object.fromEntries(dmIds(ids).map(id => [id, [...verbs]])),
  reach: { ...DM_REACH },
})

/**
 * What a DM is called for `me`: the other people's names ("Doc Law, kransy"), in name order. A
 * note-to-self is the reader's own name. `nameOf(id)` gives a person's name.
 */
export const dmName = (ids, me, nameOf = id => `user ${id}`) => {
  const others = dmIds(ids).filter(id => id !== String(me))
  if (!others.length) return nameOf(String(me))
  return others.map(nameOf).sort((a, b) => a.localeCompare(b)).join(', ')
}

/**
 * Make a DM: its source (participants only, with `reach`), its view, its channel row, and a
 * membership row for every participant (decision 3: the other side sees it on the first message,
 * so this runs with that message, never on opening a person). Returns the channel row's id.
 *
 * The source is created with the creator as its admin as well — the view is created under it and
 * the env's grants no longer reach it — and ends with the participants' verbs only, in the write that
 * lists the view (createChannel `finalGrants`). It is never readable by anyone else at any point.
 */
export async function createDm(falcor, { app, instance, participants = [], createdBy }) {
  const ids = dmIds([...participants, createdBy])
  if (!ids.length || createdBy == null) throw new Error('chat: a DM needs a signed-in creator')
  const slug = dmSlug(ids)
  const made = await createChannel(falcor, {
    app, instance, slug, visibility: 'dm', createdBy,
    grants: { ...dmGrants(ids, MEMBER_VERBS), users: { ...dmGrants(ids, MEMBER_VERBS).users, [String(createdBy)]: [...ADMIN_VERBS] } },
    finalGrants: dmGrants(ids, MEMBER_VERBS),
    rowGrants: dmGrants(ids, DM_CHANNEL_VERBS),
    extra: { participants: ids.map(Number) },
  })
  if (!made.channelId) throw new Error(`chat: could not create the channel row for ${slug}`)
  const memberGrants = dmGrants(ids, DM_MEMBER_VERBS)
  for (const id of ids) {
    await joinChannel(falcor, { app, instance, channelId: made.channelId, userId: +id, show: true, grants: memberGrants })
  }
  return { ...made, slug, participants: ids }
}
