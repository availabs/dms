/**
 * App commands: a static app's files (the `static_app` pattern), to and from a folder.
 *
 *   dms app ls   --pattern <name-or-id>            the app's files: path, size, type, id
 *   dms app push <dir> --pattern <name-or-id>      write the folder's files as the app's file rows: new paths
 *                [--prune] [--dry-run]             created, changed ones edited (by sha256), unchanged left;
 *                                                  --prune deletes rows whose path the folder no longer has
 *   dms app pull <dir> --pattern <name-or-id>      write the app's files into a folder
 *
 * Every write goes through the ordinary row API (`dms.data.create / edit / delete`) as the signed-in user
 * (DMS_AUTH_TOKEN): the server judges it (edit-app on the pattern) and checks the file row
 * (dms-server src/app_content). The row contract is the client package's patterns/static_app/appFiles.js.
 */
import { createHash } from 'crypto';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'fs';
import { join, resolve, relative, sep, dirname } from 'path';
import {
  normalizeAppPath, mimeFor, isTextPath, MANIFEST_PATH, MAX_FILE_BYTES,
} from '@availabs/dms/src/patterns/static_app/appFiles.js';
import { makeClient, parseData, resolvePattern, fetchAll } from '../utils/data.js';
import { patternInstance } from '../utils/types.js';
import { output, outputError } from '../utils/output.js';

const SKIP = new Set(['node_modules', '.git', '.DS_Store']);
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** The pattern, its instance and its file row type. */
async function appOf(falcor, config, nameOrId) {
  if (!nameOrId) throw new Error('Name the app with --pattern <name-or-id> (dms pattern list shows them)');
  const pattern = await resolvePattern(falcor, config, nameOrId);
  const d = parseData(pattern.data);
  if (d.pattern_type !== 'static_app') throw new Error(`Pattern ${nameOrId} is a ${d.pattern_type || '?'} pattern, not a static app`);
  const instance = patternInstance(pattern);
  return { pattern, instance, fileType: `${instance}|file` };
}

/** Every file row of the app: { id, ...data }. */
async function remoteFiles(falcor, config, fileType) {
  const out = [];
  for (let offset = 0; ; offset += 200) {
    const { items, total } = await fetchAll(makeClient(config), `${config.app}+${fileType}`, ['id', 'data'], { limit: 200, offset });
    out.push(...items.filter(r => r && r.id).map(r => ({ id: r.id, ...parseData(r.data) })));
    if (offset + 200 >= total) break;
  }
  return out;
}

/** The folder's files as rows-to-be: { path, content, encoding, mime, size, sha256 }. */
function localFiles(dir) {
  const root = resolve(dir);
  const out = [];
  const problems = [];
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (SKIP.has(entry.name) || entry.name.startsWith('.')) continue;
      const full = join(at, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.isFile()) continue;
      const rel = relative(root, full).split(sep).join('/');
      const path = normalizeAppPath(rel);
      if (!path) { problems.push(`${rel}: not a path an app file can have`); continue; }
      const bytes = readFileSync(full);
      if (bytes.length > MAX_FILE_BYTES) { problems.push(`${rel}: larger than ${MAX_FILE_BYTES / 1048576} MB`); continue; }
      const text = isTextPath(path);
      out.push({
        path,
        content: text ? bytes.toString('utf8') : bytes.toString('base64'),
        encoding: text ? 'utf8' : 'base64',
        mime: mimeFor(path),
        size: bytes.length,
        sha256: sha256(bytes),
      });
    }
  };
  walk(root);
  return { files: out.sort((a, b) => a.path.localeCompare(b.path)), problems };
}

export async function ls(config, options = {}) {
  try {
    const falcor = makeClient(config);
    const { instance, fileType } = await appOf(falcor, config, options.pattern);
    const files = await remoteFiles(falcor, config, fileType);
    const items = files.map(f => ({ id: f.id, path: f.path, size: f.size, mime: f.mime, sha256: f.sha256 }))
      .sort((a, b) => String(a.path).localeCompare(String(b.path)));
    output({ app: config.app, instance, items, total: items.length }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Make the app's working files match a folder: new paths created, changed ones edited (by sha256), the rest
 * left; with `prune`, rows whose path the folder no longer has are deleted. Every problem the folder has is
 * found before anything is written, and the first refused write throws (the rest are not attempted), so a
 * caller that publishes next (`dms publish`) never publishes a half-pushed app. Returns the summary.
 */
export async function pushFolder(dir, config, instance, { prune = false, dryRun = false } = {}) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${dir} is not a folder`);
  const falcor = makeClient(config);
  const fileType = `${instance}|file`;
  const { files, problems } = localFiles(dir);
  if (problems.length) throw new Error(`Some files can't be pushed:\n  ${problems.join('\n  ')}`);
  if (!files.some(f => f.path === MANIFEST_PATH)) {
    console.error(`Warning: ${dir} has no ${MANIFEST_PATH}; the app won't open until it has one ({ "name", "entry", "kinds" })`);
  }
  const remote = await remoteFiles(falcor, config, fileType);
  const byPath = new Map(remote.map(r => [r.path, r]));
  const plan = { create: [], update: [], unchanged: [], delete: [] };
  for (const f of files) {
    const r = byPath.get(f.path);
    if (!r) plan.create.push(f);
    else if (r.sha256 !== f.sha256 || r.encoding !== f.encoding) plan.update.push({ ...f, id: r.id });
    else plan.unchanged.push(f);
  }
  const local = new Set(files.map(f => f.path));
  if (prune) plan.delete = remote.filter(r => !local.has(r.path));

  const summary = {
    app: config.app, instance, dry_run: !!dryRun,
    created: plan.create.map(f => f.path), updated: plan.update.map(f => f.path),
    unchanged: plan.unchanged.length, deleted: plan.delete.map(f => f.path),
    not_in_folder: prune ? [] : remote.filter(r => !local.has(r.path)).map(r => r.path),
  };
  if (dryRun) return summary;

  const step = async (what, fn) => {
    try { await fn(); } catch (e) { throw new Error(`Push stopped at ${what}: ${e.message}`); }
  };
  for (const f of plan.create) await step(`creating ${f.path}`, () => falcor.call(['dms', 'data', 'create'], [config.app, fileType, f]));
  for (const { id, ...f } of plan.update) await step(`changing ${f.path}`, () => falcor.call(['dms', 'data', 'edit'], [config.app, parseInt(id, 10), f, fileType]));
  for (const r of plan.delete) await step(`deleting ${r.path}`, () => falcor.call(['dms', 'data', 'delete'], [config.app, fileType, parseInt(r.id, 10)]));
  return summary;
}

export async function push(dir, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const { instance } = await appOf(falcor, config, options.pattern);
    output(await pushFolder(dir, config, instance, { prune: !!options.prune, dryRun: !!options.dryRun }), options);
  } catch (error) {
    outputError(error);
  }
}

export async function pull(dir, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const { instance, fileType } = await appOf(falcor, config, options.pattern);
    const root = resolve(dir);
    const files = await remoteFiles(falcor, config, fileType);
    const written = [];
    const skipped = [];
    for (const f of files) {
      const path = normalizeAppPath(f.path);
      const target = path && resolve(root, ...path.split('/'));
      // never outside the folder, whatever a row says
      if (!target || !(target === root || target.startsWith(root + sep))) { skipped.push(String(f.path)); continue; }
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, f.encoding === 'base64' ? Buffer.from(f.content || '', 'base64') : String(f.content ?? ''));
      written.push(path);
    }
    output({ app: config.app, instance, dir: root, written: written.sort(), skipped }, options);
  } catch (error) {
    outputError(error);
  }
}

export default { ls, push, pull, pushFolder };
