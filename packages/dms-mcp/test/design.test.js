// design_create's starter, design_check and theme_check's design warnings (agent-design-systems-full-method.md, P3-P5).
// Run: npm test (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { starterFiles, CONTRACT_FILES, PRIMITIVES, readNavSections, directionMarkdown, readDirection } from '../src/design_starter.js';
import { checkDesignFiles, tagsOf, resolveRef, classProblems, lookedAt, timeOf } from '../src/design_check.js';
import { designWarnings, publishGate } from '../src/themes.js';

const NAME = 'Harbor Bakery';
const scaffold = () => starterFiles(NAME).map((f) => ({ path: f.path, text: f.content }));
const byId = (r, id) => r.criteria.find((c) => c.id === id);

/** Run ds-nav.js as a browser would at `path`: every link it renders, with whether it is marked current. */
function runNav(js, pagePath) {
  const html = [];
  const slots = {};
  const el = () => ({ style: {}, set innerHTML(v) { html.push(v); }, addEventListener() {}, setAttribute() {}, getAttribute() {}, contains: () => false });
  const document = {
    body: { appendChild() {} },
    querySelectorAll: (sel) => { const k = /data-ds-nav="(\w+)"/.exec(sel)[1]; return [(slots[k] ||= el())]; },
    createElement: el,
    getElementById: () => el(),
    addEventListener() {},
  };
  vm.runInNewContext(js, { document, location: { pathname: `/_app/site/design/${pagePath}` } }, { timeout: 1000 });
  const links = [];
  for (const h of html) for (const t of tagsOf(h)) if (t.tag === 'a' && 'data-ds-link' in t.attrs) links.push({ href: t.attrs.href, current: t.attrs['aria-current'] === 'page' });
  return { links, html: html.join('\n') };
}

test('the starter has every file of the contract, and an example page', () => {
  const paths = starterFiles(NAME).map((f) => f.path);
  for (const f of CONTRACT_FILES) assert.ok(paths.includes(f), f);
  assert.ok(paths.some((p) => /^pages\/.+\.html$/.test(p)));
  assert.ok(paths.includes('dms-app.json'));
});

test('every page loads tokens.js, then tailwind, then ds-nav.js; only the entry loads the bridge', () => {
  for (const f of scaffold().filter((x) => x.path.endsWith('.html'))) {
    const srcs = tagsOf(f.text).filter((t) => t.tag === 'script').map((t) => t.attrs.src);
    const up = f.path.includes('/') ? '../' : '';
    const want = [`${up}tokens.js`, '/_app/_dms/tailwind.js', ...(f.path === 'index.html' ? ['/_app/_dms/bridge.js'] : []), `${up}ds-nav.js`];
    assert.deepEqual(srcs, want, f.path);
  }
});

test('components.html marks every primitive, and both navs show an active level 2 and the indicator', () => {
  const comp = scaffold().find((f) => f.path === 'design-system/components.html').text;
  const t = tagsOf(comp);
  for (const p of PRIMITIVES) assert.ok(t.some((x) => x.attrs['data-primitive'] === p.key), p.key);
  for (const key of ['topnav', 'sidenav']) {
    const root = t.find((x) => x.attrs['data-primitive'] === key);
    const inside = (x) => { for (let p = x.parent; p; p = p.parent) if (p === root) return true; return false; };
    assert.ok(t.some((x) => inside(x) && x.attrs['data-level'] === '2' && 'data-active' in x.attrs), key);
    assert.ok(t.some((x) => inside(x) && 'data-indicator' in x.attrs), key);
  }
  // only ds-nav.js marks aria-current
  for (const f of scaffold().filter((x) => x.path.endsWith('.html'))) assert.ok(!/aria-current/.test(f.text), f.path);
});

test('ds-nav.js, run on every page: every link resolves and exactly the current page is marked', () => {
  const files = scaffold();
  const paths = new Set(files.map((f) => f.path));
  const js = files.find((f) => f.path === 'ds-nav.js').text;
  assert.ok(readNavSections(js).sections.length >= 3);
  const pages = files.filter((f) => f.path.endsWith('.html')).map((f) => f.path);
  for (const p of pages) {
    const { links } = runNav(js, p);
    assert.ok(links.length > 0, p);
    for (const l of links) assert.ok(paths.has(resolveRef(p, l.href).path), `${p}: ${l.href}`);
    const current = links.filter((l) => l.current).map((l) => resolveRef(p, l.href).path);
    assert.deepEqual(current, [p], `${p}: exactly one aria-current link, to itself`);
  }
  // the root's address may end in a slash
  const root = runNav(js, '');
  assert.deepEqual(root.links.filter((l) => l.current).map((l) => l.href), ['index.html']);
});

test('ds-nav.js renders only token classes', () => {
  const files = scaffold();
  const { html } = runNav(files.find((f) => f.path === 'ds-nav.js').text, 'design-system/grid.html');
  for (const t of tagsOf(html)) assert.ok(!/-\[|#[0-9a-f]{3}/i.test(t.attrs.class || ''), t.attrs.class);
});

test('design_check passes the untouched starter on every structural criterion, and fails made_for_brand and direction', () => {
  const r = checkDesignFiles(scaffold());
  assert.deepEqual(r.criteria.filter((c) => !c.ok).map((c) => c.id), ['made_for_brand', 'direction'], JSON.stringify(r.criteria.filter((c) => !c.ok), null, 2));
  assert.ok(r.criteria.length >= 12);
  assert.ok(byId(r, 'direction').problems.some((p) => p.file === 'DIRECTION.md' && p.problem === 'missing'));
  const mb = byId(r, 'made_for_brand');
  for (const f of ['index.html', 'README.md', 'tokens.js', 'design-system/theme.html', 'design-system/layouts.html', 'design-system/components.html', 'design-system/patterns.html', 'pages/home.html']) {
    assert.ok(mb.problems.some((p) => p.file === f && /still the scaffold/.test(p.problem) && p.fix), f);
  }
  // grid.html, ds-nav.js and _shared.css may keep their structure; grid.html still loses the wireframe line and logo
  assert.ok(!mb.problems.some((p) => ['design-system/grid.html', 'ds-nav.js', '_shared.css'].includes(p.file) && /still the scaffold/.test(p.problem)));
  assert.ok(mb.problems.some((p) => p.file === 'design-system/grid.html' && /wireframe placeholders \(data-wireframe: banner, logo\)/.test(p.problem)));
});

const DIRECTION = {
  central_idea: 'Bread as a harbor town\'s daily clock: every page reads like the chalkboard by the door at 6 am.',
  signature_details: [
    { name: 'Chalkboard band', what: 'a dark band with hand-set type for the day\'s bake', theme: 'a layoutGroup variant' },
    { name: 'Flour dust edge', slug: 'flour_edge', what: 'a soft speckled rule under section titles' },
    'Ticket stubs (`ticket_stub`): prices on torn-paper pills',
  ],
  type_and_color: 'A slab serif for headings, a warm grotesk for text; flour white, crust brown, harbor blue for actions.',
  references: ['Tartine\'s menu boards: the hand-set daily list', 'Ferry timetables: bold numerals, ruled rows'],
  not: ['rustic clip-art', 'a pastel cupcake shop'],
};

test('the direction: fields or markdown become DIRECTION.md; incomplete ones are refused with the guide', () => {
  const { md, details } = directionMarkdown(NAME, DIRECTION);
  assert.deepEqual(details.map((d) => d.slug), ['chalkboard_band', 'flour_edge', 'ticket_stub']);
  for (const h of ['## Central idea', '## Signature details', '## Type and color', '## References', '## What it is not']) assert.ok(md.includes(h), h);
  assert.deepEqual(readDirection(md).problems, []);
  assert.deepEqual(directionMarkdown(NAME, md).details.map((d) => d.slug), ['chalkboard_band', 'flour_edge', 'ticket_stub'], 'markdown round trip');
  assert.throws(() => directionMarkdown(NAME, undefined), /needs a direction.*skills\/designing-a-dms-design-system\.md/s);
  assert.throws(() => directionMarkdown(NAME, { ...DIRECTION, signature_details: DIRECTION.signature_details.slice(0, 2) }), /2 signature details; name three to five/);
  assert.throws(() => directionMarkdown(NAME, { ...DIRECTION, signature_details: [...DIRECTION.signature_details, 'a', 'b', 'c'] }), /6 signature details/);
  assert.throws(() => directionMarkdown(NAME, { ...DIRECTION, references: ['one'] }), /1 references/);
  assert.throws(() => directionMarkdown(NAME, { ...DIRECTION, not: [] }), /What it is not/);
  assert.throws(() => directionMarkdown(NAME, '## Central idea\n\nOne line.'), /Signature details/);
});

test('the scaffold is a wireframe: grey tokens, neutral copy, no food words', () => {
  const all = scaffold().map((f) => f.text).join('\n');
  assert.ok(!/sourdough|brioche|croissant|loaf|loaves|bakery|bread|pastr|harbor/i.test(all.replaceAll(NAME, '')), 'no bakery words');
  const tokens = scaffold().find((f) => f.path === 'tokens.js').text;
  for (const m of tokens.matchAll(/--color-[\w-]+:\s*#([0-9a-f]{6})/g)) {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    assert.ok(r === g && g === b, `${m[0]} is grey`);
  }
  for (const f of scaffold().filter((x) => x.path.endsWith('.html'))) assert.ok(/data-wireframe="banner"/.test(f.text), f.path);
  assert.ok(/DIRECTION\.md/.test(scaffold().find((f) => f.path === 'README.md').text));
});

test('direction criterion: each signature detail marked on a page, markers name a detail, the README cites it', () => {
  const dir = directionMarkdown(NAME, DIRECTION).md;
  const files = [...scaffold(), { path: 'DIRECTION.md', text: dir }];
  let d = byId(checkDesignFiles(files), 'direction');
  assert.equal(d.problems.length, 3, JSON.stringify(d.problems));
  assert.ok(d.problems.every((p) => /appears on no page/.test(p.problem) && /data-signature=/.test(p.fix)));
  const marked = files.map((f) => (f.path === 'pages/home.html' ? { ...f, text: f.text.replace('<main class="min-w-0 flex-1">', '<main class="min-w-0 flex-1"><div data-signature="chalkboard_band flour_edge"></div><span data-signature="ticket_stub"></span><i data-signature="stray"></i>') } : f));
  d = byId(checkDesignFiles(marked), 'direction');
  assert.deepEqual(d.problems.map((p) => p.problem), ['data-signature="stray" names no signature detail in DIRECTION.md']);
  const noCite = marked.map((f) => (f.path === 'README.md' ? { ...f, text: f.text.replace(/DIRECTION\.md/g, 'the brief') } : f));
  assert.ok(byId(checkDesignFiles(noCite), 'direction').problems.some((p) => p.file === 'README.md'));
});

test('looked_at: advisory, per page, both widths, after the page or a shared file last changed', () => {
  const files = [
    { path: 'index.html', updated_at: '2026-12-15 10:00:00' }, { path: 'pages/home.html', updated_at: '2026-12-15T10:05:00.000Z' },
    { path: 'design-system/theme.html', updated_at: '2026-12-15 10:00:00' }, { path: 'tokens.js', updated_at: '2026-12-15 09:00:00' },
  ];
  assert.equal(timeOf('2026-12-15 10:00:00'), Date.parse('2026-12-15T10:00:00Z'));
  const shots = {
    'index.html': { desktop: '2026-12-15T10:01:00Z', mobile: '2026-12-15T10:01:00Z' },
    'pages/home.html': { desktop: '2026-12-15T10:01:00Z', mobile: '2026-12-15T10:06:00Z' },
  };
  const r = lookedAt(files, shots);
  assert.equal(r.advisory, true);
  assert.deepEqual(r.problems.map((p) => [p.file, p.problem]), [
    ['design-system/theme.html', 'never screenshotted'],
    ['pages/home.html', 'not screenshotted at desktop width since it last changed'],
  ]);
  // a token change makes every page due again
  const r2 = lookedAt([...files.filter((f) => f.path !== 'tokens.js'), { path: 'tokens.js', updated_at: '2026-12-15 11:00:00' }], shots);
  assert.equal(r2.problems.length, 3);
  assert.equal(lookedAt(files, null).problems.length, 1, 'an older server: one note, not a failure per page');
});

test('made_for_brand: an edited page that keeps a placeholder still fails; a made one passes', () => {
  const files = scaffold().map((f) => ({ ...f, text: f.path === 'design-system/grid.html' || !/\.(html|md|js)$/.test(f.path) || f.path === 'ds-nav.js' ? f.text : f.text + '\n<!-- made for the brand -->' }));
  const r = checkDesignFiles(files);
  const mb = byId(r, 'made_for_brand');
  assert.ok(mb.problems.some((p) => p.file === 'index.html' && /placeholder/.test(p.problem)));
  assert.ok(mb.problems.some((p) => p.file === 'README.md' && /placeholder/.test(p.problem)));
  assert.ok(mb.problems.some((p) => p.file === 'design-system/components.html' && /placeholder/.test(p.problem)));
  const clean = [...files, { path: 'DIRECTION.md', text: directionMarkdown(NAME, DIRECTION).md }].map((f) => ({ ...f, text: f.text
    .replace(/<div data-wireframe="banner"[^>]*>[^<]*<\/div>\n?/g, '')
    .replace(/ data-wireframe="(?:logo|image)"/g, '')
    .replace(/\/\* WIREFRAME:[^]*?\*\//, '')
    .replace('<main class="min-w-0 flex-1">', f.path === 'pages/home.html' ? '<main class="min-w-0 flex-1"><div data-signature="chalkboard_band flour_edge ticket_stub"></div>' : '<main class="min-w-0 flex-1">')
    .replace(/Replace (?:this|it) with the brief('s words)?/g, 'Bread for the harbor.')
    .replace(/Three or four sentences from the brief/g, 'Our bakers')
    .replace(/A few paragraphs of real copy go here/g, 'Since 1950')
    .replace(/<!--\s*(Who the brand is for|The pages and primitives this theme|Primitives and page kinds|what this example shows)[^]*?-->/g, 'Written.')
    .replace(/<span class="font-display text-h3">Brand<\/span>/g, '<span class="font-display text-h3">Harbor Bakery</span>') }));
  const r2 = checkDesignFiles(clean);
  assert.equal(byId(r2, 'made_for_brand').ok, true, JSON.stringify(byId(r2, 'made_for_brand').problems));
  assert.equal(r2.ok, true, JSON.stringify(r2.criteria.filter((c) => !c.ok).map((c) => c.id)));
});

test('design_check fails a broken copy, naming the file and the fix', () => {
  const files = scaffold();
  const edit = (path, fn) => { const f = files.find((x) => x.path === path); f.text = fn(f.text); };
  // a contract file gone
  files.splice(files.findIndex((f) => f.path === 'design-system/patterns.html'), 1);
  // scripts out of order on one page
  edit('design-system/grid.html', (t) => t.replace('<script src="../tokens.js"></script>\n<script src="/_app/_dms/tailwind.js"></script>', '<script src="/_app/_dms/tailwind.js"></script>\n<script src="../tokens.js"></script>'));
  // an arbitrary color and size, and a hex in a class
  edit('design-system/theme.html', (t) => t.replace('class="h-16 bg-primary"', 'class="h-16 bg-[#ff0066] text-[13px]"'));
  // a primitive and the SideNav's active level 2 gone
  edit('design-system/components.html', (t) => t.replace('data-primitive="map"', '').replace(/(<section[^>]*data-primitive="sidenav"[\s\S]*?data-level="2") data-active/, '$1'));
  // a section off the grid, and a page not in the nav
  edit('pages/home.html', (t) => t.replace('data-size="8" class="col-span-12 md:col-span-8', 'data-size="5" class="col-span-12 md:col-span-5').replace('data-size="4" class="col-span-12 md:col-span-4', 'data-size="4" class="col-span-12 md:col-span-6'));
  // a page's own markup marking aria-current, and a page with no Layout
  edit('index.html', (t) => t.replace('data-layout="app"', '').replace('<a class="text-primary', '<a aria-current="page" class="text-primary'));
  files.push({ path: 'pages/about.html', text: files.find((f) => f.path === 'pages/home.html').text });
  // a broken link
  edit('index.html', (t) => t.replace('href="pages/home.html"', 'href="pages/hom.html"'));
  // the wrapper table gone
  edit('design-system/layouts.html', (t) => t.replace(' data-wrapper-table', ''));

  const r = checkDesignFiles(files);
  assert.equal(r.ok, false);
  const fails = Object.fromEntries(r.criteria.map((c) => [c.id, c]));
  assert.ok(fails.contract_files.problems.some((p) => p.file === 'design-system/patterns.html'));
  assert.ok(fails.script_order.problems.some((p) => p.file === 'design-system/grid.html' && /order/.test(p.problem)));
  assert.ok(fails.token_classes.problems.some((p) => p.file === 'design-system/theme.html' && /bg-\[#ff0066\]/.test(p.problem) && /text-\[13px\]/.test(p.problem)));
  assert.ok(fails.primitives.problems.some((p) => /map/.test(p.problem) && /data-primitive="map"/.test(p.fix)));
  assert.ok(fails.nav_levels.problems.some((p) => /sidenav/.test(p.problem)));
  assert.ok(!fails.nav_levels.problems.some((p) => /topnav/.test(p.problem)));
  assert.ok(fails.grid.problems.some((p) => p.file === 'pages/home.html' && /5 isn't one of/.test(p.problem)));
  assert.ok(fails.grid.problems.some((p) => p.file === 'pages/home.html' && /doesn't match its size/.test(p.problem)));
  assert.ok(fails.page_shape.problems.some((p) => p.file === 'index.html' && /no Layout/.test(p.problem)));
  assert.ok(fails.navigation.problems.some((p) => p.file === 'index.html' && /aria-current/.test(p.problem)));
  assert.ok(fails.navigation.problems.some((p) => p.file === 'pages/about.html' && /SECTIONS/.test(p.problem)));
  assert.ok(fails.navigation.problems.some((p) => p.file === 'ds-nav.js' && /patterns\.html/.test(p.problem)));
  assert.ok(fails.links_resolve.problems.some((p) => p.file === 'index.html' && /hom\.html/.test(p.problem)));
  assert.ok(fails.layouts.problems.some((p) => /wrapper-class/.test(p.problem)));
  for (const c of r.criteria.filter((x) => !x.ok)) for (const p of c.problems) assert.ok(p.file && p.problem && p.fix, JSON.stringify(p));
});

test('design_check reads SECTIONS as data: the docs\' style, a doubly listed page, code in the list', () => {
  const files = scaffold();
  const nav = files.find((f) => f.path === 'ds-nav.js');
  // the docs' own ds-nav.js (the design skill's §7.0.2): bare keys, single quotes, trailing commas, comments
  const docsStyle = `(function () {
  var TITLE = 'Harbor design system';
  var SECTIONS = [
    { label: 'Design system', dir: '', pages: [
      { f: 'index.html', t: 'Overview' } ] },  // the root
    { label: 'Foundations', dir: 'design-system', pages: [
      { f: 'theme.html', t: 'Theme tokens' }, { f: 'layouts.html', t: 'Layouts' },
      { f: 'grid.html', t: 'Grid' }, { f: 'components.html', t: 'Components' },
      { f: 'patterns.html', t: "Patterns: it's [all] here" } ] },
    /* examples */
    { label: 'Example pages', dir: 'pages', pages: [
      { f: 'home.html', t: 'Home' }, ] },
  ];
})();`;
  assert.equal(readNavSections(docsStyle).sections[1].pages[4].t, "Patterns: it's [all] here");
  nav.text = docsStyle;
  assert.ok(byId(checkDesignFiles(files), 'navigation').ok);
  nav.text = docsStyle.replace("{ f: 'grid.html', t: 'Grid' }", "{ f: 'grid.html', t: 'Grid' }, { f: 'grid.html', t: 'Grid again' }");
  assert.ok(byId(checkDesignFiles(files), 'navigation').problems.some((p) => p.file === 'design-system/grid.html' && /2 times/.test(p.problem)));
  nav.text = docsStyle.replace("dir: 'pages'", 'dir: PAGES_DIR');
  assert.ok(byId(checkDesignFiles(files), 'navigation').problems.some((p) => /plain/.test(p.problem)));
});

test('token classes: colors, fonts, shadows, type sizes and /05 fail; arbitrary sizes pass', () => {
  for (const bad of ['bg-[#1f4e79]', 'text-[rgb(0,0,0)]', "font-['Harbor_Sans']", 'shadow-[0_1px_2px_black]', 'text-[13px]', 'hover:border-[var(--color-line)]', 'bg-primary/05', 'border-[#ccc]']) {
    assert.ok(classProblems(`flex ${bad} p-4`).length, bad);
  }
  for (const good of ['max-w-[1200px]', 'h-[72px]', 'grid-cols-[1fr_240px]', 'bg-primary/10', 'text-h2', 'md:col-span-6']) {
    assert.deepEqual(classProblems(`flex ${good}`), [], good);
  }
});

test('theme_check warns about each key the design covers that the theme leaves at the default', () => {
  const files = new Map(scaffold().map((f) => [f.path, f.text]));
  const keys = designWarnings({}, files).map((w) => w.key);
  for (const k of ['layout', 'layoutGroup', 'topnav', 'sidenav', 'pages.sectionArray', 'button', 'dataCard', 'lexical', 'multiselect', 'map']) assert.ok(keys.includes(k), k);
  assert.equal(new Set(keys).size, keys.length);
  const theme = {
    layout: { options: { activeStyle: 0 }, styles: [{ name: 'default', wrapper: 'flex' }] },
    topnav: { options: { activeStyle: 0 }, styles: [{ name: 'default' }] }, // a style with no keys changes nothing
    topNav: { styles: [{ navitem: 'x' }] }, // not read by the library
    button: { styles: [{ button: 'px-4' }] },
    pages: { sectionArray: { styles: [{ gridSize: 12 }] } },
  };
  const w = designWarnings(theme, files);
  const k2 = w.map((x) => x.key);
  assert.ok(!k2.includes('layout') && !k2.includes('button') && !k2.includes('pages.sectionArray'));
  assert.ok(k2.includes('topnav') && k2.includes('sidenav'));
  assert.ok(w.some((x) => x.key === 'topNav' && /reads topnav/.test(x.message)));
  // no design files, no warnings beyond misnamed keys
  assert.deepEqual(designWarnings({}, new Map()), []);
});

test('the MCP server offers design_check and page_screenshot in remote mode too', async () => {
  const { createDmsMcpServer } = await import('../src/server.js');
  const tools = Object.keys(createDmsMcpServer({ remote: true })._registeredTools);
  for (const t of ['design_create', 'design_check', 'theme_check', 'page_screenshot']) assert.ok(tools.includes(t), t);
});

test('theme_publish refuses keys the design shows but the theme leaves at the default, unless kept on purpose', () => {
  const files = new Map(scaffold().map((f) => [f.path, f.text]));
  const w = designWarnings({ topNav: {}, button: { styles: [{ name: 'default', button: 'bg-primary' }] } }, files);
  const msg = publishGate(w);
  assert.match(msg, /^Not published/);
  assert.match(msg, /sidenav/);
  assert.match(msg, /topNav/);
  assert.doesNotMatch(msg, /\bbutton\b,/);
  // kept on purpose: each key with its reason (design_to_live_page_fixes.md, P6)
  const keys = Object.fromEntries(w.map((x) => x.key).filter((k) => k !== 'topNav').map((k) => [k, `checked ${k} against components.html: same look`]));
  assert.match(publishGate(w, keys), /topNav/); // a misnamed key can't be kept
  assert.equal(publishGate(w.filter((x) => x.key !== 'topNav'), keys), null);
  assert.equal(publishGate([]), null);
});
