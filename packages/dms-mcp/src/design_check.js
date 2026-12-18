/**
 * design_check: the mechanical done criteria of a design system (dms planning/tasks/current/
 * agent-design-systems-full-method.md, P4; skills/designing-a-dms-design-system.md §10), read from the static
 * app's files. Pass or fail per criterion, each failure with the file and the fix. It reads files only: it runs no
 * script of the app (ds-nav.js's page list is read as data).
 *
 * The markers it reads: ./design_starter/spec.js, and skills/designing-a-dms-design-system.md §8.0.8 ("Markers").
 */
import { readNextPages } from './docs.js';
import { CONTRACT_FILES, PRIMITIVES, GRID, readNavSections, starterFiles, readDirection, DIRECTION_DOC } from './design_starter/index.js';

// ---- a small HTML reader: elements with their attributes and parent, comments and script bodies dropped --------

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

function stripNoise(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, '$1$2')
    .replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, '$1$2');
}

/**
 * Every element: { tag, attrs: { name: value }, parent } in document order. An end tag closes the nearest open
 * element of its name; void and self-closed elements never open.
 */
export function tagsOf(html) {
  const out = [];
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
  for (const m of stripNoise(html).matchAll(re)) {
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at >= 0) stack.length = at;
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(/([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    }
    const el = { tag, attrs, parent: stack[stack.length - 1] || null };
    out.push(el);
    if (!m[4] && !VOID.has(tag)) stack.push(el);
  }
  return out;
}

/** The nearest ancestor of `el` with attribute `name`, or null. */
const ancestor = (el, name) => { for (let p = el.parent; p; p = p.parent) if (name in p.attrs) return p; return null; };
const within = (el, root) => { for (let p = el.parent; p; p = p.parent) if (p === root) return true; return false; };

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** A relative reference from file `from`, as an app path; null for anything not a file of the app. */
export function resolveRef(from, ref) {
  const r = String(ref || '').trim().split('#')[0].split('?')[0];
  if (!r || /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(r)) return null;
  const parts = dirOf(from) ? dirOf(from).split('/') : [];
  for (const seg of r.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (!parts.length) return { outside: true }; parts.pop(); } else parts.push(seg);
  }
  let p = parts.join('/');
  if (r.endsWith('/')) p = p ? `${p}/index.html` : 'index.html';
  return { path: p };
}

// ---- class checks (skills/designing-a-dms-design-system.md §8.0.6) ----------------------------------

const ARBITRARY = /(?:^|\s)((?:[\w-]+:)*!?-?([a-z][\w-]*?)-\[([^\]\s]+)\])/g;
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(|var\(--color-/i;
const LENGTH = /^-?[\d.]+(?:px|rem|em|pt)$/i;
const HEX = /#[0-9a-f]{3,8}\b/i;

/**
 * Problems in one class string: an arbitrary color (any utility), font or shadow; an arbitrary type size (text-[13px]:
 * type sizes are tokens); a hex color; a leading-zero opacity (/05). Arbitrary sizes elsewhere (max-w-[1200px]) are fine.
 */
export function classProblems(cls) {
  const found = [];
  for (const m of String(cls).matchAll(ARBITRARY)) {
    const [, whole, util, value] = m;
    const u = util.replace(/^-/, '');
    if (COLOR.test(value) || /^(?:font|shadow|drop-shadow)$/.test(u) || (u === 'text' && LENGTH.test(value))) found.push(whole);
  }
  for (const m of String(cls).matchAll(/(?:^|\s)(\S+\/0\d+)(?=\s|$)/g)) found.push(m[1]);
  if (!found.length && HEX.test(cls)) found.push(HEX.exec(cls)[0]);
  return found;
}

const STYLE_COLOR = /(?:^|;)\s*(?:color|background(?:-color)?|border(?:-[a-z]+)?-color|border|fill|stroke|outline-color)\s*:[^;]*(?:#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\()/i;

// ---- the check -------------------------------------------------------------------------------------------------

// What each page must say about the brand once design_create's scaffold is restyled (made_for_brand).
const MADE_FOR_BRAND = {
  'index.html': 'Write the brand summary from the brief: who it is for, how it feels, the decisions the pages below show.',
  'README.md': 'Fill in the brief, what the theme is and isn\'t designed for, and which pages prove it.',
  'tokens.js': 'Set the brand\'s colors, faces, type sizes and shape (keep the token names).',
  'design-system/theme.html': 'Show the brand\'s tokens with what each one is for: the palette by role, the faces and their sizes, in the brand\'s voice.',
  'design-system/layouts.html': 'Decide the brand\'s Layout (TopNav, SideNav or both; which band variants the site uses) and say which one the theme ships.',
  'design-system/components.html': 'Give each primitive the brand\'s treatment: its logo and wordmark, sample copy in its voice, its shapes and states. Remove nothing; change what the brand decides.',
  'design-system/patterns.html': 'Show the brand\'s own compositions, taken from its example pages (its hero, its card row, its contact block).',
};

// Sentences design_create's scaffold leaves for the agent to replace.
const PLACEHOLDERS = [
  /Replace (?:this|it) with the brief/,
  /Three or four sentences from the brief/,
  /A few paragraphs of real copy go here/,
  /<!--\s*(?:Who the brand is for|The pages and primitives this theme|Primitives and page kinds|what this example shows)/,
  /<span class="font-display text-h3">Brand<\/span>/,
];

/**
 * @param {{ path: string, text: string }[]} files the app's files, text decoded
 * @returns {{ ok, passed, failed, criteria: { id, title, ok, problems: { file, problem, fix }[] }[] }}
 */
export function checkDesignFiles(files, { name } = {}) {
  const byPath = new Map(files.map((f) => [f.path, f.text ?? '']));
  const htmlFiles = files.map((f) => f.path).filter((p) => /\.html?$/i.test(p)).sort();
  const criteria = [];
  const criterion = (id, title, problems) => {
    const capped = problems.length > 40 ? problems.slice(0, 40).concat([{ file: '(more)', problem: `${problems.length - 40} more`, fix: 'Fix the ones above and check again.' }]) : problems;
    criteria.push({ id, title, ok: problems.length === 0, problems: capped });
  };
  const tags = new Map(htmlFiles.map((p) => [p, tagsOf(byPath.get(p))]));
  const upOf = (p) => '../'.repeat(dirOf(p) ? dirOf(p).split('/').length : 0);

  // 1. contract files
  {
    const problems = [];
    for (const f of CONTRACT_FILES) {
      if (!byPath.has(f)) problems.push({ file: f, problem: 'missing', fix: `Write ${f} (docs_read skills/designing-a-dms-design-system.md, §7 and §8). design_create writes a starter of every contract file.` });
    }
    if (!htmlFiles.some((p) => p.startsWith('pages/'))) problems.push({ file: 'pages/', problem: 'no example page', fix: 'Add at least one pages/<name>.html built only from the primitives and patterns, and add it to SECTIONS in ds-nav.js.' });
    criterion('contract_files', 'Every file of the contract exists', problems);
  }

  // 2. the three scripts, in order; one @theme block
  {
    const problems = [];
    for (const p of htmlFiles) {
      const srcs = tags.get(p).filter((t) => t.tag === 'script' && t.attrs.src).map((t) => {
        if (t.attrs.src === '/_app/_dms/tailwind.js') return 'tailwind';
        const r = resolveRef(p, t.attrs.src);
        return r?.path === 'tokens.js' ? 'tokens' : r?.path === 'ds-nav.js' ? 'ds-nav' : null;
      });
      const at = (k) => srcs.indexOf(k);
      const up = upOf(p);
      const missing = ['tokens', 'tailwind', 'ds-nav'].filter((k) => at(k) < 0);
      if (missing.length) {
        problems.push({ file: p, problem: `doesn't load ${missing.map((k) => (k === 'tailwind' ? '/_app/_dms/tailwind.js' : `${k}.js`)).join(', ')}`,
          fix: `In <head>: <script src="${up}tokens.js"></script> then <script src="/_app/_dms/tailwind.js"></script>; last in <body>: <script src="${up}ds-nav.js"></script>.` });
      } else if (!(at('tokens') < at('tailwind') && at('tailwind') < at('ds-nav'))) {
        problems.push({ file: p, problem: 'loads the scripts out of order', fix: 'Order: tokens.js, then /_app/_dms/tailwind.js, then ds-nav.js (last in <body>).' });
      }
      if (/<style\b[^>]*text\/tailwindcss[^>]*>[\s\S]*?@theme\b/i.test(String(byPath.get(p)).replace(/<!--[\s\S]*?-->/g, ''))) {
        problems.push({ file: p, problem: 'has its own @theme block', fix: 'Keep the one @theme block in tokens.js; delete this copy and move any new token into tokens.js.' });
      }
    }
    const tokens = byPath.get('tokens.js');
    if (tokens != null) {
      const blocks = (tokens.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').match(/@theme(?:\s+[\w-]+)?\s*\{/g) || []).length;
      if (blocks !== 1) problems.push({ file: 'tokens.js', problem: `has ${blocks} @theme blocks`, fix: 'Keep exactly one @theme { ... } block, in the <style type="text/tailwindcss" id="dms-tokens"> the script adds.' });
      if (!/dms-tokens/.test(tokens)) problems.push({ file: 'tokens.js', problem: 'the style element has no id "dms-tokens"', fix: 'Set s.id = \'dms-tokens\' so the theme step finds the block.' });
    }
    criterion('script_order', 'Every page loads tokens.js, /_app/_dms/tailwind.js, ds-nav.js in that order; one @theme block, in tokens.js', problems);
  }

  // 3. ds-nav.js: every page in SECTIONS once, every listed page exists; pages don't mark aria-current themselves
  {
    const problems = [];
    const nav = byPath.get('ds-nav.js');
    if (nav == null) problems.push({ file: 'ds-nav.js', problem: 'missing', fix: 'Write ds-nav.js (docs_read skills/designing-a-dms-design-system.md, §7.0.2; design_create\'s starter has one).' });
    else {
      const { sections, error } = readNavSections(nav);
      if (error) problems.push({ file: 'ds-nav.js', problem: error, fix: 'Declare the pages as var SECTIONS = [{ label, dir, pages: [{ f, t }] }], plain values only.' });
      else {
        const listed = new Map();
        for (const s of sections) {
          const dir = String(s?.dir ?? '').replace(/^\/+|\/+$/g, '');
          const pages = Array.isArray(s?.pages) ? s.pages : [];
          if (!pages.length) problems.push({ file: 'ds-nav.js', problem: `section "${s?.label}" has no pages`, fix: 'Give it pages or remove it.' });
          for (const pg of pages) {
            const full = dir ? `${dir}/${pg?.f}` : String(pg?.f);
            if (!byPath.has(full)) problems.push({ file: 'ds-nav.js', problem: `lists ${full}, which isn't a file of the app`, fix: `Write ${full}, or fix its dir / f in SECTIONS.` });
            listed.set(full, (listed.get(full) || 0) + 1);
          }
        }
        for (const p of htmlFiles) {
          const n = listed.get(p) || 0;
          if (n === 0) problems.push({ file: p, problem: 'isn\'t in SECTIONS in ds-nav.js, so no link is active on it and no page links to it', fix: `Add { f: '${p.split('/').pop()}', t: '<title>' } to the section whose dir is '${dirOf(p)}'.` });
          if (n > 1) problems.push({ file: p, problem: `is listed ${n} times in SECTIONS, so ${n} links are active on it`, fix: 'List each page once.' });
        }
      }
    }
    for (const p of htmlFiles) {
      if (tags.get(p).some((t) => t.attrs.id === 'ds_nav' || t.attrs.id === 'ds_nav_panel')) {
        problems.push({ file: p, problem: 'carries the nav widget\'s markup', fix: 'Delete it: ds-nav.js adds the widget; the page only loads the script.' });
      }
      if (tags.get(p).some((t) => t.attrs['aria-current'] === 'page')) {
        problems.push({ file: p, problem: 'marks a link aria-current="page" in its own markup', fix: 'Only ds-nav.js marks the current page. Mark the active item of a nav demo with data-active.' });
      }
    }
    criterion('navigation', 'ds-nav.js lists every page once, so every link resolves and exactly one is active on each page', problems);
  }

  // 4. every relative link and file reference resolves
  {
    const problems = [];
    const seen = new Set();
    const report = (file, ref, why) => {
      if (seen.has(`${file}|${ref}`)) return;
      seen.add(`${file}|${ref}`);
      problems.push({ file, problem: `${ref} ${why}`, fix: 'Point it at a file of the app by a relative path, or write the file.' });
    };
    for (const p of htmlFiles) {
      for (const t of tags.get(p)) {
        for (const a of ['href', 'src']) {
          const v = t.attrs[a];
          if (!v || v.startsWith('#') || /^(?:mailto|tel|data|javascript):/i.test(v) || v.startsWith('/_app/_dms/')) continue;
          if (/^(?:https?:)?\/\//i.test(v)) { report(p, v, 'is on another site; the content origin refuses it'); continue; }
          if (v.startsWith('/')) { report(p, v, 'is an absolute path; use a relative one'); continue; }
          const r = resolveRef(p, v);
          if (r?.outside) report(p, v, 'points outside the app');
          else if (r && !byPath.has(r.path)) report(p, v, `isn't a file of the app (looked for ${r.path})`);
        }
      }
    }
    for (const [p, text] of byPath) {
      if (!/\.css$/i.test(p)) continue;
      for (const m of String(text).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
        if (/^(?:data:|#)/.test(m[1])) continue;
        const r = resolveRef(p, m[1]);
        if (!r) report(p, m[1], 'is not a file of the app');
        else if (!r.outside && !byPath.has(r.path)) report(p, m[1], `isn't a file of the app (looked for ${r.path})`);
      }
    }
    criterion('links_resolve', 'Every relative link and file reference resolves to a file of the app', problems);
  }

  // 5. token-only classes
  {
    const problems = [];
    for (const p of htmlFiles) {
      for (const t of tags.get(p)) {
        const found = classProblems(t.attrs.class || '');
        if (found.length) problems.push({ file: p, problem: `<${t.tag} class="…${found.join(' ')}…">`, fix: 'Use a token class (bg-primary, text-small, font-display, shadow-card; /5 not /05). A new value is a new token in tokens.js.' });
        if (t.attrs.style && STYLE_COLOR.test(t.attrs.style)) problems.push({ file: p, problem: `<${t.tag} style="${t.attrs.style.slice(0, 80)}">`, fix: 'Use a token class instead of an inline color.' });
      }
    }
    const nav = byPath.get('ds-nav.js');
    if (nav) {
      for (const m of nav.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) {
        const s = m[1] ?? m[2];
        if (!/\s/.test(s) || /[;:]/.test(s.replace(/(?:^|\s)[\w-]+:/g, ' '))) continue; // a class list, not inline CSS
        const found = classProblems(s);
        if (found.length) problems.push({ file: 'ds-nav.js', problem: `class "${found.join(' ')}"`, fix: 'Use token classes; the floating widget takes colors from var(--color-*).' });
      }
    }
    criterion('token_classes', 'Classes use tokens: no arbitrary colors, fonts, shadows or type sizes, no hex or inline colors', problems);
  }

  // 6. every primitive in components.html
  const comp = byPath.get('design-system/components.html');
  const compTags = comp != null ? tagsOf(comp) : [];
  {
    const problems = [];
    if (comp == null) problems.push({ file: 'design-system/components.html', problem: 'missing', fix: 'Write it: one section per primitive, marked data-primitive="<theme key>".' });
    else {
      const shown = new Set(compTags.map((t) => t.attrs['data-primitive']).filter(Boolean));
      for (const p of PRIMITIVES) {
        if (!shown.has(p.key)) problems.push({ file: 'design-system/components.html', problem: `no ${p.name} (theme key ${p.key})`, fix: `Add a section marked data-primitive="${p.key}" showing ${p.name} in the brand (docs_read skills/designing-a-dms-design-system.md, §7.5).` });
      }
    }
    criterion('primitives', 'Every primitive appears in components.html', problems);
  }

  // 7. both nav demos: an active level-2 item and an indicator
  {
    const problems = [];
    if (comp != null) {
      for (const key of ['topnav', 'sidenav']) {
        const roots = compTags.filter((t) => t.attrs['data-primitive'] === key);
        if (!roots.length) continue; // reported under primitives
        const inside = compTags.filter((t) => roots.some((r) => t === r || within(t, r)));
        if (!inside.some((t) => t.attrs['data-level'] === '2' && 'data-active' in t.attrs)) {
          problems.push({ file: 'design-system/components.html', problem: `the ${key} demo has no active level-2 item`, fix: `In the data-primitive="${key}" section, show an expanded parent and a level-2 item as the current page: data-level="2" data-active.` });
        }
        if (!inside.some((t) => 'data-indicator' in t.attrs)) {
          problems.push({ file: 'design-system/components.html', problem: `the ${key} demo has no indicator`, fix: `Mark the expand / submenu icon in the ${key} demo with data-indicator.` });
        }
      }
    }
    criterion('nav_levels', 'TopNav and SideNav demos show an active level-2 item and an indicator', problems);
  }

  // the variants layouts.html documents
  const lay = byPath.get('design-system/layouts.html');
  const layTags = lay != null ? tagsOf(lay) : [];
  const layoutVariants = new Set(layTags.map((t) => t.attrs['data-layout-variant']).filter(Boolean));
  const groupVariants = new Set(layTags.map((t) => t.attrs['data-group-variant']).filter(Boolean));

  // 8. every page shaped as a DMS page
  {
    const problems = [];
    for (const p of htmlFiles) {
      const t = tags.get(p);
      const layout = t.find((x) => x.attrs['data-layout']);
      if (!layout) problems.push({ file: p, problem: 'has no Layout (data-layout)', fix: 'Wrap the page in the Layout\'s outer element: <div data-layout="app|default|bare" class="...">.' });
      else if (layoutVariants.size && !layoutVariants.has(layout.attrs['data-layout'])) problems.push({ file: p, problem: `uses Layout "${layout.attrs['data-layout']}", which layouts.html doesn't show`, fix: `Use one of ${[...layoutVariants].join(', ')}, or add it to layouts.html (data-layout-variant="${layout.attrs['data-layout']}").` });
      const groups = t.filter((x) => x.attrs['data-layout-group']);
      if (!groups.length) problems.push({ file: p, problem: 'has no bands (data-layout-group)', fix: 'Put the content in LayoutGroup bands: <div data-layout-group="header|content|footer" class="..."> on each band\'s wrapper1.' });
      const odd = [...new Set(groups.map((g) => g.attrs['data-layout-group']).filter((v) => groupVariants.size && !groupVariants.has(v)))];
      if (odd.length) problems.push({ file: p, problem: `uses band variant ${odd.join(', ')}, which layouts.html doesn't show`, fix: `Use one of ${[...groupVariants].join(', ')}, or add a sample to layouts.html (data-group-variant="${odd[0]}").` });
      const loose = t.filter((x) => 'data-section' in x.attrs && !ancestor(x, 'data-layout-group'));
      if (loose.length) problems.push({ file: p, problem: `${loose.length} section(s) outside any band`, fix: 'Every section sits in a data-section-grid inside a data-layout-group band.' });
    }
    criterion('page_shape', 'Every page is shaped as a DMS page: a Layout, bands from layouts.html, sections inside them', problems);
  }

  // 9. layouts.html: variants and both tables
  {
    const problems = [];
    if (lay != null) {
      const has = (a) => layTags.some((t) => a in t.attrs);
      if (layoutVariants.size < 2) problems.push({ file: 'design-system/layouts.html', problem: 'fewer than two Layout variants', fix: 'Show each Layout (default, app, bare, ...) in a sample marked data-layout-variant="<name>".' });
      if (groupVariants.size < 2) problems.push({ file: 'design-system/layouts.html', problem: 'fewer than two LayoutGroup variants', fix: 'Show each band variant (header, content, footer, auth, ...) in a sample marked data-group-variant="<name>".' });
      if (!has('data-wrapper-table')) problems.push({ file: 'design-system/layouts.html', problem: 'no wrapper-class table', fix: 'Add the table of wrapper1 / wrapper2 / alignment per band variant, marked data-wrapper-table.' });
      if (!has('data-section-width')) problems.push({ file: 'design-system/layouts.html', problem: 'no section-width table', fix: 'Add the regular vs full-width table (layouts.centered / layouts.fullwidth), marked data-section-width.' });
    }
    criterion('layouts', 'layouts.html shows Layout and LayoutGroup variants, the wrapper-class table and section width', problems);
  }

  // 10. pages/ sections sit on the grid grid.html documents
  {
    const problems = [];
    let size = GRID.size;
    let spans = GRID.spans.map(String);
    const grid = byPath.get('design-system/grid.html');
    if (grid != null) {
      const spec = tagsOf(grid).find((t) => 'data-grid' in t.attrs);
      if (!spec) problems.push({ file: 'design-system/grid.html', problem: 'no grid spec', fix: `Mark the spec with data-grid data-grid-size="${GRID.size}" data-grid-spans="${GRID.spans.join(' ')}".` });
      else {
        size = Number(spec.attrs['data-grid-size']) || size;
        const s = String(spec.attrs['data-grid-spans'] || '').split(/[\s,]+/).filter(Boolean);
        if (s.length) spans = s;
      }
    }
    const has = (cls, c) => new RegExp(`(?:^|\\s)${c}(?=\\s|$)`).test(cls);
    const spanOk = (cls, n) => has(cls, `col-span-${size}`) && (Number(n) === size || has(cls, `md:col-span-${n}`));
    for (const p of htmlFiles.filter((f) => f.startsWith('pages/'))) {
      const t = tags.get(p);
      const sections = t.filter((x) => 'data-section' in x.attrs);
      if (!sections.length) { problems.push({ file: p, problem: 'has no sections (data-section)', fix: `Build it from sections on the grid: <div data-section-grid class="grid grid-cols-${size} gap-0"><div data-section data-size="${size}" class="col-span-${size} p-3">.` }); continue; }
      for (const g of t.filter((x) => 'data-section-grid' in x.attrs)) {
        const cols = [...String(g.attrs.class || '').matchAll(/(?:^|\s)(?:[\w-]+:)*grid-cols-(\S+)/g)].map((m) => m[1]);
        if (!cols.includes(String(size)) || cols.some((c) => c !== String(size))) problems.push({ file: p, problem: `a section grid uses grid-cols-${cols.join('/') || '(none)'}`, fix: `The documented grid is grid-cols-${size} gap-0.` });
      }
      for (const s of sections) {
        const cls = String(s.attrs.class || '');
        const n = s.attrs['data-size'];
        const label = `a section${n ? ` (data-size="${n}")` : ''}`;
        if (!ancestor(s, 'data-section-grid')) problems.push({ file: p, problem: `${label} isn't in a section grid`, fix: `Put it in <div data-section-grid class="grid grid-cols-${size} gap-0">.` });
        if (!n) problems.push({ file: p, problem: `a section has no data-size (class="${cls}")`, fix: `Give it data-size="<size>" from ${spans.join(', ')} and the matching col-span-${size} md:col-span-<size>.` });
        else if (!spans.includes(n)) problems.push({ file: p, problem: `${label}: ${n} isn't one of the grid's sizes`, fix: `Use one of ${spans.join(', ')} (grid.html's data-grid-spans), or add the size there and document it.` });
        else if (!spanOk(cls, n)) problems.push({ file: p, problem: `${label}'s class doesn't match its size (class="${cls}")`, fix: Number(n) === size ? `Use col-span-${size}.` : `Use col-span-${size} md:col-span-${n}.` });
        if (/(?:^|\s)(?:[\w-]+:)*(?:w|min-w|basis)-(?:\[|\d+\/\d+|\d)/.test(cls)) problems.push({ file: p, problem: `${label} sets its own width (class="${cls}")`, fix: 'Take the width from the column span only.' });
      }
    }
    criterion('grid', 'Sections on pages/ sit on the grid grid.html documents', problems);
  }

  // 11. made for the brand: no page left as design_create wrote it, no scaffold placeholder left
  {
    const problems = [];
    let appName = name;
    if (!appName) { try { appName = JSON.parse(byPath.get('dms-app.json') || '{}').name; } catch { /* no manifest */ } }
    const starter = appName ? new Map(starterFiles(appName).map((f) => [f.path, f.content])) : new Map();
    for (const [p, fix] of Object.entries(MADE_FOR_BRAND)) {
      if (starter.has(p) && byPath.has(p) && byPath.get(p) === starter.get(p)) problems.push({ file: p, problem: 'is still the scaffold design_create wrote', fix });
    }
    for (const p of htmlFiles.filter((f) => f.startsWith('pages/'))) {
      if (starter.has(p) && byPath.get(p) === starter.get(p)) problems.push({ file: p, problem: 'is still the scaffold design_create wrote', fix: 'Make it a page of this brand: the brief\'s content, in its voice, on the grid.' });
    }
    // the wireframe: its banner, logo and image placeholders (data-wireframe), its grey tokens
    for (const p of htmlFiles) {
      if (problems.some((x) => x.file === p)) continue;
      const left = [...new Set(tags.get(p).map((x) => x.attrs['data-wireframe']).filter((v) => v != null))];
      if (left.length) {
        problems.push({ file: p, problem: `still has wireframe placeholders (data-wireframe: ${left.join(', ')})`,
          fix: 'Redesign the page from DIRECTION.md: delete the WIREFRAME line, put the brand\'s logo (an SVG you write, or the file from upload_link) and real or designed images where the grey boxes are.' });
      }
    }
    if (byPath.has('tokens.js') && !problems.some((x) => x.file === 'tokens.js') && /WIREFRAME/.test(byPath.get('tokens.js'))) {
      problems.push({ file: 'tokens.js', problem: 'still has the wireframe\'s grey tokens (its WIREFRAME comment)', fix: 'Set every color, face and shape from DIRECTION.md, then delete the WIREFRAME comment.' });
    }
    for (const [p, text] of byPath) {
      if (!/\.(?:html?|md)$/i.test(p)) continue;
      if (problems.some((x) => x.file === p)) continue;
      const hit = PLACEHOLDERS.find((re) => re.test(text));
      if (hit) problems.push({ file: p, problem: `still has the scaffold's placeholder (${String(hit.source).replace(/\\/g, '').slice(0, 60)})`, fix: 'Replace it with the brand\'s own words from the brief, or remove it.' });
    }
    criterion('made_for_brand', 'Every page is made for this brand: none left as the scaffold or the wireframe, no placeholder copy', problems);
  }

  // 12. the direction: DIRECTION.md complete, each signature detail shown on a page, the README citing it
  {
    const problems = [];
    const md = byPath.get('DIRECTION.md');
    if (md == null) {
      problems.push({ file: 'DIRECTION.md', problem: 'missing', fix: `Write the direction (central idea, 3-5 signature details, type and color, references, what it is not), show it to the person, and save it as DIRECTION.md (docs_read ${DIRECTION_DOC}).` });
    } else {
      const d = readDirection(md);
      for (const p of d.problems) problems.push({ file: 'DIRECTION.md', problem: p, fix: `Follow the shape in ${DIRECTION_DOC}.` });
      const marked = new Map();
      for (const p of htmlFiles) {
        for (const t of tags.get(p)) {
          const v = t.attrs['data-signature'];
          if (v) for (const s of v.split(/\s+/)) if (!marked.has(s)) marked.set(s, p);
        }
      }
      for (const det of d.details) {
        if (!marked.has(det.slug)) {
          problems.push({ file: 'DIRECTION.md', problem: `the signature detail "${det.name}" (\`${det.slug}\`) appears on no page`,
            fix: `Show it where it belongs (a page in pages/, a pattern, the component it changes) and mark that element data-signature="${det.slug}".` });
        }
      }
      const known = new Set(d.details.map((x) => x.slug));
      for (const [s, p] of marked) {
        if (d.details.length && !known.has(s)) problems.push({ file: p, problem: `data-signature="${s}" names no signature detail in DIRECTION.md`, fix: `Use one of ${[...known].join(', ')}, or add the detail to DIRECTION.md.` });
      }
    }
    const readme = byPath.get('README.md');
    if (readme != null && !/DIRECTION\.md/.test(readme)) problems.push({ file: 'README.md', problem: 'doesn\'t cite DIRECTION.md', fix: 'Say in the README that the system starts from DIRECTION.md, and link it.' });
    criterion('direction', 'DIRECTION.md states the direction, every signature detail shows on a page (data-signature), and the README cites it', problems);
  }

  const failed = criteria.filter((c) => !c.ok).length;
  return { ok: failed === 0, passed: criteria.length - failed, failed, criteria };
}

/** A row's time (ISO, or SQLite's "YYYY-MM-DD HH:MM:SS" in UTC) in ms, or NaN. */
export function timeOf(v) {
  if (v instanceof Date) return v.getTime();
  const s = String(v ?? '');
  if (/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(s)) return Date.parse(`${s.replace(' ', 'T')}Z`);
  return Date.parse(s);
}

// a page shows these too: a change to one is a change to every page
const SHARED = ['tokens.js', '_shared.css', 'ds-nav.js'];

/**
 * The judged criterion: was each page screenshotted, at desktop and mobile width, after its last change (its own file,
 * or tokens.js / _shared.css / ds-nav.js)? Advisory: reported, never a failure.
 * @param {{ path, updated_at }[]} files  @param {{ [path]: { desktop?, mobile? } } | null} shots (null: unknown)
 */
export function lookedAt(files, shots) {
  const pages = files.filter((f) => /\.html?$/i.test(f.path)).map((f) => f.path).sort();
  const at = new Map(files.map((f) => [f.path, timeOf(f.updated_at)]));
  const shared = Math.max(0, ...SHARED.map((p) => at.get(p)).filter((n) => Number.isFinite(n)));
  const problems = [];
  if (shots == null) {
    problems.push({ file: '(all pages)', problem: 'this server keeps no record of screenshots (no screenshot route)', fix: 'Ask the person to look at each page at desktop and phone width and tell you what is wrong.' });
  } else {
    for (const p of pages) {
      const changed = Math.max(at.get(p) || 0, shared);
      const s = shots[p] || {};
      const missing = ['desktop', 'mobile'].filter((w) => !(timeOf(s[w]) >= changed - 1000));
      if (missing.length) {
        problems.push({ file: p, problem: s.desktop || s.mobile ? `not screenshotted at ${missing.join(' and ')} width since it last changed` : 'never screenshotted',
          fix: `page_screenshot { app, file: "${p}" } (both widths), list what is wrong against DIRECTION.md, fix it, and screenshot again.` });
      }
    }
  }
  return { id: 'looked_at', title: 'Every page was looked at (page_screenshot, desktop and mobile) after its last change', ok: problems.length === 0, advisory: true, problems };
}

/** design_check over the API: the static app's files, then checkDesignFiles. */
export async function checkDesign(config, pattern) {
  const { listFiles } = await import('./site.js');
  const all = await listFiles(config, pattern, { withContent: true });
  const files = all.map((f) => ({
    path: f.path,
    text: f.encoding === 'base64' ? (/\.(?:html?|js|css|md|json)$/i.test(f.path) ? Buffer.from(f.content || '', 'base64').toString('utf8') : '') : String(f.content || ''),
  }));
  const result = checkDesignFiles(files, { name: pattern.data.name });
  // the screenshots the server recorded for this app's files (dms-server src/screenshot); null on an older server
  let shots = null;
  try {
    const { api } = await import('./themes.js');
    const { getInstance } = await import('@availabs/dms/src/utils/type-utils.js');
    shots = (await api(config, 'GET', `/_dms/screenshot/${encodeURIComponent(config.app)}/shots?static_app=${encodeURIComponent(getInstance(pattern.type))}`)).shots || {};
  } catch (e) { if (e.status !== 404) throw e; }
  const looked = lookedAt(all, shots);
  const unlooked = looked.problems.length;
  return {
    app: pattern.data.name,
    ...result,
    criteria: [...result.criteria, looked],
    summary: (result.ok
      ? `All ${result.passed} criteria pass. design_check judges only what a script can; look at every page, then review with the user (docs_read skills/designing-a-dms-design-system.md, §10).`
      : `${result.failed} of ${result.criteria.length} criteria fail: ${result.criteria.filter((c) => !c.ok).map((c) => c.id).join(', ')}.`)
      + (unlooked ? ` Advisory (looked_at): ${unlooked} page(s) not screenshotted since their last change.` : ' Every page was screenshotted after its last change.'),
    // what to read after the design and its theme: the pages (design_to_live_page_round_2.md, P7)
    ...readNextPages(result.ok
      ? 'Next the theme (docs_read skills/translating-design-system-to-dms-theme.md), then the live pages.'
      : 'Fix the failing criteria first; after the design and its theme come the live pages.'),
  };
}
