// The skills through docs_list / docs_read (skills-through-the-connector.md, P1): every skill listed, the examples
// README listed, a folder listed with binaries marked, any text file read by its skills id or a skill's relative
// link, and path escapes and binary files refused. Run: npm test (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEXT_PAGES } from '../src/docs.js';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listDocs, readDoc, skillsRoot, useSkillsRoot } from '../src/docs.js';

// The skills are the @availabs/dms-skills package (packages/dms-skills, linked into node_modules), read only.
const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..', '..', 'dms-skills');
const root = skillsRoot();

test('the skills are found', () => {
  assert.ok(root, 'no skills folder');
});

test('docs_list: every skill by skills/<name>.md with its H1, and the examples README', () => {
  const docs = listDocs();
  const ids = new Set(docs.map((d) => d.id));
  for (const f of readdirSync(root).filter((n) => n.endsWith('.md') && n !== 'LICENSE.md')) assert.ok(ids.has(`skills/${f}`), f);
  assert.ok(!ids.has('skills/LICENSE.md'));
  assert.ok(ids.has('skills/examples/README.md'));
  assert.equal(docs.find((d) => d.id === 'skills/README.md').title, 'DMS Skills');
  assert.ok(docs.filter((d) => d.id.startsWith('skills/examples/')).length === 1, 'example files listed at the top');
});

test('docs_list { folder }: the files under it, binaries marked', () => {
  const r = listDocs({ folder: 'skills/examples/themes' });
  assert.equal(r.folder, 'skills/examples/themes');
  assert.ok(r.files.length > 10);
  assert.ok(r.files.every((f) => f.id.startsWith('skills/examples/themes/')));
  const font = r.files.find((f) => f.id.endsWith('.woff2'));
  assert.ok(font?.binary, 'a font not marked binary');
  assert.ok(r.files.some((f) => f.id.endsWith('.js') && !f.binary));
  assert.throws(() => listDocs({ folder: 'skills/README.md' }), /is a file/);
  assert.throws(() => listDocs({ folder: 'skills/../..' }), /outside the skills folder/);
});

test('docs_read: a skill, an example file, a skill\'s relative link', () => {
  assert.match(readDoc('skills/card-layout.md', { limit: 1 }).text, /^# /);
  const ex = listDocs({ folder: 'skills/examples/themes' }).files.find((f) => f.id.endsWith('.js') && !f.binary);
  assert.ok(readDoc(ex.id).total_lines > 1);
  // a top-level skill's link ./examples/x is the id skills/examples/x
  const viaLink = readDoc(`./${ex.id.slice('skills/'.length)}`);
  assert.equal(viaLink.id, ex.id);
  // a link from a file deeper down, with an anchor
  assert.equal(readDoc('../card-layout.md#recipes', { from: 'skills/examples/README.md', limit: 1 }).id, 'skills/card-layout.md');
  assert.equal(readDoc('skills/./examples/README.md', { limit: 1 }).id, 'skills/examples/README.md');
});

test('docs_read refuses path escapes, absolute paths, folders and binary files', () => {
  assert.throws(() => readDoc('skills/../package.json'), /outside the skills folder/);
  assert.throws(() => readDoc('../../../etc/passwd', { from: 'skills/README.md' }), /outside the skills folder/);
  assert.throws(() => readDoc('skills//etc/passwd'), /No "skills\/etc\/passwd"/);
  assert.throws(() => readDoc('/etc/passwd'), /No guide/);
  assert.throws(() => readDoc('skills/examples'), /is a folder/);
  const font = listDocs({ folder: 'skills/examples/themes' }).files.find((f) => f.binary);
  assert.throws(() => readDoc(font.id), /binary file/);
  assert.throws(() => readDoc('skills/nope.md'), /No "skills\/nope.md"/);
});

test('the other guides still read by their ids', () => {
  assert.ok(listDocs().some((d) => d.id === 'dms/README.md'));
  assert.match(readDoc('dms/README.md', { limit: 1 }).text, /^# /);
  // a guide id is never taken for a skills link, even with from
  assert.equal(readDoc('dms/README.md', { limit: 1, from: 'skills/README.md' }).id, 'dms/README.md');
});

test('the next docs the design and theme tools name are readable (round 2, P7)', () => {
  for (const id of [NEXT_PAGES.skill, NEXT_PAGES.example]) assert.match(readDoc(id, { limit: 3 }).text, /^# /, id);
  assert.match(readDoc(NEXT_PAGES.skill, { limit: 5000 }).text, /Section anchors and buttons/);
});
