/* Shared parser for the AVAIL icon registry (design/theme/icons.js).
 * Each registry entry is one line: `export const Name = svg(<children/>);`
 * Children use only plain attributes, so the JSX children ARE valid inline-SVG
 * HTML once the `<>…</>` fragment wrapper is stripped. */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const THEME_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DESIGN_DIR = resolve(THEME_DIR, 'design');
export const SOURCE = resolve(DESIGN_DIR, 'theme/icons.js');
export const LIVE = resolve(THEME_DIR, 'icons.jsx');

export function readRegistry() {
  const src = readFileSync(SOURCE, 'utf8');
  const map = new Map();
  for (const m of src.matchAll(/^export const (\w+) = svg\((.*)\);\s*$/gm)) {
    let kids = m[2].trim();
    if (kids.startsWith('<>')) kids = kids.slice(2, -3);
    map.set(m[1], kids);
  }
  // aliases declared in the icons object (`Gear: Settings`)
  for (const m of src.matchAll(/(\w+):\s*(\w+),/g)) if (map.has(m[2]) && !map.has(m[1])) map.set(m[1], map.get(m[2]));
  return map;
}

export const OPEN = (cls = 'size-5') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="${cls}">`;

export const htmlIcon = (name, cls = 'size-5', reg = readRegistry()) => {
  if (!reg.has(name)) throw new Error(`unknown icon ${name}`);
  return `<!-- icon: ${name} -->${OPEN(cls)}${reg.get(name)}</svg>`;
};

/* geometry fingerprint: the ordered list of child tags with their geometry attrs */
export const geom = (s) =>
  (s.match(/<(?:path|circle|rect|line|polyline|polygon|ellipse)\b[^>]*>/g) || [])
    .map((t) => (t.match(/\s(?:d|points|cx|cy|r|rx|ry|x|y|width|height|x1|y1|x2|y2)="[^"]*"/g) || []).join(''))
    .join('|').replace(/\s+/g, ' ').trim();
