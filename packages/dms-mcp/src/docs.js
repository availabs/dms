/**
 * The guides the installed packages ship: each @availabs package's README.md and docs/*.md, the app's own
 * AGENTS.md, and the skills (the @availabs/dms-skills package: its README.md, the index, each <name>.md at its root,
 * and every file under examples/). The same files an agent would find in node_modules; this lists and reads them.
 *
 * A skill's id is its path in the package with `skills/` in front (README.md is skills/README.md), so a link a skill writes as
 * `./examples/themes/x.js` is the id `skills/examples/themes/x.js` (dms planning/tasks/current/
 * skills-through-the-connector.md, P1).
 */
import { existsSync, openSync, readSync, closeSync, readdirSync, readFileSync, realpathSync, statSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, relative, resolve, posix, sep } from 'path';
import { appFolder } from './config.js';

const PACKAGES = ['@availabs/dms-mcp', '@availabs/dms-cli', '@availabs/dms-server', '@availabs/dms'];

/**
 * What to read once the design and the theme are done (design_to_live_page_round_2.md, P7): the pages skill and one
 * finished page built through the connector. design_check, theme_publish and site_use_theme end with it, and
 * section_add's description names both. test/docs.test.js checks both ids are readable.
 */
export const NEXT_PAGES = {
  skill: 'skills/creating-pages-from-a-design-pattern.md',
  example: 'skills/examples/pages/landing_page_through_the_connector.md',
};
export const readNextPages = (why) => ({
  read_next: [NEXT_PAGES.skill, NEXT_PAGES.example],
  next: `${why} Before the first section_add, read first the pages skill (docs_read ${NEXT_PAGES.skill}: §2 the connector table, `
    + `§5.7.2-§5.7.5 buttons and their targets, eyebrows, section anchors, the nav and the page's h1), then a finished landing `
    + `page built with these tools that applies it (docs_read ${NEXT_PAGES.example}).`,
});

function packageDir(name) {
  for (const from of [join(appFolder(), 'package.json'), import.meta.url]) {
    try { return dirname(createRequire(from).resolve(`${name}/package.json`)); } catch { /* next */ }
  }
  return null;
}

function markdownUnder(dir, depth = 2) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory() && depth > 0 && entry.name !== 'node_modules') out.push(...markdownUnder(p, depth - 1));
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(p);
  }
  return out;
}

const titleOf = (text) => (/^#\s+(.+)$/m.exec(text)?.[1] || '').trim();

// ---- the skills -----------------------------------------------------------------------------------------

const hasIndex = (d) => !!d && existsSync(join(d, 'README.md'));

let rootOverride = null;
/** Read the skills from `dir` instead of the installed package (tests); null goes back to the package. */
export function useSkillsRoot(dir) { rootOverride = dir ? resolve(dir) : null; }

/**
 * The skills folder: the @availabs/dms-skills package itself. Its README.md is the index, each skill is a
 * <name>.md at its root and the worked examples are under examples/. In the dms repo the package is
 * packages/dms-skills, linked into node_modules.
 */
export function skillsRoot() {
  const dir = rootOverride || packageDir('@availabs/dms-skills');
  return hasIndex(dir) ? realpathSync(dir) : null;
}

// The package's own files at its root that are not skills.
const NOT_SKILLS = new Set(['LICENSE.md', 'CHANGELOG.md']);

// Files read as bytes, never as text: listed by docs_list, refused by docs_read.
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|woff2?|ttf|otf|eot|pbf|mvt|gpkg|mbtiles|sqlite|db|pdf|zip|gz|tgz|tar|7z|mp3|mp4|m4a|wav|ogg|webm|mov|psd|ai|xlsx?|docx?|pptx?|shp|shx|dbf)$/i;

function looksBinary(file) {
  if (BINARY.test(file)) return true;
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4096);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).includes(0);
  } finally { closeSync(fd); }
}

/**
 * The file an id names under the skills folder, or a refusal. `ref` may be `skills/<path>`, or a skill's own
 * relative link (`./examples/x`, `../card-layout.md#anchor`) read from the skill `from` (an id; default: a
 * top-level skill). Paths that leave the folder, absolute paths and symlinks out are refused.
 */
export function resolveSkill(ref, from) {
  const root = skillsRoot();
  if (!root) throw new Error('The skills are not installed (@availabs/dms-skills).');
  let p = String(ref || '').trim().replace(/[#?].*$/, '').replace(/\\/g, '/');
  if (!p) throw new Error('Give a skills id, e.g. skills/README.md.');
  if (p.startsWith('/') || /^[a-z]:/i.test(p) || /^[a-z][a-z0-9+.-]*:\/\//i.test(p)) {
    throw new Error(`"${ref}" is not a skills id: ids are skills/<path inside the skills folder>.`);
  }
  let rel;
  if (p === 'skills' || p.startsWith('skills/')) rel = p.slice('skills'.length).replace(/^\/+/, '');
  else {
    // a link as a skill writes it: relative to the skill it is in
    const base = from && String(from).startsWith('skills/') ? posix.dirname(String(from).slice('skills/'.length)) : '.';
    rel = posix.join(base, p);
  }
  rel = posix.normalize(rel || '.');
  if (rel === '..' || rel.startsWith('../') || posix.isAbsolute(rel)) throw new Error(`"${ref}" is outside the skills folder.`);
  const file = join(root, ...rel.split('/').filter((s) => s && s !== '.'));
  if (!existsSync(file)) throw new Error(`No "skills/${rel === '.' ? '' : rel}" in the skills. docs_list lists them; docs_list { folder } lists a folder.`);
  const real = realpathSync(file);
  if (real !== root && !real.startsWith(root + sep)) throw new Error(`"${ref}" leads outside the skills folder.`);
  return { root, file: real, id: rel === '.' ? 'skills' : `skills/${rel}` };
}

/** The files under a skills folder (`skills/examples/themes/wcdb`), recursively: { id, bytes, binary? }. */
export function listSkillFolder(folder, { max = 500 } = {}) {
  const { root, file, id } = resolveSkill(folder);
  if (!statSync(file).isDirectory()) throw new Error(`${id} is a file: read it with docs_read.`);
  const files = [];
  let more = 0;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(dir, e.name);
      if (e.isSymbolicLink() || e.name === 'node_modules') continue;
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.isFile()) continue;
      if (files.length >= max) { more++; continue; }
      const entry = { id: `skills/${relative(root, p).split(sep).join('/')}`, bytes: statSync(p).size };
      if (looksBinary(p)) entry.binary = true;
      else if (p.endsWith('.md')) { const t = titleOf(readFileSync(p, 'utf8')); if (t) entry.title = t; }
      files.push(entry);
    }
  };
  walk(file);
  return {
    folder: id,
    files,
    ...(more ? { not_listed: more, note: `${more} more files: list a folder inside this one.` } : {}),
    note_binary: 'binary: true marks images, fonts and data files. They are listed, not read.',
  };
}

function skillDocs() {
  const root = skillsRoot();
  if (!root) return [];
  const out = [];
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.md') && !NOT_SKILLS.has(e.name)) out.push({ id: `skills/${e.name}`, file: join(root, e.name) });
  }
  out.sort((a, b) => (a.id === 'skills/README.md' ? -1 : b.id === 'skills/README.md' ? 1 : a.id.localeCompare(b.id)));
  const examples = join(root, 'examples', 'README.md');
  if (existsSync(examples)) out.push({ id: 'skills/examples/README.md', file: examples });
  return out;
}

// ---- listing and reading ------------------------------------------------------------------------------------

/**
 * Every guide: { id, title, bytes }. The id is what docs_read takes. With `folder` (a folder under the skills,
 * e.g. `skills/examples/themes/wcdb`), that folder's files instead.
 */
export function listDocs({ folder } = {}) {
  if (folder != null && folder !== '') return listSkillFolder(folder);
  const docs = [];
  const app = appFolder();
  for (const name of ['AGENTS.md', 'README.md']) {
    const file = join(app, name);
    if (existsSync(file)) docs.push({ id: `app/${name}`, file });
  }
  for (const pkg of PACKAGES) {
    const dir = packageDir(pkg);
    if (!dir) continue;
    const short = pkg.replace('@availabs/', '');
    const readme = join(dir, 'README.md');
    if (existsSync(readme)) docs.push({ id: `${short}/README.md`, file: readme });
    for (const file of markdownUnder(join(dir, 'docs'))) docs.push({ id: `${short}/${relative(dir, file)}`, file });
  }
  docs.push(...skillDocs());
  return docs.map((d) => {
    const text = readFileSync(d.file, 'utf8');
    return { id: d.id, title: titleOf(text), bytes: statSync(d.file).size, file: d.file };
  });
}

function slice(id, text, { offset = 0, limit = 400 } = {}) {
  const lines = text.split('\n');
  const from = Math.max(0, offset | 0);
  const to = Math.min(lines.length, from + Math.max(1, limit | 0));
  return { id, total_lines: lines.length, from, to, ...(to < lines.length ? { next_offset: to } : {}), text: lines.slice(from, to).join('\n') };
}

/**
 * One guide's text, by id, in lines [offset, offset + limit). A skills id may be any text file under the skills
 * folder; a relative link (`./examples/x`) is read from the skill `from` (default: a top-level skill).
 */
export function readDoc(id, { offset = 0, limit = 400, from } = {}) {
  const want = String(id || '').trim();
  const isSkill = want === 'skills' || want.startsWith('skills/') || want.startsWith('./') || want.startsWith('../')
    || (from && String(from).startsWith('skills/') && !/^(app|dms|dms-[a-z]+)\//.test(want));
  if (isSkill) {
    const { file, id: sid } = resolveSkill(want, from);
    const st = statSync(file);
    if (st.isDirectory()) throw new Error(`${sid} is a folder: docs_list { folder: "${sid}" } lists its files.`);
    if (looksBinary(file)) {
      throw new Error(`${sid} is a binary file (${st.size} bytes): it is listed, not read. An image or font in an example `
        + 'shows what the example used; use the site\'s own files for a design or theme.');
    }
    return slice(sid, readFileSync(file, 'utf8'), { offset, limit });
  }
  const doc = listDocs().find((d) => d.id === want);
  if (!doc) throw new Error(`No guide "${want}". docs_list shows the ids.`);
  return slice(want, readFileSync(doc.file, 'utf8'), { offset, limit });
}
