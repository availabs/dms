#!/usr/bin/env node
/* Audit every design page:  node scripts/icons-audit.mjs
 *  1. every <svg> is preceded by <!-- icon: Name --> or <!-- decorative -->
 *  2. every tagged name exists in design/theme/icons.js
 *  3. every tagged svg's geometry equals the registry entry's
 * Exits non-zero on any failure. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DESIGN_DIR, readRegistry, geom } from './_icons_lib.mjs';
const reg = readRegistry();
const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : n.endsWith('.html') && files.push(p); } })(DESIGN_DIR);
let bad = 0; const used = new Set();
for (const f of files) {
  const s = readFileSync(f, 'utf8'); const rel = relative(DESIGN_DIR, f);
  for (const m of s.matchAll(/<svg\b[\s\S]*?<\/svg>/g)) {
    const before = s.slice(Math.max(0, m.index - 120), m.index);
    const tag = before.match(/<!--\s*(icon:\s*([A-Za-z0-9]+)|decorative)\s*-->\s*$/);
    const line = s.slice(0, m.index).split('\n').length;
    if (!tag) { bad++; console.log(`UNTAGGED   ${rel}:${line}`); continue; }
    if (!tag[2]) continue;
    const name = tag[2]; used.add(name);
    if (!reg.has(name)) { bad++; console.log(`UNKNOWN    ${rel}:${line}  ${name}`); continue; }
    if (geom(m[0]) !== geom(reg.get(name))) { bad++; console.log(`MISMATCH   ${rel}:${line}  ${name}`); }
  }
}
const unused = [...reg.keys()].filter((n) => !used.has(n));
console.log(`${files.length} pages · ${used.size} names used · ${unused.length} registry names unused on pages`);
console.log(bad ? `FAIL — ${bad} problem(s)` : 'PASS');
process.exit(bad ? 1 : 0);
