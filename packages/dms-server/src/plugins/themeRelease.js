'use strict';
/**
 * Theme drafts and the declarative release builder (agent-themes-from-chat.md, P3; decisions D1–D4).
 *
 * A theme draft is a row, `{site instance}|theme_draft`, written over the ordinary row API by whoever holds
 * `manage-themes` on the site row (the `theme_draft` rule in the formats, the same as a theme row's):
 *
 *   data = { name, theme, files: { "<path>": { content (base64), mime, size, sha256 } } }
 *
 *   name    the theme's name: lowercase letters, digits and underscores (also the plugin's name)
 *   theme   the theme object (layout, topnav, button, fonts, …): JSON only, class strings as values
 *   files   fonts and images the theme uses, base64. The theme refers to one as "./<path>"
 *           (e.g. a font face's source "./fonts/inter.woff2"); the release resolves it to the file's URL
 *
 * Publishing builds a plugin release from the draft with no bundler and no code from the draft (D1): the client
 * entry is generated here and the theme goes into it only through JSON.stringify; `classes.txt` (every class string,
 * for the per-site CSS) and `index.json` (every file with its size and sha512, as `dms plugin pack` writes it) are
 * written here too. The release goes straight into the local plugin store (D2: built here, so no download and no
 * signature). A version is never overwritten (D3).
 *
 * Nothing here judges the caller: themeRoutes.js does.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NAME = /^[a-z][a-z0-9_]{1,47}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const DRAFT_KIND = 'theme_draft';

const LIMITS = {
  themeBytes: 1024 * 1024,        // the theme object, as JSON
  fileBytes: 1024 * 1024,         // one font or image
  filesBytes: 4 * 1024 * 1024,    // all of them
  files: 40,
  depth: 24,
  stringChars: 8000,
};

// What a draft may carry, by extension: fonts and images. An SVG only when it is a plain drawing (no script, no
// event handlers, nothing loaded from elsewhere: file_intake/fileTypes.js svgProblems), since a release file is
// served from the site's own origin; it is also served with a sandboxing policy (routes.js). No CSS, no JS.
const svgRule = () => require('../file_intake/fileTypes');
const FILE_TYPES = {
  woff2: { mime: 'font/woff2', magic: (b) => b.subarray(0, 4).toString('latin1') === 'wOF2' },
  woff: { mime: 'font/woff', magic: (b) => b.subarray(0, 4).toString('latin1') === 'wOFF' },
  ttf: { mime: 'font/ttf', magic: (b) => b.readUInt32BE(0) === 0x00010000 || b.subarray(0, 4).toString('latin1') === 'true' },
  otf: { mime: 'font/otf', magic: (b) => b.subarray(0, 4).toString('latin1') === 'OTTO' },
  png: { mime: 'image/png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  gif: { mime: 'image/gif', magic: (b) => /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1')) },
  webp: { mime: 'image/webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  avif: { mime: 'image/avif', magic: (b) => b.subarray(4, 12).toString('latin1') === 'ftypavif' },
  svg: { mime: 'image/svg+xml', magic: (b) => svgRule().looksLikeSvg(b) },
};
const FONT_EXT = new Set(['woff2', 'woff', 'ttf', 'otf']);
const extOf = (p) => (/\.([A-Za-z0-9]+)$/.exec(p || '')?.[1] || '').toLowerCase();

// Stylesheets a font entry may load: font services only (a stylesheet from anywhere could read the page by selector)
const FONT_CSS_HOSTS = ['fonts.googleapis.com', 'fonts.bunny.net'];
const FONT_FILE_HOSTS = ['fonts.gstatic.com', 'fonts.bunny.net'];

// Text that has no place in a theme: markup, script URLs, documents in data URLs, old IE CSS script.
const FORBIDDEN_TEXT = [
  [/</, 'contains "<"'],
  [/javascript\s*:/i, 'contains a javascript: URL'],
  [/vbscript\s*:/i, 'contains a vbscript: URL'],
  [/data\s*:\s*(text|application)\//i, 'contains a data: URL that is not an image'],
  [/expression\s*\(/i, 'contains a CSS expression()'],
];
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/** A draft file path: relative, '/'-separated, no '.' or '..' part, no '\\', '%' or control character, ≤ 200 chars. */
function normalizeFilePath(raw) {
  if (typeof raw !== 'string') return null;
  const p = raw.trim().replace(/^\.\//, '');
  if (!p || p.length > 200 || p.startsWith('/')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\%?#]/.test(p)) return null;
  const parts = p.split('/');
  if (parts.some(s => !s || s === '.' || s === '..' || s.startsWith('.'))) return null;
  return parts.join('/');
}

const parseJson = (v) => { if (v == null) return null; if (typeof v === 'string') { try { return JSON.parse(v); } catch { return undefined; } } return v; };

/**
 * Checks a draft. Returns { problems, warnings, refs, classes }:
 *   problems   what must change before it is saved or published
 *   warnings   what is probably a mistake
 *   refs       the "./<path>" references the theme makes
 *   classes    every whitespace-separated token in the theme's strings (what classes.txt lists)
 * `publish`: a reference to a file the draft doesn't have is a problem (else a warning: the file may come next).
 */
function checkDraft(draft, { publish = false } = {}) {
  const problems = [];
  const warnings = [];
  const refs = new Set();
  const classes = new Set();
  if (!isPlainObject(draft)) return { problems: ['The draft is not an object.'], warnings, refs: [], classes: [] };

  const name = draft.name;
  if (typeof name !== 'string' || !NAME.test(name)) problems.push(`name "${name ?? ''}": 2–48 lowercase letters, digits and underscores, starting with a letter.`);

  // ---- files ----
  const files = draft.files == null ? {} : parseJson(draft.files);
  const filePaths = new Set();
  if (!isPlainObject(files)) problems.push('files: an object of "<path>": { content (base64) }.');
  else {
    const entries = Object.entries(files);
    if (entries.length > LIMITS.files) problems.push(`files: ${entries.length} files; at most ${LIMITS.files}.`);
    let total = 0;
    for (const [raw, f] of entries) {
      const p = normalizeFilePath(raw);
      if (!p || p !== raw) { problems.push(`files: "${raw}" isn't a file path (relative, no "..", no leading "." or "/").`); continue; }
      const type = FILE_TYPES[extOf(p)];
      if (!type) { problems.push(`files: ${p}: only fonts (woff2, woff, ttf, otf) and images (png, jpg, gif, webp, avif, svg).`); continue; }
      if (!isPlainObject(f) || typeof f.content !== 'string') { problems.push(`files: ${p}: { content: "<base64>" }.`); continue; }
      const b64 = f.content.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) { problems.push(`files: ${p}: content is not base64.`); continue; }
      const bytes = Buffer.from(b64, 'base64');
      if (!bytes.length) { problems.push(`files: ${p} is empty.`); continue; }
      if (bytes.length > LIMITS.fileBytes) problems.push(`files: ${p} is ${bytes.length} bytes; at most ${LIMITS.fileBytes}.`);
      if (bytes.length < 12 || !type.magic(bytes)) problems.push(`files: ${p} isn't a ${extOf(p)} file.`);
      else if (extOf(p) === 'svg') {
        const why = svgRule().svgProblems(bytes);
        if (why.length) problems.push(`files: ${p}: an SVG must be a plain drawing, but ${why.slice(0, 4).join('; ')}.`);
      }
      total += bytes.length;
      filePaths.add(p);
    }
    if (total > LIMITS.filesBytes) problems.push(`files: ${total} bytes in all; at most ${LIMITS.filesBytes}.`);
  }

  // ---- the theme ----
  const theme = parseJson(draft.theme);
  if (theme === undefined) problems.push('theme: not valid JSON.');
  else if (!isPlainObject(theme)) problems.push('theme: an object (layout, topnav, button, fonts, …).');
  else {
    let bytes = 0;
    try { bytes = Buffer.byteLength(JSON.stringify(theme)); } catch (e) { problems.push(`theme: ${e.message}`); }
    if (bytes > LIMITS.themeBytes) problems.push(`theme: ${bytes} bytes as JSON; at most ${LIMITS.themeBytes}.`);
    if (!Object.keys(theme).length) warnings.push('theme: empty; the site will look like the default theme.');
    const reported = new Set();
    const report = (msg) => { if (!reported.has(msg) && reported.size < 50) { reported.add(msg); problems.push(msg); } };
    const walk = (v, at, depth) => {
      if (depth > LIMITS.depth) return report(`theme.${at}: nested more than ${LIMITS.depth} deep.`);
      if (typeof v === 'string') {
        if (v.length > LIMITS.stringChars) report(`theme.${at}: ${v.length} characters; at most ${LIMITS.stringChars}.`);
        for (const [re, why] of FORBIDDEN_TEXT) if (re.test(v)) report(`theme.${at} ${why}.`);
        if (v.startsWith('./')) {
          refs.add(v);
          const p = normalizeFilePath(v);
          if (!p) report(`theme.${at}: "${v}" isn't a file path.`);
          else if (!filePaths.has(p)) (publish ? report : (m) => warnings.push(m))(`theme.${at}: "${v}" names a file the draft doesn't have.`);
        } else {
          for (const token of v.split(/\s+/)) if (token) classes.add(token);
        }
        return;
      }
      if (v === null || typeof v === 'boolean') return;
      if (typeof v === 'number') { if (!Number.isFinite(v)) report(`theme.${at}: not a finite number.`); return; }
      if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${at}[${i}]`, depth + 1)); return; }
      if (isPlainObject(v)) {
        for (const [k, x] of Object.entries(v)) {
          if (FORBIDDEN_KEYS.has(k)) { report(`theme.${at ? `${at}.` : ''}${k}: not allowed as a key.`); continue; }
          for (const [re, why] of FORBIDDEN_TEXT) if (re.test(k)) report(`theme key "${k}" ${why}.`);
          walk(x, at ? `${at}.${k}` : k, depth + 1);
        }
        return;
      }
      report(`theme.${at}: ${typeof v} is not JSON.`);
    };
    walk(theme, '', 0);
    for (const p of checkFonts(theme.fonts, filePaths, publish)) problems.push(p.problem ? p.problem : p);
    for (const w of fontWarnings(theme.fonts)) warnings.push(w);
  }
  return { problems, warnings, refs: [...refs].sort(), classes: [...classes].sort() };
}

// The `fonts` list (ui/useTheme.js loadThemeFonts): google and css stylesheets from font services, faces from the
// draft's files or a font service. `tailwind` blocks are refused: the per-site CSS doesn't compile them for
// visitors, so their tokens would style nothing (use arbitrary values: font-['Inter'], bg-[#0b3d5c]).
function checkFonts(fonts, filePaths) {
  const out = [];
  if (fonts === undefined) return out;
  if (!Array.isArray(fonts)) return ['theme.fonts: a list.'];
  const httpsOn = (url, hosts) => { try { const u = new URL(url); return u.protocol === 'https:' && hosts.includes(u.hostname); } catch { return false; } };
  fonts.forEach((f, i) => {
    const at = `theme.fonts[${i}]`;
    if (!isPlainObject(f)) return out.push(`${at}: an object with a type.`);
    if (f.type === 'google' || f.type === 'css') {
      if (!httpsOn(f.href, FONT_CSS_HOSTS)) out.push(`${at}.href: an https URL on ${FONT_CSS_HOSTS.join(' or ')}.`);
    } else if (f.type === 'face') {
      if (typeof f.family !== 'string' || !/^[A-Za-z0-9 _-]{1,64}$/.test(f.family)) out.push(`${at}.family: letters, digits, spaces, "-" and "_".`);
      if (f.weight !== undefined && !/^(\d{3}( \d{3})?|normal|bold)$/.test(String(f.weight))) out.push(`${at}.weight: 400, "100 900", normal or bold.`);
      if (f.style !== undefined && !['normal', 'italic', 'oblique'].includes(f.style)) out.push(`${at}.style: normal, italic or oblique.`);
      if (f.display !== undefined && !['auto', 'block', 'swap', 'fallback', 'optional'].includes(f.display)) out.push(`${at}.display: auto, block, swap, fallback or optional.`);
      if (f.id !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(String(f.id))) out.push(`${at}.id: letters, digits, "-" and "_".`);
      const sources = Array.isArray(f.sources) ? f.sources : (f.src ? [{ url: f.src, format: f.format }] : []);
      if (!sources.length) out.push(`${at}.sources: at least one { url, format }.`);
      sources.forEach((s, j) => {
        const url = s && s.url;
        if (typeof url === 'string' && url.startsWith('./')) {
          const p = normalizeFilePath(url);
          if (p && !FONT_EXT.has(extOf(p))) out.push(`${at}.sources[${j}].url: a font file (woff2, woff, ttf, otf).`);
        } else if (!httpsOn(url, FONT_FILE_HOSTS)) {
          out.push(`${at}.sources[${j}].url: "./<path>" of a draft file, or https on ${FONT_FILE_HOSTS.join(' or ')}.`);
        }
        if (s && s.format !== undefined && !['woff2', 'woff', 'truetype', 'opentype'].includes(s.format)) out.push(`${at}.sources[${j}].format: woff2, woff, truetype or opentype.`);
      });
    } else if (f.type === 'tailwind') {
      out.push(`${at}: "tailwind" blocks aren't compiled for visitors. Use arbitrary values instead: font-['Inter'], bg-[#0b3d5c].`);
    } else {
      out.push(`${at}.type: google, css or face.`);
    }
  });
  return out;
}

function fontWarnings(fonts) {
  if (!Array.isArray(fonts)) return [];
  return fonts.some(f => f && f.type === 'face') && !fonts.some(f => f && f.type === 'face' && f.display)
    ? ['theme.fonts: no face sets display; "swap" shows text while the font loads.'] : [];
}

// ---- the release ----

const sha512 = (b) => crypto.createHash('sha512').update(b).digest('hex');

/** A JS string literal for `s`: JSON.stringify, and nothing in it that could end a script element or a line. */
function jsString(s) {
  return JSON.stringify(String(s)).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * The client (and server render) entry. Its only inputs are four strings, each through jsString: the name, the
 * version, the theme as JSON text and the file list as JSON text. The page parses them; nothing in the draft is
 * ever code. A "./<path>" string naming a release file becomes that file's URL: beside the entry in the browser,
 * the server's own path in the server render.
 */
function clientEntry({ name, version, theme, files }) {
  return [
    '// Generated by dms-server from a theme draft: data only (agent-themes-from-chat.md, D1).',
    `const NAME = ${jsString(name)};`,
    `const VERSION = ${jsString(version)};`,
    `const THEME = ${jsString(JSON.stringify(theme))};`,
    `const FILES = new Set(JSON.parse(${jsString(JSON.stringify(files))}));`,
    // server render: the store folder (file:), served at this path; browser: a path on the page's own origin (as the
    // server rendered it), else the API host's full URL
    'const HERE = new URL("./", import.meta.url);',
    'const BASE = HERE.protocol === "file:" ? "/_dms/plugins/" + NAME + "/" + VERSION + "/"',
    '  : typeof location !== "undefined" && location.origin === HERE.origin ? HERE.pathname : HERE.href;',
    'const resolve = (v) => {',
    '  if (typeof v === "string") return v.startsWith("./") && FILES.has("files/" + v.slice(2)) ? BASE + "files/" + v.slice(2) : v;',
    '  if (Array.isArray(v)) return v.map(resolve);',
    '  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = resolve(v[k]); return o; }',
    '  return v;',
    '};',
    'export default {',
    '  name: NAME, version: VERSION, api: "^1.0", activation: "opt-in",',
    '  register(host) { host.registerThemes({ [NAME]: async () => resolve(JSON.parse(THEME)) }); },',
    '};',
    '',
  ].join('\n');
}

/**
 * The release of a draft, in memory: { index, files: Map(path -> Buffer), classes }. Throws when the draft has
 * problems (checkDraft with publish: true).
 */
function buildRelease(draft, version) {
  if (!VERSION.test(version || '')) throw new Error(`version "${version}" is not x.y.z`);
  const { problems, classes } = checkDraft(draft, { publish: true });
  if (problems.length) throw Object.assign(new Error(`The draft has problems: ${problems.join(' ')}`), { status: 400, problems });
  const theme = parseJson(draft.theme);
  const draftFiles = parseJson(draft.files) || {};
  const out = new Map();
  const listed = Object.keys(draftFiles).sort().map(p => `files/${p}`);
  for (const p of Object.keys(draftFiles).sort()) out.set(`files/${p}`, Buffer.from(draftFiles[p].content.replace(/\s+/g, ''), 'base64'));
  out.set('theme.mjs', Buffer.from(clientEntry({ name: draft.name, version, theme, files: listed })));
  out.set('theme.json', Buffer.from(JSON.stringify(theme, null, 2) + '\n'));
  out.set('classes.txt', Buffer.from(classes.join('\n') + '\n'));
  const index = {
    name: draft.name,
    version,
    api: '^1.0',
    activation: 'opt-in',
    contributes: { themes: [draft.name] },
    entries: { client: 'theme.mjs', ssr: 'theme.mjs', classes: 'classes.txt' },
    permissions: {},
    // built by this server from a theme draft: theme JSON, fonts and images, no code of the draft's (D1)
    declarative: 'theme',
    files: [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([p, b]) => ({ path: p, size: b.length, sha512: sha512(b) })),
  };
  const bad = require('./index').validateManifest(index, { release: true });
  if (bad.length) throw new Error(`The built release is not valid: ${bad.join('; ')}`);
  return { index, files: out, classes };
}

// ---- the store ----

const markerOf = (dir, name, version) => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, name, version, '.dms-release.json'), 'utf8')); } catch { return null; }
};

const cmpVersion = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

/**
 * Who a plugin name belongs to in the store: { versions, app } — `app` the site whose drafts built every version,
 * `other: true` when some version was installed another way (a release by URL, or another site's theme).
 */
function nameOwner(name, dir) {
  const versions = [];
  let app = null, other = false;
  let entries = [];
  try { entries = fs.readdirSync(path.join(dir, name), { withFileTypes: true }); } catch { return { versions, app, other }; }
  for (const e of entries) {
    if (!e.isDirectory() || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(e.name)) continue;
    const m = markerOf(dir, name, e.name);
    if (!m) continue;
    versions.push(e.name);
    const from = m.builtFrom;
    if (!from || from.kind !== DRAFT_KIND) other = true;
    else if (app && app !== from.app) other = true;
    else app = from.app;
  }
  return { versions: versions.sort(cmpVersion), app, other };
}

/** The version a publish makes when none is asked for: 1.0.0, then the latest's minor + 1. */
function nextVersion(versions) {
  const plain = versions.filter(v => VERSION.test(v)).sort(cmpVersion);
  if (!plain.length) return '1.0.0';
  const [ma, mi] = plain[plain.length - 1].split('.').map(Number);
  return `${ma}.${mi + 1}.0`;
}

const publishing = new Set();   // plugin names with a publish running in this process

/**
 * Builds `draft` and writes it into the plugin store as a new version. Refused (409) when the name is another's
 * (installed another way, or built from another site's drafts) or the version exists (versions are immutable).
 * @returns {{ name, version, files, classes, index }}
 */
function publishDraft({ draft, draftId, app, user, version, dir }) {
  const name = draft && draft.name;
  if (typeof name !== 'string' || !NAME.test(name)) throw Object.assign(new Error(`name "${name ?? ''}": lowercase letters, digits and underscores.`), { status: 400 });
  if (publishing.has(name)) throw Object.assign(new Error(`${name}: another publish is running.`), { status: 409 });
  publishing.add(name);
  try {
    const owner = nameOwner(name, dir);
    if (owner.other || (owner.app && owner.app !== app)) {
      throw Object.assign(new Error(`The name ${name} is taken on this server. Rename the draft.`), { status: 409 });
    }
    const v = version || nextVersion(owner.versions);
    if (!VERSION.test(v)) throw Object.assign(new Error(`version "${v}" is not x.y.z.`), { status: 400 });
    if (fs.existsSync(path.join(dir, name, v))) throw Object.assign(new Error(`${name} ${v} exists; versions don't change. Publish another version.`), { status: 409 });
    const built = buildRelease(draft, v);
    const indexBytes = Buffer.from(JSON.stringify(built.index, null, 2) + '\n');
    fs.mkdirSync(path.join(dir, name), { recursive: true });
    const tmp = fs.mkdtempSync(path.join(dir, name, `.${v}-`));
    try {
      for (const [p, b] of built.files) {
        const out = path.join(tmp, ...p.split('/'));
        if (!out.startsWith(tmp + path.sep)) throw new Error(`${p}: not inside the release`);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, b);
      }
      fs.writeFileSync(path.join(tmp, 'index.json'), indexBytes);
      fs.writeFileSync(path.join(tmp, '.dms-release.json'), JSON.stringify({
        builtFrom: { kind: DRAFT_KIND, app, draftId: draftId == null ? null : String(draftId) },
        by: user ? (user.email || String(user.id || '')) : null,
        indexSha256: crypto.createHash('sha256').update(indexBytes).digest('hex'),
        builtAt: new Date().toISOString(),
      }));
      // a rename onto an existing folder fails, so a version written meanwhile is never replaced
      fs.renameSync(tmp, path.join(dir, name, v));
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
    return { name, version: v, files: built.index.files.length, classes: built.classes.length, index: built.index };
  } finally {
    publishing.delete(name);
  }
}

/** The theme plugins a site's drafts built: [{ name, versions, current }]. */
function releasesOf(app, dir) {
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && /^[a-z][a-z0-9_]*$/.test(e.name)).map(e => e.name); } catch { return []; }
  const store = require('./store');
  return names.map(name => ({ name, ...nameOwner(name, dir) }))
    .filter(o => o.app === app && !o.other && o.versions.length)
    .map(o => ({ name: o.name, versions: o.versions, current: store.currentVersion(o.name, dir) }));
}

/**
 * The write check for `theme_draft` rows (routes/dms/write-checks.js): a draft that checkDraft finds problems in is
 * refused (400), so nothing the release builder would refuse, and nothing a preview should not apply, is stored.
 * A name is unique among the site's drafts. `findByName(app, type, name)` → a row or null.
 */
function draftWriteCheck(findByName) {
  const refuse = (message) => Object.assign(new Error(message), { status: 400 });
  return {
    keys: ['name', 'theme', 'files'],
    async check({ op, app, type, data, stored }) {
      const merged = { ...(stored || {}), ...data };
      const { problems } = checkDraft(merged);
      if (problems.length) throw refuse(`theme_draft: ${problems.slice(0, 8).join(' ')}${problems.length > 8 ? ` (and ${problems.length - 8} more)` : ''}`);
      const nameChanged = op === 'create' || (stored && stored.name !== merged.name);
      if (nameChanged && findByName) {
        const other = await findByName(app, type, merged.name);
        if (other) throw refuse(`theme_draft: a draft named ${merged.name} exists (row ${other.id}).`);
      }
      return data;
    },
  };
}

module.exports = {
  DRAFT_KIND, LIMITS, FILE_TYPES, checkDraft, buildRelease, clientEntry, jsString, publishDraft, nextVersion, nameOwner,
  releasesOf, draftWriteCheck, normalizeFilePath,
};
