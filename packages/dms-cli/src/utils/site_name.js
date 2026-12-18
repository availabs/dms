/**
 * The site's name, shared by the CLI (`dms site set-name`) and the MCP server (@availabs/dms-mcp `site_set_name`).
 *
 * A new site shows "Admin" beside the logo: the library logo's default `title` (ui/components/Logo.theme.js), read
 * from the theme a pattern uses merged with the pattern's own theme overrides (ui/useTheme.js getPatternTheme). This
 * writes what the admin writes for each:
 *   - the site row's `site_name` (admin.format.js; Sites → the site's settings);
 *   - each pages pattern's `theme.logo.title` (Pattern Editor → Theme → logo → title), so the nav shows the name
 *     whatever theme the pattern uses;
 *   - `theme.logo.linkPath` when `logo_link` is given: where the logo goes ("/" by default).
 *
 * Task: dms planning/tasks/completed/connector_small_fixes.md, item 5.
 */
import { makeClient, parseData } from './data.js';
import { getInstance } from './types.js';
import { siteAndPatterns } from './staticApp.js';

/**
 * @param {object} config  { host, app, type, authToken }
 * @param {{ name: string, pattern?: string, logo_link?: string }} args
 * @returns {Promise<{ site: { id, name, was? }, patterns: { id, name, base_url, logo_title, logo_link? }[] }>}
 */
export async function setSiteName(config, { name, pattern, logo_link } = {}) {
  const title = String(name ?? '').trim();
  if (!title) throw new Error('name: the site\'s name, as visitors should read it beside the logo.');
  if (title.length > 80) throw new Error('name: 80 characters at most (it sits beside the logo).');
  let linkPath;
  if (logo_link != null && logo_link !== '') {
    linkPath = String(logo_link).trim();
    if (!/^(\/|https?:\/\/)/.test(linkPath) || /\s/.test(linkPath)) throw new Error(`logo_link: a site path ("/crumb") or a full URL; not "${logo_link}".`);
  }
  const { site, patterns } = await siteAndPatterns(config);
  const pages = patterns.filter((p) => p.data.pattern_type === 'page');
  let targets = pages;
  if (pattern != null && pattern !== '') {
    const w = String(pattern);
    const match = pages.find((p) => String(p.id) === w || p.data.name === w || getInstance(p.type) === w);
    if (!match) throw new Error(`No pages pattern "${w}". There are: ${pages.map((p) => `${p.data.name} (${p.id})`).join(', ') || 'none'}.`);
    targets = [match];
  }
  const falcor = makeClient(config);
  const before = site.data.site_name || site.data.name || null;
  if (before !== title) await falcor.call(['dms', 'data', 'edit'], [config.app, +site.id, { site_name: title }]);
  const changed = [];
  for (const p of targets) {
    const theme = { ...(parseData(p.data.theme) || {}) };
    const logo = { ...(theme.logo || {}) };
    // a pattern whose own logo override is a styles list: write its active style (getComponentTheme reads that)
    let into = logo;
    if (Array.isArray(logo.styles) && logo.styles.length) {
      logo.styles = logo.styles.map((s) => ({ ...s }));
      into = logo.styles[+(logo.options?.activeStyle || 0)] || logo.styles[0];
    }
    into.title = title;
    if (linkPath) into.linkPath = linkPath;
    theme.logo = logo;
    await falcor.call(['dms', 'data', 'edit'], [config.app, +p.id, { theme }]);
    changed.push({ id: +p.id, name: p.data.name, base_url: p.data.base_url || '/', logo_title: title, ...(linkPath ? { logo_link: linkPath } : {}) });
  }
  return { site: { id: +site.id, name: title, ...(before !== title ? { was: before } : {}) }, patterns: changed };
}
