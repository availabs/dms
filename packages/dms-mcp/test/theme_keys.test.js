// theme_check's unread keys (P3) and keep_default's reasons (P6) of design_to_live_page_fixes.md, and the rich-text
// offer a theme makes for buttons and text styles (P4). Run: npm test (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unreadKeys, keepDefaultReasons, publishGate, SECTION_ARRAY_KEYS } from '../src/themes.js';
import { gridOffer, inlineOffer, pageButtonStyles } from '../src/pages.js';

test('SECTION_ARRAY_KEYS covers every key of the library\'s sectionArray style', () => {
  const file = fileURLToPath(import.meta.resolve('@availabs/dms/src/patterns/page/components/sections/sectionArray.theme.jsx'));
  const text = readFileSync(file, 'utf8');
  const style = /styles":\s*\[\s*\{([\s\S]*?)\n    \}\n  \]/.exec(text)?.[1] || '';
  const keys = [...style.matchAll(/^ {6}([A-Za-z_]+):/gm)].map((m) => m[1]);
  assert.ok(keys.length > 20, `read ${keys.length} keys`);
  for (const k of keys) assert.ok(SECTION_ARRAY_KEYS.has(k), `${k} is a library key the check doesn't know`);
  assert.ok(keys.includes('shadows'), 'the library offers card shadows');
});

test('theme_check warns about keys nothing reads: legacy border presets, shadow, flat keys beside styles', () => {
  const w = unreadKeys({
    pages: { sectionArray: { styles: [{ name: 'default', border: { none: '', full: 'border-2 shadow-[6px_6px_0_0_#000]' }, shadow: 'x', cardShadow: 'y', shadows: { none: '', cut: 'shadow-[4px_4px_0_0_#000]' } }] } },
    button: { button: 'bg-red-500', styles: [{ name: 'default' }] },
    textSettings: { eyebrow: 'uppercase' },
  });
  const keys = w.map((x) => x.key);
  assert.ok(keys.includes('pages.sectionArray.styles[0].border'), keys.join());
  assert.match(w.find((x) => x.key === 'pages.sectionArray.styles[0].border').message, /legacy border presets.*shadows/s);
  assert.ok(keys.includes('pages.sectionArray.styles[0].shadow'));
  assert.ok(keys.includes('pages.sectionArray.styles[0].cardShadow'));
  assert.ok(keys.includes('button.button'));
  assert.ok(keys.includes('textSettings'));
  assert.ok(!keys.some((k) => /shadows/.test(k)), 'shadows is read');
  // a theme writing only what the library reads: no warnings
  assert.deepEqual(unreadKeys({ pages: { sectionArray: { styles: [{ name: 'default', borderSides: { top: 'border-t' }, shadows: { none: '' }, border: { none: '' } }] } } }), []);
  assert.deepEqual(unreadKeys({}), []);
});

test('keep_default: a reason per key; the list form and empty reasons are refused', () => {
  const list = keepDefaultReasons(['map', 'tabs']);
  assert.equal(list.keep.size, 0);
  assert.match(list.problems[0], /"map": "<why/);
  const r = keepDefaultReasons({ map: 'the site has no map sections', tabs: 'ok', input: 'input' });
  assert.deepEqual([...r.keep.keys()], ['map']);
  assert.equal(r.problems.length, 2);
  const w = [{ key: 'map', message: '' }, { key: 'tabs', message: '' }];
  assert.match(publishGate(w, ['map', 'tabs']), /keep_default takes each key with its reason/);
  assert.match(publishGate(w, { map: 'the site has no map sections' }), /tabs/);
  assert.equal(publishGate(w, { map: 'the site has no map sections', tabs: 'components.html shows the library\'s underline tabs' }), null);
});

test('a theme\'s card shadows, button styles and text styles, merged over the library\'s', async () => {
  assert.deepEqual(gridOffer({}).shadows, ['none', 'sm', 'md']);
  const cut = { pages: { sectionArray: { styles: [{ name: 'default', shadows: { cutout: 'shadow-[6px_6px_0_0_var(--ink)]' } }] } } };
  assert.deepEqual(gridOffer(cut).shadows, ['none', 'sm', 'md', 'cutout']);
  cut.pages.sectionArray.styles[0]._replace = ['shadows'];
  assert.deepEqual(gridOffer(cut).shadows, ['cutout']);
  const lib = await inlineOffer({});
  assert.ok(lib.button_styles.includes('primary') && lib.button_styles.includes('default Buttons'));
  assert.deepEqual([...lib.page_button_styles].sort(), ['action', 'plain', 'primary'], 'the library flags these three (Button.theme.jsx page: true)');
  assert.ok(lib.named_text_styles.includes('eyebrow'));
  assert.ok(!lib.named_text_styles.includes('textXS'));
  const own = await inlineOffer({ button: { styles: [{ name: 'cta' }, { name: 'ghost' }] }, textSettings: { styles: [{ name: 'default', kicker: 'uppercase' }] } });
  assert.deepEqual(own.page_button_styles.slice(0, 2), ['cta', 'ghost']);
  assert.ok(!own.button_styles.includes('default Buttons'), 'the theme\'s default style takes the library default\'s place');
  assert.equal(own.named_text_styles[0], 'kicker');
});

test('page button styles are data: page flags, a theme\'s own new names, never the UI\'s own (round 2, P3)', async () => {
  const lib = [{ name: 'default Buttons' }, { name: 'primary' }, { name: 'action' }, { name: 'plain' }, { name: 'danger' }, { name: 'modalCancel' }, { name: 'drawerClose' }];
  // no flags anywhere: only a theme's own new names are page styles
  assert.deepEqual(pageButtonStyles([{ name: 'cta' }, { name: 'modalCancel' }], lib), ['cta']);
  // the library flags primary, action, plain (Button.theme.jsx); a theme that restyles UI-internal styles and adds its own
  for (const x of lib) x.page = ['primary', 'action', 'plain'].includes(x.name);
  const theme = [{ name: 'default Buttons' }, { name: 'primary' }, { name: 'modalCancel' }, { name: 'drawerClose' }, { name: 'cta' }, { name: 'danger', page: true }, { name: 'plain', page: false }];
  assert.deepEqual(pageButtonStyles(theme, lib), ['primary', 'cta', 'danger', 'action']);
  // whatever the library flags
  const flagged = lib.map((x) => ({ ...x, page: ['primary', 'danger'].includes(x.name) }));
  assert.deepEqual(pageButtonStyles([], flagged), ['primary', 'danger']);
  // through inlineOffer, against the installed library file
  const offer = await inlineOffer({ button: { styles: [{ name: 'default Buttons' }, { name: 'modalCancel' }, { name: 'navMobile' }, { name: 'ghost' }] } });
  assert.ok(offer.page_button_styles.includes('ghost') && offer.page_button_styles.includes('primary'));
  assert.ok(!offer.page_button_styles.some((n) => ['modalCancel', 'navMobile', 'default Buttons', 'drawerClose'].includes(n)), offer.page_button_styles.join(', '));
  assert.ok(offer.button_styles.includes('modalCancel'), 'still a style of the theme, just not a page one');
});
