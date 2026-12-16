/**
 * Pages from an agent (dms planning/tasks/current/agent-themes-from-chat.md, P4b): a pages pattern, its pages and
 * their sections, written as the admin and the page editor write them, so an author keeps editing the result in
 * the page editor. Every call is the signed-in user's, through the ordinary row API; the server judges each.
 *
 *   pattern   `{site}|{slug}:pattern`, data = { name, pattern_type: 'page', base_url } stamped as the admin's
 *             Add pattern stamps it (@availabs/dms scripts/format-entries.mjs stampPatternRow), listed on the
 *             site row's `patterns`
 *   page      `{slug}|page`, data = { title, url_slug, index, parent?, published: 'draft', draft_section_groups }
 *   section   `{slug}|component`, data = { trackingId, group, is_draft, parent_id: <page>, element: {
 *             'element-type': 'lexical', 'element-data': JSON text of { bgColor, isCard, showToolbar, text } } },
 *             listed in the page's `draft_sections` (the live-edit room synced after)
 *   publish   the page editor's Publish: each draft section copied, `sections` pointed at the copies
 *
 * The writes themselves are the dms CLI's (`@availabs/dms-cli` commands/page.js and section.js).
 */
import crypto from 'crypto';
import { makeClient, fetchAll, fetchByIds, parseData } from '@availabs/dms-cli/src/utils/data.js';
import { createPageRow, publishPageRow } from '@availabs/dms-cli/src/commands/page.js';
import { createSectionRow, removeSectionRow } from '@availabs/dms-cli/src/commands/section.js';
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
    ...gridOffer(theme),
  };
}

// The library's section grid when a theme gives none (patterns/page/components/sections/sectionArray.theme.jsx).
const DEFAULT_GRID = { sizes: ['1/3', '1/2', '2/3', '1'], backgrounds: ['none', 'white', 'tint'] };

/**
 * The section sizes and card backgrounds a theme's pages.sectionArray offers (merged over the library's as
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
  return {
    sizes: keys(st.sizes, DEFAULT_GRID.sizes, 'sizes'),
    default_size: String(st.defaultSize || '1'),
    grid_size: st.gridSize || 6,
    backgrounds: keys(st.backgrounds, DEFAULT_GRID.backgrounds, 'backgrounds'),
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

/** A new page (a draft) in a pages pattern, with the bands the editor gives a new page. */
export async function createPage(config, { pattern, title, slug, index, parent }) {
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
    ...pageUrls(config, p, page),
    note: isHome(page)
      ? 'A draft: only editors see it until page_publish. It is the pattern\'s home page (index 0).'
      : 'A draft: only editors see it until page_publish.',
  };
}

// ---- sections ----------------------------------------------------------------------------------------------

const RICH_TEXT = new Set(['rich_text', 'lexical', 'Rich Text']);

async function md() {
  return import('@availabs/dms/src/ui/components/lexical/markdownToLexical.js');
}

/** The section types an agent may add, and the shape of each one's content. */
export async function sectionTypes(config, { pattern } = {}) {
  let offer = null;
  if (pattern) {
    const { patterns } = await siteAndPatterns(config);
    offer = await themeOffer(config, pagePattern(patterns, pattern));
  }
  return {
    types: [{
      type: 'rich_text',
      element_type: 'lexical',
      what: 'Text: headings, paragraphs, lists, links, quotes, rules and images by URL. The page editor\'s Rich Text section.',
      content: 'Markdown. # to ###### headings, **bold**, *italic*, ~~strike~~, `code`, [text](https://…), - and 1. lists '
        + '(nest by indenting), > quotes, --- rules, ```fenced code```, ![alt](https://…/image.png). '
        + 'Raw HTML is shown as text. Links and images take http(s) or site paths (/about).',
      options: {
        size: offer
          ? `One of ${offer.sizes.join(', ')}: the columns it spans on the theme's ${offer.grid_size}-column grid${offer.default_size ? ` (default ${offer.default_size})` : ''}. Sections side by side share a row; give three sections size ${offer.grid_size % 3 === 0 && offer.sizes.includes(String(offer.grid_size / 3)) ? offer.grid_size / 3 : '(a third)'} to put them in a row.`
          : 'A key of the theme\'s pages.sectionArray sizes (section_types { pattern } lists them): the columns the section spans.',
        bg: offer ? `The section's card fill: one of ${offer.backgrounds.join(', ')}.` : 'A key of the theme\'s pages.sectionArray backgrounds.',
        border: 'true for a border on every side, or the sides: ["top","bottom"]. Drawn with the theme\'s borderSides.',
        radius: 'true to round the section\'s card (the theme\'s radiusCorners).',
        style: offer
          ? (offer.styles.length ? offer.styles : 'none: the theme names no extra styles')
          : 'A name from the theme\'s lexical.styles (section_types { pattern } lists them); omit for the default.',
      },
    }],
    ...(offer ? { theme: offer.theme, ...(offer.version ? { theme_version: offer.version } : {}) } : {}),
    not_offered: 'Card, Spreadsheet, Graph and Filter sections show a dataset\'s rows and need one bound to them; '
      + 'add them in the page editor. A Map section comes from the app.',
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

async function richText(content) {
  if (content && typeof content === 'object') {
    if (!content.root) throw new Error('content: Markdown text (or a Lexical editor state with a root).');
    return content;
  }
  if (typeof content !== 'string' || !content.trim()) throw new Error('content: the section\'s text as Markdown.');
  const { markdownToLexical } = await md();
  return markdownToLexical(content);
}

/** A section's place on the grid and its card chrome, as the page editor's section menu stores them. */
async function chromeData(config, pattern, { size, bg, border, radius }) {
  const out = {};
  if (size == null && bg == null && border == null && radius == null) return out;
  const offer = await themeOffer(config, pattern);
  if (size != null && size !== '') {
    const k = String(size);
    if (!offer.sizes.includes(k)) throw new Error(`No section size "${k}" in ${offer.theme || 'the default theme'}. Its sizes: ${offer.sizes.join(', ')} (of ${offer.grid_size} columns).`);
    out.size = k;
  }
  if (bg != null && bg !== '') {
    if (!offer.backgrounds.includes(String(bg))) throw new Error(`No section background "${bg}". The theme's: ${offer.backgrounds.join(', ')}.`);
    out.bg = String(bg);
  }
  if (border != null) {
    const sides = border === true ? ['top', 'right', 'bottom', 'left'] : border === false ? [] : [].concat(border);
    const bad = sides.filter((x) => !['top', 'right', 'bottom', 'left'].includes(x));
    if (bad.length) throw new Error(`border: true, or sides from top, right, bottom, left (not ${bad.join(', ')}).`);
    out.border = Object.fromEntries(['top', 'right', 'bottom', 'left'].map((x) => [x, sides.includes(x)]));
  }
  if (radius != null) {
    out.radius = Object.fromEntries(['tl', 'tr', 'bl', 'br'].map((c) => [c, !!radius]));
  }
  return out;
}

async function checkStyle(config, pattern, style) {
  if (style == null || style === '' || style === 'default') return '';
  const offer = await themeOffer(config, pattern);
  if (!offer.styles.includes(style)) {
    throw new Error(`No rich-text style "${style}" in ${offer.theme || 'the default theme'}. `
      + (offer.styles.length ? `Its styles: ${offer.styles.join(', ')}.` : 'It has none beyond the default.'));
  }
  return style;
}

/** Add a section to a page's draft. */
export async function addSection(config, { page, pattern, type = 'rich_text', content, style, position, size, bg, border, radius }) {
  if (!RICH_TEXT.has(type)) throw new Error(`type: rich_text is the type offered (section_types). "${type}" isn't.`);
  const found = await findPage(config, { page, pattern });
  const text = await richText(content);
  const isCard = await checkStyle(config, found.pattern, style);
  const chrome = await chromeData(config, found.pattern, { size, bg, border, radius });
  const groups = Array.isArray(found.page.data.draft_section_groups) ? found.page.data.draft_section_groups : [];
  const group = groups.find((g) => g.name === 'default') || groups.find((g) => g.position === 'content');
  const data = {
    trackingId: crypto.randomUUID(),
    ...(group ? { group: group.name } : {}),
    is_draft: true,
    parent_id: found.page.id,
    ...chrome,
    element: { 'element-type': 'lexical', 'element-data': elementData({ text, style: isCard }) },
  };
  const pos = position == null ? undefined : +position;
  const r = await createSectionRow(config, found.pattern, found.page.id, data, { position: pos });
  return {
    id: r.id, page: found.page.id, type: 'rich_text', position: r.position, ...(isCard ? { style: isCard } : {}),
    ...(chrome.size ? { size: chrome.size } : {}),
    ...(r.room_sync?.status === 'failed' ? { warning: `Saved, but an open editor of this page may not show it until reloaded (${r.room_sync.error}).` } : {}),
    note: 'In the page\'s draft. page_publish makes it visible to visitors.',
  };
}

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

/** Change a draft section's content or style. */
export async function updateSection(config, { section, content, style, size, bg, border, radius }) {
  if (content == null && style == null && size == null && bg == null && border == null && radius == null) throw new Error('Give content, style, size, bg, border or radius.');
  const { pattern, page, row } = await sectionAndPage(config, section);
  const el = row.data.element || {};
  if (el['element-type'] !== 'lexical') throw new Error(`Section ${section} is a ${el['element-type'] || 'section'} section; only rich_text sections change here. Use the page editor.`);
  let previous = {};
  try { previous = JSON.parse(el['element-data'] || '{}') || {}; } catch { /* unreadable: replaced */ }
  const text = content != null ? await richText(content) : previous.text;
  const isCard = style != null ? await checkStyle(config, pattern, style) : undefined;
  const chrome = await chromeData(config, pattern, { size, bg, border, radius });
  const element = { ...el, 'element-data': elementData({ text, style: isCard, previous }) };
  const falcor = makeClient(config);
  await falcor.call(['dms', 'data', 'edit'], [config.app, row.id, { element, ...chrome }]);
  await falcor.call(['dms', 'data', 'edit'], [config.app, page.id, { has_changes: true }]);
  return { id: row.id, page: page.id, updated: true, note: 'The draft changed. page_publish makes it visible to visitors.' };
}

/** Take a section off a page's draft and delete it. */
export async function removeSection(config, { section }) {
  const { page } = await sectionAndPage(config, section);
  const r = await removeSectionRow(config, +section, [{ id: page.id, data: page.data }]);
  return { id: r.id, page: page.id, removed: true, note: 'Gone from the draft. page_publish takes it off the published page.' };
}

// ---- reading, publishing, addresses ------------------------------------------------------------------------

/** A page: its state, addresses and its draft sections as Markdown. */
export async function readPage(config, { page, pattern }) {
  const found = await findPage(config, { page, pattern });
  const d = found.page.data;
  const refs = (d.draft_sections || []).map((s) => +(typeof s === 'object' && s ? s.id : s)).filter(Boolean);
  const rows = refs.length ? await fetchByIds(makeClient(config), config.app, refs, ['id', 'type', 'data']) : [];
  const byId = new Map(rows.filter((r) => r?.data != null).map((r) => [+r.id, parseData(r.data)]));
  const { lexicalToMarkdown } = await md();
  const sections = refs.map((id, position) => {
    const s = byId.get(id);
    if (!s) return { id, position, type: 'unreadable' };
    const el = s.element || {};
    if (el['element-type'] !== 'lexical') return { id, position, type: el['element-type'] || 'unknown', note: 'Not rich text: change it in the page editor.' };
    let ed = {};
    try { ed = JSON.parse(el['element-data'] || '{}') || {}; } catch { /* unreadable */ }
    return { id, position, type: 'rich_text', ...(ed.isCard ? { style: ed.isCard } : {}), ...(s.size ? { size: s.size } : {}), ...(s.bg ? { bg: s.bg } : {}), markdown: lexicalToMarkdown(ed.text) };
  });
  return {
    id: found.page.id, title: d.title, url_slug: d.url_slug, index: d.index, state: publishedState(found.page),
    has_unpublished_changes: !!d.has_changes, pattern: describePattern(found.pattern),
    ...pageUrls(config, found.pattern, found.page), sections,
  };
}

/** Publish a page's draft, as the page editor's Publish does. */
export async function publishPage(config, { page, pattern }) {
  const found = await findPage(config, { page, pattern });
  const r = await publishPageRow(config, found.pattern, found.page.id);
  return {
    id: found.page.id, state: 'published', sections: r.sections, ...pageUrls(config, found.pattern, found.page),
    ...(r.publish_hook_error ? { publish_hook_error: r.publish_hook_error } : {}),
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
