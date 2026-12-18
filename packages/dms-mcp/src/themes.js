/**
 * Themes from an agent (dms planning/tasks/completed/agent-themes-from-chat.md, P4): a theme draft written as a row,
 * checked, previewed, published by the server as a plugin release, and put to use on a site.
 *
 *   draft    the row `{site instance}|theme_draft`, data = { name, theme, files: { "<path>": { content } } },
 *            written through the ordinary row API (judged: manage-themes on the site row; the server's write
 *            check refuses a draft with problems)
 *   check    GET  /_dms/themes/<app>/drafts/<id>/check
 *   publish  POST /_dms/themes/<app>/drafts/<id>/publish { version? }
 *   use      POST /_dms/apps/<app>/plugins/set { plugin, version } (activate-plugins), then the pattern row's
 *            theme.selectedTheme through the row API (edit-pattern)
 * Every call is the signed-in user's; the server judges each.
 */
import crypto from 'crypto';
import { makeClient, fetchAll, parseData } from '@availabs/dms-cli/src/utils/data.js';
import { getInstance } from '@availabs/dms/src/utils/type-utils.js';
import { siteAndPatterns, describePattern } from './site.js';
import { setSiteName as setSiteNameShared } from '@availabs/dms-cli/src/utils/site_name.js';
import { readNextPages } from './docs.js';
import { PRIMITIVES, EXTRA_PRIMITIVES } from './design_starter/spec.js';

const NAME = /^[a-z][a-z0-9_]{1,47}$/;
const ATTRS = ['id', 'type', 'data', 'updated_at'];

const draftType = (site) => `${getInstance(site.type) || site.type}|theme_draft`;
const publicHost = (config) => String(config.publicHost || config.host).replace(/\/+$/, '');

/** A JSON value given as an object or as JSON text. */
function jsonArg(value, what) {
  if (value == null) return value;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (e) { throw new Error(`${what} isn't valid JSON: ${e.message}`); }
}

/** The server's HTTP routes, as the signed-in user. */
export async function api(config, method, path, body) {
  const res = await fetch(`${config.host}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-DMS-Via': config.via || 'agent',
      ...(config.authToken ? { Authorization: `Bearer ${config.authToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* text */ }
  if (res.status === 401) throw new Error('Not signed in.');
  if (!res.ok) {
    const e = new Error(json?.error || `The server answered ${res.status}: ${text.slice(0, 300)}`);
    e.status = res.status;
    if (json?.problems) e.problems = json.problems;
    throw e;
  }
  return json;
}

/** The site's theme drafts: [{ id, type, data, updated_at }] (only what the user may read). */
async function drafts(config) {
  const { site, patterns } = await siteAndPatterns(config);
  const type = draftType(site);
  const out = [];
  for (let offset = 0; ; offset += 200) {
    const { items, total } = await fetchAll(makeClient(config), `${config.app}+${type}`, ATTRS, { limit: 200, offset });
    out.push(...items);
    if (!items.length || out.length >= total) break;
  }
  const rows = out.filter((r) => r && r.id !== 'no-access' && r.data != null && r.data !== 'no-access')
    .map((r) => ({ ...r, id: +r.id, data: parseData(r.data) }))
    .filter((r) => r.data && typeof r.data === 'object');
  return { site, patterns, type, rows };
}

async function findDraft(config, name) {
  const all = await drafts(config);
  const row = all.rows.find((r) => r.data.name === name);
  if (!row) {
    const names = all.rows.map((r) => r.data.name).filter(Boolean);
    throw new Error(`No theme draft "${name}".${names.length ? ` There are: ${names.join(', ')}.` : ' theme_draft_write makes one.'}`);
  }
  return { ...all, row };
}

/** One draft's row by name: { id, type, data: { name, theme, files } } (./files.js). */
export async function readDraftRow(config, name) {
  return (await findDraft(config, name)).row;
}

const fileSummary = (files) => Object.entries(files || {}).map(([path, f]) => ({
  path, size: f && typeof f.content === 'string' ? Buffer.from(f.content, 'base64').length : 0,
}));

/** Create or change a draft. `theme` replaces the draft's theme; `files` adds ("<path>": base64) or removes (null). */
export async function writeDraft(config, { name, theme, files }) {
  if (typeof name !== 'string' || !NAME.test(name)) throw new Error('name: 2–48 lowercase letters, digits and underscores, starting with a letter (it becomes the theme\'s name).');
  const themeObj = jsonArg(theme, 'theme');
  const fileArg = jsonArg(files, 'files') || {};
  if (typeof fileArg !== 'object' || Array.isArray(fileArg)) throw new Error('files: an object of "<path>": "<base64>" (or null to remove one).');
  const { site, type, rows } = await drafts(config);
  const current = rows.find((r) => r.data.name === name);
  if (!current && themeObj === undefined) throw new Error(`No draft "${name}" yet: give its theme.`);
  const nextFiles = { ...(current?.data.files || {}) };
  for (const [path, content] of Object.entries(fileArg)) {
    if (content === null) { delete nextFiles[path]; continue; }
    const b64 = typeof content === 'string' ? content : content?.content;
    if (typeof b64 !== 'string') throw new Error(`files["${path}"]: the file's bytes as base64.`);
    const bytes = Buffer.from(b64, 'base64');
    nextFiles[path] = { content: b64, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  }
  const data = {};
  if (themeObj !== undefined) data.theme = themeObj;
  if (Object.keys(fileArg).length || !current) data.files = nextFiles;
  const falcor = makeClient(config);
  // the server's draft check refuses with "theme_draft: <what>"; the route reports it as a 500
  const refused = (e) => {
    const detail = /Falcor request failed \(\d+\): ([\s\S]*)$/.exec(e?.message || '')?.[1] || '';
    let text = detail; try { const j = JSON.parse(detail); text = j.error || j.message || detail; } catch { /* text */ }
    throw /^theme_draft: /.test(text) ? new Error(`Refused by the server: ${text.slice('theme_draft: '.length)}`) : e;
  };
  let id;
  if (current) {
    if (Object.keys(data).length) await falcor.call(['dms', 'data', 'edit'], [config.app, current.id, data]).catch(refused);
    id = current.id;
  } else {
    const res = await falcor.call(['dms', 'data', 'create'], [config.app, type, { name, ...data, parent_id: +site.id }]).catch(refused);
    const byId = res?.json?.dms?.data?.[config.app]?.byId || res?.json?.dms?.data?.byId || {};
    id = +Object.keys(byId).find((k) => k !== '$__path');
    if (!id) throw new Error('The server did not create the draft.');
  }
  // what the server finds now: a problem in the draft itself was refused above, so what is left blocks only the
  // publish (a `./` file not added yet, the name taken by another site)
  const check = await api(config, 'GET', `/_dms/themes/${encodeURIComponent(config.app)}/drafts/${id}/check`).catch((e) => ({ error: e.message }));
  return {
    id, name, [current ? 'updated' : 'created']: true, files: fileSummary(nextFiles),
    ready_to_publish: check.ok === true, publish_blockers: check.problems || [], warnings: check.warnings || [],
    ...(check.error ? { check_error: check.error } : {}),
  };
}

/** One draft (theme, file list), or the list of drafts when no name. */
export async function readDraft(config, { name }) {
  if (!name) {
    const { rows } = await drafts(config);
    return rows.map((r) => ({ id: r.id, name: r.data.name, files: fileSummary(r.data.files).length, updated_at: r.updated_at }));
  }
  const { row } = await findDraft(config, name);
  return { id: row.id, name: row.data.name, theme: row.data.theme || {}, files: fileSummary(row.data.files), updated_at: row.updated_at };
}

/**
 * What publish would find: problems, warnings, the version it would make, versions already published. With a design
 * system (named, or the site's only static app holding design-system/components.html), also a warning for each
 * theme key the design covers but the draft leaves at the library default (designWarnings).
 */
export async function checkDraft(config, { name, design }) {
  const { row } = await findDraft(config, name);
  const result = await api(config, 'GET', `/_dms/themes/${encodeURIComponent(config.app)}/drafts/${row.id}/check`);
  const unread = unreadKeys(row.data.theme || {});
  if (unread.length) result.warnings = [...(result.warnings || []), ...unread.map((w) => w.message)];
  let found;
  try {
    found = await findDesign(config, design);
  } catch (e) {
    if (design) throw e;
    found = { note: `No design system checked: ${e.message}` };
  }
  if (!found.pattern) return { ...result, design_system: found.note ? { note: found.note } : null };
  const warnings = designWarnings(row.data.theme || {}, found.files);
  return {
    ...result,
    warnings: [...(result.warnings || []), ...warnings.map((w) => w.message)],
    design_system: { app: found.pattern.data.name, checked: true, keys_left_at_default: warnings.map((w) => w.key), ...(found.note ? { note: found.note } : {}) },
    ...(warnings.length ? { publish: publishGate(warnings) } : {}),
  };
}

// ---- the design system's coverage (agent-design-systems-full-method.md, P5) --------------------------------------

// ---- keys nothing reads (design_to_live_page_fixes.md, P3) ----------------------------------------------------

/**
 * The keys of a pages.sectionArray style the library reads (patterns/page/components/sections/sectionArray.jsx,
 * sectionMenu.jsx, sectionArray.theme.jsx). test/design.test.js checks this list against the library's file.
 */
export const SECTION_ARRAY_KEYS = new Set([
  'name', '_replace', 'wrapper', 'gridOverlay', 'container', 'gridSize', 'layouts', 'sectionEditWrapper', 'sectionEditHover',
  'sectionEditing', 'sectionHighlight', 'sectionViewWrapper', 'sectionPadding', 'defaultPaddingStep', 'gridviewGrid',
  'gridviewItem', 'defaultOffset', 'addSectionButton', 'spacer', 'addSectionIconWrapper', 'addSectionIcon',
  'addSectionTextWrapper', 'addSectionText', 'addSectionEndWrapper', 'addSectionEndButton', 'sizes', 'rowspans', 'border',
  'borderSides', 'radiusCorners', 'borderWidths', 'borderColors', 'backgrounds', 'shadows', 'paddings', 'defaultSize',
]);

// Components whose library theme is a styles list: beside `styles` and `options`, a key is never read (the merged
// theme has styles, so the component reads its style, not the flat object).
const STYLED_COMPONENTS = ['pages.sectionArray', 'button', 'textSettings'];

const at = (obj, path) => path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);

/**
 * Keys a theme sets that nothing reads, or that only old sections read: { key, message }[]. Not a schema: the cheap,
 * known cases (an agent's card shadow written into the legacy border presets was one).
 */
export function unreadKeys(theme) {
  const out = [];
  const t = theme && typeof theme === 'object' ? theme : {};
  for (const path of STYLED_COMPONENTS) {
    const comp = at(t, path);
    if (!comp || typeof comp !== 'object' || Array.isArray(comp)) continue;
    const flat = Object.keys(comp).filter((k) => k !== 'styles' && k !== 'options');
    if (flat.length && Array.isArray(comp.styles)) {
      out.push({ key: `${path}.${flat[0]}`, message: `${path}: ${flat.join(', ')} beside styles is never read; the library reads ${path}.styles[i]. Move ${flat.length === 1 ? 'it' : 'them'} into a style.` });
    } else if (flat.length && !Array.isArray(comp.styles)) {
      out.push({ key: path, message: `${path} has no styles list: the library merges it over its own styles, so ${flat.slice(0, 4).join(', ')}${flat.length > 4 ? ', …' : ''} ${flat.length === 1 ? 'is' : 'are'} never read. Write ${path}: { options: { activeStyle: 0 }, styles: [{ name: "default", ... }] }.` });
    }
  }
  const sa = at(t, 'pages.sectionArray');
  (Array.isArray(sa?.styles) ? sa.styles : []).forEach((st, i) => {
    if (!st || typeof st !== 'object') return;
    const where = `pages.sectionArray.styles[${i}]`;
    if (st.border && typeof st.border === 'object' && Object.keys(st.border).some((k) => k !== 'none' && st.border[k])) {
      out.push({ key: `${where}.border`, message: `${where}.border is the legacy border presets: only sections saved with a preset name read it, never one made by section_add or the editor's section menu. `
        + 'A card\'s border is borderSides (per side) and radiusCorners; a card shadow is a key of shadows, set per section (section_add shadow).' });
    }
    if ('shadow' in st) out.push({ key: `${where}.shadow`, message: `${where}.shadow isn't read; the library reads shadows: { none: "", <name>: "<classes>" }, a section picking one by name.` });
    const unknown = Object.keys(st).filter((k) => !SECTION_ARRAY_KEYS.has(k) && k !== 'shadow');
    if (unknown.length) out.push({ key: `${where}.${unknown[0]}`, message: `${where}: ${unknown.join(', ')} ${unknown.length === 1 ? 'is' : 'are'} not read by the section grid. Its keys: docs_read skills/translating-design-system-to-dms-theme.md §3.1.58–3.1.59.` });
  });
  return out;
}

/** Keys the library doesn't read, and the one it does. */
const MISNAMED = { topNav: 'topnav', TopNav: 'topnav', sideNav: 'sidenav', SideNav: 'sidenav', layoutgroup: 'layoutGroup', LayoutGroup: 'layoutGroup', sectionArray: 'pages.sectionArray', Layout: 'layout' };

/** A theme value that changes nothing: absent, empty, or a styles list whose styles set no key besides name. */
function leftAtDefault(value) {
  if (value == null) return true;
  if (typeof value !== 'object') return value === '';
  const keys = Object.keys(value);
  if (!keys.length) return true;
  if (keys.every((k) => k === 'options' || k === 'styles')) {
    const styles = Array.isArray(value.styles) ? value.styles : [];
    return styles.every((st) => !st || typeof st !== 'object' || Object.keys(st).every((k) => k === 'name'));
  }
  return false;
}

/**
 * The theme keys a design system covers that `theme` leaves at the library default.
 * @param {object} theme the draft's theme object
 * @param {Map<string,string>} files the design system's files (path → text)
 * @returns {{ key: string, message: string }[]}
 */
export function designWarnings(theme, files) {
  const out = [];
  const t = theme && typeof theme === 'object' ? theme : {};
  const warn = (key, why) => out.push({ key, message: `${key} is left at the library default, but ${why}. Write it from the design (docs_read skills/translating-design-system-to-dms-theme.md, §9.1).` });
  for (const [wrong, right] of Object.entries(MISNAMED)) {
    if (wrong in t) out.push({ key: wrong, message: `${wrong}: the library doesn't read this key; it reads ${right}. Move it there.` });
  }
  const has = (p) => files.has(p);
  if (has('design-system/layouts.html')) {
    if (leftAtDefault(t.layout)) warn('layout', 'design-system/layouts.html documents the Layout variants (outerWrapper, wrapper, wrapper2, wrapper3, childWrapper)');
    if (leftAtDefault(t.layoutGroup)) warn('layoutGroup', 'design-system/layouts.html documents the LayoutGroup variants and their wrapper classes');
  }
  if (has('design-system/grid.html') && leftAtDefault(t.pages?.sectionArray)) {
    warn('pages.sectionArray', 'design-system/grid.html documents the section grid (container, gridSize, sizes, layouts.centered)');
  }
  const comp = files.get('design-system/components.html');
  // components.html marks each primitive with its theme key (data-primitive="button"); the page chrome on every page
  // shows the navs too
  const shown = new Set(comp ? [...comp.matchAll(/data-primitive\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]) : []);
  for (const [p, text] of files) {
    if (!/\.html?$/.test(p)) continue;
    if (/data-dms=["']topnav["']/.test(text)) shown.add('topnav');
    if (/data-dms=["']sidenav["']/.test(text)) shown.add('sidenav');
  }
  const known = new Map([...PRIMITIVES, ...EXTRA_PRIMITIVES].map((x) => [x.key, x.name]));
  for (const key of shown) {
    if (!known.has(key)) continue; // a marker that is no theme key the check knows
    if (leftAtDefault(t[key])) warn(key, `the design shows ${known.get(key)}${comp ? ' (design-system/components.html)' : ''}`);
  }
  return out;
}

// A reason that says nothing: the key's name, "default", "fine", "ok", "n/a", …
const EMPTY_REASON = /^(?:ok(?:ay)?|fine|good|yes|default|defaults?|keep|kept|same|n\/?a|none|not needed|unused|na|-|\.|looks? (?:ok|fine|good))$/i;

/**
 * keep_default as given: { key: reason }. The old list form (["map"]) is refused with the new form, since a key the
 * design shows is kept only for a stated reason. Returns { keep: Map(key → reason), problems: [..] }.
 */
export function keepDefaultReasons(keepDefault) {
  const keep = new Map();
  const problems = [];
  if (keepDefault == null) return { keep, problems };
  if (Array.isArray(keepDefault) || typeof keepDefault === 'string') {
    const keys = [].concat(keepDefault);
    problems.push('keep_default takes each key with its reason, as an object: '
      + `{ ${keys.slice(0, 3).map((k) => `"${k}": "<why the default suits this brand, or why the site never shows it>"`).join(', ')} }. `
      + 'A list of keys alone is no longer accepted.');
    return { keep, problems };
  }
  if (typeof keepDefault !== 'object') { problems.push('keep_default: an object of "<theme key>": "<reason>".'); return { keep, problems }; }
  for (const [key, why] of Object.entries(keepDefault)) {
    const reason = typeof why === 'string' ? why.trim() : '';
    if (reason.length < 12 || EMPTY_REASON.test(reason) || reason.toLowerCase() === key.toLowerCase()) {
      problems.push(`keep_default["${key}"]: give a reason that says what you checked: what in the design matches the default `
        + '(e.g. "components.html shows the same grey outline input") or why the site never shows it ("the site has no maps").');
    } else keep.set(key, reason);
  }
  return { keep, problems };
}

/**
 * Whether a publish may go ahead given the design warnings: null when it may, else why not. A key the design covers
 * but the theme leaves at the default needs writing, or naming in keep_default with a reason (the default was looked
 * at and suits the brand, or the site never shows it); a key the library doesn't read is always refused.
 */
export function publishGate(warnings, keepDefault) {
  const { keep, problems } = keepDefaultReasons(keepDefault);
  const misnamed = warnings.filter((w) => w.key in MISNAMED);
  const open = warnings.filter((w) => !(w.key in MISNAMED) && !keep.has(w.key));
  if (!misnamed.length && !open.length && !problems.length) return null;
  const parts = [...problems];
  if (misnamed.length) parts.push(`Keys the library doesn't read: ${misnamed.map((w) => w.key).join(', ')}. Move them (theme_check says where).`);
  if (open.length) {
    parts.push(`The design system shows these, but the theme leaves them at the library default, which is another brand's look: ${open.map((w) => w.key).join(', ')}. `
      + 'Write each from the design (docs_read skills/translating-design-system-to-dms-theme.md, §3.1 and §3.2), then theme_draft_write. '
      + 'For a key whose default you have looked at and that suits this brand, or that the site will never show, name it in keep_default '
      + 'with the reason ({ "map": "the site has no map sections" }) and tell the user.');
  }
  return `Not published. ${parts.join(' ')}`;
}

/** The design system to compare with: the static app named, or the only one holding design-system/components.html. */
async function findDesign(config, design) {
  const { findStaticApp, listFiles } = await import('./site.js');
  const load = async (pattern) => {
    const all = await listFiles(config, pattern, { withContent: true });
    const text = (f) => (f.encoding === 'base64' ? Buffer.from(f.content || '', 'base64').toString('utf8') : String(f.content || ''));
    return new Map(all.filter((f) => /\.(?:html?|js|css)$/i.test(f.path)).map((f) => [f.path, text(f)]));
  };
  if (design) {
    const pattern = await findStaticApp(config, design);
    return { pattern, files: await load(pattern) };
  }
  const { patterns } = await siteAndPatterns(config);
  const apps = patterns.filter((p) => p.data.pattern_type === 'static_app');
  const found = [];
  for (const p of apps) {
    const list = await listFiles(config, p);
    if (list.some((f) => f.path === 'design-system/components.html')) found.push(p);
  }
  if (!found.length) return { note: 'the site has no static app with design-system/components.html; pass design to name one.' };
  const pattern = found[0];
  return {
    pattern, files: await load(pattern),
    ...(found.length > 1 ? { note: `${found.length} design systems on the site; checked ${pattern.data.name}. Pass design to pick another.` } : {}),
  };
}

/** The pattern a theme is previewed or used on: the one named, else the only page pattern. */
export function pickPattern(patterns, want) {
  const pages = patterns.filter((p) => p.data.pattern_type === 'page');
  if (want == null || want === '') {
    if (pages.length === 1) return pages[0];
    throw new Error(pages.length
      ? `Name the pattern: ${pages.map((p) => `${p.data.name} (${p.id})`).join(', ')}.`
      : 'This site has no page pattern.');
  }
  const w = String(want);
  const match = patterns.find((p) => String(p.id) === w || p.data.name === w || getInstance(p.type) === w);
  if (!match) throw new Error(`No pattern "${w}". There are: ${patterns.map((p) => `${p.data.name} (${p.id})`).join(', ')}.`);
  return match;
}

const patternUrl = (config, pattern, page) => {
  const base = pattern.data.base_url ? `/${String(pattern.data.base_url).replace(/^\/+|\/+$/g, '')}` : '';
  const rest = page ? `/${String(page).replace(/^\/+/, '')}` : '';
  return `${publicHost(config)}${base}${rest}` || `${publicHost(config)}/`;
};

/** A URL showing a page with the draft applied, for a signed-in user who may manage themes. */
export async function previewDraft(config, { name, pattern, page }) {
  const { row, patterns } = await findDraft(config, name);
  const p = pickPattern(patterns, pattern);
  const url = new URL(patternUrl(config, p, page) || '/', publicHost(config));
  url.searchParams.set('theme_preview', String(row.id));
  url.searchParams.set('theme_preview_pattern', String(p.id));
  return {
    preview_url: url.href,
    pattern: describePattern(p),
    tell_the_user: `Open ${url.href} in a browser where you are signed in to the site. The page shows the draft "${name}" `
      + 'in place of its theme, for you only. Fonts and images from the draft\'s own files show after publishing.',
  };
}

/** Publish the draft as a new version of the theme plugin. */
export async function publishDraft(config, { name, version, design, keep_default }) {
  const { row } = await findDraft(config, name);
  let found = null;
  try { found = await findDesign(config, design); } catch (e) { if (design) throw e; }
  let kept = null;
  if (found?.pattern) {
    const warnings = designWarnings(row.data.theme || {}, found.files);
    const refused = publishGate(warnings, keep_default);
    if (refused) throw new Error(refused);
    const { keep } = keepDefaultReasons(keep_default);
    const covered = new Set(warnings.map((w) => w.key));
    kept = Object.fromEntries([...keep].filter(([k]) => covered.has(k)));
  } else if (keep_default != null) {
    // no design to compare with: the reasons are still checked, and returned
    const { keep, problems } = keepDefaultReasons(keep_default);
    if (problems.length) throw new Error(`Not published. ${problems.join(' ')}`);
    kept = Object.fromEntries(keep);
  }
  const r = await api(config, 'POST', `/_dms/themes/${encodeURIComponent(config.app)}/drafts/${row.id}/publish`, version ? { version } : {});
  return {
    ...r,
    ...(kept && Object.keys(kept).length ? { kept_default: kept, tell_the_user: `These keys keep the library's default: ${Object.entries(kept).map(([k, v]) => `${k} (${v})`).join('; ')}.` } : {}),
    note: `Published ${r.name} ${r.version}. Sites already using ${r.name} keep their version; site_use_theme switches one.`,
    ...readNextPages(`Next: site_use_theme ${r.name} on the pattern (or pattern_create with theme), then build its pages.`),
  };
}

/** Switch the site to a published version of the theme and select it on a pattern. */
export async function useTheme(config, { name, version, pattern }) {
  if (typeof name !== 'string' || !NAME.test(name)) throw new Error('name: the published theme\'s name.');
  const { site, patterns } = await siteAndPatterns(config);
  const p = pickPattern(patterns, pattern);
  let v = version;
  if (!v) {
    const releases = await api(config, 'GET', `/_dms/themes/${encodeURIComponent(config.app)}/releases`).catch(() => []);
    const rel = (releases || []).find((r) => r.name === name);
    if (!rel) throw new Error(`${name} isn't published from this site. theme_publish publishes it; or give the version.`);
    v = rel.versions[rel.versions.length - 1];
  }
  await api(config, 'POST', `/_dms/apps/${encodeURIComponent(config.app)}/plugins/set`, { plugin: name, version: v, enabled: true });
  const theme = { ...(parseData(p.data.theme) || {}), selectedTheme: name };
  await makeClient(config).call(['dms', 'data', 'edit'], [config.app, +p.id, { theme }]);
  const css = await siteCssReady(config, site);
  return {
    plugin: name, version: v, pattern: describePattern(p), page_url: patternUrl(config, p),
    ...(css ? { site_css: css } : {}),
    note: `The site runs ${name} ${v}, and ${p.data.name} uses it. It stays on ${v} until switched again.`,
    ...readNextPages(`Next: the pages of ${p.data.name}.`),
  };
}

/**
 * The site's server-compiled CSS after a theme switch (design_to_live_page_round_2.md, P5): asking for the site's
 * sheet makes the server build it with the new theme (it waits for that build, dms-server css/siteCss.js), so the
 * first visit after this tool returns is styled. 'rebuilt', 'off' (the server compiles no per-site CSS: the page's
 * own compiler styles it), or null when the server couldn't be asked (an older server).
 */
async function siteCssReady(config, site) {
  const type = getInstance(site?.type || '') || config.type;
  if (!type) return null;
  try {
    const res = await fetch(`${config.host}/_dms/css/site/${encodeURIComponent(config.app)}/${encodeURIComponent(type)}.css`, {
      headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(30_000),
    });
    await res.arrayBuffer().catch(() => {});
    return res.ok ? 'rebuilt' : res.status === 404 ? 'off' : null;
  } catch { return null; }
}

/**
 * The site's name (connector_small_fixes.md, item 5): the site row's `site_name` and each pages pattern's
 * `theme.logo.title` (and `linkPath` with logo_link), as the admin writes them. Shared with the CLI's
 * `dms site set-name` (@availabs/dms-cli src/utils/site_name.js).
 */
export async function setSiteName(config, args) {
  const r = await setSiteNameShared(config, args);
  const names = r.patterns.map((p) => p.name);
  return {
    ...r,
    note: names.length
      ? `The site is "${r.site.name}", and the logo of ${names.join(', ')} shows it, whatever theme ${names.length > 1 ? 'they use' : 'it uses'}. `
        + 'It takes effect at once, with no publish. Authors change it in the admin: Pattern Editor → Theme → logo → title.'
      : `The site is "${r.site.name}". It has no pages pattern whose logo to name.`,
  };
}
