/**
 * Pages from an agent (dms planning/tasks/completed/agent-themes-from-chat.md, P4b): a pages pattern, its pages and
 * their sections, written as the admin and the page editor write them, so an author keeps editing the result in
 * the page editor. Every call is the signed-in user's, through the ordinary row API; the server judges each.
 *
 *   pattern   `{site}|{slug}:pattern`, data = { name, pattern_type: 'page', base_url } stamped as the admin's
 *             Add pattern stamps it (@availabs/dms scripts/format-entries.mjs stampPatternRow), listed on the
 *             site row's `patterns`
 *   page      `{slug}|page`, data = { title, url_slug, index, parent?, published: 'draft', draft_section_groups }
 *   section   `{slug}|component`, data = { trackingId, group, is_draft, parent_id: <page>, size?, padding?, height?,
 *             bg?, border?, radius?, shadow?, anchor?, element: { 'element-type', 'element-data': JSON text } } as `dms section create
 *             --data` writes it (rich text: { bgColor, isCard, showToolbar, text }), listed in the page's
 *             `draft_sections` (the live-edit room synced after); `group` names one of the page's
 *             `draft_section_groups` (bands), which section_add adds as the page editor does when the page lacks one
 *   publish   the page editor's Publish: each draft section copied, `sections` pointed at the copies
 *
 * The writes themselves are the dms CLI's (`@availabs/dms-cli` commands/page.js and section.js).
 */
import crypto from 'crypto';
import { makeClient, fetchAll, fetchByIds, parseData } from '@availabs/dms-cli/src/utils/data.js';
import { createPageRow, publishPageRow } from '@availabs/dms-cli/src/commands/page.js';
import { createSectionRow, removeSectionRow, checkAnchor, assertAnchorFree } from '@availabs/dms-cli/src/commands/section.js';
import { afterDraftSectionsWrite } from '@availabs/dms-cli/src/utils/room-sync.js';
import { getInstance, getParent, nameToSlug } from '@availabs/dms/src/utils/type-utils.js';
import { siteAndPatterns, describePattern } from './site.js';
import { pickPattern, useTheme, api } from './themes.js';

const shown = (config) => String(config.publicHost || config.host).replace(/\/+$/, '');

const basePath = (pattern) => {
  const b = String(pattern.data.base_url || '').replace(/^\/+|\/+$/g, '');
  return b ? `/${b}` : '';
};

// The editor's slug from a title (pages/_utils toSnakeCase): "Welcome Home" → "welcome_home".
const toSnakeCase = (str) => (String(str || '')
  .match(/[A-Z]{2,}(?=[A-Z][a-z]+[0-9]*|\b)|[A-Z]?[a-z]+[0-9]*|[A-Z]|[0-9]+/g) || [])
  .map((x) => x.toLowerCase())
  .join('_');

// ---- the theme a pattern uses: its rich-text styles and default band style ------------------------------

const lexicalDefaults = async () => {
  try {
    const { lexicalTheme } = await import('@availabs/dms/src/ui/components/lexical/theme.js');
    return lexicalTheme;
  } catch { return { styles: [{ name: 'default' }, { name: 'Dark' }] }; }
};

/**
 * What the pattern's selected theme offers a Rich Text section: { theme, version?, styles: [names], band_style }.
 * Read from the published release's theme.json (public), the version the site runs when the user may see the
 * site's activations, else the latest one published here. A theme that isn't a release from this site (a
 * built-in one) gives the library's styles.
 */
export async function themeOffer(config, pattern) {
  const selected = parseData(pattern.data.theme)?.selectedTheme || null;
  let theme = null;
  let version = null;
  if (selected && /^[a-z][a-z0-9_]*$/.test(selected)) {
    const app = encodeURIComponent(config.app);
    try {
      const { activations = [] } = await api(config, 'GET', `/_dms/apps/${app}/plugins`);
      version = activations.find((a) => a.plugin === selected && a.enabled)?.version || null;
    } catch { /* may not read activations */ }
    if (!version) {
      try {
        const releases = await api(config, 'GET', `/_dms/themes/${app}/releases`);
        const rel = (releases || []).find((r) => r.name === selected);
        version = rel?.versions?.[rel.versions.length - 1] || null;
      } catch { /* may not manage themes */ }
    }
    if (version) {
      try {
        const res = await fetch(`${config.host}/_dms/plugins/${selected}/${encodeURIComponent(version)}/theme.json`);
        if (res.ok) theme = await res.json();
      } catch { /* not a release here */ }
    }
  }
  const defaults = await lexicalDefaults();
  // the theme is merged over the library's by index (ui/mergeTheme.js): style i is the theme's, else the default's
  const own = Array.isArray(theme?.lexical?.styles) ? theme.lexical.styles : [];
  const count = Math.max(own.length, (defaults.styles || []).length);
  const styles = [];
  for (let i = 1; i < count; i++) {
    const name = own[i]?.name || defaults.styles?.[i]?.name;
    if (name) styles.push(name);
  }
  return {
    theme: selected,
    ...(version ? { version } : {}),
    styles,
    band_style: theme?.pages?.sectionGroup?.defaultStyle || 'content',
    band_styles: bandStyles(theme),
    ...gridOffer(theme),
    ...(await inlineOffer(theme)),
    page_components: pageComponentNames(theme),
  };
}

// ---- buttons and text styles in rich text (design_to_live_page_fixes.md, P4) --------------------------------

// The library's button styles in order (ui/components/Button.theme.jsx; a theme's are merged over them), each
// { name, page }: `page: true` marks a style an author may place on a page. Read from the installed file: it imports
// React, so Node can't import it.
let libraryButtons = null;
async function libraryButtonStyles() {
  if (libraryButtons) return libraryButtons;
  try {
    const { readFile } = await import('node:fs/promises');
    const url = import.meta.resolve('@availabs/dms/src/ui/components/Button.theme.jsx');
    const text = await readFile(new URL(url), 'utf8');
    const block = /export const buttonTheme\s*=\s*\{([\s\S]*?)\n\}/.exec(text)?.[1] || '';
    const found = [...block.matchAll(/\bname:\s*['"]([^'"]+)['"]/g)];
    // a style's own keys run from its name to the next style's name
    libraryButtons = found.map((m, i) => ({
      name: m[1],
      page: /\bpage:\s*true\b/.test(block.slice(m.index, found[i + 1]?.index ?? block.length)),
    }));
  } catch { libraryButtons = []; }
  return libraryButtons;
}

const activeStyleOf = (comp) => {
  const list = Array.isArray(comp?.styles) ? comp.styles : [];
  return { ...(list[0] || {}), ...(list[comp?.options?.activeStyle || 0] || {}) };
};

/**
 * The button styles an author may place on a page (design_to_live_page_round_2.md, P3), as data: a style flagged
 * `page: true` (in the theme, or the library's style of that name), or a style the theme adds under a name the library
 * doesn't have (the UI never asks for it by name, so it can only be for pages); never one flagged `page: false`. The
 * theme's own restyling of a UI-internal style (modalCancel, drawerClose, navMobile, ...) is not a page style.
 */
export function pageButtonStyles(themeStyles, lib) {
  const own = (Array.isArray(themeStyles) ? themeStyles : []).filter((x) => x && x.name);
  const libPage = new Set(lib.filter((x) => x.page).map((x) => x.name));
  const libNames = new Set(lib.map((x) => x.name));
  const ownByName = new Map(own.map((x) => [x.name, x]));
  const out = [];
  for (const x of own) {
    if (x.page === false) continue;
    if (x.page === true || libPage.has(x.name) || (lib.length && !libNames.has(x.name))) out.push(x.name);
  }
  for (const n of libPage) if (!ownByName.has(n) && libNames.has(n)) out.push(n);
  return [...new Set(out)];
}

/**
 * What a theme offers rich text inline: its button style names (`button.styles`, merged over the library's), the
 * ones a page may use (pageButtonStyles) and its text style keys (`textSettings`, merged over the library's by key)
 * for {style=<key>} paragraphs.
 */
export async function inlineOffer(theme) {
  const libStyles = await libraryButtonStyles();
  const lib = libStyles.map((x) => x.name);
  const own = Array.isArray(theme?.button?.styles) ? theme.button.styles.map((x) => x?.name).filter(Boolean) : [];
  // as ui/mergeTheme.js merges styles: the default deep-merged (the theme's name wins), then the theme's other
  // styles, then the library's the theme doesn't name
  const all = [...new Set([own[0] || lib[0], ...own.slice(1), ...lib.slice(1)].filter(Boolean))];
  let libText = {};
  try {
    const { textSettingsTheme } = await import('@availabs/dms/src/ui/themes/textSettings.js');
    libText = activeStyleOf(textSettingsTheme);
  } catch { /* an older @availabs/dms */ }
  const ownText = activeStyleOf(theme?.textSettings);
  const textKeys = Object.keys({ ...libText, ...ownText })
    .filter((k) => k !== 'name' && !k.startsWith('_') && typeof ({ ...libText, ...ownText })[k] === 'string' && ({ ...libText, ...ownText })[k]);
  // the size ladder (textXS … text8XL) and heading aliases are the editor's; the rest are named styles
  const named = textKeys.filter((k) => !/^text(XS|SM|Base|LG|\d?XL)/.test(k) && !/^h[1-6]$/.test(k));
  const pageStyles = pageButtonStyles(theme?.button?.styles, libStyles).filter((n) => all.includes(n));
  return {
    button_styles: all,
    page_button_styles: pageStyles,
    text_styles: textKeys,
    named_text_styles: [...new Set([...Object.keys(ownText).filter((k) => named.includes(k)), ...named])],
  };
}

/** The button and text style names a rich-text state uses: { buttons: [...], styles: [...] }. */
function inlineNames(node, out = { buttons: new Set(), styles: new Set() }) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'button' && node.style) out.buttons.add(node.style);
  if (node.type === 'styled-paragraph' && node.styleKey) out.styles.add(node.styleKey);
  for (const c of node.children || []) inlineNames(c, out);
  if (node.root) inlineNames(node.root, out);
  return out;
}

/** Refuse a button style or text style the theme doesn't have. */
function checkInline(text, offer) {
  const { buttons, styles } = inlineNames(text);
  // a page's buttons take a page style: the UI's own (modal, drawer, mobile nav, ...) are refused too
  const badB = [...buttons].filter((b) => offer.button_styles?.length && !offer.page_button_styles.includes(b));
  if (badB.length) {
    const internal = badB.filter((b) => offer.button_styles.includes(b));
    throw new Error(`${internal.length === badB.length ? 'Not a page button style' : 'No page button style'} ${badB.map((b) => `"${b}"`).join(', ')} in ${offer.theme || 'the default theme'}`
      + `${internal.length ? ' (the UI\'s own controls use it)' : ''}. For a page's buttons: ${offer.page_button_styles.join(', ')} `
      + `([Order now](/order){button=${offer.page_button_styles.includes('primary') ? 'primary' : offer.page_button_styles[0]}}; {button} alone takes the theme's first style). `
      + 'A theme makes another style a page style with page: true on it.');
  }
  const badS = [...styles].filter((k) => !offer.text_styles?.includes(k));
  if (badS.length) {
    throw new Error(`No text style ${badS.map((k) => `"${k}"`).join(', ')} in ${offer.theme || 'the default theme'}'s textSettings. `
      + `Its named styles: ${offer.named_text_styles.join(', ')} ({style=eyebrow} New this week). A theme adds one as a textSettings key.`);
  }
}

// The library's layoutGroup style names (ui/components/LayoutGroup.theme.jsx), which a theme's styles are merged
// over by index (ui/mergeTheme.js).
const DEFAULT_BAND_STYLES = ['content', 'header', 'auth', 'adminContent', 'workbench'];

/** The names of the band (layoutGroup) styles a theme offers, the library's where it names none. */
export function bandStyles(theme) {
  const own = Array.isArray(theme?.layoutGroup?.styles) ? theme.layoutGroup.styles : [];
  const count = Math.max(own.length, DEFAULT_BAND_STYLES.length);
  const out = [];
  for (let i = 0; i < count; i++) {
    const name = own[i]?.name || DEFAULT_BAND_STYLES[i];
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** Section types a theme release says it ships (`pageComponents`, as names or an object keyed by name). */
function pageComponentNames(theme) {
  const pc = theme?.pageComponents;
  if (Array.isArray(pc)) return pc.map((x) => (typeof x === 'string' ? x : x?.name)).filter(Boolean);
  if (pc && typeof pc === 'object') return Object.keys(pc);
  return [];
}

// The library's section grid when a theme gives none (patterns/page/components/sections/sectionArray.theme.jsx).
const DEFAULT_GRID = { sizes: ['1/3', '1/2', '2/3', '1'], backgrounds: ['none', 'white', 'tint'], shadows: ['none', 'sm', 'md'], padding_steps: ['0', '2', '4', '6', '8'] };

/**
 * The section sizes, card backgrounds and card shadows a theme's pages.sectionArray offers (merged over the library's as
 * ui/mergeTheme.js does: keys added, unless the style lists them in _replace), and its default size.
 */
export function gridOffer(theme) {
  const st = theme?.pages?.sectionArray?.styles?.[theme?.pages?.sectionArray?.options?.activeStyle || 0]
    || theme?.pages?.sectionArray?.styles?.[0] || {};
  const replaced = new Set(Array.isArray(st._replace) ? st._replace : []);
  const keys = (own, base, k) => {
    const mine = own && typeof own === 'object' ? Object.keys(own) : [];
    const all = replaced.has(k) && mine.length ? mine : [...new Set([...base, ...mine])];
    return all.every((x) => /^\d+$/.test(x)) ? all.sort((a, b) => a - b) : all;
  };
  // padding steps: the keys of each side's map (the same ladder on every side in the library's)
  const pads = st.paddings && typeof st.paddings === 'object' ? st.paddings : null;
  const steps = [...new Set([...DEFAULT_GRID.padding_steps,
    ...(pads ? ['top', 'right', 'bottom', 'left'].flatMap((side) => Object.keys(pads[side] || {})) : [])])];
  const sec = theme?.pages?.section?.styles?.[theme?.pages?.section?.options?.activeStyle || 0]
    || theme?.pages?.section?.styles?.[0] || theme?.pages?.section || {};
  const heights = ['auto', 'fill', ...Object.keys(sec.heights || {})];
  return {
    sizes: keys(st.sizes, DEFAULT_GRID.sizes, 'sizes'),
    default_size: String(st.defaultSize || '1'),
    grid_size: st.gridSize || 6,
    backgrounds: keys(st.backgrounds, DEFAULT_GRID.backgrounds, 'backgrounds'),
    shadows: keys(st.shadows, DEFAULT_GRID.shadows, 'shadows'),
    padding_steps: steps.every((x) => /^\d+$/.test(x)) ? steps.sort((a, b) => a - b) : steps,
    heights: [...new Set(heights)],
  };
}

// ---- patterns ----------------------------------------------------------------------------------------------

async function stamp(row) {
  let mod;
  try {
    mod = await import('@availabs/dms/scripts/format-entries.mjs');
  } catch (e) {
    if (!/ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED/.test(e?.code || '')) throw e;
    // an older @availabs/dms: the type's starting grants; the server's registered formats decide the rest
    return { row: { ...row, authPermissions: { groups: { public: ['view-page'] }, users: {} } }, partial: true };
  }
  return { row: await mod.stampPatternRow(row), partial: false };
}

/**
 * A new pages pattern, as the admin's Add pattern makes one; with `theme`, a theme published from this site is
 * switched on and selected (site_use_theme), any other theme name only selected.
 */
export async function createPagePattern(config, { name, base_url, theme }) {
  const slug = nameToSlug(name || '');
  if (!slug) throw new Error('Give the pattern a name.');
  const { site, patterns } = await siteAndPatterns(config);
  const taken = patterns.find((p) => getInstance(p.type) === slug);
  if (taken) throw new Error(`The site already has a pattern "${slug}" (${taken.data.name}, ${taken.id}).`);
  const base = `/${String(base_url ?? `/${slug}`).replace(/^\/+|\/+$/g, '')}`;
  const sameBase = patterns.find((p) => `/${String(p.data.base_url || '').replace(/^\/+|\/+$/g, '')}` === base
    && (p.data.subdomain || '*') === '*');
  if (sameBase) throw new Error(`${base} is already the address of ${sameBase.data.name} (${sameBase.id}). Give another base_url.`);

  const { row, partial } = await stamp({ pattern_type: 'page', name, base_url: base });
  const siteInstance = getInstance(site.type) || site.type;
  const patternType = `${siteInstance}|${slug}:pattern`;
  const falcor = makeClient(config);
  const res = await falcor.call(['dms', 'data', 'create'], [config.app, patternType, row]);
  const byId = res?.json?.dms?.data?.[config.app]?.byId || res?.json?.dms?.data?.byId || {};
  const id = +Object.keys(byId).find((k) => k !== '$__path');
  if (!id) throw new Error('The server did not create the pattern.');
  const refs = [...(site.data.patterns || []), { ref: `${config.app}+${patternType}`, id }];
  try {
    await falcor.call(['dms', 'data', 'edit'], [config.app, +site.id, { patterns: refs }]);
  } catch (e) {
    await falcor.call(['dms', 'data', 'delete'], [config.app, patternType, id]).catch(() => {});
    throw e;
  }
  const out = { id, name, instance: slug, type: patternType, base_url: base, url: `${shown(config)}${base === '/' ? '/' : base}` };
  if (partial) out.warning = 'The installed @availabs/dms is older than this tool: the pattern has its starting grants but not its type\'s stamped rules; the server\'s registered formats decide them.';
  if (theme) {
    let published = false;
    try {
      const releases = await api(config, 'GET', `/_dms/themes/${encodeURIComponent(config.app)}/releases`);
      published = (releases || []).some((r) => r.name === theme);
    } catch { /* may not manage themes */ }
    if (published) {
      const used = await useTheme(config, { name: theme, pattern: String(id) });
      out.theme = { name: theme, version: used.version };
    } else {
      await makeClient(config).call(['dms', 'data', 'edit'], [config.app, id, { theme: { selectedTheme: theme } }]);
      out.theme = { name: theme, note: `${theme} isn't a theme published from this site; selected by name only.` };
    }
  }
  out.next = 'page_create adds its first page (the pattern\'s home page).';
  return out;
}

// ---- pages -------------------------------------------------------------------------------------------------

const pageTypeOf = (pattern) => `${getInstance(pattern.type)}|page`;
const componentTypeOf = (pattern) => `${getInstance(pattern.type)}|component`;

function pagePattern(patterns, want) {
  const p = pickPattern(patterns, want);
  if (p.data.pattern_type !== 'page') throw new Error(`${p.data.name} is a ${p.data.pattern_type} pattern, not a pages pattern.`);
  return p;
}

async function pagesOf(config, pattern) {
  const out = [];
  const falcor = makeClient(config);
  for (let offset = 0; ; offset += 500) {
    const { items, total } = await fetchAll(falcor, `${config.app}+${pageTypeOf(pattern)}`, ['id', 'type', 'data'], { limit: 500, offset });
    out.push(...items);
    if (!items.length || out.length >= total) break;
  }
  return out.filter((r) => r && r.id !== 'no-access' && r.data != null && r.data !== 'no-access')
    .map((r) => ({ id: +r.id, type: r.type, data: parseData(r.data) }));
}

/** The page named by id or url_slug, its pattern and the pattern's pages. */
async function findPage(config, { page, pattern }) {
  if (page == null || page === '') throw new Error('Name the page: its id or its url_slug.');
  const { patterns } = await siteAndPatterns(config);
  const want = String(page).replace(/^\/+/, '');
  let p;
  if (/^\d+$/.test(want) && !pattern) {
    const [row] = await fetchByIds(makeClient(config), config.app, [+want], ['id', 'type']);
    if (!row?.type) throw new Error(`No page ${want} (or you may not read it).`);
    p = patterns.find((x) => getInstance(x.type) === getParent(row.type) && x.data.pattern_type === 'page');
    if (!p) throw new Error(`${want} isn't a page of a pages pattern on this site.`);
  } else {
    p = pagePattern(patterns, pattern);
  }
  const pages = await pagesOf(config, p);
  const row = pages.find((r) => String(r.id) === want) || pages.find((r) => r.data.url_slug === want);
  if (!row) throw new Error(`No page "${want}" in ${p.data.name}.${pages.length ? ` Its pages: ${pages.slice(0, 20).map((r) => `${r.data.url_slug} (${r.id})`).join(', ')}.` : ' page_create adds one.'}`);
  return { pattern: p, page: row, pages };
}

const isHome = (page) => !page.data.parent && String(page.data.index) === '0';

function pageUrls(config, pattern, page) {
  const base = basePath(pattern);
  const slug = page.data.url_slug || '';
  const out = {
    url: `${shown(config)}${base}/${slug}`,
    edit_url: `${shown(config)}${base}/edit/${slug}`,
  };
  if (isHome(page)) out.home_url = `${shown(config)}${base || '/'}`;
  return out;
}

const publishedState = (page) => ((page.data.published ?? 'draft') === 'draft' ? 'draft' : 'published');

// ---- the top nav (design_to_live_page_round_2.md, P6 notes) ------------------------------------------------------
//
// The top nav (layout.options.topNav.nav: 'main', utils/nav.js dataItemsNav) lists the pattern's top-level pages
// (no parent) that are published and not hide_in_nav, in index order, labelled by title. A link page (nav_link)
// renders nothing: it only carries a nav entry, e.g. "/#visit" for a section of the home page.

/** A link page's nav_link: site-absolute ("/menu", "/#visit", "/bakery#visit"), "sub://<sub>/<path>" or a full URL. */
function checkNavLink(v, pattern) {
  if (v == null || v === '') return null;
  const link = String(v).trim();
  if (/^#/.test(link)) {
    const base = basePath(pattern) || '';
    throw new Error(`nav_link: "${link}" works only on the page it is on. Give the page's address with it: "${base || '/'}${link}" `
      + `for a section of the home page, "${base}/<url_slug>${link}" for another page's.`);
  }
  if (!/^(\/|sub:\/\/|https?:\/\/)/.test(link) || /\s/.test(link)) {
    throw new Error(`nav_link: a site-absolute path ("/menu", "${basePath(pattern) || '/'}#visit"), sub://<subdomain>/<path> or a full URL; not "${link}".`);
  }
  return link;
}

/** What the pattern's top nav will list once its pages are published: [{ id, label, path, state }] in order. */
function navPreview(pattern, pages) {
  const base = basePath(pattern);
  return pages
    .filter((r) => !r.data.parent && !(r.data.hide_in_nav === true || r.data.hide_in_nav === 'true'))
    .sort((a, b) => (+a.data.index || 0) - (+b.data.index || 0))
    .map((r) => ({
      id: r.id, label: r.data.title, path: r.data.nav_link || `${base}/${r.data.url_slug || ''}`,
      ...(publishedState(r) === 'draft' ? { state: 'draft: not in the nav until page_publish' } : {}),
    }));
}

function navNote(pattern, pages) {
  const nav = navPreview(pattern, pages);
  const home = pages.find(isHome);
  const tips = [];
  if (home && nav.some((n) => n.id === home.id)) {
    tips.push(`The home page "${home.data.title}" is in the nav: when the logo already links home, give it hide_in_nav: true `
      + '(page_update), or a short title such as "Home".');
  }
  return { nav, nav_how: 'The top nav lists these: top-level pages, published, not hide_in_nav, by index, labelled by title. '
    + `For a nav link to a section, add a link page: page_create { title, nav_link: "${basePath(pattern) || '/'}#visit" } (the page's address plus the `
    + 'section\'s anchor), then page_publish it.' + (tips.length ? ` ${tips.join(' ')}` : '') };
}

const truthy = (v) => v === true || v === 'true';

/** A new page (a draft) in a pages pattern, with the bands the editor gives a new page. */
export async function createPage(config, { pattern, title, slug, index, parent, hide_in_nav, nav_link }) {
  if (!title || !String(title).trim()) throw new Error('Give the page a title.');
  const { patterns } = await siteAndPatterns(config);
  const p = pagePattern(patterns, pattern);
  const pages = await pagesOf(config, p);
  let parentRow = null;
  if (parent != null && parent !== '') {
    parentRow = pages.find((r) => String(r.id) === String(parent) || r.data.url_slug === String(parent));
    if (!parentRow) throw new Error(`No page "${parent}" in ${p.data.name} to put it under.`);
  }
  const prefix = parentRow ? `${parentRow.data.url_slug}/` : '';
  const taken = new Set(pages.map((r) => r.data.url_slug));
  let url_slug;
  if (slug != null && slug !== '') {
    url_slug = String(slug).trim().replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9_\-/]+$/i.test(url_slug) || url_slug.split('/').some((s) => !s)) throw new Error('slug: letters, digits, _ and -, with / between levels.');
    if (taken.has(url_slug)) throw new Error(`The slug "${url_slug}" is taken in ${p.data.name}.`);
  } else {
    const baseSlug = `${prefix}${toSnakeCase(title) || 'page'}`;
    url_slug = baseSlug;
    for (let n = 2; taken.has(url_slug); n++) url_slug = `${baseSlug}_${n}`;
  }
  const siblings = pages.filter((r) => (r.data.parent || null) == (parentRow ? parentRow.id : null));
  let idx;
  if (index != null) idx = +index;
  else if (!siblings.length) idx = 0; // the pattern's first page is its home page
  else idx = siblings.reduce((m, r) => Math.max(m, Number.isFinite(+r.data.index) ? +r.data.index : 0), 0) + 1;

  const { band_style } = await themeOffer(config, p);
  const data = {
    title: String(title).trim(),
    url_slug,
    index: idx,
    published: 'draft',
    ...(parentRow ? { parent: parentRow.id } : {}),
    ...(truthy(hide_in_nav) ? { hide_in_nav: true } : {}),
    ...(nav_link != null && nav_link !== '' ? { nav_link: checkNavLink(nav_link, p) } : {}),
    // what the editor gives a page it opens with none (pages/_utils sectionsEditBackill)
    draft_section_groups: [
      { name: 'default', position: 'content', index: 0, theme: band_style },
      { name: 'sidebar', position: 'sidebar', index: 99, theme: band_style },
    ],
  };
  const { id } = await createPageRow(config, p, data);
  if (!id) throw new Error('The server did not create the page.');
  const page = { id, data };
  return {
    id, title: data.title, url_slug, index: idx, state: 'draft', pattern: describePattern(p),
    ...(data.hide_in_nav ? { hide_in_nav: true } : {}), ...(data.nav_link ? { nav_link: data.nav_link } : {}),
    ...pageUrls(config, p, page),
    note: data.nav_link
      ? `A link page: it shows nothing itself; its nav entry goes to ${data.nav_link}. page_publish puts it in the nav.`
      : isHome(page)
        ? 'A draft: only editors see it until page_publish. It is the pattern\'s home page (index 0).'
        : 'A draft: only editors see it until page_publish.',
    ...navNote(p, [...pages, page]),
  };
}

/** A page's own fields: title (its nav label), url_slug, index (its place in the nav), hide_in_nav, nav_link. */
export async function updatePage(config, { page, pattern, title, slug, index, hide_in_nav, nav_link }) {
  const found = await findPage(config, { page, pattern });
  const { page: row, pages, pattern: p } = found;
  const patch = {};
  if (title !== undefined) {
    if (!String(title).trim()) throw new Error('title: a page needs one (it is its nav label).');
    patch.title = String(title).trim();
  }
  if (slug !== undefined) {
    const s = String(slug).trim().replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9_\-/]+$/i.test(s) || s.split('/').some((x) => !x)) throw new Error('slug: letters, digits, _ and -, with / between levels.');
    if (pages.some((r) => r.id !== row.id && r.data.url_slug === s)) throw new Error(`The slug "${s}" is taken in ${p.data.name}.`);
    patch.url_slug = s;
  }
  if (index !== undefined) {
    if (!Number.isInteger(+index) || +index < 0) throw new Error('index: 0 or more (0 is the home page).');
    patch.index = +index;
  }
  if (hide_in_nav !== undefined) patch.hide_in_nav = truthy(hide_in_nav);
  if (nav_link !== undefined) patch.nav_link = checkNavLink(nav_link, p);
  if (!Object.keys(patch).length) throw new Error('Nothing to change: give title, slug, index, hide_in_nav or nav_link.');
  await makeClient(config).call(['dms', 'data', 'edit'], [config.app, row.id, patch]);
  const after = { ...row, data: { ...row.data, ...patch } };
  const all = pages.map((r) => (r.id === row.id ? after : r));
  return {
    id: row.id, changed: Object.keys(patch), title: after.data.title, url_slug: after.data.url_slug, index: after.data.index,
    hide_in_nav: truthy(after.data.hide_in_nav), ...(after.data.nav_link ? { nav_link: after.data.nav_link } : {}),
    state: publishedState(after), ...pageUrls(config, p, after),
    note: 'These are the page row\'s own fields: they take effect at once, with no page_publish.',
    ...navNote(p, all),
  };
}

// ---- sections ----------------------------------------------------------------------------------------------
//
// A section is what `dms section create --data` writes (skills/creating-pages-from-a-design-pattern.md §4.2-5.7):
// its element (`element: { 'element-type', 'element-data': <JSON text> }`), the band it is in (`group`: the name
// of one of the page's `draft_section_groups`), its place on the grid (`size`), its padding and height, and its
// card (`bg`, `border`, `radius`). Its order within its band is its order in the page's `draft_sections`.

const RICH_TEXT = new Set(['rich_text', 'lexical', 'Rich Text', 'richtext']);

// The page pattern's built-in section types (patterns/page/components/sections/components/ComponentRegistry) and
// what each one's element_data holds. Any other type comes from the app, a pattern type or a theme: offered when
// the theme release names it (pageComponents) or a section of this pattern already uses it.
const BUILT_IN_TYPES = {
  lexical: {
    what: 'Rich text: headings, paragraphs, lists, links, quotes, rules, images by URL. The workhorse.',
    element_data: '{ bgColor, isCard: <style name or "">, showToolbar, text: <Lexical state> }. Easier: content as Markdown.',
  },
  Card: {
    what: 'A grid of cells over a dataset\'s rows; static cells (labels, images, links, buttons) sit among them. A Card '
      + 'bound to no dataset renders nothing: for a link or button with no data, use rich text ([Order now](/order)).',
    element_data: '{ externalSource, columns: [{ name, origin: "static", staticValue, type, isImg, isLink, ... }], display: { ... }, '
      + 'filters: { op: "AND", groups: [] }, data: [] }. Static cells and recipes: docs_read skills/card-layout.md.',
  },
  Spreadsheet: {
    what: 'A table of a dataset\'s rows.',
    element_data: '{ externalSource: <the source and view>, columns: [...], display: { ... } }: copy a working one (page_read shows it).',
  },
  Graph: {
    what: 'A chart over a dataset\'s view.',
    element_data: '{ externalSource, columns, display: { graphType, xAxis, yAxis, ... } }: docs_read skills/authoring-graphs.md.',
  },
  Filter: {
    what: 'Filter controls over a dataset that other sections on the page follow.',
    element_data: '{ externalSource, columns: [...], display: { ... } }: copy a working one.',
  },
};

const elementTypeOf = (t) => (t == null || t === '' ? null : RICH_TEXT.has(String(t)) ? 'lexical' : String(t));

async function md() {
  return import('@availabs/dms/src/ui/components/lexical/markdownToLexical.js');
}

/** The element types used by this pattern's sections (proof the app renders them), up to `max` rows read. */
async function typesInUse(config, pattern, max = 500) {
  try {
    const { items } = await fetchAll(makeClient(config), `${config.app}+${componentTypeOf(pattern)}`, ['id', 'data'], { limit: max });
    const out = new Set();
    for (const r of items) {
      const t = parseData(r?.data)?.element?.['element-type'];
      if (t && typeof t === 'string') out.add(t);
    }
    return [...out];
  } catch { return []; }
}

/** The element types a section on this pattern may have: [{ element_type, from }]. */
async function offeredTypes(config, pattern, offer) {
  const out = Object.keys(BUILT_IN_TYPES).map((t) => ({ element_type: t, from: 'library' }));
  const seen = new Set(out.map((x) => x.element_type));
  for (const t of offer?.page_components || []) if (!seen.has(t)) { seen.add(t); out.push({ element_type: t, from: 'theme' }); }
  for (const t of await typesInUse(config, pattern)) {
    if (!seen.has(t) && t !== 'AVL Graph') { seen.add(t); out.push({ element_type: t, from: 'in use on this pattern' }); }
  }
  return out;
}

async function checkElementType(config, pattern, offer, type) {
  if (BUILT_IN_TYPES[type]) return type;
  const offered = await offeredTypes(config, pattern, offer);
  if (offered.some((x) => x.element_type === type)) return type;
  throw new Error(`No section type "${type}" on ${pattern.data.name}. The types offered: rich_text (lexical), `
    + `${offered.filter((x) => x.element_type !== 'lexical').map((x) => x.element_type).join(', ')}. section_types { pattern } describes each.`);
}

/** The section types an agent may add, the bands a page has, and the options of each section. */
export async function sectionTypes(config, { pattern } = {}) {
  let offer = null;
  let p = null;
  if (pattern) {
    const { patterns } = await siteAndPatterns(config);
    p = pagePattern(patterns, pattern);
    offer = await themeOffer(config, p);
  }
  const offered = p ? await offeredTypes(config, p, offer) : Object.keys(BUILT_IN_TYPES).map((t) => ({ element_type: t, from: 'library' }));
  return {
    element_types: offered.map(({ element_type, from }) => ({
      element_type,
      ...(element_type === 'lexical' ? { also: 'rich_text' } : {}),
      from,
      what: BUILT_IN_TYPES[element_type]?.what || 'A section type from the app, a pattern type or the theme.',
      element_data: BUILT_IN_TYPES[element_type]?.element_data || 'Its own shape: copy it from a section that uses it (page_read shows element_data).',
    })),
    content: 'For rich_text, content is Markdown: # to ###### headings, **bold**, *italic*, ~~strike~~, `code`, [text](https://…), '
      + '- and 1. lists (nest by indenting), > quotes, --- rules, ```fenced code```, ![alt](https://…/image.png). Raw HTML is shown '
      + 'as text. Links and images take http(s) or site paths (/about). Two of the editor\'s own elements: a button, '
      + '[Order now](/order){button=primary} (a link in one of the theme\'s button styles; {button} alone: its first), and a '
      + 'paragraph in a named text style, {style=eyebrow} New this week (a key of the theme\'s textSettings: the small label '
      + 'above a heading is an eyebrow). Authors edit both in the editor (Insert Button, /Style:).',
    ...(offer ? {
      buttons: {
        page_styles: offer.page_button_styles,
        how: '[Label](/path){button=<style>}; several on one line sit side by side. To a place on the same page: '
          + '[Visit us](#visit){button=<style>} goes to the section whose anchor is "visit".',
        which: 'The theme\'s button styles an author may place on a page (page: true on a style, or a style the theme adds); '
          + 'the UI\'s own buttons (modals, drawers, the mobile nav) are not offered.',
      },
      text_styles: { named: offer.named_text_styles, how: '{style=<key>} text, at the start of a paragraph line.' },
    } : {}),
    element_data: 'A section of any type takes element_type + element_data (an object; stored as the JSON text the editor '
      + 'stores), or data: the whole section as dms section create --data writes it ({ group, size, padding, height, bg, border, '
      + 'radius, shadow, anchor, element: { "element-type", "element-data" } }). Named options override data\'s.',
    groups: {
      what: 'A page is a list of bands (its draft_section_groups); each section is in one. A band has a place (top: above the '
        + 'layout, full width; content: in the layout; bottom: below it) and a style (the theme\'s layoutGroup style).',
      group: '"header" (the top band: a hero), "content" (the page\'s main band, the default), "footer" (the bottom band), '
        + '"sidebar" (the in-page-nav rail), or a band\'s name or displayName. A name the page doesn\'t have yet makes a new '
        + 'content band with that displayName (group_position: top or bottom puts it there). header and footer are made the '
        + 'way the page editor makes them when the page has none. With a side nav, top and bottom bands span the whole '
        + 'window outside the layout (under the nav); for a hero lined up with the content, use a content band with '
        + 'group_style "header" (group: "Hero", group_style: "header").',
      group_style: offer
        ? `The band's style: one of ${offer.band_styles.join(', ')} (new bands default to ${offer.band_style}; header to "header" when the theme has it; footer to "footer" when it has it).`
        : 'A name from the theme\'s layoutGroup styles (section_types { pattern } lists them).',
      position: 'The section\'s 0-based place among the sections of its band; default last.',
      remove: 'band_remove { page, band } takes a band off the page: refused while it holds sections, unless with_sections: true.',
    },
    options: {
      size: offer
        ? `One of ${offer.sizes.join(', ')}: the columns it spans on the theme's ${offer.grid_size}-column grid${offer.default_size ? ` (default ${offer.default_size})` : ''}. Sections side by side share a row; give three sections size ${offer.grid_size % 3 === 0 && offer.sizes.includes(String(offer.grid_size / 3)) ? `"${offer.grid_size / 3}"` : offer.sizes.includes('1/3') ? '"1/3"' : '(a third)'} to put them in a row.`
        : 'A key of the theme\'s pages.sectionArray sizes (section_types { pattern } lists them): the columns the section spans.',
      padding: offer
        ? `A step (one of ${offer.padding_steps.join(', ')}) for every side, or per side: { top: "6", bottom: "4" }.`
        : 'A step of the theme\'s paddings, or per side { top, right, bottom, left }.',
      height: offer ? `One of ${offer.heights.join(', ')}. fill: as tall as the row, for every card in a row of cards.` : 'auto or fill.',
      bg: offer ? `The section's card fill: one of ${offer.backgrounds.join(', ')}.` : 'A key of the theme\'s pages.sectionArray backgrounds.',
      border: 'true for a border on every side, or the sides: ["top","bottom"]. Drawn with the theme\'s borderSides.',
      radius: 'true to round the section\'s card (the theme\'s radiusCorners).',
      anchor: 'A name for the section, so a link or button can go to it: [Visit us](#visit){button}. The page renders it as '
        + 'the section\'s id. Lowercase letters, digits, _ and -; one section per anchor on a page; "" clears it.',
      shadow: offer
        ? `The section's card shadow: one of ${offer.shadows.join(', ')} (the theme's pages.sectionArray shadows; none: no shadow).`
        : 'A key of the theme\'s pages.sectionArray shadows (section_types { pattern } lists them).',
      style: offer
        ? (offer.styles.length ? offer.styles : 'none: the theme names no extra rich-text styles')
        : 'A rich-text style: a name from the theme\'s lexical.styles (section_types { pattern } lists them); omit for the default.',
    },
    ...(offer ? { theme: offer.theme, ...(offer.version ? { theme_version: offer.version } : {}) } : {}),
    guide: 'Bands, sizes, padding and card recipes: docs_read skills/creating-pages-from-a-design-pattern.md (§4.2 to §5.7).',
  };
}

function elementData({ text, style, previous }) {
  return JSON.stringify({
    bgColor: previous?.bgColor ?? 'rgba(0,0,0,0)',
    isCard: style ?? previous?.isCard ?? '',
    showToolbar: previous?.showToolbar ?? false,
    text,
  });
}

async function richText(content, offer) {
  let state;
  if (content && typeof content === 'object') {
    if (!content.root) throw new Error('content: Markdown text (or a Lexical editor state with a root).');
    state = content;
  } else {
    if (typeof content !== 'string' || !content.trim()) throw new Error('content: the section\'s text as Markdown.');
    const { markdownToLexical } = await md();
    state = markdownToLexical(content);
  }
  if (offer) checkInline(state, offer);
  return state;
}

/** element_data as the JSON text a section stores. */
function elementDataText(v) {
  if (v == null) return undefined;
  if (typeof v === 'string') {
    try { JSON.parse(v); } catch { throw new Error('element_data: an object, or its JSON text.'); }
    return v;
  }
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('element_data: an object (the section type\'s own settings).');
  return JSON.stringify(v);
}

const SIDES = ['top', 'right', 'bottom', 'left'];

/** A section's place on the grid, padding, height and card chrome, as the page editor's section menu stores them. */
async function chromeData(config, pattern, { size, bg, border, radius, padding, height, shadow }, offer) {
  const out = {};
  if ([size, bg, border, radius, padding, height, shadow].every((v) => v == null)) return out;
  offer = offer || await themeOffer(config, pattern);
  if (size != null && size !== '') {
    const k = String(size);
    if (!offer.sizes.includes(k)) throw new Error(`No section size "${k}" in ${offer.theme || 'the default theme'}. Its sizes: ${offer.sizes.join(', ')} (of ${offer.grid_size} columns).`);
    out.size = k;
  }
  if (bg != null && bg !== '') {
    if (!offer.backgrounds.includes(String(bg))) throw new Error(`No section background "${bg}". The theme's: ${offer.backgrounds.join(', ')}.`);
    out.bg = String(bg);
  }
  if (shadow != null && shadow !== '') {
    if (!offer.shadows.includes(String(shadow))) {
      throw new Error(`No section shadow "${shadow}" in ${offer.theme || 'the default theme'}. Its shadows: ${offer.shadows.join(', ')}. `
        + 'A design\'s card shadow is a key of the theme\'s pages.sectionArray shadows (docs_read skills/translating-design-system-to-dms-theme.md, §3.1.58).');
    }
    // as the section menu stores it: none is no shadow
    out.shadow = String(shadow) === 'none' ? null : String(shadow);
  }
  if (border != null) {
    if (border && typeof border === 'object' && !Array.isArray(border)) {
      // the stored shape, { top: true, ... }
      out.border = Object.fromEntries(SIDES.map((x) => [x, !!border[x]]));
    } else {
      const sides = border === true ? SIDES : border === false ? [] : [].concat(border);
      const bad = sides.filter((x) => !SIDES.includes(x));
      if (bad.length) throw new Error(`border: true, or sides from top, right, bottom, left (not ${bad.join(', ')}).`);
      out.border = Object.fromEntries(SIDES.map((x) => [x, sides.includes(x)]));
    }
  }
  if (radius != null) {
    out.radius = radius && typeof radius === 'object'
      ? Object.fromEntries(['tl', 'tr', 'bl', 'br'].map((c) => [c, !!radius[c]]))
      : Object.fromEntries(['tl', 'tr', 'bl', 'br'].map((c) => [c, !!radius]));
  }
  if (padding != null && padding !== '') {
    const steps = offer.padding_steps;
    const check = (side, v) => {
      if (!steps.includes(String(v))) {
        throw new Error(`padding${side ? `.${side}` : ''}: "${v}" is not a padding step of ${offer.theme || 'the default theme'}. Its steps: ${steps.join(', ')}.`);
      }
      return String(v);
    };
    if (typeof padding === 'object' && !Array.isArray(padding)) {
      const bad = Object.keys(padding).filter((k) => !SIDES.includes(k));
      if (bad.length) throw new Error(`padding: sides from top, right, bottom, left (not ${bad.join(', ')}).`);
      out.padding = Object.fromEntries(Object.entries(padding).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, check(k, v)]));
    } else if (/^\d+$/.test(String(padding))) {
      const step = check('', padding);
      out.padding = Object.fromEntries(SIDES.map((x) => [x, step]));
    } else {
      throw new Error(`padding: a step (${steps.join(', ')}) or { top, right, bottom, left } of steps, not a class string ("${padding}"): `
        + 'the editor\'s padding control can\'t read a class string back.');
    }
  }
  if (height != null && height !== '') {
    if (!offer.heights.includes(String(height))) throw new Error(`height: one of ${offer.heights.join(', ')} (not "${height}").`);
    out.height = String(height);
  }
  return out;
}

async function checkStyle(config, pattern, style, offer) {
  if (style == null || style === '' || style === 'default') return '';
  offer = offer || await themeOffer(config, pattern);
  if (!offer.styles.includes(style)) {
    throw new Error(`No rich-text style "${style}" in ${offer.theme || 'the default theme'}. `
      + (offer.styles.length ? `Its styles: ${offer.styles.join(', ')}.` : 'It has none beyond the default.'));
  }
  return style;
}

// ---- bands (draft_section_groups) ----------------------------------------------------------------------------

const POSITIONS = ['top', 'content', 'bottom'];
const byIndex = (a, b) => (a?.index ?? 0) - (b?.index ?? 0);
// top, content, bottom, then anything else (the sidebar rail)
const rank = (g) => { const i = POSITIONS.indexOf(g?.position || 'content'); return i < 0 ? POSITIONS.length : i; };

/**
 * The band `want` names on a page, made when the page lacks it: { groups, group, created, changed }. `groups` is
 * the page's draft_section_groups as they must be written (changed: true) when a band was added or restyled.
 */
function resolveGroup(groups, want, { style, position, offer }) {
  const list = Array.isArray(groups) ? groups.map((g) => ({ ...g })) : [];
  const styles = offer.band_styles;
  const checkBandStyle = (s) => {
    if (s == null || s === '') return null;
    if (!styles.includes(String(s))) throw new Error(`No band style "${s}" in ${offer.theme || 'the default theme'}. Its band styles: ${styles.join(', ')}.`);
    return String(s);
  };
  const bandStyle = checkBandStyle(style);
  if (position != null && !POSITIONS.includes(position)) throw new Error(`group_position: one of ${POSITIONS.join(', ')}.`);
  const key = String(want ?? 'content').trim();
  const lower = key.toLowerCase();
  const nextIndex = (pos) => list.filter((g) => (g.position || 'content') === pos).reduce((m, g) => Math.max(m, (g.index ?? 0) + 1), 0);
  let group = null;
  let created = false;

  const exact = list.find((g) => g.name === key) || list.find((g) => String(g.displayName || '').toLowerCase() === lower);
  if (exact) group = exact;
  else if (['content', 'default', 'main'].includes(lower)) {
    group = list.find((g) => g.name === 'default') || list.filter((g) => (g.position || 'content') === 'content' && g.name !== 'sidebar').sort(byIndex)[0];
    if (!group) { group = { name: 'default', position: 'content', index: nextIndex('content'), theme: offer.band_style }; list.push(group); created = true; }
  } else if (lower === 'header' || lower === 'top') {
    group = list.filter((g) => g.position === 'top').sort(byIndex)[0];
    if (!group) {
      // as the page editor adds a header band (pages/_utils sectionsEditBackill)
      group = { name: 'header', position: 'top', index: 0, theme: styles.includes('header') ? 'header' : offer.band_style, full_width: 'show' };
      list.push(group); created = true;
    }
  } else if (lower === 'footer' || lower === 'bottom') {
    group = list.filter((g) => g.position === 'bottom').sort(byIndex).slice(-1)[0];
    if (!group) {
      group = { name: 'footer', position: 'bottom', index: 99, theme: styles.includes('footer') ? 'footer' : offer.band_style, full_width: 'show' };
      list.push(group); created = true;
    }
  } else if (lower === 'sidebar') {
    group = list.find((g) => g.position === 'sidebar' || g.name === 'sidebar');
    if (!group) { group = { name: 'sidebar', position: 'sidebar', index: 99, theme: offer.band_style }; list.push(group); created = true; }
  } else {
    // a named band, as the editor's section-groups pane adds one
    const pos = position || 'content';
    group = { name: crypto.randomUUID(), displayName: key, position: pos, index: nextIndex(pos), theme: offer.band_style };
    list.push(group); created = true;
  }
  let changed = created;
  if (bandStyle && group.theme !== bandStyle) { group.theme = bandStyle; changed = true; }
  return { groups: list, group, created, changed };
}

/** Which band each draft section is in: [{ id, group }] in draft order (no group: the `default` band). */
async function draftMembership(config, page) {
  const refs = (page.data.draft_sections || []).map((s) => String(typeof s === 'object' && s ? s.id : s));
  const rows = refs.length ? await fetchByIds(makeClient(config), config.app, refs.map(Number).filter(Boolean), ['id', 'data']) : [];
  const groupOf = new Map(rows.filter((r) => r?.data != null).map((r) => [String(r.id), parseData(r.data)?.group || 'default']));
  return refs.map((id) => ({ id, group: groupOf.get(id) || 'default' }));
}

/** The 0-based place in draft_sections for the `position`-th section of band `group` (default: after its last). */
function placeInDraft(members, group, position) {
  const at = members.map((m, i) => (m.group === group ? i : -1)).filter((i) => i >= 0);
  if (Number.isInteger(position) && position < at.length) return at[Math.max(0, position)];
  return at.length ? at[at.length - 1] + 1 : members.length;
}

/** The section-level fields of a CLI-shaped `data` (dms section create --data). */
function fromData(data) {
  if (data == null) return {};
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { throw new Error('data: an object shaped like dms section create --data, or its JSON text.'); }
  }
  if (typeof data !== 'object' || Array.isArray(data)) throw new Error('data: an object shaped like dms section create --data.');
  if (data['element-type'] != null || data['element-data'] != null) {
    throw new Error('data: element-type and element-data go inside data.element ({ element: { "element-type", "element-data" } }); '
      + 'at the top level of a section the page never reads them.');
  }
  const { element, group, size, padding, height, bg, border, radius, shadow, anchor, parent_id, is_draft, trackingId, parent, type, ...rest } = data;
  if (element != null && (typeof element !== 'object' || Array.isArray(element))) throw new Error('data.element: { "element-type", "element-data" }.');
  return {
    element_type: element?.['element-type'],
    element_data: element?.['element-data'],
    group, size, padding, height, bg, border, radius, shadow, anchor,
    extra: rest,
  };
}

const first = (...v) => v.find((x) => x !== undefined);

/**
 * Add a section to a page's draft: rich text from Markdown (`content`), or any offered section type by
 * element_type + element_data (or `data`, shaped like dms section create --data), in a band (`group`), with its
 * place on the grid, padding, height and card.
 */
export async function addSection(config, args) {
  const { page, pattern, content, style, position } = args;
  const d = fromData(args.data);
  const found = await findPage(config, { page, pattern });
  const offer = await themeOffer(config, found.pattern);
  const elementType = elementTypeOf(first(args.element_type, args.type, d.element_type)) || 'lexical';
  await checkElementType(config, found.pattern, offer, elementType);

  let elData;
  let isCard = '';
  const givenData = first(args.element_data, d.element_data);
  if (elementType === 'lexical') {
    if (content != null) {
      isCard = await checkStyle(config, found.pattern, style, offer);
      elData = elementData({ text: await richText(content, offer), style: isCard });
    } else if (givenData != null) {
      elData = elementDataText(givenData);
      if (style != null) {
        isCard = await checkStyle(config, found.pattern, style, offer);
        elData = JSON.stringify({ ...JSON.parse(elData), isCard });
      }
    } else throw new Error('content: the section\'s text as Markdown (or element_data: its Lexical element data).');
  } else {
    if (content != null) throw new Error(`content is Markdown for a rich_text section; a ${elementType} section takes element_data (section_types describes it).`);
    if (style != null) throw new Error('style is a rich-text style; a card\'s fill is bg.');
    elData = elementDataText(givenData);
  }

  const chrome = await chromeData(config, found.pattern, {
    size: first(args.size, d.size), bg: first(args.bg, d.bg), border: first(args.border, d.border),
    radius: first(args.radius, d.radius), padding: first(args.padding, d.padding), height: first(args.height, d.height),
    shadow: first(args.shadow, d.shadow),
  }, offer);

  // an anchor names one section of the page (checked before anything is written)
  const anchor = checkAnchor(first(args.anchor, d.anchor));
  if (anchor) await assertAnchorFree(config, found.page.data, anchor);

  const band = resolveGroup(found.page.data.draft_section_groups, first(args.group, d.group), {
    style: args.group_style, position: args.group_position, offer,
  });
  const members = await draftMembership(config, found.page);
  // The empty `default` band a new page is made with (page_create, as the editor makes it) is dropped when the
  // page's first section lands in another band: left empty it renders as blank space under a hero
  // (design_to_live_page_round_2.md, follow-up 2). A later section for the content band makes it again.
  let droppedDefault = false;
  if (band.group.name !== 'default' && !members.some((m) => m.group === 'default')) {
    const i = band.groups.findIndex((g) => g.name === 'default' && !g.displayName);
    if (i >= 0) { band.groups.splice(i, 1); band.changed = true; droppedDefault = true; }
  }
  if (band.changed) {
    await makeClient(config).call(['dms', 'data', 'edit'], [config.app, found.page.id, { draft_section_groups: band.groups, has_changes: true }]);
  }

  const pos = position == null ? undefined : +position;
  const at = placeInDraft(members, band.group.name, pos);

  const data = {
    ...(d.extra || {}),
    trackingId: crypto.randomUUID(),
    group: band.group.name,
    is_draft: true,
    parent_id: found.page.id,
    ...Object.fromEntries(Object.entries(chrome).filter(([, v]) => v !== null)),
    ...(anchor ? { anchor } : {}),
    element: { 'element-type': elementType, ...(elData !== undefined ? { 'element-data': elData } : {}) },
  };
  const r = await createSectionRow(config, found.pattern, found.page.id, data, { position: at });
  const inBand = members.filter((m) => m.group === band.group.name).length;
  return {
    id: r.id, page: found.page.id, element_type: elementType, ...(elementType === 'lexical' ? { type: 'rich_text' } : {}),
    group: describeGroup(band.group), ...(band.created ? { group_created: true } : {}),
    ...(droppedDefault ? { empty_band_removed: 'default (the page\'s empty content band; a section with group "content" makes it again)' } : {}),
    position: Math.min(pos ?? inBand, inBand),
    ...(isCard ? { style: isCard } : {}), ...chrome, ...(anchor ? { anchor, link: `#${anchor}` } : {}),
    ...(r.room_sync?.status === 'failed' ? { warning: `Saved, but an open editor of this page may not show it until reloaded (${r.room_sync.error}).` } : {}),
    note: 'In the page\'s draft. page_publish makes it visible to visitors.',
  };
}

const describeGroup = (g) => ({
  name: g.name, ...(g.displayName ? { displayName: g.displayName } : {}), position: g.position || 'content', style: g.theme || null,
});

/** The page whose draft lists section `id`, among the pages of the section's pattern. */
async function sectionAndPage(config, id) {
  if (!/^\d+$/.test(String(id ?? ''))) throw new Error('section: the section\'s id (from section_add or page_read).');
  const falcor = makeClient(config);
  const [row] = await fetchByIds(falcor, config.app, [+id], ['id', 'type', 'data']);
  if (!row?.type || row.data == null) throw new Error(`No section ${id} (or you may not read it).`);
  const { patterns } = await siteAndPatterns(config);
  const p = patterns.find((x) => getInstance(x.type) === getParent(row.type) && x.data.pattern_type === 'page');
  if (!p || row.type !== componentTypeOf(p)) throw new Error(`${id} isn't a section of a pages pattern on this site.`);
  const pages = await pagesOf(config, p);
  const idOf = (s) => String(typeof s === 'object' && s ? s.id : s);
  const page = pages.find((r) => (r.data.draft_sections || []).some((s) => idOf(s) === String(id)));
  if (!page) {
    const live = pages.find((r) => (r.data.sections || []).some((s) => idOf(s) === String(id)));
    throw new Error(live
      ? `${id} is the published copy on page ${live.id}. Change the draft's section (page_read lists them), then page_publish.`
      : `${id} isn't on any page's draft.`);
  }
  return { pattern: p, page, row: { id: +row.id, type: row.type, data: parseData(row.data) } };
}

/**
 * Change a draft section: its content or element (type and data), its band and place in it, its size, padding,
 * height or card.
 */
export async function updateSection(config, args) {
  const { section, content, style, position } = args;
  const d = fromData(args.data);
  const keys = ['content', 'style', 'element_type', 'element_data', 'group', 'group_style', 'group_position', 'position',
    'size', 'padding', 'height', 'bg', 'border', 'radius', 'shadow', 'anchor'];
  const dataGiven = args.data != null && Object.keys(typeof args.data === 'object' ? args.data : {}).length;
  // anchor "" (or null) is a change: it clears the anchor
  if (!keys.some((k) => args[k] != null) && args.anchor === undefined && !dataGiven) throw new Error(`Give what changes: ${keys.join(', ')} or data.`);
  const { pattern, page, row } = await sectionAndPage(config, section);
  const offer = await themeOffer(config, pattern);
  const el = row.data.element || {};
  const oldType = elementTypeOf(el['element-type']) || 'lexical';
  const newType = elementTypeOf(first(args.element_type, d.element_type)) || oldType;
  if (newType !== oldType) await checkElementType(config, pattern, offer, newType);

  const patch = { ...(d.extra || {}) };
  const givenData = first(args.element_data, d.element_data);
  if (newType === 'lexical') {
    let previous = {};
    if (oldType === 'lexical') { try { previous = JSON.parse(el['element-data'] || '{}') || {}; } catch { /* unreadable: replaced */ } }
    if (givenData != null && content == null) previous = JSON.parse(elementDataText(givenData));
    if (content != null || style != null || givenData != null || newType !== oldType) {
      const text = content != null ? await richText(content, offer) : previous.text;
      if (!text) throw new Error('content: the section\'s text as Markdown.');
      const isCard = style != null ? await checkStyle(config, pattern, style, offer) : undefined;
      patch.element = { ...el, 'element-type': 'lexical', 'element-data': elementData({ text, style: isCard, previous }) };
    }
  } else {
    if (content != null) throw new Error(`Section ${section} is a ${newType} section: content is for rich text; give element_data.`);
    if (style != null) throw new Error('style is a rich-text style; a card\'s fill is bg.');
    if (givenData != null || newType !== oldType) {
      const text = elementDataText(givenData);
      patch.element = { 'element-type': newType, ...(text !== undefined ? { 'element-data': text } : {}) };
    }
  }

  Object.assign(patch, await chromeData(config, pattern, {
    size: first(args.size, d.size), bg: first(args.bg, d.bg), border: first(args.border, d.border),
    radius: first(args.radius, d.radius), padding: first(args.padding, d.padding), height: first(args.height, d.height),
    shadow: first(args.shadow, d.shadow),
  }, offer));

  const anchorGiven = first(args.anchor, d.anchor);
  if (anchorGiven !== undefined) {
    const anchor = checkAnchor(anchorGiven);
    if (anchor) await assertAnchorFree(config, page.data, anchor, row.id);
    if ((row.data.anchor || null) !== anchor) patch.anchor = anchor;
  }

  const falcor = makeClient(config);
  const wantGroup = first(args.group, d.group);
  let band = null;
  const pageEdit = {};
  if (wantGroup != null || args.group_style != null) {
    band = resolveGroup(page.data.draft_section_groups, wantGroup ?? (row.data.group || 'default'), {
      style: args.group_style, position: args.group_position, offer,
    });
    if (band.changed) pageEdit.draft_section_groups = band.groups;
    if (band.group.name !== (row.data.group || 'default')) patch.group = band.group.name;
  }
  if (Object.keys(patch).length) await falcor.call(['dms', 'data', 'edit'], [config.app, row.id, patch]);

  // its place: moved to another band, or given a position in its band
  let moved = false;
  if (patch.group || position != null) {
    const target = band ? band.group.name : (row.data.group || 'default');
    const members = (await draftMembership(config, page)).filter((m) => m.id !== String(row.id));
    const at = placeInDraft(members, target, position == null ? undefined : +position);
    const refs = (page.data.draft_sections || []);
    const mine = refs.find((s) => String(typeof s === 'object' && s ? s.id : s) === String(row.id));
    const rest = refs.filter((s) => s !== mine);
    const next = [...rest.slice(0, at), mine, ...rest.slice(at)];
    if (next.some((s, i) => s !== refs[i])) { pageEdit.draft_sections = next; moved = true; }
  }
  await falcor.call(['dms', 'data', 'edit'], [config.app, page.id, { ...pageEdit, has_changes: true }]);
  let roomSync = null;
  if (moved) roomSync = await afterDraftSectionsWrite(config, page.id);
  return {
    id: row.id, page: page.id, updated: true, element_type: newType,
    ...(patch.anchor !== undefined ? { anchor: patch.anchor, ...(patch.anchor ? { link: `#${patch.anchor}` } : {}) } : {}),
    ...(band ? { group: describeGroup(band.group), ...(band.created ? { group_created: true } : {}) } : {}),
    ...(moved ? { moved: true } : {}),
    ...(roomSync?.status === 'failed' ? { warning: `Saved, but an open editor of this page may not show the new order until reloaded (${roomSync.error}).` } : {}),
    note: 'The draft changed. page_publish makes it visible to visitors.',
  };
}

/** Take a section off a page's draft and delete it. */
export async function removeSection(config, { section }) {
  const { page } = await sectionAndPage(config, section);
  const r = await removeSectionRow(config, +section, [{ id: page.id, data: page.data }]);
  return { id: r.id, page: page.id, removed: true, note: 'Gone from the draft. page_publish takes it off the published page.' };
}

/**
 * The band `want` names on a page, never made: by name, by displayName, or header / footer / sidebar / content for
 * the page's top, bottom, sidebar or main band (as section_add's group reads them).
 */
function findBand(groups, want) {
  const list = Array.isArray(groups) ? groups : [];
  const key = String(want ?? '').trim();
  if (!key) throw new Error('band: the band\'s name or displayName (page_read lists the page\'s groups).');
  const lower = key.toLowerCase();
  const found = list.find((g) => g.name === key) || list.find((g) => String(g.displayName || '').toLowerCase() === lower)
    || (['content', 'default', 'main'].includes(lower) ? list.find((g) => g.name === 'default') : null)
    || (['header', 'top'].includes(lower) ? list.filter((g) => g.position === 'top').sort(byIndex)[0] : null)
    || (['footer', 'bottom'].includes(lower) ? list.filter((g) => g.position === 'bottom').sort(byIndex).slice(-1)[0] : null)
    || (lower === 'sidebar' ? list.find((g) => g.position === 'sidebar' || g.name === 'sidebar') : null);
  if (!found) {
    throw new Error(`No band "${key}" on the page. Its bands: ${list.map((g) => g.displayName ? `${g.displayName} (${g.name})` : g.name).join(', ') || 'none'}.`);
  }
  return found;
}

/**
 * Take a band off a page's draft (design_to_live_page_fixes.md, P5): refused while it holds sections, unless
 * with_sections, which deletes them first (as section_remove does each).
 */
export async function removeBand(config, { page, pattern, band, with_sections }) {
  const found = await findPage(config, { page, pattern });
  const groups = Array.isArray(found.page.data.draft_section_groups) ? found.page.data.draft_section_groups : [];
  const g = findBand(groups, band);
  const members = (await draftMembership(config, found.page)).filter((m) => m.group === g.name);
  if (members.length && !with_sections) {
    throw new Error(`The band ${g.displayName || g.name} holds ${members.length} section${members.length === 1 ? '' : 's'} `
      + `(${members.map((m) => m.id).join(', ')}). Move them (section_update group) or remove them (section_remove), `
      + 'or give with_sections: true to delete them with the band.');
  }
  const removed = [];
  let pageRow = found.page;
  for (const m of members) {
    await removeSectionRow(config, +m.id, [{ id: pageRow.id, data: pageRow.data }]);
    removed.push(+m.id);
    // the page's lists changed: read it again for the next removal
    const [fresh] = await fetchByIds(makeClient(config), config.app, [pageRow.id], ['id', 'data']);
    pageRow = { id: pageRow.id, data: parseData(fresh?.data) || pageRow.data };
  }
  const next = groups.filter((x) => x !== g);
  await makeClient(config).call(['dms', 'data', 'edit'], [config.app, found.page.id, { draft_section_groups: next, has_changes: true }]);
  return {
    page: found.page.id, removed_band: describeGroup(g), ...(removed.length ? { removed_sections: removed } : {}),
    groups: next.slice().sort((a, b) => rank(a) - rank(b) || byIndex(a, b)).map(describeGroup),
    note: 'Gone from the draft. page_publish takes it off the published page.',
  };
}

// ---- reading, publishing, addresses ------------------------------------------------------------------------

/** A page: its state, addresses, its bands, and its draft sections (rich text as Markdown, others' element data). */
export async function readPage(config, { page, pattern }) {
  const found = await findPage(config, { page, pattern });
  const d = found.page.data;
  const refs = (d.draft_sections || []).map((s) => +(typeof s === 'object' && s ? s.id : s)).filter(Boolean);
  const rows = refs.length ? await fetchByIds(makeClient(config), config.app, refs, ['id', 'type', 'data']) : [];
  const byId = new Map(rows.filter((r) => r?.data != null).map((r) => [+r.id, parseData(r.data)]));
  const { lexicalToMarkdown } = await md();
  const groups = (Array.isArray(d.draft_section_groups) ? d.draft_section_groups : [])
    .slice().sort((a, b) => rank(a) - rank(b) || byIndex(a, b));
  const seenIn = {};
  const sections = refs.map((id, position) => {
    const s = byId.get(id);
    if (!s) return { id, position, type: 'unreadable' };
    const group = s.group || 'default';
    const inGroup = (seenIn[group] = (seenIn[group] ?? -1) + 1);
    const layout = {
      group, position: inGroup,
      ...Object.fromEntries(['anchor', 'size', 'padding', 'height', 'bg', 'border', 'radius', 'shadow'].filter((k) => s[k] != null && s[k] !== '').map((k) => [k, s[k]])),
    };
    const el = s.element || {};
    let ed = {};
    try { ed = JSON.parse(el['element-data'] || '{}') || {}; } catch { /* unreadable */ }
    if ((el['element-type'] || 'lexical') !== 'lexical') {
      return { id, element_type: el['element-type'] || 'unknown', ...layout, element_data: ed };
    }
    return { id, type: 'rich_text', element_type: 'lexical', ...layout, ...(ed.isCard ? { style: ed.isCard } : {}), markdown: lexicalToMarkdown(ed.text) };
  });
  return {
    id: found.page.id, title: d.title, url_slug: d.url_slug, index: d.index, state: publishedState(found.page),
    has_unpublished_changes: !!d.has_changes, pattern: describePattern(found.pattern),
    ...(truthy(d.hide_in_nav) ? { hide_in_nav: true } : {}), ...(d.nav_link ? { nav_link: d.nav_link } : {}),
    ...pageUrls(config, found.pattern, found.page),
    groups: groups.map(describeGroup),
    sections,
  };
}

/**
 * The page of a pages pattern at a site path ("/home", "/bakery/about", or a full URL on the site), for
 * page_screenshot's draft render (design_to_live_page_round_2.md, P4): { state, view_path, edit_path, title } or null
 * (not a page here, an editor path, or one the caller may not read).
 */
export async function pageAtPath(config, path) {
  let pathname = String(path || '');
  try { pathname = new URL(pathname, 'http://x').pathname; } catch { return null; }
  pathname = `/${pathname.replace(/^\/+|\/+$/g, '')}`;
  const { patterns } = await siteAndPatterns(config);
  const candidates = patterns.filter((p) => p.data.pattern_type === 'page')
    .map((p) => ({ p, base: basePath(p) }))
    .filter(({ base }) => !base || pathname === base || pathname.startsWith(`${base}/`))
    .sort((a, b) => b.base.length - a.base.length);
  for (const { p, base } of candidates) {
    const rest = pathname.slice(base.length).replace(/^\/+|\/+$/g, '');
    if (rest === 'edit' || rest.startsWith('edit/')) return null;
    const pages = await pagesOf(config, p);
    const page = rest ? pages.find((r) => r.data.url_slug === rest) : pages.find(isHome);
    if (!page) continue;
    return {
      id: page.id, title: page.data.title, state: publishedState(page), has_unpublished_changes: !!page.data.has_changes,
      view_path: `${base}/${page.data.url_slug || ''}`, edit_path: `${base}/edit/${page.data.url_slug || ''}`,
    };
  }
  return null;
}

/** Publish a page's draft, as the page editor's Publish does. */
export async function publishPage(config, { page, pattern }) {
  const found = await findPage(config, { page, pattern });
  const r = await publishPageRow(config, found.pattern, found.page.id);
  return {
    id: found.page.id, state: 'published', sections: r.sections, ...pageUrls(config, found.pattern, found.page),
    ...(r.publish_hook_error ? { publish_hook_error: r.publish_hook_error } : {}),
    ...navNote(found.pattern, found.pages.map((x) => (x.id === found.page.id ? { ...x, data: { ...x.data, published: 'published' } } : x))),
  };
}

/** Where a page is, for visitors and for editing. */
export async function pageUrl(config, { page, pattern }) {
  const found = await findPage(config, { page, pattern });
  const state = publishedState(found.page);
  return {
    id: found.page.id, title: found.page.data.title, state, ...pageUrls(config, found.pattern, found.page),
    tell_the_user: state === 'draft'
      ? 'This page is a draft: open edit_url signed in to see and edit it. Visitors see it after page_publish.'
      : 'Visitors see url. Editors change the page at edit_url.',
  };
}
