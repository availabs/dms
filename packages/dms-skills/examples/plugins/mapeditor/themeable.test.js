/**
 * The map editor is fully themeable: its components carry no Tailwind / CSS of their own. Every class comes from a
 * theme object (`theme.mapeditor.*`, defaults in the `*.theme.js` files beside the components, mounted by
 * defaultTheme.js), and the only inline styles left are computed from data (layer colours, swatches, sizes).
 *
 * Task: planning/shared/tasks/current/mapeditor-editor-themeable-and-v6-default-theme.md (Phase 1A, step A5).
 *
 * What fails:
 *   - a string literal with text inside a `className={…}` expression, or `className="…"` / `className='…'`;
 *   - static text in a className template literal (anything outside its `${…}` parts);
 *   - a `style={{…}}` whose values are all literals (a static style belongs in the theme as classes).
 *
 * Run: npx vitest run src/plugins/mapeditor/themeable.test.js
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// The editor's components, plus the two plugin-root components it renders.
const DIRS = ["MapEditor"];
const EXTRA = ["SourceCategories.jsx", "SourceLayout.jsx"];
// Files exempt from the scan (none since the Map View task retired the local icon set, 2026-12-02).
const SKIP = new Set([]);

function files() {
  const out = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(path.join(ROOT, dir))) {
      const rel = path.join(dir, name);
      const abs = path.join(ROOT, rel);
      if (fs.statSync(abs).isDirectory()) walk(rel);
      else if (name.endsWith(".jsx") && !SKIP.has(rel)) out.push(rel);
    }
  };
  DIRS.forEach(walk);
  return [...out, ...EXTRA];
}

// Return the source of the balanced `{…}` expression starting at src[i] === "{".
function braced(src, i) {
  let depth = 0;
  let quote = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === "\\") { j++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return src.slice(i, j + 1);
  }
  return src.slice(i);
}

const lineOf = (src, idx) => src.slice(0, idx).split("\n").length;

// Strip comments so commented-out JSX doesn't count.
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/.*$/gm, (m, p) => p + " ".repeat(m.length - p.length));

function problems(rel) {
  const src = stripComments(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  const found = [];

  // className="…" / className='…'
  for (const m of src.matchAll(/className=(["'])(.*?)\1/g)) {
    if (m[2].trim()) found.push(`${rel}:${lineOf(src, m.index)} className=${m[1]}${m[2]}${m[1]}`);
  }

  // className={…}
  for (const m of src.matchAll(/className=\{/g)) {
    const expr = braced(src, m.index + "className=".length);
    // quoted literals anywhere in the expression (ternary branches, `|| 'x'`, inside ${…})
    for (const s of expr.matchAll(/(["'])((?:\\.|(?!\1).)*)\1/g)) {
      if (!s[2].trim()) continue;
      // not a class: a value compared against (`x === "title"`) or a lookup key (`map["left"]`)
      const before = expr.slice(0, s.index).trimEnd();
      const after = expr.slice(s.index + s[0].length).trimStart();
      if (/[=!]=$/.test(before) || /^[=!]=/.test(after) || (before.endsWith("[") && after.startsWith("]"))) continue;
      found.push(`${rel}:${lineOf(src, m.index)} literal ${s[0]}`);
    }
    // static text in template literals
    for (const tl of expr.matchAll(/`((?:\\.|[^`])*)`/g)) {
      let text = tl[1];
      // drop ${…} parts (balanced)
      let out = "";
      for (let k = 0; k < text.length; k++) {
        if (text[k] === "$" && text[k + 1] === "{") {
          const inner = braced(text, k + 1);
          k += inner.length;
          continue;
        }
        out += text[k];
      }
      if (out.trim()) found.push(`${rel}:${lineOf(src, m.index)} template text "${out.trim()}"`);
    }
  }

  // style={{…}} with only literal values
  for (const m of src.matchAll(/style=\{\{/g)) {
    const obj = braced(src, m.index + "style={".length).slice(1, -1).trim();
    if (!obj) continue;
    const props = obj.split(/,(?![^(]*\))/).map((p) => p.trim()).filter(Boolean);
    const literal = (v) => /^(["'])[^"'`$]*\1$/.test(v) || /^-?\d+(\.\d+)?$/.test(v);
    const allStatic = props.every((p) => {
      if (p.startsWith("...")) return false;
      const idx = p.indexOf(":");
      return idx > 0 && literal(p.slice(idx + 1).trim());
    });
    if (allStatic) found.push(`${rel}:${lineOf(src, m.index)} static style {${obj.replace(/\s+/g, " ")}}`);
  }
  return found;
}

describe("map editor: no hard-coded classes or static styles", () => {
  const list = files();

  it("scans the editor's components", () => {
    expect(list.length).toBeGreaterThan(30);
  });

  it.each(list)("%s takes its classes from the theme", (rel) => {
    expect(problems(rel)).toEqual([]);
  });
});
