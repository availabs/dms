/**
 * Reads and writes of a site's rows through the ordinary row API (POST /graph), as the signed-in user.
 * The server judges every call; a refusal comes back as an error naming the missing permission.
 *
 * static_app rows follow the contract in dms planning/tasks/current/static-app-pattern.md, "Decisions
 * (2026-12-14)", and packages/dms/src/patterns/static_app/appFiles.js:
 *   {instance}|file    data = { path, content, encoding: 'utf8' | 'base64', mime, size, sha256 }
 *   {instance}|record  data = { kind, owner_user_id?, ...fields }
 */
import crypto from 'crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, resolve, sep } from 'path';
import { makeClient, fetchAll, fetchByIds, parseData } from '@availabs/dms-cli/src/utils/data.js';
import { siteTypeFor } from '@availabs/dms-cli/src/utils/types.js';
import { getInstance, nameToSlug } from '@availabs/dms/src/utils/type-utils.js';

// The file rules (appFiles.js) when the installed @availabs/dms has them; the same rules otherwise.
let appFiles;
async function files() {
  if (appFiles) return appFiles;
  try {
    appFiles = await import('@availabs/dms/src/patterns/static_app/appFiles.js');
  } catch {
    const TEXT = new Set(['html', 'htm', 'js', 'mjs', 'css', 'json', 'webmanifest', 'txt', 'md', 'csv', 'svg']);
    const ext = (p) => (/\.([A-Za-z0-9]+)$/.exec(p || '')?.[1] || '').toLowerCase();
    appFiles = {
      MANIFEST_PATH: 'dms-app.json',
      DEFAULT_ENTRY: 'index.html',
      normalizeAppPath: (raw) => {
        if (typeof raw !== 'string') return null;
        let p = raw.trim();
        if (p.endsWith('/')) p += 'index.html';
        // eslint-disable-next-line no-control-regex
        if (!p || p.length > 512 || p.startsWith('/') || /[\u0000-\u001f\u007f\\%]/.test(p)) return null;
        const parts = p.split('/');
        return parts.some((s) => !s || s === '.' || s === '..') ? null : parts.join('/');
      },
      isTextPath: (p) => TEXT.has(ext(p)),
      mimeFor: (p, stored) => stored || ({ html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png' })[ext(p)] || 'application/octet-stream',
    };
  }
  return appFiles;
}

const ROW_ATTRS = ['id', 'app', 'type', 'data', 'created_at', 'updated_at', 'created_by'];

/** Every row of `appType` ({app}+{type}), in pages. */
async function allRows(falcor, appType, attrs = ROW_ATTRS) {
  const out = [];
  for (let offset = 0; ; offset += 200) {
    const { items, total } = await fetchAll(falcor, appType, attrs, { limit: 200, offset });
    out.push(...items);
    if (!items.length || out.length >= total) break;
  }
  // rows the user may not read come back as placeholders with no content
  return out.filter((r) => r && r.id !== 'no-access' && r.data != null);
}

/** The site row and its pattern rows. */
export async function siteAndPatterns(config) {
  const falcor = makeClient(config);
  const { items } = await fetchAll(falcor, `${config.app}+${siteTypeFor(config.type)}`, ['id', 'type', 'data'], { limit: 1 });
  if (!items.length) throw new Error(`No site ${config.app}+${siteTypeFor(config.type)} at ${config.host}.`);
  const site = { ...items[0], data: parseData(items[0].data) };
  const ids = (site.data.patterns || []).map((r) => (typeof r === 'object' ? r.id : r)).filter(Boolean);
  const patterns = (await fetchByIds(falcor, config.app, ids, ['id', 'type', 'data']))
    .map((p) => ({ ...p, data: parseData(p.data) }))
    .filter((p) => p.type);
  return { site, patterns };
}

export const describePattern = (p) => ({
  id: +p.id,
  name: p.data.name,
  instance: getInstance(p.type),
  pattern_type: p.data.pattern_type,
  base_url: p.data.base_url,
  subdomain: p.data.subdomain || '*',
});

/** The static_app pattern named (by name, instance slug or id); the only one when none is named. */
export async function findStaticApp(config, name) {
  const { patterns } = await siteAndPatterns(config);
  const apps = patterns.filter((p) => p.data.pattern_type === 'static_app');
  if (!apps.length) throw new Error('This site has no static_app pattern. static_app_create adds one.');
  if (name == null || name === '') {
    if (apps.length === 1) return apps[0];
    throw new Error(`Name the app: ${apps.map((p) => p.data.name).join(', ')}.`);
  }
  const want = String(name);
  const match = apps.find((p) => String(p.id) === want || p.data.name === want || getInstance(p.type) === want || getInstance(p.type) === nameToSlug(want));
  if (!match) throw new Error(`No static app "${want}". There are: ${apps.map((p) => p.data.name).join(', ')}.`);
  return match;
}

const fileType = (pattern) => `${getInstance(pattern.type)}|file`;
const recordType = (pattern) => `${getInstance(pattern.type)}|record`;

/** The app's file rows: { id, path, mime, size, sha256, encoding, updated_at } (and data when withContent). */
export async function listFiles(config, pattern, { withContent = false } = {}) {
  const rows = await allRows(makeClient(config), `${config.app}+${fileType(pattern)}`);
  return rows.map((r) => {
    const d = parseData(r.data);
    const base = { id: +r.id, path: d.path, mime: d.mime, size: d.size, sha256: d.sha256, encoding: d.encoding, updated_at: r.updated_at };
    return withContent ? { ...base, content: d.content } : base;
  }).sort((a, b) => String(a.path).localeCompare(String(b.path)));
}

/** One file: its row and content. Base64 files stay base64 unless `as_text`. */
export async function readFile(config, pattern, path) {
  const { normalizeAppPath } = await files();
  const p = normalizeAppPath(path);
  if (!p) throw new Error(`"${path}" isn't a file path in the app (relative, no "..").`);
  const found = (await listFiles(config, pattern, { withContent: true })).find((f) => f.path === p);
  if (!found) throw new Error(`No file ${p}.`);
  return found;
}

async function fileData(path, content, encoding) {
  const { normalizeAppPath, isTextPath, mimeFor } = await files();
  const p = normalizeAppPath(path);
  if (!p) throw new Error(`"${path}" isn't a file path in the app (relative, no "..").`);
  const enc = encoding || (Buffer.isBuffer(content) ? (isTextPath(p) ? 'utf8' : 'base64') : 'utf8');
  if (enc !== 'utf8' && enc !== 'base64') throw new Error('encoding is utf8 or base64.');
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(String(content ?? ''), enc === 'base64' ? 'base64' : 'utf8');
  return {
    path: p,
    content: enc === 'base64' ? bytes.toString('base64') : bytes.toString('utf8'),
    encoding: enc,
    mime: mimeFor(p),
    size: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  };
}

function createdId(result, app) {
  const byId = result?.json?.dms?.data?.[app]?.byId || result?.json?.dms?.data?.byId || {};
  const id = Object.keys(byId).find((k) => k !== '$__path');
  return id ? +id : null;
}

/** Create or replace the file at `path`. */
export async function writeFile(config, pattern, path, content, encoding, existing) {
  const data = await fileData(path, content, encoding);
  const falcor = makeClient(config);
  const current = existing !== undefined ? existing : (await listFiles(config, pattern)).find((f) => f.path === data.path);
  if (current) {
    if (current.sha256 === data.sha256) return { path: data.path, id: current.id, unchanged: true };
    await falcor.call(['dms', 'data', 'edit'], [config.app, current.id, data]);
    return { path: data.path, id: current.id, updated: true, size: data.size, sha256: data.sha256 };
  }
  const res = await falcor.call(['dms', 'data', 'create'], [config.app, fileType(pattern), data]);
  const id = createdId(res, config.app);
  if (!id) throw new Error(`The server did not create ${data.path}.`);
  return { path: data.path, id, created: true, size: data.size, sha256: data.sha256 };
}

/** Delete the file at `path`. */
export async function deleteFile(config, pattern, path, existing) {
  const { normalizeAppPath } = await files();
  const p = normalizeAppPath(path);
  const current = existing || (await listFiles(config, pattern)).find((f) => f.path === p);
  if (!current) throw new Error(`No file ${p || path}.`);
  await makeClient(config).call(['dms', 'data', 'delete'], [config.app, fileType(pattern), current.id]);
  return { path: current.path, id: current.id, deleted: true };
}

function walk(dir, root = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p, root));
    else if (entry.isFile()) out.push(relative(root, p).split(sep).join('/'));
  }
  return out;
}

/** Make the app's files match a local folder: adds, changes, and (unless keep_missing) removes. */
export async function pushDir(config, pattern, dir, { keepMissing = false, dryRun = false } = {}) {
  const root = resolve(dir);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`${root} isn't a folder.`);
  const local = walk(root);
  const remote = await listFiles(config, pattern);
  const byPath = new Map(remote.map((f) => [f.path, f]));
  const plan = { created: [], updated: [], unchanged: [], deleted: [] };
  for (const path of local) {
    const bytes = readFileSync(join(root, path));
    const data = await fileData(path, bytes);
    const cur = byPath.get(data.path);
    const bucket = !cur ? 'created' : cur.sha256 === data.sha256 ? 'unchanged' : 'updated';
    plan[bucket].push(data.path);
    if (!dryRun && bucket !== 'unchanged') await writeFile(config, pattern, data.path, bytes, data.encoding, cur || null);
    byPath.delete(data.path);
  }
  if (!keepMissing) {
    for (const cur of byPath.values()) {
      plan.deleted.push(cur.path);
      if (!dryRun) await deleteFile(config, pattern, cur.path, cur);
    }
  }
  return { folder: root, dry_run: dryRun, ...plan };
}

/** Where to open the app: the site page that frames it, and its files on the content origin. */
export async function appUrls(config, pattern) {
  const { MANIFEST_PATH, DEFAULT_ENTRY } = await files();
  const instance = getInstance(pattern.type);
  const base = pattern.data.base_url ? `/${String(pattern.data.base_url).replace(/^\/+/, '')}` : `/${instance}`;
  let entry = DEFAULT_ENTRY;
  try {
    const m = await readFile(config, pattern, MANIFEST_PATH);
    const text = m.encoding === 'base64' ? Buffer.from(m.content, 'base64').toString('utf8') : m.content;
    entry = JSON.parse(text).entry || entry;
  } catch { /* no manifest: index.html */ }
  const out = { page_url: `${config.host}${base}`, entry };
  const contentPath = `/_app/${config.app}/${instance}/${entry}`;
  // the server says where its content origin is (dms-server src/app_content, GET /_app_content/origin)
  let origin = null;
  try {
    const res = await fetch(`${config.host}/_app_content/origin`);
    if (res.ok) origin = (await res.json()).origin || null;
  } catch { /* an older server */ }
  if (!origin && config.appContentPort) {
    const u = new URL(config.host);
    u.port = String(config.appContentPort);
    origin = u.origin;
  }
  if (origin) {
    out.content_url = `${origin}${contentPath}`;
  } else {
    out.content_path = contentPath;
    out.note = 'The content origin is a separate address (DMS_APP_CONTENT_PORT locally); its files are served at content_path there.';
  }
  return out;
}

/**
 * Static checks an agent runs before calling an app done: the manifest parses and lists its kinds, the entry
 * exists and loads the bridge, every dms.rows('<kind>') in the scripts is declared, each relative file the
 * HTML references exists, CSS display rules that would override [hidden], and the entry is served signed out
 * from the content origin. Returns { ok, problems: [...], warnings: [...], urls }.
 */
export async function checkApp(config, pattern) {
  const { MANIFEST_PATH, DEFAULT_ENTRY } = await files();
  const all = await listFiles(config, pattern, { withContent: true });
  const text = (f) => (f.encoding === 'base64' ? Buffer.from(f.content || '', 'base64').toString('utf8') : String(f.content || ''));
  const byPath = new Map(all.map((f) => [f.path, f]));
  const problems = [];
  const warnings = [];
  if (!all.length) problems.push('The app has no files. Write dms-app.json and index.html (docs_read dms/docs/static-apps.md).');
  let manifest = null;
  const mf = byPath.get(MANIFEST_PATH);
  if (!mf) problems.push(`No ${MANIFEST_PATH}. It names the entry file and lists every record kind: {"name": "...", "entry": "index.html", "kinds": ["..."]}.`);
  else {
    try { manifest = JSON.parse(text(mf)); } catch (e) { problems.push(`${MANIFEST_PATH} isn't valid JSON: ${e.message}`); }
  }
  const kinds = Array.isArray(manifest?.kinds) ? manifest.kinds.map(String) : [];
  if (manifest && !Array.isArray(manifest.kinds)) warnings.push(`${MANIFEST_PATH} has no "kinds" list, so the app can't read or write any records.`);
  for (const k of kinds) if (!/^[a-z][a-z0-9_]{0,63}$/.test(k)) problems.push(`Kind "${k}" isn't allowed: lowercase letters, digits and _, starting with a letter.`);
  const entry = manifest?.entry || DEFAULT_ENTRY;
  const entryFile = byPath.get(entry);
  if (!entryFile) problems.push(`The entry file ${entry} doesn't exist.`);
  else {
    const html = text(entryFile);
    if (!/<script[^>]+src=["']\/_app\/_dms\/bridge\.js["']/i.test(html)) problems.push(`${entry} doesn't load the bridge: add <script src="/_app/_dms/bridge.js"></script> before your own script.`);
    for (const m of html.matchAll(/(?:src|href)=["']([^"'#?]+)["']/gi)) {
      const ref = m[1];
      if (/^(?:[a-z]+:|\/\/|\/_app\/_dms\/|data:|mailto:)/i.test(ref)) {
        if (/^(?:https?:)?\/\//i.test(ref)) problems.push(`${entry} loads ${ref} from another site; the app may load only its own files.`);
        continue;
      }
      const path = ref.replace(/^\.\//, '').replace(/^\//, '');
      if (ref.startsWith('/')) warnings.push(`${entry} references ${ref} with an absolute path; use a relative one (${path}).`);
      if (!byPath.has(path)) problems.push(`${entry} references ${ref}, which isn't a file of the app.`);
    }
  }
  for (const f of all) {
    if (/\.(m?js|html?)$/i.test(f.path)) {
      for (const m of text(f).matchAll(/dms\.rows\(\s*["'`]([^"'`]+)["'`]/g)) {
        if (!kinds.includes(m[1])) problems.push(`${f.path} uses dms.rows('${m[1]}'), but "${m[1]}" isn't in ${MANIFEST_PATH} kinds; the site will refuse it.`);
      }
      if (/\bfetch\s*\(/.test(text(f))) warnings.push(`${f.path} calls fetch(); the app can't reach the DMS server that way. Use dms.rows().`);
    }
    if (/\.css$/i.test(f.path) && /display\s*:\s*(?!none)/i.test(text(f)) && !/\[hidden\]/.test(text(f))
      && all.some((h) => /\.html?$/i.test(h.path) && /\shidden[\s>=]/i.test(text(h)))) {
      warnings.push(`${f.path} sets display on elements and the HTML uses the hidden attribute: a display rule beats hidden. Add [hidden] { display: none !important; } or hide with a class.`);
    }
  }
  const urls = await appUrls(config, pattern);
  if (urls.content_url && entryFile) {
    try {
      const res = await fetch(urls.content_url);
      if (!res.ok) problems.push(`The entry isn't served from the content origin (${res.status} at ${urls.content_url}). Is the app still viewable by public?`);
    } catch (e) { problems.push(`The content origin didn't answer (${urls.content_url}): ${e.message}`); }
  } else if (!urls.content_url) warnings.push('The server has no content origin set up (DMS_APP_CONTENT_PORT), so the app page can\'t show the app.');
  return { ok: problems.length === 0, problems: [...new Set(problems)], warnings: [...new Set(warnings)], kinds, entry, files: all.length, urls };
}

/** The app's record rows, as the user may read them; `kind` filters. */
export async function listRecords(config, pattern, { kind, limit = 200 } = {}) {
  const rows = await allRows(makeClient(config), `${config.app}+${recordType(pattern)}`);
  return rows
    .map((r) => ({ id: +r.id, created_by: r.created_by, created_at: r.created_at, updated_at: r.updated_at, data: parseData(r.data) }))
    .filter((r) => !kind || r.data.kind === kind)
    .slice(0, limit);
}

/** One record row by id (only from this app). */
export async function getRecord(config, pattern, id) {
  const falcor = makeClient(config);
  const [row] = await fetchByIds(falcor, config.app, [id], ['id', 'type', 'data', 'created_by', 'created_at', 'updated_at']);
  if (!row || row.type !== recordType(pattern) || row.data == null) throw new Error(`No record ${id} in this app (or you may not read it).`);
  return { id: +row.id, created_by: row.created_by, created_at: row.created_at, updated_at: row.updated_at, data: parseData(row.data) };
}

/**
 * Add a static_app pattern to the site: its pattern row (stamped as the admin's Add pattern stamps one:
 * the type's vocabulary and rules derived from its formats, and the starting grants) and its ref on the
 * site row. Needs the rights to change the site's pattern list.
 */
export async function createStaticApp(config, { name, base_url }) {
  const slug = nameToSlug(name || '');
  if (!slug) throw new Error('Give the app a name.');
  const { site, patterns } = await siteAndPatterns(config);
  if (patterns.some((p) => getInstance(p.type) === slug)) throw new Error(`The site already has a pattern "${slug}".`);
  const siteInstance = getInstance(site.type) || site.type;

  let row = { name, pattern_type: 'static_app', base_url: base_url || `/${slug}`, subdomain: '*' };
  try {
    const { deriveAuthVocabulary } = await import('@availabs/dms/src/patterns/deriveAuthVocabulary.js');
    const { deriveAuthRules } = await import('@availabs/dms/src/patterns/deriveAuthRules.js');
    const { PATTERN_ROW_DOMAIN } = await import('@availabs/dms/src/patterns/patternRow.domain.js');
    // the definition's formats (static_app/index.js): the file format, whose registerFormats brings the record's
    const { fileFormat } = await import('@availabs/dms/src/patterns/static_app/static_app.format.js');
    const formats = [fileFormat];
    row = {
      ...row,
      authVocabulary: deriveAuthVocabulary({ self: PATTERN_ROW_DOMAIN, formats }),
      authRules: deriveAuthRules({ formats }),
    };
  } catch { /* an older @availabs/dms: the server's registered formats decide */ }
  // the definition's defaultGrants (static_app/index.js, which can't be imported here: it loads JSX);
  // the site's admins act through the site escape
  row.authPermissions = { groups: { public: ['view-app'], authenticated: ['use-app'] }, users: {} };

  const falcor = makeClient(config);
  const patternType = `${siteInstance}|${slug}:pattern`;
  const res = await falcor.call(['dms', 'data', 'create'], [config.app, patternType, row]);
  const id = createdId(res, config.app);
  if (!id) throw new Error('The server did not create the pattern.');
  const refs = [...(site.data.patterns || []), { ref: `${config.app}+${patternType}`, id }];
  try {
    await falcor.call(['dms', 'data', 'edit'], [config.app, +site.id, { patterns: refs }]);
  } catch (e) {
    // not listed on the site: don't leave the pattern row behind
    await falcor.call(['dms', 'data', 'delete'], [config.app, patternType, id]).catch(() => {});
    throw e;
  }
  return { id, name, instance: slug, base_url: row.base_url, type: patternType };
}
