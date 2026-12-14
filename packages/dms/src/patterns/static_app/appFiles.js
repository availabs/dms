// A static app's files and manifest: the pure rules, shared by the host page (the manifest), the dms CLI
// (`dms app push / pull`) and the tests. Plain ESM, no React: the CLI imports it in Node.
//
// THE ROW CONTRACT (static-app-pattern.md, "Decisions (2026-12-14)"). The MCP server, the CLI and the
// admin all write these rows through the ordinary row API; the server judges them and its write check
// (dms-server src/app_content) completes and checks them.
//
//   {instance}|file    data = { path, content, encoding: 'utf8' | 'base64', mime, size, sha256 }
//                      one row per path. `path` is relative ('index.html', 'js/app.js'): no leading '/',
//                      no '.' or '..' segment, no '\', no control characters. `size` (bytes) and `sha256`
//                      (hex, of the decoded bytes) are recomputed by the server on every write; `mime` is
//                      kept when it is a plain type/subtype, else derived from the extension, and unknown
//                      extensions are application/octet-stream.
//   {instance}|record  data = { kind, owner_user_id?, ...fields }: the app's own data, read and written
//                      only through the bridge, and only for kinds its manifest lists.
//
// The manifest is the file `dms-app.json`: { name, entry: 'index.html', kinds: ['character', ...] }.
//
// dms-server keeps a CommonJS copy of normalizeAppPath / mimeFor (it cannot import this package);
// tests/test-app-content.js checks that the two agree.

export const MANIFEST_PATH = 'dms-app.json'
export const DEFAULT_ENTRY = 'index.html'
export const MAX_FILE_BYTES = 10 * 1024 * 1024

// a kind name: what `dms.rows(kind)` takes and what the manifest lists
export const KIND_PATTERN = /^[a-z][a-z0-9_]{0,63}$/

const MIME_BY_EXT = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', csv: 'text/csv; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm',
  wasm: 'application/wasm', pdf: 'application/pdf',
}
// what a file is stored as when nothing says otherwise: text for these, base64 for the rest
const TEXT_EXT = new Set(['html', 'htm', 'js', 'mjs', 'css', 'json', 'webmanifest', 'txt', 'md', 'csv', 'svg'])

export const OCTET_STREAM = 'application/octet-stream'
const MIME_SHAPE = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*(; ?charset=[a-z0-9_-]+)?$/i

/**
 * The stored form of a file path, or null when it is not one: relative, '/'-separated, no empty, '.' or
 * '..' segment, no backslash, no control character or '%', at most 512 characters.
 * A trailing '/' names the folder's index.html.
 */
export function normalizeAppPath(raw) {
  if (typeof raw !== 'string') return null
  let p = raw.trim()
  if (p.endsWith('/')) p += DEFAULT_ENTRY
  if (!p || p.length > 512 || p.startsWith('/')) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\%]/.test(p)) return null
  const parts = p.split('/')
  if (parts.some(s => !s || s === '.' || s === '..')) return null
  return parts.join('/')
}

const extOf = (path) => { const m = /\.([A-Za-z0-9]+)$/.exec(path || ''); return m ? m[1].toLowerCase() : '' }

/** The content type a file is served with: its stored `mime` when well formed, else by extension. */
export function mimeFor(path, stored) {
  if (typeof stored === 'string' && MIME_SHAPE.test(stored.trim())) return stored.trim()
  return MIME_BY_EXT[extOf(path)] || OCTET_STREAM
}

/** Whether a file at `path` is stored as utf8 text (else base64). */
export const isTextPath = (path) => TEXT_EXT.has(extOf(path))

/**
 * The manifest from its file row's data (`{ content, encoding }`), or `{ problem }`.
 * `kinds` may be names or `{ name }` objects; each must match KIND_PATTERN.
 */
export function parseManifest(fileData) {
  if (!fileData || typeof fileData.content !== 'string') return { problem: `This app has no ${MANIFEST_PATH}.` }
  let text = fileData.content
  if (fileData.encoding === 'base64') {
    try { text = typeof atob === 'function' ? decodeURIComponent(escape(atob(text))) : Buffer.from(text, 'base64').toString('utf8') }
    catch { return { problem: `${MANIFEST_PATH} can't be read.` } }
  }
  let m
  try { m = JSON.parse(text) } catch { return { problem: `${MANIFEST_PATH} isn't valid JSON.` } }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { problem: `${MANIFEST_PATH} must be a JSON object.` }
  const entry = normalizeAppPath(m.entry || DEFAULT_ENTRY)
  if (!entry) return { problem: `${MANIFEST_PATH}: "entry" must be a file path in the app.` }
  const kinds = []
  for (const k of Array.isArray(m.kinds) ? m.kinds : []) {
    const name = typeof k === 'string' ? k : k && typeof k === 'object' ? k.name : null
    if (typeof name !== 'string' || !KIND_PATTERN.test(name)) return { problem: `${MANIFEST_PATH}: kind ${JSON.stringify(name)} isn't a kind name (lowercase letters, digits, underscores).` }
    if (!kinds.includes(name)) kinds.push(name)
  }
  return { manifest: { name: typeof m.name === 'string' ? m.name : '', entry, kinds } }
}

/**
 * A list route's `filter.options` for rows whose `data[key]` equals `value` exactly. Written as
 * `gte` + `lte` rather than `filter: { key: [value] }` because the array form never matches on SQLite (the
 * value list reaches `IN (…)` as one JSON string; dms-server routes/dms/utils.js handleFiltersType). `key` is
 * one of this module's own field names, never input.
 */
export function whereDataEquals(key, value) {
  const col = `data->>'${key}'`
  return JSON.stringify({ gte: { [col]: value }, lte: { [col]: value } })
}
