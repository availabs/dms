import { statusKind } from '../ticketRecord.js'

// The rules behind the `dms qa` commands (./commands.js), as plain functions over plain data, so
// they're tested without a server. Plain Node ESM: it imports only the ticket record.

// ── installs ──

// The site's QA installs, from its pattern rows ({ id, data }).
export function qaInstalls(patternRows = [], parseData = (d) => d) {
  return patternRows
    .map((row) => ({ id: +row.id, ...parseData(row.data) }))
    .filter((p) => p.pattern_type === 'qa')
    .map((p) => ({ id: p.id, name: p.name, base_url: p.base_url, subdomain: p.subdomain, datasets: p.qa?.datasets || {} }))
}

// The install a command works on: the one named by `flag` (row id, name or base URL), or the
// site's only one.
export function pickInstall(installs = [], flag, siteLabel = 'this site') {
  const list = () => installs.map((i) => `${i.id} ${i.name} (/${i.base_url || ''})`).join('; ')
  if (flag != null && flag !== '') {
    const key = `${flag}`.trim().toLowerCase().replace(/^\/+/, '')
    const match = installs.find((i) => `${i.id}` === key || `${i.name || ''}`.toLowerCase() === key || `${i.base_url || ''}`.toLowerCase().replace(/^\/+/, '') === key)
    if (!match) throw new Error(`No Tickets install "${flag}" on ${siteLabel}. Installs: ${list() || 'none'}`)
    return match
  }
  if (!installs.length) throw new Error(`${siteLabel} has no Tickets (qa) install`)
  if (installs.length > 1) throw new Error(`${siteLabel} has ${installs.length} Tickets installs; name one with --install. Installs: ${list()}`)
  return installs[0]
}

// ── the tickets dataset's columns ──

const parseJson = (value) => {
  if (value == null || typeof value === 'object') return value ?? null
  try { return JSON.parse(value) } catch { return null }
}

// The tickets source's columns ({ name, display_name, type, options: [values] }), from its row's
// data. The install writes the ticket record's lists onto them (ticketRecord.js), and an install's
// own fields are columns too (fields.js), so this one list validates every edit.
export function ticketColumns(sourceData) {
  const attributes = parseJson(sourceData?.config)?.attributes || []
  return attributes
    .filter((a) => a?.name)
    .map((a) => ({
      name: a.name,
      display_name: a.display_name || a.name,
      type: a.type || 'text',
      options: Array.isArray(a.options) ? a.options.map((o) => (o && typeof o === 'object' ? o.value : o)).filter((o) => o != null) : null,
    }))
}

// A value typed for a pick list, matched to one of its options regardless of case, with '-' and '_'
// read as spaces: 'resolved' → 'Resolved', 'in-progress' → 'In progress'.
const optionKey = (value) => `${value ?? ''}`.trim().toLowerCase().replace(/[-_\s]+/g, ' ')

export function matchOption(value, options = [], columnName = 'value') {
  const key = optionKey(value)
  const match = options.find((o) => optionKey(o) === key)
  if (match === undefined) throw new Error(`"${value}" isn't a ${columnName}. Use one of: ${options.join(', ')}`)
  return match
}

// ── finding a ticket ──

// A ticket's number as the pages show it: its ticket_id, else its row id (pages/helpers.js tnum).
export const ticketNumber = (row) => (row?.ticket_id != null && row.ticket_id !== '' ? `${row.ticket_id}` : `${row?.id}`)

// The ticket `number` names: the row whose number it is, or with `byRow`, the row with that id.
export function findTicket(rows = [], number, { byRow = false } = {}) {
  const n = `${number}`.trim().replace(/^#/, '')
  if (byRow) {
    const row = rows.find((r) => `${r.id}` === n)
    if (!row) throw new Error(`No ticket row ${n}`)
    return row
  }
  const matches = rows.filter((r) => ticketNumber(r) === n)
  if (matches.length > 1) throw new Error(`#${n} is on ${matches.length} rows (${matches.map((r) => r.id).join(', ')}); name one with --row <id>`)
  if (!matches.length) throw new Error(`No ticket #${n}`)
  return matches[0]
}

// ── editing ──

// The date the ticket page writes: UTC, 'YYYY-MM-DD HH:MM:SS'.
export const stampNow = (now = new Date()) => now.toISOString().slice(0, 19).replace('T', ' ')

export const isClosed = (status) => ['done', 'canceled'].includes(statusKind(status))

// The ticket page's rule for `resolved_date`, as its Status pill applies it (`setDateOnValue`, the
// library's dataWrapper liveEditSaves.js setDateOnValueStamp, over the done and canceled statuses):
// closing stamps the date, moving between two closed statuses keeps the first one, and reopening
// clears it. Returns the patch to add, or null for none.
export function resolvedDatePatch(oldStatus, newStatus, existingDate, now = new Date()) {
  if (!isClosed(newStatus)) return { resolved_date: '' }
  if (isClosed(oldStatus) && existingDate) return null
  return { resolved_date: stampNow(now) }
}

// Columns `set` never writes: the comments thread (`comment` adds to it) and the row's own id.
const NOT_SET = { comments: 'add comments with `dms qa comment`', id: "the row id can't change" }

// The edit `changes` ({ column: value as typed }) makes to `ticket`: each value checked against its
// column (a pick list's value matched to its option), unchanged values dropped, and the status's
// resolved date added. Returns { patch, changes: [{ field, from, to }] }.
export function planTicketEdit({ ticket = {}, columns = [], changes = {}, now = new Date() }) {
  const byName = new Map(columns.map((c) => [c.name, c]))
  const patch = {}
  for (const [field, typed] of Object.entries(changes)) {
    if (NOT_SET[field]) throw new Error(`${field}: ${NOT_SET[field]}`)
    const column = byName.get(field)
    if (!column) throw new Error(`The tickets dataset has no column "${field}"`)
    let value = typed == null ? '' : `${typed}`
    if (column.options?.length && value !== '') value = matchOption(value, column.options, column.display_name)
    if ((column.type === 'number' || column.type === 'integer') && value !== '' && !Number.isFinite(+value)) {
      throw new Error(`${column.display_name} takes a number, not "${typed}"`)
    }
    if (`${ticket[field] ?? ''}` !== value) patch[field] = value
  }
  if ('status' in patch) Object.assign(patch, resolvedDatePatch(ticket.status, patch.status, ticket.resolved_date, now) || {})
  for (const [field, value] of Object.entries(patch)) if (`${ticket[field] ?? ''}` === value) delete patch[field]
  return {
    patch,
    changes: Object.entries(patch).map(([field, to]) => ({ field, from: ticket[field] ?? '', to })),
  }
}

// ── comments ──

// A ticket's comments as the Comments thread reads them (the comment_thread column type): a JSON
// array of { author, date, text }, or older plain text with comments joined by ' · '.
export function parseComments(value) {
  if (value == null || value === '') return []
  const parsed = typeof value === 'string' && /^\s*\[/.test(value) ? parseJson(value) : value
  if (Array.isArray(parsed)) return parsed.filter(Boolean).map((c) => (typeof c === 'object' ? c : { author: '', date: '', text: `${c}` }))
  return `${value}`.split(' · ').map((t) => t.trim()).filter(Boolean).map((text) => ({ author: '', date: '', text }))
}

// The comments value with one more comment, as the JSON array the thread reads.
export function appendComment(value, { author = '', text, now = new Date() }) {
  if (!`${text ?? ''}`.trim()) throw new Error('A comment needs some text')
  return JSON.stringify([...parseComments(value), { author, date: now.toISOString().slice(0, 19) + 'Z', text: `${text}` }])
}

// The signed-in email in a DMS auth token (a JWT), read without checking it: the server checks
// the token on every request; this only names a comment's author.
export function tokenEmail(token) {
  try {
    return JSON.parse(Buffer.from(`${token}`.split('.')[1], 'base64url').toString()).email || ''
  } catch {
    return ''
  }
}

// How writes are marked in the change history: the server keeps 'cli' and 'agent' from a client
// and reads anything else as 'ui', so a typo is refused here rather than recorded as a browser edit.
export const VIA_VALUES = ['cli', 'agent']
export function checkVia(via) {
  const value = `${via || 'cli'}`.trim().toLowerCase()
  if (!VIA_VALUES.includes(value)) throw new Error(`--via takes ${VIA_VALUES.join(' or ')}, not "${via}"`)
  return value
}

// ── output ──

// The values JSON columns hold as text (env, labels, comments), parsed for reading.
const JSON_COLUMNS = ['env', 'labels']

// One ticket for `dms qa ticket`: its number, row id and every column with a value, in the
// dataset's column order, then its comments and change history.
export function ticketDetail(row, columns = [], history = []) {
  const fields = {}
  for (const { name } of columns) {
    const value = row[name]
    if (value == null || value === '' || name === 'comments') continue
    fields[name] = JSON_COLUMNS.includes(name) ? parseJson(value) ?? value : value
  }
  return {
    number: ticketNumber(row),
    row_id: +row.id,
    ...fields,
    comments: parseComments(row.comments),
    history: [...history]
      .sort((a, b) => `${a.at || ''}`.localeCompare(`${b.at || ''}`))
      .map(({ at, field, old_value, new_value, user_email, via, op }) => ({ at, field, from: old_value ?? '', to: new_value ?? '', by: user_email || '', via: via || '', op: op || '' })),
  }
}

// The columns `dms qa tickets` lists.
export const LIST_COLUMNS = ['ticket_id', 'title', 'status', 'severity', 'priority', 'category', 'assignee', 'surface', 'page_name', 'opened', 'reporter_name', 'reporter']

// `dms qa tickets`: open tickets by default (`all` for every one), or those of the `statuses`
// given; optionally one covered site's. Newest number first.
export function listTickets(rows = [], { statuses = [], all = false, surface } = {}) {
  const wanted = statuses.map(optionKey)
  return rows
    .filter((r) => (statuses.length ? wanted.includes(optionKey(r.status)) : all || !isClosed(r.status)))
    .filter((r) => !surface || `${r.surface || ''}`.toLowerCase() === `${surface}`.toLowerCase())
    .map((r) => ({
      number: ticketNumber(r),
      row_id: +r.id,
      title: r.title || '',
      status: r.status || '',
      severity: r.severity || '',
      priority: r.priority || '',
      category: r.category || '',
      assignee: r.assignee || '',
      site: r.surface || '',
      page: r.page_name || '',
      opened: r.opened || '',
      reporter: r.reporter_name || r.reporter || '',
    }))
    .sort((a, b) => (+b.number || 0) - (+a.number || 0))
}

// A summary line per listed ticket.
export const ticketLine = (t) => [`#${t.number}`, t.status || '—', t.severity || '—', t.title, t.page ? `(${t.site ? `${t.site} › ` : ''}${t.page})` : ''].filter(Boolean).join('  ')
