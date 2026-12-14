/**
 * The guides the installed packages ship: each @availabs package's README.md and docs/*.md, and the app's
 * own AGENTS.md. The same files an agent would find in node_modules; this lists and reads them.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, relative } from 'path';
import { appFolder } from './config.js';

const PACKAGES = ['@availabs/dms-mcp', '@availabs/dms-cli', '@availabs/dms-server', '@availabs/dms'];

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

/** Every guide: { id, title, bytes }. The id is what docs_read takes. */
export function listDocs() {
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
  return docs.map((d) => {
    const text = readFileSync(d.file, 'utf8');
    return { id: d.id, title: titleOf(text), bytes: statSync(d.file).size, file: d.file };
  });
}

/** One guide's text, by id, in lines [offset, offset + limit). */
export function readDoc(id, { offset = 0, limit = 400 } = {}) {
  const doc = listDocs().find((d) => d.id === id);
  if (!doc) throw new Error(`No guide "${id}". docs_list shows the ids.`);
  const lines = readFileSync(doc.file, 'utf8').split('\n');
  const from = Math.max(0, offset | 0);
  const to = Math.min(lines.length, from + Math.max(1, limit | 0));
  return { id, total_lines: lines.length, from, to, ...(to < lines.length ? { next_offset: to } : {}), text: lines.slice(from, to).join('\n') };
}
